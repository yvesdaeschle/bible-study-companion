import { readStyles } from "./support/styles";
import { describe, it, expect } from "vitest";

/**
 * Plugin buttons against Obsidian's default button rule.
 *
 * Obsidian styles every ordinary button with `button:not(.clickable-icon)` —
 * specificity (0,1,1) — giving it a grey background, a shadow and
 * `--text-color`. The plugin's resting rules had a single class, (0,1,0), and
 * lost: the pencil, open and trash buttons on a note card sat in grey boxes,
 * verse numbers and arrows too, and the faint icon colours never arrived.
 *
 * The fix puts the container into the selector, (0,2,0). That brings two
 * conditions, and this file guards both:
 *
 *   1. The resting rule beats Obsidian's (0,1,1).
 *   2. Every hover or state rule of the same weight comes *later* in the file
 *      — otherwise the raised resting rule would silently win over it.
 */

type Specificity = [number, number, number];

/** Specificity of one selector — enough for the selectors this stylesheet uses. */
export function specificity(selector: string): Specificity {
  // `:where(…)` counts nothing, `:not(…)` and `:is(…)` count their argument.
  const s = selector
    .replace(/:where\([^)]*\)/g, "")
    .replace(/:(?:not|is)\(([^)]*)\)/g, " $1");
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classes = (s.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length;
  const elements = (s.match(/(?:^|[\s>+~])[a-z][\w-]*/g) ?? []).length;
  return [ids, classes, elements];
}

function compare(a: Specificity, b: Specificity): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

interface Rule {
  selector: string;
  line: number;
  body: string;
}

function rules(css: string): Rule[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const found: Rule[] = [];
  for (const m of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const head = m[1];
    if (head.trim().startsWith("@")) continue;
    const line = withoutComments.slice(0, (m.index ?? 0) + head.length - head.trimStart().length).split("\n").length;
    for (const selector of head.split(",").map((x) => x.trim()).filter(Boolean)) {
      found.push({ selector, line, body: m[2] });
    }
  }
  return found;
}

const OBSIDIAN_BUTTON: Specificity = specificity("button:not(.clickable-icon)");

/** Each button class and the resting selector it is expected under. */
const RESTING: Record<string, string> = {
  "bsc-nav-arrow": ".bsc-reader .bsc-nav-arrow",
  "bsc-nav-title": ".bsc-reader .bsc-nav-title",
  "bsc-verse-num": ".bsc-reader .bsc-verse-num",
  "bsc-tab": ".bsc-reader .bsc-tab",
  "bsc-verse-badge": ".bsc-reader .bsc-verse-badge",
  "bsc-card-act": ".bsc-study .bsc-card-act",
  "bsc-popover-btn": ".bsc-popover .bsc-popover-btn",
  "bsc-study-empty-btn": ".bsc-empty .bsc-study-empty-btn",
  "bsc-study-uebermacht-ignore": ".bsc-study .bsc-study-uebermacht-ignore",
  "bsc-chip": ".bsc-study .bsc-chip",
  "bsc-quick-action": ".bsc-quick-modal .bsc-quick-action",
  "bsc-lane-header": ".bsc-refs-sidebar .bsc-lane-header",
  "bsc-refs-item": ".bsc-refs-sidebar .bsc-refs-item",
  "bsc-refs-bulk-action": ".bsc-refs-sidebar .bsc-refs-bulk-action",
};

const PAINT = /(^|;)\s*(background|box-shadow|color)\s*:/;

describe("computing specificity", () => {
  it("counts :not() like its argument", () => {
    expect(specificity("button:not(.clickable-icon)")).toEqual([0, 1, 1]);
  });

  it("counts a class, a pseudo-class and an attribute", () => {
    expect(specificity(".a")).toEqual([0, 1, 0]);
    expect(specificity(".a:hover")).toEqual([0, 2, 0]);
    expect(specificity('.a[data-color="rot"]')).toEqual([0, 2, 0]);
    expect(specificity(".theme-dark .a.is-active")).toEqual([0, 3, 0]);
  });
});

