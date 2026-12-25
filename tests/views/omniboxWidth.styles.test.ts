import { describe, expect, it } from "vitest";
import { readStyles } from "../__tests__/support/styles";

/** E5: the expanded „Springen“ field leaves the chapter title in view on a computer. */
describe("expanded omnibox width", () => {
  const css = readStyles();

  it("is at most 360 px wide on a computer, anchored at the right", () => {
    const rule = css.match(/\.is-compact-header \.bsc-omnibox:focus-within\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/max-width:\s*360px/);
    expect(rule).toMatch(/left:\s*auto/);
    expect(rule).toMatch(/right:\s*8px/);
  });

  it("still spans the header on the phone", () => {
    const phone = css.match(/\.is-phone \.is-compact-header \.bsc-omnibox:focus-within\s*\{([^}]*)\}/g)?.join("") ?? "";
    expect(phone).toMatch(/left:\s*8px/);
    expect(phone).toMatch(/max-width:\s*none/);
  });
});
