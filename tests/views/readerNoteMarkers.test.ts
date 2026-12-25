import { describe, expect, it } from "vitest";
import { groupByLine } from "../../src/views/readerNoteMarkers";

describe("groupByLine", () => {
  it("puts verse numbers within a few pixels of each other on one line, in order", () => {
    const v = (verseNumber: number, baseTop: number) => ({ verseNumber, count: 1, notes: 0, baseTop });
    expect(groupByLine([v(1, 0), v(2, 2), v(3, 21), v(4, 42), v(5, 45.5)]).map((line) => line.map((e) => e.verseNumber))).toEqual([
      [1, 2],
      [3],
      [4, 5],
    ]);
    expect(groupByLine([])).toEqual([]);
  });
});
