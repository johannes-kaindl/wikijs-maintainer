// vendored from obsidian-kit@0.178.0, src/apps/wikijs-maintainer/obsidian/sync-service.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Orchestrierung: Plan bauen, Drift pruefen, ausfuehren, Snapshot fortschreiben.
// Die Entscheidung, WAS zu tun ist, liegt in core/sync-plan.ts — hier liegt nur,
// WIE es ausgefuehrt wird.
import { noteName } from "../../../kit/rel-path";
import type { Vault } from "obsidian";
import { WikiError, type WikiClient, type PageInput } from "../../../kit-obsidian/wikijs-client";
import type { SnapshotStore } from "./snapshot-store";
import type { Snapshot } from "../core/snapshot";
import { collectLocalPages, type AmbiguousName } from "./vault-source";
import { planSync, type FormerPage, type SyncEntry } from "../core/sync-plan";
import type { TransformResult } from "../core/transform";
import { extractPageMeta, type PageMeta } from "../core/page-meta";
import type { SlugCollision } from "../core/paths";
import { ANCHOR_KEY, anchorNeeded, wikiPathToVaultPath } from "../core/paths";
import type { ConflictChoice } from "./conflict-modal";
import type { RemovalChoice } from "./removal-modal";
import type { CreateChoice, CreateQuestion, FormerPageNow } from "./create-modal";
import { parseFrontmatter, serializeFrontmatter, type FmValue } from "../../../kit/frontmatter";
import { errorMessage } from "../../../kit/error-message";
import { t } from "../../../kit/i18n";
import { editedNoteText } from "../../../kit-obsidian/foreign-note";
import { applyPolicy, DEFAULT_FILENAME_POLICY } from "../../../kit/filename-policy";

/** Frontmatter-Block samt der Leerzeilen davor, die der Push vom Body abschneidet
 *  (`extractPageMeta`), unveraendert aus der lokalen Datei; leer ohne Frontmatter. */
function localFrontmatterPrefix(raw: string | undefined): string {
  if (raw === undefined) return "";
  const bodyTrimmed = parseFrontmatter(raw).body.replace(/^\n+/, "");
  return raw.slice(0, raw.length - bodyTrimmed.length);
}

/** Frontmatter aus den Feldern einer Wiki-Seite: Titel, Beschreibung, Tags und, bei einer
 *  unveroeffentlichten Seite, `wiki_published: false`. Ohne sie wuerde der erste Push nach dem
 *  Import Beschreibung und Tags leeren und eine bewusst unsichtbare Seite veroeffentlichen.
 *  `anchor`: der Wiki-Pfad als `wiki_path`, wenn der Dateiname ihn nicht zurueckrechnet (Pfad-Anker). */
function wikiFrontmatter(page: { title: string; description: string; tags: string[]; isPublished?: boolean }, anchor?: string): string {
  const data: Record<string, FmValue> = {};
  const order: string[] = [];
  const put = (key: string, value: FmValue): void => { data[key] = value; order.push(key); };
  if (anchor !== undefined) put(ANCHOR_KEY, anchor);
  // Leere Felder kann die Gegenstelle auch als null liefern.
  if ((page.title ?? "").trim() !== "") put("title", page.title.trim());
  if ((page.description ?? "").trim() !== "") put("description", page.description.trim());
  if ((page.tags ?? []).length > 0) put("tags", page.tags);
  if (page.isPublished === false) put("wiki_published", "false");
  return order.length === 0 ? "" : serializeFrontmatter(data, order);
}

export type PageProperty = "title" | "description" | "tags" | "visibility";

const bare = (text: string): string => text.replaceAll("\u2060", "");

/** Was ans Wiki geht und mit ihm verglichen wird: ohne das unsichtbare Zeichen, mit dem fremder Text in der Notiz Text bleibt. `extractPageMeta` nimmt es an seinen Stellen heraus; wer die Notiz genau dort aendert, laesst eines
 *  uebrig, das niemand mehr sieht. Trug die Seite beim letzten Abgleich selbst solche Zeichen, bleiben sie. */
function forWiki(snapshot: Snapshot | undefined, meta: TransformResult): TransformResult {
  if (snapshot?.pushed.includes("\u2060") === true) return meta;
  return { ...meta, title: bare(meta.title), description: bare(meta.description), tags: meta.tags.map(bare), content: bare(meta.content) };
}

/** Welche Eigenschaften sich unterscheiden; Wiki.js gibt Tags klein geschrieben und in eigener Reihenfolge zurueck. */
function differingProperties(page: { title: string; description?: string; tags?: string[]; isPublished?: boolean }, meta: Pick<PageMeta, "title" | "description" | "tags" | "published">): PageProperty[] {
  const tags = (list: string[]): string => JSON.stringify([...new Set(list.map((tag) => bare(tag).trim().toLowerCase()))].sort());
  const same: Record<PageProperty, boolean> = {
    title: bare(page.title ?? "").trim() === bare(meta.title).trim(),
    description: bare(page.description ?? "").trim() === bare(meta.description).trim(),
    tags: tags(page.tags ?? []) === tags(meta.tags),
    visibility: (page.isPublished !== false) === meta.published,
  };
  return (Object.keys(same) as PageProperty[]).filter((key) => !same[key]);
}

