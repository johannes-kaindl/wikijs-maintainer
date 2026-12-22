// vendored from obsidian-kit@0.161.1, src/apps/wikijs-maintainer/obsidian/controller.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Verdrahtung der App: Einstellungen, Befehle, Status-Ansicht und die vier Abläufe (Push, Push all, Pull, Bestand übernehmen).
import { baseName } from "../../../kit/rel-path";
import { Notice, type App, type Plugin, type TFile, type WorkspaceLeaf } from "obsidian";
import { pluginDir } from "../../../kit-obsidian/plugin-dir";
import { openSidebarView } from "../../../kit-obsidian/sidebar-view";
import { t } from "../../../kit/i18n";
import { allowsInsecureHttp } from "../../../kit/insecure-hosts";
import { API_KEY_SECRET_ID, mergeWikijsSettings, type WikijsSettings } from "../core/settings-types";
import { effectiveWikiPath } from "../core/paths";
import { WikijsSettingsTab } from "./settings-tab";
import { SyncService } from "./sync-service";
import { splitList } from "../../../kit/split-list";
import { SnapshotStore } from "./snapshot-store";
import { safeFileName } from "../../../kit-obsidian/safe-file-name";
import { WikiClient } from "../../../kit-obsidian/wikijs-client";
import { WIKI_MESSAGES } from "./wiki-messages";
import { askConflict } from "./conflict-modal";
import { askRemoval } from "./removal-modal";
import { askImport } from "./import-modal";
import { WikijsStatusView, VIEW_TYPE_WIKIJS_STATUS } from "./status-view";
import { describeError, describeOutcome, describePullOutcome } from "./describe-outcome";
import { formatImportReport, formatReport } from "./format-report";
import { loadSecretValue, persistSecretValue } from "../../../kit/secret-value";
import { obsidianSecretStore, secretStorageAvailable } from "../../../kit-obsidian/secrets";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { ensureVaultFolder } from "../../../kit-obsidian/vault-folder";
import { vaultDirname } from "../../../kit/vault-path";
import { createExclusive } from "../../../kit-obsidian/path-reservation";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { swapNote } from "../../../kit/note-edit";
import type { CliRegistration } from "../../../kit-obsidian/cli-actions";
import { registerWikijsCli } from "./cli";

/** Zustand und Abläufe der App: Einstellungen, Schlüsselbund, Befehle, Dienst-Aufbau. Fachlogik lebt in `../core/`. */
export class WikijsController {
  settings: WikijsSettings = mergeWikijsSettings(null);
  /** Was die Anmeldung am Obsidian-CLI ergeben hat; gesetzt in `start()`. */
  cli!: CliRegistration;

  private settingTab: WikijsSettingsTab | null = null;

  constructor(readonly plugin: Plugin) {}

  get app(): App {
    return this.plugin.app;
  }

  /** Der eine Prüfweg für das Gespeicherte: Start und externe Änderung. */
  private async readSettings(raw: unknown): Promise<void> {
    this.settings = mergeWikijsSettings(raw);
    // Der API-Schluessel gehoert in Obsidians Schluesselbund (seit minAppVersion 1.15.1
    // immer da), nicht in data.json (Klartext, wandert mit jedem Vault-Sync). Ein Altwert aus
    // data.json wird beim ersten Laden hinuebergeschrieben und dort geleert; im Speicher steht
    // er weiterhin, damit die Netzwege ihn wie bisher unter `settings.apiKey` finden.
    const apiKeyLoad = loadSecretValue(this.settings.apiKey, this.secretStore(), API_KEY_SECRET_ID);
    this.settings.apiKey = apiKeyLoad.value;
    if (apiKeyLoad.error !== undefined) console.warn(`wikijs-maintainer: API key stays in data.json — ${apiKeyLoad.error}`);
    if (apiKeyLoad.dirty) await this.saveSettings();
  }

  /** data.json kam von außen (Sync): derselbe Prüfweg wie beim Start; abhängige Zustände und der Einstellungs-Tab ziehen nach. */
  async reloadSettings(data: Record<string, unknown>): Promise<void> {
    await this.readSettings(data);
    this.settingTab?.update();
  }

