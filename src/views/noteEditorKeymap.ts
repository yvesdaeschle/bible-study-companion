import type { Modifier, Scope } from "obsidian";

/**
 * Die Tastenkürzel des Notiz-Editors im Studienbereich — an einer Stelle.
 *
 * Dieselben sechs Kürzel wurden an vier Stellen abgefangen: in der Scope der
 * Bibel-Ansicht, in einer eigenen Scope des Studienbereichs, in einem Zuhörer
 * am Fenster und in einem am Textfeld. Rund zweihundert fast gleiche Zeilen,
 * die schon auseinandergelaufen waren — die eine Fassung prüfte nur, ob ein
 * Entwurf openFence ist, die andere zusätzlich, ob der Fokus wirklich im Feld
 * steht.
 *
 * Die vier Stellen bleiben. Sie sind nicht aus Versehen entstanden: Obsidian
 * fing `Mod+B`, `Mod+K` und `Tab` before global ab, und welche der Schichten
 * das am Ende verhindert, lässt sich nur in Obsidian selbst feststellen, nicht
 * hier. Was hier zusammenläuft, ist die Frage *welche Taste was tut* — sie
 * wird jetzt einmal beantwortet statt viermal.
 *
 * Die Reihenfolge der Prüfungen im Ereignis ist wesentlich: `key` meldet unter
 * einem anderen Tastaturlayout etwas anderes als `code`, und der Ziffernblock
 * meldet `NumpadEnter` statt `Enter`. Beide Wege werden geprüft, damit das
 * Kürzel auf einer Schweizer Tastatur genauso greift wie auf einer deutschen.
 */

/** Was der Editor können muss, damit die Kürzel etwas zu tun haben. */
export interface NoteEditorHost {
  saveDraft(): Promise<void>;
  discardDraft(): Promise<void>;
  formatBold(): void;
  formatItalic(): void;
  formatLink(): void;
  insertTab(): void;
}

interface Shortcut {
  /** Modifikatoren für `Scope.register`. */
  scopeMod: Modifier[];
  /** Tastenbezeichnungen für `Scope.register` — Gross und klein einzeln. */
  scopeTasten: string[];
  /** Trifft dieses rohe Tastaturereignis das Kürzel? */
  fits(event: KeyboardEvent): boolean;
  execute(host: NoteEditorHost): void;
}

/** Die Befehlstaste auf dem Mac, Strg überall sonst. */
function mod(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey;
}

/** Ein Buchstabenkürzel, unabhängig from Layout und Gross-/Kleinschreibung. */
function letter(event: KeyboardEvent, klein: string, code: string): boolean {
  return mod(event) && ((event.key ?? "").toLowerCase() === klein || event.code === code);
}

export const EDITOR_SHORTCUTS: Shortcut[] = [
  {
    scopeMod: ["Mod"],
    scopeTasten: ["Enter"],
    fits: (e) =>
      mod(e) && (e.key === "Enter" || e.code === "Enter" || e.code === "NumpadEnter"),
    execute: (host) => void host.saveDraft(),
  },
  {
    scopeMod: [],
    scopeTasten: ["Escape"],
    fits: (e) => e.key === "Escape" || e.code === "Escape",
    execute: (host) => void host.discardDraft(),
  },
  {
    scopeMod: ["Mod"],
    scopeTasten: ["b", "B"],
    fits: (e) => letter(e, "b", "KeyB"),
    execute: (host) => host.formatBold(),
  },
  {
    scopeMod: ["Mod"],
    scopeTasten: ["i", "I"],
    fits: (e) => letter(e, "i", "KeyI"),
    execute: (host) => host.formatItalic(),
  },
  {
    scopeMod: ["Mod"],
    scopeTasten: ["k", "K"],
    fits: (e) => letter(e, "k", "KeyK"),
    execute: (host) => host.formatLink(),
  },
  {
    scopeMod: [],
    scopeTasten: ["Tab"],
    fits: (e) => e.key === "Tab" || e.code === "Tab",
    execute: (host) => host.insertTab(),
  },
];

/**
 * Hängt die Kürzel in eine Obsidian-Scope.
 *
 * `host` wird bei jedem Anschlag updated erfragt: die Bibel-Ansicht baut ihre
 * Scope im Konstruktor auf, den Studienbereich gibt es zu dem Zeitpunkt noch
 * nicht. `active` entscheidet, ob das Kürzel überhaupt greift — steht kein
 * Entwurf openFence, gibt der Rückruf `undefined` zurück und Obsidian reicht die
 * Taste an seine eigenen Befehle weiter.
 */
export function registerEditorShortcuts(
  scope: Scope,
  host: () => NoteEditorHost | null,
  active: () => boolean,
): void {
  for (const shortcut of EDITOR_SHORTCUTS) {
    for (const taste of shortcut.scopeTasten) {
      scope.register(shortcut.scopeMod, taste, (event: KeyboardEvent) => {
        const target = host();
        if (!target || !active()) return;
        event.preventDefault();
        shortcut.execute(target);
        return false;
      });
    }
  }
}

/**
 * Behandelt ein rohes `keydown` — für die Zuhörer am Fenster und am Textfeld.
 *
 * Liefert `true`, wenn die Taste verbraucht wurde. Die Ausbreitung wird dabei
 * vollständig gestoppt, auch zu weiteren Zuhörern am selben Element: sonst
 * fängt eine der anderen drei Schichten dasselbe Kürzel ein zweites Mal ab und
 * der Text wird doppelt formatiert.
 */
export function handleEditorKey(
  event: KeyboardEvent,
  host: NoteEditorHost | null,
  active: () => boolean,
): boolean {
  if (event.defaultPrevented) return false;
  if (!host || !active()) return false;

  const shortcut = EDITOR_SHORTCUTS.find((k) => k.fits(event));
  if (!shortcut) return false;

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  shortcut.execute(host);
  return true;
}
