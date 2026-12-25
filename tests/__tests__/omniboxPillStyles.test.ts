import { readStyles } from "./support/styles";
import { describe, expect, it } from "vitest";

const css = readStyles();

function blockOf(selector: string): string {
  const start = css.indexOf(selector);
  expect(start, `${selector} exists`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("}", start));
}

describe("collapsed omnibox on touch", () => {
  const block = blockOf(".is-mobile .is-compact-header .bsc-omnibox:not(:focus-within),");

  it("is a 44 px tall pill that may grow, so the 'Vers' label is not clipped", () => {
    expect(block).toMatch(/height:\s*44px/);
    expect(block).toMatch(/width:\s*auto/);
    expect(block).toMatch(/max-width:\s*none/);
    expect(block).not.toMatch(/(^|[;\s])width:\s*44px/);
  });

  it("never selects .is-phone and .is-compact-header on one element (they sit on different ones)", () => {
    expect(css).not.toMatch(/\.is-phone\.is-compact-header/);
  });
});
