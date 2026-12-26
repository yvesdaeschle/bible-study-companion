import type { Scope } from "obsidian";
import { isImeComposing } from "../ui/dialog";

/**
 * The reader's keyboard: single keys for reading (j/k, ←/→, /, ?, Esc, c,
 * v/Enter) and ⌘K for the omnibox. Taken out of `BibleReaderView` (C3); the
 * view hands in what the keys may ask of it, read afresh on every key.
 *
 * Two routes lead here and both must agree: Obsidian's `Scope` while the
 * reader has focus (`registerReaderShortcuts`), and the view's own keydown
 * listener (`dispatchReaderKey`), which also handles the verse keys.
 */
export interface ReaderKeyHost {
  activeVerse(): number | null;
  /** Text is being typed, a dialog or a popover is up. */
  busy(target: EventTarget | null): boolean;
  /** A dialog is up — ⌘K belongs to it then. */
  dialogOpen(): boolean;
  isTab(target: EventTarget | null): boolean;
  /** A control that answers ↓ itself („Zurück“ opens its history with it). */
  keepsArrowDown(target: EventTarget | null): boolean;
  isOmnibox(target: EventTarget | null): boolean;
  focusOmnibox(): void;
  closeOmnibox(): void;
  openShortcuts(): void;
  stepVerse(delta: 1 | -1): void;
  stepChapter(direction: 1 | -1): void;
  clearActiveVerse(): void;
  copyCitation(verse: number): void;
  openVerseMenu(): void;
  /** A plain key was used: the shortcut cues under the chapter can go. */
  learned(event: KeyboardEvent): void;
}

/** Handles one key press; true if the reader took it. */
export function dispatchReaderKey(host: ReaderKeyHost, event: KeyboardEvent): boolean {
  if (event.defaultPrevented || isImeComposing(event)) return false;

  const isMod = event.metaKey || event.ctrlKey;
  const hasOtherMod = event.altKey;

  // Mod+K: focus omnibox
  if (isMod && !hasOtherMod && !event.shiftKey && (event.key?.toLowerCase() === "k" || event.code === "KeyK")) {
    if (host.dialogOpen()) return false;
    event.preventDefault();
    host.focusOmnibox();
    return true;
  }

  // Modifier keys mean this is not a plain reader shortcut
  if (isMod || hasOtherMod) return false;

  // Text editing, modals, or open popovers block single-key navigation
  if (host.busy(event.target)) return false;

  if (event.key === "?") {
    event.preventDefault();
    host.openShortcuts();
    return true;
  }

  if (event.key === "/") {
    event.preventDefault();
    host.focusOmnibox();
    return true;
  }

  if (event.key === "j" || event.key === "J" || (event.key === "ArrowDown" && !host.keepsArrowDown(event.target))) {
    event.preventDefault();
    host.stepVerse(1);
    return true;
  }

  if (event.key === "k" || event.key === "K" || event.key === "ArrowUp") {
    event.preventDefault();
    host.stepVerse(-1);
    return true;
  }

  // ← / →: the chapter before or after, as the arrows in the header. Not on a
  // tab of the narrow layout, where the same keys switch between its tabs.
  if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && !host.isTab(event.target)) {
    event.preventDefault();
    host.stepChapter(event.key === "ArrowRight" ? 1 : -1);
    return true;
  }

  const verse = host.activeVerse();
  if (verse !== null) {
    if (event.key === "Escape") {
      event.preventDefault();
      host.clearActiveVerse();
      return true;
    }

    if (event.key === "c" || event.key === "C") {
      event.preventDefault();
      host.copyCitation(verse);
      return true;
    }

    // Enter on a focused control is that control's: the title, an arrow or a
    // button answer it themselves (the verse menu took it from them).
    if (event.key === "Enter" && isControl(event.target)) return false;

    if (event.key === "Enter" || event.key === "v" || event.key === "V") {
      event.preventDefault();
      host.openVerseMenu();
      return true;
    }
  }

  return false;
}

/** A button, link or anything with a button's role: it handles Enter itself. */
function isControl(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; getAttribute?: (name: string) => string | null } | null;
  const tag = el?.tagName?.toLowerCase();
  const role = el?.getAttribute?.("role");
  return tag === "button" || tag === "a" || role === "button" || role === "tab" || role === "menuitem";
}

/** Registers the reader's keys into the view's Obsidian `Scope`. */
export function registerReaderShortcuts(host: ReaderKeyHost, scope: Scope): void {
  for (const key of ["j", "J", "ArrowDown"]) {
    scope.register([], key, (event: KeyboardEvent) => {
      // The scope runs before the control's own listener: leave ↓ to it.
      if (isImeComposing(event) || host.busy(event.target) || (key === "ArrowDown" && host.keepsArrowDown(event.target))) return;
      host.learned(event);
      event.preventDefault();
      host.stepVerse(1);
      return false;
    });
  }

  for (const key of ["k", "K", "ArrowUp"]) {
    scope.register([], key, (event: KeyboardEvent) => {
      if (isImeComposing(event) || host.busy(event.target)) return;
      host.learned(event);
      event.preventDefault();
      host.stepVerse(-1);
      return false;
    });
  }

  for (const key of ["ArrowLeft", "ArrowRight"]) {
    scope.register([], key, (event: KeyboardEvent) => {
      if (isImeComposing(event) || host.busy(event.target) || host.isTab(event.target)) return;
      host.learned(event);
      event.preventDefault();
      host.stepChapter(key === "ArrowRight" ? 1 : -1);
      return false;
    });
  }

  scope.register([], "/", (event: KeyboardEvent) => {
    if (isImeComposing(event) || host.busy(event.target)) return;
    host.learned(event);
    event.preventDefault();
    host.focusOmnibox();
    return false;
  });

  scope.register([], "?", (event: KeyboardEvent) => {
    if (isImeComposing(event) || host.busy(event.target)) return;
    host.learned(event);
    event.preventDefault();
    host.openShortcuts();
    return false;
  });

  scope.register([], "Escape", (event: KeyboardEvent) => {
    if (isImeComposing(event)) return;
    // Obsidian's keymap takes Escape before the field's own listener sees
    // it; so the field is closed from here as well.
    if (host.isOmnibox(event.target)) {
      host.closeOmnibox();
      return false;
    }
    if (host.busy(event.target) || host.activeVerse() === null) return;
    event.preventDefault();
    host.clearActiveVerse();
    return false;
  });

  for (const key of ["k", "K"]) {
    scope.register(["Mod"], key, (event: KeyboardEvent) => {
      if (isImeComposing(event) || host.dialogOpen()) return;
      event.preventDefault();
      host.focusOmnibox();
      return false;
    });
  }
}
