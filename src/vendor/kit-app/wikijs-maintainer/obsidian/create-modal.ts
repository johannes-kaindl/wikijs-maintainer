// vendored from obsidian-kit@0.172.0, src/apps/wikijs-maintainer/obsidian/create-modal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Rueckfrage vor einer neuen Wiki-Seite, deren Notiz von einer Seite ohne Notiz stammen kann (umbenannt und zugleich geaendert). Beim Sammel-Push kommt als
// dritte Antwort das Anhalten dazu, sonst waeren viele Fragen nacheinander nur durch lauter Einzelantworten zu beenden.
import type { App } from "obsidian";
import { t } from "../../../kit/i18n";
import { askChoice } from "../../../kit-obsidian/choice-modal";

export type CreateChoice = "create" | "skip" | "stop";

/** Eine Seite ohne Notiz, wie sie jetzt im Wiki steht; `gone` auch, wenn dieser Schluessel sie nicht lesen darf. */
export interface FormerPageNow {
  wikiPath: string;
  state: "published" | "unpublished" | "gone";
}

export interface CreateQuestion {
  wikiPath: string;
  former: FormerPageNow[];
  /** Ob die neue Seite veroeffentlicht wuerde. */
  published: boolean;
  /** Teil eines Sammel-Pushs. */
  bulk: boolean;
}

/** Esc, Klick daneben und Enter (der erste Knopf hat den Fokus) legen nichts an. */
export async function askCreate(app: App, question: CreateQuestion): Promise<CreateChoice> {
  const paths = (state: FormerPageNow["state"]): string => question.former.filter((page) => page.state === state).map((page) => page.wikiPath).join(", ");
  const hidden = paths("unpublished");
  const gone = paths("gone");
  const choice = await askChoice<CreateChoice>(app, {
    title: t("create.title"),
    message: [
      t("create.body", question.wikiPath, question.former.map((page) => page.wikiPath).join(", ")),
      ...(hidden === "" ? [] : [t("create.wasUnpublished", hidden)]),
      ...(gone === "" ? [] : [t("create.wasGone", gone)]),
      t(question.published ? "create.published" : "create.unpublished"),
    ],
    cancelLabel: t(question.bulk ? "create.skip" : "confirm.cancel"),
    options: [
      ...(question.bulk ? [{ value: "stop" as const, label: t("create.stop") }] : []),
      // Hauptknopf nur, wenn dabei nichts wieder sichtbar wird, was im Wiki zurueckgezogen oder entfernt wurde.
      { value: "create", label: t("create.ok"), cta: !question.published || (hidden === "" && gone === "") },
    ],
  });
  return choice ?? "skip";
}
