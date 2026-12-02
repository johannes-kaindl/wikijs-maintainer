// Die Einstellungsseite ist deklarativ (`getSettingDefinitions()`, Floor 1.15.1): der Host zeichnet
// daraus und fuehrt die Zeilen in seiner Settings-Suche. Ein eigenes `display()` gibt es nicht.

import { PluginSettingTab, type App, type Setting, type SettingDefinitionItem } from "obsidian";
import { t } from "../vendor/kit/i18n";
import { githubHelpUrls, helpSettingDefinition } from "../vendor/kit-obsidian/help-setting";
import {
  TIMEOUT_SEC_MAX,
  TIMEOUT_SEC_MIN,
  TIMEOUT_SEC_STEP,
  type WikijsSettings,
} from "../core/settings-types";
import type WikijsMaintainerPlugin from "../main";

export class WikijsSettingsTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: WikijsMaintainerPlugin,
  ) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem<keyof WikijsSettings>[] {
    return [
      // §8 Hilfe-Zeile: erstes Element.
      helpSettingDefinition({
        ...githubHelpUrls("wikijs-maintainer"),
        texts: {
          name: t("settings.help.name"),
          desc: t("settings.help.desc"),
          openDocs: t("settings.help.openDocs"),
          reportIssue: t("settings.help.reportIssue"),
        },
      }),
      {
        name: t("settings.url"),
        desc: t("settings.url.desc"),
        control: { type: "text", key: "baseUrl", placeholder: t("settings.url.placeholder") },
      },
      {
        name: t("settings.key"),
        desc: t("settings.key.desc"),
        // Sprachfreie Suchbegriffe: ein maskiertes Feld ist nur ueber die Beschriftung zu finden,
        // und die haengt an der UI-Sprache (Muster yijing-oracle, REGISTRY § Settings).
        aliases: ["api key", "api-key", "apikey", "token", "bearer", "schluessel", "schlüssel"],
        // Hatch statt Control: die deklarative API kennt keinen Passwort-Typ
        // (`SettingTextControl` traegt nur `type: 'text'` und `placeholder`). Maskieren geht nur
        // ueber `inputEl`.
        render: (setting: Setting) => {
          setting.addText((tx) => {
            tx.inputEl.type = "password";
            tx.setValue(this.plugin.settings.apiKey);
            tx.onChange((v) => this.setControlValue("apiKey", v));
          });
        },
      },
      {
        name: t("settings.root"),
        desc: t("settings.root.desc"),
        control: { type: "folder", key: "syncRoot" },
      },
      {
        name: t("settings.snapshots"),
        desc: t("settings.snapshots.desc"),
        control: { type: "text", key: "snapshotFolder", placeholder: t("settings.snapshots.placeholder") },
      },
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
      {
        name: t("settings.test"),
        desc: t("settings.test.desc"),
        aliases: ["connection", "verbindung", "test", "ping"],
        render: (setting: Setting) => {
          setting.addButton((b) => b.setButtonText(t("settings.test.button")).onClick(() => void this.plugin.testConnection()));
        },
      },
      {
        name: t("settings.timeout"),
        control: {
          type: "slider",
          key: "timeoutSec",
          min: TIMEOUT_SEC_MIN,
          max: TIMEOUT_SEC_MAX,
          step: TIMEOUT_SEC_STEP,
          displayFormat: (v: number) => t("settings.timeout.sec", v),
        },
      },
    ];
  }

  getControlValue(key: string): unknown {
    return this.plugin.settings[key as keyof WikijsSettings];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    (this.plugin.settings as unknown as Record<string, unknown>)[key] = value;
    await this.plugin.saveSettings();
  }
}
