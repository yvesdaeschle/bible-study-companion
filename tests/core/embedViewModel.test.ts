import { describe, it, expect } from "vitest";
import { buildEmbedViewModel } from "../../src/core/embedViewModel";
import { parseEmbedTarget } from "../../src/core/embedParser";

const CHAPTER = `# 1. Mose 49

[[1. Mose 48]] | [[1. Mose]] | [[1. Mose 50]]
***

###### 13
Erster Beispielvers am Anfang des Abschnitts.

###### 14
Ịssachar steht als Beispielvers mit Unterpunkt im Text.

###### 15
Dritter Beispielvers folgt unmittelbar danach.
`;

const vm = (target: string, chapter = CHAPTER) =>
  buildEmbedViewModel(parseEmbedTarget(target)!, chapter);

describe("buildEmbedViewModel", () => {
  it("fetches a single verse", () => {
    const model = vm("1. Mose 49#14");
    expect(model.verses).toHaveLength(1);
    expect(model.verses[0].number).toBe(14);
  });

  it("fetches a range in reading order", () => {
    expect(vm("1. Mose 49#13-15").verses.map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("quotes the verse as it stands in the file", () => {
    const text = vm("1. Mose 49#14").verses[0].text;
    expect(text).toBe("Ịssachar steht als Beispielvers mit Unterpunkt im Text.");
  });

  it("formats the heading cleanly", () => {
    expect(vm("1. Mose 49#14").title).toBe("1. Mose 49:14");
    expect(vm("1. Mose 49#14-15").title).toBe("1. Mose 49:14, 15");
    expect(vm("1. Mose 49#13-15").title).toBe("1. Mose 49:13-15");
  });

  it("clips at the end of the chapter and promises no more than it shows", () => {
    const model = vm("1. Mose 49#14-99");
    expect(model.verses.map((v) => v.number)).toEqual([14, 15]);
    expect(model.title).toBe("1. Mose 49:14, 15");
    expect(model.missing.length).toBeGreaterThan(0);
  });

  it("reports missing verses", () => {
    const withGap = "###### 1\nEins.\n\n###### 3\nDrei.\n";
    const model = vm("1. Mose 1#1-3", withGap);
    expect(model.verses.map((v) => v.number)).toEqual([1, 3]);
    expect(model.missing).toEqual([2]);
  });

  it("returns nothing for an empty chapter without failing", () => {
    const model = vm("1. Mose 49#14", "");
    expect(model.verses).toEqual([]);
    expect(model.missing).toEqual([14]);
    expect(model.title).toBe("1. Mose 49:14");
  });

  it("does not take heading and navigation line as verses", () => {
    const everything = vm("1. Mose 49#13-15").verses.map((v) => v.text).join(" ");
    expect(everything).not.toContain("[[1. Mose 48]]");
    expect(everything).not.toContain("***");
  });

  it("fetches disjoint comma-separated ranges without reporting skipped verses as missing", () => {
    const psalm77 = [
      "# Psalm 77",
      "",
      "###### 1",
      "Vers eins.",
      "",
      "###### 2",
      "Vers zwei.",
      "",
      "###### 3",
      "Vers drei.",
      "",
      "###### 4",
      "Vers vier.",
    ].join("\n");

    const model = vm("Psalm 77#1-2, 4", psalm77);
    expect(model.verses.map((v) => v.number)).toEqual([1, 2, 4]);
    expect(model.missing).toEqual([]);
    expect(model.missingLater).toEqual([]);
    expect(model.title).toBe("Psalm 77:1-2, 4");
  });

  it("updates the heading and reports missing verses inside disjoint ranges", () => {
    const sparse = "###### 1\nEins.\n\n###### 3\nDrei.\n\n###### 4\nVier.\n";
    const model = vm("Psalm 77#1-2, 4", sparse);
    expect(model.verses.map((v) => v.number)).toEqual([1, 4]);
    expect(model.missing).toEqual([2]);
    expect(model.title).toBe("Psalm 77:1, 4");

    const missingTail = vm("Psalm 77#1-2, 5", sparse);
    expect(missingTail.verses.map((v) => v.number)).toEqual([1]);
    expect(missingTail.missing).toEqual([2, 5]);
    expect(missingTail.ref.ranges).toBeUndefined();
    expect(missingTail.title).toBe("Psalm 77:1");

    const empty = vm("Psalm 77#1-2, 4", "");
    expect(empty.verses).toEqual([]);
    expect(empty.missing).toEqual([1, 2, 4]);
    expect(empty.title).toBe("Psalm 77:1-2, 4");
  });

  it("handles unsorted or overlapping ranges passed directly in a ScriptureRef", () => {
    const ref = {
      ...parseEmbedTarget("Psalm 77#1")!,
      ranges: [
        { start: 4, end: 4 },
        { start: 1, end: 2 },
        { start: 2, end: 2 },
      ],
    };
    const psalm77 = "###### 1\nEins.\n\n###### 2\nZwei.\n\n###### 3\nDrei.\n\n###### 4\nVier.\n";
    const model = buildEmbedViewModel(ref, psalm77);
    expect(model.verses.map((v) => v.number)).toEqual([1, 2, 4]);
    expect(model.missing).toEqual([]);
    expect(model.title).toBe("Psalm 77:1-2, 4");
  });
});
