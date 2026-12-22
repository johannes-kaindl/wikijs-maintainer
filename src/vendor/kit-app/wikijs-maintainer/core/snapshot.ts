// vendored from obsidian-kit@0.161.1, src/apps/wikijs-maintainer/core/snapshot.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Snapshot einer gesyncten Seite. Drei Teile, weil die Transformation einweg ist:
// `raw` beantwortet "lokal geaendert?" (gegen den heutigen Dateiinhalt), `pushed`
// beantwortet "was steht drueben, wenn niemand am Wiki war", und `remoteUpdatedAt`
// beantwortet "remote geaendert?" (Spec § 3).
// Das Satzformat (JSON, zwei Leerzeichen, Zeilenende) liefert code-kit `jsonRecordCodec`: ein kaputter
// Snapshot ergibt `null` und wird behandelt wie "kein Snapshot" — die Seite gilt dann als neu, was
// schlimmstenfalls einen Konflikt-Dialog erzeugt. Ein Wurf wuerde den ganzen Sync-Lauf abbrechen; das ist
// der Grund fuer eine Datei je Seite (Spec § 2).
import { jsonRecordCodec } from "../../../kit/snapshot-store";

export interface Snapshot {
  version: 1;
  wikiPath: string;
  pageId: number;
  raw: string;
  pushed: string;
  remoteUpdatedAt: string;
}

export const snapshotCodec = jsonRecordCodec<Snapshot>(1, {
  wikiPath: "string", pageId: "number", raw: "string", pushed: "string", remoteUpdatedAt: "string",
});

export const serializeSnapshot = (snapshot: Snapshot): string => snapshotCodec.serialize(snapshot);

export const parseSnapshot = (text: string): Snapshot | null => snapshotCodec.parse(text);
