import type { ButtonComponent } from "obsidian";

/**
 * Names a modal as a dialog for a screen reader: its title as the name, its
 * text as the description. Obsidian's modal carries no role; only the
 * shortcuts dialog had named itself (critique 5.12).
 */
let dialogCount = 0;

export function nameDialog(modalEl: HTMLElement, titleEl: HTMLElement, textEl?: HTMLElement): void {
  const id = `bsc-dialog-${++dialogCount}`;
  titleEl.setAttribute("id", `${id}-title`);
  modalEl.setAttribute("role", "dialog");
  modalEl.setAttribute("aria-modal", "true");
  modalEl.setAttribute("aria-labelledby", `${id}-title`);
  if (textEl) {
    textEl.setAttribute("id", `${id}-text`);
    modalEl.setAttribute("aria-describedby", `${id}-text`);
  }
}

/**
 * Whether a keyboard event is part of an active IME composition.
 * Uses the W3C standard `isComposing` and `key === "Process"` instead of the
 * deprecated `keyCode === 229`.
 */
export function isImeComposing(event: KeyboardEvent): boolean {
  return Boolean(event.isComposing) || event.key === "Process";
}

/** The Window owning `el` (popout-safe, falling back to the main window). */
export function modalWindow(el: HTMLElement | null | undefined): Window {
  return el?.ownerDocument?.defaultView ?? window;
}

/**
 * Keeps `--bsc-vvh` on a modal synced with `visualViewport.height` so mobile
 * modals stay usable above the on-screen keyboard.
 */
export function bindVisualViewportHeight(modalEl: HTMLElement): () => void {
  const win = modalWindow(modalEl);
  const vv = win?.visualViewport;
  if (!vv || typeof vv.addEventListener !== "function") return () => {};
  const sync = (): void => {
    modalEl.style.setProperty("--bsc-vvh", `${Math.round(vv.height)}px`);
  };
  sync();
  vv.addEventListener("resize", sync);
  return () => {
    vv.removeEventListener("resize", sync);
    modalEl.style.removeProperty?.("--bsc-vvh");
  };
}

/**
 * Styles a button as destructive: uses Obsidian 1.13+'s `setDestructive()`
 * when present, falling back to `setWarning()` for Obsidian `1.7.2`–`1.12.x`.
 */
export function markButtonDestructive(button: ButtonComponent): ButtonComponent {
  const modern = button as ButtonComponent & { setDestructive?: () => ButtonComponent };
  if (typeof modern.setDestructive === "function") {
    return modern.setDestructive();
  }
  const legacy = button as unknown as { setWarning?: () => ButtonComponent };
  return legacy.setWarning?.() ?? button;
}

const FOCUSABLE_SELECTOR = "button, [href], input, select, textarea, [tabindex]";

function isElementHidden(el: HTMLElement, win: Window): boolean {
  if (el.hidden || el.getAttribute("aria-hidden") === "true") return true;
  if (el.style?.display === "none" || el.style?.visibility === "hidden") return true;
  if (typeof win?.getComputedStyle === "function") {
    const computed = win.getComputedStyle(el);
    if (computed.display === "none" || computed.visibility === "hidden") return true;
  }
  return false;
}

function visibleFocusables(modalEl: HTMLElement, exclude?: HTMLElement): HTMLElement[] {
  const win = modalWindow(modalEl);
  return Array.from(modalEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (exclude && el === exclude) return false;
    if ((el as HTMLButtonElement).disabled || el.getAttribute("disabled") !== null) return false;
    const tabIndex = el.getAttribute("tabindex");
    if (tabIndex !== null && Number.parseInt(tabIndex, 10) < 0) return false;
    if (isElementHidden(el, win)) return false;
    let node: HTMLElement | null = el.parentElement;
    while (node && node !== modalEl) {
      if (isElementHidden(node, win)) return false;
      node = node.parentElement;
    }
    return true;
  });
}

/**
 * Keeps Tab / Shift+Tab cycling within visible, actually focusable controls
 * inside a modal dialog.
 */
export function trapModalTab(modalEl: HTMLElement, event: KeyboardEvent, fallbackEl?: HTMLElement): void {
  const focusables = visibleFocusables(modalEl, fallbackEl);
  if (focusables.length === 0) {
    event.preventDefault();
    fallbackEl?.focus?.({ preventScroll: true });
    return;
  }
  const active = modalEl.ownerDocument?.activeElement as HTMLElement | null;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (event.shiftKey) {
    if (!active || active === fallbackEl || active === first || !modalEl.contains(active)) {
      event.preventDefault();
      last.focus?.({ preventScroll: true });
    }
  } else if (!active || active === fallbackEl || active === last || !modalEl.contains(active)) {
    event.preventDefault();
    first.focus?.({ preventScroll: true });
  }
}
