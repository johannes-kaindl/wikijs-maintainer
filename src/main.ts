import { getLanguage, Notice, Plugin, type TFile, type WorkspaceLeaf } from "obsidian";
import { defineStrings, pickLang, setLang, t } from "./vendor/kit/i18n";
import { STRINGS } from "./i18n/strings";
import { mergeWikijsSettings, type WikijsSettings } from "./core/settings-types";
import { effectiveWikiPath } from "./core/paths";
import { WikijsSettingsTab } from "./obsidian/settings";
import { SyncService } from "./obsidian/sync-service";
import { splitList } from "./vendor/kit/split-list";
import { SnapshotStore } from "./obsidian/snapshot-store";
import { WikiClient } from "./wikijs/client";
import { askConflict } from "./obsidian/conflict-modal";
import { askRemoval } from "./obsidian/removal-modal";
import { askImport } from "./obsidian/import-modal";
import { WikijsStatusView, VIEW_TYPE_WIKIJS_STATUS } from "./obsidian/status-view";
import { describeError, describeOutcome, describePullOutcome } from "./obsidian/describe-outcome";
import { formatImportReport, formatReport } from "./obsidian/format-report";
import { API_KEY_SECRET_ID } from "./core/settings-types";
import { loadSecretValue, persistSecretValue } from "./vendor/kit/secret-value";
import { obsidianSecretStore, secretStorageAvailable } from "./vendor/kit-obsidian/secrets";
import { confirmAction } from "./vendor/kit-obsidian/confirm";
import { ensureVaultFolder } from "./vendor/kit-obsidian/vault-folder";
import { vaultDirname } from "./vendor/kit/vault-path";

/** Einstiegspunkt. Bewusst duenn: Commands und Wiring kommen mit den
 *  Plan-Tasks hinzu, die Fachlogik lebt in `src/core/`. */
export default class WikijsMaintainerPlugin extends Plugin {
  settings: WikijsSettings = mergeWikijsSettings(null);

  async onload(): Promise<void> {
    // Reihenfolge ist load-bearing: Strings und Sprache stehen VOR jeder
    // Registrierung (addCommand/addSettingTab/addRibbonIcon), sonst tragen
    // Command-Namen den Schluessel statt des uebersetzten Texts.
    defineStrings(STRINGS);
    setLang(pickLang(getLanguage()));

    this.settings = mergeWikijsSettings(await this.loadData());
    // Der API-Schluessel gehoert in Obsidians Schluesselbund (seit minAppVersion 1.15.1
    // immer da), nicht in data.json (Klartext, wandert mit jedem Vault-Sync). Ein Altwert aus
    // data.json wird beim ersten Laden hinuebergeschrieben und dort geleert; im Speicher steht
    // er weiterhin, damit die Netzwege ihn wie bisher unter `settings.apiKey` finden.
    const apiKeyLoad = loadSecretValue(this.settings.apiKey, this.secretStore(), API_KEY_SECRET_ID);
    this.settings.apiKey = apiKeyLoad.value;
    if (apiKeyLoad.error !== undefined) console.warn(`wikijs-maintainer: API key stays in data.json — ${apiKeyLoad.error}`);
    if (apiKeyLoad.dirty) await this.saveSettings();
    this.addSettingTab(new WikijsSettingsTab(this.app, this));

    // Dienst wird pro Leaf frisch via buildService() erzeugt (s. Kommentar dort) --
    // die View haelt nur den Fabrikator, keinen fixen Dienst.
    this.registerView(VIEW_TYPE_WIKIJS_STATUS, (leaf: WorkspaceLeaf) => new WikijsStatusView(leaf, () => this.buildService()));

    this.addCommand({
      id: "show-sync-status",
      name: t("command.showStatus"),
      callback: () => void this.activateStatusView(),
    });

    this.addCommand({
      id: "push-current-note",
      name: t("command.pushCurrent"),
      checkCallback: (checking: boolean) => {
        const file = this.app.workspace.getActiveFile();
        if (file === null) return false;
        if (checking) return true;
        void this.pushCurrent(file);
        return true;
      },
    });

    this.addCommand({
      id: "push-all-changes",
      name: t("command.pushAll"),
      callback: () => void this.pushAll(),
    });

    this.addCommand({
      id: "import-existing",
      name: t("command.import"),
      callback: () => void this.importExisting(),
    });

    this.addCommand({
      id: "pull-current-note",
      name: t("command.pullCurrent"),
      checkCallback: (checking: boolean) => {
        const file = this.app.workspace.getActiveFile();
        if (file === null) return false;
        if (checking) return true;
        void this.pullCurrent(file);
        return true;
      },
    });
  }

  /** Der Schluesselbund, oder `null`, wenn diese Obsidian-Version keinen hat (der Wert bleibt dann in data.json). */
  private secretStore(): ReturnType<typeof obsidianSecretStore> | null {
    return secretStorageAvailable(this.app) ? obsidianSecretStore(this.app) : null;
  }

