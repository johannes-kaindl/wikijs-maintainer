// vendored from obsidian-kit@0.178.0, src/apps/wikijs-maintainer/core/sync-plan.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Zustandsmaschine aus Spec § 3. Pure und ohne I/O: sie bekommt drei Listen und
// gibt eine Liste zurueck. Genau deshalb ist jede Zeile der Spec-Tabelle ein Test,
// der in Millisekunden laeuft — ohne Wiki, ohne Vault, ohne Obsidian.
import type { WikiRemotePage } from "../../../kit/wikijs-api";
import { planThreeWay, type ThreeWayState } from "../../../kit/three-way-plan";
import type { Snapshot } from "./snapshot";
import { plainNoteText } from "../../../kit/note-edit";
import { unquietValue } from "../../../kit/quiet-marks";
import { withFormerPages } from "./former-pages";

export interface LocalPage {
  vaultPath: string;
  wikiPath: string;
  /** Rohinhalt der Datei — die Vergleichsgrundlage gegen `snapshot.raw`. */
  raw: string;
  /** Bereits transformierte Fassung — was gepusht wuerde. */
  transformed: string;
}

export type RemotePage = WikiRemotePage;

export type SyncState =
  | "create"
  | "update"
  | "remote-changed"
  | "conflict"
  | "occupied"
  | "removed-locally"
  | "remote-deleted"
  | "new-remote"
  | "stale-snapshot"
  | "moved"
  | "unchanged";

/** Eine abgeglichene Seite, deren Notiz fehlt. Ob es sie im Wiki noch gibt, sagt erst die Abfrage mit `pageId`: unter ihrem alten Pfad fehlt auch eine nur verschobene. */
export interface FormerPage {
  wikiPath: string;
  pageId: number;
}

export interface SyncEntry {
  wikiPath: string;
  state: SyncState;
  pageId?: number;
  local?: LocalPage;
  remote?: RemotePage;
  snapshot?: Snapshot;
  /** Nur bei `moved`: der Wiki-Pfad, unter dem die Seite bisher stand (Snapshot und Wiki-Seite). */
  movedFrom?: string;
  /** Nur bei `create`: Wiki-Pfade abgeglichener Seiten, deren Notiz fehlt und von denen diese stammen kann (umbenannt und zugleich geaendert). Der Push
   *  legt dann nichts ohne Rueckfrage an (`former-pages.ts`). */
  formerPages?: FormerPage[];
}

export interface PlanInput {
  locals: LocalPage[];
  snapshots: Snapshot[];
  remotes: RemotePage[];
  /** Eingestellte Wiki-Sprache. Lokale Seiten und Snapshots gehoeren zu ihr; Seiten anderer
   *  Sprachen sind fuer diesen Plan nicht vorhanden. */
  locale?: string;
}

/** Die Zustaende des Bausteins (code-kit `three-way-plan`, ohne Wiki-Wort) in den Namen dieses Plugins. Als `Record` ueber die Union: ein neuer
 *  Zustand des Bausteins bricht den Build, statt unbenannt in der Oberflaeche zu erscheinen. Die Namen stehen im CLI und in den Sprachtexten und bleiben. */
const WIKI_STATE: Record<ThreeWayState, SyncState> = {
  "local-only": "create",
  "remote-only": "new-remote",
  "untracked-both": "occupied",
  "local-changed": "update",
  "remote-changed": "remote-changed",
  conflict: "conflict",
  "local-removed": "removed-locally",
  "remote-removed": "remote-deleted",
  "both-removed": "stale-snapshot",
  moved: "moved",
  unchanged: "unchanged",
};

/** Fuehrt die drei Quellen ueber Sprache und Wiki-Pfad zusammen und entscheidet je Eintrag (Spec § 3), im Baustein `planThreeWay`.
 *  Sortiert nach Pfad — die Status-Ansicht soll zwischen zwei Laeufen nicht umspringen, auch wenn die API die Seiten anders herum liefert.
 *  Der Schluessel ist Sprache plus Pfad, nicht der Pfad allein: zwei Seiten gleichen Pfads in zwei Sprachen teilen sich keinen Slot. Lokale Dateien
 *  und Snapshots tragen keine Sprache; sie gehoeren zur eingestellten, und eine Seite in fremder Sprache ist fuer diesen Plan nicht vorhanden.
 *  Umbenennungen (`moved`) erkennt der Baustein konservativ: gleicher Rohtext, nicht leer, eindeutig in beide Richtungen, Wiki-Seite seit dem Snapshot unveraendert. */
