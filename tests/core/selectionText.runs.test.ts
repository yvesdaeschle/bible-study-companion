import { describe, expect, it } from "vitest";
import { joinVerseRuns } from "../../src/core/selectionText";

describe("joinVerseRuns — a selection over several verses", () => {
  it("puts one space where a verse ends and the next begins, and keeps the words", () => {
    expect(
      joinVerseRuns([
        { verse: 2, text: "Ende von zwei." },
        { verse: 3, text: "Ganz drei, " },
        { verse: 3, text: "markiert" },
        { verse: 3, text: " weiter." },
        { verse: 4, text: "Vier" },
      ]),
    ).toBe("Ende von zwei. Ganz drei, markiert weiter. Vier");
  });

  it("adds nothing where the run already has its space, and folds line breaks", () => {
    expect(joinVerseRuns([{ verse: 1, text: "Eins " }, { verse: 2, text: "zwei\nZeile" }])).toBe("Eins zwei Zeile");
    expect(joinVerseRuns([])).toBe("");
  });
});
