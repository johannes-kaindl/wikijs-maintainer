// vendored from obsidian-kit@0.169.0, src/apps/wikijs-maintainer/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Einstellungsseite ist deklarativ (`getSettingDefinitions()`, Floor 1.15.1): der Host zeichnet
// daraus und fuehrt die Zeilen in seiner Settings-Suche. Ein eigenes `display()` gibt es nicht.
// Die Seite baut die Kit-Uebersicht aus den Bereichen von `areas()` (Einstellungs-Angleichung Runde 2): unter 20 Zeilen
// eine Seite mit Abschnitten, Hilfe-Zeile oben.

import { PluginSettingTab, type App, type SettingDefinitionItem } from "obsidian";
import { getLang, t } from "../../../kit/i18n";
import { insecureHostOf, withInsecureHost } from "../../../kit/insecure-hosts";
import { createConnectionTest } from "../../../kit-obsidian/connection-test-setting";
import { obsidianSecretStore, secretStorageAvailable } from "../../../kit-obsidian/secrets";
import { secretSettingDefinition } from "../../../kit-obsidian/secret-setting";
import { installSettingsOverviewRefresh, settingsOverviewDefinitions, type SettingsArea } from "../../../kit-obsidian/settings-overview";
import { shortcutTimeoutDefinition } from "../../../kit-obsidian/shortcut-settings";
import {
  DEFAULT_SETTINGS,
  TIMEOUT_SEC_MAX,
  TIMEOUT_SEC_MIN,
  type WikijsSettings,
} from "../core/settings-types";
import type { WikijsController } from "./controller";
import { apiKeyIdFor } from "./controller";
import { describeError } from "./describe-outcome";

/** Schluessel, deren Aenderung ein frueheres Testergebnis veraltet (Adresse, Zugang, Sprache der Probe). */
const CONNECTION_KEYS: ReadonlySet<string> = new Set(["baseUrl", "apiKey", "locale", "insecureHttpHosts"]);

export class WikijsSettingsTab extends PluginSettingTab {
  /** „Verbindung testen“: einmal je Tab, damit Ergebnis und laufender Test ein `update()` ueberleben (Kit `createConnectionTest`). */
  private readonly connection = createConnectionTest({
    lang: this.lang(),
    desc: t("settings.test.desc"),
    test: async () => {
      if (!this.ctl.hasCredentials()) return { ok: false, message: t("notice.noUrl") };
      try {
        return { ok: true, message: t("notice.connected", await this.ctl.probeConnection(), this.ctl.settings.locale) };
      } catch (err) {
        return { ok: false, message: describeError(err) };
      }
    },
  });

  constructor(
    app: App,
    private readonly ctl: WikijsController,
  ) {
    super(app, ctl.plugin);
    installSettingsOverviewRefresh(this, () => this.areas());
  }

  private lang(): "en" | "de" { return getLang() === "de" ? "de" : "en"; }

  getSettingDefinitions(): SettingDefinitionItem<keyof WikijsSettings>[] {
    return settingsOverviewDefinitions({ help: { repo: "wikijs-maintainer" }, areas: this.areas(), lang: this.lang() }) as SettingDefinitionItem<keyof WikijsSettings>[];
  }

