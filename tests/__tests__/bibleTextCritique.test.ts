import { describe, expect, it } from "vitest";
import { readStyles } from "./support/styles";

/**
 * Critique 4.2 (Bible text), the parts a stylesheet decides. Measured against
 * Obsidian's default dark theme (#1e1e1e, text #dadada): at 40 % the yellow
 * highlight left the verse text at 3.3:1; at 28 % every hue clears 4.5:1.
 */
const css = readStyles();
const rule = (selector: string) => {
  // The selector may stand in a list: „a,\nb {“.
  const at = css.search(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[,{]`));
  expect(at, `${selector} not found`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf("}", at));
};

describe("Bible text (critique 4.2)", () => {
  it("does not let Obsidian's button size blow the gutter badges up on the desktop", () => {
    const base = rule(".bsc-refs-sidebar .bsc-verse-badge");
    expect(base).toContain("height: auto");
    expect(base).toContain("border: 0");
  });

  it("does not pulse a verse under reduced motion", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{[^@]*\.bsc-verse\.is-pulsing\s*\{\s*animation: none/);
  });
});

describe("note editor (critique 4.5)", () => {
  it("shows „Eigenschaften geschützt“ as its shield alone, so the toolbar keeps one row", () => {
    expect(css).toMatch(/\.bsc-card-fm-badge > span\s*\{[^}]*display: none/);
  });
});
