import { describe, it, expect, vi } from "vitest";
import {
  handleEditorKey,
  registerEditorShortcuts,
  type NoteEditorHost,
} from "../../src/views/noteEditorKeymap";

/**
 * The note editor's shortcuts.
 *
 * They sat in four places and were never checked there — even though the write
 * path into the note file runs through `Mod+Enter` and `Esc` discards a draft.
 * Now there is one list, and here stands what it has to deliver.
 */

function host() {
  return {
    saveDraft: vi.fn(async () => {}),
    discardDraft: vi.fn(async () => {}),
    formatBold: vi.fn(),
    formatItalic: vi.fn(),
    formatLink: vi.fn(),
    insertTab: vi.fn(),
  } satisfies NoteEditorHost & Record<string, unknown>;
}

function taste(felder: Partial<KeyboardEvent>): KeyboardEvent {
  return {
    key: "",
    code: "",
    metaKey: false,
    ctrlKey: false,
    defaultPrevented: false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    stopImmediatePropagation: vi.fn(),
    ...felder,
  } as unknown as KeyboardEvent;
}

const AKTIV = () => true;

describe("behandleEditorTaste — die sechs Kürzel", () => {
  it("Mod+Enter speichert", () => {
    const h = host();
    expect(handleEditorKey(taste({ key: "Enter", metaKey: true }), h, AKTIV)).toBe(true);
    expect(h.saveDraft).toHaveBeenCalledOnce();
  });

  it("Escape verwirft", () => {
    const h = host();
    expect(handleEditorKey(taste({ key: "Escape" }), h, AKTIV)).toBe(true);
    expect(h.discardDraft).toHaveBeenCalledOnce();
  });

  it("Mod+B, Mod+I und Mod+K formatieren", () => {
    const h = host();
    handleEditorKey(taste({ key: "b", metaKey: true }), h, AKTIV);
    handleEditorKey(taste({ key: "i", metaKey: true }), h, AKTIV);
    handleEditorKey(taste({ key: "k", metaKey: true }), h, AKTIV);
    expect(h.formatBold).toHaveBeenCalledOnce();
    expect(h.formatItalic).toHaveBeenCalledOnce();
    expect(h.formatLink).toHaveBeenCalledOnce();
  });

  it("Tab rückt ein", () => {
    const h = host();
    expect(handleEditorKey(taste({ key: "Tab" }), h, AKTIV)).toBe(true);
    expect(h.insertTab).toHaveBeenCalledOnce();
  });
});

describe("behandleEditorTaste — Tastaturen und Betriebssysteme", () => {
  it("nimmt Strg genauso wie die Befehlstaste", () => {
    const h = host();
    handleEditorKey(taste({ key: "b", ctrlKey: true }), h, AKTIV);
    expect(h.formatBold).toHaveBeenCalledOnce();
  });

  it("nimmt Grossbuchstaben — mit gedrückter Umschalttaste meldet key 'B'", () => {
    const h = host();
    handleEditorKey(taste({ key: "B", metaKey: true }), h, AKTIV);
    expect(h.formatBold).toHaveBeenCalledOnce();
  });

  it("nimmt die Eingabetaste des Ziffernblocks", () => {
    const h = host();
    handleEditorKey(taste({ key: "Enter", code: "NumpadEnter", metaKey: true }), h, AKTIV);
    expect(h.saveDraft).toHaveBeenCalledOnce();
  });

  it("greift auch, wenn das Layout einen anderen Buchstaben meldet", () => {
    // On a non-Latin or remapped layout `key` reports something else; the key
    // itself is in `code`.
    const h = host();
    handleEditorKey(taste({ key: "ß", code: "KeyK", metaKey: true }), h, AKTIV);
    expect(h.formatLink).toHaveBeenCalledOnce();
  });
});

describe("behandleEditorTaste — wann nichts geschieht", () => {
  it("lässt die Taste durch, solange kein Entwurf offen ist", () => {
    const h = host();
    const event = taste({ key: "b", metaKey: true });
    expect(handleEditorKey(event, h, () => false)).toBe(false);
    expect(h.formatBold).not.toHaveBeenCalled();
    // Not intercepted: Obsidian's own Mod+B should be able to apply.
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("lässt die Taste ohne Editor durch", () => {
    expect(handleEditorKey(taste({ key: "Escape" }), null, AKTIV)).toBe(false);
  });

  it("fasst ein bereits behandeltes Ereignis nicht an", () => {
    const h = host();
    const event = taste({ key: "Escape", defaultPrevented: true });
    expect(handleEditorKey(event, h, AKTIV)).toBe(false);
    expect(h.discardDraft).not.toHaveBeenCalled();
  });

  it("lässt ein gewöhnliches Zeichen durch", () => {
    const h = host();
    const event = taste({ key: "a", code: "KeyA" });
    expect(handleEditorKey(event, h, AKTIV)).toBe(false);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("lässt B ohne Modifikator durch — sonst liesse sich kein B tippen", () => {
    const h = host();
    expect(handleEditorKey(taste({ key: "b", code: "KeyB" }), h, AKTIV)).toBe(false);
    expect(h.formatBold).not.toHaveBeenCalled();
  });
});

describe("behandleEditorTaste — Ausbreitung", () => {
  it("stoppt ein verbrauchtes Ereignis vollständig", () => {
    // Vier Schichten fangen dieselben Kürzel ab. Ohne das vollständige Stoppen
    // formatierte die zweite Schicht ein zweites Mal.
    const event = taste({ key: "b", metaKey: true });
    handleEditorKey(event, host(), AKTIV);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(event.stopImmediatePropagation).toHaveBeenCalled();
  });
});

describe("registriereEditorKuerzel", () => {
  it("meldet jede Taste an, Gross- und Kleinschreibung einzeln", () => {
    const register = vi.fn();
    registerEditorShortcuts({ register } as never, () => host(), AKTIV);

    const registered = register.mock.calls.map(([mod, key]) => `${mod.join("+")}:${key}`);
    expect(registered).toEqual([
      "Mod:Enter",
      ":Escape",
      "Mod:b",
      "Mod:B",
      "Mod:i",
      "Mod:I",
      "Mod:k",
      "Mod:K",
      ":Tab",
    ]);
  });

  it("gibt die Taste an Obsidian zurück, wenn kein Entwurf offen ist", () => {
    const register = vi.fn();
    const h = host();
    registerEditorShortcuts({ register } as never, () => h, () => false);

    const [, , callback] = register.mock.calls[0];
    const event = taste({ key: "Enter", metaKey: true });
    // To Obsidian `undefined` means: not handled, pass it on.
    expect(callback(event)).toBeUndefined();
    expect(h.saveDraft).not.toHaveBeenCalled();
  });

  it("behandelt die Taste und stoppt Obsidian, wenn ein Entwurf offen ist", () => {
    const register = vi.fn();
    const h = host();
    registerEditorShortcuts({ register } as never, () => h, AKTIV);

    const [, , callback] = register.mock.calls[0];
    expect(callback(taste({ key: "Enter", metaKey: true }))).toBe(false);
    expect(h.saveDraft).toHaveBeenCalledOnce();
  });
});