  async saveSettings(): Promise<void> {
    // Schluessel in den Schluesselbund, data.json ohne ihn — im Speicher bleibt der Wert (die
    // Netzwege lesen daraus; nur Zeilenumbrueche sind entfernt, wie der Schluesselbund sie entfernt).
    // Verwirft der Schluesselbund den Wert, liefert `persisted` ihn fuer data.json zurueck
    // (Klartext mit Warnung, kein Verlust).
    const stored = persistSecretValue(this.settings.apiKey, this.secretStore(), API_KEY_SECRET_ID);
    this.settings.apiKey = stored.value;
    if (stored.error !== undefined) console.warn(`wikijs-maintainer: API key ${stored.state === "kept" ? "stays in data.json" : "could not be updated"} — ${stored.error}`);
    await this.saveData({ ...this.settings, apiKey: stored.persisted });
  }

  // Minor-Befund „Verwaister i18n-Schluessel notice.noUrl": ohne Wiki-URL/API-Key baut
  // der Client trotzdem einen Endpunkt ("/graphql") und der Nutzer sieht einen
  // Transportfehler statt einer klaren Ansage. Der Guard steht am Anfang JEDES der
  // vier Commands -- vor jedem Aufbau eines Dienstes/Clients.
  private hasCredentials(): boolean {
    return this.settings.baseUrl.trim() !== "" && this.settings.apiKey.trim() !== "";
  }

  // Wiederverwendet eine bereits offene Status-Ansicht statt eine zweite zu
  // oeffnen -- ansonsten haeuften sich bei jedem Command-Aufruf weitere Leaves.
  private async activateStatusView(): Promise<void> {
    if (!this.hasCredentials()) {
      new Notice(t("notice.noUrl"));
      return;
    }
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_WIKIJS_STATUS);
    if (existing.length > 0) {
      void this.app.workspace.revealLeaf(existing[0]);
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (leaf === null) return;
    await leaf.setViewState({ type: VIEW_TYPE_WIKIJS_STATUS, active: true });
    void this.app.workspace.revealLeaf(leaf);
  }

  // Der Dienst wird pro Aktion frisch gebaut, nicht im onload einmal — die
  // Settings koennen sich zwischen zwei Commands geaendert haben, und ein
  // Client mit veralteter URL schriebe sonst ins vorige Wiki.
  private buildClient(): WikiClient {
    return new WikiClient({
      baseUrl: this.settings.baseUrl,
      token: this.settings.apiKey,
      locale: this.settings.locale,
      timeoutMs: this.settings.timeoutSec * 1000,
    });
  }

  /** "Verbindung testen" im Einstellungs-Tab: listet die Seiten der eingestellten Sprache. Prueft
   *  damit URL, Schluessel und Erreichbarkeit in einem Zug; Fehler laufen durch `describeError`. */
  async testConnection(): Promise<void> {
    if (!this.hasCredentials()) {
      new Notice(t("notice.noUrl"));
      return;
    }
    try {
      const pages = await this.buildClient().listPages();
      new Notice(t("notice.connected", pages.length, this.settings.locale));
    } catch (err) {
      new Notice(describeError(err));
    }
  }

  private buildService(): SyncService {
    return new SyncService({
      client: this.buildClient(),
      store: new SnapshotStore(this.app.vault.adapter, this.manifest.dir ?? "", this.settings.snapshotFolder),
      vault: this.app.vault,
      syncRoot: () => this.settings.syncRoot,
      locale: this.settings.locale,
      requiredFields: splitList(this.settings.requiredFields),
      resolveConflict: (entry, remoteContent) =>
        askConflict(this.app, {
          wikiPath: entry.wikiPath,
          localText: entry.local?.transformed ?? "",
          remoteText: remoteContent,
        }),
      askRemoval: (wikiPath) => askRemoval(this.app, wikiPath),
      // Fehlende Ordner samt Eltern über das Kit (`ensureVaultFolder`, mkdir über vault.createFolder: der Vault kennt sie sofort, bevor vault.create schreibt).
      // Ein Ordner, den es in anderer Groß-/Kleinschreibung schon gibt, wird weiterverwendet: geschrieben wird in den gemeldeten Pfad. Upsert, der Pfad ist der Schlüssel der Seite.
      writeNote: async (vaultPath: string, content: string): Promise<void> => {
        const folder = await ensureVaultFolder(this.app, vaultDirname(vaultPath));
        if (!folder.ok) throw new Error(folder.message);
        const name = vaultPath.slice(vaultPath.lastIndexOf("/") + 1);
        const target = folder.path === "" ? name : `${folder.path}/${name}`;
        const existing = this.app.vault.getFileByPath(target);
        if (existing === null) await this.app.vault.create(target, content);
        else await this.app.vault.modify(existing, content);
      },
    });
  }

