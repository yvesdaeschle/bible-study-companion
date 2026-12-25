import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { findMentions } from "../../src/core/mentionScanner";
import { spanCoversVerse } from "../__tests__/support/spanCoversVerse";
import { extractSnippet } from "../../src/core/snippetExtractor";
import { isInsideBibleFolder } from "../../src/core/pathResolver";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { vaultTargets } from "../__tests__/support/vaultTargets";

/**
 * The mention scanner against a vault's notes.
 *
 * Invented examples only say whether the expression does what was intended.
 * Only over a whole vault does it show whether it matches the spellings
 * actually in use — and whether it stays quiet where there is nothing. The
 * synthetic vault carries notes in those spellings; the user's own vault, when
 * `VAULT_PATH` names it, is a second target, with three extra checks that look
 * up private notes by title.
 */

const targets = vaultTargets();

/**
 * Every note in the vault — not just Notes/.
 *
 * This test used to run over 48 files, while the indexer in use ran over 2634.
 * What actually fills the study pane had therefore never been seen by a test.
 */
function allNotes(vault: string): { path: string; content: string }[] {
  const result: { path: string; content: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith(".")) continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (entry.endsWith(".md")) {
        const path = relative(vault, full);
        if (isInsideBibleFolder(path)) continue; // The Bible files quote themselves.
        result.push({ path, content: readFileSync(full, "utf8") });
      }
    }
  };
  walk(vault);
  return result;
}

describe.each(targets)("Mentions in a vault's notes ($name)", (target) => {
  const notes = allNotes(target.root);

  it("reads notes in at all", () => {
    expect(notes.length).toBeGreaterThan(10);
  });

  it("finds a plausible number of references overall", () => {
    const total = notes.reduce((sum, n) => sum + findMentions(n.content).length, 0);
    expect(total).toBeGreaterThan(20);
    console.log(`  → ${total} references in ${notes.length} notes`);
  });

  it("resolves every reference found to a valid book", () => {
    const error: string[] = [];
    for (const note of notes) {
      for (const match of findMentions(note.content)) {
        if (match.book.number < 1 || match.book.number > 66) {
          error.push(`${note.path}: ${match.matchText}`);
        }
        if (match.chapter < 1 || match.chapter > match.book.chapters) {
          error.push(`${note.path}: chapter ${match.chapter} in ${match.book.name}`);
        }
        if (match.startVerse < 1 || match.endVerse < match.startVerse) {
          error.push(`${note.path}: verses ${match.startVerse}-${match.endVerse}`);
        }
      }
    }
    expect(error).toEqual([]);
  });

  it("always points at the matched text with offset", () => {
    const error: string[] = [];
    for (const note of notes) {
      for (const match of findMentions(note.content)) {
        const excerpt = note.content.slice(match.offset, match.offset + match.matchText.length);
        if (excerpt !== match.matchText) error.push(`${note.path}: "${excerpt}"`);
      }
    }
    expect(error).toEqual([]);
  });

  it("returns a usable snippet for every hit", () => {
    // Exactly the setting the indexer works with: a hit in the frontmatter
    // could not be shown in the snippet at all.
    const error: string[] = [];
    for (const note of notes) {
      for (const match of findMentions(note.content, { skipFrontmatter: true })) {
        const snippet = extractSnippet(note.content, match.offset, match.matchText.length);
        if (snippet.text.length === 0) error.push(`${note.path}: empty snippet`);
        if (snippet.text.startsWith("---")) error.push(`${note.path}: frontmatter in the snippet`);
        // The scripture reference has to stay visible in the snippet.
        if (!snippet.text.includes(match.matchText.slice(0, 12))) {
          error.push(`${note.path}: the reference is missing from the snippet`);
        }
      }
    }
    expect(error.slice(0, 10)).toEqual([]);
  });
});

/**
 * Private notes, looked up by title. Only where the user names their own vault:
 * these titles exist nowhere else.
 */
describe.each(targets.filter((target) => target.real))("Mentions in the user's own notes ($name)", (target) => {
  const notes = allNotes(target.root);

  it("finds 1. Mose 49:14 in the note „Issachar war bereit Verantwortung zu übernehmen“", () => {
    const note = notes.find((n) => n.path.includes("Issachar war bereit"));
    // These three need the user's own notes: a test vault, which holds a copy of only some of them, does not have this one.
    expect(note, "note not found — this check needs the user's own notes").toBeDefined();

    const match = findMentions(note!.content).filter((m) => spanCoversVerse(m, BIBLE_BOOKS[0], 49, 14));
    expect(match.length).toBeGreaterThanOrEqual(1);
    expect(match[0].line).toBeGreaterThanOrEqual(1);
  });

  it("finds 1. Mose 49:15 in the same note too", () => {
    const note = notes.find((n) => n.path.includes("Issachar war bereit"))!;
    const match = findMentions(note.content).filter((m) => spanCoversVerse(m, BIBLE_BOOKS[0], 49, 15));
    expect(match.length).toBeGreaterThanOrEqual(1);
  });

  it("finds 1. Chronika 12:32 in the note „Der Stamm Issachar…“", () => {
    const note = notes.find((n) => n.path.includes("Der Stamm Issachar"));
    expect(note).toBeDefined();
    const match = findMentions(note!.content).filter((m) => spanCoversVerse(m, BIBLE_BOOKS[12], 12, 32));
    expect(match.length).toBeGreaterThanOrEqual(1);
  });
});
