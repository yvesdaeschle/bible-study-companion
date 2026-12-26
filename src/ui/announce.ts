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
  win: Window;
  onPageHide?: () => void;
}

const regions = new Map<Document, AnnouncerEntry>();

function clearEntryTimer(entry: AnnouncerEntry): void {
  if (entry.timer !== null && typeof entry.win?.clearTimeout === "function") {
    entry.win.clearTimeout(entry.timer);
  }
  entry.timer = null;
}

function disposeEntry(doc: Document, entry: AnnouncerEntry): void {
  clearEntryTimer(entry);
  if (entry.onPageHide && typeof entry.win?.removeEventListener === "function") {
    entry.win.removeEventListener("pagehide", entry.onPageHide);
  }
  entry.el.remove();
  regions.delete(doc);
}

function pruneDetached(keepDoc: Document): void {
  for (const [doc, entry] of regions) {
    if (doc === keepDoc) continue;
    const closed = Boolean((doc.defaultView as Window | null)?.closed);
    if (closed || !entry.el.isConnected) {
      disposeEntry(doc, entry);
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
    if (entry) disposeEntry(doc, entry);
    const el = doc.createElement("div");
    el.className = "bsc-sr-only";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    doc.body.appendChild(el);
    const created: AnnouncerEntry = { el, timer: null, win };
    if (typeof win?.addEventListener === "function") {
      created.onPageHide = () => {
        if (regions.get(doc) === created) disposeEntry(doc, created);
      };
      win.addEventListener("pagehide", created.onPageHide, { once: true });
    }
    entry = created;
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
  for (const [doc, entry] of [...regions]) {
    disposeEntry(doc, entry);
  }
  regions.clear();
}

/** The window in front (a popout has its own document), or the main one. */
function currentDocument(): Document | null {
  if (typeof activeDocument !== "undefined" && activeDocument) return activeDocument;
  if (typeof activeWindow !== "undefined" && activeWindow?.document) return activeWindow.document;
  if (typeof window !== "undefined" && window?.document) return window.document;
  return null;
}
