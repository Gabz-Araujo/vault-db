import {
  appendFileSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
} from "node:fs";
import path from "node:path";
import { crc32 } from "node:zlib";
import { type WalRecord, WalRecordSchema } from "./types.js";

const FRAME_HEADER_BYTES = 8;

/**
 * Append-only write-ahead log storing CRC32-framed JSON records in wal.log.
 */
export class Wal {
  readonly filePath: string;

  constructor(dir: string) {
    mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, "wal.log");
    const fd = openSync(this.filePath, "a");
    closeSync(fd);
  }

  static open(dir: string): Wal {
    return new Wal(dir);
  }

  append(record: WalRecord): void {
    const payload = Buffer.from(JSON.stringify(record), "utf8");
    const checksum = crc32(payload) >>> 0;
    const frame = Buffer.allocUnsafe(FRAME_HEADER_BYTES + payload.byteLength);
    frame.writeUInt32LE(payload.byteLength, 0);
    frame.writeUInt32LE(checksum, 4);
    payload.copy(frame, FRAME_HEADER_BYTES);
    appendFileSync(this.filePath, frame);
  }

  readAll(): WalRecord[] {
    const buf = readFileSync(this.filePath);
    const records: WalRecord[] = [];
    let offset = 0;

    while (offset + FRAME_HEADER_BYTES <= buf.byteLength) {
      const length = buf.readUInt32LE(offset);
      const expectedCrc = buf.readUInt32LE(offset + 4);
      const payloadStart = offset + FRAME_HEADER_BYTES;
      const payloadEnd = payloadStart + length;

      if (payloadEnd > buf.byteLength) {
        break;
      }

      const payload = buf.subarray(payloadStart, payloadEnd);
      const actualCrc = crc32(payload) >>> 0;
      if (actualCrc !== expectedCrc) {
        throw new Error(
          `WAL CRC mismatch at offset ${offset}: expected ${expectedCrc}, got ${actualCrc}`,
        );
      }

      const parsedJson: unknown = JSON.parse(payload.toString("utf8"));
      records.push(WalRecordSchema.parse(parsedJson));
      offset = payloadEnd;
    }

    return records;
  }
}