  /** Lädt die Einstellungen und registriert Einstellungs-Tab, Status-Ansicht, Befehle und CLI-Aktionen. Die Sprache muss vorher stehen (`mountWikijsMaintainer`). */
  async start(): Promise<void> {
    await this.readSettings(await this.plugin.loadData());
    this.settingTab = new WikijsSettingsTab(this.app, this);
    this.plugin.addSettingTab(this.settingTab);

    // Dienst wird pro Leaf frisch via buildService() erzeugt (s. Kommentar dort) --
    // die View haelt nur den Fabrikator, keinen fixen Dienst.
    this.plugin.registerView(VIEW_TYPE_WIKIJS_STATUS, (leaf: WorkspaceLeaf) => new WikijsStatusView(leaf, () => this.buildService()));

    this.plugin.addCommand({
      id: "show-sync-status",
      name: t("command.showStatus"),
      callback: () => void this.activateStatusView(),
    });

    this.plugin.addCommand({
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

    this.plugin.addCommand({
      id: "push-all-changes",
      name: t("command.pushAll"),
      callback: () => void this.pushAll(),
    });

    this.plugin.addCommand({
      id: "import-existing",
      name: t("command.import"),
      callback: () => void this.importExisting(),
    });

    this.plugin.addCommand({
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

    this.cli = registerWikijsCli(this.plugin, this);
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
    await this.plugin.saveData({ ...this.settings, apiKey: stored.persisted });
  }

  // Minor-Befund „Verwaister i18n-Schluessel notice.noUrl": ohne Wiki-URL/API-Key baut
  // der Client trotzdem einen Endpunkt ("/graphql") und der Nutzer sieht einen
  // Transportfehler statt einer klaren Ansage. Der Guard steht am Anfang jedes Ablaufs,
  // der das Wiki anspricht -- vor jedem Aufbau eines Dienstes/Clients.
  hasCredentials(): boolean {
    return this.settings.baseUrl.trim() !== "" && this.settings.apiKey.trim() !== "";
  }

  // Wiederverwendet eine bereits offene Status-Ansicht statt eine zweite zu
  // oeffnen -- ansonsten haeuften sich bei jedem Command-Aufruf weitere Leaves.
  async activateStatusView(): Promise<void> {
    if (!this.hasCredentials()) {
      new Notice(t("notice.noUrl"));
      return;
    }
    await openSidebarView(this.app.workspace, VIEW_TYPE_WIKIJS_STATUS);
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
      allowInsecureHttp: allowsInsecureHttp(this.settings.baseUrl, this.settings.insecureHttpHosts),
      messages: WIKI_MESSAGES,
    });
  }

  /** Die Probe hinter "Verbindung testen" (Einstellungs-Tab und CLI): listet die Seiten der eingestellten Sprache und liefert ihre
   *  Anzahl. Prueft damit URL, Schluessel und Erreichbarkeit in einem Zug; wirft `WikiError`. */
  async probeConnection(): Promise<number> {
    return (await this.buildClient().listPages()).length;
  }

  /** "Verbindung testen" im Einstellungs-Tab; Fehler laufen durch `describeError`. */
  async testConnection(): Promise<void> {
    if (!this.hasCredentials()) {
      new Notice(t("notice.noUrl"));
      return;
    }
    try {
      const pages = await this.probeConnection();
      new Notice(t("notice.connected", pages, this.settings.locale));
    } catch (err) {
      new Notice(describeError(err));
    }
  }

  buildService(): SyncService {
    return new SyncService({
      client: this.buildClient(),
      store: new SnapshotStore(this.app.vault.adapter, pluginDir(this.plugin), this.settings.snapshotFolder),
      vault: this.app.vault,
      syncRoot: () => this.settings.syncRoot,
      safeName: (name) => safeFileName(this.app, name, { caller: this.plugin.manifest.id }).name,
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
      writeNote: async (vaultPath: string, content: string, expected: string | null): Promise<boolean> => {
        const folder = await ensureVaultFolder(this.app, vaultDirname(vaultPath));
        if (!folder.ok) throw new Error(folder.message);
        const name = baseName(vaultPath);
        const target = folder.path === "" ? name : `${folder.path}/${name}`;
        const existing = this.app.vault.getFileByPath(target);
        if (expected === null) {
          // Neue Seite: nie über eine Datei schreiben, die der Plan nicht kannte. Reserviert, weil `vault.create` sonst still überschriebe.
          return existing === null && (await createExclusive(this.app, target, content)) !== null;
        }
        if (existing === null) return false;
        const result = await swapNote(obsidianWritePorts(this.app), target, expected, content);
        if (result.kind === "error") throw result.error;
        return result.kind !== "stale";
      },
    });
  }

  async pushCurrent(file: TFile): Promise<void> {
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
  async pushAll(): Promise<void> {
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
  async importExisting(): Promise<void> {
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
  // Vault-Pfad, der Command erreicht also nur Seiten mit lokaler Notiz. `new-remote`-Seiten
  // haben noch keine; sie holt der Pull-Knopf der Status-Ansicht (`status-view.ts`).
  async pullCurrent(file: TFile): Promise<void> {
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
