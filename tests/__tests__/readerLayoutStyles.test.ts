import { readStyles } from "./support/styles";
import { describe, it, expect } from "vitest";

/**
 * The reader's verse numbers, verse gap and gutter indicators, as declarations
 * (bible-reader-view spec: "Verse numbers do not disturb the text flow",
 * "Adjacent verses are visually separated", "Note indicator renders correctly
 * on all supported platforms").
 *
 * CSS text, not pixels: what a phone actually shows is checked by eye in the
 * test vault. These tests keep the causes identified there from coming back.
 */

const css = readStyles().replace(/\/\*[\s\S]*?\*\//g, "");

/** The declaration block of the rule whose selector list contains `selector` exactly. */
function block(selector: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1].split(",").map((x) => x.trim());
    if (selectors.includes(selector)) return m[2];
  }
  throw new Error(`no rule for ${selector}`);
}

describe("gutter indicators", () => {
  const widthOf = (selector: string): number => {
    const found = block(selector).match(/--bsc-gutter-width:\s*(\d+)px/);
    if (!found) throw new Error(`no --bsc-gutter-width in ${selector}`);
    return Number(found[1]);
  };
  const gapOf = (): number => {
    const found = block(".bsc-note-gutter .bsc-gutter-cell").match(/right:\s*(\d+)px/);
    if (!found) throw new Error("the gutter cell is not positioned from the right");
    return Number(found[1]);
  };

  it("read one gutter width for the chapter's padding, the narrow padding and the gutter", () => {
    expect(block(".bsc-chapter")).toMatch(/padding:\s*0\s+\d+px\s+0\s+var\(--bsc-gutter-width\)/);
    expect(block(".is-narrow .bsc-chapter")).toMatch(/padding:\s*0\s+\d+px\s+0\s+var\(--bsc-gutter-width\)/);
    expect(block(".bsc-note-gutter")).toMatch(/width:\s*var\(--bsc-gutter-width\)/);
  });

  it("place the cell from the right edge of the gutter, a few pixels off the text", () => {
    const cell = block(".bsc-note-gutter .bsc-gutter-cell");
    expect(cell).toMatch(/position:\s*absolute/);
    expect(cell, "no left offset: the pill hugs the text, not the chapter's far left").not.toMatch(/(^|[;\s])left:/);
    expect(gapOf(), "the spec bound is at most 10 px").toBeLessThanOrEqual(10);
    expect(block(".bsc-note-gutter .bsc-verse-badge")).not.toMatch(/position:\s*absolute/);
  });

  it("leave room for the widest pill (36 px) plus the gap", () => {
    expect(widthOf(".bsc-chapter")).toBeGreaterThanOrEqual(36 + gapOf());
    expect(block(".bsc-note-gutter .bsc-verse-badge")).toMatch(/max-width:\s*36px/);
  });

  it("keep a 44 px tap area on a phone through a transparent ::after", () => {
    const after = block(".is-mobile .bsc-note-gutter .bsc-verse-badge::after");
    expect(after).toMatch(/content:\s*""/);
    const inset = after.match(/inset:\s*-(\d+)px\s+-(\d+)px/);
    expect(inset, "inset: -Ypx -Xpx").not.toBeNull();
    // 14 px symbol + 2 × 15 = 44 px tall.
    expect(14 + 2 * Number(inset![1])).toBeGreaterThanOrEqual(44);
  });

  it("use a narrower, still sufficient gutter on a phone", () => {
    const phone = widthOf(".is-mobile .bsc-chapter");
    expect(phone).toBeLessThanOrEqual(widthOf(".bsc-chapter"));
    // A two-digit count on the phone pill is about 28 px wide, plus the gap.
    expect(phone).toBeGreaterThanOrEqual(28 + gapOf());
    expect(block(".is-phone .bsc-chapter")).toBe(block(".is-mobile .bsc-chapter"));
  });
});


describe("verse numbers stay with their verse", () => {
  it("never end a line while their text begins the next", () => {
    // A break between the number (an inline-block button) and the first word follows
    // the white-space of `.bsc-verse`; the text inside wraps normally.
    expect(css).toMatch(/(^|\})\s*\.bsc-verse\s*\{\s*white-space:\s*nowrap;?\s*\}/);
    expect(css).toMatch(/(^|\})\s*\.bsc-verse-text\s*\{\s*white-space:\s*normal;?\s*\}/);
  });

  it("size number and markers from the text, so they grow with Obsidian's font size", () => {
    expect(css).toMatch(/\.bsc-verse\s*\{[^}]*font-size:\s*var\(--font-text-size\)/);
  });

  it("keep the space between verses off the text pieces, where it would stand before a marker", () => {
    expect(css).not.toMatch(/\.bsc-verse-text::after/);
    expect(css).toMatch(/\.bsc-verse::after\s*\{\s*content:\s*" ";\s*white-space:\s*normal;/);
  });
});
