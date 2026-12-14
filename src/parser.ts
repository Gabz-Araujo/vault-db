import { compareUtf8, type DocId, type ParsedNote } from "./types.js";

const H1_HEADING_RE = /^#[ \t]+([^\r\n]+)$/m;
const WIKILINK_RE = /\[\[([^[\]\r\n]+)\]\]/g;

function extractTitle(docId: DocId, raw: string): string {
  const match = H1_HEADING_RE.exec(raw);
  const candidate = match?.[1]?.trim();
  return candidate && candidate.length > 0 ? candidate : docId;
}

function extractLinks(raw: string): DocId[] {
  const targets = new Set<DocId>();

  for (const match of raw.matchAll(WIKILINK_RE)) {
    const inner = match[1];
    if (!inner) {
      continue;
    }
    const withoutAlias = inner.split("|", 1)[0] ?? "";
    const withoutSection = withoutAlias.split("#", 1)[0] ?? "";
    const target = withoutSection.trim();
    if (target.length > 0) {
      targets.add(target);
    }
  }

  return Array.from(targets).sort(compareUtf8);
}

/**
 * Parses a raw Markdown note into title, sorted deduplicated wikilinks, and body.
 */
export function parseNote(docId: DocId, raw: string): ParsedNote {
  return {
    docId,
    title: extractTitle(docId, raw),
    links: extractLinks(raw),
    body: raw,
  };
}
