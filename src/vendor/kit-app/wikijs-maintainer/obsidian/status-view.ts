// vendored from obsidian-kit@0.125.0, src/apps/wikijs-maintainer/obsidian/status-view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Status-Ansicht: die eine Stelle, an der der Nutzer den Plan sieht, bevor er ihn
// ausfuehrt. Sie rechnet nichts aus — planSync() hat das getan.
import { ItemView, Notice, Setting, setIcon, type WorkspaceLeaf } from "obsidian";
import { statusKind, statusLabelKey, type StatusKind, type SyncEntry } from "../core/sync-plan";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { t } from "../../../kit/i18n";
import { describeAdopt, describeError, describeOutcome, describePullOutcome } from "./describe-outcome";
import type { BuiltPlan, SyncService } from "./sync-service";

export const VIEW_TYPE_WIKIJS_STATUS = "wikijs-status";

// "conflict" ist bewusst pushbar: pushOne loest ueber den resolveConflict-Adapter
// (askConflict-Modal) auf, statt stillschweigend nichts zu tun — s. sync-service.ts.
const PUSHABLE = new Set(["create", "update", "conflict", "moved"]);
// pullOne liefert fuer JEDEN anderen Zustand nur { kind: "skipped" } (Spec-Vorgabe
// aus Task 14) -- ein Knopf dafuer waere sichtbar wirkungslos. Insbesondere
// "conflict" und "removed-locally" bekommen deshalb KEINEN Pull-Knopf.
const PULLABLE = new Set(["remote-changed", "new-remote"]);

/** Feste Icon-Vokabel des Status-Indikators (UI-STANDARD § 8): Form UND Farbe UND Klasse UND aria-label. */
const INDICATOR_ICON: Record<StatusKind, string> = { ok: "circle-check", warning: "alert-triangle", error: "circle-x" };

