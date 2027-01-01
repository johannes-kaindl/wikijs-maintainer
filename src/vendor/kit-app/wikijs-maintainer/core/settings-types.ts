// vendored from obsidian-kit@0.178.0, src/apps/wikijs-maintainer/core/settings-types.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Settings-Datentyp und Merge. Pure — der Tab in src/obsidian/settings.ts rendert
// diese Wahrheit, definiert sie aber nicht.
import { parseInsecureHosts } from "../../../kit/insecure-hosts";
import { normalizeVaultDir } from "../../../kit/vault-path";
import { clampIntField, validateSettings } from "../../../kit/settings_schema";

export interface WikijsSettings {
  /** Basis-URL der Instanz, ohne /graphql. */
  baseUrl: string;
  apiKey: string;
  /** Der Nutzer hat den Schlüssel bewusst geleert (wandert per Sync): ein anderes Gerät holt seinen Klartext-Altwert dann nicht zurück. */
  apiKeyCleared: boolean;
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
  /** Hosts (`host:port`), an die der Nutzer den Schlüssel auch über unverschlüsseltes http schicken lässt. Gilt nur für genau diesen Host. */
  insecureHttpHosts: string[];
  /** Salz der Schlüsselbund-Kennung (`ensureVaultSalt`); kein Geheimnis, wandert mit dem Vault. */
  vaultSalt: string;
  /** Kennung, unter der der Schlüssel liegt, und die ältere für Geräte, die noch nicht umgestellt haben (`adoptLinkedSecret`). */
  apiKeySecretId: string;
  apiKeyPreviousSecretId: string;
}

/** Frühere Kennung ohne Vault-Salz (am Telefon womöglich für alle Vaults gemeinsam, siehe `secret-link`). Nur noch Quelle der Übernahme. */
export const API_KEY_SECRET_ID = "wikijs-maintainer-api-key";

export const TIMEOUT_SEC_MIN = 5;
export const TIMEOUT_SEC_MAX = 120;

export const DEFAULT_SETTINGS: WikijsSettings = {
  baseUrl: "",
  apiKey: "",
  apiKeyCleared: false,
  syncRoot: "_published",
  locale: "de",
  requiredFields: "",
  snapshotFolder: "",
  timeoutSec: 30,
  insecureHttpHosts: [],
  vaultSalt: "",
  apiKeySecretId: "",
  apiKeyPreviousSecretId: "",
};

/** Ordnerangaben ohne Schraegstrich am Ende (D7: das Ordnerfeld der Einstellungen schreibt keinen, ein aelterer Textwert kann ihn tragen). Auch Leerraum um den Wert faellt; ein blosses „/“ bleibt, wie es ist. */
function withoutTrailingSlash(folder: string): string {
  const trimmed = folder.trim();
  return normalizeVaultDir(trimmed) || trimmed;
}

export function mergeWikijsSettings(raw: unknown): WikijsSettings {
  const merged = validateSettings(DEFAULT_SETTINGS, raw, {
    timeoutSec: clampIntField(TIMEOUT_SEC_MIN, TIMEOUT_SEC_MAX),
    insecureHttpHosts: parseInsecureHosts,
  });
  return { ...merged, baseUrl: merged.baseUrl.trim(), syncRoot: withoutTrailingSlash(merged.syncRoot), snapshotFolder: withoutTrailingSlash(merged.snapshotFolder) };
}
