import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { findMentions, mentionCoversVerse } from "../../src/core/mentionScanner";
import { extractSnippet } from "../../src/core/snippetExtractor";
import { isInsideBibleFolder } from "../../src/core/pathResolver";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

/**
 * Der Erwähnungssucher gegen die echten Notizen des Vaults.
 *
 * Erfundene Beispiele sagen nur, ob der Ausdruck tut, was ich gemeint habe.
 * Erst hier zeigt sich, ob er die Schreibweisen trifft, die tatsächlich
 * benutzt werden — und ob er ruhig bleibt, wo nichts steht.
 */

const VAULT = process.env.VAULT_PATH ?? "/Users/yves/Documents/Notes";
const existing = existsSync(join(VAULT, "Notes"));

/**
 * Alle Notizen des Vaults — nicht nur Notes/.
 *
 * Vorher lief dieser Test über 48 Dateien, der Indexer im Betrieb über 2634.
 * Was den Studienbereich tatsächlich füllt, hatte damit nie ein Test gesehen.
 */
function alleNotizen(): { path: string; content: string }[] {
  if (!existing) return [];
  const ergebnis: { path: string; content: string }[] = [];
  const walk = (verzeichnis: string) => {
    for (const entry of readdirSync(verzeichnis)) {
      if (entry.startsWith(".")) continue;
      const voll = join(verzeichnis, entry);
      if (statSync(voll).isDirectory()) {
        walk(voll);
      } else if (entry.endsWith(".md")) {
        const relativ = relative(VAULT, voll);
        if (isInsideBibleFolder(relativ)) continue; // Bibeldateien zitieren sich selbst
        ergebnis.push({ path: relativ, content: readFileSync(voll, "utf8") });
      }
    }
  };
  walk(VAULT);
  return ergebnis;
}

describe.skipIf(!existing)("Erwähnungen im echten Vault", () => {
  const notizen = alleNotizen();

  it("liest überhaupt Notizen ein", () => {
    expect(notizen.length).toBeGreaterThan(10);
  });

  it("findet 1. Mose 49:14 in „Issachar war bereit Verantwortung zu übernehmen“", () => {
    const note = notizen.find((n) => n.path.includes("Issachar war bereit"));
    expect(note, "Notiz nicht gefunden").toBeDefined();

    const treffer = findMentions(note!.content).filter((m) =>
      mentionCoversVerse(m, BIBLE_BOOKS[0], 49, 14),
    );
    expect(treffer.length).toBeGreaterThanOrEqual(1);
    expect(treffer[0].line).toBe(1);
  });

  it("findet auch 1. Mose 49:15 in derselben Notiz", () => {
    const note = notizen.find((n) => n.path.includes("Issachar war bereit"))!;
    const treffer = findMentions(note.content).filter((m) =>
      mentionCoversVerse(m, BIBLE_BOOKS[0], 49, 15),
    );
    expect(treffer.length).toBeGreaterThanOrEqual(1);
  });

  it("findet 1. Chronika 12:32 in „Der Stamm Issachar…“", () => {
    const note = notizen.find((n) => n.path.includes("Der Stamm Issachar"));
    expect(note).toBeDefined();
    const treffer = findMentions(note!.content).filter((m) =>
      mentionCoversVerse(m, BIBLE_BOOKS[12], 12, 32),
    );
    expect(treffer.length).toBeGreaterThanOrEqual(1);
  });

  it("findet insgesamt eine plausible Menge an Stellen", () => {
    const total = notizen.reduce((summe, n) => summe + findMentions(n.content).length, 0);
    expect(total).toBeGreaterThan(20);
    console.log(`  → ${total} Bibelstellen in ${notizen.length} Notizen`);
  });

  it("löst jede gefundene Stelle auf ein gültiges Buch auf", () => {
    const error: string[] = [];
    for (const note of notizen) {
      for (const treffer of findMentions(note.content)) {
        if (treffer.book.number < 1 || treffer.book.number > 66) {
          error.push(`${note.path}: ${treffer.matchText}`);
        }
        if (treffer.chapter < 1 || treffer.chapter > treffer.book.chapters) {
          error.push(`${note.path}: Kapitel ${treffer.chapter} in ${treffer.book.name}`);
        }
        if (treffer.startVerse < 1 || treffer.endVerse < treffer.startVerse) {
          error.push(`${note.path}: Verse ${treffer.startVerse}-${treffer.endVerse}`);
        }
      }
    }
    expect(error).toEqual([]);
  });

  it("zeigt mit offset immer auf den gefundenen Text", () => {
    const error: string[] = [];
    for (const note of notizen) {
      for (const treffer of findMentions(note.content)) {
        const excerpt = note.content.slice(
          treffer.offset,
          treffer.offset + treffer.matchText.length,
        );
        if (excerpt !== treffer.matchText) error.push(`${note.path}: "${excerpt}"`);
      }
    }
    expect(error).toEqual([]);
  });

  it("liefert für jede Fundstelle einen brauchbaren Auszug", () => {
    // Genau die Einstellung, mit der der Indexer arbeitet: eine Fundstelle im
    // Frontmatter liesse sich im Auszug gar nicht zeigen.
    const error: string[] = [];
    for (const note of notizen) {
      for (const treffer of findMentions(note.content, { skipFrontmatter: true })) {
        const snippet = extractSnippet(note.content, treffer.offset, treffer.matchText.length);
        if (snippet.text.length === 0) error.push(`${note.path}: leerer Auszug`);
        if (snippet.text.startsWith("---")) error.push(`${note.path}: Frontmatter im Auszug`);
        // Die Bibelstelle muss im Auszug sichtbar bleiben.
        if (!snippet.text.includes(treffer.matchText.slice(0, 12))) {
          error.push(`${note.path}: Stelle fehlt im Auszug`);
        }
      }
    }
    expect(error.slice(0, 10)).toEqual([]);
  });
});
