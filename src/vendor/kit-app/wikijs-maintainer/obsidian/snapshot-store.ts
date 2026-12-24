// vendored from obsidian-kit@0.164.6, src/apps/wikijs-maintainer/obsidian/snapshot-store.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Snapshots als Einzeldateien im Plugin-Datenordner (Spec § 2): data.json bleibt den
// Settings vorbehalten, und ein defekter Snapshot reisst nicht den Bestand mit —
// loadAll ueberspringt ihn, statt zu werfen. Die Ablage ist der Baustein `snapshot-store` aus code-kit
// (eine Datei je Seite, Hash-Dateiname, Uebernahme aus dem Plugin-Ordner); hier liegt nur der Port auf den Obsidian-Adapter.
import { normalizePath, type DataAdapter } from "obsidian";
import { snapshotCodec, type Snapshot } from "../core/snapshot";
import { createSnapshotStore, snapshotFileName, type SnapshotFiles, type SnapshotStore as KitSnapshotStore } from "../../../kit/snapshot-store";
import { readTextOrPrev, removeWithPrev, replaceTextSafely, REPLACE_PREV_SUFFIX } from "../../../kit-obsidian/replace-file-safely";
import { normalizeVaultDir } from "../../../kit/vault-path";

/** Die Dateien des Bausteins ueber den Adapter: sicher ersetzen statt `adapter.write` (das kuerzt das Ziel zuerst auf 0 Bytes), ein Fehlschlag wirft. */
function filesOf(adapter: DataAdapter): SnapshotFiles {
  return {
    exists: (path) => adapter.exists(path),
    mkdir: (path) => adapter.mkdir(path),
    list: async (folder) => ({ files: (await adapter.list(folder)).files }),
    read: (path) => readTextOrPrev(adapter, path),
    async write(path, text) {
      const r = await replaceTextSafely(adapter, path, text);
      if (!r.ok) throw new Error(r.message);
    },
    remove: (path) => removeWithPrev(adapter, path),
  };
}

export class SnapshotStore {
  private readonly store: KitSnapshotStore<Snapshot>;
  private readonly dir: string;

  /** `folder` leer: Plugin-Ordner (bisheriges Verhalten). Gesetzt: Ordner im Vault, damit die
   *  Snapshots mit dem Vault auf ein zweites Geraet reisen; die Snapshots im Plugin-Ordner werden beim ersten Laden kopiert (nicht verschoben). */
  constructor(adapter: DataAdapter, pluginDir: string, folder = "", deviceId?: string) {
    // NFC wie jeder Vault-Pfad: `replaceTextSafely`/`readTextOrPrev` normalisieren jeden Dateipfad, ein NFD geschriebener Ordner
    // (Android, Linux: Bytes zaehlen) wuerde sonst im Listing gesehen, beim Lesen aber verfehlt und uebersprungen.
    const bare = normalizeVaultDir(folder.trim());
    const vaultFolder = bare === "" ? "" : normalizePath(bare);
    const legacy = `${pluginDir}/snapshots`;
    this.dir = vaultFolder === "" ? legacy : vaultFolder;
    this.store = createSnapshotStore<Snapshot>({
      files: filesOf(adapter),
      dir: this.dir,
      ...(deviceId === undefined ? {} : { deviceId }),
      ...(vaultFolder === "" ? {} : { adoptFrom: legacy }),
      codec: snapshotCodec,
      keyOf: (s) => s.wikiPath,
      previousSuffix: REPLACE_PREV_SUFFIX,
    });
  }

  pathOf(wikiPath: string): string {
    return `${this.dir}/${snapshotFileName(wikiPath)}`;
  }

  loadAll(): Promise<Snapshot[]> {
    return this.store.loadAll();
  }

  /** Dieselben Snapshots wie `loadAll`, ohne etwas zu schreiben (fuer die CLI-Aktionen, die nichts aendern duerfen). */
  peekAll(): Promise<Snapshot[]> {
    return this.store.peekAll();
  }

  save(snapshot: Snapshot): Promise<void> {
    return this.store.save(snapshot);
  }

  remove(wikiPath: string): Promise<void> {
    return this.store.remove(wikiPath);
  }
}
