// vendored from obsidian-kit@0.169.0, src/apps/wikijs-maintainer/core/paths.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Vault-Pfad ↔ Wiki-Pfad. Pure (kein obsidian-Import) — die Slugifizierung ist die
// eine Stelle, an der sich Vault- und Wiki-Namensraum beruehren, und sie muss in
// beide Richtungen deterministisch sein: derselbe Vault-Pfad ergibt ueber Jahre
// denselben Wiki-Pfad, sonst zeigt jeder Snapshot ins Leere.

import { parseFrontmatter } from "../../../kit/frontmatter";
import { checkRelPath } from "../../../kit/rel-path";
import { slugify } from "../../../kit/slug";
import { normalizeVaultDir } from "../../../kit/vault-path";

/** Ein einzelnes Pfad-Segment → Wiki-Slug: Kit-`slugify` mit `punctuation: "drop"`. Satzzeichen ohne
 *  Trennfunktion (`:`, `!`, `(` …) werden geloescht statt durch `-` ersetzt — sonst wuerde aus
 *  "04:35" "04-35" statt "0435", und ein Wiki-Pfad muss ueber Jahre derselbe bleiben. */
const slugOf = (segment: string): string => slugify(segment, { punctuation: "drop" });

/** Vault-Pfad → Wiki-Pfad; `null`, wenn die Datei nicht unter der Sync-Wurzel liegt.
 *  Die Ordnergrenze wird explizit geprueft — `_published_alt/` faengt zwar mit
 *  `_published` an, ist aber ein anderer Ordner. */
export function vaultPathToWikiPath(vaultPath: string, syncRoot: string): string | null {
  const root = normalizeVaultDir(syncRoot);
  const prefix = root === "" ? "" : `${root}/`;
  if (prefix !== "" && !vaultPath.startsWith(prefix)) return null;
  // Nur `.md` traegt hier eine Endung, die verschwinden soll. Bei jeder anderen Datei
  // faellt die Endung ebenfalls — sonst zieht `slugOf` sie punktlos in den Slug
  // (`Not-A-Page.canvas` → `not-a-pagecanvas`). Die Unterscheidung ist noetig, weil ein
  // Punkt im Notiznamen legitim ist: bei `.md` darf NUR `.md` fallen, sonst wuerde aus
  // `Node.js Grundlagen.md` der Pfad `node`.
  const withoutRoot = vaultPath.slice(prefix.length);
  // Nicht `splitFileName`: die Endung fällt vom ganzen relativen Pfad, die Ordner davor bleiben.
  const rest = /\.md$/i.test(withoutRoot)
    ? withoutRoot.replace(/\.md$/i, "")
    : withoutRoot.replace(/\.[^./]+$/, "");
  if (rest === "") return null;
  return rest.split("/").map(slugOf).filter((s) => s !== "").join("/");
}

/** Frontmatter-Feld, das den Wiki-Pfad einer Notiz festhaelt (der Pfad-Anker). */
export const ANCHOR_KEY = "wiki_path";

/** `/` am Anfang und Ende entfernen — per Schleife, `\/+$` ist auf langen Nicht-Treffern quadratisch (50 000 Zeichen: knapp 1 s). */
function trimSlashes(text: string): string {
  let a = 0;
  let b = text.length;
  while (a < b && text[a] === "/") a++;
  while (b > a && text[b - 1] === "/") b--;
  return text.slice(a, b);
}

/** Der Pfad-Anker einer Notiz: `wiki_path` im Frontmatter, oder `null`, wenn er fehlt oder nicht brauchbar ist
 *  (leer, NUL, `..`, leeres Segment, Backslash). Fuehrende und folgende `/` fallen. Ein unbrauchbarer Anker gilt als
 *  fehlend, damit eine Notiz nie auf einen Pfad zeigt, der aus dem Wiki-Namensraum herausfuehrt.
 *
 *  Die Segmentregeln liegen im Kit (code-kit `rel-path`, `checkRelPath`: prueft, schreibt nichts um, weil der Wert ein Name
 *  ist, der zu einem Server geht). Unterschiede zur frueheren lokalen Pruefung, begruendet: ein NUL-Byte ist unbrauchbar, und ein
 *  Segment, das mit Leerraum zu `.` oder `..` wird (`".. "`), zaehlt als `..` — ein Dateisystem, das Blanks am Ende abschneidet,
 *  liest es so. Die aeusseren `/` kappt weiter diese Funktion, `checkRelPath` hat dafuer keine Option. */
