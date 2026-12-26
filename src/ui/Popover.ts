import { Menu, Scope, setIcon, type App } from "obsidian";
import { isImeComposing } from "./dialog";

/**
 * The floating toolbar of the two context menus.
 *
 * Deliberately one single bar for both cases: in JW Library at most one menu
 * is ever open, and a shared blueprint necessarily keeps the look and
 * behaviour of the verse and selection menus identical.
 */

/*
 * Every choice closes the menu.
 *
 * Before, `hidePopover()` stood as the first line of every single entry —
 * fifteen times the same line, and one forgotten occurrence would have left a
 * menu sitting over the action it had just triggered. It closes *before* the
 * callback: some actions clear the text selection or open a modal, and neither
 * belongs behind a bar that is still visible.
 */

// What an entry is lives in `core/menus.ts` — that is also where it is
// decided which entries the two menus have. Here it is only built.
export type {
  PopoverAction,
  PopoverOverflow,
  PopoverEntry,
} from "../core/menus";
import type { PopoverAction, PopoverEntry } from "../core/menus";

let openPopover: HTMLElement | null = null;
let cleanup: (() => void) | null = null;

/** Closes the open menu, if there is one. */
export function hidePopover(): void {
  cleanup?.();
  cleanup = null;
  openPopover?.remove();
  openPopover = null;
}

export function isPopoverOpen(): boolean {
  return openPopover !== null;
}

/**
 * Shows a menu above the given rectangle.
 *
 * If the bar does not fit above, it flips below; at the screen edge it slides
 * back in rather than being clipped.
 *
 * `doc` is the document the anchor belongs to — not necessarily that of the
 * main view. Obsidian can be popped out into its own window; when the menu
 * hung permanently off `document.body` it appeared in the main window while
 * the click happened elsewhere. The coordinates come from that window too and
 * would be meaningless here.
 */
interface PopoverOptions {
  /** The bar's accessible name: what it acts on. */
  label?: string;
  /** The view the bar belongs to; it stays inside it rather than hanging over the next pane. */
  bounds?: DOMRect;
  /** Below the anchor first: on a touch screen the system's own menu for a selection sits above it. */
  below?: boolean;
  /** Obsidian app instance for pushing an Escape keymap scope cleanly without global lookup. */
  app?: App;
}