  private async pushCurrent(file: TFile): Promise<void> {
    if (!this.hasCredentials()) {
      new Notice(t("notice.noUrl"));
      return;
    }
    const service = this.buildService();
    const wikiPath = effectiveWikiPath(file.path, this.settings.syncRoot, await this.app.vault.cachedRead(file));
    if (wikiPath === null) {
      new Notice(t("notice.outsideRoot", this.settings.syncRoot));
      return;
    }
    try {
      const plan = await service.buildPlan();
      const entry = plan.entries.find((e) => e.wikiPath === wikiPath);
      const meta = plan.meta.get(wikiPath);
      // Minor-Befund „Stumme Rueckkehr": die aktive Datei liegt zwar im Sync-Ordner,
      // ist aber keine gesyncte Seite (z.B. ein .canvas dort) -- ohne Notice sah es
      // aus, als waere gar nichts passiert.
      if (entry === undefined || meta === undefined) {
        new Notice(t("notice.notSyncable", wikiPath));
        return;
      }
      const outcome = await service.pushOne(entry, meta, plan.collisions);
      new Notice(describeOutcome(outcome, wikiPath));
    } catch (err) {
      new Notice(describeError(err));
    }
  }

  // Sammel-Push ueber den gesamten Plan. Ein Fehler bei einer Seite bricht den Lauf
  // nicht ab (Spec § 3) — das gilt bereits in SyncService.pushAll; hier wird nur der
  // gesammelte Report sichtbar gemacht.
  private async pushAll(): Promise<void> {
    if (!this.hasCredentials()) {
      new Notice(t("notice.noUrl"));
      return;
    }
    try {
      const service = this.buildService();
      const plan = await service.buildPlan();
      // Rueckfrage vor der folgenreichen Sammelaktion: nur wenn wirklich etwas geschrieben wuerde.
      const pending = plan.entries.filter(
        (e) => (e.state === "create" || e.state === "update" || e.state === "conflict" || e.state === "moved") && plan.meta.get(e.wikiPath) !== undefined,
      ).length;
      if (pending > 0) {
        const go = await confirmAction(this.app, {
          title: t("confirm.pushAll.title"),
          message: t("confirm.pushAll.body", pending, this.settings.baseUrl),
          confirmLabel: t("confirm.pushAll.ok"),
          cancelLabel: t("confirm.cancel"),
          warning: false,
        });
        if (!go) return;
      }
      const report = await service.pushAll(plan);
      new Notice(formatReport(report));
    } catch (err) {
      new Notice(describeError(err));
    }
  }

  // Bestand uebernehmen: Vorab-Bericht, Wahl bei vorhandenen Notizen, dann Sammel-Pull ueber alle
  // Seiten ohne Snapshot. Schreibt nie ins Wiki.
  private async importExisting(): Promise<void> {
    if (!this.hasCredentials()) {
      new Notice(t("notice.noUrl"));
      return;
    }
    try {
      const service = this.buildService();
      const plan = await service.buildPlan();
      const preview = service.previewImport(plan);
      if (preview.create.length === 0 && preview.overwrite.length === 0) {
        new Notice(t("import.nothing"));
        return;
      }
      const choice = await askImport(this.app, preview);
      if (choice === "cancel") return;
      new Notice(formatImportReport(await service.importExisting(plan, choice)));
    } catch (err) {
      new Notice(describeError(err));
    }
  }

  // Pull ueber die aktive Datei: der Wiki-Pfad kommt wie bei pushCurrent aus dem
  // Vault-Pfad. Das deckt nur `remote-changed` ab (eine bereits lokal vorhandene
  // Seite hat einen aktiven Vault-Pfad) — `new-remote`-Seiten haben noch keine
  // lokale Datei und damit keinen aktiven Kontext, der diesen Command ausloesen
  // koennte. Ein "alle offenen Pulls anzeigen"-Weg ohne aktive Datei ist hier
  // bewusst NICHT gebaut (s. Bedenken im Task-Report).
  private async pullCurrent(file: TFile): Promise<void> {
    if (!this.hasCredentials()) {
      new Notice(t("notice.noUrl"));
      return;
    }
    const service = this.buildService();
    const wikiPath = effectiveWikiPath(file.path, this.settings.syncRoot, await this.app.vault.cachedRead(file));
    if (wikiPath === null) {
      new Notice(t("notice.outsideRoot", this.settings.syncRoot));
      return;
    }
    try {
      const plan = await service.buildPlan();
      const entry = plan.entries.find((e) => e.wikiPath === wikiPath);
      if (entry === undefined) {
        new Notice(t("notice.notSyncable", wikiPath));
        return;
      }
      const outcome = await service.pullOne(entry);
      new Notice(describePullOutcome(outcome, wikiPath));
    } catch (err) {
      new Notice(describeError(err));
    }
  }
}
