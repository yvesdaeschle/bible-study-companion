/**
 * Says a short status to a screen reader.
 *
 * Obsidian's notices are no live region: „Gespeichert“ after ⌘↵ reached the
 * eye only, and the focus moving to the card's pencil said nothing about
 * whether the note was written (critique 5.5). One hidden status element per
 * window takes the text; it is emptied first so the same words are announced
 * again.
 */
const regions = new Map<Document, HTMLElement>();

export function announce(text: string): void {
  const doc = currentDocument();
  if (!doc?.body) return;
  let region = regions.get(doc);
  if (!region || !region.isConnected) {
    region = doc.createElement("div");
    region.className = "bsc-sr-only";
    region.setAttribute("role", "status");
    region.setAttribute("aria-live", "polite");
    doc.body.appendChild(region);
    regions.set(doc, region);
  }
  const target = region;
  target.textContent = "";
  (doc.defaultView ?? window).setTimeout(() => (target.textContent = text), 50);
}

/** Takes the status elements out of every window again, when the plugin unloads. */
export function removeAnnouncers(): void {
  for (const region of regions.values()) region.remove();
  regions.clear();
}

/** The window in front (a popout has its own document), or the main one. */
function currentDocument(): Document | null {
  const active = (globalThis as { activeDocument?: Document }).activeDocument;
  if (active) return active;
  return typeof document !== "undefined" ? document : null;
}
