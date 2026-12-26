import type { Mention } from "./mentionScanner";
import { buildNoteReferences, type NoteReference } from "./noteReferenceList";

export interface HeadingEntry {
  text: string;
  level: 2 | 3;
  /** Line number, 1-based */
  line: number;
}

export interface Lane {
  /** null = "(ohne Abschnitt)" */
  heading: string | null;
  /** For the part before the first section: the H1 above it, if the note has one. */
  title?: string;
  level: 2 | 3 | null;
  refs: NoteReference[];
}

/**
 * Groups mentions from a document into lanes based on H2 and H3 headings.
 *
 * Mentions occurring before the first H2/H3 heading are grouped into an implicit
 * lane with heading: null at the start of the list.
 *
 * Deduplication (buildNoteReferences) is performed per-lane, allowing the same
 * scripture reference to appear in multiple lanes if mentioned in different sections.
 *
 * Empty lanes (no references) are omitted.
 * Pure core logic — no Obsidian runtime imports (Constitution Principle I).
 */
export function groupMentionsByLane(
  mentions: Mention[],
  headings: HeadingEntry[] = [],
  /** The note's H1 before its first H2/H3: the name of the part before the first section. */
  leadTitle?: string,
): Lane[] {
  if (!mentions || mentions.length === 0) {
    return [];
  }

  // Filter to level 2 and 3 and sort by line ascending
  const validHeadings = headings
    .filter((h) => h && (h.level === 2 || h.level === 3))
    .slice()
    .sort((a, b) => a.line - b.line);

  const preHeadingMentions: Mention[] = [];
  const headingBuckets: { heading: HeadingEntry; mentions: Mention[] }[] =
    validHeadings.map((h) => ({ heading: h, mentions: [] }));

  for (const m of mentions) {
    if (!m || m.startVerse === null || m.startVerse === undefined) {
      continue;
    }

    // Binary search for the latest heading with heading.line <= m.line (O(log H)).
    let targetIndex = -1;
    let lo = 0;
    let hi = validHeadings.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (validHeadings[mid].line <= m.line) {
        targetIndex = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    if (targetIndex >= 0) {
      headingBuckets[targetIndex].mentions.push(m);
    } else {
      preHeadingMentions.push(m);
    }
  }

  const lanes: Lane[] = [];

  if (preHeadingMentions.length > 0) {
    const refs = buildNoteReferences(preHeadingMentions);
    if (refs.length > 0) {
      lanes.push(leadTitle ? { heading: null, level: null, refs, title: leadTitle } : { heading: null, level: null, refs });
    }
  }

  for (const bucket of headingBuckets) {
    if (bucket.mentions.length > 0) {
      const refs = buildNoteReferences(bucket.mentions);
      if (refs.length > 0) {
        lanes.push({
          heading: bucket.heading.text.trim() || null,
          level: bucket.heading.level,
          refs,
        });
      }
    }
  }

  return lanes;
}
