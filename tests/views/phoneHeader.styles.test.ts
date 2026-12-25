import { describe, expect, it } from "vitest";
import { readStyles } from "../__tests__/support/styles";

/** E22: less head before the first verse on the phone; on the upright iPad the study pane takes 40 %. */
describe("E22 styles", () => {
  const css = readStyles();

  it("keeps the book group compact on the phone", () => {
    expect(css).toMatch(/\.is-phone \.bsc-chapter-group\s*\{[^}]*flex:\s*1 1 0/);
    expect(css).toMatch(/\.is-phone \.bsc-chapter-group\s*\{[^}]*min-width:\s*12em/);
  });

  it("gives the study pane 40 % on an upright iPad unless dragged", () => {
    const portrait = css.match(/@media \(orientation: portrait\)\s*\{([\s\S]*?\})\s*\}/)?.[1] ?? "";
    expect(portrait).toMatch(/\.is-tablet \.bsc-split:not\(\.has-own-width\) \.bsc-study\s*\{[^}]*flex-basis:\s*40%/);
  });
});
