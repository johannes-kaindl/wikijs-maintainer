// vendored from obsidian-kit@0.178.0, src/apps/wikijs-maintainer/core/links.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// [[Wikilink]]-Umschreibung. Der Wiki-Leser hat den Vault nicht — ein Link auf eine
// nicht veroeffentlichte Notiz muss deshalb verschwinden statt ins Leere zu zeigen;
// er wird auf seinen Anzeigetext reduziert und im Sync-Report gezaehlt (Spec § 3).

import { listProtectedSpans, type ProtectedKind } from "../../../kit/replaceable-spans";

/** Ziel eines Wikilinks → Wiki-Pfad ohne fuehrenden Slash, oder `null` wenn die
 *  Notiz nicht gesynct wird. */
export type LinkResolver = (target: string) => string | null;

export interface LinkRewrite {
  text: string;
  unresolved: string[];
  skippedEmbeds: string[];
}

/** `#Ueberschrift` → `#ueberschrift`: Wiki.js baut Anker aus der kleingeschriebenen
 *  Ueberschrift mit Bindestrichen. */
function anchor(heading: string): string {
  return heading.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Stellen, an denen `[[…]]` Inhalt ist: Codebloecke (auch in Zitaten, Callouts und unter Listenpunkten), Code in der Zeile und Formeln. Alles andere, was der
 *  Baustein sonst schuetzt, schreibt der Umschreiber selbst um oder laesst es wie bisher gelten. */
const NOT_SHIELDED: readonly ProtectedKind[] = ["frontmatter", "comment", "embed", "wikilink", "link-target", "mailto-target", "url", "tag"];

/** Der Text in gleicher Laenge, mit unkenntlichen geschuetzten Stellen (Zeilenenden bleiben). Gesucht wird in dieser Fassung, gelesen aus dem Original. */
function shield(body: string): string {
  let out = "";
  let at = 0;
  // Die Leerzeile vorweg: ein Trennstrich in der ersten Zeile sei kein Frontmatter, der Rumpf hat keines mehr.
  for (const span of listProtectedSpans(`\n${body}`, { allow: NOT_SHIELDED })) {
    out += body.slice(at, span.start - 1) + body.slice(span.start - 1, span.end - 1).replace(/[^\r\n]/g, "\0");
    at = span.end - 1;
  }
  return out + body.slice(at);
}

/** Ersetzt jeden Treffer, den die geschuetzte Fassung zeigt, in beiden Fassungen zugleich. `replace` bekommt das Innere aus dem Original. */
function replaceShown(line: string, shown: string, pattern: RegExp, replace: (inner: string) => string): { line: string; shown: string } {
  let nextLine = "";
  let nextShown = "";
  let at = 0;
  for (const m of shown.matchAll(pattern)) {
    const end = m.index + m[0].length;
    const inner = line.slice(end - 2 - (m[1] ?? "").length, end - 2);
    const text = replace(inner);
    nextLine += line.slice(at, m.index) + text;
    nextShown += shown.slice(at, m.index) + text;
    at = end;
  }
  return { line: nextLine + line.slice(at), shown: nextShown + shown.slice(at) };
}

function rewriteLine(line: string, shown: string, resolve: LinkResolver, out: LinkRewrite): string {
  // Embeds zuerst: `![[…]]` ist kein Link, und ein spaeterer Wikilink-Pass wuerde
  // die inneren Klammern faelschlich als solchen lesen.
  const noEmbeds = replaceShown(line, shown, /!\[\[([^\]]+)\]\]/g, (inner) => {
    const target = (inner.split("|")[0] ?? "").trim();
    if (!out.skippedEmbeds.includes(target)) out.skippedEmbeds.push(target);
    return "";
  });

  return replaceShown(noEmbeds.line, noEmbeds.shown, /\[\[([^\]]+)\]\]/g, (inner) => {
    const [rawTarget = "", rawLabel] = inner.split("|");
    const [target = "", heading] = rawTarget.split("#");
    const cleanTarget = target.trim();
    const label = (rawLabel ?? heading ?? cleanTarget).trim();
    const wikiPath = cleanTarget === "" ? null : resolve(cleanTarget);
    if (wikiPath === null) {
      if (!out.unresolved.includes(cleanTarget)) out.unresolved.push(cleanTarget);
      return label;
    }
    const fragment = heading === undefined || heading.trim() === "" ? "" : `#${anchor(heading)}`;
    return `[${label}](/${wikiPath}${fragment})`;
  }).line;
}

/** Zeilenweise: ein Link reicht nicht ueber ein Zeilenende. Ein `[[…]]` in einem Codeblock, in Code in der Zeile oder in einer Formel ist Inhalt, kein Link. */
export function rewriteLinks(body: string, resolve: LinkResolver): LinkRewrite {
  const out: LinkRewrite = { text: "", unresolved: [], skippedEmbeds: [] };
  const shown = shield(body).split("\n");
  out.text = body.split("\n").map((line, index) => rewriteLine(line, shown[index] ?? line, resolve, out)).join("\n");
  return out;
}
