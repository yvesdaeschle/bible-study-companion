import { describe, it, expect, vi } from "vitest";
import {
  hoverPreviewInArea,
  hoverPreviewFor,
  HOVER_SOURCE,
} from "../../src/views/hoverPreview";

/**
 * The hook into Obsidian's page preview.
 *
 * What is checked is not the preview itself — that belongs to Obsidian — but
 * that it is requested at all, and with what target. That was entirely missing
 * before: hovering a link in a study card showed nothing, because nobody fired
 * `hover-link`.
 */

function app() {
  const trigger = vi.fn();
  return { app: { workspace: { trigger } } as any, trigger };
}

/** An element boiled down to what the module actually uses. */
function element(match: Record<string, string> | null = null) {
  const listeners: ((e: any) => void)[] = [];
  const link = match
    ? { getAttribute: (n: string) => match[n] ?? null }
    : null;
  return {
    addEventListener: (_typ: string, fn: (e: any) => void) => listeners.push(fn),
    contains: () => true,
    schwebe: (target?: unknown) => {
      const event = { target: target ?? { closest: () => link } };
      for (const fn of listeners) fn(event);
      return event;
    },
  } as any;
}

describe("hoverVorschauImBereich", () => {
  it("fordert die Vorschau für einen internen Link an", () => {
    const { app: a, trigger } = app();
    const area = element({ "data-href": "Matthäus 24#14" });

    hoverPreviewInArea(a, area, "Notes/Studium.md", {} as never);
    area.schwebe();

    expect(trigger).toHaveBeenCalledOnce();
    const [name, daten] = trigger.mock.calls[0];
    expect(name).toBe("hover-link");
    expect(daten.source).toBe(HOVER_SOURCE);
    expect(daten.linktext).toBe("Matthäus 24#14");
    expect(daten.sourcePath).toBe("Notes/Studium.md");
  });

  it("nimmt data-href, nicht den angezeigten Text", () => {
    // For `[[Matthäus 24#14|Mt 24:14]]` the href carries the alias; Obsidian
    // would not find the file with that.
    const { app: a, trigger } = app();
    const area = element({ "data-href": "Matthäus 24#14", href: "Mt 24:14" });

    hoverPreviewInArea(a, area, "Notes/Studium.md", {} as never);
    area.schwebe();

    expect(trigger.mock.calls[0][1].linktext).toBe("Matthäus 24#14");
  });

  it("schweigt über gewöhnlichem Text", () => {
    const { app: a, trigger } = app();
    const area = element(null);

    hoverPreviewInArea(a, area, "Notes/Studium.md", {} as never);
    area.schwebe();

    expect(trigger).not.toHaveBeenCalled();
  });

  it("schweigt bei einem Link ohne Ziel", () => {
    const { app: a, trigger } = app();
    const area = element({});

    hoverPreviewInArea(a, area, "Notes/Studium.md", {} as never);
    area.schwebe();

    expect(trigger).not.toHaveBeenCalled();
  });
});

describe("hoverVorschauFuer", () => {
  it("fordert die Vorschau für den Kartentitel an", () => {
    const { app: a, trigger } = app();
    const title = element();

    hoverPreviewFor(a, title, "Notes/Bibelstudium/1Mo 49-14.md", "", {} as never);
    title.schwebe();

    expect(trigger).toHaveBeenCalledOnce();
    expect(trigger.mock.calls[0][1].linktext).toBe("Notes/Bibelstudium/1Mo 49-14.md");
  });
});

describe("ohne Obsidian daneben", () => {
  it("scheitert nicht, wenn workspace.trigger fehlt", () => {
    // The study pane must not get stuck on a missing preview.
    const area = element({ "data-href": "Matthäus 24#14" });
    hoverPreviewInArea({ workspace: {} } as any, area, "x.md", {} as never);
    expect(() => area.schwebe()).not.toThrow();
  });
});