/** Frontmatter vor dem Wiki-Text einer neuen Notiz. Beginnt der Text selbst mit `---`, braucht es einen (leeren) Block davor, sonst gaelte sein Anfang als Frontmatter. */
function withFrontmatter(frontmatter: string, content: string): string {
  return (frontmatter === "" && content.startsWith("---") ? "---\n---\n" : frontmatter) + content;
}

export interface ImportPreview {
  /** Wiki-Pfade, fuer die eine neue Datei entstuende. */
  create: string[];
  /** Wiki-Pfade, deren bestehende Notiz die Wiki-Fassung ersetzen wuerde. */
  overwrite: string[];
}

export type ImportMode = "wiki-wins" | "skip-existing";

export interface ImportReport {
  created: number;
  overwritten: number;
  skipped: number;
  /** Wiki-Pfade der ersetzten Notizen, deren Eigenschaften von der Wiki-Seite abweichen (`Snapshot.propertiesDiffer`). */
  propertiesDiffer: string[];
  errors: { wikiPath: string; message: string }[];
}

export type PushOutcome =
  | { kind: "created" | "updated" | "moved" }
  | { kind: "skipped"; reason: "unchanged" }
  | { kind: "blocked"; reason: "drift" | "occupied" | "collision" | "no-local" | "remote-deleted" | "incomplete" }
  | { kind: "blocked"; reason: "missing-fields"; fields: string[] }
  /** Die Notiz kann von einer Seite stammen, die ihre Notiz verloren hat, und niemand hat dem Anlegen zugestimmt. `stop`: der Rest des Laufs soll ausfallen. */
  | { kind: "blocked"; reason: "former-page"; former: string[]; stop?: true };

/** Nichts geschrieben: `changed`, wenn die Notiz nicht mehr so dasteht wie im Plan; `occupied`, wenn am Zielpfad einer neuen Seite schon eine Notiz liegt. */
export type PullOutcome =
  /** `differs`: der Text ist geholt, diese Eigenschaften der Notiz weichen aber noch von der Wiki-Seite ab. */
  | { kind: "written"; vaultPath: string; differs?: PageProperty[] }
  | { kind: "changed" | "occupied"; vaultPath: string }
  | { kind: "skipped" };

export type ForgetOutcome = { kind: "forgotten" } | { kind: "blocked"; reason: "not-stale" };

export type AdoptOutcome =
  | { kind: "adopted" }
  | { kind: "blocked"; reason: "not-occupied" | "content-differs" | "incomplete" }
  | { kind: "blocked"; reason: "properties-differ"; differs: PageProperty[] };

/** Was ein Push tun wird, ohne etwas zu schreiben (`planPush`): fertig beantwortet, ein Schreibschritt, oder eine Frage an den Menschen (`choose`: die Seite
 *  wurde im Wiki geändert oder steht im Konflikt; `drifted` ist der Stand beim Planen). */
export type PushStep =
  | { kind: "done"; outcome: PushOutcome }
  | { kind: "write"; write: PushWrite }
  | { kind: "choose"; pageId: number }
  /** Die neue Seite kann von diesen Seiten stammen (`SyncEntry.formerPages`): erst fragen, dann anlegen. */
  | { kind: "confirm-create"; former: FormerPage[] };

export type PushWrite =
  | { op: "create" }
  | { op: "update"; pageId: number }
  | { op: "move"; pageId: number; from: string; pushed: string };

export interface SyncDeps {
  client: WikiClient;
  store: SnapshotStore;
  vault: Vault;
  syncRoot: () => string;
  /** Die Dateinamen-Richtlinie fuer neu geholte Seiten (Kit `safeFileName`: `filename-sanitizer`, sonst die Kit-Regeln). Fehlt
   *  sie, gelten die Kit-Regeln. */
  safeName?: (fileName: string) => string;
  /** Eingestellte Wiki-Sprache; der Plan schluesselt auf Sprache und Pfad (s. `planSync`). */
  locale?: string;
  /** Frontmatter-Felder, die eine Seite vor dem Push tragen muss (Einstellung `requiredFields`). */
  requiredFields?: string[];
  /** Fehlt dieser Auflöser, wird ein `conflict`-Eintrag ohne Rückfrage blockiert
   *  (s. Guard am Anfang von `pushOne`). Gesetzt, entscheidet er per Diff-Dialog. */
  resolveConflict?: (entry: SyncEntry, remoteContent: string, differs: PageProperty[]) => Promise<ConflictChoice>;
  /** Fehlt dieser Adapter, liefert `pullOne` fuer JEDEN Zustand `{ kind: "skipped" }" —
   *  ohne Schreibzugriff auf den Vault gibt es nichts zu tun. Optional aus demselben
   *  Grund wie `resolveConflict`: bestehende Tests bauen den Dienst ohne Vault-Schreibrechte. */
  writeNote?: (vaultPath: string, content: string, expected: string | null) => Promise<boolean>;
  /** Fragt, ob eine neue Seite entstehen soll, obwohl die Notiz von den genannten Seiten stammen kann. Fehlt er, wird nichts angelegt. */
  askCreate?: (question: CreateQuestion) => Promise<CreateChoice>;
  /** Fehlt dieser Auflöser, laesst `pushAll` `removed-locally`-Eintraege unangetastet
   *  (kein Depublizieren, kein Loeschen ohne gestellte Rueckfrage) — derselbe Grund
   *  wie bei `resolveConflict`/`writeNote`: bestehende Tests bauen den Dienst ohne
   *  UI-Fassade. */
  askRemoval?: (wikiPath: string, changedInWiki: boolean) => Promise<RemovalChoice>;
}

