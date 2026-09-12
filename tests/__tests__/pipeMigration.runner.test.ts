import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import {
  scanVaultForPipes,
  applyPipeMigration,
} from "../../src/obsidian/pipeMigrationRunner";

/**
 * Der Vault-weite Durchlauf für die Pipe-Aliase.
 *
 * Vorher wurde der neue Inhalt beim Prüfen berechnet und nach der Rückfrage
 * mit `vault.modify` hinausgeschrieben. Zwischen beidem liegt beliebig viel
 * Zeit — und was in dieser Lücke in eine Notiz written wurde, war danach
 * weg. Genau das prüfen die Fälle hier.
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
        // Darf für diesen Durchlauf gar nicht gebraucht werden.
        read: (file: TFile) => {
          readWithRead.push(file.path);
          return Promise.resolve(contents.get(file.path) ?? "");
        },
        // Wie Obsidians vault.process: der Rückruf sieht den aktuellen Stand.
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

    // `vault.read` griffe für jede Notiz des Vaults auf die Platte zu —
    // bei einigen tausend Notizen steht Obsidian dabei.
    expect(v.readWithRead).toEqual([]);
  });
});

describe("applyPipeMigration — fremde Änderung zwischen Prüfung und Schreiben", () => {
  it("überschreibt einen inzwischen hinzugefügten Absatz nicht", async () => {
    const v = vault({ "Notes/Studium.md": "Siehe [[1. Mose 49#14]]." });

    const hit = await scanVaultForPipes(v.app, BIBLE_FOLDER);
    expect(hit.total).toBe(1);

    // Die Rückfrage steht openFence. Syncthing, ein zweites Fenster oder der
    // Nutzer selbst schreibt in dieselbe Notiz.
    v.writeFromOutside(
      "Notes/Studium.md",
      "Siehe [[1. Mose 49#14]].\n\nNeuer Absatz vom Nutzer.",
    );

    const ergebnis = await applyPipeMigration(v.app, hit);

    const danach = v.content("Notes/Studium.md");
    expect(danach).toContain("[[1. Mose 49#14|1Mo 49:14]]");
    // Das ist der Punkt: der fremde Absatz steht noch da.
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

    // Einer der beiden Links verschwindet, bevor bestätigt wird.
    v.writeFromOutside("Notes/Studium.md", "[[Epheser 4]]");

    const ergebnis = await applyPipeMigration(v.app, hit);

    expect(ergebnis.written).toBe(1);
    expect(v.content("Notes/Studium.md")).toBe("[[Epheser 4|Eph 4]]");
  });
});
