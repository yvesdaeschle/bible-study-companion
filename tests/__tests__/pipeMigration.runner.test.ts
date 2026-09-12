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
 * Zeit — und was in dieser Lücke in eine Notiz geschrieben wurde, war danach
 * weg. Genau das prüfen die Fälle hier.
 */

const BIBELORDNER = "Resources/Bibel";

function vault(dateien: Record<string, string>) {
  const inhalte = new Map(Object.entries(dateien));
  const gelesenMitRead: string[] = [];

  const alsTFile = (pfad: string): TFile => {
    const datei = new TFile();
    datei.path = pfad;
    datei.basename = pfad.split("/").pop()?.replace(/\.md$/, "") ?? pfad;
    return datei;
  };

  return {
    inhalt: (pfad: string) => inhalte.get(pfad),
    /** Was von aussen geschrieben wurde, während die Rückfrage offenstand. */
    vonAussenSchreiben: (pfad: string, neu: string) => inhalte.set(pfad, neu),
    loeschen: (pfad: string) => inhalte.delete(pfad),
    gelesenMitRead,
    app: {
      vault: {
        getMarkdownFiles: () => [...inhalte.keys()].map(alsTFile),
        getAbstractFileByPath: (pfad: string) =>
          inhalte.has(pfad) ? alsTFile(pfad) : null,
        cachedRead: (datei: TFile) => Promise.resolve(inhalte.get(datei.path) ?? ""),
        // Darf für diesen Durchlauf gar nicht gebraucht werden.
        read: (datei: TFile) => {
          gelesenMitRead.push(datei.path);
          return Promise.resolve(inhalte.get(datei.path) ?? "");
        },
        // Wie Obsidians vault.process: der Rückruf sieht den aktuellen Stand.
        process: async (datei: TFile, fn: (d: string) => string) => {
          const neu = fn(inhalte.get(datei.path) ?? "");
          inhalte.set(datei.path, neu);
          return neu;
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
      // Die Navigationszeile der Kapiteldatei ist bewusst ohne Alias gesetzt.
      "Resources/Bibel/01 1. Mose/1. Mose 49.md": "[[1. Mose 48]] | [[1. Mose 50]]",
    });

    const fund = await scanVaultForPipes(v.app, BIBELORDNER);

    expect(fund.gesamt).toBe(2);
    expect(fund.betroffen.map((b) => b.pfad)).toEqual(["Notes/Studium.md"]);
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

    const fund = await scanVaultForPipes(v.app, BIBELORDNER);
    expect(fund.gesamt).toBe(1);

    // Die Rückfrage steht offen. Syncthing, ein zweites Fenster oder der
    // Nutzer selbst schreibt in dieselbe Notiz.
    v.vonAussenSchreiben(
      "Notes/Studium.md",
      "Siehe [[1. Mose 49#14]].\n\nNeuer Absatz vom Nutzer.",
    );

    const ergebnis = await applyPipeMigration(v.app, fund);

    const danach = v.inhalt("Notes/Studium.md");
    expect(danach).toContain("[[1. Mose 49#14|1Mo 49:14]]");
    // Das ist der Punkt: der fremde Absatz steht noch da.
    expect(danach).toContain("Neuer Absatz vom Nutzer.");
    expect(ergebnis.geschrieben).toBe(1);
    expect(ergebnis.uebersprungen).toEqual([]);
  });

  it("überspringt eine inzwischen selbst formatierte Notiz und meldet sie", async () => {
    const v = vault({ "Notes/Studium.md": "Siehe [[1. Mose 49#14]]." });
    const fund = await scanVaultForPipes(v.app, BIBELORDNER);

    v.vonAussenSchreiben("Notes/Studium.md", "Siehe [[1. Mose 49#14|1Mo 49:14]].");

    const ergebnis = await applyPipeMigration(v.app, fund);

    expect(ergebnis.geschrieben).toBe(0);
    expect(ergebnis.dateien).toBe(0);
    expect(ergebnis.uebersprungen).toEqual(["Notes/Studium.md"]);
  });

  it("überspringt eine inzwischen gelöschte Notiz, statt zu scheitern", async () => {
    const v = vault({
      "Notes/Weg.md": "Siehe [[Epheser 4]].",
      "Notes/Bleibt.md": "Siehe [[Epheser 4]].",
    });
    const fund = await scanVaultForPipes(v.app, BIBELORDNER);
    expect(fund.betroffen).toHaveLength(2);

    v.loeschen("Notes/Weg.md");

    const ergebnis = await applyPipeMigration(v.app, fund);

    expect(ergebnis.uebersprungen).toEqual(["Notes/Weg.md"]);
    expect(ergebnis.dateien).toBe(1);
    expect(v.inhalt("Notes/Bleibt.md")).toBe("Siehe [[Epheser 4|Eph 4]].");
  });

  it("zählt die Ersetzungen des Schreibvorgangs, nicht die der Prüfung", async () => {
    const v = vault({ "Notes/Studium.md": "[[Epheser 4]] und [[Epheser 5]]" });
    const fund = await scanVaultForPipes(v.app, BIBELORDNER);
    expect(fund.gesamt).toBe(2);

    // Einer der beiden Links verschwindet, bevor bestätigt wird.
    v.vonAussenSchreiben("Notes/Studium.md", "[[Epheser 4]]");

    const ergebnis = await applyPipeMigration(v.app, fund);

    expect(ergebnis.geschrieben).toBe(1);
    expect(v.inhalt("Notes/Studium.md")).toBe("[[Epheser 4|Eph 4]]");
  });
});
