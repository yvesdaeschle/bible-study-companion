import {
  clampStudyWidth,
  studyWidthAtPointer,
  STUDY_WIDTH_DEFAULT,
  STUDY_WIDTH_MAX,
  STUDY_WIDTH_MIN,
  STUDY_WIDTH_STEP,
} from "../core/studyWidth";

/**
 * The draggable edge between the Bible text and the study pane.
 *
 * Moved out of the reader unchanged; it owns the dragged pointer and the width
 * currently shown, and reaches the reader through four things only: the two
 * elements, the document the pointer moves over, a way to register listeners that
 * go away with the view, and what to do with a width worth keeping.
 */

interface SplitHandleOptions {
  handleEl: HTMLElement;
  /** The container holding text, handle and pane; it carries the width as a CSS variable. */
  splitEl: HTMLElement;
  /** The document the pointer moves over — not necessarily the main window's. */
  doc: Document;
  /** Registers a DOM listener that is removed when the view closes. */
  listen: <E extends Event = Event>(
    target: EventTarget,
    type: string,
    callback: (event: E) => void,
    options?: AddEventListenerOptions,
  ) => void;
  /** The width the pane opens at. */
  initialWidth: number;
  /** Gets the shown width after a drag, a key or a double click; the caller keeps it if it changed. */
  save: (width: number) => Promise<void>;
}

export class SplitHandle {
  /** The width as currently shown, in pixels. */
  private width = STUDY_WIDTH_DEFAULT;
  /** The pointer dragging the edge, while one does. */
  private drag: number | null = null;
  /** Cached container geometry during drag, eliminating repeated getBoundingClientRect calls on pointermove. */
  private cachedSplit: { right: number; width: number } | null = null;

  constructor(private readonly o: SplitHandleOptions) {
    this.show(o.initialWidth);
    this.listen();
  }

  /**
   * The edge of the study pane can be dragged.
   *
   * The pane used to be fixed at 330 pixels. Now: with the mouse or a finger
   * on the handle, with the arrow keys once the handle has focus, and a double
   * click puts it back to 330. The width is applied while dragging and saved
   * once on release — saving on every pixel would write the settings file a
   * hundred times per drag.
   *
   * In the narrow layout and with the pane detached the handle is hidden by
   * the stylesheet; there is nothing beside the text to size.
   */
  private listen(): void {
    const { handleEl: handle, splitEl, doc, listen } = this.o;

    const endDrag = (pointerId?: number, saveWidth = true) => {
      if (this.drag === null) return;
      if (pointerId !== undefined && this.drag !== pointerId) return;
      const activeId = this.drag;
      this.drag = null;
      this.cachedSplit = null;
      try {
        handle.releasePointerCapture?.(activeId);
      } catch {
        // Capture may already have been released by the browser.
      }
      splitEl.removeClass("is-resizing");
      if (saveWidth) void this.o.save(this.width);
    };

    listen(handle, "pointerdown", (event: PointerEvent) => {
      if (event.button !== 0) return;
      // No text selection starting in the Bible text while dragging.
      event.preventDefault();
      this.drag = event.pointerId;
      this.cachedSplit = splitEl.getBoundingClientRect();
      // The handle is a few pixels wide; without capture the drag would end
      // as soon as the pointer outran it.
      try {
        handle.setPointerCapture?.(event.pointerId);
      } catch {
        // Some browsers reject capture for synthetic or cancelled pointers.
      }
      splitEl.addClass("is-resizing");
    });

    /*
     * Movement and release are heard on the document, not on the handle.
     *
     * Pointer capture alone did not hold in the test vault. After the first
     * few pixels the pane had moved out from under the pointer; the following
     * moves and the release went to other elements, and the drag stayed
     * half-done — 18 points instead of 260, nothing saved. Whether a real
     * mouse runs into the same was not verifiable there. Listening on the
     * document does not depend on capture being granted, and the pointer id
     * keeps every other pointer on the page out.
     */
    listen(doc, "pointermove", (event: PointerEvent) => {
      if (this.drag !== event.pointerId) return;
      const split = this.cachedSplit && this.cachedSplit.width > 0 ? this.cachedSplit : splitEl.getBoundingClientRect();
      this.cachedSplit = split;
      this.show(studyWidthAtPointer(event.clientX, split.right, split.width));
    });

    const release = (event: PointerEvent) => endDrag(event.pointerId);
    listen(doc, "pointerup", release);
    listen(doc, "pointercancel", release);
    listen(handle, "lostpointercapture", release);

    const win = doc.defaultView;
    if (win) {
      listen(win, "resize", () => {
        if (this.drag !== null) this.cachedSplit = splitEl.getBoundingClientRect();
        this.updateAriaMax();
      });
      listen(win, "blur", () => endDrag());
    }

    // The pane sits on the right: left makes it wider, right narrower.
    listen(handle, "keydown", (event: KeyboardEvent) => {
      let next: number | null = null;
      if (event.key === "ArrowLeft") next = clampStudyWidth(this.width + STUDY_WIDTH_STEP, this.sharedWidth());
      else if (event.key === "ArrowRight") next = clampStudyWidth(this.width - STUDY_WIDTH_STEP, this.sharedWidth());
      else if (event.key === "Home") next = clampStudyWidth(STUDY_WIDTH_MIN, this.sharedWidth());
      else if (event.key === "End") next = clampStudyWidth(STUDY_WIDTH_MAX, this.sharedWidth());
      if (next === null) return;
      event.preventDefault();
      this.show(next);
      void this.o.save(this.width);
    });

    listen(handle, "dblclick", () => {
      this.show(clampStudyWidth(STUDY_WIDTH_DEFAULT, this.sharedWidth()));
      void this.o.save(this.width);
    });
  }

  /** The width text and pane share — `undefined` while the split is not laid out. */
  private sharedWidth(): number | undefined {
    const width = this.o.splitEl.getBoundingClientRect().width;
    return width > 0 ? width : undefined;
  }

  private updateAriaMax(): void {
    const max = clampStudyWidth(STUDY_WIDTH_MAX, this.sharedWidth());
    this.o.handleEl.setAttribute("aria-valuemax", String(max));
  }

  private show(width: number): void {
    this.width = width;
    this.o.splitEl.style.setProperty("--bsc-study-width", `${width}px`);
    // An upright iPad gives the pane 40 % until one drags the edge (E22).
    this.o.splitEl.toggleClass("has-own-width", width !== STUDY_WIDTH_DEFAULT);
    this.o.handleEl.setAttribute("aria-valuenow", String(width));
    this.updateAriaMax();
  }
}
