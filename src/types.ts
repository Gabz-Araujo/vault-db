import { z } from "zod";

export type DocId = string;

export const WalPutRecordSchema = z.object({
  lsn: z.number().int().nonnegative(),
  op: z.literal("put"),
  docId: z.string(),
  content: z.string(),
  ts: z.number(),
});

export const WalDeleteRecordSchema = z.object({
  lsn: z.number().int().nonnegative(),
  op: z.literal("delete"),
  docId: z.string(),
  ts: z.number(),
});

export const WalRecordSchema = z.discriminatedUnion("op", [
  WalPutRecordSchema,
  WalDeleteRecordSchema,
]);

export type WalPutRecord = z.infer<typeof WalPutRecordSchema>;
export type WalDeleteRecord = z.infer<typeof WalDeleteRecordSchema>;
export type WalRecord = z.infer<typeof WalRecordSchema>;

export interface ParsedNote {
  docId: DocId;
  title: string;
  links: DocId[];
  body: string;
}

export interface SearchHit {
  docId: DocId;
  score: number;
}

export interface StoreSnapshot {
  lastLsn: number;
  notes: ParsedNote[];
}

/**
 * Canonical ascending UTF-8 byte order comparator.
 */
export function compareUtf8(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}
