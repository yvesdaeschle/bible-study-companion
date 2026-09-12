import { describe, it, expect, vi } from "vitest";
import {
  hoverVorschauImBereich,
  hoverVorschauFuer,
  HOVER_QUELLE,
} from "../../src/views/hoverPreview";

/**
 * Die Anbindung an Obsidians Seitenvorschau.
 *
 * Geprüft wird nicht die Vorschau selbst — die gehört Obsidian —, sondern
 * dass sie überhaupt angefordert wird und mit welchem Ziel. Genau das fehlte
 * vorher vollständig: über einem Link in einer Studienkarte zu schweben zeigte
 * nichts, weil niemand `hover-link` auslöste.
 */

function app() {
  const trigger = vi.fn();
  return { app: { workspace: { trigger } } as any, trigger };
}

/** Ein Element, eingedampft auf das, was das Modul davon benutzt. */
function element(treffer: Record<string, string> | null = null) {
  const zuhoerer: ((e: any) => void)[] = [];
  const link = treffer
    ? { getAttribute: (n: string) => treffer[n] ?? null }
    : null;
  return {
    addEventListener: (_typ: string, fn: (e: any) => void) => zuhoerer.push(fn),
    contains: () => true,
    schwebe: (ziel?: unknown) => {
      const ereignis = { target: ziel ?? { closest: () => link } };
      for (const fn of zuhoerer) fn(ereignis);
      return ereignis;
    },
  } as any;
}

describe("hoverVorschauImBereich", () => {
  it("fordert die Vorschau für einen internen Link an", () => {
    const { app: a, trigger } = app();
    const bereich = element({ "data-href": "Matthäus 24#14" });

    hoverVorschauImBereich(a, bereich, "Notes/Studium.md", {} as never);
    bereich.schwebe();

    expect(trigger).toHaveBeenCalledOnce();
    const [name, daten] = trigger.mock.calls[0];
    expect(name).toBe("hover-link");
    expect(daten.source).toBe(HOVER_QUELLE);
    expect(daten.linktext).toBe("Matthäus 24#14");
    expect(daten.sourcePath).toBe("Notes/Studium.md");
  });

  it("nimmt data-href, nicht den angezeigten Text", () => {
    // Bei `[[Matthäus 24#14|Mt 24:14]]` trägt href den Alias; damit fände
    // Obsidian die Datei nicht.
    const { app: a, trigger } = app();
    const bereich = element({ "data-href": "Matthäus 24#14", href: "Mt 24:14" });

    hoverVorschauImBereich(a, bereich, "Notes/Studium.md", {} as never);
    bereich.schwebe();

    expect(trigger.mock.calls[0][1].linktext).toBe("Matthäus 24#14");
  });

  it("schweigt über gewöhnlichem Text", () => {
    const { app: a, trigger } = app();
    const bereich = element(null);

    hoverVorschauImBereich(a, bereich, "Notes/Studium.md", {} as never);
    bereich.schwebe();

    expect(trigger).not.toHaveBeenCalled();
  });

  it("schweigt bei einem Link ohne Ziel", () => {
    const { app: a, trigger } = app();
    const bereich = element({});

    hoverVorschauImBereich(a, bereich, "Notes/Studium.md", {} as never);
    bereich.schwebe();

    expect(trigger).not.toHaveBeenCalled();
  });
});

describe("hoverVorschauFuer", () => {
  it("fordert die Vorschau für den Kartentitel an", () => {
    const { app: a, trigger } = app();
    const titel = element();

    hoverVorschauFuer(a, titel, "Notes/Bibelstudium/1Mo 49-14.md", "", {} as never);
    titel.schwebe();

    expect(trigger).toHaveBeenCalledOnce();
    expect(trigger.mock.calls[0][1].linktext).toBe("Notes/Bibelstudium/1Mo 49-14.md");
  });
});

describe("ohne Obsidian daneben", () => {
  it("scheitert nicht, wenn workspace.trigger fehlt", () => {
    // Der Studienbereich darf an einer fehlenden Vorschau nicht hängenbleiben.
    const bereich = element({ "data-href": "Matthäus 24#14" });
    hoverVorschauImBereich({ workspace: {} } as any, bereich, "x.md", {} as never);
    expect(() => bereich.schwebe()).not.toThrow();
  });
});