export interface SyncReport {
  /** Nur nach einem Abbruch in der Frage vor einer neuen Seite: wie viele Seiten mit offener Aktion der Lauf nicht mehr angesehen hat. */
  notReached?: number;
  created: number;
  updated: number;
  blocked: number;
  /** Wiki-Pfade der blockierten Seiten. */
  blockedPages: string[];
  skipped: number;
  /** Depublizierte/geloeschte Seiten (`removed-locally`). Eigenes Feld statt in `updated`
   *  mitgezaehlt: Depublizieren/Loeschen ist die destruktivste Operation eines Laufs und
   *  soll nie hinter einer neutralen "aktualisiert"-Zahl verschwinden. */
  removed: number;
  unresolvedLinks: number;
  skippedEmbeds: number;
  errors: { wikiPath: string; message: string }[];
}

export interface BuiltPlan {
  entries: SyncEntry[];
  meta: Map<string, TransformResult>;
  collisions: SlugCollision[];
  /** Mehrdeutige Dateinamen aus der Vault-Quelle — unveraendert durchgereicht,
   *  damit die Status-Ansicht sie neben den Slug-Kollisionen zeigen kann. */
  ambiguousNames: AmbiguousName[];
}

/** Die Frist lief beim Schreiben ab: die Änderung kann angekommen sein, der Snapshot ist der alte. */
class UncertainWriteError extends WikiError {
  readonly uncertainWrite = true;
  constructor(cause: WikiError) {
    super("timeout", t("error.writeUncertain", cause.message));
  }
}

async function writing<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof WikiError && err.kind === "timeout") throw new UncertainWriteError(err);
    throw err;
  }
}

export class SyncService {
  constructor(private readonly deps: SyncDeps) {}

  /** `readOnly`: nichts schreiben, auch die ausstehende Snapshot-Uebernahme nicht (`SnapshotStore.peekAll`). Der Plan ist derselbe. */
  async buildPlan(opts: { readOnly?: boolean } = {}): Promise<BuiltPlan> {
    const collected = await collectLocalPages(this.deps.vault, this.deps.syncRoot(), this.deps.requiredFields);
    const snapshotsOf = opts.readOnly === true ? this.deps.store.peekAll() : this.deps.store.loadAll();
    const [snapshots, remotes] = await Promise.all([snapshotsOf, this.deps.client.listPages()]);
    return {
      entries: planSync({ locals: collected.pages, snapshots, remotes, locale: this.deps.locale }),
      meta: collected.meta,
      collisions: collected.collisions,
      ambiguousNames: collected.ambiguousNames,
    };
  }

  private inputFor(entry: SyncEntry, meta: TransformResult): PageInput {
    return {
      path: entry.wikiPath,
      title: meta.title,
      description: meta.description,
      tags: meta.tags,
      content: meta.content,
      published: meta.published,
    };
  }

  /** Ein Push. Der Drift-Guard laeuft HIER, nicht beim Planen: zwischen Plan und
   *  Klick koennen Minuten liegen, und der Plan ist ein Foto, kein Vertrag.
   *
   *  `collisions` wird explizit hereingereicht statt intern nachgeschlagen: `pushOne`
   *  kennt nur den einen Entry, nicht den ganzen Plan, und `buildPlan()`/`pushOne()`
   *  duerfen zwischen Aufruf und Klick auseinanderfallen (derselbe Grund, aus dem der
   *  Drift-Guard hier und nicht im Plan sitzt). Ein Parameter statt eines impliziten
   *  Felds macht diesen Aufrufer-Vertrag *typmaessig* erzwungen: jeder zukuenftige
   *  Aufrufer — auch `pushAll` aus Task 16 — kann die Pruefung nicht vergessen, ohne
   *  einen fehlenden Parameter zu bekommen. Die Pruefung steht bewusst vor der
   *  gesamten Zustandsverzweigung: eine Slug-Kollision blockiert unabhaengig davon,
   *  ob der Entry sonst als `create`, `update` oder `conflict` durchginge (Spec § 3:
   *  „Slug-Kollision → Fehler in der Status-Ansicht, kein Push"). */
  async pushOne(entry: SyncEntry, meta: TransformResult, collisions: SlugCollision[], bulk = false): Promise<PushOutcome> {
    meta = forWiki(entry.snapshot, meta);
    const step = await this.planPush(entry, meta, collisions);
    if (step.kind === "done") return step.outcome;
    if (step.kind === "write") return this.writePush(entry, meta, step.write);
    if (step.kind === "confirm-create") {
      const former = step.former.map((page) => page.wikiPath);
      if (this.deps.askCreate === undefined) return { kind: "blocked", reason: "former-page", former };
      const choice = await this.deps.askCreate({ wikiPath: entry.wikiPath, former: await this.formerPagesNow(step.former), published: meta.published, bulk });
      if (choice === "create") return this.writePush(entry, meta, { op: "create" });
      return { kind: "blocked", reason: "former-page", former, ...(choice === "stop" ? { stop: true } : {}) };
    }
    if (this.deps.resolveConflict === undefined) return { kind: "blocked", reason: "drift" };
    const remote = await this.deps.client.fetchPage(step.pageId);
    const differs = differingProperties(remote, meta);
    // Notiz und Seite sind inzwischen gleich: nichts zu fragen und nichts zu schreiben, nur den Stand merken.
    // Nur ohne neue Aenderung im Wiki: was sich dort sonst geaendert hat (Zeitraum, Skripte), steht nicht in `differs`, und die Person erfaehrt es nur ueber die Frage.
    if (differs.length === 0 && remote.content === meta.content && entry.local !== undefined && remote.updatedAt === entry.snapshot?.remoteUpdatedAt) {
      await this.deps.store.save({
        version: 1, wikiPath: entry.wikiPath, pageId: step.pageId,
        raw: entry.local.raw, pushed: meta.content, remoteUpdatedAt: remote.updatedAt, propertiesDiffer: false,
      });
      return { kind: "skipped", reason: "unchanged" };
    }
    const choice = await this.deps.resolveConflict(entry, remote.content, differs);
    // "local" heisst: bewusst ueberschreiben — der Nutzer hat den Diff gesehen.
    if (choice !== "local") return { kind: "blocked", reason: "drift" };
    // Der Dialog steht beliebig lange offen; was sich seit dem Diff geaendert hat, hat niemand gesehen.
    if ((await this.deps.client.fetchUpdatedAt(step.pageId)) !== remote.updatedAt) return { kind: "blocked", reason: "drift" };
    return this.writePush(entry, meta, { op: "update", pageId: step.pageId });
  }

