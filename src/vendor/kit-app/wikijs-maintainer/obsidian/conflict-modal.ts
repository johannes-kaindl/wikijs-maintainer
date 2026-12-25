// vendored from obsidian-kit@0.169.0, src/apps/wikijs-maintainer/obsidian/conflict-modal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Konflikt-Dialog: zeigt den Zeilen-Diff zwischen der zuletzt gepushten Fassung und
// dem, was jetzt im Wiki steht, und laesst den Nutzer entscheiden. Bewusst KEIN
// Merge — der kommt in V3; hier gilt "sehen, dann entscheiden".
// Der Dialog ist das Kit-`askChoice` mit Koerper-Hook (obsidian-kit 0.83.0): Knoepfe, Esc und
// Aufloesung gehoeren dem Kit, der Zeilen-Diff wird im Hook gezeichnet.
// Sicherer Standard: „Lokal behalten“ ueberschreibt die Wiki-Seite und ist darum ein zerstoerender Knopf (kein Hauptknopf, ohne Fokus),
// „Abbrechen“ steht als erster Knopf links und bekommt den Fokus: Enter bricht ab, ein Schreiben braucht einen Klick (wie die Rueckfrage vor „Alle pushen“).
import type { App } from "obsidian";
import { diffLines } from "../../../kit/diff";
import { t } from "../../../kit/i18n";
import { askChoice } from "../../../kit-obsidian/choice-modal";

export type ConflictChoice = "local" | "remote" | "cancel";

/** Esc, Klick daneben und Schliessen liefern in `askChoice` `null`; hier heisst das „cancel“ — nichts wird geschrieben. */
export async function askConflict(app: App, opts: { wikiPath: string; localText: string; remoteText: string; differs: string[] }): Promise<ConflictChoice> {
  const choice = await askChoice<ConflictChoice>(app, {
    title: t("conflict.title", opts.wikiPath),
    cancelLabel: t("conflict.cancel"),
    options: [
      { value: "local", label: t("conflict.keepLocal"), destructive: true },
      { value: "remote", label: t("conflict.keepRemote") },
    ],
    render: (contentEl) => {
      if (opts.differs.length > 0) contentEl.createEl("p", { text: t("conflict.properties", opts.differs.map((key) => t(`property.${key}`)).join(", ")) });
      const diffEl = contentEl.createDiv({ cls: "wikijs-diff" });
      for (const line of diffLines(opts.remoteText, opts.localText)) {
        diffEl.createDiv({ cls: `wikijs-diff-line wikijs-diff-${line.kind}`, text: line.text === "" ? " " : line.text });
      }
    },
  });
  return choice ?? "cancel";
}
