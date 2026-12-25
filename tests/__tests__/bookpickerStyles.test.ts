import { describe, expect, it } from "vitest";
import { readStyles } from "./support/styles";

/**
 * Critique 4.4: Obsidian's `button:not(.clickable-icon)` (0,1,1) beat the
 * cells' single class, so the genre tints and the left alignment never showed.
 */
const css = readStyles();

describe("book picker styles", () => {
  it("scopes the cells to the picker so they win over Obsidian's button rule", () => {
    expect(css).toMatch(/\.bsc-picker-modal \.bsc-book-cell\s*\{[^}]*background: var\(--bsc-book-tint/);
    expect(css).toMatch(/\.bsc-picker-modal \.bsc-chapter-cell\s*\{/);
  });

  it("does not draw the current chapter like a hovered one", () => {
    expect(css).not.toMatch(/\.bsc-chapter-cell:hover,\s*\.bsc-picker-modal \.bsc-chapter-cell\.is-active|\.bsc-chapter-cell:hover,\s*\.bsc-chapter-cell\.is-active/);
  });

  it("critique 5.4: cells keep an area of their own on the phone, letters a finger's height", () => {
    expect(css).toMatch(/\.is-phone \.bsc-picker-modal\s*\{[^}]*--bsc-cell-surface: color-mix/);
    expect(css).toMatch(/\.bsc-picker-modal \.bsc-book-cell\s*\{[^}]*justify-content: flex-start/);
  });

  it("critique 5.5: the note field scrolls inside itself on the phone; a hidden status style exists", () => {
    expect(css).toMatch(/\.is-phone \.bsc-card-edit\s*\{[^}]*max-height: 40vh/);
    expect(css).toMatch(/\.bsc-sr-only\s*\{[^}]*clip: rect\(0 0 0 0\)/);
    expect(css).toMatch(/\.bsc-card-title\.is-clickable:focus-visible\s*\{[^}]*outline: var\(--bsc-focus-ring\)/);
  });

  it("critique 5.6: focus scrolled into the narrow pane stops below the banner and above the phone's toolbar", () => {
    expect(css).toMatch(/\.is-narrow \.bsc-study-scroll,\s*\.bsc-study-solo \.bsc-study-scroll\s*\{[^}]*scroll-padding-top: 96px/);
    expect(css).toMatch(/\.is-phone \.bsc-study-scroll\s*\{[^}]*scroll-padding-bottom: 88px/);
  });
});