export function showPopover(
  entries: PopoverEntry[],
  anchor: DOMRect,
  doc: Document,
  options: PopoverOptions = {},
): void {
  hidePopover();

  const triggerEl = (doc.activeElement as HTMLElement) ?? null;
  const bar = doc.body.createDiv({
    cls: "bsc-popover",
    attr: {
      role: "toolbar",
      "aria-label": options.label ?? "Versaktionen",
    },
  });
  openPopover = bar;

  for (const entry of entries) {
    if (entry.kind === "overflow") {
      const button = bar.createEl("button", {
        cls: "bsc-popover-btn bsc-popover-overflow",
        attr: { "aria-label": entry.label, "aria-haspopup": "true", "aria-expanded": "false" },
      });
      setIcon(button, entry.icon ?? "more-horizontal");
      if (entry.text) {
        button.addClass("has-text");
        button.createSpan({ cls: "bsc-popover-btn-text", text: entry.text });
      }
      button.onclick = (event) => {
        event.stopPropagation();
        button.setAttribute("aria-expanded", "true");
        // Measured before the bar goes: a button that has left the page measures
        // nothing, and the menu opened from the keyboard sat in the window's corner.
        const rect = button.getBoundingClientRect();
        hidePopover();
        const menu = new Menu();
        // Opening elsewhere and the other actions apart: „Link kopieren“ and
        // „Datei anhängen“ open nothing.
        let group: string | undefined;
        for (const action of entry.actions) {
          if (group !== undefined && action.group !== group) menu.addSeparator();
          group = action.group;
          menu.addItem((item) => {
            item.setTitle(action.label);
            item.setIcon(action.icon);
            item.onClick(() => {
              action.run();
            });
          });
        }
        // Under its button, also for a click: at the pointer it stood apart from
        // the bar that had just gone. Pass `doc` so popout windows open the menu
        // in the right window.
        menu.showAtPosition({ x: rect.left, y: rect.bottom + 4 }, doc);
      };
      continue;
    }

    const button = bar.createEl("button", {
      cls: "bsc-popover-btn",
      attr: { "aria-label": entry.label },
    });
    // The single keys the bar answers (see onKey below), for a screen reader too.
    const key = shortcutFor(entry);
    if (key) button.setAttribute("aria-keyshortcuts", key);
    setIcon(button, entry.icon);
    if (entry.text) {
      button.addClass("has-text");
      button.createSpan({ cls: "bsc-popover-btn-text", text: entry.text });
    }
    button.onclick = (event) => {
      event.stopPropagation();
      hidePopover();
      entry.run();
    };
  }

  positionBar(bar, anchor, doc, options.bounds, options.below);

  // Escape closes the menu; n, c, Tab and the arrows work inside it.
  const onKey = (event: KeyboardEvent) => {
    if (isImeComposing(event)) return;
    if (event.key === "Escape") {
      hidePopover();
      return;
    }
    // The keys are the bar's only while the focus is in it: with the focus in
    // the search box „c“ copied and Home jumped into the bar. Elsewhere the bar goes.
    const focused = doc.activeElement as HTMLElement | null;
    if (focused && focused !== doc.body && !bar.contains(focused) && focused !== triggerEl) {
      hidePopover();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    // Shortcut 'n' for Note action
    if (event.key === "n" || event.key === "N") {
      const noteEntry = entries.find((e): e is PopoverAction => e.kind === "icon" && shortcutFor(e) === "n");
      if (noteEntry) {
        event.preventDefault();
        event.stopPropagation();
        hidePopover();
        noteEntry.run();
        return;
      }
    }

    // Shortcut 'c' for Copy citation action
    if (event.key === "c" || event.key === "C") {
      const copyEntry = entries.find((e): e is PopoverAction => e.kind === "icon" && shortcutFor(e) === "c");
      if (copyEntry) {
        event.preventDefault();
        event.stopPropagation();
        hidePopover();
        copyEntry.run();
        return;
      }
    }

    // Tab / Shift+Tab cycling within popover toolbar
    // Tab leaves the bar, as it leaves any toolbar: it closes, and the focus is
    // back where the bar came from (it kept the focus in a circle before).
    if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      hidePopover();
      return;
    }

    // Home and End: the first and the last action, as in any toolbar.
    if (event.key === "Home" || event.key === "End") {
      const buttons = Array.from(bar.querySelectorAll<HTMLButtonElement>("button"));
      if (buttons.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        buttons[event.key === "Home" ? 0 : buttons.length - 1].focus();
        return;
      }
    }

    // Arrow keys toolbar navigation
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      const buttons = Array.from(bar.querySelectorAll<HTMLButtonElement>("button"));
      if (buttons.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        const activeIdx = buttons.indexOf(doc.activeElement as HTMLButtonElement);
        if (event.key === "ArrowRight") {
          const nextIdx = activeIdx === -1 || activeIdx >= buttons.length - 1 ? 0 : activeIdx + 1;
          buttons[nextIdx].focus();
        } else {
          const prevIdx = activeIdx <= 0 ? buttons.length - 1 : activeIdx - 1;
          buttons[prevIdx].focus();
        }
        return;
      }
    }
  };
  cleanup = armClosing(bar, doc, onKey, triggerEl, options.app);
}

/** Keys that scroll the page when the focus is not in a field. */
const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);
/** How long after a wheel, finger or key a scroll still counts as the reader's. */
const USER_SCROLL_WINDOW_MS = 1000;

/**
 * The ways out of a floating bar or card; returns what takes them down again.
 * Focus goes back where it was when the bar had it.
 */
