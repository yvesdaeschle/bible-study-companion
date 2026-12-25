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
  private lit: number | null = null;
  private release: unknown = null;

  constructor(
    private readonly host: VerseHoverHost,
    private readonly delayMs: number = HOVER_RELEASE_MS,
  ) {}

  enter(verse: number): void {
    this.cancelRelease();
    if (this.lit === verse) return;
    if (this.lit !== null) this.host.set(this.lit, false);
    this.lit = verse;
    this.host.set(verse, true);
  }

  leave(verse: number): void {
    // Not the lit verse (already replaced by another), or a release is on its way.
    if (this.lit !== verse || this.release !== null) return;
    this.release = this.host.schedule(() => {
      this.release = null;
      const lit = this.lit;
      this.lit = null;
      if (lit !== null) this.host.set(lit, false);
    }, this.delayMs);
  }

  /** Forgets everything without touching the elements — the view is being redrawn or closed. */
  dispose(): void {
    this.cancelRelease();
    this.lit = null;
  }

  private cancelRelease(): void {
    if (this.release === null) return;
    this.host.cancel(this.release);
    this.release = null;
  }
}
