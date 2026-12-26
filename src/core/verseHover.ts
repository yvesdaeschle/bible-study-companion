/**
 * Which verse the pointer lights, and when it lets go.
 *
 * A verse can stand in several places (around a stanza heading), and the
 * space between two lines belongs to no verse: the pointer leaves one part
 * before it reaches the next. Releasing the light on that `leave` and setting it
 * again on the next `enter` makes the verse flicker. So a leave only schedules
 * the release, and an `enter` of the same verse in time cancels it; entering
 * *another* verse lets go of the first at once.
 *
 * Pure: the caller supplies what lights a verse and the timer, so the rules are
 * testable without a DOM.
 */

/** Long enough to cross the gap between two lines at any normal speed, short of lag. */
export const HOVER_RELEASE_MS = 90;

interface VerseHoverHost {
  /** Lights or unlights every part of a verse. */
  set(verse: number, on: boolean): void;
  schedule(fn: () => void, ms: number): unknown;
  cancel(handle: unknown): void;
}

export class VerseHover {
  private lit = new Set<number>();
  private release: unknown = null;

  constructor(
    private readonly host: VerseHoverHost,
    private readonly delayMs: number = HOVER_RELEASE_MS,
  ) {}

  enter(verse: number): void {
    this.enterMany([verse]);
  }

  enterMany(verses: readonly number[]): void {
    this.cancelRelease();
    const next = new Set(verses);
    for (const prev of this.lit) {
      if (!next.has(prev)) this.host.set(prev, false);
    }
    for (const verse of next) {
      if (!this.lit.has(verse)) this.host.set(verse, true);
    }
    this.lit = next;
  }

  leave(verse: number): void {
    this.leaveMany([verse]);
  }

  leaveMany(verses: readonly number[]): void {
    // None of these verses is currently lit, or a release is already scheduled.
    if (this.release !== null || !verses.some((v) => this.lit.has(v))) return;
    let fired = false;
    const handle = this.host.schedule(() => {
      fired = true;
      this.release = null;
      const prev = [...this.lit];
      this.lit.clear();
      for (const v of prev) this.host.set(v, false);
    }, this.delayMs);
    if (!fired) this.release = handle;
  }

  /** Unlights every currently lit verse immediately (e.g. when gutter markers redraw). */
  clear(): void {
    this.cancelRelease();
    if (this.lit.size === 0) return;
    const prev = [...this.lit];
    this.lit.clear();
    for (const v of prev) this.host.set(v, false);
  }

  /** Forgets everything without touching the elements — the view is being redrawn or closed. */
  dispose(): void {
    this.cancelRelease();
    this.lit.clear();
  }

  private cancelRelease(): void {
    if (this.release === null) return;
    this.host.cancel(this.release);
    this.release = null;
  }
}
