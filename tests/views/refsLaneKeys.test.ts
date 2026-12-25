import { describe, expect, it } from "vitest";
import { laneKeys } from "../../src/views/BibleRefsSidebarView";

/** Critique 4.9: two sections with one heading text shared their open state and rows. */
describe("laneKeys", () => {
  it("gives a repeated heading a key of its own", () => {
    const keys = laneKeys([
      { heading: null, level: null, refs: [] },
      { heading: "Notizen", level: 2, refs: [] },
      { heading: "Notizen", level: 2, refs: [] },
    ]);
    expect(keys).toEqual(["__no_section__", "Notizen", "Notizen#2"]);
  });
});