export function planSync(input: PlanInput): SyncEntry[] {
  const entries = planThreeWay<LocalPage, Snapshot, RemotePage>({
    locals: input.locals,
    snapshots: input.snapshots.filter((s) => s.withdrawn !== true),
    remotes: input.remotes,
    // Verglichen ohne BOM und mit LF: ein Pull schreibt in den Zeilenenden der Notiz (`swapNote`), der Snapshot hält den Text davor. Ebenso ohne das unsichtbare Zeichen von `quiet-marks`.
    local: { key: (l) => l.wikiPath, content: (l) => unquietValue(plainNoteText(l.raw)) },
    snapshot: { key: (s) => s.wikiPath, content: (s) => unquietValue(plainNoteText(s.raw)), revision: (s) => s.remoteUpdatedAt },
    remote: { key: (r) => r.path, revision: (r) => r.updatedAt, namespace: (r) => r.locale },
    namespace: input.locale,
  }).map((e): SyncEntry => ({
    wikiPath: e.key,
    state: withOpenProperties(WIKI_STATE[e.state], e.snapshot),
    pageId: e.snapshot?.pageId ?? e.remote?.id,
    local: e.local,
    remote: e.remote,
    snapshot: e.snapshot,
    ...(e.movedFrom === undefined ? {} : { movedFrom: e.movedFrom }),
  }));
  return withFormerPages(entries, input.snapshots.filter((s) => s.withdrawn === true));
}

/** Eine Seite, deren Eigenschaften nach dem Pull noch abweichen, ist weiter im Wiki geaendert; mit einer lokalen Aenderung dazu ein Konflikt. */
function withOpenProperties(state: SyncState, snapshot: Snapshot | undefined): SyncState {
  if (snapshot?.propertiesDiffer !== true) return state;
  if (state === "unchanged") return "remote-changed";
  return state === "update" ? "conflict" : state;
}

/** Zustand → i18n-Schluessel. Als `Record` ueber die Union geschrieben, nicht als
 *  switch mit default: ein neuer Zustand bricht damit den Build statt in der
 *  Oberflaeche unbeschriftet zu erscheinen. */
const STATUS_LABEL_KEY: Record<SyncState, string> = {
  create: "status.create",
  update: "status.update",
  "remote-changed": "status.remoteChanged",
  conflict: "status.conflict",
  occupied: "status.occupied",
  "removed-locally": "status.removedLocally",
  "remote-deleted": "status.remoteDeleted",
  "new-remote": "status.newRemote",
  "stale-snapshot": "status.staleSnapshot",
  moved: "status.moved",
  unchanged: "status.unchanged",
};

/** Grobe Einordnung eines Zustands fuer den Status-Indikator (UI-STANDARD § 8): `ok` = nichts zu
 *  tun, `warning` = eine Aktion steht an, `error` = blockiert oder widerspruechlich. Als `Record`
 *  ueber die Union, damit ein neuer Zustand den Build bricht statt ohne Indikator zu erscheinen. */
export type StatusKind = "ok" | "warning" | "error";

const STATUS_KIND: Record<SyncState, StatusKind> = {
  create: "warning",
  update: "warning",
  "remote-changed": "warning",
  conflict: "error",
  occupied: "error",
  "removed-locally": "warning",
  "remote-deleted": "error",
  "new-remote": "warning",
  "stale-snapshot": "warning",
  moved: "warning",
  unchanged: "ok",
};

export function statusKind(state: SyncState): StatusKind {
  return STATUS_KIND[state];
}

export function statusLabelKey(state: SyncState): string {
  return STATUS_LABEL_KEY[state];
}
