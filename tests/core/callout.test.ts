import { describe, expect, it } from "vitest";
import { parseScriptureCallout } from "../../src/core/callout";

describe("Stage Mode callouts", () => {
  it.each([
    ["bibel", "Hes 9:5-6", "", false],
    ["b", "Hes 9:5, 6", "", false],
    ["bibel", "Bibel", "Hes 9:5–6", false],
    ["lesen", "Lesen", "Hes 9:5-6", true],
    ["bibel", "Lies Hes 9:5-6", "", true],
  ] as const)("reads %s %s %s", (type, title, body, reading) => {
    expect(parseScriptureCallout(type, title, body)).toMatchObject({
      reading, ref: { book: { name: "Hesekiel" }, chapter: 9, startVerse: 5, endVerse: 6 },
    });
  });
  it("supports lists and chapter changes", () => {
    expect(parseScriptureCallout("b", "Ps 77:11-12, 14", "")?.ref.ranges).toHaveLength(2);
    expect(parseScriptureCallout("lesen", "1Mo 49:33-50:2", "")?.ref.endChapter).toBe(50);
  });
  it.each([
    ["info", "Hes 9:5", ""], ["bibel", "Hes 9:5", "Eigener Text"],
    ["b", "Hes 9:5", "Hes 9:6"], ["lesen", "Lesen", "![[Hesekiel 9#5-6]]"],
    ["bibel", "Hes 9", ""], ["bibel", "Hes 9:5|Titel", ""],
    ["bibel", "Bibel", "Siehe Hes 9:5"], ["bibel", "Hes 49:2", ""],
  ])("preserves %s %s %s", (type, title, body) => {
    expect(parseScriptureCallout(type, title, body)).toBeNull();
  });
});
