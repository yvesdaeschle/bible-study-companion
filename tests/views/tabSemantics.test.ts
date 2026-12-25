import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// The wiring is in the view; this pins the contract so it is not dropped.
const src = readFileSync("src/views/BibleReaderView.ts", "utf8");

describe("reader tabs", () => {
  it("link each tab to a tabpanel and use a roving tabindex", () => {
    expect(src).toContain('"role", "tabpanel"');
    expect(src).toContain('"aria-controls"');
    expect(src).toMatch(/setAttribute\("tabindex", active \? "0" : "-1"\)/);
  });
});

describe("shortcut cues", () => {
  it("count a key handled by the Obsidian scope, not only by the DOM listener", () => {
    const scopeBlock = src.slice(src.indexOf("private registerReaderShortcuts"));
    const jBlock = scopeBlock.slice(0, scopeBlock.indexOf('for (const key of ["k", "K", "ArrowUp"])'));
    expect(jBlock).toContain("markShortcutsLearned");
  });
});
