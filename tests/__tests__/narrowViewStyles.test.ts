import { readStyles } from "./support/styles";
import { describe, it, expect } from "vitest";

/**
 * The narrow views after critique 5.14, as declarations. Measured in the test
 * instance (iPad 768 px dark, iPhone 390 px dark); these keep the causes away.
 */

const css = readStyles().replace(/\/\*[\s\S]*?\*\//g, "");

function block(selector: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].split(",").map((x) => x.trim()).includes(selector)) return m[2];
  }
  return "";
}

describe("narrow views (critique 5.14)", () => {
  it("give the study pane on a tablet a surface other than the border colour", () => {
    // secondary-alt is #333 there, the border and the buttons' outline too.
    expect(block(".is-tablet .bsc-study")).toMatch(/background:\s*var\(--background-secondary\)/);
  });

  it("lift the active tab above the bar in the dark instead of cutting a hole", () => {
    expect(block(".theme-dark .bsc-tab.is-active")).toMatch(/background:\s*color-mix\(/);
  });

  it("replaces the pulsing animation with a calm static highlight under less motion", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.bsc-verse\.is-pulsing\s*\{\s*animation:\s*none;\s*background-color:\s*var\(--text-selection\);/);
  });

  it("size the split handle for a finger in one rule only", () => {
    expect(css.match(/@media \(hover: none\)[^{]*\{\s*\.bsc-split-handle\s*\{/g)?.length).toBe(1);
  });
});
