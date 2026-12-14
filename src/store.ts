import { parseNote } from "./parser.js";
import { replayWal } from "./rebuild.js";
import {
  compareUtf8,
  type DocId,
  type ParsedNote,
  type SearchHit,
  type StoreSnapshot,
  type WalRecord,
} from "./types.js";
import type { Wal } from "./wal.js";

function cloneNote(note: ParsedNote): ParsedNote {
  return {
    docId: note.docId,
    title: note.title,
    links: [...note.links],
    body: note.body,
  };
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let idx = 0;

  while (true) {
    const found = haystack.indexOf(needle, idx);
    if (found === -1) {
      break;
    }
    count += 1;
    idx = found + needle.length;
  }

  return count;
}

/**
 * In-memory Markdown knowledge base backed by an append-only WAL.
 */
export class VaultStore {
  private readonly wal: Wal;
  private readonly notes: Map<DocId, ParsedNote>;
  private lastLsn: number;

  private constructor(
    wal: Wal,
    notes: Map<DocId, ParsedNote>,
    lastLsn: number,
  ) {
    this.wal = wal;
    this.notes = notes;
    this.lastLsn = lastLsn;
  }

  static open(dir: string): VaultStore {
    const { wal, notes, lastLsn } = replayWal(dir);
    return new VaultStore(wal, notes, lastLsn);
  }

  put(docId: DocId, content: string, ts: number = Date.now()): ParsedNote {
    const nextLsn = this.lastLsn + 1;
    const record: WalRecord = {
      lsn: nextLsn,
      op: "put",
      docId,
      content,
      ts,
    };

    this.wal.append(record);
    this.lastLsn = nextLsn;

    const parsed = parseNote(docId, content);
    this.notes.set(docId, parsed);
    return cloneNote(parsed);
  }

  delete(docId: DocId, ts: number = Date.now()): void {
    const nextLsn = this.lastLsn + 1;
    const record: WalRecord = {
      lsn: nextLsn,
      op: "delete",
      docId,
      ts,
    };

    this.wal.append(record);
    this.lastLsn = nextLsn;
    this.notes.delete(docId);
  }

  get(docId: DocId): ParsedNote | undefined {
    const note = this.notes.get(docId);
    return note ? cloneNote(note) : undefined;
  }

  getLinks(docId: DocId): DocId[] {
    const note = this.notes.get(docId);
    return note ? [...note.links] : [];
  }

  search(query: string): SearchHit[] {
    if (query.length === 0) {
      return [];
    }

    const needle = query.toLowerCase();
    const hits: SearchHit[] = [];

    for (const note of this.notes.values()) {
      const score = countOccurrences(note.body.toLowerCase(), needle);
      if (score > 0) {
        hits.push({ docId: note.docId, score });
      }
    }

    hits.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return compareUtf8(a.docId, b.docId);
    });

    return hits;
  }

  snapshot(): StoreSnapshot {
    const notes = Array.from(this.notes.values())
      .map(cloneNote)
      .sort((a, b) => compareUtf8(a.docId, b.docId));

    return {
      lastLsn: this.lastLsn,
      notes,
    };
  }
}
