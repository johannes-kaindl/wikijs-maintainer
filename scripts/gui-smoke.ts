/**
 * GUI-Smoke-Treiber — fährt die mechanisch entscheidbaren Punkte aus `docs/SMOKE.md`
 * gegen ein **laufendes** Obsidian und einen **lokalen Wiki.js-Stub** (`scripts/demo-wikijs.ts`).
 * Mit `--live` fährt er stattdessen gegen die in den Plugin-Einstellungen konfigurierte echte Instanz, mit `--echt` gegen die
 * Instanz aus dem macOS-Schlüsselbund (`scripts/smoke-zugang.ts`).
 *
 * Warum getrackt (CORE-TEST-02 b): Der erste Hand-Durchlauf am 2026-08-12 kam bis
 * Punkt 11 und fand dort einen echten Fehler — `pages.update` verlangt `content` und
 * `tags`, obwohl das Schema sie als optional führt. Kein Unit-Test konnte das sehen,
 * weil keiner gegen eine echte Instanz läuft. Eine Prüfung, die nur von Hand
 * existiert, wird beim nächsten Release nicht wieder gefahren.
 *
 * Was er prüft, das die vitest-Suite strukturell nicht kann: den echten
 * Settings-Tab, die echte Status-Ansicht im DOM, und vor allem die **echten
 * Antworten von Wiki.js** — dort saßen beide bisher gefundenen Fehler. Der Stub bildet diese
 * Antworten und ihre Eigenheiten nach (Kopfkommentar dort), ersetzt aber nicht den Beweis gegen
 * eine echte Instanz; die Bilanz weist den Lauf deshalb als „gegen Stub“ aus.
 *
 * ## Voraussetzung
 *
 * Lauf: `tools/obsidian-cdp/messlauf.sh` (Dach, README § Messlauf in einem Aufruf) startet die Zweitinstanz, hält den Lock (`--exclusive focus`, davor, mit `export`)
 * und räumt auf; das Rezept steht nur dort. Für diesen Treiber: `REPO=wikijs-maintainer SETUP_BEFEHL='npm run shots -- --setup'`.
 *
 * Das Smoke-Ziel ist standardmäßig der **Stub**: der Treiber startet ihn im eigenen Prozess (Port 0). Mit `--echt` kommen
 * Wiki-URL und API-Schlüssel aus dem Schlüsselbund-Eintrag `wikijs-maintainer-smoke`. In beiden Fällen bleibt der Schlüssel im
 * Speicher der Instanz: Der Treiber fängt `saveData` und den Schlüsselbund-Eintrag des Plugins für den Lauf ab, weder
 * `data.json` noch der Schlüsselbund der Test-Instanz sehen ihn (Punkt 18). `--probe-zugang` fährt den Schlüsselbund-Weg mit
 * erfundenen Werten gegen den Stub (Eintrag anlegen, lesen, entfernen). Mit `--live` sind Wiki-URL und API-Schlüssel der
 * **echten Instanz** aus den Plugin-Einstellungen das Ziel; fehlen sie, ist jeder Prüfpunkt „nichts gemessen“ (Exit 1).
 *
 * ```bash
 * # einmal anlegen (fragt den Schlüssel verdeckt ab):
 * security add-generic-password -U -s wikijs-maintainer-smoke -a https://… -w
 * npm run smoke:gui -- --port <port> --echt
 * npm run smoke:gui -- --port <port> --umgebung     # Wegwerf-Instanz: WIKIJS_URL + WIKIJS_TOKEN aus der Umgebung
 * npm run smoke:gui -- --port <port>                # gegen Stub, Vault-Name: wikijs-maintainer
 * npm run smoke:gui -- --port <port> --live         # gegen die konfigurierte Wiki-Instanz
 * npm run smoke:gui -- --port <port> --keep         # Testnotizen stehen lassen
 * ```
 *
 * ⚠️ Mit `--echt` und `--live` schreibt der Treiber in die konfigurierte Wiki-Instanz; gegen den Stub in dessen
 * Speicher. Er legt ausschließlich Seiten unter dem Präfix `zz-smoke-` an und löscht sie im
 * `finally` wieder — auch nach einem Abbruch. Er fasst keine andere Seite an.
 *
 * ⚠️ Chromium drosselt das Rendering nicht-fokussierter Fenster: ohne Fokus bleibt das
 * DOM leer und man debuggt ein Phantom (CORE-TEST-02).
 */


// Die CDP-Brücke liegt seit 2026-08-16 zentral im Dach (tools/obsidian-cdp/) und wird
// importiert, nicht vendored: sie ist plugin-neutral und lief zuvor byte-identisch in
// sechs Repos. Fehlt das Dach (fremder Checkout), bricht esbuild beim Auflösen ab — das
// ist die gewollte Meldung. Was ihr fehlt, wird DORT ergänzt, nicht hier nachgebaut.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cwd } from "node:process";
import { Cdp, attachTo, beimAbbruch, bereiteInstanzVor, clearNotices, istAbgebrochen, ladePluginNeu, pollUntil, requireVisible, schliesseDialog, schliesseEinstellungen } from "../../../tools/obsidian-cdp/cdp.js";
import { mobilAus, mobilEin } from "../../../tools/obsidian-cdp/chat-layout.js";
import { capture } from "../../../tools/obsidian-cdp/shot.js";
import { createBilanz, parseArgs, runDriver } from "../../../tools/obsidian-cdp/bilanz.js";
import { startWikiStub, type RunningWikiStub } from "./demo-wikijs.js";
import { SCHLUESSELBUND_DIENST, zugangAusSchluesselbund, type Security, type Zugang } from "./smoke-zugang.js";

const PLUGIN_ID = "wikijs-maintainer";
const STATUS_VIEW = "wikijs-status";
/** Ausdruck in der App für die Kennung des Schlüsselbund-Eintrags: die mit Vault-Salz aus den Einstellungen, vor deren Einführung die feste. */
const API_KEY_ID_EXPR = `(app.plugins.plugins["wikijs-maintainer"].settings.apiKeySecretId || "wikijs-maintainer-api-key")`;

/** Alle Wiki-Pfade und Vault-Dateien des Smokes tragen dieses Präfix. Das ist die
 *  Zusicherung an den Maintainer: der Treiber fasst nichts an, was nicht ihm gehört —
 *  und das `finally` weiß, was es aufräumen darf. */
const PREFIX = "zz-smoke";

// --- Prüfpunkte -------------------------------------------------------------

/** Soll-Liste (Nenner, CORE-TEST-19): ein Punkt, der nie aufgezeichnet wird, zählt als „nichts gemessen“. */
const PUNKTE = [
  "00. Plugin geladen, Wiki-URL und API-Schlüssel stehen in den Plugin-Einstellungen (gegen Stub: vom Treiber gesetzt)",
  "0a. apiKey trägt keinen liegen gebliebenen Test-Wert aus einem abgebrochenen Vorlauf",
  "0b. API-Schlüssel ist header-tauglich (Latin-1/ByteString)",
  "1. Push legt die Seite im Wiki an",
  "2. Zweiter Push aktualisiert, ohne zu doppeln",
  "3. Depublizieren macht die Seite unsichtbar (Historie bleibt)",
  "14. Sichtbarkeit: wiki_published: false bleibt über mehrere Pushs mit Inhaltsänderung unsichtbar",
  "4. Slug-Kollision: Warnblock da, Push für die Zeile gesperrt",
  "5. Mehrdeutiger Name: Hinweisblock da, Push bleibt möglich",
  "6. Falscher Schlüssel: Meldung benennt die Authentifizierung",
  "9. Belegter Slug, eigene Seite: Übernehmen räumt die Zeile ab (SMOKE 12)",
  "10. Belegter Slug, fremde Seite: Übernehmen bleibt aus, Wiki unangetastet (SMOKE 13)",
  "11. Verwaister Snapshot: Verwerfen räumt die Zeile ab (SMOKE 14)",
  "12. Kein stiller Abbruch bei extern gelöschter Notiz (SMOKE 15)",
  "13. Keine rohen i18n-Schlüssel in Commands und Status-Ansicht",
  "15. Umbenannte Notiz: Seite wird verschoben (pages.move), Id bleibt, kein Anlegen und kein Entfernen-Dialog",
  "16. Bestand übernehmen: Wiki-Seite wird zur Notiz mit Snapshot, im Wiki wird nichts geschrieben",
  "17. Einstellungsseite: alle Zeilen gezeichnet, Schlüssel maskiert, Eingabe wird gespeichert, „Verbindung testen“ antwortet",
  "18. Der Zugang des Laufs steht weder in data.json noch im Vault noch im Schlüsselbund der Instanz",
  "23. Drift in der Oberfläche: Push nach fremder Änderung überschreibt das Wiki nicht ungefragt",
  "24. Basis-URL mit Leerzeichen am Rand: Verbindung steht, nach dem Neuladen ist sie getrimmt",
  "25. Echtes Speichern: der API-Schlüssel steht nicht in data.json",
  "26. Entfernen einer im Wiki geänderten Seite: Dialog sagt es, Behalten ist Hauptknopf, das Wiki bleibt unberührt",
  "27. Titel im Wiki geändert, dann Pull und Push: der Push fragt, der Titel im Wiki bleibt",
  "28. Notiz umbenannt und zugleich geändert: der Push nennt die alte Seite und legt ohne Ja keine zweite an",
  "29. Pull in eine Notiz, die nicht in UTF-8 gespeichert ist: die Datei bleibt Byte für Byte, die Meldung nennt den Grund",
  "30. Abfrage aus dem Wiki bleibt in der Notiz Text, ins Wiki geht sie ohne das unsichtbare Zeichen zurück",
  "31. Pull, der nicht gesichert werden kann: die Meldung sagt es, die Datei bleibt",
  "32. Ein anderes Gerät ändert die Wiki-Adresse: der gespeicherte Schlüssel geht nicht dorthin, die Meldung sagt es, zurück auf der alten Adresse gilt er wieder",
] as const;

const bilanz = createBilanz({ punkte: PUNKTE });
const { record } = bilanz;

/** Alle Punkte ab `ab` (Index in PUNKTE) als „nichts gemessen“ mit Grund aufzeichnen. */
function restUnmeasured(ab: number, grund: string): void {
  for (const name of PUNKTE.slice(ab)) bilanz.unmeasured(name, grund);
}

/** Erster Zeichen-Codepunkt > 255 in `s`, oder `null` — Header-Werte sind
 *  ByteStrings (Latin-1); ein Wert darueber laesst `fetch`/`requestUrl` nicht mit
 *  einer fachlichen Meldung scheitern, sondern mit einem WebIDL-Konvertierungsfehler
 *  ("Cannot convert argument to a ByteString …"), lange bevor irgendein Prüfpunkt
 *  greift (gemessen 2026-09-16, Welle 4b: ein von `shots.ts` hinterlassener
 *  "•"-Platzhalter im Vault). */
function firstNonLatin1(s: string): { char: string; codePoint: number; index: number } | null {
  for (let i = 0; i < s.length; i++) {
    const codePoint = s.codePointAt(i) ?? 0;
    if (codePoint > 255) return { char: s[i] ?? "", codePoint, index: i };
  }
  return null;
}

// --- Wiki-Seite der Verifikation --------------------------------------------
// Der Treiber prüft die Wirkung DRÜBEN, nicht die Meldung im Plugin. Eine Notice
// sagt nur, was das Plugin glaubt; die Instanz sagt, was geschehen ist. Genau
// dieser Unterschied war der Fehler vom 2026-08-12: die Antwort meldete einen
// Fehler, die Seite war trotzdem schon geändert.

interface WikiPage {
  id: number;
  path: string;
  title: string;
  isPublished: boolean;
  updatedAt?: string;
  content?: string;
}

class Wiki {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  private async gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const response = await fetch(`${this.baseUrl.replace(/\/+$/, "")}/graphql`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    const payload = (await response.json()) as { data?: T; errors?: { message: string }[] };
    if (payload.errors?.length) throw new Error(`Wiki: ${payload.errors.map((e) => e.message).join("; ")}`);
    if (!payload.data) throw new Error("Wiki: Antwort ohne data");
    return payload.data;
  }

  async list(): Promise<WikiPage[]> {
    const data = await this.gql<{ pages: { list: WikiPage[] } }>(
      `{ pages { list(orderBy: PATH) { id path title isPublished updatedAt } } }`,
    );
    return data.pages.list;
  }

