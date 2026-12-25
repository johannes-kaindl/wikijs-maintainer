// vendored from obsidian-kit@0.169.0, src/apps/wikijs-maintainer/core/snapshot.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Snapshot einer gesyncten Seite. Drei Teile, weil die Transformation einweg ist:
// `raw` beantwortet "lokal geaendert?" (gegen den heutigen Dateiinhalt), `pushed`
// beantwortet "was steht drueben, wenn niemand am Wiki war", und `remoteUpdatedAt`
// beantwortet "remote geaendert?" (Spec § 3).
// Das Satzformat (JSON, zwei Leerzeichen, Zeilenende) liefert code-kit `jsonRecordCodec`: ein kaputter
// Snapshot ergibt `null` und wird behandelt wie "kein Snapshot" — die Seite gilt dann als neu, was
// schlimmstenfalls einen Konflikt-Dialog erzeugt. Ein Wurf wuerde den ganzen Sync-Lauf abbrechen; das ist
// der Grund fuer eine Datei je Seite (Spec § 2).
import { jsonRecordCodec, type RecordCodec } from "../../../kit/snapshot-store";

interface SnapshotRecord {
  version: 1;
  wikiPath: string;
  pageId: number;
  raw: string;
  pushed: string;
  remoteUpdatedAt: string;
}

export interface Snapshot extends SnapshotRecord {
  /** Der Pull hat den Text geholt, die Notiz traegt aber andere Eigenschaften (Titel, Beschreibung, Tags, Sichtbarkeit) als die Wiki-Seite. Solange
   *  das steht, gilt die Seite als im Wiki geaendert, und der Push fragt. `false`: beim Abgleich verglichen und gleich.
   *  Fehlt das Feld, stammt der Satz von 0.6.0 oder aelter, und niemand hat verglichen: der Push holt das nach. Deshalb kein Pflichtfeld. */
  propertiesDiffer?: boolean;
}

export const snapshotCodec: RecordCodec<Snapshot> = jsonRecordCodec<SnapshotRecord>(1, {
  wikiPath: "string", pageId: "number", raw: "string", pushed: "string", remoteUpdatedAt: "string",
});

export const serializeSnapshot = (snapshot: Snapshot): string => snapshotCodec.serialize(snapshot);

export const parseSnapshot = (text: string): Snapshot | null => snapshotCodec.parse(text);
