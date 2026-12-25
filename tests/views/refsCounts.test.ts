import { describe, expect, it } from "vitest";
import { CountBadges, describeCounts } from "../../src/views/refsCounts";
import { El } from "../__tests__/support/fakedom";

describe("describeCounts", () => {
  it("counts mentions and media and names every part", () => {
    expect(describeCounts({ mentions: 2, media: 1 })).toEqual({
      text: "3",
      label: "2 Erwähnungen, 1 Medium",
      total: 3,
    });
  });

  it("stays empty and says so when there is nothing, also while the index is still building", () => {
    expect(describeCounts({ mentions: 0, media: 0 })).toMatchObject({ text: "", label: "Nichts weiter zu dieser Stelle" });
    expect(describeCounts(null)).toMatchObject({ text: "", total: 0, label: "Nichts weiter zu dieser Stelle" });
  });
});

describe("CountBadges", () => {
  const ref = { book: { number: 43 }, chapter: 3, startVerse: 16, endVerse: 16 } as never;

  it("fills the badge at once from the index, named and with a tooltip", () => {
    const badge = new El();
    const hit = { sourcePath: "Andere.md", file: { path: "Andere.md" }, mention: { offset: 0 } };
    new CountBadges({
      indexer: { hasCompletedInitialBuild: true, mentionsFor: () => [hit] } as never,
      lastVerseOf: () => 36,
      ownPath: () => "Diese.md",
    }).update(badge as never, ref);
    expect(badge.text).toBe("1");
    expect(badge.hasClass("is-empty")).toBe(false);
    expect(badge.getAttribute("aria-label")).toBe("1 Erwähnung");
    expect(badge.getAttribute("title")).toBe("1 Erwähnung");
  });
});
