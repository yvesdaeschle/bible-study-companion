import { Notice } from "obsidian";
import { failureNotice } from "./failureNotice";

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
  try {
    if (!navigator.clipboard?.writeText) throw new Error("keine Zwischenablage verfügbar");
    await navigator.clipboard.writeText(text);
    new Notice(message);
  } catch (error) {
    failureNotice("Der Text wurde nicht in die Zwischenablage kopiert.", error, "Markiere den Text und kopiere ihn mit ⌘C / Strg+C.");
  }
}
