// vendored from obsidian-kit@0.172.0, src/apps/wikijs-maintainer/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Wiki.js Maintainer als App im Kit: synchronisiert einen Vault-Ordner per GraphQL mit einer Wiki.js-2.x-Instanz.
 *  Das Plugin im Repo trägt nur Manifest, `main.ts` (Klasse `extends Plugin`, ruft `mountWikijsMaintainer`) und `styles.css` (Kopie von `WIKIJS_MAINTAINER_CSS`).
 *  Kein Export über das Haupt-Barrel; vendort wird `src/apps/wikijs-maintainer/` über `tools/kit-sync` nach `src/vendor/kit-app/wikijs-maintainer/`. */
import type { Plugin } from "obsidian";
import { initPluginLanguage } from "../../kit-obsidian/plugin-language";
import type { WikijsSettings } from "./core/settings-types";
import { WikijsController } from "./obsidian/controller";
import { WIKIJS_MAINTAINER_STRINGS, START_OVER } from "./strings";
import { watchExternalSettings } from "../../kit-obsidian/external-settings";

export { WIKIJS_MAINTAINER_STRINGS, WIKIJS_MAINTAINER_STRINGS_EN, WIKIJS_MAINTAINER_STRINGS_DE } from "./strings";
export { WikijsController } from "./obsidian/controller";

/** Was `mountWikijsMaintainer` am Plugin-Objekt bereitstellt (die Naht für GUI-Smoke und Aufnahme-Treiber). */
export interface WikijsMaintainerSeam {
  settings: WikijsSettings;
  saveSettings(): Promise<void>;
  testConnection(): Promise<void>;
}

/** Registriert Texte, Einstellungen, Einstellungs-Tab, Status-Ansicht und Befehle. Aufrufort: `onload`. */
export async function mountWikijsMaintainer(plugin: Plugin): Promise<WikijsController> {
  // Die Sprache vor jedem sichtbaren Text: Obsidian liest Befehlsnamen nur beim Registrieren.
  initPluginLanguage({ strings: WIKIJS_MAINTAINER_STRINGS });
  const ctl = new WikijsController(plugin);
  Object.defineProperties(plugin, {
    settings: { get: () => ctl.settings, set: (v: WikijsSettings) => { ctl.settings = v; }, configurable: true },
    saveSettings: { value: () => ctl.saveSettings(), configurable: true },
    testConnection: { value: () => ctl.testConnection(), configurable: true },
  });
  // Vor dem ersten loadData: Sync vom anderen Gerät neu einlesen (Kit `external-settings`).
  const external = watchExternalSettings(plugin, () => ctl.settings, (data) => ctl.reloadSettings(data), { startOver: START_OVER });
  await external.start(() => ctl.start());
  return ctl;
}
