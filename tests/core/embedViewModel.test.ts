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
});
