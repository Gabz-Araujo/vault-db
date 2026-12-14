# vault-db

`vault-db` is a local-first storage and search engine for Markdown knowledge bases, built from scratch in TypeScript on Node.js.

A write-ahead log (WAL), immutable segments, and compaction form the storage core; all secondary indexes (link graph, PageRank, positional inverted index with BM25F, and an HNSW vector index backed by epoch-frozen LSA) are derived strictly from the log.

The primary invariant is **deterministic incremental maintenance**: after any edit sequence or crash, live state must match a full rebuild from the WAL, and post-compaction LSA vectors and the HNSW graph must be byte-identical to a rebuild.

---

## Hard Constraints

- **Runtime & Language:** TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), Node.js `>=22.2.0` (ESM via `NodeNext`).
- **Allowed Dependencies:** `zod` (runtime); `vitest`, `fast-check`, `@biomejs/biome`, `tsx`, `typescript`, `@types/node` (dev).
- **Zero External Engines:** No SQLite, no embedded databases, no search libraries, no ML/LLM models, no network calls, and no GPU.
- **Data:** Synthetic Markdown notes only.

## Global Determinism Invariants

These contracts hold from v0.1 onward:

1. **Canonical Ordering:** `docId`, terms, links, and tie-breakers are sorted strictly by ascending UTF-8 byte order (`Buffer.compare`), never `localeCompare`.
2. **Rebuild Oracle:** Every piece of derived state is reconstructible purely by replaying `wal.log` via `rebuildFromWal(dir)` in `src/rebuild.ts`.
3. **Floating-Point & RNG Rules (upcoming indexing sessions):** Accumulate sequentially in IEEE-754 `Float64Array`, normalize `-0` to `+0` before casting to little-endian `Float32Array`, and use a self-contained seeded PRNG (never `Math.random()`).

---

## Current Baseline: v0.1

The v0.1 seed provides the minimal deterministic WAL + in-memory store + rebuild oracle baseline:

- **Append-only WAL (`src/wal.ts`)** using binary frames `[length: u32le][crc32: u32le][utf8 json payload]` with `node:zlib`'s built-in `crc32`. Stops cleanly on an incomplete trailing frame and throws on CRC mismatches in complete frames.
- **Markdown parser (`src/parser.ts`)** extracting the first `# Heading` (falling back to `docId`) and deduplicated `[[wikilink]]` targets (stripping `|alias` and `#section`) sorted by UTF-8 byte order.
- **Store (`src/store.ts`)** providing `VaultStore.open(dir)`, `put`, `delete`, `get`, `getLinks`, `search` (case-insensitive substring occurrence count ranked by score descending, `docId` ascending), and `snapshot()`.
- **Rebuild Oracle (`src/rebuild.ts`)** providing `rebuildFromWal(dir)` to independently replay `wal.log` into a canonical `StoreSnapshot`.

### Directory Layout

```text
vault-db/
├── package.json
├── tsconfig.json
├── biome.json
├── LICENSE
├── README.md
├── src/
│   ├── types.ts
│   ├── wal.ts
│   ├── parser.ts
│   ├── store.ts
│   ├── rebuild.ts
│   └── index.ts
└── test/
    └── store.test.ts
```

### Usage

```ts
import { VaultStore, rebuildFromWal } from "./src/index.js";

const store = VaultStore.open("./my-vault-db");

store.put(
  "notes/intro.md",
  "# Introduction\n\nSee [[notes/architecture#wal|WAL Design]] and [[notes/graph]].",
);
store.put("notes/graph.md", "# Link Graph\n\nBack to [[notes/intro]].");

const hits = store.search("graph");
// [{ docId: "notes/graph.md", score: 1 }, { docId: "notes/intro.md", score: 1 }]

const liveSnapshot = store.snapshot();
const rebuiltSnapshot = rebuildFromWal("./my-vault-db");
// liveSnapshot deep-equals rebuiltSnapshot
```

### Development Commands

```bash
npm run typecheck   # TypeScript strict check (tsc --noEmit)
npm test            # Run Vitest suite
npm run test:watch  # Watch mode
npm run check       # Biome lint + format check
npm run format      # Auto-format with Biome
```

---

## Session Roadmap

| Session | Subsystem                                                                                                                                |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **1**   | `fsync` durability, torn-tail truncation, compact binary WAL codec, randomized child-process kill harness                                |
| **2**   | Immutable segment flush, atomic `MANIFEST` swap (`rename` + directory `fsync`), crash recovery                                           |
| **3**   | MVCC snapshot isolation (refcounted immutable manifests, lock-free reads, orphan segment sweep)                                          |
| **4**   | Segment compaction with tombstone purging and `fast-check` parity tests against `rebuildFromWal`                                         |
| **5**   | Full YAML frontmatter and Markdown parser, normalized link graph, deterministic fixed-order PageRank                                     |
| **6**   | Positional inverted index, BM25F scoring (within `1e-6` of rebuild), phrase queries                                                      |
| **7**   | Epoch-frozen LSA (canonical TF-IDF, seeded randomized SVD with modified Gram-Schmidt and sign-fixing, fold-in)                           |
| **8**   | Deterministic HNSW (ascending `docId` insertion, hashed level assignment, deterministic tie-breaking, byte-identical compaction rebuild) |
| **9**   | Hybrid ranker, query DSL, CLI, and 50k synthetic note benchmark harness                                                                  |

## Final System Targets (~50k Synthetic Notes)

- **Exactness & Parity:** Zero leaked tombstones after compaction; exact rebuild parity for store, link graph, and PageRank; BM25F scores within `1e-6`; byte-identical LSA vectors and HNSW graph after compaction.
- **Recall:** HNSW `Recall@10 >= 0.95` against exact cosine over 500 queries.
- **Latency:** HNSW query `< 15 ms` p95, hybrid query `< 80 ms` p95, and 1–10 note sync `< 200 ms`.

## License

[MIT](./LICENSE) © 2026 Gabz-Araujo
