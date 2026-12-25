import { afterEach, beforeEach, vi } from "vitest";

/** Run the file's tests on virtual time, so debounces and read delays cost nothing. */
export function useVirtualTime(): void {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

/**
 * Await a promise that waits on fake timers: advance the clock until it settles.
 * Plain `await` would hang, because nothing ever fires the timers.
 */
export async function drive<T>(promise: Promise<T>): Promise<T> {
  let done = false;
  const tracked = promise.finally(() => {
    done = true;
  });
  tracked.catch(() => {});
  while (!done) await vi.advanceTimersByTimeAsync(10);
  return promise;
}