export function anchorFromFrontmatter(raw: string): string | null {
  const value = parseFrontmatter(raw).data[ANCHOR_KEY];
  if (typeof value !== "string") return null;
  const checked = checkRelPath(trimSlashes(value.trim()));
  return checked.ok ? checked.path : null;
}

/** Der Wiki-Pfad einer Notiz: der Pfad-Anker, sonst die Ableitung aus dem Vault-Pfad. Ein Anker aendert nichts
 *  daran, ob die Datei unter der Sync-Wurzel liegt (`null` ausserhalb). Der Anker gilt, weil sich der Wiki-Pfad
 *  eines Namens mit `ß`, Umlaut oder Grossbuchstaben aus dem Dateinamen nicht verlustfrei zurueckrechnen laesst. */
export function effectiveWikiPath(vaultPath: string, syncRoot: string, raw: string): string | null {
  const derived = vaultPathToWikiPath(vaultPath, syncRoot);
  if (derived === null) return null;
  return anchorFromFrontmatter(raw) ?? derived;
}

/** Braucht die Notiz einen Anker: nur, wenn die Ableitung aus ihrem Vault-Pfad nicht auf `wikiPath` fuehrt. */
export function anchorNeeded(wikiPath: string, vaultPath: string, syncRoot: string): boolean {
  return vaultPathToWikiPath(vaultPath, syncRoot) !== wikiPath;
}

/** Wiki-Pfad → Vault-Pfad fuer den Pull. Der Titel wird zum Dateinamen (er ist die
 *  menschenlesbare Fassung), aber nur, wenn er zum Pfad zurueckrechnet: der Push leitet den
 *  Wiki-Pfad aus dem Dateinamen ab, ein abweichender Titel liesse die Seite beim naechsten Push
 *  auf einen anderen Pfad wandern. Sonst gilt das letzte Pfadsegment.
 *  `safeName` bringt einen Dateinamen (ein Segment mit `.md`) in die Dateinamen-Richtlinie (Kit `safeFileName`, hineingereicht,
 *  damit die Datei pure bleibt). Weicht der bereinigte Name vom Wiki-Pfad ab, faengt das der Pfad-Anker.
 *  Ein Pfadsegment, das selbst nicht dem Slug-Alphabet entspricht (Wiki.js erlaubt etwa `ß`), laesst sich
 *  nicht verlustfrei rueckrechnen; dafuer schreibt der Pull `wiki_path` ins Frontmatter ({@link anchorNeeded}). */
export function wikiPathToVaultPath(wikiPath: string, syncRoot: string, title: string, safeName: (fileName: string) => string): string {
  const root = normalizeVaultDir(syncRoot);
  const segments = wikiPath.split("/");
  const last = segments[segments.length - 1] ?? wikiPath;
  const folder = segments.slice(0, -1).join("/");
  const stem = (text: string): string => safeName(`${text}.md`).replace(/\.md$/i, "");
  const fromTitle = title.trim() === "" ? "" : stem(title.trim());
  const name = fromTitle !== "" && slugOf(fromTitle) === last ? fromTitle : stem(last);
  return [root, folder, `${name}.md`].filter((p) => p !== "").join("/");
}

export interface SlugCollision {
  wikiPath: string;
  vaultPaths: string[];
}

/** Zwei Dateien, die auf denselben Wiki-Pfad fallen (`anchorOf`: der Pfad-Anker einer Datei, falls sie einen traegt), duerfen NICHT gepusht werden —
 *  die zweite ueberschriebe sonst stillschweigend die erste. */
export function findSlugCollisions(vaultPaths: string[], syncRoot: string, anchorOf?: (vaultPath: string) => string | null): SlugCollision[] {
  const byWikiPath = new Map<string, string[]>();
  for (const vaultPath of vaultPaths) {
    const wikiPath = anchorOf?.(vaultPath) ?? vaultPathToWikiPath(vaultPath, syncRoot);
    if (wikiPath === null) continue;
    const list = byWikiPath.get(wikiPath);
    if (list) list.push(vaultPath);
    else byWikiPath.set(wikiPath, [vaultPath]);
  }
  return [...byWikiPath.entries()]
    .filter(([, paths]) => paths.length > 1)
    .map(([wikiPath, paths]) => ({ wikiPath, vaultPaths: paths }));
}

/** Dateiname des Snapshots zu einem Wiki-Pfad: FNV-1a-32 als 8 Hex-Stellen (der Baustein `snapshot-store` aus code-kit, dieselbe Namensgebung wie bisher). */
export { snapshotFileName } from "../../../kit/snapshot-store";