  /** Die Bereiche der Seite: ein Fachbereich fuer das Verhalten beim Abgleich, dann Ablage und Verbindung. */
  private areas(): SettingsArea[] {
    return [
      {
        kind: "fach", name: t("settings.area.sync"), desc: t("settings.area.sync.desc"),
        items: [
          {
            name: t("settings.requiredFields"),
            desc: t("settings.requiredFields.desc"),
            control: { type: "text", key: "requiredFields", placeholder: t("settings.requiredFields.placeholder") },
          },
          {
            name: t("settings.locale"),
            desc: t("settings.locale.desc"),
            control: { type: "text", key: "locale", placeholder: t("settings.locale.placeholder") },
          },
        ],
      },
      {
        kind: "storage",
        items: [
          {
            name: t("settings.root"),
            desc: t("settings.root.desc"),
            control: { type: "folder", key: "syncRoot" },
          },
          {
            // D7: Ordnerfeld mit Autocomplete statt Textfeld; ein Schraegstrich am Ende wird beim Laden entfernt (`mergeWikijsSettings`).
            name: t("settings.snapshots"),
            desc: t("settings.snapshots.desc"),
            control: { type: "folder", key: "snapshotFolder", placeholder: t("settings.snapshots.placeholder") },
          },
        ],
      },
      {
        kind: "connection",
        items: [
          {
            name: t("settings.url"),
            desc: t("settings.url.desc"),
            control: { type: "text", key: "baseUrl", placeholder: t("settings.url.placeholder") },
          },
          // Nur bei http an einen fremden Rechner da (weggelassen statt per `visible` versteckt, vault-crews): ohne Freigabe geht der Schlüssel nicht hinaus.
          ...this.insecureItems(),
          // K3: Geheimnis-Zeile aus dem Kit. Der Schluesselbund ist die Ablage (Floor 1.15.1: immer da); `data.json` bekommt den Wert nie (`saveSettings` des Controllers).
          secretSettingDefinition({
            name: t("settings.key"),
            desc: this.ctl.keyInFile ? `${t("settings.key.desc")} ${t("settings.key.inFile")}` : t("settings.key.desc"),
            // Sprachfreie Suchbegriffe: ein maskiertes Feld ist nur ueber die Beschriftung zu finden, und die haengt an der UI-Sprache.
            aliases: ["api key", "api-key", "apikey", "token", "bearer", "schluessel", "schlüssel"],
            store: secretStorageAvailable(this.app) ? obsidianSecretStore(this.app) : null,
            id: apiKeyIdFor(this.ctl.settings),
            value: () => this.ctl.settings.apiKey,
            onChange: async (value) => {
              this.ctl.settings.apiKey = value;
              // Leer heißt bewusst geleert: die Marke wandert per Sync, ein anderes Gerät holt seinen Klartext-Altwert dann nicht zurück.
              this.ctl.settings.apiKeyCleared = value === "";
              // Neu getippt: der Wert gehört der festen Kennung, die alte wird nicht mehr zurückgeholt.
              this.ctl.settings.apiKeySecretId = apiKeyIdFor(this.ctl.settings);
              this.ctl.settings.apiKeyPreviousSecretId = "";
              this.connection.reset();
              await this.ctl.saveSettings();
            },
            onClearFailed: async () => {
              this.connection.reset();
              await this.ctl.clearApiKey();
            },
            lang: this.lang(),
          }),
          // K4: Knopf mit Ergebnis nach UI-STANDARD §8 (Status-Indikator) statt einer fluechtigen Meldung.
          this.connection.definition(),
          // D8: Zeitlimit in Sekunden; gespeichert wird hier ohnehin in Sekunden (`timeoutSec`), keine Umrechnung.
          shortcutTimeoutDefinition<keyof WikijsSettings>({
            key: "timeoutSec", defaultSeconds: DEFAULT_SETTINGS.timeoutSec, minSeconds: TIMEOUT_SEC_MIN, maxSeconds: TIMEOUT_SEC_MAX, desc: t("settings.timeout.desc"), lang: this.lang(),
          }),
        ],
      },
    ];
  }

  private insecureItems(): SettingDefinitionItem<keyof WikijsSettings>[] {
    const host = insecureHostOf(this.ctl.settings.baseUrl);
    if (host === null) return [];
    return [{ name: t("settings.insecureHttp", host), desc: t("settings.insecureHttp.desc"), control: { type: "toggle", key: "insecureHttpHosts" } }];
  }

  getControlValue(key: string): unknown {
    if (key === "insecureHttpHosts") {
      const host = insecureHostOf(this.ctl.settings.baseUrl);
      return host !== null && this.ctl.settings.insecureHttpHosts.includes(host);
    }
    return this.ctl.settings[key as keyof WikijsSettings];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    if (key === "insecureHttpHosts") {
      const host = insecureHostOf(this.ctl.settings.baseUrl);
      if (host === null) return;
      this.ctl.settings.insecureHttpHosts = withInsecureHost(this.ctl.settings.insecureHttpHosts, host, value === true);
      this.connection.reset();
      await this.ctl.saveSettings();
      return;
    }
    (this.ctl.settings as unknown as Record<string, unknown>)[key] = value;
    if (CONNECTION_KEYS.has(key)) this.connection.reset();
    await this.ctl.saveSettings();
  }
}
