// vendored from code-kit@0.145.0, src/ts/pure/three-way-plan.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Three-way comparison of a local side, a remote side and the last synced state (the snapshot): what happened to each object since the
 *  last sync. No I/O and no knowledge of what the objects are: the caller passes three lists and says how to read key, content and revision.
 *
 *  Origin: wikijs-maintainer `core/sync-plan.ts` (obsidian-kit `apps/wikijs-maintainer`, D39). The state names lost their wiki
 *  wording: `create` is `local-only`, `new-remote` is `remote-only`, `occupied` is `untracked-both`, `update` is `local-changed`,
 *  `removed-locally` is `local-removed`, `remote-deleted` is `remote-removed`, `stale-snapshot` is `both-removed`; `remote-changed`,
 *  `conflict`, `moved` and `unchanged` keep theirs. Labels and severities of the states are UI and stay with the consumer.
 *
 *  "Changed" means: the local content differs from the content in the snapshot, resp. the remote revision differs from the one in the
 *  snapshot. Contents and revisions are compared as strings, nothing is normalised. */

export type ThreeWayState =
  | "local-only"
  | "remote-only"
  | "untracked-both"
  | "local-changed"
  | "remote-changed"
  | "conflict"
  | "local-removed"
  | "remote-removed"
  | "both-removed"
  | "moved"
  | "unchanged";

export interface ThreeWayEntry<L, S, R> {
  key: string;
  state: ThreeWayState;
  local?: L;
  remote?: R;
  snapshot?: S;
  /** Only for `moved`: the key under which snapshot and remote object still stand. */
  movedFrom?: string;
}

export interface ThreeWayPlanInput<L, S, R> {
  locals: readonly L[];
  snapshots: readonly S[];
  remotes: readonly R[];
  local: { key(item: L): string; content(item: L): string };
  snapshot: { key(item: S): string; content(item: S): string; revision(item: S): string };
  remote: {
    key(item: R): string;
    revision(item: R): string;
    /** A second part of the identity (a wiki's language). `undefined`: the object belongs to `namespace`. */
    namespace?(item: R): string | undefined;
  };
  /** The namespace that locals and snapshots belong to. Set: remote objects of any other namespace do not exist for this plan.
   *  Unset: a remote object that names a namespace stays an entry of its own and never meets a local or snapshot. */
  namespace?: string;
}

const byKey = (a: { key: string }, b: { key: string }): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** One entry per namespace and key found in any of the three lists, sorted by key (so a list view does not jump between two runs).
 *  Of two items of one list with the same namespace and key the later one wins; the caller keeps its keys unique. */
export function planThreeWay<L, S, R>(input: ThreeWayPlanInput<L, S, R>): ThreeWayEntry<L, S, R>[] {
  interface Slot { key: string; local?: L; snapshot?: S; remote?: R }
  const own = input.namespace ?? "";
  const slots = new Map<string, Slot>();
  const slot = (namespace: string, key: string): Slot => {
    const id = JSON.stringify([namespace, key]);
    let found = slots.get(id);
    if (found === undefined) slots.set(id, (found = { key }));
    return found;
  };

  for (const local of input.locals) slot(own, input.local.key(local)).local = local;
  for (const snapshot of input.snapshots) slot(own, input.snapshot.key(snapshot)).snapshot = snapshot;
  for (const remote of input.remotes) {
    const namespace = input.remote.namespace?.(remote);
    if (input.namespace !== undefined && namespace !== undefined && namespace !== input.namespace) continue;
    slot(namespace ?? own, input.remote.key(remote)).remote = remote;
  }

  const remoteUnchanged = (remote: R, snapshot: S): boolean => input.remote.revision(remote) === input.snapshot.revision(snapshot);
  const decide = ({ local, snapshot, remote }: Slot): ThreeWayState => {
    if (snapshot === undefined) {
      if (local === undefined) return "remote-only";
      return remote === undefined ? "local-only" : "untracked-both";
    }
    if (local === undefined) return remote === undefined ? "both-removed" : "local-removed";
    if (remote === undefined) return "remote-removed";
    const localChanged = input.local.content(local) !== input.snapshot.content(snapshot);
    const remoteChanged = !remoteUnchanged(remote, snapshot);
    if (localChanged) return remoteChanged ? "conflict" : "local-changed";
    return remoteChanged ? "remote-changed" : "unchanged";
  };

  const entries: ThreeWayEntry<L, S, R>[] = [...slots.values()]
    .map((s) => ({ key: s.key, state: decide(s), local: s.local, remote: s.remote, snapshot: s.snapshot }))
    .sort(byKey);

  // Renames: a `local-only` and a `local-removed` entry with EXACTLY the same content are one object under a new key. Cautious, because a
  // wrongly recognised move moves a foreign object: the content must not be blank, the match must be unique in BOTH directions, and the
  // remote side must be unchanged since the snapshot. In doubt both entries stay, and the user decides. Grouped by content: a renamed
  // folder makes as many candidates as it has files.
  const created = new Map<string, ThreeWayEntry<L, S, R>[]>();
  const removed = new Map<string, ThreeWayEntry<L, S, R>[]>();
  const group = (into: typeof created, content: string, entry: ThreeWayEntry<L, S, R>): void => {
    const list = into.get(content);
    if (list === undefined) into.set(content, [entry]);
    else list.push(entry);
  };
  for (const entry of entries) {
    if (entry.state === "local-only" && entry.local !== undefined) group(created, input.local.content(entry.local), entry);
    else if (entry.state === "local-removed" && entry.snapshot !== undefined) group(removed, input.snapshot.content(entry.snapshot), entry);
  }

  const folded = new Set<ThreeWayEntry<L, S, R>>();
  const moves: ThreeWayEntry<L, S, R>[] = [];
  for (const [content, news] of created) {
    const olds = removed.get(content);
    const added = news[0];
    const old = olds?.[0];
    if (news.length !== 1 || olds?.length !== 1 || added === undefined || old === undefined || content.trim() === "") continue;
    if (old.remote === undefined || old.snapshot === undefined || !remoteUnchanged(old.remote, old.snapshot)) continue;
    folded.add(added).add(old);
    moves.push({ key: added.key, state: "moved", local: added.local, remote: old.remote, snapshot: old.snapshot, movedFrom: old.key });
  }
  if (moves.length === 0) return entries;
  return [...entries.filter((e) => !folded.has(e)), ...moves].sort(byKey);
}