  /** Was heute aus den Seiten geworden ist, deren Notiz fehlt: erst zur Frage geholt, denn ein Entfernen im selben Lauf kennt der Plan nicht. */
  private async formerPagesNow(pages: FormerPage[]): Promise<FormerPageNow[]> {
    const now: FormerPageNow[] = [];
    for (const { wikiPath, pageId } of pages) {
      try {
        now.push({ wikiPath, state: (await this.deps.client.fetchPage(pageId)).isPublished === false ? "unpublished" : "published" });
      } catch (err) {
        // Eine geloeschte Seite beantwortet das Wiki mit einem GraphQL-Fehler. Alles andere (Netz, Frist, Anmeldung) haelt den Push an.
        if (!(err instanceof WikiError) || err.kind !== "graphql") throw err;
        now.push({ wikiPath, state: "gone" });
      }
    }
    return now;
  }

  /** Der Planschritt von `pushOne`: liest (auch den Stand im Wiki), schreibt nichts. Oberflaeche und CLI entscheiden beide hierueber. */
  async planPush(entry: SyncEntry, meta: TransformResult, collisions: SlugCollision[]): Promise<PushStep> {
    meta = forWiki(entry.snapshot, meta);
    const done = (outcome: PushOutcome): PushStep => ({ kind: "done", outcome });
    if (collisions.some((c) => c.wikiPath === entry.wikiPath)) return done({ kind: "blocked", reason: "collision" });
    if (entry.state === "unchanged") return done({ kind: "skipped", reason: "unchanged" });
    if (entry.state === "occupied") return done({ kind: "blocked", reason: "occupied" });
    // Eigener Zweig VOR dem Drift-Guard: local und snapshot sind hier gesetzt (die Seite
    // war da, ist es aber nicht mehr), also wuerde die generische local/pageId-Pruefung
    // unten durchrutschen und fetchUpdatedAt(pageId) auf eine geloeschte Seite loslassen —
    // Wiki.js liefert dafuer `pages.single: null`, der Client wirft dann WikiError statt
    // still zu scheitern (s. client.ts), aber die Anfrage ist trotzdem sinnlos: der
    // Wiederanlege-Pfad ist bewusst V2 (README/CHANGELOG „Grenzen dieses MVP").
    if (entry.state === "remote-deleted") return done({ kind: "blocked", reason: "remote-deleted" });
    // "no-local": removed-locally, new-remote und stale-snapshot landen alle hier, weil
    // sie kein `local` haben — keins davon ist eine Slug-Kollision ("occupied" waere hier
    // fachlich falsch, s. main.ts describeOutcome).
    if (entry.local === undefined) return done({ kind: "blocked", reason: "no-local" });

    // Pflichtfelder vor jedem Schreiben ins Wiki (Stufe 1): `unchanged` ist oben schon beantwortet,
    // von hier an wuerde jeder Zweig schreiben.
    if (meta.missing.length > 0) return done({ kind: "blocked", reason: "missing-fields", fields: meta.missing });

    if (entry.state === "moved") {
      const pageId = entry.pageId;
      const from = entry.movedFrom;
      if (pageId === undefined || from === undefined || entry.snapshot === undefined) return done({ kind: "blocked", reason: "incomplete" });
      // Drift-Guard wie beim Update: eine zwischenzeitlich im Wiki geaenderte Seite wird nicht bewegt.
      if ((await this.deps.client.fetchUpdatedAt(pageId)) !== entry.snapshot.remoteUpdatedAt) return done({ kind: "blocked", reason: "drift" });
      return { kind: "write", write: { op: "move", pageId, from, pushed: entry.snapshot.pushed } };
    }

    if (entry.state === "create") {
      return entry.formerPages === undefined ? { kind: "write", write: { op: "create" } } : { kind: "confirm-create", former: entry.formerPages };
    }

    const pageId = entry.pageId;
    // Kein "occupied": das hiesse "der Slug ist im Wiki schon von einer anderen Seite
    // belegt" und schickte den Nutzer auf die Suche nach einer Seite, die es nicht gibt.
    // Hier behauptet der Entry einen Update-Zustand, ohne die Daten dafuer mitzubringen.
    // Ueber `planSync` unerreichbar (update/remote-changed/conflict tragen immer Snapshot
    // und Remote) — aber `pushOne` ist oeffentlich, der Guard bleibt.
    if (pageId === undefined || entry.snapshot === undefined) return done({ kind: "blocked", reason: "incomplete" });

    // updatedAt ist ein GraphQL-Date, das ueber JSON als String ankommt (wikijs-maintainer:docs/LAB.md).
    // Der Drift-Guard vergleicht deshalb bewusst Zeichenketten, nicht Zeitpunkte.
    const currentUpdatedAt = await this.deps.client.fetchUpdatedAt(pageId);
    const drifted = currentUpdatedAt !== entry.snapshot.remoteUpdatedAt;
    // Zwei verschiedene Fragen: der Live-Vergleich (drifted) beantwortet "hat sich
    // drueben seit dem Snapshot etwas geaendert?"; state === "conflict" beantwortet
    // "wissen wir bereits, dass beide Seiten auseinanderlaufen?". Ein zurueckgesetztes
    // updatedAt beantwortet die zweite Frage nicht — ein Konflikt braucht IMMER eine
    // Entscheidung, unabhaengig davon, was der Live-Vergleich gerade sagt.
    // Dritter Fall: der Pull kannte die Aenderung, die Notiz traegt die Eigenschaften des Wikis aber noch nicht.
    if (drifted || entry.state === "conflict" || entry.snapshot.propertiesDiffer === true) return { kind: "choose", pageId };
    if (entry.snapshot.propertiesDiffer === undefined && (await this.wouldResetUnseen(pageId, entry.local, entry.snapshot, meta))) return { kind: "choose", pageId };
    return { kind: "write", write: { op: "update", pageId } };
  }

