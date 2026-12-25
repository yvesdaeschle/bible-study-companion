import { describe, expect, it } from "vitest";
import { bestOf } from "./support/timing";

describe("bestOf", () => {
  it("calls fn exactly `runs` times", () => {
    let calls = 0;
    bestOf(5, () => {
      calls++;
    });
    expect(calls).toBe(5);
  });

  // On a clock of its own: real time on a machine running the whole suite in
  // parallel made this helper's own test one of the flaky ones.
  function clocked(durations: number[]): { now: () => number; run: () => void } {
    let time = 0;
    let index = 0;
    return { now: () => time, run: () => void (time += durations[index++]) };
  }

  it("returns the fastest run, not the first, the last or the mean", () => {
    const clock = clocked([30, 1, 30, 30]);
    expect(bestOf(4, clock.run, clock.now)).toBe(1);
  });

  it("stays high when every run is slow", () => {
    const clock = clocked([10, 12, 11]);
    expect(bestOf(3, clock.run, clock.now)).toBe(10);
  });

  it("rejects a run count below one", () => {
    expect(() => bestOf(0, () => {})).toThrow(RangeError);
  });
});
