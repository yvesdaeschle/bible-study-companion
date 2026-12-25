/**
 * Says a short status to a screen reader.
 *
 * Obsidian's notices are no live region: „Gespeichert“ after ⌘↵ reached the
 * eye only, and the focus moving to the card's pencil said nothing about
 * whether the note was written (critique 5.5). One hidden status element per
 * window takes the text; it is emptied first so the same words are announced
 * again.
 */
interface AnnouncerEntry {
  el: HTMLElement;
  timer: number | null;
  win: Window | typeof globalThis;
}

const regions = new Map<Document, AnnouncerEntry>();

function clearEntryTimer(entry: AnnouncerEntry): void {
  if (entry.timer !== null && typeof entry.win?.clearTimeout === "function") {
    entry.win.clearTimeout(entry.timer);
  }
  entry.timer = null;
}

function pruneDetached(keepDoc: Document): void {
  for (const [doc, entry] of regions) {
    if (doc === keepDoc) continue;
    const closed = Boolean((doc.defaultView as Window | null)?.closed);
    if (closed || !entry.el.isConnected) {
      clearEntryTimer(entry);
      entry.el.remove();
      regions.delete(doc);
    }
  }
}

export function announce(text: string): void {
  const doc = currentDocument();
  if (!doc?.body) return;
  pruneDetached(doc);

  const win = doc.defaultView ?? window;
  let entry = regions.get(doc);
  if (!entry || !entry.el.isConnected) {
    if (entry) clearEntryTimer(entry);
    const el = doc.createElement("div");
    el.className = "bsc-sr-only";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    doc.body.appendChild(el);
    entry = { el, timer: null, win };
    regions.set(doc, entry);
  } else {
    entry.win = win;
    clearEntryTimer(entry);
  }

  const target = entry;
  target.el.textContent = "";
  let fired = false;
  const id = win.setTimeout(() => {
    fired = true;
    target.timer = null;
    target.el.textContent = text;
  }, 50);
  if (!fired) target.timer = id;
}

/** Takes the status elements out of every window again, when the plugin unloads. */
export function removeAnnouncers(): void {
  for (const entry of regions.values()) {
    clearEntryTimer(entry);
    entry.el.remove();
  }
  regions.clear();
}

/** The window in front (a popout has its own document), or the main one. */
function currentDocument(): Document | null {
  const active = (globalThis as { activeDocument?: Document }).activeDocument;
  if (active) return active;
  return typeof document !== "undefined" ? document : null;
}