  /** Legt eine Seite DIREKT im Wiki an, am Plugin vorbei — eine Seite, die der Vault nicht kennt
   *  (Ausgangslage von "Bestand uebernehmen"). */
  async create(path: string, title: string, content: string, locale: string): Promise<number> {
    const data = await this.gql<{ pages: { create: { responseResult: { succeeded: boolean; message: string }; page: { id: number } | null } } }>(
      `mutation($content: String!, $description: String!, $path: String!, $tags: [String]!, $title: String!, $locale: String!) {
        pages { create(content: $content, description: $description, editor: "markdown", isPublished: true, isPrivate: false,
                       locale: $locale, path: $path, tags: $tags, title: $title) {
          responseResult { succeeded message } page { id }
        } }
      }`,
      { content, description: "aus dem Wiki", path, tags: ["smoke"], title, locale },
    );
    if (!data.pages.create.responseResult.succeeded || data.pages.create.page === null) {
      throw new Error(`Wiki: Anlegen fehlgeschlagen: ${data.pages.create.responseResult.message}`);
    }
    return data.pages.create.page.id;
  }

  async find(path: string): Promise<WikiPage | undefined> {
    return (await this.list()).find((p) => p.path === path);
  }

  async content(id: number): Promise<string> {
    const data = await this.gql<{ pages: { single: { content: string } | null } }>(
      `query($id: Int!) { pages { single(id: $id) { content } } }`,
      { id },
    );
    return data.pages.single?.content ?? "";
  }

  /** Ändert eine Seite DIREKT im Wiki, am Plugin vorbei — simuliert eine fremde
   *  Bearbeitung. Braucht Punkt 13 (SMOKE.md): "Belegter Slug, fremde Seite" muss
   *  vom Plugin ABGEWIESEN werden, weil `adoptOccupied` Zeichen für Zeichen
   *  vergleicht — dafür muss der Wiki-Inhalt zuerst wirklich abweichen. */
  async setForeignContent(id: number, title: string, content: string): Promise<void> {
    await this.gql(
      `mutation($id: Int!, $content: String!, $description: String!, $tags: [String]!, $title: String!) {
        pages { update(id: $id, content: $content, description: $description, tags: $tags, title: $title, isPublished: true) {
          responseResult { succeeded errorCode message }
        } }
      }`,
      { id, content, description: "smoke", tags: [], title },
    );
  }

  /** Räumt jede Seite ab, die der Smoke angelegt hat — und nur die. */
  async purge(): Promise<number> {
    const mine = (await this.list()).filter((p) => p.path.startsWith(PREFIX));
    for (const page of mine) {
      await this.gql(`mutation($id: Int!) { pages { delete(id: $id) { responseResult { succeeded } } } }`, {
        id: page.id,
      });
    }
    return mine.length;
  }
}

/** Datei aktivieren, Command feuern, auf die Notice als Abschluss-Signal warten.
 *
 *  Drei Lehren aus dem 2026-08-12 in einer Funktion: (1) `openFile` allein genuegt
 *  nicht — die Commands haengen an `getActiveFile()`, und das ist unmittelbar danach
 *  noch nicht gesetzt; der Command tut dann stillschweigend nichts. (2) Nach dem
 *  Feuern eine feste Zeit zu warten ist geraten: langsame Netzantworten machen den
 *  Pruefpunkt rot, ohne dass etwas kaputt ist. Die Notice ist das Signal, dass die
 *  Operation zu Ende ist. (3) Der Rueckgabewert ist ihr Text — er gehoert in die
 *  Detailspalte, sonst steht im Fehlerfall wieder nur eine Zahl da. */