function armClosing(
  el: HTMLElement,
  doc: Document,
  onKey: (event: KeyboardEvent) => void,
  triggerEl: HTMLElement | null,
  app?: App,
): () => void {
  // A click elsewhere or scrolling the page closes it.
  const onOutsideClick = (event: MouseEvent | TouchEvent) => {
    if (!el.contains(event.target as Node)) hidePopover();
  };
  // Only a scroll the reader makes (E24). The smooth scroll after a jump
  // brought the verse into view and closed a menu opened on it right away; it
  // comes without wheel, finger or key, so a scroll with no such cause just
  // before it is the page settling, not the reader leaving.
  let userScrolledAt = -Infinity;
  const onScrollIntent = (event: Event) => {
    if (el.contains(event.target as Node)) return;
    if (event.type === "keydown") {
      const keyEvent = event as KeyboardEvent;
      if (isImeComposing(keyEvent)) return;
      if (!SCROLL_KEYS.has(keyEvent.key)) return;
    }
    userScrolledAt = Date.now();
  };
  const onScroll = (event: Event) => {
    if (el.contains(event.target as Node)) return;
    if (Date.now() - userScrolledAt < USER_SCROLL_WINDOW_MS) hidePopover();
  };

  // Listen in the anchor's window, not the main one: that is where the click
  // that should close the menu happens.
  const win = doc.defaultView ?? window;

  // Esc is Obsidian's first: its keymap runs before any listener here, and with
  // the focus in a bar outside every leaf it handed the focus to the last note
  // — the next keys were typed into it. A scope of the bar's own takes Esc
  // while it is open and gives the focus back where it came from.
  type AppWithKeymap = { keymap?: { pushScope?(s: Scope): void; popScope?(s: Scope): void }; scope?: Scope };
  const appObj: AppWithKeymap | undefined =
    app ??
    (win as Window & { app?: AppWithKeymap })?.app ??
    (typeof window !== "undefined" ? (window as Window & { app?: AppWithKeymap })?.app : undefined);
  let scope: Scope | null = null;
  if (appObj?.keymap && typeof appObj.keymap.pushScope === "function" && typeof appObj.keymap.popScope === "function") {
    scope = new Scope(appObj.scope);
    scope.register([], "Escape", () => {
      hidePopover();
      return false;
    });
    appObj.keymap.pushScope(scope);
  }

  // Closing a popout window while the popover is open must tear down listeners
  // and pop the pushed keymap scope immediately.
  const onPageHide = () => hidePopover();
  win.addEventListener("pagehide", onPageHide, { once: true });

  // Only start listening on the next tick, otherwise the click that opened
  // the menu immediately closes it again.
  const registered = win.setTimeout(() => {
    doc.addEventListener("mousedown", onOutsideClick, true);
    // On the phone a tap arrives as a touch; a mouse event derived from it
    // reaches the page late or not at all.
    doc.addEventListener("touchstart", onOutsideClick, { capture: true, passive: true });
    doc.addEventListener("keydown", onKey, true);
    doc.addEventListener("wheel", onScrollIntent, { capture: true, passive: true });
    doc.addEventListener("touchmove", onScrollIntent, { capture: true, passive: true });
    doc.addEventListener("keydown", onScrollIntent, true);
    win.addEventListener("scroll", onScroll, true);

    const initialFocus = el.querySelector<HTMLButtonElement>("button");
    initialFocus?.focus({ preventScroll: true });
  }, 0);

  return () => {
    if (scope) appObj?.keymap?.popScope?.(scope);
    win.clearTimeout(registered);
    win.removeEventListener("pagehide", onPageHide);
    doc.removeEventListener("mousedown", onOutsideClick, true);
    doc.removeEventListener("touchstart", onOutsideClick, true);
    doc.removeEventListener("keydown", onKey, true);
    doc.removeEventListener("wheel", onScrollIntent, true);
    doc.removeEventListener("touchmove", onScrollIntent, true);
    doc.removeEventListener("keydown", onScrollIntent, true);
    win.removeEventListener("scroll", onScroll, true);
    if (
      triggerEl &&
      triggerEl.isConnected !== false &&
      typeof triggerEl.focus === "function" &&
      el.contains(doc.activeElement)
    ) {
      triggerEl.focus({ preventScroll: true });
    }
  };
}

function shortcutFor(entry: PopoverAction): "n" | "c" | null {
  const explicit = (entry as PopoverAction & { shortcut?: string }).shortcut?.toLowerCase();
  if (explicit === "n" || explicit === "c") return explicit;
  const label = entry.label.toLowerCase();
  if (entry.icon === "notebook-pen" || label.includes("notiz")) return "n";
  if (entry.icon === "copy" || (label.includes("kopier") && !label.includes("link"))) return "c";
  return null;
}

