/**
 * The fastest of several timed runs of `fn`, in milliseconds.
 *
 * A single measurement against an absolute limit rolls dice: one slow
 * scheduler slice on a busy CI runner makes a healthy implementation miss it
 * (69 ms against a 60 ms limit, where the same code takes 14 ms locally). The
 * minimum of a few runs drops that noise — a slow slice can only ever make a
 * run slower — while a real regression is slow in every run, so the minimum
 * of those stays high.
 */
export function bestOf(runs: number, fn: () => void, now: () => number = () => performance.now()): number {
  if (!Number.isInteger(runs) || runs < 1) {
    throw new RangeError(`runs must be a positive integer, got ${runs}`);
  }
  let best = Infinity;
  for (let i = 0; i < runs; i++) {
    const start = now();
    fn();
    best = Math.min(best, now() - start);
  }
  return best;
}
