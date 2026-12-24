// vendored from obsidian-kit@0.164.6, src/apps/wikijs-maintainer/obsidian/import-modal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// "Bestand uebernehmen": der Vorab-Bericht, was passieren wuerde, und die Wahl bei bereits
// vorhandenen Notizen ("Wiki gewinnt" / "ueberspringen"). Schreibt nie ins Wiki; das sagt der
// Dialog auch. Esc heisst Abbrechen, nie eine Uebernahme.
import type { App } from "obsidian";
import { askChoice, type ChoiceOption } from "../../../kit-obsidian/choice-modal";
import { t } from "../../../kit/i18n";
import type { ImportMode, ImportPreview } from "./sync-service";

export type ImportChoice = ImportMode | "cancel";

export async function askImport(app: App, preview: ImportPreview): Promise<ImportChoice> {
  const { create, overwrite } = preview;
  const options: ChoiceOption<ImportMode>[] = overwrite.length > 0
    ? [
        { value: "skip-existing", label: t("import.skipExisting"), cta: true },
        // Überschreibt vorhandene Notizen.
        { value: "wiki-wins", label: t("import.wikiWins"), destructive: true },
      ]
    : [{ value: "wiki-wins", label: t("import.go"), cta: true }];
  const choice = await askChoice(app, {
    title: t("import.title"),
    message: [t("import.body", create.length, overwrite.length), t("import.noWrite")],
    cancelLabel: t("confirm.cancel"),
    options,
  });
  return choice ?? "cancel";
}
