import { describe, it, expect } from "vitest";
import { TFile, TFolder } from "obsidian";
import { StudyMedia } from "../../src/views/StudyMedia";
import { mergeSettings } from "../../src/core/settings";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import type { MediaHit } from "../../src/indexers/MediaIndexManager";

/**
 * Zwei Quellen laufen im Medienbereich zusammen — der Medien-Index und
 * Einbettungen, die schon in einer Versnotiz stehen. Das Zusammenführen und
 * Entdoppeln stand bisher mitten im Studienbereich und war von keinem Test
 * einzeln erreichbar; erst als eigene Klasse lässt es sich prüfen, ohne den
 * ganzen Bereich zu zeichnen.
 */

const ZIEL = { book: BIBLE_BOOKS[0], chapter: 49, verse: 14 };

function notiz(pfad: string): TFile {
  const f = new TFile();
  f.path = pfad;
  f.basename = pfad.split("/").pop()!.replace(/\.md$/, "");
  return f;
}

function datei(pfad: string): TFile {
  const f = new TFile();
  f.path = pfad;
  return f;
}

function bereich(notizInhalte: Record<string, string>, imIndex: MediaHit[] = []) {
  const app = {
    vault: { cachedRead: async (f: TFile) => notizInhalte[f.path] ?? "" },
  } as never;

  const medien = {
    forVerse: () => imIndex,
    // So löst Obsidian einen Verweis auf: der Dateiname genügt.
    loeseAuf: (verweis: string) =>
      verweis.includes("fehlt") ? null : datei(`Resources/Files/${verweis.split("/").pop()}`),
  } as never;

  return new StudyMedia(app, () => mergeSettings(undefined), medien, async () => {});
}

const ausIndex = (pfad: string): MediaHit => ({
  file: pfad,
  kind: "image",
  resolved: datei(pfad),
  source: "index",
});

describe("StudyMedia.sammle", () => {
  it("liefert die Einträge des Index unverändert", async () => {
    const m = bereich({}, [ausIndex("Resources/Files/karte.png")]);

    expect(await m.sammle(ZIEL, [])).toEqual([ausIndex("Resources/Files/karte.png")]);
  });

  it("nimmt Einbettungen aus Versnotizen dazu und kennzeichnet sie", async () => {
    const n = notiz("Notes/Bibelstudium/1Mo 49-14 Esel.md");
    const m = bereich({ [n.path]: "Ein Gedanke.\n\n![[bild.png]]\n" });

    const alle = await m.sammle(ZIEL, [{ file: n, quellpfad: n.path }]);

    expect(alle).toHaveLength(1);
    expect(alle[0].source).toBe("note");
    expect(alle[0].file).toBe("Resources/Files/bild.png");
    expect(alle[0].kind).toBe("image");
  });

  it("zeigt eine Datei nicht zweimal, wenn sie im Index und in der Notiz steht", async () => {
    const n = notiz("Notes/Bibelstudium/1Mo 49-14 Esel.md");
    const m = bereich(
      { [n.path]: "![[karte.png]]" },
      [ausIndex("Resources/Files/karte.png")],
    );

    const alle = await m.sammle(ZIEL, [{ file: n, quellpfad: n.path }]);

    expect(alle).toHaveLength(1);
    expect(alle[0].source, "der Index gewinnt").toBe("index");
  });

  it("zeigt dieselbe Einbettung aus zwei Notizen nur einmal", async () => {
    const a = notiz("Notes/Bibelstudium/a.md");
    const b = notiz("Notes/Bibelstudium/b.md");
    const m = bereich({ [a.path]: "![[bild.png]]", [b.path]: "![[bild.png]]" });

    const alle = await m.sammle(ZIEL, [
      { file: a, quellpfad: a.path },
      { file: b, quellpfad: b.path },
    ]);

    expect(alle).toHaveLength(1);
  });

  it("übergeht eingebettete Notizen — ein Medium ist das nicht", async () => {
    const n = notiz("Notes/Bibelstudium/a.md");
    const m = bereich({ [n.path]: "![[Eine andere Notiz]]\n[[bild.png]]" });

    expect(await m.sammle(ZIEL, [{ file: n, quellpfad: n.path }])).toEqual([]);
  });

  it("nimmt den Alias als Titel, aber keine Breitenangabe", async () => {
    const n = notiz("Notes/Bibelstudium/a.md");
    const m = bereich({ [n.path]: "![[bild.png|Karte des Gebiets]]\n![[ton.mp3|300]]" });

    const alle = await m.sammle(ZIEL, [{ file: n, quellpfad: n.path }]);

    expect(alle.map((x) => x.title)).toEqual(["Karte des Gebiets", undefined]);
    expect(alle.map((x) => x.kind)).toEqual(["image", "audio"]);
  });

  it("behält eine Einbettung, die im Vault nicht aufzulösen ist", async () => {
    // Sie soll im Bereich als „nicht gefunden“ auffallen, nicht verschwinden.
    const n = notiz("Notes/Bibelstudium/a.md");
    const m = bereich({ [n.path]: "![[fehlt.png]]" });

    const alle = await m.sammle(ZIEL, [{ file: n, quellpfad: n.path }]);

    expect(alle).toHaveLength(1);
    expect(alle[0].resolved).toBeNull();
    expect(alle[0].file).toBe("fehlt.png");
  });

  it("stellt den Index vor die Einbettungen", async () => {
    const n = notiz("Notes/Bibelstudium/a.md");
    const m = bereich({ [n.path]: "![[aus-notiz.png]]" }, [ausIndex("Resources/Files/aus-index.png")]);

    const alle = await m.sammle(ZIEL, [{ file: n, quellpfad: n.path }]);

    expect(alle.map((x) => x.source)).toEqual(["index", "note"]);
  });
});

