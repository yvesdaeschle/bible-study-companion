import { Notice, Platform, setIcon } from "obsidian";
import type { BibleBook, ScriptureRef } from "../core/types";
import { parseJumpInput } from "../core/jumpInput";
import { isImeComposing } from "../ui/dialog";

/**
 * The reader's header: „Zurück“ with its history, the chapter arrows, the title
 * that opens the book picker, the omnibox and the shortcuts button. Taken out
 * of `BibleReaderView` (C3); the view hands in what the header may ask of it.
 */
export interface ReaderNavHost {
  win(): Window;
  goBack(): void;
  /** The history list on the back arrow (right-click or long press). */
  showHistory(event: MouseEvent | PointerEvent): void;
  /** The same list below an element — from the keyboard, where there is no pointer. */
  showHistoryBelow(anchor: HTMLElement): void;
  stepChapter(direction: 1 | -1): void;
  openBookPicker(): void;
  openShortcuts(): void;
  /** The book a jump without a book name („3:16“) stays in. */
  currentBook(): BibleBook;
  gotoRef(ref: ScriptureRef): void;
  closeOmnibox(): void;
  /** The newest places of „Zurück“'s history, each once, with how many steps back it lies. */
  recentPlaces(limit: number): RecentPlace[];
  /** Goes back that many places — as a pick from the history list. */
  goBackSteps(steps: number): void;
}

export interface RecentPlace {
  label: string;
  steps: number;
}

/** How many places the empty field lists (E26). */
const RECENT_IN_FIELD = 5;
let recentListCount = 0;

/** The parts the view keeps hold of. */
interface ReaderNav {
  back: HTMLElement;
  previous: HTMLButtonElement;
  next: HTMLButtonElement;
  title: HTMLElement;
  omnibox: HTMLInputElement;
  cleanup?: () => void;
}

/** How long a press on the back arrow lasts before it opens the history list. */
const LONG_PRESS_MS = 500;
/** Brief delay before hiding recent places on blur so touch taps register first. */
const BLUR_HIDE_DELAY_MS = 150;