  /** Snapshots bis 0.6.0 sagen nicht, ob der Pull Eigenschaften der Seite liegen liess: eine neu geholte Notiz trug weder Beschreibung noch Tags noch
   *  Sichtbarkeit. Wahr, wenn der Push eine Eigenschaft zurueckdrehte, die schon beim letzten Abgleich abwich. Eine rein lokale Aenderung zaehlt nicht. */
  private async wouldResetUnseen(pageId: number, local: NonNullable<SyncEntry["local"]>, snapshot: Snapshot, meta: TransformResult): Promise<boolean> {
    const page = await this.deps.client.fetchPage(pageId);
    if (page.updatedAt !== snapshot.remoteUpdatedAt) return true;
    const before = differingProperties(page, extractPageMeta(snapshot.raw, noteName(local.vaultPath)));
    return differingProperties(page, meta).some((key) => before.includes(key));
  }

  /** Der Schreibschritt: ruft das Wiki und schreibt den Snapshot fort. Nur mit dem `write` eines `planPush` zum selben Eintrag aufrufen. */
  async writePush(entry: SyncEntry, meta: TransformResult, write: PushWrite): Promise<PushOutcome> {
    meta = forWiki(entry.snapshot, meta);
    if (entry.local === undefined) return { kind: "blocked", reason: "no-local" };
    if (write.op === "move") {
      const remoteUpdatedAt = await writing(async () => {
        await this.deps.client.movePage(write.pageId, entry.wikiPath);
        return this.deps.client.fetchUpdatedAt(write.pageId);
      });
      await this.deps.store.save({
        version: 1, wikiPath: entry.wikiPath, pageId: write.pageId,
        raw: entry.local.raw, pushed: write.pushed, remoteUpdatedAt,
        // Verschieben aendert keine Eigenschaften: eine offene Abweichung bleibt offen, eine unbekannte unbekannt.
        ...(entry.snapshot?.propertiesDiffer === undefined ? {} : { propertiesDiffer: entry.snapshot.propertiesDiffer }),
      });
      await this.deps.store.remove(write.from);
      return { kind: "moved" };
    }

    if (write.op === "create") {
      const input = this.inputFor(entry, meta);
      const created = await writing(() => this.deps.client.createPage(input));
      await this.deps.store.save({
        version: 1, wikiPath: entry.wikiPath, pageId: created.id,
        raw: entry.local.raw, pushed: meta.content, remoteUpdatedAt: created.updatedAt, propertiesDiffer: false,
      });
      return { kind: "created" };
    }

    const input = this.inputFor(entry, meta);
    const updated = await writing(() => this.deps.client.updatePage(write.pageId, input));
    await this.deps.store.save({
      version: 1, wikiPath: entry.wikiPath, pageId: write.pageId,
      raw: entry.local.raw, pushed: meta.content, remoteUpdatedAt: updated.updatedAt, propertiesDiffer: false,
    });
    return { kind: "updated" };
  }

