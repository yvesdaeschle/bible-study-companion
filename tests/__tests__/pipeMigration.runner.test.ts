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

const BIBELORDNER = "Resources/Bibel";

function vault(dateien: Record<string, string>) {
  const contents = new Map(Object.entries(dateien));
  const gelesenMitRead: string[] = [];

  const alsTFile = (path: string): TFile => {
    const file = new TFile();
    file.path = path;
    file.basename = path.split("/").pop()?.replace(/\.md$/, "") ?? path;
    return file;
  };

  return {
    content: (path: string) => contents.get(path),
    /** Was from aussen written wurde, während die Rückfrage offenstand. */
    vonAussenSchreiben: (path: string, updated: string) => contents.set(path, updated),
    loeschen: (path: string) => contents.delete(path),
    gelesenMitRead,
    app: {
      vault: {
        getMarkdownFiles: () => [...contents.keys()].map(alsTFile),
        getAbstractFileByPath: (path: string) =>
          contents.has(path) ? alsTFile(path) : null,
        cachedRead: (file: TFile) => Promise.resolve(contents.get(file.path) ?? ""),
        // Darf für diesen Durchlauf gar nicht gebraucht werden.
        read: (file: TFile) => {
          gelesenMitRead.push(file.path);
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
      // Die Navigationszeile der Kapiteldatei ist bewusst ohne Alias applied.
      "Resources/Bibel/01 1. Mose/1. Mose 49.md": "[[1. Mose 48]] | [[1. Mose 50]]",
    });

    const hit = await scanVaultForPipes(v.app, BIBELORDNER);

    expect(hit.total).toBe(2);
    expect(hit.betroffen.map((b) => b.path)).toEqual(["Notes/Studium.md"]);
  });

  it("liest aus dem Zwischenspeicher, nicht von der Platte", async () => {
    const v = vault({ "Notes/A.md": "[[Epheser 4]]", "Notes/B.md": "nichts" });

    await scanVaultForPipes(v.app, BIBELORDNER);

    // `vault.read` griffe für jede Notiz des Vaults auf die Platte zu —
    // bei einigen tausend Notizen steht Obsidian dabei.
    expect(v.gelesenMitRead).toEqual([]);
  });
});

describe("applyPipeMigration — fremde Änderung zwischen Prüfung und Schreiben", () => {
  it("überschreibt einen inzwischen hinzugefügten Absatz nicht", async () => {
    const v = vault({ "Notes/Studium.md": "Siehe [[1. Mose 49#14]]." });

    const hit = await scanVaultForPipes(v.app, BIBELORDNER);
    expect(hit.total).toBe(1);

    // Die Rückfrage steht offen. Syncthing, ein zweites Fenster oder der
    // Nutzer selbst schreibt in dieselbe Notiz.
    v.vonAussenSchreiben(
      "Notes/Studium.md",
      "Siehe [[1. Mose 49#14]].\n\nNeuer Absatz vom Nutzer.",
    );

    const ergebnis = await applyPipeMigration(v.app, hit);

    const danach = v.content("Notes/Studium.md");
    expect(danach).toContain("[[1. Mose 49#14|1Mo 49:14]]");
    // Das ist der Punkt: der fremde Absatz steht noch da.
    expect(danach).toContain("Neuer Absatz vom Nutzer.");
    expect(ergebnis.written).toBe(1);
    expect(ergebnis.uebersprungen).toEqual([]);
  });

  it("überspringt eine inzwischen selbst formatierte Notiz und meldet sie", async () => {
    const v = vault({ "Notes/Studium.md": "Siehe [[1. Mose 49#14]]." });
    const hit = await scanVaultForPipes(v.app, BIBELORDNER);

    v.vonAussenSchreiben("Notes/Studium.md", "Siehe [[1. Mose 49#14|1Mo 49:14]].");

    const ergebnis = await applyPipeMigration(v.app, hit);

    expect(ergebnis.written).toBe(0);
    expect(ergebnis.dateien).toBe(0);
    expect(ergebnis.uebersprungen).toEqual(["Notes/Studium.md"]);
  });

  it("überspringt eine inzwischen gelöschte Notiz, statt zu scheitern", async () => {
    const v = vault({
      "Notes/Weg.md": "Siehe [[Epheser 4]].",
      "Notes/Bleibt.md": "Siehe [[Epheser 4]].",
    });
    const hit = await scanVaultForPipes(v.app, BIBELORDNER);
    expect(hit.betroffen).toHaveLength(2);

    v.loeschen("Notes/Weg.md");

    const ergebnis = await applyPipeMigration(v.app, hit);

    expect(ergebnis.uebersprungen).toEqual(["Notes/Weg.md"]);
    expect(ergebnis.dateien).toBe(1);
    expect(v.content("Notes/Bleibt.md")).toBe("Siehe [[Epheser 4|Eph 4]].");
  });

  it("zählt die Ersetzungen des Schreibvorgangs, nicht die der Prüfung", async () => {
    const v = vault({ "Notes/Studium.md": "[[Epheser 4]] und [[Epheser 5]]" });
    const hit = await scanVaultForPipes(v.app, BIBELORDNER);
    expect(hit.total).toBe(2);

    // Einer der beiden Links verschwindet, bevor bestätigt wird.
    v.vonAussenSchreiben("Notes/Studium.md", "[[Epheser 4]]");

    const ergebnis = await applyPipeMigration(v.app, hit);

    expect(ergebnis.written).toBe(1);
    expect(v.content("Notes/Studium.md")).toBe("[[Epheser 4|Eph 4]]");
  });
});
