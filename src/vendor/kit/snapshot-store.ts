// vendored from code-kit@0.145.0, src/ts/pure/snapshot-store.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** The last synced state of each object, one JSON file per object: the third side of `three-way-plan`. No I/O of its own: the files are a
 *  port. A defective file is skipped, so it costs one object and not the whole stock.
 *
 *  Origin: wikijs-maintainer `obsidian/snapshot-store.ts` and `core/snapshot.ts` (obsidian-kit `apps/wikijs-maintainer`, D39). The record
 *  format stays the consumer's (`jsonRecordCodec`), file names and text are those of the source, so existing files are read unchanged.
 *  Against the source: an adoption that broke off is resumed (before, the first copied file hid all the others), a removed record is also
 *  removed from the folder it was adopted from (before, the last removal brought the whole old stock back), and `save` adopts first
 *  (before, a save into the still empty folder hid the old stock).
 *
 *  A running adoption is marked by a file in `dir`. If `dir` is synced, give {@link SnapshotStoreOptions.deviceId}: the mark then
 *  carries the device and only the own one is read, so a mark of another device does not make this one copy the old stock again.
 *  With an id, an unnamed mark of an earlier version is ignored too. Calls that overlap on one store share one adoption; it starts only
 *  after the `remove` calls under way, and a `remove` waits for the adoption under way.
 *
 *  Limit, kept on purpose (Welle 49): a file is named by the 32-bit FNV-1a hash of the key, so two keys that collide share one
 *  file and the later save replaces the earlier state. `remove` of one of them drops the shared
 *  file too. A clash is rare and falls on the safe side (the other object shows as unsynced, nothing is overwritten unasked). */
import { ensureDir, type DirStore } from "./ensure-dir";
import { fnv1a32Hex } from "./fnv1a";
import { isRecord } from "./is-record";

/** What the store needs from the file system. `write` must not leave a truncated file when it breaks off (write beside, then rename);
 *  a port that does this by keeping the old version under `<path><previousSuffix>` reads it from `read` and drops it in `remove`. */
export interface SnapshotFiles extends DirStore {
  /** The files directly in `folder`, with full paths. Called for existing folders only. */
  list(folder: string): Promise<{ files: string[] }>;
  /** The current (or previous complete) text, `null` if there is none. A read error rejects. */
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  /** Missing is not an error. */
  remove(path: string): Promise<void>;
}

export interface RecordCodec<T> {
  serialize(record: T): string;
  /** `null` for anything that is not a record of this format. Never throws. */
  parse(text: string): T | null;
}

/** JSON, two spaces, final newline; `parse` asks for `version` and for the type of every named field and keeps fields it does not know. */
export function jsonRecordCodec<T extends { version: number }>(
  version: T["version"],
  fields: { [K in Exclude<keyof T, "version">]: "string" | "number" | "boolean" },
): RecordCodec<T> {
  const wanted = Object.entries<string>(fields);
  return {
    serialize: (record) => `${JSON.stringify(record, null, 2)}\n`,
    parse(text) {
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        return null;
      }
      if (!isRecord(value) || value.version !== version) return null;
      return wanted.every(([name, type]) => typeof value[name] === type) ? (value as T) : null;
    },
  };
}

/** File name of the record for `key`: 8 hex digits of FNV-1a, because a key may hold `/`. The record itself carries the key. */
export function snapshotFileName(key: string): string {
  return `${fnv1a32Hex(key)}.json`;
}

export interface SnapshotStoreOptions<T> {
  files: SnapshotFiles;
  /** The folder of the records, without trailing slash. */
  dir: string;
  /** An earlier folder. As long as `dir` holds no record, its records are copied (not moved) to `dir`; `dir` wins afterwards. */
  adoptFrom?: string;
  codec: RecordCodec<T>;
  keyOf: (record: T) => string;
  /** Default `.prev`: a file of which only the previous version is left still counts. */
  previousSuffix?: string;
  /** An id of this device that does not travel with the sync (the caller keeps it outside synced data). */
  deviceId?: string;
}