  /** Sammel-Push ueber den gesamten Plan. Sequenziell, nicht parallel: eine private
   *  Instanz auf einem kleinen VPS soll nicht von 200 gleichzeitigen Mutations
   *  getroffen werden, und die Reihenfolge macht den Report lesbar. Ein Fehler bei
   *  einer Seite beendet den Lauf NICHT — sonst haengt der Bestand nach der ersten
   *  kaputten Seite auf halbem Weg (Spec § 3). `collisions` kommt aus demselben
   *  Plan wie die Entries: `pushOne` erbt die Kollisionspruefung ueber seinen
   *  Pflichtparameter, statt sie zu umgehen. */
  async pushAll(plan: BuiltPlan): Promise<SyncReport> {
    const report: SyncReport = {
      created: 0, updated: 0, blocked: 0, blockedPages: [], skipped: 0, removed: 0, unresolvedLinks: 0, skippedEmbeds: 0, errors: [],
    };
    for (const [index, entry] of plan.entries.entries()) {
      if (entry.state === "removed-locally") {
        await this.handleRemovedLocally(entry, report);
        continue;
      }
      const meta = plan.meta.get(entry.wikiPath);
      if (meta === undefined) { report.skipped++; continue; }
      // Nach dem Pull weichen nur die Eigenschaften ab, die Notiz ist seither unveraendert: nichts zu pushen, also auch nichts zu fragen.
      if (entry.state === "remote-changed" && entry.snapshot?.propertiesDiffer === true) { report.skipped++; continue; }
      try {
        const outcome = await this.pushOne(entry, meta, plan.collisions, true);
        if (outcome.kind === "created") report.created++;
        else if (outcome.kind === "updated" || outcome.kind === "moved") report.updated++;
        else if (outcome.kind === "blocked") this.block(entry, report);
        else report.skipped++;
        if (outcome.kind === "created" || outcome.kind === "updated") {
          report.unresolvedLinks += meta.unresolved.length;
          report.skippedEmbeds += meta.skippedEmbeds.length;
        }
        if (outcome.kind === "blocked" && outcome.reason === "former-page" && outcome.stop === true) {
          report.notReached = plan.entries.slice(index + 1).filter((e) => e.state !== "unchanged").length;
          break;
        }
      } catch (err) {
        report.errors.push({ wikiPath: entry.wikiPath, message: errorMessage(err) });
      }
    }
    return report;
  }

  /** Depublizieren ist der Default (Spec § 3): die Seite verschwindet aus dem Wiki,
   *  ihre Historie bleibt. Loeschen ist unumkehrbar und deshalb nie die Vorauswahl —
   *  der Nutzer muss es explizit waehlen. Ein Fehler beim Depublizieren/Loeschen
   *  landet im Report statt den Lauf abzubrechen, aus demselben Grund wie in
   *  `pushAll`. */
  private async handleRemovedLocally(entry: SyncEntry, report: SyncReport): Promise<void> {
    const pageId = entry.pageId;
    if (pageId === undefined || this.deps.askRemoval === undefined) { report.skipped++; return; }
    // Unter dem Pfad steht eine andere Seite als die abgeglichene (verschoben, neu angelegt): entfernt wuerde eine, die die Frage nicht nennt.
    if (entry.remote !== undefined && entry.remote.id !== pageId) { this.block(entry, report); return; }
    try {
      // Drift-Guard wie beim Push: erst sagen, ob die Seite seit dem letzten Abgleich geändert wurde (ohne Snapshot gilt das als unbekannt),
      // und nach der Entscheidung noch einmal prüfen, weil der Dialog beliebig lange offen steht.
      const before = await this.deps.client.fetchUpdatedAt(pageId);
      const choice = await this.deps.askRemoval(entry.wikiPath, entry.snapshot === undefined || before !== entry.snapshot.remoteUpdatedAt);
      if (choice === "keep") { report.skipped++; return; }
      if ((await this.deps.client.fetchUpdatedAt(pageId)) !== before) { this.block(entry, report); return; }
      if (choice === "unpublish") await writing(() => this.deps.client.unpublishPage(pageId));
      else await writing(() => this.deps.client.deletePage(pageId));
      // Der Stand bleibt als Vorgaenger liegen (`Snapshot.withdrawn`), sonst legte ein spaeterer Lauf die umbenannte Notiz ungefragt neu an.
      if (entry.snapshot === undefined) await this.deps.store.remove(entry.wikiPath);
      else await this.deps.store.save({ ...entry.snapshot, withdrawn: true });
      report.removed++;
    } catch (err) {
      report.errors.push({ wikiPath: entry.wikiPath, message: errorMessage(err) });
    }
  }

  private block(entry: SyncEntry, report: SyncReport): void {
    report.blocked++;
    report.blockedPages.push(entry.wikiPath);
  }

  /** Vault-Pfad einer neu geholten Seite. */
  private vaultPathFor(wikiPath: string, title: string): string {
    const safeName = this.deps.safeName ?? ((name: string): string => applyPolicy(name, DEFAULT_FILENAME_POLICY, "file").name);
    return wikiPathToVaultPath(wikiPath, this.deps.syncRoot(), title, safeName);
  }

