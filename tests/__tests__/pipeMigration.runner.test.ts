import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import {
  scanVaultForPipes,
  applyPipeMigration,
} from "../../src/obsidian/pipeMigrationRunner";

/**
 * The vault-wide pass for the pipe aliases.
 *
 * Before, the new content was computed while checking and written out with
 * `vault.modify` after the prompt. Any amount of time sits between the two —
 * and whatever was written into a note in that gap was gone afterwards. That
 * is exactly what the cases here check.
 */

const BIBLE_FOLDER = "Resources/Bibel";

function vault(files: Record<string, string>) {
  const contents = new Map(Object.entries(files));
  const readWithRead: string[] = [];

  const alsTFile = (path: string): TFile => {
    const file = new TFile();
    file.path = path;
    file.basename = path.split("/").pop()?.replace(/\.md$/, "") ?? path;
    return file;
  };

  return {
    content: (path: string) => contents.get(path),
    /** Was from aussen written wurde, während die Rückfrage offenstand. */
    writeFromOutside: (path: string, updated: string) => contents.set(path, updated),
    deleteLabel: (path: string) => contents.delete(path),
    readWithRead,
    app: {
      vault: {
        getMarkdownFiles: () => [...contents.keys()].map(alsTFile),
        getAbstractFileByPath: (path: string) =>
          contents.has(path) ? alsTFile(path) : null,
        cachedRead: (file: TFile) => Promise.resolve(contents.get(file.path) ?? ""),
        // Must not be needed for this pass at all.
        read: (file: TFile) => {
          readWithRead.push(file.path);
          return Promise.resolve(contents.get(file.path) ?? "");
        },
        // Like Obsidian's vault.process: the callback sees the current state.
        process: async (file: TFile, fn: (d: string) => string) => {
          const updated = fn(contents.get(file.path) ?? "");
          contents.set(file.path, updated);
          return updated;
        },
      },
    } as any,
  };
}

describe("scanVaultForPipes", () => {
  it("findet Links ohne Alias und lässt den Bibelordner aus", async () => {
    const v = vault({
      "Notes/Studium.md": "Siehe [[1. Mose 49#14]] und [[Epheser 4]].",
      "Notes/Fertig.md": "Schon formatiert: [[1. Mose 49#14|1Mo 49:14]].",
      // Die Navigationszeile der Kapiteldatei ist bewusst without Alias applied.
      "Resources/Bibel/01 1. Mose/1. Mose 49.md": "[[1. Mose 48]] | [[1. Mose 50]]",
    });

    const hit = await scanVaultForPipes(v.app, BIBLE_FOLDER);

    expect(hit.total).toBe(2);
    expect(hit.affected.map((b) => b.path)).toEqual(["Notes/Studium.md"]);
  });

  it("liest aus dem Zwischenspeicher, nicht von der Platte", async () => {
    const v = vault({ "Notes/A.md": "[[Epheser 4]]", "Notes/B.md": "nichts" });

    await scanVaultForPipes(v.app, BIBLE_FOLDER);

    // `vault.read` would hit the disk for every note in the vault — with a few
    // thousand notes Obsidian stalls on it.
    expect(v.readWithRead).toEqual([]);
  });
});

describe("applyPipeMigration — fremde Änderung zwischen Prüfung und Schreiben", () => {
  it("überschreibt einen inzwischen hinzugefügten Absatz nicht", async () => {
    const v = vault({ "Notes/Studium.md": "Siehe [[1. Mose 49#14]]." });

    const hit = await scanVaultForPipes(v.app, BIBLE_FOLDER);
    expect(hit.total).toBe(1);

    // The prompt is open. Syncthing, a second window or the user themselves
    // writes into the same note.
    v.writeFromOutside(
      "Notes/Studium.md",
      "Siehe [[1. Mose 49#14]].\n\nNeuer Absatz vom Nutzer.",
    );

    const ergebnis = await applyPipeMigration(v.app, hit);

    const danach = v.content("Notes/Studium.md");
    expect(danach).toContain("[[1. Mose 49#14|1Mo 49:14]]");
    // That is the point: the other paragraph is still there.
    expect(danach).toContain("Neuer Absatz vom Nutzer.");
    expect(ergebnis.written).toBe(1);
    expect(ergebnis.skipped).toEqual([]);
  });

  it("überspringt eine inzwischen selbst formatierte Notiz und meldet sie", async () => {
    const v = vault({ "Notes/Studium.md": "Siehe [[1. Mose 49#14]]." });
    const hit = await scanVaultForPipes(v.app, BIBLE_FOLDER);

    v.writeFromOutside("Notes/Studium.md", "Siehe [[1. Mose 49#14|1Mo 49:14]].");

    const ergebnis = await applyPipeMigration(v.app, hit);

    expect(ergebnis.written).toBe(0);
    expect(ergebnis.files).toBe(0);
    expect(ergebnis.skipped).toEqual(["Notes/Studium.md"]);
  });

  it("überspringt eine inzwischen gelöschte Notiz, statt zu scheitern", async () => {
    const v = vault({
      "Notes/Weg.md": "Siehe [[Epheser 4]].",
      "Notes/Bleibt.md": "Siehe [[Epheser 4]].",
    });
    const hit = await scanVaultForPipes(v.app, BIBLE_FOLDER);
    expect(hit.affected).toHaveLength(2);

    v.deleteLabel("Notes/Weg.md");

    const ergebnis = await applyPipeMigration(v.app, hit);

    expect(ergebnis.skipped).toEqual(["Notes/Weg.md"]);
    expect(ergebnis.files).toBe(1);
    expect(v.content("Notes/Bleibt.md")).toBe("Siehe [[Epheser 4|Eph 4]].");
  });

  it("zählt die Ersetzungen des Schreibvorgangs, nicht die der Prüfung", async () => {
    const v = vault({ "Notes/Studium.md": "[[Epheser 4]] und [[Epheser 5]]" });
    const hit = await scanVaultForPipes(v.app, BIBLE_FOLDER);
    expect(hit.total).toBe(2);

    // One of the two links disappears before confirmation.
    v.writeFromOutside("Notes/Studium.md", "[[Epheser 4]]");

    const ergebnis = await applyPipeMigration(v.app, hit);

    expect(ergebnis.written).toBe(1);
    expect(v.content("Notes/Studium.md")).toBe("[[Epheser 4|Eph 4]]");
  });
});
