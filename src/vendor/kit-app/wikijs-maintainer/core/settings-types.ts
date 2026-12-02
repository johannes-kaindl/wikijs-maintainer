// vendored from obsidian-kit@0.117.0, src/apps/wikijs-maintainer/core/settings-types.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Settings-Datentyp und Merge. Pure — der Tab in src/obsidian/settings.ts rendert
// diese Wahrheit, definiert sie aber nicht.
import { clampIntField, validateSettings } from "../../../kit/settings_schema";

export interface WikijsSettings {
  /** Basis-URL der Instanz, ohne /graphql. */
  baseUrl: string;
  apiKey: string;
  /** Vault-Ordner, dessen Inhalt veroeffentlicht wird. Umzug hinein = Publikations-
   *  entscheidung (Spec § "Ratifizierte Grundentscheidungen"). */
  syncRoot: string;
  /** Wiki.js-Locale der angelegten Seiten. */
  locale: string;
  /** Kommagetrennte Frontmatter-Schluessel, die vor dem Push gesetzt sein muessen. Leer = keine Pruefung. */
  requiredFields: string;
  /** Vault-Ordner fuer die Snapshots; leer = Plugin-Ordner (reist nicht mit dem Vault). */
  snapshotFolder: string;
  timeoutSec: number;
}

/** Feste ID des Schluesselbund-Eintrags: lowercase-alphanumerisch mit Bindestrichen, wie SecretStorage sie verlangt. */
export const API_KEY_SECRET_ID = "wikijs-maintainer-api-key";

export const TIMEOUT_SEC_MIN = 5;
export const TIMEOUT_SEC_MAX = 120;
export const TIMEOUT_SEC_STEP = 5;

export const DEFAULT_SETTINGS: WikijsSettings = {
  baseUrl: "",
  apiKey: "",
  syncRoot: "_published",
  locale: "de",
  requiredFields: "",
  snapshotFolder: "",
  timeoutSec: 30,
};

export function mergeWikijsSettings(raw: unknown): WikijsSettings {
  return validateSettings(DEFAULT_SETTINGS, raw, { timeoutSec: clampIntField(TIMEOUT_SEC_MIN, TIMEOUT_SEC_MAX) });
}