  /** Ein Pull. Nur `remote-changed` und `new-remote` kennen einen Pull — beide sind
   *  Zustaende, in denen sich das Wiki gegenueber dem letzten Snapshot bewegt hat und
   *  die lokale Seite dem folgen soll (bei `new-remote` gibt es noch keine lokale
   *  Seite). Fehlt der `writeNote`-Adapter, gibt es nichts zu tun.
   *
   *  Das Wiki-Markdown wird weitgehend 1:1 in den Vault geschrieben (Spec § 3) — Standard-
   *  Markdown-Links bleiben funktional. Der Snapshot wird MIT dem frischen `updatedAt`
   *  fortgeschrieben; ohne das gaelte die Seite beim naechsten Plan sofort wieder als
   *  remote geaendert. `raw` und `pushed` sind hier identisch: was im Vault steht, ist
   *  genau das, was drueben steht. */
  async pullOne(entry: SyncEntry): Promise<PullOutcome> {
    if (entry.state !== "remote-changed" && entry.state !== "new-remote") return { kind: "skipped" };
    const pageId = entry.pageId;
    if (pageId === undefined || this.deps.writeNote === undefined) return { kind: "skipped" };

    const page = await this.deps.client.fetchPage(pageId);
    const vaultPath = entry.local?.vaultPath ?? this.vaultPathFor(entry.wikiPath, page.title);
    // Das Wiki kennt das lokale Frontmatter nicht (der Push schickt nur den Body): wuerde die
    // Datei mit `page.content` ueberschrieben, gingen `seitentyp`, `aliases`, `tags` usw. verloren.
    // Der lokale Block bleibt deshalb unveraendert stehen, nur der Body folgt dem Wiki. `raw` ist
    // die zusammengesetzte Datei (sonst gaelte sie beim naechsten Plan als lokal geaendert),
    // `pushed` der Wiki-Inhalt.
    // Eine neue Datei bekommt den Pfad-Anker, wenn der Dateiname den Wiki-Pfad nicht zurueckrechnet; eine bestehende traegt ihren.
    // Traegt der Dateiname den Titel nicht (Richtlinie ersetzt Zeichen), muss er ins Frontmatter, sonst benennt der naechste Push die Wiki-Seite um.
    const lostTitle = noteName(vaultPath) === (page.title ?? "").trim() ? "" : page.title;
    const anchored = entry.local === undefined && anchorNeeded(entry.wikiPath, vaultPath, this.deps.syncRoot()) ? entry.wikiPath : undefined;
    // Eine neue Datei bekommt auch die Eigenschaften der Seite, sonst leert der naechste Push sie und veroeffentlicht eine depublizierte Seite.
    const anchor = entry.local === undefined ? wikiFrontmatter({ ...page, title: lostTitle }, anchored) : "";
    // `raw` hält, was in der Notiz steht: der Text aus dem Wiki, geschützt durch `editedNoteText`. `extractPageMeta` und der Plan lesen ihn ohne das Zeichen.
    const written = editedNoteText(vaultPath, entry.local?.raw ?? "", withFrontmatter(entry.local === undefined ? anchor : localFrontmatterPrefix(entry.local.raw), page.content), "foreign");
    // Uebernommen wird nur der Text. Ohne diesen Vergleich galte die Seite als abgeglichen, und der naechste Push drehte ihre Eigenschaften still zurueck.
    const differs = entry.local === undefined ? [] : differingProperties(page, extractPageMeta(written, noteName(vaultPath)));
    // `expected` ist der Stand des Plans (`null`: die Notiz gab es nicht): zwischen Plan und Schreiben liegt der Abruf der Seite.
    if (!(await this.deps.writeNote(vaultPath, written, entry.local?.raw ?? null))) return { kind: entry.local === undefined ? "occupied" : "changed", vaultPath };
    await this.deps.store.save({
      version: 1, wikiPath: entry.wikiPath, pageId,
      raw: written, pushed: page.content, remoteUpdatedAt: page.updatedAt, propertiesDiffer: differs.length > 0,
    });
    return differs.length > 0 ? { kind: "written", vaultPath, differs } : { kind: "written", vaultPath };
  }

  /** Was "Bestand uebernehmen" taete: die Seiten ohne Snapshot, die es nur im Wiki gibt
   *  (`new-remote`, neue Datei) oder zu denen eine Notiz unter demselben Slug liegt (`occupied`,
   *  das Wiki ersetzt deren Text). Eintraege mit Slug-Kollision zaehlen nicht. */
  previewImport(plan: BuiltPlan): ImportPreview {
    const blocked = new Set(plan.collisions.map((c) => c.wikiPath));
    const usable = plan.entries.filter((e) => !blocked.has(e.wikiPath) && e.pageId !== undefined);
    return {
      create: usable.filter((e) => e.state === "new-remote").map((e) => e.wikiPath),
      overwrite: usable.filter((e) => e.state === "occupied" && e.local !== undefined).map((e) => e.wikiPath),
    };
  }