const runCommand = (file: string | null, commandId: string, timeoutMs = 25000): string => `
  ${file === null ? "" : `
  const target = app.vault.getAbstractFileByPath(${JSON.stringify(file)});
  if (!target) return "DATEI FEHLT: " + ${JSON.stringify(file)};
  await app.workspace.getLeaf(false).openFile(target);
  for (let i = 0; i < 40; i++) {
    if (app.workspace.getActiveFile()?.path === ${JSON.stringify(file)}) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (app.workspace.getActiveFile()?.path !== ${JSON.stringify(file)}) return "DATEI WURDE NICHT AKTIV";
  `}
  app.commands.executeCommandById(${JSON.stringify(commandId)});
  const deadline = Date.now() + ${timeoutMs};
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 150));
    const notice = document.querySelector(".notice");
    if (notice) return notice.textContent || "(leere Meldung)";
  }
  return "KEINE MELDUNG binnen ${timeoutMs} ms";
`;

/** `runCommand` ausführen. Vorher räumt die Brücke die Notices weg (`clearNotices`: Hauptfenster UND aktives Dokument), damit eine
 *  Meldung aus einem früheren Schritt nicht als Abschluss dieses Commands gelesen wird. */
async function fuehreCommandAus(cdp: Cdp, file: string | null, commandId: string, timeoutMs?: number): Promise<string> {
  await clearNotices(cdp);
  return cdp.evaluate<string>(runCommand(file, commandId, timeoutMs));
}

const security: Security = (a) => execFileSync("security", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** Dateien unter `ordner` (rekursiv), die `geheimnis` im Klartext tragen. */
function dateienMit(ordner: string, geheimnis: string): string[] {
  return readdirSync(ordner, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .filter((f) => readFileSync(f).includes(geheimnis));
}

/** Bilder der Einstellungsseite (`--bilder <ordner>`): Desktop hell und dunkel, danach Mobil-Emulation hell und dunkel.
 *  Liefert die Verbindung zurück, weil `emulateMobile` Obsidian neu lädt. */
async function einstellungsBilder(cdp: Cdp, port: number, vault: string, ordner: string): Promise<Cdp> {
  mkdirSync(ordner, { recursive: true });
  const schemata = [["hell", "moonstone"], ["dunkel", "obsidian"]] as const;
  const stelle = async (c: Cdp, schema: string): Promise<void> => {
    await c.evaluate(`app.changeTheme(${JSON.stringify(schema)}); await new Promise((r) => setTimeout(r, 600)); return true;`);
  };
  // Öffnet die Seite selbst und wartet auf ihr Fenster: ohne es zeigte das Bild still das Hauptfenster.
  await cdp.evaluate(`app.setting.open(); app.setting.openTabById(${JSON.stringify(PLUGIN_ID)}); return true;`);
  let fenster: Cdp | null = null;
  for (let i = 0; i < 40 && !fenster; i++) {
    await new Promise((r) => setTimeout(r, 250));
    fenster = await attachTo("settings", port, vault);
  }
  if (!fenster) throw new Error("Einstellungsfenster nicht gefunden: keine Einstellungsbilder.");
  await new Promise((r) => setTimeout(r, 1200));
  // Schlüsselfeld ist maskiert; Wiki-URL ist die des Stubs.
  for (const [name, schema] of schemata) {
    await stelle(cdp, schema);
    writeFileSync(join(ordner, `settings-desktop-${name}.png`), await capture(fenster, undefined, 1, { sichtbarPruefen: false }));
  }
  fenster.close();
  await schliesseEinstellungen(cdp);
  const anhaengen = async (): Promise<Cdp> => {
    const neu = await attachTo("workspace", port, vault);
    if (!neu) throw new Error("Hauptfenster nach emulateMobile nicht gefunden");
    await bereiteInstanzVor(neu, { pluginIds: [PLUGIN_ID], nurVault: vault, sprache: "en" });
    return neu;
  };
  const mobil = await mobilEin(cdp, anhaengen);
  try {
    for (const [name, schema] of schemata) {
      await stelle(mobil, schema);
      await mobil.evaluate(`app.setting.open(); app.setting.openTabById(${JSON.stringify(PLUGIN_ID)}); await new Promise((r) => setTimeout(r, 1200)); return true;`);
      writeFileSync(join(ordner, `settings-mobil-${name}.png`), await capture(mobil, undefined, 1, { sichtbarPruefen: false }));
      await mobil.evaluate(`app.setting.close(); return true;`);
    }
  } finally {
    await mobilAus(mobil);
  }
  return mobil;
}

/** Bilder der Status-Ansicht (Hauptansicht) hell und dunkel; die Einstellungen müssen zu sein. */
async function ansichtBilder(cdp: Cdp, ordner: string): Promise<void> {
  await cdp.evaluate(`
    await app.commands.executeCommandById(${JSON.stringify(`${PLUGIN_ID}:show-sync-status`)});
    app.workspace.rightSplit.expand();
    const leaf = app.workspace.getLeavesOfType(${JSON.stringify(STATUS_VIEW)})[0];
    await app.workspace.revealLeaf(leaf);
    await leaf.view.refresh();
    return true;
  `);
  for (const [name, schema] of [["hell", "moonstone"], ["dunkel", "obsidian"]] as const) {
    await clearNotices(cdp);
    await cdp.evaluate(`app.changeTheme(${JSON.stringify(schema)}); await new Promise((r) => setTimeout(r, 600)); return true;`);
    writeFileSync(join(ordner, `ansicht-desktop-${name}.png`), await capture(cdp, undefined, 1, { sichtbarPruefen: false }));
  }
  await cdp.evaluate(`app.changeTheme("moonstone"); return true;`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const portRaw = args.value("port");
  if (!portRaw || !Number.isInteger(Number(portRaw))) {
    throw new Error(
      "--port <Port> ist Pflicht (Zweitinstanz mit eigenem Profil und Port, Kopfkommentar). " +
        "Es gibt keinen Standardport: 9222 ist die reguläre Instanz.",
    );
  }
  const port = Number(portRaw);
  const keep = args.has("keep");
  const live = args.has("live");
  const echt = args.has("echt");
  const probe = args.has("probe-zugang");
  const umgebung = args.has("umgebung");
  if ([live, echt, probe, umgebung].filter(Boolean).length > 1) throw new Error("--live, --echt, --umgebung und --probe-zugang schließen einander aus.");
  const zugangUmgebung: Zugang | null = umgebung ? { baseUrl: process.env.WIKIJS_URL ?? "", apiKey: process.env.WIKIJS_TOKEN ?? "" } : null;
  if (zugangUmgebung && (!zugangUmgebung.baseUrl || !zugangUmgebung.apiKey)) throw new Error("--umgebung braucht WIKIJS_URL und WIKIJS_TOKEN.");
  // Vor dem Andocken: ein fehlender Eintrag soll den Lauf beenden, bevor er etwas anfasst.
  const zugangEcht: Zugang | null = echt ? zugangAusSchluesselbund(args.value("schluesselbund") ?? SCHLUESSELBUND_DIENST, security) : null;
  let probeDienst: string | null = null;
  let zugang: Zugang | null = null;
  const vault = args.value("vault") ?? PLUGIN_ID;

  console.log(`GUI-Smoke — Obsidian auf Port ${port}`);
  // `attachTo` unterscheidet Haupt- und Einstellungen-Fenster an der Sache (nur das
  // Hauptfenster trägt einen Workspace), nicht am lokalisierten Titel.
  const verbunden = await attachTo("workspace", port, vault);
  if (!verbunden) {
    throw new Error(
      `Kein Obsidian-Hauptfenster auf Port ${port} für Vault „${vault}“. ` +
        "Läuft die Zweitinstanz mit --remote-debugging-port? (siehe Kopfkommentar)",
    );
  }
  // `let`: die Bilder in der Mobil-Emulation laden Obsidian neu, danach gilt eine neue Verbindung (auch für das Aufräumen).
  let cdp: Cdp = verbunden;

  // Außerhalb des try: das `finally` muss auch nach einem Abbruch mitten im Lauf
  // zurückschreiben können, sonst bleibt der Vault im Smoke-Zustand stehen.
  let previousApiKey: string | null = null;
  let previousBaseUrl = "";
  let wiki: Wiki | null = null;
  let stub: RunningWikiStub | null = null;

  /** Einstellungen von vorher zurückschreiben. War vorher kein Schlüssel da, bleibt auch im
   *  Schlüsselbund keiner stehen (`saveSettings` hat den Platzhalter dort abgelegt). */
  const restoreSettings = (): string => `
    const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
    // Zuerst die Sperren des Laufs lösen, dann erst den alten Stand speichern.
    if (p.smokeSperre) { delete p.saveData; app.secretStorage.setSecret = p.smokeSperre; delete p.smokeSperre; }
    p.settings.apiKey = ${JSON.stringify(previousApiKey ?? "")};
    p.settings.baseUrl = ${JSON.stringify(previousBaseUrl)};
    await p.saveSettings();
    ${previousApiKey === "" ? `await app.secretStorage?.deleteSecret?.(${API_KEY_ID_EXPR});` : ""}
    return true;
  `;

  // Alles, was dieser Lauf am Wirt und am Wiki verändert, räumt EIN Schritt zurück: der Normalweg im `finally`
  // (`zustand.schliesse()`), Ctrl-C/SIGTERM über das Abbruch-Modul der Brücke (Hauptzweig gesperrt, dieser Schritt darf noch
  // senden, danach Bilanz, Exit 130). Punkt 6 verstellt `settings.apiKey` bewusst auf einen ungültigen Wert; zwischen dem
  // Verstellen und dem Zurückschreiben bliebe bei einem Abbruch der echte Schlüssel durch den Test-String ersetzt.
  // `previousApiKey` ist zum Zeitpunkt des Signals der jeweils aktuelle Wert (per closure, kein Snapshot).
  // Aufräumen darf nie am Ergebnis hängen: auch ein abgebrochener Lauf gibt Vault und Wiki so zurück, wie er sie vorfand.
  const zustandZurueck = async (): Promise<void> => {
    if (probeDienst !== null) {
      try { security(["delete-generic-password", "-s", probeDienst]); } catch { console.log(`  ! Probe-Eintrag ${probeDienst} von Hand entfernen`); }
      probeDienst = null;
    }
    if (previousApiKey !== null) {
      await cdp.evaluate(restoreSettings()).catch(() => { console.log("  ! Einstellungen konnten nicht zurueckgeschrieben werden — von Hand pruefen"); });
    }
    if (!keep) {
      await cdp
        .evaluate(`
          const doomed = app.vault.getFiles().filter((f) => f.path.includes(${JSON.stringify(PREFIX)}));
          for (const f of doomed) await app.vault.delete(f);
          const folders = app.vault.getAllFolders().filter((f) => f.path.includes(${JSON.stringify(PREFIX)}));
          for (const f of folders) { try { await app.vault.delete(f, true); } catch {} }

          // Die Snapshots MUESSEN mit weg. Bleiben sie liegen, waehrend die
          // Wiki-Seiten geloescht werden, sieht der naechste Lauf den Zustand
          // "remote-deleted" — und blockiert voellig korrekt jeden Push. Der
          // Smoke waere dann genau einmal wiederholbar. (Am 2026-08-12 genau so
          // passiert; die Meldung des Plugins hat es aufgedeckt.)
          const dir = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].manifest.dir + "/snapshots";
          if (await app.vault.adapter.exists(dir)) {
            const listing = await app.vault.adapter.list(dir);
            for (const file of listing.files) {
              if (!file.endsWith(".json")) continue;
              try {
                const snapshot = JSON.parse(await app.vault.adapter.read(file));
                if (String(snapshot.wikiPath || "").startsWith(${JSON.stringify(PREFIX)})) {
                  await app.vault.adapter.remove(file);
                }
              } catch {}
            }
          }
          return doomed.length;
        `)
        .catch(() => undefined);
      if (wiki) {
        const purged = await wiki.purge().catch(() => 0);
        if (purged > 0) console.log(`\nAufgeräumt: ${purged} Wiki-Seite(n) des Smokes gelöscht.`);
      }
    }
  };
  const zustand = beimAbbruch(zustandZurueck, "Wirt und Wiki zurücksetzen (Einstellungen, Smoke-Dateien, Snapshots, Wiki-Seiten)");

  try {
    // Ohne Fokus drosselt Chromium den Renderer — der DOM bleibt leer, während die
    // App-API korrekten Zustand meldet. `requireVisible` macht das Fenster dieser Zweitinstanz
    // sichtbar und bricht mit Handlungsanweisung ab, wenn das nicht reicht.
    await requireVisible(cdp);

    const vaultName = await cdp.evaluate<string>(`return window.app?.appId ? app.vault.getName() : "";`);
    if (!vaultName) throw new Error("Obsidians `app` ist im Renderer nicht erreichbar.");
    console.log(`Vault: ${vaultName}\n`);

    // Vertrauensdialog bestätigen, Restricted Mode aufheben, Plugin laden (frisches Profil).
    const vorbereitet = await bereiteInstanzVor(cdp, { pluginIds: [PLUGIN_ID], nurVault: vault, sprache: "en" });
    console.log(`Instanz: ${vorbereitet.hinweis}`);

    const plugin = await cdp.evaluate<{ ok: boolean; version?: string; baseUrl?: string; syncRoot?: string; apiKey?: string }>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      if (!p) return { ok: false };
      return { ok: true, version: p.manifest.version, baseUrl: p.settings.baseUrl,
               syncRoot: p.settings.syncRoot, apiKey: p.settings.apiKey };
    `);
    if (!plugin.ok) {
      restUnmeasured(0, `Plugin ${PLUGIN_ID} nicht geladen (${vorbereitet.hinweis}) — erst bauen und deployen.`);
      return;
    }
    // Der gespeicherte Schlüssel bleibt im Node-Prozess und wird nie ausgegeben.
    const storedKey = plugin.apiKey ?? "";
    previousApiKey = storedKey;
    previousBaseUrl = plugin.baseUrl ?? "";
    if (live) {
      // Ohne Wiki-URL/API-Schlüssel gibt es keine Gegenstelle: jeder Punkt ist „nichts gemessen“
      // (CORE-TEST-19), nicht übersprungen und nicht grün.
      if (!plugin.baseUrl || !storedKey) {
        restUnmeasured(
          0,
          `Keine Gegenstelle: baseUrl ${plugin.baseUrl ? "gesetzt" : "fehlt"} · apiKey ${storedKey ? "gesetzt" : "fehlt"} in den Plugin-Einstellungen.`,
        );
        return;
      }
      record(PUNKTE[0], true, `Wiki ${plugin.baseUrl} (live)`);
    }
    // Das Plugin neu laden, statt auf den Zufall zu setzen: Obsidian haelt den zuvor
    // geladenen `main.js` im Speicher, ein frisches `npm run deploy` erreicht den
    // laufenden Renderer also NICHT. Ohne diesen Schritt misst der Smoke einen
    // aelteren Stand als den, der auf der Platte liegt — am 2026-08-12 lief genau
    // deshalb ein bereits behobener Fehler noch dreimal als rot durch.
    // `ladePluginNeu` prüft mit `repoMainJs` vor dem Reload, dass `main.js` im Vault der gebaute Repo-Stand ist (kein Store-Build),
    // und stellt danach die Version auf der Platte neben die im Speicher. Die Kopfzeile nennt die Version NACH dem Reload.
    const neu = await ladePluginNeu(cdp, PLUGIN_ID, { repoMainJs: join(cwd(), "main.js"), beruhigungMs: 1200 });
    console.log(neu.hinweis);
    if (!neu.geladen || !neu.aktuell) throw new Error(`Plugin nach dem Neuladen nicht auf dem Stand der Platte — ${neu.hinweis}`);
    if (!live) {
      // Gegenstelle: die echte Instanz aus dem Schlüsselbund, sonst der Stub. Der Zugang bleibt im Speicher (Punkt 18).
      const vorgegeben = zugangEcht ?? zugangUmgebung;
      if (vorgegeben) {
        zugang = vorgegeben;
      } else {
        const schluessel = `smoke-${randomBytes(12).toString("hex")}`;
        stub = await startWikiStub(schluessel);
        zugang = { baseUrl: stub.url, apiKey: schluessel };
        if (probe) {
          const dienst = `${SCHLUESSELBUND_DIENST}-probe-${randomBytes(4).toString("hex")}`;
          security(["add-generic-password", "-s", dienst, "-a", stub.url, "-w", schluessel]);
          probeDienst = dienst; // erst jetzt gibt es etwas zu entfernen
          zugang = zugangAusSchluesselbund(dienst, security);
          console.log(`Probe: erfundener Schlüssel im Schlüsselbund-Eintrag ${dienst}`);
        }
      }
      await cdp.evaluate(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const speichere = p.saveData.bind(p);
        p.saveData = (d) => speichere({ ...d, apiKey: "", baseUrl: ${JSON.stringify(previousBaseUrl)} });
        const setze = app.secretStorage.setSecret;
        p.smokeSperre = setze;
        app.secretStorage.setSecret = function (id, v) { if (id !== ${API_KEY_ID_EXPR}) return setze.call(this, id, v); };
        p.settings.baseUrl = ${JSON.stringify(zugang.baseUrl)};
        p.settings.apiKey = ${JSON.stringify(zugang.apiKey)};
        // Ein frisches Wiki.js kennt nur „en“; die Vorgabe des Plugins ist „de“.
        ${zugangUmgebung ? `p.settings.locale = ${JSON.stringify(process.env.WIKIJS_LOCALE ?? "en")};` : ""}
        return true;
      `).catch(() => {
        // Ohne die Renderer-Meldung: sie zitiert den Ausdruck und damit den Schlüssel.
        throw new Error("Der Zugang ließ sich nicht in die Instanz setzen.");
      });
      record(PUNKTE[0], true, stub ? `gegen Stub ${stub.url}, Schlüssel nur im Speicher` : "echte Instanz aus dem Schlüsselbund");
    }
    const wikiUrl = zugang?.baseUrl ?? plugin.baseUrl ?? "";
    console.log(`Plugin ${neu.nachher.plugin} (Platte ${neu.platte}) · Wiki ${wikiUrl}${stub ? " (Stub)" : ""} · Sync-Ordner ${plugin.syncRoot} (neu geladen)\n`);

    // Der Schlüssel, mit dem der Treiber selbst spricht (nach dem Neuladen aus den Einstellungen).
    const token = await cdp.evaluate<string>(
      `return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.apiKey;`,
    );
    // Ein liegen gebliebener Test-Schluessel aus einem VOR diesem Handler abgebrochenen
    // Vorlauf (SIGKILL/Absturz) ist NICHT reparierbar — der echte Schluessel wurde bereits
    // ueberschrieben und ist nirgends mehr gespeichert. Der Punkt kann ihn deshalb nur laut
    // melden, nicht wiederherstellen, damit das als Plugin-Bug missverstandene
    // Authentifizierungsproblem nicht in die falsche Richtung gesucht wird.
    record(
      "0a. apiKey trägt keinen liegen gebliebenen Test-Wert aus einem abgebrochenen Vorlauf",
      storedKey !== "ungueltig-fuer-den-smoke",
      storedKey === "ungueltig-fuer-den-smoke"
        ? "apiKey ist der Smoke-Testwert — der echte Schlüssel ist verloren, von Hand neu setzen"
        : "unauffällig",
    );

    // Praeflug-Check 0: bricht der Treiber hier statt in einem der folgenden Punkte,
    // ist der Schluessel im VAULT beschaedigt (nicht der Treiber) — alle Punkte ab
    // hier waeren sonst nicht "nichts gemessen", sondern ein nackter Absturz.
    const headerIssue = firstNonLatin1(storedKey);
    record(
      "0b. API-Schlüssel ist header-tauglich (Latin-1/ByteString)",
      headerIssue === null,
      headerIssue === null
        ? "keine Zeichen außerhalb Latin-1"
        : `Zeichen U+${headerIssue.codePoint.toString(16).toUpperCase()} an Index ${headerIssue.index} — ` +
          "Header-Werte sind ByteStrings; der im Vault gespeicherte Schlüssel ist beschädigt " +
          "(z. B. ein Aufnahme-Platzhalter, der nie zurückgesetzt wurde).",
    );
    if (headerIssue !== null && live) {
      restUnmeasured(3, "Der gespeicherte API-Schlüssel ist nicht header-tauglich — keine Anfrage möglich.");
      return;
    }
    wiki = new Wiki(wikiUrl, token);

    const root = plugin.syncRoot ?? "_published";
    const notePath = (name: string): string => `${root}/${PREFIX}-${name}.md`;

    // Ein offenes Modal blockiert alles Folgende: es faengt den Fokus und legt sich
    // ueber die Ansicht, sodass jeder spaetere Pruefpunkt gegen eine verdeckte
    // Oberflaeche misst und rot wird, ohne dass etwas kaputt waere. Deshalb hier
    // ABBRECHEN statt aufraeumen — ein Modal wegzuklicken hiesse, eine fremde
    // Entscheidung zu treffen, und es hart aus dem DOM zu entfernen hinterlaesst
    // Obsidians Modal-Stack beschaedigt (am 2026-08-12 genau so passiert: der
    // naechste Dialog blockierte den Renderer).
    const openModal = await cdp.evaluate<string | null>(`
      const m = document.querySelector(".modal-container .modal-title");
      return m ? (m.textContent || "(ohne Titel)") : null;
    `);
    if (openModal !== null) {
      throw new Error(`Ein Dialog ist offen ("${openModal}") — erst schliessen, dann erneut starten.`);
    }

    // Voraussetzung prüfen, statt sie anzunehmen: liegt aus einem früheren Abbruch
    // noch etwas herum, sind alle Zählungen unten falsch.
    const leftovers = await wiki.purge();
    if (leftovers > 0) console.log(`  (${leftovers} Reste eines früheren Laufs entfernt)\n`);

    // --- 1. Push legt eine Seite an ----------------------------------------
    await cdp.evaluate(`
      const path = ${JSON.stringify(notePath("push"))};
      const body = "# Smoke\\n\\nErste Fassung.\\n";
      const old = app.vault.getAbstractFileByPath(path);
      if (old) await app.vault.modify(old, body); else await app.vault.create(path, body);
      return true;
    `);
    const push1 = await fuehreCommandAus(cdp, notePath("push"), `${PLUGIN_ID}:push-current-note`);
    const created = await wiki.find(`${PREFIX}-push`);
    record(
      "1. Push legt die Seite im Wiki an",
      created !== undefined,
      created ? `id=${created.id} · "${push1.slice(0, 50)}"` : `keine Seite — Meldung: "${push1.slice(0, 70)}"`,
    );

    // --- 2. Erneuter Push aktualisiert, statt zu doppeln --------------------
    await cdp.evaluate(`
      const file = app.vault.getAbstractFileByPath(${JSON.stringify(notePath("push"))});
      await app.vault.modify(file, "# Smoke\\n\\nZweite Fassung.\\n");
      return true;
    `);
    const push2 = await fuehreCommandAus(cdp, notePath("push"), `${PLUGIN_ID}:push-current-note`);
    const all = await wiki.list();
    const sameName = all.filter((p) => p.path === `${PREFIX}-push`);
    const body = created ? await wiki.content(created.id) : "";
    record(
      "2. Zweiter Push aktualisiert, ohne zu doppeln",
      sameName.length === 1 && body.includes("Zweite Fassung"),
      `${sameName.length} Seite(n), Inhalt ${body.includes("Zweite Fassung") ? "aktuell" : "veraltet"} · "${push2.slice(0, 40)}"`,
    );

    // --- 3. Depublizieren ---------------------------------------------------
    // Der Punkt, an dem der Hand-Durchlauf am 2026-08-12 scheiterte. Er misst die
    // ganze Kette: Notiz verschwindet aus der Sync-Wurzel → Sammel-Push erkennt
    // `removed-locally` → Dialog → `unpublishPage` → Seite drueben unsichtbar.
    //
    // Bewusst EIN Renderer-Ausdruck statt "Command feuern" und "Dialog suchen" in
    // zwei Aufrufen: der Dialog wartet auf eine Antwort, und zwischen zwei
    // evaluate-Aufrufen laege ein offener modaler Zustand, dessen Ende niemand
    // garantiert. Der Ausdruck endet erst, wenn der Dialog beantwortet UND wieder
    // zu ist — oder er meldet, woran es lag.
    await cdp.evaluate(`
      const file = app.vault.getAbstractFileByPath(${JSON.stringify(notePath("push"))});
      // Loeschen statt Umbenennen: eine umbenannte Notiz mit gleichem Text erkennt das Plugin seit
      // Welle 22 als Umzug (pages.move, Punkt 15), nicht mehr als "lokal entfernt".
      await app.vault.delete(file);
      return true;
    `);
    const removal = await cdp.evaluate<{ dialog: boolean; cta: string | null; closed: boolean }>(`
      app.commands.executeCommandById(${JSON.stringify(`${PLUGIN_ID}:push-all-changes`)});

      let modal = null;
      // Bis 90 s: der Sammel-Push schreibt erst alle offenen Seiten, der Entfernen-Dialog kommt danach.
      for (let i = 0; i < 600 && !modal; i++) {
        await new Promise((r) => setTimeout(r, 150));
        modal = document.querySelector(".modal-container");
        // Rückfrage vor "Push all changes" (seit Welle 22): bestätigen, dann kommt der Entfernen-Dialog.
        if (modal && /push \\d+ page/i.test(modal.textContent || "")) {
          const go = [...modal.querySelectorAll("button")].find((b) => /^push$/i.test((b.textContent || "").trim()));
          if (go) go.click();
          modal = null;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      if (!modal) return { dialog: false, cta: null, closed: false };

      // Den hervorgehobenen Knopf zu greifen prueft die Zusage "Depublizieren ist
      // die empfohlene Aktion" beilaeufig mit: waere sie nicht gesetzt, gaebe es
      // hier nichts zu klicken.
      const cta = modal.querySelector(".mod-cta");
      const label = cta ? (cta.textContent || "") : null;
      if (!cta) return { dialog: true, cta: null, closed: false };
      cta.click();

      let closed = false;
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 150));
        if (!document.querySelector(".modal-container")) { closed = true; break; }
      }
      return { dialog: true, cta: label, closed };
    `, { timeoutMs: 120_000 });
    // Ein liegen gebliebener Dialog verfälscht die folgenden Punkte.
    if (!removal.closed) await schliesseDialog(cdp);
    await new Promise((r) => setTimeout(r, 2500));
    const unpublished = await wiki.find(`${PREFIX}-push`);
    record(
      "3. Depublizieren macht die Seite unsichtbar (Historie bleibt)",
      removal.dialog && removal.closed && unpublished !== undefined && unpublished.isPublished === false,
      !removal.dialog
        ? "Entfernen-Dialog erschien nicht"
        : removal.cta === null
          ? "kein hervorgehobener Knopf im Dialog"
          : !removal.closed
            ? `Dialog blieb nach Klick auf "${removal.cta}" offen`
            : unpublished === undefined
              ? "Seite ist ganz verschwunden — erwartet war depubliziert, nicht geloescht"
              : `isPublished=${unpublished.isPublished}`,
    );

    // --- 14. Sichtbarkeit aus dem Frontmatter -------------------------------
    // Sicherheitsrelevant: eine bewusst depublizierte Seite darf durch einen späteren Push
    // nicht wieder online gehen (früher: `isPublished: true` fest im Update-Dokument).
    // Gemessen wird drüben im Wiki, über drei Pushs mit Inhaltsänderung; Gegenprobe: dieselbe
    // Notiz ohne das Feld wird veröffentlicht.
    const hiddenPath = notePath("versteckt");
    const writeHidden = (text: string): Promise<boolean> => cdp.evaluate<boolean>(`
      const path = ${JSON.stringify(hiddenPath)};
      const body = ${JSON.stringify(text)};
      const old = app.vault.getAbstractFileByPath(path);
      if (old) await app.vault.modify(old, body); else await app.vault.create(path, body);
      return true;
    `);
    const hiddenSeen: boolean[] = [];
    for (const text of [
      "---\nwiki_published: false\n---\n# Versteckt\n\nEins.\n",
      "---\nwiki_published: false\n---\n# Versteckt\n\nZwei.\n",
      "---\nwiki_published: false\n---\n# Versteckt\n\nDrei.\n",
    ]) {
      await writeHidden(text);
      await fuehreCommandAus(cdp, hiddenPath, `${PLUGIN_ID}:push-current-note`);
      const page = await wiki.find(`${PREFIX}-versteckt`);
      hiddenSeen.push(page !== undefined && page.isPublished === false);
    }
    await writeHidden("# Versteckt\n\nOhne Feld, jetzt öffentlich.\n");
    await fuehreCommandAus(cdp, hiddenPath, `${PLUGIN_ID}:push-current-note`);
    const nowPublic = await wiki.find(`${PREFIX}-versteckt`);
    record(
      "14. Sichtbarkeit: wiki_published: false bleibt über mehrere Pushs mit Inhaltsänderung unsichtbar",
      hiddenSeen.length === 3 && hiddenSeen.every(Boolean) && nowPublic?.isPublished === true,
      `nach Push 1-3 unsichtbar: ${hiddenSeen.join("/")} · ohne Feld danach isPublished=${nowPublic?.isPublished}`,
    );

    // --- 4. Slug-Kollision sperrt den Push ---------------------------------
    await cdp.evaluate(`
      const root = ${JSON.stringify(root)};
      const mk = async (path, body) => {
        const old = app.vault.getAbstractFileByPath(path);
        if (old) await app.vault.modify(old, body); else await app.vault.create(path, body);
      };
      await mk(root + "/" + ${JSON.stringify(`${PREFIX} Kollision`)} + ".md", "eins");
      await mk(root + "/" + ${JSON.stringify(`${PREFIX}-kollision`)} + ".md", "zwei");
      await app.commands.executeCommandById(${JSON.stringify(`${PLUGIN_ID}:show-sync-status`)});
      return true;
    `);
    // Die Ansicht deterministisch neu aufbauen: den Refresh-Knopf zu klicken waere
    // eine Wette auf Beschriftung und Timing. `refresh()` ist die Methode, die der
    // Knopf ohnehin ruft — sie zu awaiten ist der Unterschied zwischen "gleich
    // nachgesehen" und "nachgesehen, als es fertig war".
    const refreshView = `
      const leaf = app.workspace.getLeavesOfType(${JSON.stringify(STATUS_VIEW)})[0];
      if (!leaf) return "keine Status-Ansicht offen";
      await leaf.view.refresh();
      return "ok";
    `;
    await cdp.evaluate(refreshView);

    const collision = await pollUntil<{ block: boolean; button: boolean; blocks: number }>(
      cdp,
      `
        const view = document.querySelector(".workspace-leaf-content[data-type='${STATUS_VIEW}']");
        if (!view) return null;
        const block = view.querySelector(".wikijs-collision");
        if (!block) return null;
        // Erst die Zeile belegen, dann ihre Eigenschaft pruefen: ein Vergleich gegen
        // ein nicht vorhandenes Element wuerde ausgerechnet im Defektfall gruen.
        const rows = [...view.querySelectorAll(".setting-item")];
        const row = rows.find((r) => (r.textContent || "").includes(${JSON.stringify(`${PREFIX}-kollision`)}));
        if (!row) return null;
        const hasPush = [...row.querySelectorAll("button")].some((b) => /push|senden/i.test(b.textContent || ""));
        return { block: true, button: hasPush, blocks: [...view.querySelectorAll(".wikijs-collision")].filter((b) => (b.textContent || "").includes(${JSON.stringify(`${PREFIX}-kollision`)})).length };
      `,
      8000,
    );
    record(
      "4. Slug-Kollision: Warnblock da, Push für die Zeile gesperrt",
      // `blocks === 1` (Blöcke dieser Kollision; der Staging-Vault kann fremde tragen): das Öffnen (onOpen) und der awaitete refresh() überlappen — ohne
      // Serialisierung stand jeder Block zweimal im DOM (Welle 21, vw-w21).
      collision !== null && collision.block && !collision.button && collision.blocks === 1,
      collision === null
        ? "Block oder Zeile nicht gefunden"
        : `Push-Knopf ${collision.button ? "noch da" : "weg"} · ${collision.blocks} Warnblock/-blöcke`,
    );

    // --- 5. Mehrdeutiger Name meldet, sperrt aber nicht --------------------
    await cdp.evaluate(`
      const root = ${JSON.stringify(root)};
      for (const p of [${JSON.stringify(`${PREFIX} Kollision`)}, ${JSON.stringify(`${PREFIX}-kollision`)}]) {
        const f = app.vault.getAbstractFileByPath(root + "/" + p + ".md");
        if (f) await app.vault.delete(f);
      }
      const mkdir = async (p) => { if (!app.vault.getFolderByPath(p)) await app.vault.createFolder(p); };
      await mkdir(root + "/" + ${JSON.stringify(`${PREFIX}-a`)});
      await mkdir(root + "/" + ${JSON.stringify(`${PREFIX}-b`)});
      const mk = async (path, body) => {
        const old = app.vault.getAbstractFileByPath(path);
        if (old) await app.vault.modify(old, body); else await app.vault.create(path, body);
      };
      await mk(root + "/" + ${JSON.stringify(`${PREFIX}-a`)} + "/Doppel.md", "eins");
      await mk(root + "/" + ${JSON.stringify(`${PREFIX}-b`)} + "/Doppel.md", "zwei");
      return true;
    `);
    await cdp.evaluate(refreshView);
    const ambiguous = await pollUntil<{ block: boolean; button: boolean }>(
      cdp,
      `
        const view = document.querySelector(".workspace-leaf-content[data-type='${STATUS_VIEW}']");
        if (!view) return null;
        const block = view.querySelector(".wikijs-ambiguous");
        if (!block) return null;
        const rows = [...view.querySelectorAll(".setting-item")];
        const row = rows.find((r) => (r.textContent || "").includes(${JSON.stringify(`${PREFIX}-a/doppel`)}));
        if (!row) return null;
        const hasPush = [...row.querySelectorAll("button")].some((b) => /push|senden/i.test(b.textContent || ""));
        return { block: true, button: hasPush };
      `,
      12000,
    );
    record(
      "5. Mehrdeutiger Name: Hinweisblock da, Push bleibt möglich",
      ambiguous !== null && ambiguous.block && ambiguous.button,
      ambiguous === null ? "Block oder Zeile nicht gefunden" : `Push-Knopf ${ambiguous.button ? "da" : "fehlt"}`,
    );

    // --- 15. Umbenennen verschiebt die Seite ---------------------------------
    // Eine umbenannte Notiz war fuer das Plugin eine neue Seite plus eine verschwundene: Id, Historie
    // und URL gingen verloren. Gemessen wird drueben: dieselbe Id unter neuem Pfad, kein Eintrag mehr
    // unter dem alten, und der Entfernen-Dialog erscheint nicht.
    const umzugBody = "# Umzug\n\nDieser Text bleibt beim Umbenennen gleich, damit der Umzug erkannt wird.\n";
    await cdp.evaluate(`
      const path = ${JSON.stringify(notePath("umzug"))};
      const old = app.vault.getAbstractFileByPath(path);
      if (old) await app.vault.modify(old, ${JSON.stringify(umzugBody)}); else await app.vault.create(path, ${JSON.stringify(umzugBody)});
      return true;
    `);
    await fuehreCommandAus(cdp, notePath("umzug"), `${PLUGIN_ID}:push-current-note`);
    const vorUmzug = await wiki.find(`${PREFIX}-umzug`);
    await cdp.evaluate(`
      const file = app.vault.getAbstractFileByPath(${JSON.stringify(notePath("umzug"))});
      await app.fileManager.renameFile(file, ${JSON.stringify(`${root}/${PREFIX}-umzug-neu.md`)});
      return true;
    `);
    await cdp.evaluate(refreshView);
    const moveClick = await cdp.evaluate<{ row: boolean; label: string | null; dialog: boolean }>(`
      const view = document.querySelector(".workspace-leaf-content[data-type='${STATUS_VIEW}']");
      const rows = view ? [...view.querySelectorAll(".setting-item")] : [];
      const row = rows.find((r) => (r.querySelector(".setting-item-name")?.textContent || "") === ${JSON.stringify(`${PREFIX}-umzug-neu`)});
      if (!row) return { row: false, label: null, dialog: false };
      const btn = [...row.querySelectorAll("button")].find((b) => /move|verschieb/i.test(b.textContent || ""));
      if (!btn) return { row: true, label: null, dialog: false };
      btn.click();
      await new Promise((r) => setTimeout(r, 1500));
      return { row: true, label: btn.textContent, dialog: !!document.querySelector(".modal-container") };
    `);
    await new Promise((r) => setTimeout(r, 1500));
    const nachUmzug = await wiki.find(`${PREFIX}-umzug-neu`);
    const altUebrig = await wiki.find(`${PREFIX}-umzug`);
    record(
      "15. Umbenannte Notiz: Seite wird verschoben (pages.move), Id bleibt, kein Anlegen und kein Entfernen-Dialog",
      vorUmzug !== undefined && nachUmzug?.id === vorUmzug.id && altUebrig === undefined && !moveClick.dialog,
      !moveClick.row
        ? "Zeile zur umbenannten Notiz fehlt in der Status-Ansicht"
        : moveClick.label === null
          ? "Zeile ohne Verschieben-Knopf"
          : `Id vorher ${vorUmzug?.id} · nachher ${nachUmzug?.id} · alter Pfad ${altUebrig ? "noch da" : "weg"} · Dialog ${moveClick.dialog ? "ja" : "nein"}`,
    );

    // --- 6. Falscher Schlüssel wird als Authentifizierung benannt -----------
    // Der Schlüssel wird absichtlich verstellt; das `finally` setzt ihn zurück —
    // deshalb liegt `previousApiKey` außerhalb des try.
    //
    // Warum eine schreibende Aktion nötig ist: die Instanz erlaubt das LESEN der
    // Seitenliste ohne gültigen Schlüssel (gemessen 2026-08-12). Ein Plan-Aufbau
    // liefe also durch, und der Prüfpunkt prüfte nichts.
    await cdp.evaluate(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      p.settings.apiKey = "ungueltig-fuer-den-smoke";
      await p.saveSettings();
      const path = ${JSON.stringify(`${root}/${PREFIX}-auth.md`)};
      const old = app.vault.getAbstractFileByPath(path);
      if (old) await app.vault.modify(old, "Auth-Test"); else await app.vault.create(path, "Auth-Test");
      return true;
    `);
    const authNotice = await fuehreCommandAus(cdp, `${root}/${PREFIX}-auth.md`, `${PLUGIN_ID}:push-current-note`);
    record(
      "6. Falscher Schlüssel: Meldung benennt die Authentifizierung",
      /401|403|auth|schlüssel|key|berecht/i.test(authNotice),
      authNotice.slice(0, 90),
    );

    await cdp.evaluate(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      p.settings.apiKey = ${JSON.stringify(token)};
      await p.saveSettings();
      return true;
    `);

    // --- 9.–12. Sackgassen-Ausgänge (SMOKE.md Punkte 12–15) -----------------
    // Bis 0.1.2 schrieben "occupied" und "stale-snapshot" nie ins Wiki, hatten aber
    // auch keinen Ausgang — die Zeile blieb dauerhaft stehen. Alle vier Wege hier
    // schreiben NIE ins Wiki (schlimmstenfalls tun sie nichts); deshalb ist der
    // Snapshot-Ordner direkt zu manipulieren der einzige Weg, den Ausgangszustand
    // ohne Wiki-Seiteneffekt herzustellen.

    /** Snapshot-Datei zu genau einem `wikiPath` entfernen — nicht per Präfix wie im
     *  `finally`, sonst räumt ein Check dem nächsten die Vorbedingung weg. */
    const dropSnapshot = (wikiPath: string): string => `
      const dir = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].manifest.dir + "/snapshots";
      if (!(await app.vault.adapter.exists(dir))) return "kein Snapshot-Ordner";
      const listing = await app.vault.adapter.list(dir);
      for (const file of listing.files) {
        if (!file.endsWith(".json")) continue;
        try {
          const snapshot = JSON.parse(await app.vault.adapter.read(file));
          if (snapshot.wikiPath === ${JSON.stringify(wikiPath)}) {
            await app.vault.adapter.remove(file);
            return "entfernt";
          }
        } catch {}
      }
      return "Snapshot nicht gefunden";
    `;

    /** Zeile der Status-Ansicht zu einem `wikiPath` finden: erst Existenz, dann
     *  Eigenschaft — ein Vergleich gegen eine fehlende Zeile wäre im Defektfall grün. */
    const findRow = (wikiPath: string): string => `
      const view = document.querySelector(".workspace-leaf-content[data-type='${STATUS_VIEW}']");
      if (!view) return null;
      const rows = [...view.querySelectorAll(".setting-item")];
      const row = rows.find((r) => (r.textContent || "").includes(${JSON.stringify(wikiPath)}));
      if (!row) return null;
      const desc = row.querySelector(".setting-item-description");
      const buttons = [...row.querySelectorAll("button")].map((b) => b.textContent || "");
      return { desc: desc ? desc.textContent || "" : "", buttons };
    `;

    // --- 9. Belegter Slug, eigene Seite (SMOKE 12) --------------------------
    const ownPath = notePath("occupied-own");
    await cdp.evaluate(`
      const path = ${JSON.stringify(ownPath)};
      const old = app.vault.getAbstractFileByPath(path);
      if (old) await app.vault.modify(old, "# Belegt eigen\\n"); else await app.vault.create(path, "# Belegt eigen\\n");
      return true;
    `);
    await fuehreCommandAus(cdp, ownPath, `${PLUGIN_ID}:push-current-note`);
    await cdp.evaluate(dropSnapshot(`${PREFIX}-occupied-own`));
    await cdp.evaluate(refreshView);
    const ownRow = await pollUntil<{ desc: string; buttons: string[] }>(
      cdp,
      findRow(`${PREFIX}-occupied-own`),
      8000,
    );
    const ownAdoptButton = ownRow?.buttons.some((b) => /übernehmen|adopt/i.test(b)) ?? false;
    let ownAdoptNotice = "";
    if (ownAdoptButton) {
      await clearNotices(cdp);
      await cdp.evaluate(`
        const view = document.querySelector(".workspace-leaf-content[data-type='${STATUS_VIEW}']");
        const row = [...view.querySelectorAll(".setting-item")].find((r) => (r.textContent || "").includes(${JSON.stringify(`${PREFIX}-occupied-own`)}));
        [...row.querySelectorAll("button")].find((b) => /übernehmen|adopt/i.test(b.textContent || "")).click();
        return true;
      `);
      ownAdoptNotice = (await pollUntil<string>(cdp, `const n = document.querySelector(".notice"); return n ? n.textContent : null;`, 10000)) ?? "KEINE MELDUNG";
    }
    await cdp.evaluate(refreshView);
    const ownRowAfter = await cdp.evaluate<{ desc: string; buttons: string[] } | null>(findRow(`${PREFIX}-occupied-own`));
    record(
      "9. Belegter Slug, eigene Seite: Übernehmen räumt die Zeile ab (SMOKE 12)",
      ownRow !== null && /belegt|occupied/i.test(ownRow.desc) && ownAdoptButton && /übernommen|adopted/i.test(ownAdoptNotice) && ownRowAfter === null,
      ownRow === null
        ? "Zeile nicht gefunden"
        : !ownAdoptButton
          ? `kein Übernehmen-Knopf (Zustand: "${ownRow.desc}")`
          : `Meldung "${ownAdoptNotice.slice(0, 60)}" · Zeile danach ${ownRowAfter === null ? "weg" : `noch da ("${ownRowAfter.desc}")`}`,
    );

    // --- 10. Belegter Slug, fremde Seite (SMOKE 13) -------------------------
    const foreignPath = notePath("occupied-foreign");
    await cdp.evaluate(`
      const path = ${JSON.stringify(foreignPath)};
      const old = app.vault.getAbstractFileByPath(path);
      if (old) await app.vault.modify(old, "# Belegt fremd\\n"); else await app.vault.create(path, "# Belegt fremd\\n");
      return true;
    `);
    await fuehreCommandAus(cdp, foreignPath, `${PLUGIN_ID}:push-current-note`);
    const foreignPage = await wiki.find(`${PREFIX}-occupied-foreign`);
    if (foreignPage) await wiki.setForeignContent(foreignPage.id, foreignPage.title, "Fremd geändert, nicht vom Plugin.");
    await cdp.evaluate(dropSnapshot(`${PREFIX}-occupied-foreign`));
    await cdp.evaluate(refreshView);
    const foreignRow = await pollUntil<{ desc: string; buttons: string[] }>(
      cdp,
      findRow(`${PREFIX}-occupied-foreign`),
      8000,
    );
    const foreignAdoptButton = foreignRow?.buttons.some((b) => /übernehmen|adopt/i.test(b)) ?? false;
    let foreignAdoptNotice = "";
    if (foreignAdoptButton) {
      await clearNotices(cdp);
      await cdp.evaluate(`
        const view = document.querySelector(".workspace-leaf-content[data-type='${STATUS_VIEW}']");
        const row = [...view.querySelectorAll(".setting-item")].find((r) => (r.textContent || "").includes(${JSON.stringify(`${PREFIX}-occupied-foreign`)}));
        [...row.querySelectorAll("button")].find((b) => /übernehmen|adopt/i.test(b.textContent || "")).click();
        return true;
      `);
      foreignAdoptNotice = (await pollUntil<string>(cdp, `const n = document.querySelector(".notice"); return n ? n.textContent : null;`, 10000)) ?? "KEINE MELDUNG";
    }
    const foreignContentAfter = foreignPage ? await wiki.content(foreignPage.id) : "";
    await cdp.evaluate(refreshView);
    const foreignRowAfter = await cdp.evaluate<{ desc: string; buttons: string[] } | null>(findRow(`${PREFIX}-occupied-foreign`));
    record(
      "10. Belegter Slug, fremde Seite: Übernehmen bleibt aus, Wiki unangetastet (SMOKE 13)",
      foreignRow !== null &&
        /belegt|occupied/i.test(foreignRow.desc) &&
        foreignAdoptButton &&
        /nicht übernommen|not adopted/i.test(foreignAdoptNotice) &&
        foreignContentAfter.includes("Fremd geändert") &&
        foreignRowAfter !== null &&
        /belegt|occupied/i.test(foreignRowAfter.desc),
      foreignRow === null
        ? "Zeile nicht gefunden"
        : !foreignAdoptButton
          ? `kein Übernehmen-Knopf (Zustand: "${foreignRow.desc}")`
          : `Meldung "${foreignAdoptNotice.slice(0, 60)}" · Wiki-Inhalt danach "${foreignContentAfter.slice(0, 30)}" · Zeile danach "${foreignRowAfter?.desc ?? "weg"}"`,
    );

    // --- 11. Verwaister Snapshot (SMOKE 14) ----------------------------------
    const stalePath = notePath("stale");
    await cdp.evaluate(`
      const path = ${JSON.stringify(stalePath)};
      const old = app.vault.getAbstractFileByPath(path);
      if (old) await app.vault.modify(old, "# Verwaist\\n"); else await app.vault.create(path, "# Verwaist\\n");
      return true;
    `);
    await fuehreCommandAus(cdp, stalePath, `${PLUGIN_ID}:push-current-note`);
    const stalePurged = await wiki.purge();
    await cdp.evaluate(`
      const file = app.vault.getAbstractFileByPath(${JSON.stringify(stalePath)});
      if (file) await app.vault.delete(file);
      return true;
    `);
    await cdp.evaluate(refreshView);
    const staleRow = await pollUntil<{ desc: string; buttons: string[] }>(cdp, findRow(`${PREFIX}-stale`), 8000);
    const staleForgetButton = staleRow?.buttons.some((b) => /verwerfen|discard/i.test(b)) ?? false;
    let staleForgetNotice = "";
    if (staleForgetButton) {
      await clearNotices(cdp);
      await cdp.evaluate(`
        const view = document.querySelector(".workspace-leaf-content[data-type='${STATUS_VIEW}']");
        const row = [...view.querySelectorAll(".setting-item")].find((r) => (r.textContent || "").includes(${JSON.stringify(`${PREFIX}-stale`)}));
        [...row.querySelectorAll("button")].find((b) => /verwerfen|discard/i.test(b.textContent || "")).click();
        // Rückfrage (seit Welle 22): im Dialog bestätigen.
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 150));
          const go = [...document.querySelectorAll(".modal-container button")].find((b) => /^(discard|verwerfen)$/i.test((b.textContent || "").trim()));
          if (go) { go.click(); break; }
        }
        return true;
      `);
      staleForgetNotice = (await pollUntil<string>(cdp, `const n = document.querySelector(".notice"); return n ? n.textContent : null;`, 10000)) ?? "KEINE MELDUNG";
    }
    await cdp.evaluate(refreshView);
    const staleRowAfter = await cdp.evaluate<{ desc: string; buttons: string[] } | null>(findRow(`${PREFIX}-stale`));
    record(
      "11. Verwaister Snapshot: Verwerfen räumt die Zeile ab (SMOKE 14)",
      staleRow !== null &&
        /veraltet|stale/i.test(staleRow.desc) &&
        staleForgetButton &&
        /verworfen|discarded/i.test(staleForgetNotice) &&
        staleRowAfter === null,
      staleRow === null
        ? "Zeile nicht gefunden"
        : !staleForgetButton
          ? `kein Verwerfen-Knopf (Zustand: "${staleRow.desc}", ${stalePurged} Wiki-Reste geräumt)`
          : `Meldung "${staleForgetNotice.slice(0, 60)}" · Zeile danach ${staleRowAfter === null ? "weg" : `noch da ("${staleRowAfter.desc}")`}`,
    );

    // --- 12. Kein stiller Abbruch (SMOKE 15) --------------------------------
    // Die Notiz verschwindet AM VAULT-INDEX VORBEI (adapter.remove statt
    // vault.delete) — genau die Lücke zwischen echter externer Löschung (git
    // checkout, Sync-Tool) und dem Zeitpunkt, zu dem Obsidians Dateibeobachter sie
    // bemerkt. Der Push-Klick trifft deshalb auf eine Zeile, die noch die alte Welt
    // zeigt — und darf trotzdem nicht schweigen.
    const silentPath = notePath("silent");
    await cdp.evaluate(`
      const path = ${JSON.stringify(silentPath)};
      const old = app.vault.getAbstractFileByPath(path);
      if (old) await app.vault.modify(old, "# Still\\n"); else await app.vault.create(path, "# Still\\n");
      return true;
    `);
    await fuehreCommandAus(cdp, silentPath, `${PLUGIN_ID}:push-current-note`);
    await cdp.evaluate(`
      const file = app.vault.getAbstractFileByPath(${JSON.stringify(silentPath)});
      await app.vault.modify(file, "# Still\\n\\nNoch eine Zeile.\\n");
      return true;
    `);
    await cdp.evaluate(refreshView);
    const silentRow = await pollUntil<{ desc: string; buttons: string[] }>(cdp, findRow(`${PREFIX}-silent`), 8000);
    const silentPushButton = silentRow?.buttons.some((b) => /push/i.test(b)) ?? false;
    let silentNotice = "";
    if (silentPushButton) {
      // EIN Ausdruck, keine zwei Aufrufe: zwischen "Datei entfernen" und "Knopf
      // klicken" darf kein CDP-Roundtrip liegen, sonst gewinnt fast immer der
      // Dateibeobachter und die Rennbedingung, die dieser Punkt prüft, tritt nie ein.
      await clearNotices(cdp);
      await cdp.evaluate(`
        const path = ${JSON.stringify(silentPath)};
        const file = app.vault.getAbstractFileByPath(path);
        if (file) await app.vault.adapter.remove(path);
        const view = document.querySelector(".workspace-leaf-content[data-type='${STATUS_VIEW}']");
        const row = [...view.querySelectorAll(".setting-item")].find((r) => (r.textContent || "").includes(${JSON.stringify(`${PREFIX}-silent`)}));
        [...row.querySelectorAll("button")].find((b) => /push/i.test(b.textContent || "")).click();
        return true;
      `);
      silentNotice = (await pollUntil<string>(cdp, `const n = document.querySelector(".notice"); return n ? n.textContent : null;`, 10000)) ?? "KEINE MELDUNG";
    }
    record(
      "12. Kein stiller Abbruch bei extern gelöschter Notiz (SMOKE 15)",
      silentRow !== null && silentPushButton && silentNotice !== "KEINE MELDUNG" && silentNotice.trim() !== "",
      silentRow === null
        ? "Zeile nicht gefunden"
        : !silentPushButton
          ? `kein Push-Knopf (Zustand: "${silentRow.desc}")`
          : `Meldung: "${silentNotice.slice(0, 90)}"`,
    );

    // --- 13. Keine rohen i18n-Schlüssel in der Oberfläche -------------------
    // Nicht die Sprachumstellung wird geprüft (die änderte den Wirt), sondern die
    // reale Regressionsgefahr: `t()` fällt bei einem fehlenden Schlüssel auf den
    // Schlüsselnamen zurück, und dann steht "command.pushCurrent" in der
    // Befehlspalette. Im Ökosystem ist genau das am 2026-08-08 passiert, als eine
    // Kit-Statusliste wuchs und der Consumer die Schlüssel nicht nachzog.
    const rawKeys = await cdp.evaluate<string[]>(`
      const suspicious = [];
      for (const c of app.commands.listCommands()) {
        if (!c.id.startsWith(${JSON.stringify(PLUGIN_ID)})) continue;
        if (/^[a-z]+\\.[a-zA-Z.]+$/.test(c.name)) suspicious.push("Command: " + c.name);
      }
      const view = document.querySelector(".workspace-leaf-content[data-type='${STATUS_VIEW}']");
      if (view) {
        for (const el of view.querySelectorAll(".setting-item-name, .setting-item-description, button")) {
          const text = (el.textContent || "").trim();
          if (/^(view|status|notice|report|settings|removal|conflict)\\.[a-zA-Z.]+$/.test(text)) {
            suspicious.push("Ansicht: " + text);
          }
        }
      }
      return suspicious;
    `);
    record(
      "13. Keine rohen i18n-Schlüssel in Commands und Status-Ansicht",
      rawKeys.length === 0,
      rawKeys.length === 0 ? "alle Texte übersetzt" : rawKeys.slice(0, 3).join(", "),
    );

    // --- 16. Bestand uebernehmen ------------------------------------------------
    // Ausgangslage: eine Wiki-Seite, die der Vault nicht kennt. Nach dem Befehl liegt sie als Notiz
    // im Sync-Ordner, und im Wiki hat sich nichts bewegt (updatedAt gleich) — der Befehl schreibt nie.
    const importLocale = await cdp.evaluate<string>(`return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.locale;`);
    const importId = await wiki.create(`${PREFIX}-import`, `${PREFIX}-import`, "# Aus dem Wiki\n\nBestand.\n", importLocale);
    const vorImport = await wiki.find(`${PREFIX}-import`);
    const importLauf = await cdp.evaluate<{ modal: boolean; clicked: boolean }>(`
      app.commands.executeCommandById(${JSON.stringify(`${PLUGIN_ID}:import-existing`)});
      let modal = null;
      for (let i = 0; i < 50 && !modal; i++) { await new Promise((r) => setTimeout(r, 200)); modal = document.querySelector(".modal-container"); }
      if (!modal) return { modal: false, clicked: false };
      const btn = modal.querySelector("button.mod-cta");
      if (!btn) return { modal: true, clicked: false };
      btn.click();
      for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 150)); if (!document.querySelector(".modal-container")) break; }
      return { modal: true, clicked: true };
    `);
    await new Promise((r) => setTimeout(r, 2500));
    const importiert = await cdp.evaluate<{ exists: boolean; head: string }>(`
      const f = app.vault.getAbstractFileByPath(${JSON.stringify(notePath("import"))});
      if (!f) return { exists: false, head: "" };
      return { exists: true, head: (await app.vault.read(f)).slice(0, 80) };
    `);
    const nachImport = await wiki.find(`${PREFIX}-import`);
    record(
      "16. Bestand übernehmen: Wiki-Seite wird zur Notiz mit Snapshot, im Wiki wird nichts geschrieben",
      importLauf.modal && importLauf.clicked && importiert.exists && importiert.head.includes("title:")
        && nachImport?.id === importId && nachImport.updatedAt === vorImport?.updatedAt,
      !importLauf.modal
        ? "Übernahme-Dialog erschien nicht"
        : !importiert.exists
          ? "Notiz wurde nicht angelegt"
          : `Notiz da · Frontmatter ${importiert.head.includes("title:") ? "ja" : "nein"} · updatedAt ${nachImport?.updatedAt === vorImport?.updatedAt ? "unverändert" : "GEÄNDERT"}`,
    );

    // --- 17. Einstellungsseite (deklarativ, ohne eigenes display()) ---------
    // Der Host zeichnet die Seite aus `getSettingDefinitions()`. Gelesen wird über den aktiven Tab im selben Renderer, gleich in
    // welchem Fenster der Dialog liegt; die Soll-Namen kommen aus den Definitionen, die Wirkung aus den Plugin-Einstellungen.
    await clearNotices(cdp);
    const seite = await cdp.evaluate<{ soll: string[]; fehlen: string[]; maskiert: number; gespeichert: string; zurueck: boolean; meldung: string }>(`
      const warte = (ms) => new Promise((r) => setTimeout(r, ms));
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      app.setting.open();
      app.setting.openTabById(${JSON.stringify(PLUGIN_ID)});
      const tab = app.setting.activeTab;
      // Die Kit-Übersicht liefert Abschnitte: die Zeilen stehen in items der Gruppen, die Hilfe-Zeile daneben.
      const defs = tab.getSettingDefinitions().flatMap((d) => d.items ?? [d]);
      const soll = defs.map((d) => d.name);
      const namen = () => [...tab.containerEl.querySelectorAll(".setting-item-name")].map((e) => e.textContent);
      for (let i = 0; i < 40 && !soll.every((n) => namen().includes(n)); i++) await warte(150);
      const zeile = (name) => [...tab.containerEl.querySelectorAll(".setting-item")].find((r) => r.querySelector(".setting-item-name")?.textContent === name);
      const maskiert = tab.containerEl.querySelectorAll("input[type=password]").length;

      const spracheName = defs.find((d) => d.control?.key === "locale")?.name;
      const feld = zeile(spracheName)?.querySelector("input");
      const vorher = p.settings.locale;
      const tippe = async (wert) => {
        if (!feld) return;
        feld.value = wert;
        feld.dispatchEvent(new feld.ownerDocument.defaultView.Event("input", { bubbles: true }));
        await warte(400);
      };
      await tippe("fr");
      const gespeichert = (await p.loadData())?.locale ?? "(nichts)";
      await tippe(vorher);
      const zurueck = p.settings.locale === vorher;

      // Der Test-Knopf steht in der vorletzten Zeile (vor dem Zeitlimit).
      zeile(soll[soll.length - 2])?.querySelector("button")?.click();
      // Das Ergebnis steht als Status-Indikator in der Seite (Kit createConnectionTest), nicht als Notice.
      let meldung = "KEINE MELDUNG";
      for (let i = 0; i < 80; i++) {
        const text = zeile(soll[soll.length - 2])?.querySelector(".okit-status-label")?.textContent
          ?? tab.containerEl.querySelector(".okit-status-label")?.textContent ?? "";
        if (/connected|verbunden|reject|failed|fehl/i.test(text)) { meldung = text; break; }
        await warte(150);
      }
      return { soll, fehlen: soll.filter((n) => !namen().includes(n)), maskiert, gespeichert, zurueck, meldung };
    `);
    record(
      "17. Einstellungsseite: alle Zeilen gezeichnet, Schlüssel maskiert, Eingabe wird gespeichert, „Verbindung testen“ antwortet",
      seite.soll.length === 9 && seite.fehlen.length === 0 && seite.maskiert === 1 && seite.gespeichert === "fr" && seite.zurueck
        && /connected|verbunden/i.test(seite.meldung),
      `Zeilen ${seite.soll.length - seite.fehlen.length}/${seite.soll.length}${seite.fehlen.length ? ` (fehlt: ${seite.fehlen.join(", ")})` : ""} · maskierte Felder ${seite.maskiert} · `
        + `data.json locale „${seite.gespeichert}“, zurückgestellt ${seite.zurueck ? "ja" : "nein"} · Meldung: „${seite.meldung.slice(0, 90)}“`,
    );
    // Die Einstellungen sind ab 1.16 ein eigenes Fenster: bleiben sie offen, gehen alle späteren Dialoge dort auf.
    await schliesseEinstellungen(cdp);
    // --- 18. Der Zugang des Laufs liegt nirgends auf der Platte ----------------
    const punkt18 = "18. Der Zugang des Laufs steht weder in data.json noch im Vault noch im Schlüsselbund der Instanz";
    if (!zugang) {
      bilanz.unmeasured(punkt18, "mit --live steht der Zugang von Hand in der Instanz, der Treiber hat keinen gesetzt.");
    } else {
      // Ein Speichern, während der Zugang im Speicher steht, darf ihn nicht mitnehmen.
      const ablage = await cdp.evaluate<{ inData: boolean; imBund: boolean; basis: string }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        await p.saveSettings();
        const key = p.settings.apiKey;
        const data = await app.vault.adapter.read(app.vault.configDir + "/plugins/${PLUGIN_ID}/data.json");
        return { inData: data.includes(key), imBund: app.secretStorage.getSecret(${API_KEY_ID_EXPR}) === key, basis: app.vault.adapter.getBasePath() };
      `);
      const treffer = dateienMit(ablage.basis, zugang.apiKey);
      record(punkt18, !ablage.inData && !ablage.imBund && treffer.length === 0,
        `data.json: ${ablage.inData} · Schlüsselbund der Instanz: ${ablage.imBund} · Dateien im Vault mit dem Schlüssel: ${treffer.length}`);
    }

    // --- Helfer der Punkte 23 und 26 bis 31 (19 bis 22 prüften den CLI-Befehl push, der nicht mehr angemeldet ist) ---
    const schreibeNotiz = (pfad: string, body: string): Promise<boolean> => cdp.evaluate<boolean>(`
      const old = app.vault.getAbstractFileByPath(${JSON.stringify(pfad)});
      if (old) await app.vault.modify(old, ${JSON.stringify(body)}); else await app.vault.create(${JSON.stringify(pfad)}, ${JSON.stringify(body)});
      await new Promise((r) => setTimeout(r, 500));
      return true;
    `);
    /** Der oberste offene Dialog, im Hauptfenster oder im aktiven; leer, wenn keiner offen ist. `alle`: die Titel aller offenen, ein liegen gebliebener steht davor. */
    const dialogText = (): Promise<{ titel: string; text: string; alle: string[] }> => cdp.evaluate<{ titel: string; text: string; alle: string[] }>(`
      const offen = [...new Set([document, activeDocument])].flatMap((d) => [...d.querySelectorAll(".modal-container")]);
      const titel = (m) => m?.querySelector(".modal-title")?.textContent ?? "";
      return { titel: titel(offen.at(-1)), text: offen.at(-1)?.textContent ?? "", alle: offen.map(titel) };
    `);
    const wikiText = async (slug: string): Promise<string | null> => {
      const seite = await wiki!.find(slug);
      return seite ? await wiki!.content(seite.id) : null;
    };
    // --- 23. Drift beim Push aus der Oberfläche ------------------------------
    {
      const punkt = PUNKTE.find((n) => n.startsWith("23."))!;
      const pfad = notePath("drift");
      await schreibeNotiz(pfad, "# Drift\n\nErste Fassung.\n");
      await fuehreCommandAus(cdp, pfad, `${PLUGIN_ID}:push-current-note`);
      const seite = await wiki.find(`${PREFIX}-drift`);
      if (!seite) bilanz.unmeasured(punkt, "Erster Push hat die Seite nicht angelegt.");
      else {
        await wiki.setForeignContent(seite.id, "Drift", "Fremde Fassung aus dem Wiki.\n");
        await schreibeNotiz(pfad, "# Drift\n\nZweite Fassung.\n");
        const meldung = await fuehreCommandAus(cdp, pfad, `${PLUGIN_ID}:push-current-note`, 8000);
        const dialog = await cdp.evaluate<string>(`return activeDocument.querySelector(".modal-container .modal-title")?.textContent ?? document.querySelector(".modal-container .modal-title")?.textContent ?? "";`);
        const inhalt = await wikiText(`${PREFIX}-drift`);
        record(punkt, (inhalt ?? "").includes("Fremde Fassung"), `Dialog „${dialog}“ · Meldung „${meldung.slice(0, 120)}“ · Wiki behält die fremde Fassung: ${(inhalt ?? "").includes("Fremde Fassung")}`);
        if (dialog) await schliesseDialog(cdp);
      }
    }
    // --- 26. Entfernen einer fremd geänderten Seite ---------------------------
    {
      const punkt = PUNKTE.find((n) => n.startsWith("26."))!;
      const pfad = notePath("entfernt");
      const slug = `${PREFIX}-entfernt`;
      await schreibeNotiz(pfad, "# Entfernt\n\nErste Fassung.\n");
      await fuehreCommandAus(cdp, pfad, `${PLUGIN_ID}:push-current-note`);
      const seite = await wiki.find(slug);
      if (!seite) bilanz.unmeasured(punkt, "Erster Push hat die Seite nicht angelegt.");
      else {
        await wiki.setForeignContent(seite.id, "Entfernt", "Fremde Fassung aus dem Wiki.\n");
        const lauf = await cdp.evaluate<{ dialog: { text: string; cta: string } | null; gesehen: string[]; meldungen: string[]; fertig: boolean }>(`
          document.querySelectorAll(".notice").forEach((n) => n.remove());
          const gesehen = [];
          let antwort = null;
          const meldungen = () => [...new Set([document, activeDocument])].flatMap((d) => [...d.querySelectorAll(".notice")]).map((n) => (n.textContent || "").trim());
          await app.vault.delete(app.vault.getAbstractFileByPath(${JSON.stringify(pfad)}));
          app.commands.executeCommandById(${JSON.stringify(`${PLUGIN_ID}:push-all-changes`)});
          const knopf = (m, re) => [...m.querySelectorAll("button")].find((b) => re.test((b.textContent || "").trim()));
          for (let i = 0; i < 600; i++) {
            await new Promise((r) => setTimeout(r, 150));
            const m = activeDocument.querySelector(".modal-container") ?? document.querySelector(".modal-container");
            // Die Schlussmeldung ohne Dialog heißt: "push all" ist fertig, gefragt wurde nicht.
            if (!m) { if (meldungen().some((t) => /^push done|^push fertig/i.test(t))) break; continue; }
            const text = m.textContent || "";
            // Vor dem Entfernen-Dialog können die Rückfrage, andere Konflikte und andere entfernte Notizen kommen: nichts davon schreibt.
            const weg = /push \\d+ page/i.test(text) ? /^push$/i : /^conflict/i.test(m.querySelector(".modal-title")?.textContent ?? "") ? /^cancel$/i : text.includes(${JSON.stringify(slug)}) ? null : /^keep$/i;
            const titel = m.querySelector(".modal-title")?.textContent ?? "";
            const eintrag = titel + " [" + [...m.querySelectorAll("button")].map((b) => (b.textContent || "").trim()).join(", ") + "] " + (weg ? (knopf(m, weg) ? "geklickt " + weg.source : "Knopf fehlt " + weg.source) : "gesucht") ;
            if (gesehen.at(-1) !== eintrag) gesehen.push(eintrag);
            if (weg) { knopf(m, weg)?.click(); await new Promise((r) => setTimeout(r, 400)); continue; }
            // Weiter bis zur Schlussmeldung: "push all" fragt danach nach jeder Notiz, die frühere Punkte gelöscht haben (etwa "silent"), und deren Dialog stünde sonst über dem nächsten Punkt.
            antwort = { text, cta: m.querySelector(".mod-cta")?.textContent ?? "" };
            knopf(m, /^keep$/i)?.click();
            await new Promise((r) => setTimeout(r, 400));
          }
          return { dialog: antwort, gesehen, meldungen: meldungen(), fertig: meldungen().some((t) => /^push done|^push fertig/i.test(t)) };
        `, { timeoutMs: 120_000 });
        const dialog = lauf.dialog;
        const spur = `Dialoge: ${lauf.gesehen.join(" | ") || "keine"} · Meldungen: ${lauf.meldungen.join(" | ").slice(0, 400) || "keine"}`;
        const inhalt = await wikiText(slug);
        const danach = await wiki.find(slug);
        record(punkt, dialog !== null && lauf.fertig && /changed in the wiki/i.test(dialog.text) && dialog.cta === "Keep" && (inhalt ?? "").includes("Fremde Fassung") && danach?.isPublished !== false,
          dialog === null ? `Entfernen-Dialog erschien nicht · ${spur}` : `Hauptknopf „${dialog.cta}“ · Hinweis: ${/changed in the wiki/i.test(dialog.text)} · Wiki behält die fremde Fassung: ${(inhalt ?? "").includes("Fremde Fassung")} · Sammel-Push zu Ende: ${lauf.fertig} · Dialoge: ${lauf.gesehen.length}`);
        await schliesseDialog(cdp);
      }
    }
    // --- 27. Eigenschaften im Wiki geändert -----------------------------------
    {
      const punkt = PUNKTE.find((n) => n.startsWith("27."))!;
      const pfad = notePath("eigenschaften");
      const slug = `${PREFIX}-eigenschaften`;
      await schreibeNotiz(pfad, "# Eigenschaften\n\nErste Fassung.\n");
      await fuehreCommandAus(cdp, pfad, `${PLUGIN_ID}:push-current-note`);
      const seite = await wiki.find(slug);
      if (!seite) bilanz.unmeasured(punkt, "Erster Push hat die Seite nicht angelegt.");
      else {
        await wiki.setForeignContent(seite.id, "Titel aus dem Wiki", "Fremde Fassung aus dem Wiki.\n");
        const pull = await fuehreCommandAus(cdp, pfad, `${PLUGIN_ID}:pull-current-note`);
        const geholt = await cdp.evaluate<boolean>(`return (await app.vault.read(app.vault.getAbstractFileByPath(${JSON.stringify(pfad)}))).includes("Fremde Fassung");`);
        const meldung = await fuehreCommandAus(cdp, pfad, `${PLUGIN_ID}:push-current-note`, 8000);
        const dialog = await dialogText();
        const danach = await wiki.find(slug);
        record(punkt, geholt && dialog.alle.length === 1 && /^conflict/i.test(dialog.titel) && danach?.title === "Titel aus dem Wiki",
          `Pull „${pull.slice(0, 120)}“, Text geholt: ${geholt} · offene Dialoge: ${dialog.alle.map((x) => `„${x}“`).join(", ") || "keiner"} · Meldung „${meldung.slice(0, 80)}“ · Titel im Wiki „${danach?.title ?? "Seite fehlt"}“`);
        if (dialog.titel) await schliesseDialog(cdp);
      }
    }
    // --- 28. Umbenannt und zugleich geändert ----------------------------------
    {
      const punkt = PUNKTE.find((n) => n.startsWith("28."))!;
      const pfad = notePath("alter-name");
      const neu = notePath("neuer-name");
      await schreibeNotiz(pfad, "# Rezept\n\nZwiebeln fein hacken, in Butter glasig dünsten und mit Brühe ablöschen.\n");
      await fuehreCommandAus(cdp, pfad, `${PLUGIN_ID}:push-current-note`);
      if (!(await wiki.find(`${PREFIX}-alter-name`))) bilanz.unmeasured(punkt, "Erster Push hat die Seite nicht angelegt.");
      else {
        await cdp.evaluate(`await app.fileManager.renameFile(app.vault.getAbstractFileByPath(${JSON.stringify(pfad)}), ${JSON.stringify(neu)}); return true;`);
        await schreibeNotiz(neu, "# Rezept\n\nZwiebeln fein hacken, in Butter glasig dünsten und mit Brühe ablöschen. Dazu Brot.\n");
        const meldung = await fuehreCommandAus(cdp, neu, `${PLUGIN_ID}:push-current-note`, 8000);
        const dialog = await dialogText();
        if (dialog.titel) await schliesseDialog(cdp);
        await new Promise((r) => setTimeout(r, 1500));
        const zweite = await wiki.find(`${PREFIX}-neuer-name`);
        const alte = await wiki.find(`${PREFIX}-alter-name`);
        record(punkt, dialog.text.includes(`${PREFIX}-alter-name`) && zweite === undefined && alte !== undefined,
          `Dialog „${dialog.titel}“ nennt die alte Seite: ${dialog.text.includes(`${PREFIX}-alter-name`)} · Meldung „${meldung.slice(0, 80)}“ · zweite Seite: ${zweite === undefined ? "keine" : "angelegt"} · alte Seite da: ${alte !== undefined}`);
      }
    }
    // --- Helfer der Punkte 29 bis 31: eine Seite anlegen, im Wiki fremd ändern ---
    const angelegt = async (name: string, body: string): Promise<{ pfad: string; slug: string; id: number } | null> => {
      const pfad = notePath(name);
      const slug = `${PREFIX}-${name}`;
      await schreibeNotiz(pfad, body);
      await fuehreCommandAus(cdp, pfad, `${PLUGIN_ID}:push-current-note`);
      const seite = await wiki!.find(slug);
      return seite ? { pfad, slug, id: seite.id } : null;
    };
    const bytes = (pfad: string): Promise<string> => cdp.evaluate<string>(`return Array.from(new Uint8Array(await app.vault.adapter.readBinary(${JSON.stringify(pfad)}))).join(",");`);
    /** Pull auf die Notiz; liest alle Meldungen, bis eine zum Muster passt (Obsidian kann vorher eine eigene zeigen). */
    const pullBis = async (pfad: string, muster: RegExp): Promise<string> => {
      let alle = await fuehreCommandAus(cdp, pfad, `${PLUGIN_ID}:pull-current-note`);
      const ende = Date.now() + 10_000;
      while (!muster.test(alle) && Date.now() < ende) {
        await new Promise((r) => setTimeout(r, 200));
        alle = await cdp.evaluate<string>(`return [...new Set([document, activeDocument])].flatMap((d) => [...d.querySelectorAll(".notice")]).map((n) => (n.textContent || "").trim()).join(" | ");`);
      }
      return alle;
    };
    // --- 29. Pull in eine Notiz in Latin-1 -------------------------------------
    {
      const punkt = PUNKTE.find((n) => n.startsWith("29."))!;
      // U+FFFD liest Obsidian auch aus einem einzelnen Latin-1-Byte: der Abgleichsstand passt danach noch zur Notiz.
      const seite = await angelegt("latin1", "# Latin\n\nCaf\uFFFD bleibt.\n");
      if (!seite) bilanz.unmeasured(punkt, "Erster Push hat die Seite nicht angelegt.");
      else {
        await cdp.evaluate(`const a = app.vault.adapter; const b = Array.from(new Uint8Array(await a.readBinary(${JSON.stringify(seite.pfad)})));
          for (let i = b.length - 3; i >= 0; i--) if (b[i] === 0xEF && b[i + 1] === 0xBF && b[i + 2] === 0xBD) b.splice(i, 3, 0xE9);
          await a.writeBinary(${JSON.stringify(seite.pfad)}, new Uint8Array(b).buffer); await new Promise((r) => setTimeout(r, 1500)); return true;`);
        const vorher = await bytes(seite.pfad);
        await wiki.setForeignContent(seite.id, "Latin", "Fremde Fassung aus dem Wiki.\n");
        const meldung = await pullBis(seite.pfad, /UTF-8/);
        await new Promise((r) => setTimeout(r, 2500));
        const gleich = (await bytes(seite.pfad)) === vorher;
        record(punkt, /(^|,)233(,|$)/.test(vorher) && gleich && /UTF-8/.test(meldung), `Latin-1-Byte in der Datei: ${/(^|,)233(,|$)/.test(vorher)} · Datei unverändert: ${gleich} · Meldung „${meldung.slice(0, 160)}“`);
      }
    }
    // --- 30. Fremder Text bleibt Text ------------------------------------------
    {
      const punkt = PUNKTE.find((n) => n.startsWith("30."))!;
      const seite = await angelegt("abfrage", "# Abfrage\n\nErste Fassung.\n");
      if (!seite) bilanz.unmeasured(punkt, "Erster Push hat die Seite nicht angelegt.");
      else {
        const abfrage = "`= this.file.name`";
        await wiki.setForeignContent(seite.id, "Abfrage", `Aus dem Wiki: ${abfrage}\n`);
        const pull = await fuehreCommandAus(cdp, seite.pfad, `${PLUGIN_ID}:pull-current-note`);
        await new Promise((r) => setTimeout(r, 1500));
        const notiz = await cdp.evaluate<string>(`return await app.vault.read(app.vault.getAbstractFileByPath(${JSON.stringify(seite.pfad)}));`);
        await schreibeNotiz(seite.pfad, `${notiz.replace(/\n*$/, "")}\n\nNoch eine Zeile.\n`);
        const push = await fuehreCommandAus(cdp, seite.pfad, `${PLUGIN_ID}:push-current-note`, 8000);
        // Titel und Beschreibung stehen im Wiki anders: der Push fragt erst, „Lokal behalten“ schreibt.
        const dialog = await dialogText();
        if (dialog.titel) {
          await cdp.evaluate(`const m = [...new Set([document, activeDocument])].flatMap((d) => [...d.querySelectorAll(".modal-container")]).at(-1);
            [...(m?.querySelectorAll("button") ?? [])].find((b) => /keep local|lokal behalten/i.test(b.textContent || ""))?.click();
            await new Promise((r) => setTimeout(r, 2000)); return true;`);
          if ((await dialogText()).titel) await schliesseDialog(cdp);
        }
        const drueben = (await wikiText(seite.slug)) ?? "";
        const stillgelegt = notiz.includes("\u2060") && !notiz.includes(abfrage);
        const zurueck = drueben.includes("Noch eine Zeile") && drueben.includes(abfrage) && !drueben.includes("\u2060");
        record(punkt, stillgelegt && zurueck, `Abfrage in der Notiz als Text: ${stillgelegt} · im Wiki wieder ohne Zeichen: ${zurueck} · Pull „${pull.slice(0, 80)}“ · Push „${push.slice(0, 80)}“ · Dialog „${dialog.titel}“`);
      }
    }
    // --- 31. Pull, der nicht gesichert werden kann ------------------------------
    {
      const punkt = PUNKTE.find((n) => n.startsWith("31."))!;
      const seite = await angelegt("voll", "# Voll\n\nErste Fassung.\n");
      if (!seite) bilanz.unmeasured(punkt, "Erster Push hat die Seite nicht angelegt.");
      else {
        await wiki.setForeignContent(seite.id, "Voll", "Fremde Fassung aus dem Wiki.\n");
        const vorher = await bytes(seite.pfad);
        let meldung = "";
        try {
          // Jedes Schreiben dieser einen Datei scheitert wie bei voller Platte.
          await cdp.evaluate(`const a = app.vault.adapter; window.__wikijsDisk = { write: a.write, process: a.process };
            for (const name of ["write", "process"]) a[name] = function (p, ...rest) { return p === ${JSON.stringify(seite.pfad)} ? Promise.reject(new Error("ENOSPC: no space left on device")) : window.__wikijsDisk[name].call(this, p, ...rest); };
            return true;`);
          meldung = await pullBis(seite.pfad, /not saved|nicht gesichert/i);
          await new Promise((r) => setTimeout(r, 500));
        } finally {
          await cdp.evaluate(`const s = window.__wikijsDisk; if (s) { app.vault.adapter.write = s.write; app.vault.adapter.process = s.process; } delete window.__wikijsDisk; return true;`);
        }
        const gleich = (await bytes(seite.pfad)) === vorher;
        record(punkt, /not saved|nicht gesichert/i.test(meldung) && gleich, `Meldung „${meldung.slice(0, 160)}“ · Datei unverändert: ${gleich}`);
      }
    }
    // --- 24./25. Echtes Speichern (ohne die Sperren des Laufs) ---------------
    if (!zugang) {
      for (const name of PUNKTE.filter((n) => /^(24|25)\./.test(n))) bilanz.unmeasured(name, "kein Zugang vom Treiber gesetzt.");
    } else {
      const echtGespeichert = await cdp.evaluate<{ schluesselInData: boolean; basis: string; verbunden: boolean; seiten: string }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        if (p.smokeSperre) { delete p.saveData; app.secretStorage.setSecret = p.smokeSperre; delete p.smokeSperre; }
        p.settings.baseUrl = "   " + ${JSON.stringify(zugang.baseUrl)} + "  ";
        await p.saveSettings();
        const pfad = app.vault.configDir + "/plugins/${PLUGIN_ID}/data.json";
        const data = await app.vault.adapter.read(pfad);
        await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
        await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
        const q = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        let seiten = "", verbunden = false;
        app.setting.open(); app.setting.openTabById(${JSON.stringify(PLUGIN_ID)});
        const tab = app.setting.activeTab;
        await new Promise((r) => setTimeout(r, 800));
        const knopf = [...tab.containerEl.querySelectorAll("button")].find((b) => /test/i.test(b.textContent));
        knopf?.click();
        for (let i = 0; i < 80; i++) {
          seiten = tab.containerEl.querySelector(".okit-status-label")?.textContent ?? "";
          if (/connected|verbunden|reject|failed|fehl/i.test(seiten)) break;
          await new Promise((r) => setTimeout(r, 150));
        }
        verbunden = /connected|verbunden/i.test(seiten);
        return { schluesselInData: data.includes(q.settings.apiKey) || data.includes(${JSON.stringify(zugang.apiKey)}), basis: q.settings.baseUrl, verbunden, seiten };
      `);
      await schliesseEinstellungen(cdp);
      record(PUNKTE.find((n) => n.startsWith("24."))!, echtGespeichert.verbunden && echtGespeichert.basis === zugang.baseUrl,
        `Verbindung: „${echtGespeichert.seiten.slice(0, 80)}“ · baseUrl nach dem Neuladen „${echtGespeichert.basis}“`);
      record(PUNKTE.find((n) => n.startsWith("25."))!, !echtGespeichert.schluesselInData, `Schlüssel in data.json: ${echtGespeichert.schluesselInData}`);

      // --- 32. Ein anderes Gerät ändert die Wiki-Adresse ----------------------
      const punkt32 = PUNKTE.find((n) => n.startsWith("32."))!;
      if (!stub) bilanz.unmeasured(punkt32, "nur gegen den Stub: braucht einen zweiten Server, der denselben Schlüssel annähme.");
      else {
        const zweit = await startWikiStub(zugang.apiKey);
        /** data.json wie von einem anderen Gerät ändern, Plugin neu starten, „Verbindung testen“ drücken. */
        const vonAussen = async (url: string): Promise<{ meldungen: string; status: string }> => {
          const r = await cdp.evaluate<{ meldungen: string; status: string }>(`
            const id = ${JSON.stringify(PLUGIN_ID)};
            const pfad = app.vault.configDir + "/plugins/" + id + "/data.json";
            await app.plugins.disablePlugin(id);
            const data = JSON.parse(await app.vault.adapter.read(pfad));
            data.baseUrl = ${JSON.stringify(url)};
            await app.vault.adapter.write(pfad, JSON.stringify(data));
            document.querySelectorAll(".notice").forEach((n) => n.remove());
            await app.plugins.enablePlugin(id);
            await new Promise((r) => setTimeout(r, 800));
            const meldungen = [...document.querySelectorAll(".notice")].map((n) => (n.textContent || "").trim()).join(" | ");
            app.setting.open(); app.setting.openTabById(id);
            const tab = app.setting.activeTab;
            await new Promise((r) => setTimeout(r, 800));
            [...tab.containerEl.querySelectorAll("button")].find((b) => /test/i.test(b.textContent))?.click();
            let status = "";
            for (let i = 0; i < 60; i++) {
              status = tab.containerEl.querySelector(".okit-status-label")?.textContent ?? "";
              if (/connected|verbunden|reject|failed|fehl|first|zuerst/i.test(status)) break;
              await new Promise((r) => setTimeout(r, 150));
            }
            return { meldungen, status };
          `);
          await schliesseEinstellungen(cdp);
          return r;
        };
        try {
          const fremd = await vonAussen(zweit.url);
          const gesendet = zweit.log().filter((e) => e.authorized).length;
          const zurueck = await vonAussen(zugang.baseUrl);
          const gemeldet = /changed the wiki address|Wiki-Adresse auf/i.test(fremd.meldungen);
          record(punkt32, gesendet === 0 && gemeldet && /^(?!.*not ).*(connected|verbunden)/i.test(zurueck.status),
            `Anfragen mit Schlüssel an die neue Adresse: ${gesendet} · Meldung: ${gemeldet} „${fremd.meldungen.slice(0, 120)}“ · Status dort „${fremd.status.slice(0, 60)}“ · zurück „${zurueck.status.slice(0, 60)}“`);
        } finally {
          await zweit.close().catch(() => undefined);
        }
      }
      await cdp.evaluate(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; p.settings.apiKey = ""; await p.saveSettings(); return true;`);
    }

    const bilder = args.value("bilder");
    if (bilder) cdp = await einstellungsBilder(cdp, port, vault, bilder);
    await schliesseEinstellungen(cdp);
    if (bilder) await ansichtBilder(cdp, bilder);

  } finally {
    await zustand.schliesse();
    if (istAbgebrochen()) return;
    if (stub) {
      const gesehen = stub.log();
      const nach = (o: string): number => gesehen.filter((e) => e.outcome === o).length;
      console.log(
        `\nStub-Mitschnitt: ${gesehen.length} Anfragen · ${gesehen.filter((e) => e.write).length} schreibend · `
        + `Forbidden ${nach("forbidden")} · Fehler im responseResult ${nach("result-error")} · GraphQL-Fehler ${nach("graphql-error")}`,
      );
      await stub.close().catch(() => undefined);
    }
    cdp.close();
    // Auch nach einem Abbruch mitten im Lauf kommt die Bilanz; `runDriver` macht daraus Exit 2.
    bilanz.abschluss();
  }
}

runDriver(main);
