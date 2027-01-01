// vendored from obsidian-kit@0.178.0, src/apps/wikijs-maintainer/core/former-pages.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Eine umbenannte Notiz erkennt der Plan nur bei gleichem Text und unveraenderter Wiki-Seite als `moved`. In jeder anderen Lage steht sie als neue
// Seite da (`create`), und der Push veroeffentlichte ihren Inhalt ein zweites Mal, auch wenn die alte Seite im Wiki zurueckgezogen wurde. Hier wird
// deshalb zu jeder neuen Seite gesucht, von welchen verwaisten Seiten sie stammen kann. Entschieden wird nichts: der Push fragt.
// Depublizierte und geloeschte Seiten zaehlen weiter: ihr Snapshot bleibt als `withdrawn` liegen.
// Grenze: Verglichen wird nur mit Seiten, deren Notiz fehlt. Eine Kopie neben dem Original und ein Teil, der in eine eigene Notiz ausgelagert wurde,
// gelten als neu. Ist der Snapshot der alten Seite verworfen, gibt es keine Verbindung mehr.
import { plainNoteText } from "../../../kit/note-edit";
import { extractPageMeta } from "./page-meta";
import type { Snapshot } from "./snapshot";
import type { FormerPage, SyncEntry } from "./sync-plan";

/** Ab diesem Anteil gemeinsamer Wortfolgen, gemessen am kuerzeren Text, gilt eine Notiz als Nachfolgerin. Bewusst niedrig: eine Frage zu viel kostet
 *  einen Klick, eine zu wenig macht zurueckgezogenen Inhalt wieder sichtbar. */
const MIN_SHARED = 0.25;
/** Wortfolgen statt Zeilen: ein Absatz ist in Obsidian eine Zeile, ein geaendertes Wort machte sie sonst ganz ungleich. */
const RUN = 3;
/** Eine Wortfolge, die in so vielen Notizen steht, stammt aus einer Vorlage und sagt nichts ueber die Herkunft. Preis: ein zurueckgezogenes Protokoll fast
 *  ohne eigenen Text wird nach dem Umbenennen nicht erkannt. */
const TEMPLATE_NOTES = 3;
/** Schriften ohne Wortzwischenraeume zaehlen je Zeichen. */
const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}]+/gu;

interface Traits {
  wikiPath: string;
  name: string;
  title: string;
  runs: ReadonlySet<string>;
}

const nameOf = (wikiPath: string): string => wikiPath.slice(wikiPath.lastIndexOf("/") + 1);

function traitsOf(wikiPath: string, raw: string): Traits {
  const meta = extractPageMeta(plainNoteText(raw), "");
  const words = meta.body.toLowerCase().match(WORD) ?? [];
  const runs = new Set<string>();
  // Ein Text mit weniger als drei Woertern ist eine einzige Folge.
  for (let i = 0; i < Math.max(Math.min(words.length, 1), words.length - RUN + 1); i++) runs.add(words.slice(i, i + RUN).join(" "));
  return { wikiPath, name: nameOf(wikiPath), title: meta.title, runs };
}

/** Wie viele Notizen jede der gesuchten Wortfolgen tragen. */
function notesPerRun(wanted: readonly Traits[], notes: readonly Traits[]): ReadonlyMap<string, number> {
  const count = new Map<string, number>();
  for (const { runs } of wanted) for (const run of runs) count.set(run, 0);
  for (const { runs } of notes) for (const run of runs) {
    const n = count.get(run);
    if (n !== undefined) count.set(run, n + 1);
  }
  return count;
}

/** Traegt an neuen Seiten (`create`) ein, von welchen Seiten ohne Notiz sie stammen koennen: gleicher Dateiname (wenn ihn keine weitere Seite traegt),
 *  gleicher Titel im Frontmatter oder genug gemeinsamer eigener Text. Der Aufwand waechst mit der Textmenge und den Treffern, nicht mit neuen mal
 *  verwaisten Seiten mal Textlaenge. */
export function withFormerPages(entries: SyncEntry[], withdrawn: readonly Snapshot[] = []): SyncEntry[] {
  const gone = [...entries.flatMap((e) => ((e.state === "removed-locally" || e.state === "stale-snapshot") && e.snapshot !== undefined ? [e.snapshot] : [])), ...withdrawn];
  const lost = gone.map(({ wikiPath, pageId, raw }) => ({ traits: traitsOf(wikiPath, raw), page: { wikiPath, pageId } satisfies FormerPage }));
  if (lost.length === 0 || !entries.some((e) => e.state === "create")) return entries;

  const notes = new Map(entries.flatMap((e): [string, Traits][] => (e.local === undefined ? [] : [[e.wikiPath, traitsOf(e.wikiPath, e.local.raw)]])));
  const created = entries.flatMap((e) => {
    const note = e.state === "create" ? notes.get(e.wikiPath) : undefined;
    return note === undefined ? [] : [note];
  });
  const spread = notesPerRun([...lost.map((o) => o.traits), ...created], [...notes.values()]);
  const own = (traits: Traits): Traits => ({ ...traits, runs: new Set([...traits.runs].filter((run) => (spread.get(run) ?? 0) < TEMPLATE_NOTES)) });
  const pagesWithName = new Map<string, number>();
  const paths = new Set([...entries, ...withdrawn].map((e) => e.wikiPath));
  for (const path of paths) pagesWithName.set(nameOf(path), (pagesWithName.get(nameOf(path)) ?? 0) + 1);

  const orphans = lost.map((o) => ({ page: o.page, traits: own(o.traits) }));
  const byRun = new Map<string, number[]>();
  orphans.forEach(({ traits }, index) => {
    for (const run of traits.runs) {
      const list = byRun.get(run);
      if (list === undefined) byRun.set(run, [index]);
      else list.push(index);
    }
  });
  return entries.map((entry) => {
    const raw = entry.state === "create" ? notes.get(entry.wikiPath) : undefined;
    if (raw === undefined) return entry;
    const note = own(raw);
    // Die neue Notiz und die verwaiste Seite tragen den Namen beide; ab der dritten Seite (`index`) sagt er nichts mehr.
    const nameCounts = (pagesWithName.get(note.name) ?? 0) <= 2;
    const shared = new Map<number, number>();
    for (const run of note.runs) for (const index of byRun.get(run) ?? []) shared.set(index, (shared.get(index) ?? 0) + 1);
    const former = orphans.filter(({ traits }, index) => {
      if ((nameCounts && traits.name === note.name) || (note.title !== "" && note.title === traits.title)) return true;
      const common = shared.get(index) ?? 0;
      return common > 0 && common / Math.min(note.runs.size, traits.runs.size) >= MIN_SHARED;
    });
    return former.length === 0 ? entry : { ...entry, formerPages: former.map((o) => o.page) };
  });
}