describe("plugin buttons beat Obsidian's default button rule", () => {
  const css = readStyles();
  const all = rules(css);

  for (const [klass, restingSelector] of Object.entries(RESTING)) {
    it(`.${klass} — resting rule is heavier than button:not(.clickable-icon)`, () => {
      const resting = all.find((r) => r.selector === restingSelector);
      expect(resting, `${restingSelector} not found`).toBeDefined();
      expect(
        compare(specificity(restingSelector), OBSIDIAN_BUTTON),
        `${restingSelector} ${specificity(restingSelector)} must beat ${OBSIDIAN_BUTTON}`,
      ).toBeGreaterThan(0);
    });

    it(`.${klass} — every state rule of equal weight comes after the resting rule`, () => {
      const resting = all.find((r) => r.selector === restingSelector)!;
      const weight = specificity(restingSelector);
      const pattern = new RegExp(`\\.${klass}(?![\\w-])`);
      const earlier = all.filter(
        (r) =>
          r.selector !== restingSelector &&
          pattern.test(r.selector) &&
          PAINT.test(r.body) &&
          compare(specificity(r.selector), weight) === 0 &&
          r.line < resting.line,
      );
      expect(earlier.map((r) => `${r.line}: ${r.selector}`)).toEqual([]);
    });

    it(`.${klass} — no unscoped resting rule is left behind`, () => {
      // A bare `.bsc-card-act { background: … }` would lose to Obsidian again.
      const bare = all.filter((r) => r.selector === `.${klass}` && PAINT.test(r.body));
      expect(bare.map((r) => `${r.line}: ${r.selector}`)).toEqual([]);
    });
  }

  it(".bsc-nav-back.is-hidden beats .bsc-reader .bsc-nav-arrow's display: grid", () => {
    const arrow = all.find((r) => r.selector === ".bsc-reader .bsc-nav-arrow");
    const hidden = all.find((r) => r.selector === ".bsc-reader .bsc-nav-back.is-hidden");
    expect(arrow).toBeDefined();
    expect(hidden, ".bsc-reader .bsc-nav-back.is-hidden not found").toBeDefined();
    expect(hidden!.body).toMatch(/\bdisplay\s*:\s*none\b/);
    expect(compare(specificity(hidden!.selector), specificity(arrow!.selector))).toBeGreaterThan(0);
  });

  it("hovered verse number beats .is-hovered verse tint so contrast never collapses", () => {
    const verseHovered = all.find((r) => r.selector === ".bsc-reader .bsc-verse.is-hovered .bsc-verse-num");
    const numHovered = all.find((r) => r.selector === ".bsc-reader .bsc-verse.is-hovered .bsc-verse-num:hover");
    expect(verseHovered, "verse hover rule exists").toBeDefined();
    expect(numHovered, "verse number hover rule exists").toBeDefined();
    expect(compare(specificity(numHovered!.selector), specificity(verseHovered!.selector))).toBeGreaterThan(0);
    expect(numHovered!.body).toMatch(/background:\s*var\(--bsc-accent-text\)/);
    expect(numHovered!.body).toMatch(/color:\s*var\(--background-primary\)/);
  });

  it("focus-visible never passes border shorthand --bsc-focus-ring into box-shadow", () => {
    expect(css).not.toMatch(/box-shadow:\s*var\(--bsc-focus-ring\)/);
    const ignoreFocus = all.find((r) => r.selector === ".bsc-study .bsc-study-uebermacht-ignore:focus-visible");
    expect(ignoreFocus?.body).toMatch(/outline:\s*var\(--bsc-focus-ring\)/);
  });

  it("shortcuts modal mobile media query comes after the base grid rule", () => {
    const baseAt = css.indexOf(".bsc-shortcuts-grid {");
    const mediaAt = css.indexOf("@media (max-width: 560px)");
    expect(baseAt).toBeGreaterThan(-1);
    expect(mediaAt).toBeGreaterThan(baseAt);
  });
});