export function drawReaderNav(bar: HTMLElement, host: ReaderNavHost): ReaderNav {
  // „Zurück“ to where the reader came from — after a link or a jump.
  // Hidden while there is nowhere to go back to.
  // Not an arrow: „‹“ beside it turns the chapter, and Obsidian's own ← sits
  // right above. Three left-pointing marks in a row could not be told apart.
  // The button goes back; its history is a second way in, said in the label
  // (Obsidian shows it as the tooltip) and as a key — not as a menu button,
  // which a screen reader would announce while Enter goes back.
  const backBtn = bar.createEl("button", {
    cls: "bsc-nav-arrow bsc-nav-back is-hidden",
    attr: {
      "aria-label": "Zurück (Verlauf: ↓, Rechtsklick oder lange drücken)",
      "aria-keyshortcuts": "ArrowDown",
    },
  });
  setIcon(backBtn, "undo-2");
  /** Set while a long press opened the history list, so the release does not also go back. */
  let historyOpenedByPress = false;
  let resetPressFlagTimer: number | null = null;
  const clearPressFlag = () => {
    if (resetPressFlagTimer !== null) {
      host.win().clearTimeout(resetPressFlagTimer);
      resetPressFlagTimer = null;
    }
    historyOpenedByPress = false;
  };
  backBtn.onclick = () => {
    if (historyOpenedByPress) {
      clearPressFlag();
      return;
    }
    host.goBack();
  };
  backBtn.addEventListener("contextmenu", (event) => host.showHistory(event));
  backBtn.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown") return;
    event.preventDefault();
    host.showHistoryBelow(backBtn);
  });
  // A long press on a touch screen, where there is no right-click.
  let pressTimer: number | null = null;
  const cancelPress = () => {
    if (pressTimer !== null) host.win().clearTimeout(pressTimer);
    pressTimer = null;
  };
  backBtn.addEventListener("pointerdown", (event) => {
    clearPressFlag();
    if (event.pointerType !== "touch") return;
    cancelPress();
    pressTimer = host.win().setTimeout(() => {
      pressTimer = null;
      historyOpenedByPress = true;
      host.showHistory(event);
    }, LONG_PRESS_MS);
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"] as const) {
    backBtn.addEventListener(type, () => {
      cancelPress();
      // If the long press opened Obsidian's Menu overlay, no click may reach
      // `backBtn` on release — reset the flag after the click-synthesis window
      // so the user's next tap is never swallowed.
      if (historyOpenedByPress && resetPressFlagTimer === null) {
        resetPressFlagTimer = host.win().setTimeout(() => {
          resetPressFlagTimer = null;
          historyOpenedByPress = false;
        }, 400);
      }
    });
  }

  const back = bar.createEl("button", {
    cls: "bsc-nav-arrow",
    attr: { "aria-label": "Vorheriges Kapitel" },
  });
  setIcon(back, "chevron-left");
  back.onclick = () => host.stepChapter(-1);

  const title = bar.createEl("button", {
    cls: "bsc-nav-title",
    attr: { "aria-label": "Buch und Kapitel wählen" },
  });
  const titleText = title.createSpan();
  setIcon(title.createSpan({ cls: "bsc-nav-chevron" }), "chevron-down");
  title.onclick = () => host.openBookPicker();

  const vor = bar.createEl("button", {
    cls: "bsc-nav-arrow",
    attr: { "aria-label": "Nächstes Kapitel" },
  });
  setIcon(vor, "chevron-right");
  vor.onclick = () => host.stepChapter(1);

  const platform = Platform as { isMacOS?: boolean; isIosApp?: boolean; isPhone?: boolean };
  const usesCmd = Boolean(platform.isMacOS || (platform.isIosApp && !platform.isPhone));
  const omniWrapper = bar.createDiv({
    cls: "bsc-omnibox",
    attr: {
      role: "search",
      title: `Springen zu einer Bibelstelle (Kürzel: / oder ${usesCmd ? "⌘K" : "Ctrl+K"})`,
    },
  });
  setIcon(omniWrapper.createSpan({ cls: "bsc-omnibox-icon" }), "search");
  omniWrapper.createSpan({ cls: "bsc-omnibox-label", text: "Springen", attr: { "aria-hidden": "true" } });
  const omni = omniWrapper.createEl("input", {
    attr: {
      type: "text",
      placeholder: "Bibelstelle … z. B. 1Mo 49:14 · Joh 3 · Judas",
      "aria-label": "Springen zu einer Bibelstelle",
      "aria-keyshortcuts": "/ Meta+K Control+K",
    },
  });
  const omniBadge = omniWrapper.createSpan({
    cls: "bsc-omnibox-badge",
    attr: { "aria-hidden": "true" },
  });
  omniBadge.createEl("kbd", { cls: "bsc-kbd", text: "/" });

  const closeBtn = omniWrapper.createEl("button", {
    cls: "bsc-omnibox-close",
    attr: { "aria-label": "Suche schließen", type: "button", tabindex: "-1" },
  });
  setIcon(closeBtn, "x");
  const keepFocus = (event: Event) => {
    event.preventDefault();
  };
  closeBtn.addEventListener("pointerdown", keepFocus);
  closeBtn.addEventListener("mousedown", keepFocus);
  closeBtn.onclick = (event) => {
    event.stopPropagation();
    recent.cancelHide();
    omni.value = "";
    omniWrapper.removeClass("has-value");
    recent.sync();
    omni.blur();
  };

  omniWrapper.addEventListener("click", () => {
    omni.focus();
  });

  const recent = drawRecentPlaces(omniWrapper, omni, host);

  omni.addEventListener("input", () => {
    omniWrapper.toggleClass("has-value", omni.value.trim().length > 0);
    recent.sync();
  });

  const shortcutsBtn = bar.createEl("button", {
    cls: "bsc-nav-arrow bsc-nav-shortcuts",
    attr: { "aria-label": "Tastenkürzel (Kürzel: ?)" },
  });
  setIcon(shortcutsBtn, "keyboard");
  shortcutsBtn.onclick = () => host.openShortcuts();
  omni.addEventListener("keydown", (event) => {
    if (isImeComposing(event)) return;
    if (recent.handleKey(event)) return;
    if ((event.metaKey || event.ctrlKey) && (event.key?.toLowerCase() === "k" || event.code === "KeyK")) {
      event.preventDefault();
      if (typeof omni.select === "function") omni.select();
      return;
    }
    if (event.key === "Escape") {
      // Closes the box: what was typed goes too. Blurring alone left the text
      // and its clear button behind, and the box looked as if Esc had done
      // nothing.
      event.stopPropagation();
      host.closeOmnibox();
      return;
    }
    if (event.key !== "Enter") return;
    // The key is the box's: unprevented, its keypress could land on the verse
    // number that takes the focus after the jump and open its menu.
    event.preventDefault();
    const { ref: reference, problem } = parseJumpInput(omni.value, host.currentBook());
    if (!reference) {
      new Notice(problem ?? `„${omni.value}“ ist keine erkennbare Bibelstelle.\nBeispiel: 1Mo 49:14 · Joh 3 · Judas`);
      return;
    }
    host.gotoRef(reference);
    omni.value = "";
    omniWrapper.removeClass("has-value");
    omni.blur();
  });

  const win = host.win();
  const cleanup = () => {
    cancelPress();
    clearPressFlag();
    recent.cancelHide();
    if (typeof win.removeEventListener === "function") {
      win.removeEventListener("pagehide", cleanup);
    }
  };
  if (typeof win.addEventListener === "function") {
    win.addEventListener("pagehide", cleanup);
  }

  return { back: backBtn, previous: back, next: vor, title: titleText, omnibox: omni, cleanup };
}

