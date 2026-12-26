import { readStyles } from "./support/styles";
import { describe, it, expect } from "vitest";

/**
 * Text at 200 %.
 *
 * Badges, pills and placeholders size their text in `em`, so it grows with the
 * text size the reader chose — a fixed `height` then cuts the digits off or
 * lets them hang out of the pill. Anything that carries text takes a
 * `min-height`: identical at the normal size, able to grow at 200 %.
 */

const css = readStyles().replace(/\/\*[\s\S]*?\*\//g, "");

function blocksFor(selector: string): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (m[1].split(",").some((s) => s.trim() === selector)) out.push(m[2]);
  }
  return out;
}

const TEXT_CARRIERS = [
  ".bsc-reader .bsc-verse-badge",
  ".bsc-refs-notes-badge",
  ".bsc-media-missing",
  ".bsc-empty .bsc-study-empty-btn",
  ".is-compact-header .bsc-omnibox:not(:focus-within)",
  ".is-phone .is-compact-header .bsc-omnibox:not(:focus-within)",
  ".is-phone .bsc-note-gutter .bsc-verse-badge",
];

describe("elements that carry text can grow", () => {
  for (const selector of TEXT_CARRIERS) {
    it(`${selector} has no fixed height`, () => {
      const blocks = blocksFor(selector);
      expect(blocks.length, "rule exists").toBeGreaterThan(0);
      for (const block of blocks) {
        expect(block).not.toMatch(/(?<![-\w])height:\s*[\d.]+px/);
      }
      expect(blocks.join(";")).toMatch(/min-height:\s*[1-9]\d*px/);
    });
  }
});

describe("the verse number is a target you can hit", () => {
  const raw = readStyles().replace(/\/\*[\s\S]*?\*\//g, "");
  const inset = (selector: string) => {
    for (const m of raw.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      if (m[1].split(",").some((s) => s.trim() === selector)) {
        const v = /inset:\s*-(\d+)px\s+-(\d+)px/.exec(m[2]);
        if (v) return { y: Number(v[1]), x: Number(v[2]) };
      }
    }
    return null;
  };

  it("grows to at least 24 px on the desktop (a 14 px number plus the invisible area)", () => {
    const i = inset(".bsc-reader .bsc-verse-num::after")!;
    expect(i, "an ::after area exists").not.toBeNull();
    expect(14 + 2 * i.y).toBeGreaterThanOrEqual(24);
    expect(14 + 2 * i.x).toBeGreaterThanOrEqual(24);
  });

  it("grows to at least 44 px on the phone", () => {
    const i = inset(".is-phone .bsc-reader .bsc-verse-num::after")!;
    expect(i).not.toBeNull();
    expect(14 + 2 * i.y).toBeGreaterThanOrEqual(44);
    expect(18 + 2 * i.x).toBeGreaterThanOrEqual(44);
  });
});
