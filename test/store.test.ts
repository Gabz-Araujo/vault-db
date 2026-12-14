import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { rebuildFromWal, VaultStore, Wal } from "../src/index.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-db-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("VaultStore v0.1 baseline", () => {
  it("puts, gets, extracts H1 titles with docId fallback, and overwrites notes", () => {
    const dir = makeTempDir();
    const store = VaultStore.open(dir);

    const first = store.put(
      "notes/alpha.md",
      "# Alpha Title\n\nBody content.",
      100,
    );
    expect(first).toEqual({
      docId: "notes/alpha.md",
      title: "Alpha Title",
      links: [],
      body: "# Alpha Title\n\nBody content.",
    });

    const fallback = store.put(
      "notes/no-h1.md",
      "## Only H2 Heading\n\nStill works.",
      101,
    );
    expect(fallback.title).toBe("notes/no-h1.md");

    const updated = store.put("notes/alpha.md", "# Updated Alpha\n\nNew.", 102);
    expect(updated.title).toBe("Updated Alpha");
    expect(store.get("notes/alpha.md")).toEqual(updated);
    expect(store.get("notes/missing.md")).toBeUndefined();
  });

  it("extracts deduplicated wikilinks stripping aliases and sections in UTF-8 byte order", () => {
    const dir = makeTempDir();
    const store = VaultStore.open(dir);

    store.put(
      "hub.md",
      [
        "# Hub",
        "",
        "Links to [[apple#intro|Apple Intro]], [[Zebra]], [[apple|Dup Apple]],",
        "[[mid/topic#sec-2|Alias]], and local [[#only-section]].",
      ].join("\n"),
      200,
    );

    // ASCII/UTF-8 byte order puts uppercase "Zebra" (0x5a) before lowercase "apple" (0x61).
    expect(store.getLinks("hub.md")).toEqual(["Zebra", "apple", "mid/topic"]);
    expect(store.getLinks("unknown.md")).toEqual([]);
  });

  it("ranks naive case-insensitive search hits by score desc then UTF-8 docId asc", () => {
    const dir = makeTempDir();
    const store = VaultStore.open(dir);

    store.put("apple.md", "# Apple\n\nGraph theory.", 300);
    store.put("Zebra.md", "# Zebra\n\ngraph in lowercase.", 301);
    store.put("dense.md", "# Dense\n\nGRAPH graph Graph!", 302);
    store.put("other.md", "# Other\n\nUnrelated.", 303);

    expect(store.search("graph")).toEqual([
      { docId: "dense.md", score: 3 },
      { docId: "Zebra.md", score: 1 },
      { docId: "apple.md", score: 1 },
    ]);
    expect(store.search("")).toEqual([]);
  });

  it("deletes notes, advances lastLsn, persists across reopen, and matches rebuildFromWal", () => {
    const dir = makeTempDir();
    const store = VaultStore.open(dir);

    store.put("b.md", "# B\n\nLinks [[a.md]] and alpha.", 400);
    store.put("a.md", "# A\n\nAlpha note.", 401);
    store.put("c.md", "# C\n\nTemporary note.", 402);
    store.delete("c.md", 403);
    store.put("b.md", "# B2\n\nUpdated [[Z.md|Z]] and [[a.md#top]].", 404);

    expect(store.get("c.md")).toBeUndefined();
    expect(store.getLinks("c.md")).toEqual([]);
    expect(store.search("Temporary")).toEqual([]);

    const liveSnapshot = store.snapshot();
    expect(liveSnapshot.lastLsn).toBe(5);
    expect(liveSnapshot.notes.map((n) => n.docId)).toEqual(["a.md", "b.md"]);

    const reopened = VaultStore.open(dir);
    expect(reopened.snapshot()).toEqual(liveSnapshot);
    expect(rebuildFromWal(dir)).toEqual(liveSnapshot);
  });

  it("stops cleanly on incomplete trailing WAL frames and throws on CRC mismatch", () => {
    const dir = makeTempDir();
    const store = VaultStore.open(dir);
    store.put("one.md", "# One\n\nFirst.", 500);
    store.put("two.md", "# Two\n\nSecond.", 501);

    const walPath = path.join(dir, "wal.log");
    const validBytes = fs.readFileSync(walPath);

    // Truncated header (< 8 bytes)
    fs.writeFileSync(
      walPath,
      Buffer.concat([validBytes, Buffer.from([0x10, 0x00, 0x00])]),
    );
    expect(Wal.open(dir).readAll()).toHaveLength(2);

    // Header claiming 64 payload bytes with only 4 trailing bytes present
    const partialHeader = Buffer.alloc(8);
    partialHeader.writeUInt32LE(64, 0);
    partialHeader.writeUInt32LE(0xdeadbeef, 4);
    fs.writeFileSync(
      walPath,
      Buffer.concat([validBytes, partialHeader, Buffer.from("abcd")]),
    );
    expect(Wal.open(dir).readAll()).toHaveLength(2);
    expect(rebuildFromWal(dir)).toEqual(store.snapshot());

    // Corrupt a byte inside the first complete frame payload
    const corrupted = Buffer.from(validBytes);
    const flipIndex = 12;
    const currentByte = corrupted[flipIndex];
    expect(currentByte).toBeDefined();
    corrupted[flipIndex] = (currentByte ?? 0) ^ 0xff;
    fs.writeFileSync(walPath, corrupted);

    expect(() => Wal.open(dir).readAll()).toThrow(/CRC mismatch/);
  });
});
