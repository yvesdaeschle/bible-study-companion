import { describe, it, expect, vi } from "vitest";
import {
  behandleEditorTaste,
  registriereEditorKuerzel,
  type NoteEditorHost,
} from "../../src/views/noteEditorKeymap";

/**
 * Die Kürzel des Notiz-Editors.
 *
 * Sie lagen an vier Stellen und waren dort nie geprüft — obwohl über
 * `Mod+Enter` der Schreibpfad in die Notizdatei läuft und `Esc` einen Entwurf
 * verwirft. Jetzt gibt es eine Liste, und hier steht, was sie leisten muss.
 */

function host() {
  return {
    speichereEntwurf: vi.fn(async () => {}),
    verwirfEntwurf: vi.fn(async () => {}),
    formatiereFett: vi.fn(),
    formatiereKursiv: vi.fn(),
    formatiereLink: vi.fn(),
    fuegeTabEin: vi.fn(),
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
    expect(behandleEditorTaste(taste({ key: "Enter", metaKey: true }), h, AKTIV)).toBe(true);
    expect(h.speichereEntwurf).toHaveBeenCalledOnce();
  });

  it("Escape verwirft", () => {
    const h = host();
    expect(behandleEditorTaste(taste({ key: "Escape" }), h, AKTIV)).toBe(true);
    expect(h.verwirfEntwurf).toHaveBeenCalledOnce();
  });

  it("Mod+B, Mod+I und Mod+K formatieren", () => {
    const h = host();
    behandleEditorTaste(taste({ key: "b", metaKey: true }), h, AKTIV);
    behandleEditorTaste(taste({ key: "i", metaKey: true }), h, AKTIV);
    behandleEditorTaste(taste({ key: "k", metaKey: true }), h, AKTIV);
    expect(h.formatiereFett).toHaveBeenCalledOnce();
    expect(h.formatiereKursiv).toHaveBeenCalledOnce();
    expect(h.formatiereLink).toHaveBeenCalledOnce();
  });

  it("Tab rückt ein", () => {
    const h = host();
    expect(behandleEditorTaste(taste({ key: "Tab" }), h, AKTIV)).toBe(true);
    expect(h.fuegeTabEin).toHaveBeenCalledOnce();
  });
});

describe("behandleEditorTaste — Tastaturen und Betriebssysteme", () => {
  it("nimmt Strg genauso wie die Befehlstaste", () => {
    const h = host();
    behandleEditorTaste(taste({ key: "b", ctrlKey: true }), h, AKTIV);
    expect(h.formatiereFett).toHaveBeenCalledOnce();
  });

  it("nimmt Grossbuchstaben — mit gedrückter Umschalttaste meldet key 'B'", () => {
    const h = host();
    behandleEditorTaste(taste({ key: "B", metaKey: true }), h, AKTIV);
    expect(h.formatiereFett).toHaveBeenCalledOnce();
  });

  it("nimmt die Eingabetaste des Ziffernblocks", () => {
    const h = host();
    behandleEditorTaste(taste({ key: "Enter", code: "NumpadEnter", metaKey: true }), h, AKTIV);
    expect(h.speichereEntwurf).toHaveBeenCalledOnce();
  });

  it("greift auch, wenn das Layout einen anderen Buchstaben meldet", () => {
    // Auf einem nicht-lateinischen oder umgestellten Layout liefert `key`
    // etwas anderes; die Taste selbst steht in `code`.
    const h = host();
    behandleEditorTaste(taste({ key: "ß", code: "KeyK", metaKey: true }), h, AKTIV);
    expect(h.formatiereLink).toHaveBeenCalledOnce();
  });
});

describe("behandleEditorTaste — wann nichts geschieht", () => {
  it("lässt die Taste durch, solange kein Entwurf offen ist", () => {
    const h = host();
    const ereignis = taste({ key: "b", metaKey: true });
    expect(behandleEditorTaste(ereignis, h, () => false)).toBe(false);
    expect(h.formatiereFett).not.toHaveBeenCalled();
    // Nicht abgefangen: Obsidians eigenes Mod+B soll greifen können.
    expect(ereignis.preventDefault).not.toHaveBeenCalled();
  });

  it("lässt die Taste ohne Editor durch", () => {
    expect(behandleEditorTaste(taste({ key: "Escape" }), null, AKTIV)).toBe(false);
  });

  it("fasst ein bereits behandeltes Ereignis nicht an", () => {
    const h = host();
    const ereignis = taste({ key: "Escape", defaultPrevented: true });
    expect(behandleEditorTaste(ereignis, h, AKTIV)).toBe(false);
    expect(h.verwirfEntwurf).not.toHaveBeenCalled();
  });

  it("lässt ein gewöhnliches Zeichen durch", () => {
    const h = host();
    const ereignis = taste({ key: "a", code: "KeyA" });
    expect(behandleEditorTaste(ereignis, h, AKTIV)).toBe(false);
    expect(ereignis.preventDefault).not.toHaveBeenCalled();
  });

  it("lässt B ohne Modifikator durch — sonst liesse sich kein B tippen", () => {
    const h = host();
    expect(behandleEditorTaste(taste({ key: "b", code: "KeyB" }), h, AKTIV)).toBe(false);
    expect(h.formatiereFett).not.toHaveBeenCalled();
  });
});

describe("behandleEditorTaste — Ausbreitung", () => {
  it("stoppt ein verbrauchtes Ereignis vollständig", () => {
    // Vier Schichten fangen dieselben Kürzel ab. Ohne das vollständige Stoppen
    // formatierte die zweite Schicht ein zweites Mal.
    const ereignis = taste({ key: "b", metaKey: true });
    behandleEditorTaste(ereignis, host(), AKTIV);
    expect(ereignis.preventDefault).toHaveBeenCalled();
    expect(ereignis.stopPropagation).toHaveBeenCalled();
    expect(ereignis.stopImmediatePropagation).toHaveBeenCalled();
  });
});

describe("registriereEditorKuerzel", () => {
  it("meldet jede Taste an, Gross- und Kleinschreibung einzeln", () => {
    const register = vi.fn();
    registriereEditorKuerzel({ register } as never, () => host(), AKTIV);

    const angemeldet = register.mock.calls.map(([mod, key]) => `${mod.join("+")}:${key}`);
    expect(angemeldet).toEqual([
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
    registriereEditorKuerzel({ register } as never, () => h, () => false);

    const [, , rueckruf] = register.mock.calls[0];
    const ereignis = taste({ key: "Enter", metaKey: true });
    // `undefined` heisst für Obsidian: nicht behandelt, weiterreichen.
    expect(rueckruf(ereignis)).toBeUndefined();
    expect(h.speichereEntwurf).not.toHaveBeenCalled();
  });

  it("behandelt die Taste und stoppt Obsidian, wenn ein Entwurf offen ist", () => {
    const register = vi.fn();
    const h = host();
    registriereEditorKuerzel({ register } as never, () => h, AKTIV);

    const [, , rueckruf] = register.mock.calls[0];
    expect(rueckruf(taste({ key: "Enter", metaKey: true }))).toBe(false);
    expect(h.speichereEntwurf).toHaveBeenCalledOnce();
  });
});
