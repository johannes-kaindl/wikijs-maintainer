// vendored from obsidian-kit@0.178.0, src/apps/wikijs-maintainer/obsidian/wiki-messages.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { WikiAction, WikiClientMessages } from "../../../kit-obsidian/wikijs-client";

const ACTION: Record<WikiAction, string> = { create: "Anlegen", update: "Aktualisieren", unpublish: "Depublizieren", move: "Verschieben", delete: "Loeschen" };

/** Die Fehlertexte des Clients, wie sie diese App immer zeigte. */
export const WIKI_MESSAGES: WikiClientMessages = {
  badAddress: "Die Adresse des Wikis ist nicht lesbar. Prüfe sie in den Einstellungen; es wurde nichts gesendet.",
  invalidToken: "API-Schlüssel enthält Zeichen außerhalb Latin-1 — Header-Werte sind ByteStrings.",
  insecureHttp: (host) => `Der API-Schlüssel wurde nicht an ${host} geschickt, weil die Adresse unverschlüsselt ist (http). Ist das ein Server im eigenen Netz, erlaube es in den Einstellungen.`,
  timeout: (ms) => `Keine Antwort binnen ${ms} ms`,
  noData: "Antwort ohne data",
  unknownReason: "unbekannter Grund",
  failed: (action, reason) => `${ACTION[action]} fehlgeschlagen: ${reason}`,
  noPage: (action) => `${ACTION[action]} meldete Erfolg ohne Seite`,
  notFound: (id) => `Seite ${id} nicht gefunden`,
};
