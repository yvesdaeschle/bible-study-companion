import { readStyles } from "./support/styles";
import { describe, it, expect } from "vitest";

/**
 * Very long names and unbroken strings.
 *
 * Measured against the real stylesheet: a 90-character word in a note card
 * pushed quote and body 560 px past the card, because nothing allowed it to
 * break. Titles were already truncated with an ellipsis; this file keeps both
 * halves in place — truncate what is a label, wrap what is content.
 */

const css = readStyles();

/** Declarations of every rule whose selector list contains exactly `selector`. */
function declarations(selector: string): string {
  const out: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selectors = m[1].split(",").map((s) => s.trim().replace(/^\/\*[\s\S]*?\*\/\s*/, ""));
    if (selectors.some((s) => s.endsWith(selector) && !s.slice(0, -selector.length).match(/[\w-]$/))) {
      out.push(m[2]);
    }
  }
  return out.join(";");
}

describe("long content in cards", () => {
  for (const sel of [".bsc-card-quote", ".bsc-card-body"]) {
    it(`${sel} breaks an unbroken string instead of overflowing`, () => {
      expect(declarations(sel)).toMatch(/overflow-wrap:\s*anywhere/);
    });
  }
});

describe("long names in labels", () => {
  const truncates = (sel: string) => {
    const d = declarations(sel);
    expect(d, sel).toMatch(/text-overflow:\s*ellipsis/);
    expect(d, sel).toMatch(/white-space:\s*nowrap/);
    expect(d, sel).toMatch(/overflow:\s*hidden/);
  };

  it("truncates the chapter title in the header", () => truncates(".bsc-nav-title span:first-child"));
  it("truncates a note title on its card", () => truncates(".bsc-card-title"));
  it("truncates a book name in the book picker", () => truncates(".bsc-book-cell"));
});
