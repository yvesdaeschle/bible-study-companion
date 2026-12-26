import { Notice, Platform } from "obsidian";
import { announce } from "./announce";
import { failureNotice } from "./failureNotice";

function currentDoc(): Document | null {
  if (typeof activeDocument !== "undefined" && activeDocument) return activeDocument;
  if (typeof activeWindow !== "undefined" && activeWindow?.document) return activeWindow.document;
  if (typeof window !== "undefined" && window?.document) return window.document;
  return null;
}

function currentWin(): Window | null {
  if (typeof activeWindow !== "undefined" && activeWindow) return activeWindow;
  const doc = currentDoc();
  if (doc?.defaultView) return doc.defaultView;
  return typeof window !== "undefined" ? window : null;
}

/**
 * Fallback copy via a temporary hidden textarea for webviews/contexts where
 * `navigator.clipboard.writeText` is unavailable or blocked.
 */
function legacyCopy(text: string): boolean {
  const doc = currentDoc();
  if (!doc?.body || typeof doc.createElement !== "function") {
    return false;
  }
  const exec = (doc as unknown as { execCommand?: (commandId: string) => boolean }).execCommand;
  if (typeof exec !== "function") {
    return false;
  }
  const previousFocus = doc.activeElement as HTMLElement | null;
  const area = doc.createElement("textarea");
  area.value = text;
  area.className = "bsc-copy-fallback";
  area.setAttribute("readonly", "");
  area.setAttribute("aria-hidden", "true");
  doc.body.appendChild(area);
  try {
    area.select();
    area.setSelectionRange?.(0, text.length);
    return exec.call(doc, "copy");
  } catch {
    return false;
  } finally {
    area.remove();
    if (previousFocus && previousFocus.isConnected !== false && typeof previousFocus.focus === "function") {
      previousFocus.focus({ preventScroll: true });
    }
  }
}

/**
 * Puts text on the clipboard and only then reports success.
 *
 * Uses the focused window's clipboard first so popout windows in Electron do
 * not fail with `NotAllowedError: Document is not focused`.
 */
export async function copyWithNotice(text: string, message: string): Promise<void> {
  let lastError: unknown;
  const activeClipboard = currentWin()?.navigator?.clipboard;
  const clipboard = activeClipboard ?? (typeof navigator !== "undefined" ? navigator.clipboard : undefined);
  try {
    if (clipboard?.writeText) {
      await clipboard.writeText(text);
      new Notice(message);
      announce(message);
      return;
    }
    lastError = new Error("keine Zwischenablage verfügbar");
  } catch (error) {
    lastError = error;
  }
  if (legacyCopy(text)) {
    new Notice(message);
    announce(message);
    return;
  }
  const next = Platform?.isMobile
    ? "Markiere den Text und tippe auf „Kopieren“."
    : "Markiere den Text und kopiere ihn mit ⌘C / Strg+C.";
  failureNotice("Der Text wurde nicht in die Zwischenablage kopiert.", lastError, next);
}