function readSafeAreaInsets(doc: Document): { top: number; right: number; bottom: number; left: number } {
  const zero = { top: 0, right: 0, bottom: 0, left: 0 };
  const win = doc.defaultView ?? (typeof window !== "undefined" ? window : undefined);
  if (!doc.body || typeof doc.createElement !== "function" || typeof win?.getComputedStyle !== "function") {
    return zero;
  }
  let probe: HTMLElement | null = null;
  try {
    probe = doc.createElement("div");
    probe.className = "bsc-safe-area-probe";
    doc.body.appendChild(probe);
    const computed = win.getComputedStyle(probe);
    return {
      top: Number.parseFloat(computed.paddingTop) || 0,
      right: Number.parseFloat(computed.paddingRight) || 0,
      bottom: Number.parseFloat(computed.paddingBottom) || 0,
      left: Number.parseFloat(computed.paddingLeft) || 0,
    };
  } catch {
    return zero;
  } finally {
    probe?.remove();
  }
}

function positionBar(bar: HTMLElement, anchor: DOMRect, doc: Document, bounds?: DOMRect, below = false): void {
  // The layout size, not the drawn one: measured during the entrance animation
  // (scale 0.96) the box came out 4 % small, and a wide card ran past the
  // phone's right edge.
  const drawn = bar.getBoundingClientRect();
  const rect = {
    width: bar.offsetWidth > 0 ? bar.offsetWidth : drawn.width,
    height: bar.offsetHeight > 0 ? bar.offsetHeight : drawn.height,
  };
  const margin = 8;
  const win = doc.defaultView ?? window;
  const vv = win.visualViewport;
  const vpLeft = vv?.offsetLeft ?? 0;
  const vpTop = vv?.offsetTop ?? 0;
  const vpWidth = vv?.width ?? win.innerWidth;
  const vpHeight = vv?.height ?? win.innerHeight;
  const insets = readSafeAreaInsets(doc);
  const body = doc.body as HTMLElement & { hasClass?: (c: string) => boolean };
  const isPhone = Boolean(body?.hasClass?.("is-phone") || body?.classList?.contains?.("is-phone"));
  // Leave room for Obsidian's floating bottom toolbar on phones (~56 px above the bottom safe area).
  const phoneToolbar = isPhone ? 56 : 0;

  const safeLeft = vpLeft + insets.left + margin;
  const safeRight = vpLeft + vpWidth - insets.right - margin;
  const safeTop = vpTop + insets.top + margin;
  const safeBottom = vpTop + vpHeight - insets.bottom - phoneToolbar - margin;

  // Inside the view where there is room for the bar, else inside the visible viewport.
  const fits = bounds !== undefined && bounds.width >= rect.width + 2 * margin;
  const minLeft = fits ? Math.max(safeLeft, bounds.left + margin) : safeLeft;
  const maxLeft = fits ? Math.min(safeRight, bounds.right - margin) - rect.width : safeRight - rect.width;

  let left = anchor.left + anchor.width / 2 - rect.width / 2;
  left = maxLeft >= minLeft ? Math.max(minLeft, Math.min(left, maxLeft)) : minLeft;

  // Above the anchor only inside the view's reading area: a verse right under
  // the header put the bar over the chapter title and the search box.
  const topLimit = bounds ? Math.max(safeTop, bounds.top + margin) : safeTop;
  let top = anchor.top - rect.height - 9;
  if (top < topLimit) top = anchor.bottom + 9;
  if (below && anchor.bottom + 9 + rect.height <= safeBottom) top = anchor.bottom + 9;

  /*
   * Downwards was never checked.
   *
   * While the bar was 40 pixels tall this never showed: if it did not fit
   * above, there was room below the anchor either way. A taller bar in a short
   * window sat partly outside the viewport. Clipped is not merely ugly, it is
   * unusable.
   *
   * Horizontally it has always been pushed back in; the same happens here. If
   * the bar is taller than the window, the top edge wins: from there it is at
   * least reachable.
   */
  if (vpHeight > 0) {
    const maxTop = safeBottom - rect.height;
    top = maxTop >= safeTop ? Math.max(safeTop, Math.min(top, maxTop)) : safeTop;
  }

  bar.style.left = `${Math.round(left)}px`;
  bar.style.top = `${Math.round(top)}px`;
}
