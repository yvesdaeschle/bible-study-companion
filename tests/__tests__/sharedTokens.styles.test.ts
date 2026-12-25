import { describe, expect, it } from "vitest";
import { readStyles } from "./support/styles";

/**
 * The plugin's own custom properties (`--bsc-…`) and where they are set.
 *
 * A property set on one view's root is empty in every other view, so the
 * shared ones are set for both colour schemes instead.
 */

const css = readStyles().replace(/\/\*[\s\S]*?\*\//g, "");

/** For each property, the selector lists of the rules that set it. */
function definitions(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const rule of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selector = rule[1].trim().replace(/\s+/g, " ");
    for (const d of rule[2].matchAll(/(--bsc-[\w-]+)\s*:/g)) out.set(d[1], [...(out.get(d[1]) ?? []), selector]);
  }
  return out;
}

describe("plugin custom properties", () => {
  it("every one that is used is set somewhere", () => {
    const defs = definitions();
    const used = new Set([...css.matchAll(/var\((--bsc-[\w-]+)\s*\)/g)].map((m) => m[1]));
    expect([...used].filter((name) => !defs.has(name))).toEqual([]);
  });

  it("the shared ones are set for both colour schemes, not on one view", () => {
    const defs = definitions();
    for (const name of ["--bsc-focus-ring", "--bsc-fast", "--bsc-accent-text"]) {
      expect(defs.get(name), name).toContain(".theme-light, .theme-dark");
    }
  });
});
