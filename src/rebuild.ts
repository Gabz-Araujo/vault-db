import { parseNote } from "./parser.js";
import {
  compareUtf8,
  type DocId,
  type ParsedNote,
  type StoreSnapshot,
} from "./types.js";
import { Wal } from "./wal.js";

export interface ReplayedWalState {
  wal: Wal;
  notes: Map<DocId, ParsedNote>;
  lastLsn: number;
}

/**
 * Replays all valid records from wal.log into a fresh note map and lastLsn.
 */
export function replayWal(dir: string): ReplayedWalState {
  const wal = Wal.open(dir);
  const notes = new Map<DocId, ParsedNote>();
  let lastLsn = 0;

  for (const record of wal.readAll()) {
    lastLsn = record.lsn;
    if (record.op === "put") {
      notes.set(record.docId, parseNote(record.docId, record.content));
    } else {
      notes.delete(record.docId);
    }
  }

  return { wal, notes, lastLsn };
}

/**
 * Independently replays wal.log from scratch and returns a canonical StoreSnapshot.
 */
export function rebuildFromWal(dir: string): StoreSnapshot {
  const { notes, lastLsn } = replayWal(dir);
  const sortedNotes = Array.from(notes.values()).sort((a, b) =>
    compareUtf8(a.docId, b.docId),
  );

  return {
    lastLsn,
    notes: sortedNotes,
  };
}