/**
 * The last places under the empty „Springen“ field (E26), as „Verlauf“ in
 * JW Library: history and recognition in one place, also on the phone, where
 * ↓, right-click and long press on „Zurück“ are hard to find. A combobox: the
 * focus stays in the field, ↑ ↓ move through the list, Enter goes, typing
 * hides it.
 */
function drawRecentPlaces(wrapper: HTMLElement, input: HTMLInputElement, host: ReaderNavHost) {
  const id = `bsc-omni-recent-${++recentListCount}`;
  const list = wrapper.createDiv({ cls: "bsc-omni-recent is-hidden", attr: { id, role: "listbox", "aria-label": "Zuletzt besucht" } });
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "none");
  input.setAttribute("aria-controls", id);
  input.setAttribute("aria-expanded", "false");
  let places: RecentPlace[] = [];
  let active = -1;
  let blurTimer: number | null = null;

  const cancelHide = () => {
    if (blurTimer !== null) {
      host.win().clearTimeout(blurTimer);
      blurTimer = null;
    }
  };

  const items = () => Array.from(list.children) as HTMLElement[];
  const mark = (index: number) => {
    active = index;
    const allItems = items();
    allItems.forEach((item, i) => {
      item.toggleClass("is-active", i === index);
      item.setAttribute("aria-selected", String(i === index));
    });
    if (index >= 0) {
      input.setAttribute("aria-activedescendant", `${id}-${index}`);
      allItems[index]?.scrollIntoView?.({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  };
  const hide = () => {
    cancelHide();
    list.addClass("is-hidden");
    input.setAttribute("aria-expanded", "false");
    mark(-1);
  };
  const go = (place: RecentPlace) => {
    hide();
    input.blur();
    host.goBackSteps(place.steps);
  };
  const show = () => {
    cancelHide();
    places = host.recentPlaces(RECENT_IN_FIELD);
    if (input.value.trim() !== "" || places.length === 0) return hide();
    list.empty();
    places.forEach((place, i) => {
      const item = list.createDiv({ cls: "bsc-omni-recent-item", attr: { id: `${id}-${i}`, role: "option", "aria-selected": "false" } });
      setIcon(item.createSpan({ cls: "bsc-omni-recent-icon", attr: { "aria-hidden": "true" } }), "history");
      item.createSpan({ text: place.label });
      // Keeps the focus in the field on desktop and touch so the click still finds the list.
      const keepFocus = (event: Event) => {
        event.preventDefault();
        cancelHide();
      };
      item.addEventListener("pointerdown", keepFocus);
      item.addEventListener("mousedown", keepFocus);
      item.addEventListener("click", (event: MouseEvent) => {
        event.stopPropagation();
        go(place);
      });
    });
    list.removeClass("is-hidden");
    input.setAttribute("aria-expanded", "true");
    mark(-1);
  };

  input.addEventListener("focus", show);
  // A tap into the field that already has the focus (the list was closed by a pick).
  input.addEventListener("click", () => {
    if (list.hasClass("is-hidden")) show();
  });
  input.addEventListener("blur", (event: FocusEvent) => {
    const related = event?.relatedTarget as Node | null | undefined;
    if (related && wrapper.contains(related)) return;
    cancelHide();
    blurTimer = host.win().setTimeout(() => {
      blurTimer = null;
      hide();
    }, BLUR_HIDE_DELAY_MS);
  });

  return {
    cancelHide,
    /** After typing: the list goes with the first letter and comes back on an empty field. */
    sync(): void {
      if (input.value.trim() === "") show();
      else hide();
    },
    /** Takes ↑ ↓, Home/End and Enter while the list is open; true when the key was its. */
    handleKey(event: KeyboardEvent): boolean {
      if (isImeComposing(event)) return false;
      if (list.hasClass("is-hidden")) return false;
      const count = items().length;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (count === 0) return true;
        const step = event.key === "ArrowDown" ? 1 : -1;
        mark(active < 0 ? (step > 0 ? 0 : count - 1) : (active + step + count) % count);
        return true;
      }
      if (event.key === "Home") {
        event.preventDefault();
        if (count > 0) mark(0);
        return true;
      }
      if (event.key === "End") {
        event.preventDefault();
        if (count > 0) mark(count - 1);
        return true;
      }
      if (event.key === "Enter" && active >= 0) {
        event.preventDefault();
        go(places[active]);
        return true;
      }
      return false;
    },
  };
}