  /** "Bestand uebernehmen": legt zu jeder Wiki-Seite ohne Snapshot die Datei an und schreibt den
   *  Snapshot dazu — fachlich ein Sammel-Pull ueber `new-remote` und `occupied`. Schreibt NIE ins
   *  Wiki: der Client wird nur zum Lesen (`fetchPage`) benutzt. `skip-existing` laesst bestehende
   *  Notizen stehen (auch ohne Snapshot, sie bleiben `occupied`); `wiki-wins` ersetzt ihren Text
   *  durch die Wiki-Fassung und behaelt ihr Frontmatter. Ein Fehler bei einer Seite beendet den
   *  Lauf nicht. */
  async importExisting(plan: BuiltPlan, mode: ImportMode): Promise<ImportReport> {
    const report: ImportReport = { created: 0, overwritten: 0, skipped: 0, propertiesDiffer: [], errors: [] };
    const write = this.deps.writeNote;
    if (write === undefined) return report;
    const blocked = new Set(plan.collisions.map((c) => c.wikiPath));
    for (const entry of plan.entries) {
      if (entry.state !== "new-remote" && entry.state !== "occupied") continue;
      if (blocked.has(entry.wikiPath) || entry.pageId === undefined) { report.skipped++; continue; }
      const existing = entry.state === "occupied" ? entry.local : undefined;
      if (entry.state === "occupied" && (existing === undefined || mode === "skip-existing")) { report.skipped++; continue; }
      try {
        const page = await this.deps.client.fetchPage(entry.pageId);
        const vaultPath = existing?.vaultPath ?? this.vaultPathFor(entry.wikiPath, page.title);
        const prefix = existing === undefined ? "" : localFrontmatterPrefix(existing.raw);
        const anchor = existing === undefined && anchorNeeded(entry.wikiPath, vaultPath, this.deps.syncRoot()) ? entry.wikiPath : undefined;
        const written = editedNoteText(vaultPath, existing?.raw ?? "", prefix !== "" ? prefix + page.content : withFrontmatter(wikiFrontmatter(page, anchor), page.content), "foreign");
        const differs = existing !== undefined && differingProperties(page, extractPageMeta(written, noteName(vaultPath))).length > 0;
        if (!(await write(vaultPath, written, existing?.raw ?? null))) throw new Error(existing === undefined ? t("notice.pullOccupied", entry.wikiPath, vaultPath) : t("notice.pullChanged", entry.wikiPath));
        await this.deps.store.save({
          version: 1, wikiPath: entry.wikiPath, pageId: entry.pageId,
          raw: written, pushed: page.content, remoteUpdatedAt: page.updatedAt, propertiesDiffer: differs,
        });
        if (differs) report.propertiesDiffer.push(entry.wikiPath);
        if (existing === undefined) report.created++;
        else report.overwritten++;
      } catch (err) {
        report.errors.push({ wikiPath: entry.wikiPath, message: errorMessage(err) });
      }
    }
    return report;
  }

  /** Einen verwaisten Snapshot vergessen: weder lokale Datei noch Wiki-Seite existieren
   *  noch, der Snapshot beschreibt also einen Stand, zu dem es keine Seite mehr gibt.
   *  Bis 2026-08-14 war das eine Sackgasse — Push half nicht (kein `local`), Pull half
   *  nicht (kein `remote`), und die Zeile "Veralteter Snapshot" blieb dauerhaft stehen.
   *
   *  Die Zustandspruefung sitzt HIER und nicht nur in der Ansicht: ein Snapshot, zu dem
   *  es noch eine lokale Datei oder eine Wiki-Seite gibt, ist die Vergleichsgrundlage
   *  jedes kuenftigen Drift-Guards. Ihn zu loeschen machte den naechsten Push blind —
   *  er saehe die Seite als `create` und legte sie ein zweites Mal an. */
  /** Der Ausgang aus "occupied": lokale Datei da, Wiki-Seite unter demselben Slug da,
   *  kein Snapshot — das Plugin weiss also nicht, ob die Seite drueben seine eigene ist.
   *  Bis 2026-08-14 loeste das nichts auf; die Wiki-Seite musste von Hand geloescht werden.
   *
   *  Der dokumentierte Entstehungsweg ist nicht "fremde Seite im Weg", sondern:
   *  `createPage` gelingt und das Schreiben des Snapshots danach scheitert. Dann ist die
   *  Seite drueben unsere und traegt Zeichen fuer Zeichen, was wir gepusht haben — und
   *  genau das ist hier die Bedingung. Sie ist mit Absicht so eng: ein Snapshot ist die
   *  Behauptung "das haben wir gepusht", und der naechste Push handelt auf ihr. Weicht
   *  der Inhalt ab, wird deshalb NICHT uebernommen — auch nicht "auf Wunsch". Dieser
   *  Weg schreibt nie ins Wiki; er kann im schlimmsten Fall nichts tun. */
  async adoptOccupied(entry: SyncEntry, meta: TransformResult): Promise<AdoptOutcome> {
    if (entry.state !== "occupied") return { kind: "blocked", reason: "not-occupied" };
    const pageId = entry.pageId;
    if (pageId === undefined || entry.local === undefined) return { kind: "blocked", reason: "incomplete" };

    const page = await this.deps.client.fetchPage(pageId);
    // Das unsichtbare Zeichen ist kein Unterschied; gemerkt wird, was wirklich drueben steht.
    if (bare(page.content) !== bare(meta.content)) return { kind: "blocked", reason: "content-differs" };
    const differs = differingProperties(page, meta);
    if (differs.length > 0) return { kind: "blocked", reason: "properties-differ", differs };
    await this.deps.store.save({
      version: 1, wikiPath: entry.wikiPath, pageId,
      raw: entry.local.raw, pushed: page.content, remoteUpdatedAt: page.updatedAt, propertiesDiffer: false,
    });
    return { kind: "adopted" };
  }

  async forgetSnapshot(entry: SyncEntry): Promise<ForgetOutcome> {
    if (entry.state !== "stale-snapshot") return { kind: "blocked", reason: "not-stale" };
    await this.deps.store.remove(entry.wikiPath);
    return { kind: "forgotten" };
  }
}