export class WikijsStatusView extends ItemView {
  private showUnchanged = false;
  /** Zaehler der Laeufe: nur der zuletzt gestartete `refresh()` darf zeichnen. */
  private run = 0;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly service: () => SyncService,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_WIKIJS_STATUS;
  }

  getDisplayText(): string {
    return t("view.title");
  }

  getIcon(): string {
    return "cloud";
  }

  async onOpen(): Promise<void> {
    await this.refresh();
  }

  async refresh(): Promise<void> {
    // Serialisiert: der Container wird erst NACH dem Warten geleert, und ein Lauf, der von einem
    // spaeter gestarteten ueberholt wurde, zeichnet nichts. Vorher leerten zwei ueberlappende
    // Laeufe beide vor dem `await` und hingen beide danach an (jede Zeile doppelt im DOM).
    const run = ++this.run;
    const container = this.contentEl;

    let plan: BuiltPlan;
    try {
      plan = await this.service().buildPlan();
    } catch (err) {
      if (run !== this.run) return;
      container.empty();
      container.createEl("h3", { text: t("view.title") });
      // Kein Sackgassen-Zustand: dieselbe Einstufung wie die Commands (describeError nennt bei
      // einem abgelehnten Schluessel den Schluessel), dazu ein Knopf, der es erneut versucht.
      const box = container.createDiv({ cls: "wikijs-error" });
      this.addIndicator(box, "error", t("view.error"));
      box.createSpan({ text: describeError(err) });
      new Setting(container)
        .setName(t("view.error"))
        .addButton((b) => b.setButtonText(t("view.refresh")).setCta().onClick(() => void this.refresh()));
      return;
    }
    if (run !== this.run) return;
    container.empty();
    container.createEl("h3", { text: t("view.title") });

    new Setting(container)
      .setName(t("view.showUnchanged"))
      .addButton((b) => b.setButtonText(t("view.refresh")).onClick(() => void this.refresh()))
      .addToggle((tg) =>
        tg.setValue(this.showUnchanged).onChange((v) => {
          this.showUnchanged = v;
          void this.refresh();
        }),
      );

    // Kollisionen oben und unuebersehbar: solange eine besteht, ist fuer die
    // beteiligten Pfade JEDER Push gesperrt (Spec § 3) -- sonst ueberschriebe die
    // zweite Datei stillschweigend die erste.
    const blocked = new Set<string>();
    for (const collision of plan.collisions) {
      blocked.add(collision.wikiPath);
      const box = container.createDiv({ cls: "wikijs-collision" });
      box.createEl("strong", { text: t("view.collision", collision.wikiPath) });
      for (const vaultPath of collision.vaultPaths) box.createDiv({ text: vaultPath });
    }

    // Mehrdeutige Dateinamen sperren NICHTS -- sie sind ein Hinweis, kein Fehler:
    // die betroffenen Seiten werden gepusht, nur `[[Dateiname]]` bleibt in ihnen
    // Text statt Link (Entscheidung 2026-08-09). Sie stehen hier, weil genau hier
    // der Ort ist, an dem man sie behebt: Datei umbenennen oder Link auf die
    // Pfadform aendern.
    for (const ambiguous of plan.ambiguousNames) {
      const box = container.createDiv({ cls: "wikijs-ambiguous" });
      box.createEl("strong", { text: t("view.ambiguous", ambiguous.name) });
      box.createDiv({ text: t("view.ambiguous.hint", ambiguous.name) });
      for (const vaultPath of ambiguous.vaultPaths) box.createDiv({ text: vaultPath });
    }

    const entries = plan.entries.filter((e) => this.showUnchanged || e.state !== "unchanged");
    if (entries.length === 0) {
      // Leerzustand mit Einstieg (UI-STANDARD § 8): sagt, ob es nichts gibt oder nur nichts zu tun ist.
      container.createEl("p", {
        cls: "wikijs-empty",
        text: plan.entries.length === 0 ? t("view.empty.none") : t("view.empty.synced"),
      });
    }

    for (const entry of entries) this.renderRow(container, entry, plan, blocked.has(entry.wikiPath));
  }

  /** Status-Indikator (UI-STANDARD § 8): Icon aus der festen Vokabel, Zustandsklasse `is-*`,
   *  `aria-label` mit dem Zustand als Text. */
  private addIndicator(parent: HTMLElement, kind: StatusKind, label: string): void {
    const el = parent.createSpan({ cls: `wikijs-status is-${kind}` });
    setIcon(el, INDICATOR_ICON[kind]);
    el.setAttribute("aria-label", label);
    el.setAttribute("title", label);
  }

  private renderRow(container: HTMLElement, entry: SyncEntry, plan: BuiltPlan, isBlocked: boolean): void {
    const row = new Setting(container).setName(entry.wikiPath).setDesc(t(statusLabelKey(entry.state)));
    // Zustandsanzeige mit Form UND Farbe (Icon + Klasse + aria-label), nicht nur als Text.
    const blockedByMeta = (plan.meta.get(entry.wikiPath)?.missing.length ?? 0) > 0 && PUSHABLE.has(entry.state);
    this.addIndicator(row.controlEl, isBlocked || blockedByMeta ? "error" : statusKind(entry.state), t(statusLabelKey(entry.state)));
    if (isBlocked) {
      // Beides, nicht nur die Kollision: der Zustand sagt, was ohne sie passieren wuerde
      // — bis 2026-08-14 ersetzte der Hinweis ihn und nahm dem Nutzer diese Information.
      row.setDesc(`${t(statusLabelKey(entry.state))} · ${t("status.collision")}`);
      return;
    }
    if (entry.state === "moved" && entry.movedFrom !== undefined) {
      row.setDesc(`${t(statusLabelKey(entry.state))} · ${t("status.movedFrom", entry.movedFrom)}`);
    }
    if (PUSHABLE.has(entry.state)) {
      const meta = plan.meta.get(entry.wikiPath);
      // Fehlende Pflichtfelder: wie eine Kollision blockiert, mit dem Feldnamen statt eines
      // wirkungslosen Knopfes (pushOne wuerde ohnehin ablehnen).
      if (meta !== undefined && meta.missing.length > 0) {
        row.setDesc(`${t(statusLabelKey(entry.state))} · ${t("status.missingFields", meta.missing.join(", "))}`);
        return;
      }
      if (meta !== undefined) {
        row.addButton((b) =>
          b.setButtonText(t(entry.state === "moved" ? "view.move" : "view.push")).onClick(async () => {
            await this.handlePush(entry.wikiPath);
            await this.refresh();
          }),
        );
      }
    }
    if (PULLABLE.has(entry.state)) {
      row.addButton((b) =>
        b.setButtonText(t("view.pull")).onClick(async () => {
          await this.handlePull(entry.wikiPath);
          await this.refresh();
        }),
      );
    }
    // Der einzige Ausgang aus "occupied" (s. adoptOccupied): er schreibt nie ins Wiki
    // und uebernimmt nur, wenn die Seite drueben Zeichen fuer Zeichen unsere Fassung traegt.
    if (entry.state === "occupied") {
      row.addButton((b) =>
        b.setButtonText(t("view.adopt")).onClick(async () => {
          await this.handleAdopt(entry.wikiPath);
          await this.refresh();
        }),
      );
    }
    // Der einzige Ausgang aus "stale-snapshot": weder Push noch Pull greifen dort
    // (kein local, kein remote), die Zeile stand deshalb dauerhaft ohne Handhabe da.
    if (entry.state === "stale-snapshot") {
      row.addButton((b) =>
        b.setButtonText(t("view.forget")).onClick(async () => {
          await this.handleForget(entry.wikiPath);
          await this.refresh();
        }),
      );
    }
  }

  private async handleAdopt(wikiPath: string): Promise<void> {
    try {
      const service = this.service();
      const freshPlan = await service.buildPlan();
      const freshEntry = freshPlan.entries.find((e) => e.wikiPath === wikiPath);
      if (freshEntry === undefined) {
        new Notice(t("notice.vanished", wikiPath));
        return;
      }
      const freshMeta = freshPlan.meta.get(wikiPath);
      if (freshMeta === undefined) {
        new Notice(t("notice.noLocal", wikiPath));
        return;
      }
      const outcome = await service.adoptOccupied(freshEntry, freshMeta);
      new Notice(describeAdopt(outcome, wikiPath));
    } catch (err) {
      new Notice(describeError(err));
    }
  }

  /** Wie handlePush: der Klick baut den Plan neu, statt auf der Momentaufnahme des
   *  letzten Refresh zu handeln — ein Snapshot kann zwischen Anzeige und Klick wieder
   *  eine Seite bekommen haben (z.B. weil die Notiz zurueckkam). */
  private async handleForget(wikiPath: string): Promise<void> {
    const go = await confirmAction(this.app, {
      title: t("confirm.forget.title"),
      message: t("confirm.forget.body", wikiPath),
      confirmLabel: t("confirm.forget.ok"),
      cancelLabel: t("confirm.cancel"),
    });
    if (!go) return;
    try {
      const service = this.service();
      const freshPlan = await service.buildPlan();
      const freshEntry = freshPlan.entries.find((e) => e.wikiPath === wikiPath);
      if (freshEntry === undefined) {
        new Notice(t("notice.vanished", wikiPath));
        return;
      }
      const outcome = await service.forgetSnapshot(freshEntry);
      new Notice(outcome.kind === "forgotten" ? t("notice.forgotten", wikiPath) : t("notice.notStale", wikiPath));
    } catch (err) {
      new Notice(describeError(err));
    }
  }

  /** Important-Befund „Status-Ansicht handelt auf einer veralteten Momentaufnahme":
   *  `entry`/`meta`/`plan.collisions` aus dem letzten `refresh()` waren im Klick-Handler
   *  eingeschlossen und wurden unveraendert an `pushOne` gereicht -- der Drift-Guard im
   *  Dienst wird live nachgezogen, Inhalt und Kollisionsliste dagegen NICHT. Zwischen
   *  Refresh und Klick koennen Minuten liegen (Notiz weiterbearbeitet) oder eine neue
   *  Slug-Kollision entstanden sein (zweite Datei auf denselben Wiki-Pfad). Der Klick
   *  baut den Plan deshalb NEU und schlaegt den Eintrag ueber seinen wikiPath nach --
   *  genau das, was `pushCurrent` in main.ts bereits tut. Findet er ihn nicht mehr, oder
   *  ist er inzwischen kollidiert, passiert kein Push; der anschliessende refresh() zeigt
   *  den echten, aktuellen Zustand (leere Zeile bzw. Kollisions-Warnblock). */
  private async handlePush(wikiPath: string): Promise<void> {
    try {
      const service = this.service();
      const freshPlan = await service.buildPlan();
      // Jeder dieser drei Ausgaenge fuehrt zu keinem Push -- aber schweigen darf keiner:
      // der anschliessende refresh() zeigt zwar den echten Zustand, doch wer gerade auf
      // einen Knopf gedrueckt hat, liest nicht die Zeile, sondern erwartet eine Antwort.
      if (freshPlan.collisions.some((c) => c.wikiPath === wikiPath)) {
        new Notice(t("notice.collision", wikiPath));
        return;
      }
      const freshEntry = freshPlan.entries.find((e) => e.wikiPath === wikiPath);
      if (freshEntry === undefined) {
        new Notice(t("notice.vanished", wikiPath));
        return;
      }
      const freshMeta = freshPlan.meta.get(wikiPath);
      if (freshMeta === undefined) {
        // Kein meta heisst: keine lokale Notiz mehr unter diesem Pfad -- fachlich
        // dasselbe wie der `no-local`-Grund im Dienst, also auch dieselbe Meldung.
        new Notice(t("notice.noLocal", wikiPath));
        return;
      }
      const outcome = await service.pushOne(freshEntry, freshMeta, freshPlan.collisions);
      new Notice(describeOutcome(outcome, wikiPath));
    } catch (err) {
      new Notice(describeError(err));
    }
  }

  // Dieselbe Momentaufnahme-Luecke wie bei handlePush, fuer Pull -- s. Kommentar dort.
  private async handlePull(wikiPath: string): Promise<void> {
    try {
      const service = this.service();
      const freshPlan = await service.buildPlan();
      const freshEntry = freshPlan.entries.find((e) => e.wikiPath === wikiPath);
      if (freshEntry === undefined) {
        new Notice(t("notice.vanished", wikiPath));
        return;
      }
      const outcome = await service.pullOne(freshEntry);
      new Notice(describePullOutcome(outcome, wikiPath));
    } catch (err) {
      new Notice(describeError(err));
    }
  }
}
