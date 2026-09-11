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
const vorhanden = existsSync(join(VAULT, "Notes"));

/**
 * Alle Notizen des Vaults — nicht nur Notes/.
 *
 * Vorher lief dieser Test über 48 Dateien, der Indexer im Betrieb über 2634.
 * Was den Studienbereich tatsächlich füllt, hatte damit nie ein Test gesehen.
 */
function alleNotizen(): { pfad: string; inhalt: string }[] {
  if (!vorhanden) return [];
  const ergebnis: { pfad: string; inhalt: string }[] = [];
  const gehe = (verzeichnis: string) => {
    for (const eintrag of readdirSync(verzeichnis)) {
      if (eintrag.startsWith(".")) continue;
      const voll = join(verzeichnis, eintrag);
      if (statSync(voll).isDirectory()) {
        gehe(voll);
      } else if (eintrag.endsWith(".md")) {
        const relativ = relative(VAULT, voll);
        if (isInsideBibleFolder(relativ)) continue; // Bibeldateien zitieren sich selbst
        ergebnis.push({ pfad: relativ, inhalt: readFileSync(voll, "utf8") });
      }
    }
  };
  gehe(VAULT);
  return ergebnis;
}

describe.skipIf(!vorhanden)("Erwähnungen im echten Vault", () => {
  const notizen = alleNotizen();

  it("liest überhaupt Notizen ein", () => {
    expect(notizen.length).toBeGreaterThan(10);
  });

  it("findet 1. Mose 49:14 in „Issachar war bereit Verantwortung zu übernehmen“", () => {
    const notiz = notizen.find((n) => n.pfad.includes("Issachar war bereit"));
    expect(notiz, "Notiz nicht gefunden").toBeDefined();

    const treffer = findMentions(notiz!.inhalt).filter((m) =>
      mentionCoversVerse(m, BIBLE_BOOKS[0], 49, 14),
    );
    expect(treffer.length).toBeGreaterThanOrEqual(1);
    expect(treffer[0].line).toBe(1);
  });

  it("findet auch 1. Mose 49:15 in derselben Notiz", () => {
    const notiz = notizen.find((n) => n.pfad.includes("Issachar war bereit"))!;
    const treffer = findMentions(notiz.inhalt).filter((m) =>
      mentionCoversVerse(m, BIBLE_BOOKS[0], 49, 15),
    );
    expect(treffer.length).toBeGreaterThanOrEqual(1);
  });

  it("findet 1. Chronika 12:32 in „Der Stamm Issachar…“", () => {
    const notiz = notizen.find((n) => n.pfad.includes("Der Stamm Issachar"));
    expect(notiz).toBeDefined();
    const treffer = findMentions(notiz!.inhalt).filter((m) =>
      mentionCoversVerse(m, BIBLE_BOOKS[12], 12, 32),
    );
    expect(treffer.length).toBeGreaterThanOrEqual(1);
  });

  it("findet insgesamt eine plausible Menge an Stellen", () => {
    const gesamt = notizen.reduce((summe, n) => summe + findMentions(n.inhalt).length, 0);
    expect(gesamt).toBeGreaterThan(20);
    console.log(`  → ${gesamt} Bibelstellen in ${notizen.length} Notizen`);
  });

  it("löst jede gefundene Stelle auf ein gültiges Buch auf", () => {
    const fehler: string[] = [];
    for (const notiz of notizen) {
      for (const treffer of findMentions(notiz.inhalt)) {
        if (treffer.book.number < 1 || treffer.book.number > 66) {
          fehler.push(`${notiz.pfad}: ${treffer.matchText}`);
        }
        if (treffer.chapter < 1 || treffer.chapter > treffer.book.chapters) {
          fehler.push(`${notiz.pfad}: Kapitel ${treffer.chapter} in ${treffer.book.name}`);
        }
        if (treffer.startVerse < 1 || treffer.endVerse < treffer.startVerse) {
          fehler.push(`${notiz.pfad}: Verse ${treffer.startVerse}-${treffer.endVerse}`);
        }
      }
    }
    expect(fehler).toEqual([]);
  });

  it("zeigt mit offset immer auf den gefundenen Text", () => {
    const fehler: string[] = [];
    for (const notiz of notizen) {
      for (const treffer of findMentions(notiz.inhalt)) {
        const ausschnitt = notiz.inhalt.slice(
          treffer.offset,
          treffer.offset + treffer.matchText.length,
        );
        if (ausschnitt !== treffer.matchText) fehler.push(`${notiz.pfad}: "${ausschnitt}"`);
      }
    }
    expect(fehler).toEqual([]);
  });

  it("liefert für jede Fundstelle einen brauchbaren Auszug", () => {
    // Genau die Einstellung, mit der der Indexer arbeitet: eine Fundstelle im
    // Frontmatter liesse sich im Auszug gar nicht zeigen.
    const fehler: string[] = [];
    for (const notiz of notizen) {
      for (const treffer of findMentions(notiz.inhalt, { skipFrontmatter: true })) {
        const auszug = extractSnippet(notiz.inhalt, treffer.offset, treffer.matchText.length);
        if (auszug.text.length === 0) fehler.push(`${notiz.pfad}: leerer Auszug`);
        if (auszug.text.startsWith("---")) fehler.push(`${notiz.pfad}: Frontmatter im Auszug`);
        // Die Bibelstelle muss im Auszug sichtbar bleiben.
        if (!auszug.text.includes(treffer.matchText.slice(0, 12))) {
          fehler.push(`${notiz.pfad}: Stelle fehlt im Auszug`);
        }
      }
    }
    expect(fehler.slice(0, 10)).toEqual([]);
  });
});
