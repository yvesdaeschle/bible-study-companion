import { Notice, Platform } from "obsidian";
import { failureNotice } from "./failureNotice";

/**
 * Fallback copy via a temporary hidden textarea for webviews/contexts where
 * `navigator.clipboard.writeText` is unavailable or blocked.
 */
function legacyCopy(text: string): boolean {
  const doc =
    (globalThis as { activeDocument?: Document }).activeDocument ??
    (typeof document !== "undefined" ? document : null);
  if (!doc?.body || typeof doc.createElement !== "function" || typeof doc.execCommand !== "function") {
    return false;
  }
  const previousFocus = doc.activeElement as HTMLElement | null;
  const area = doc.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.setAttribute("aria-hidden", "true");
  area.style.position = "fixed";
  area.style.top = "-9999px";
  area.style.left = "-9999px";
  area.style.opacity = "0";
  doc.body.appendChild(area);
  try {
    area.select();
    area.setSelectionRange?.(0, text.length);
    return doc.execCommand("copy");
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
 * The „Kopiert“ notice once appeared regardless of whether it worked: the
 * promise from `clipboard.writeText` was thrown away, and the study pane said
 * „Kopiert“ even without a clipboard. When it fails — denied permission, no
 * secure context — the user had the confirmation and nothing on the clipboard.
 * One helper for the reader, the study pane and the sidebar.
 */
export async function copyWithNotice(text: string, message: string): Promise<void> {
  let lastError: unknown;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      new Notice(message);
      return;
    }
    lastError = new Error("keine Zwischenablage verfügbar");
  } catch (error) {
    lastError = error;
  }
  if (legacyCopy(text)) {
    new Notice(message);
    return;
  }
  const next = Platform?.isMobile
    ? "Markiere den Text und tippe auf „Kopieren“."
    : "Markiere den Text und kopiere ihn mit ⌘C / Strg+C.";
  failureNotice("Der Text wurde nicht in die Zwischenablage kopiert.", lastError, next);
}
