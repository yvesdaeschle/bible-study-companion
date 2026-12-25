import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/**
 * One element, one tooltip.
 *
 * Obsidian renders `aria-label` as a tooltip of its own, and the browser
 * renders `title` natively. An element carrying both showed two tooltips at
 * once — on the note card's delete button even with two different texts,
 * „Notiz löschen“ and „Notiz in den Papierkorb verschieben“, overlapping.
 * Six places had it.
 */

function collectFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const result: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...collectFiles(path));
    else if (entry.name.endsWith(".ts")) result.push(path);
  }
  return result;
}

/** `attr: { … }` objects written on one line that name both. */
export function findDoubleTooltips(source: string): string[] {
  const hits: string[] = [];
  source.split("\n").forEach((line, i) => {
    const attr = /attr:\s*\{([^}]*)\}/.exec(line);
    if (attr && /["']aria-label["']\s*:/.test(attr[1]) && /\btitle\s*:/.test(attr[1])) {
      hits.push(`Zeile ${i + 1}: ${line.trim()}`);
    }
  });
  return hits;
}

describe("finding double tooltips", () => {
  it("finds aria-label and title in the same attr object", () => {
    expect(findDoubleTooltips(`attr: { "aria-label": "A", title: "B" },`)).toHaveLength(1);
  });

  it("lets aria-label alone through", () => {
    expect(findDoubleTooltips(`attr: { "aria-label": "A" },`)).toHaveLength(0);
  });

  it("lets title alone through", () => {
    expect(findDoubleTooltips(`attr: { title: "Pfad der Notiz" },`)).toHaveLength(0);
  });
});

describe("src sets one tooltip per element", () => {
  it("has no element with both aria-label and title", () => {
    const hits = collectFiles("src").flatMap((file) =>
      findDoubleTooltips(readFileSync(file, "utf8")).map((hit) => `${file} ${hit}`),
    );
    expect(hits, hits.join("\n")).toEqual([]);
  });

  it("never sets title where aria-label is set on the same element", () => {
    // The chevron used to update both on every toggle.
    const offenders = collectFiles("src").filter((file) => {
      const source = readFileSync(file, "utf8");
      return /setAttribute\("aria-label"[^\n]*\n[^\n]*setAttribute\("title"/.test(source);
    });
    expect(offenders).toEqual([]);
  });

  it("suppresses competing native HTML title tooltips on card titles with hover preview", () => {
    for (const file of ["src/views/studyMentions.ts"]) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/cls:\s*["'][^"']*bsc-card-title[^"']*["'][^}]*\btitle\s*:/);
      expect(source).not.toMatch(/\.bsc-card-title[^\n]*setAttribute\(["']title["']/);
    }
  });
});