/*
 * Eine Datei von aussen auf den Medienbereich ziehen.
 *
 * `holeInDenVault` schrieb mit `vault.createBinary` neben den Medien-Index —
 * ohne vorher `stelleOrdnerSicher` zu rufen. Auf einem frischen Vault, in dem
 * `Resources/Bibel/Medien/` noch nicht existiert, war das *erste*
 * Ziehen-und-Ablegen ein Fehlschlag, und beim zweiten Versuch derselbe:
 * `holeInDenVault` läuft vor `verknuepfe`, das den Ordner angelegt hätte.
 */
describe("StudyMedia — eine Datei von aussen ablegen", () => {
  function baueApp(vorhandeneOrdner: string[]) {
    const ordner = new Set(vorhandeneOrdner);
    const angelegt = new Map<string, ArrayBuffer>();
    const app: any = {
      vault: {
        getAbstractFileByPath: (p: string) =>
          ordner.has(p) ? Object.assign(new TFolder(), { path: p }) : null,
        createFolder: async (p: string) => {
          ordner.add(p);
        },
        createBinary: async (p: string, d: ArrayBuffer) => {
          const eltern = p.split("/").slice(0, -1).join("/");
          if (eltern && !ordner.has(eltern)) throw new Error("Folder does not exist.");
          angelegt.set(p, d);
          return Object.assign(new TFile(), { path: p });
        },
      },
      metadataCache: { getFirstLinkpathDest: () => null },
    };
    return { app, ordner, angelegt };
  }

  function bereich(app: unknown) {
    return new StudyMedia(
      app as never,
      () => mergeSettings(undefined),
      { forVerse: () => [], loeseAuf: () => null } as never,
      async () => {},
    );
  }

  const datei = () =>
    ({
      name: "Gebiet Issachar.png",
      arrayBuffer: async () => new ArrayBuffer(4),
    }) as unknown as File;

  it("legt den Ordner an, wenn es ihn noch nicht gibt", async () => {
    const v = baueApp([]);
    const angelegt = await (bereich(v.app) as any).holeInDenVault(datei());

    expect(angelegt, "die Datei ist im Vault gelandet").not.toBeNull();
    expect(v.ordner.has("Resources/Bibel/Medien")).toBe(true);
    expect([...v.angelegt.keys()]).toEqual(["Resources/Bibel/Medien/Gebiet Issachar.png"]);
  });

  it("überschreibt Vorhandenes weiterhin nicht", async () => {
    const v = baueApp(["Resources/Bibel/Medien"]);
    const b = bereich(v.app);
    await (b as any).holeInDenVault(datei());
    // Ab jetzt sieht der Vault die eben angelegte Datei — und die Ordner
    // weiterhin als Ordner.
    v.app.vault.getAbstractFileByPath = (p: string) => {
      if (v.ordner.has(p)) return Object.assign(new TFolder(), { path: p });
      return v.angelegt.has(p) ? Object.assign(new TFile(), { path: p }) : null;
    };
    await (b as any).holeInDenVault(datei());

    expect([...v.angelegt.keys()]).toEqual([
      "Resources/Bibel/Medien/Gebiet Issachar.png",
      "Resources/Bibel/Medien/Gebiet Issachar (2).png",
    ]);
  });
});