export interface SnapshotStore<T> {
  loadAll(): Promise<T[]>;
  /** What `loadAll` would return, without writing anything (for readers that must not change the stock). */
  peekAll(): Promise<T[]>;
  save(record: T): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Lies in `dir` while an adoption runs. Not `.json`, so no reader takes it for a record. */
const ADOPTING = "adoption-pending";

export function createSnapshotStore<T>(options: SnapshotStoreOptions<T>): SnapshotStore<T> {
  const { files, dir, codec, keyOf } = options;
  const previous = options.previousSuffix ?? ".prev";
  const from = options.adoptFrom === dir ? undefined : options.adoptFrom;
  // hashed: the id is the caller's text and becomes part of a file name
  const marker = `${dir}/${ADOPTING}${options.deviceId === undefined ? "" : `-${fnv1a32Hex(options.deviceId)}`}`;
  const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
  let adopted = from === undefined;
  let running: Promise<void> | undefined;
  /** Settles when every `remove` called so far is through. */
  let removals: Promise<unknown> = Promise.resolve();

  async function recordPaths(folder: string): Promise<string[]> {
    if (!(await files.exists(folder))) return [];
    const paths = (await files.list(folder)).files.map((f) => (f.endsWith(`.json${previous}`) ? f.slice(0, -previous.length) : f));
    return [...new Set(paths.filter((f) => f.endsWith(".json")))];
  }

  /** The records of `dir` and those of the earlier folder that still have to be copied. */
  async function survey(): Promise<{ present: string[]; missing: string[]; broken: boolean }> {
    const present = await recordPaths(dir);
    if (from === undefined) return { present, missing: [], broken: false };
    const broken = await files.exists(marker);
    if (!broken && present.length > 0) return { present, missing: [], broken };
    const have = new Set(present.map(nameOf));
    return { present, missing: (await recordPaths(from)).filter((p) => !have.has(nameOf(p))), broken };
  }

  // after the removals under way: a copy made beside them would bring their records back
  const adopt = (): Promise<void> => (running ??= removals.then(copyMissing).finally(() => { running = undefined; }));

  async function copyMissing(): Promise<void> {
    const { missing, broken } = await survey();
    if (missing.length > 0) {
      await ensureDir(files, dir);
      await files.write(marker, "");
      for (const path of missing) {
        const text = await files.read(path);
        if (text !== null) await files.write(`${dir}/${nameOf(path)}`, text);
      }
    }
    if (missing.length > 0 || broken) await files.remove(marker);
    adopted = true;
  }

  async function readAll(paths: string[]): Promise<T[]> {
    const out: T[] = [];
    for (const path of paths) {
      const text = await files.read(path);
      const record = text === null ? null : codec.parse(text);
      if (record !== null) out.push(record);
    }
    return out;
  }

  return {
    async loadAll() {
      if (from !== undefined) await adopt();
      return readAll(await recordPaths(dir));
    },
    async peekAll() {
      const { present, missing } = await survey();
      return readAll([...present, ...missing]);
    },
    async save(record) {
      if (!adopted) await adopt();
      await ensureDir(files, dir);
      await files.write(`${dir}/${snapshotFileName(keyOf(record))}`, codec.serialize(record));
    },
    remove(key) {
      const adopting = running;
      const work = (async () => {
        const name = snapshotFileName(key);
        // a copy under way would write the record back; whether it succeeds is the loader's business
        await adopting?.catch(() => {});
        // The source first: broken off between the two, the record is still in `dir`, and nothing comes back.
        if (from !== undefined) await files.remove(`${from}/${name}`);
        await files.remove(`${dir}/${name}`);
      })();
      removals = Promise.allSettled([removals, work]);
      return work;
    },
  };
}
