// Woher der GUI-Smoke Wiki-URL und API-Schlüssel der echten Wiki.js-Instanz nimmt (Muster paperless-storage).
// Der Schlüssel bleibt im Speicher: Der Treiber legt ihn nie in `data.json` oder in den Schlüsselbund der Test-Instanz.
//
// Der Eintrag im macOS-Anmelde-Schlüsselbund trägt die Wiki-URL als Konto und den API-Schlüssel als Passwort.
// Grenze: Jedes Programm unter demselben Benutzer kann ihn weiter über `security` abfragen.

export const SCHLUESSELBUND_DIENST = "wikijs-maintainer-smoke";

export interface Zugang {
  baseUrl: string;
  apiKey: string;
}

/** Ruft `security <args>` und liefert stdout; wirft bei Exit ungleich 0. */
export type Security = (args: string[]) => string;

export function zugangAusSchluesselbund(dienst: string, security: Security): Zugang {
  // `-w` ohne Wert am Ende: `security` fragt den Schlüssel verdeckt ab, er steht in keiner Shell-Historie.
  const anlegen = `security add-generic-password -U -s ${dienst} -a <Wiki-URL> -w`;
  let attribute: string;
  let apiKey: string;
  try {
    attribute = security(["find-generic-password", "-s", dienst]);
    apiKey = security(["find-generic-password", "-s", dienst, "-w"]).replace(/\r?\n$/, "");
  } catch {
    throw new Error(`Kein lesbarer Eintrag „${dienst}“ im Schlüsselbund. Anlegen (fragt den Schlüssel verdeckt ab):\n${anlegen}`);
  }
  const baseUrl = /"acct"<blob>="([^"]*)"/.exec(attribute)?.[1] ?? "";
  if (!/^https?:\/\//.test(baseUrl) || apiKey === "") {
    throw new Error(`Der Eintrag „${dienst}“ braucht als Konto die Wiki-URL (http…) und als Passwort den API-Schlüssel:\n${anlegen}`);
  }
  return { baseUrl, apiKey };
}
