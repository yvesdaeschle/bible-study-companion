import type { Modifier, Scope } from "obsidian";

/**
 * The note editor's keyboard shortcuts in the study pane — in one place.
 *
 * The same six shortcuts were intercepted in four places: in the Bible view's
 * scope, in a scope of the study pane's own, in a listener on the window and
 * in one on the textarea. Some two hundred nearly identical lines that had
 * already drifted apart — one version only checked whether a draft was open,
 * the other also whether focus really sat in the field.
 *
 * The four places stay. They did not arise by accident: Obsidian used to
 * intercept `Mod+B`, `Mod+K` and `Tab` globally, and which of the layers
 * prevents that in the end can only be determined inside Obsidian, not here.
 * What converges here is the question of *which key does what* — now answered
 * once instead of four times.
 *
 * The order of the checks in the event matters: `key` reports something
 * different under another keyboard layout than `code` does, and the numeric
 * keypad reports `NumpadEnter` instead of `Enter`. Both routes are checked so
 * that the shortcut works on a Swiss keyboard just as on a German one.
 */

/** What the editor has to provide for the shortcuts to have anything to do. */
export interface NoteEditorHost {
  saveDraft(): Promise<void>;
  discardDraft(): Promise<void>;
  formatBold(): void;
  formatItalic(): void;
  formatLink(): void;
  insertTab(): void;
}

interface Shortcut {
  /** Modifiers for `Scope.register`. */
  scopeMod: Modifier[];
  /** Key names for `Scope.register` — upper and lower case separately. */
  scopeTasten: string[];
  /** Does this raw keyboard event match the shortcut? */
  fits(event: KeyboardEvent): boolean;
  execute(host: NoteEditorHost): void;
}

/** Command on the Mac, Ctrl everywhere else. */
function mod(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey;
}

/** A letter shortcut, independent of layout and letter case. */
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
 * Registers the shortcuts into an Obsidian scope.
 *
 * `host` is asked afresh on every keystroke: the Bible view builds its scope
 * in the constructor, and the study pane does not exist at that point.
 * `active` decides whether the shortcut applies at all — with no draft open
 * the callback returns `undefined` and Obsidian passes the key on to its own
 * commands.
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
 * Handles a raw `keydown` — for the listeners on the window and the textarea.
 *
 * Returns `true` when the key was consumed. Propagation is stopped completely,
 * including to further listeners on the same element: otherwise one of the
 * other three layers intercepts the same shortcut a second time and the text
 * gets formatted twice.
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
