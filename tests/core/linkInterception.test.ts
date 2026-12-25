import { describe, it, expect } from "vitest";
import {
  shouldInterceptClick,
  findLinkElement,
  findEditorLinkElement,
  extractLinkTarget,
} from "../../src/core/linkInterception";

/**
 * Creates a lightweight DOM Element mock for testing.
 */
function createMockElement(options: {
  tagName?: string;
  classes?: string[];
  attributes?: Record<string, string>;
  parent?: any;
  children?: any[];
}): any {
  const tagName = (options.tagName || "div").toLowerCase();
  const classes = new Set(options.classes || []);
  const attributes = { ...(options.attributes || {}) };
  const children: any[] = options.children || [];

  const element: any = {
    tagName: tagName.toUpperCase(),
    classList: {
      contains: (cls: string) => classes.has(cls),
    },
    getAttribute: (name: string) => attributes[name] ?? null,
    parentElement: options.parent || null,
    contains: (other: any) => {
      if (other === element) return true;
      return children.some((c) => c === other || (c.contains && c.contains(other)));
    },
    closest: (selector: string) => {
      const selectors = selector.split(",").map((s) => s.trim());
      let current: any = element;
      while (current) {
        for (const sel of selectors) {
          if (matchesSelector(current, sel)) return current;
        }
        current = current.parentElement;
      }
      return null;
    },
    querySelector: (selector: string) => {
      const selectors = selector.split(",").map((s) => s.trim());
      for (const child of children) {
        for (const sel of selectors) {
          if (matchesSelector(child, sel)) return child;
        }
        if (child.querySelector) {
          const found = child.querySelector(selector);
          if (found) return found;
        }
      }
      return null;
    },
  };

  for (const child of children) {
    child.parentElement = element;
  }

  return element;
}

function matchesSelector(el: any, sel: string): boolean {
  if (!el || !el.getAttribute) return false;

  // Simple selector parsing for tests:
  // e.g. "a.internal-link", ".metadata-link-inner[data-href]", "[data-href].internal-link"
  let target = sel;

  // Check tag prefix if any
  const tagMatch = target.match(/^([a-z0-9]+)/i);
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
    target = target.slice(tagMatch[1].length);
  }

  // Check attribute e.g. [data-href] or [href]
  const attrMatch = target.match(/\[([a-zA-Z0-9_-]+)\]/);
  if (attrMatch) {
    if (el.getAttribute(attrMatch[1]) === null) return false;
    target = target.replace(attrMatch[0], "");
  }

  // Check classes e.g. .internal-link.metadata-link-inner
  const classMatches = target.match(/\.([a-zA-Z0-9_-]+)/g);
  if (classMatches) {
    for (const cm of classMatches) {
      const className = cm.slice(1);
      if (!el.classList.contains(className)) return false;
    }
  }

  return true;
}

describe("shouldInterceptClick", () => {
  const baseEvent = {
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    button: 0,
  };

  it("intercepts normal primary click when setting is enabled", () => {
    expect(shouldInterceptClick(baseEvent, true)).toBe(true);
  });

  it("does not intercept when setting is disabled", () => {
    expect(shouldInterceptClick(baseEvent, false)).toBe(false);
  });

  it("does not intercept when Ctrl key is pressed", () => {
    expect(shouldInterceptClick({ ...baseEvent, ctrlKey: true }, true)).toBe(false);
  });

  it("does not intercept when Meta (Cmd) key is pressed", () => {
    expect(shouldInterceptClick({ ...baseEvent, metaKey: true }, true)).toBe(false);
  });

  it("does not intercept when Alt key is pressed", () => {
    expect(shouldInterceptClick({ ...baseEvent, altKey: true }, true)).toBe(false);
  });

  it("does not intercept when Shift key is pressed", () => {
    expect(shouldInterceptClick({ ...baseEvent, shiftKey: true }, true)).toBe(false);
  });

  it("does not intercept non-primary clicks (middle click or right click)", () => {
    expect(shouldInterceptClick({ ...baseEvent, button: 1 }, true)).toBe(false);
    expect(shouldInterceptClick({ ...baseEvent, button: 2 }, true)).toBe(false);
  });
});

describe("extractLinkTarget", () => {
  it("extracts from data-href", () => {
    const el = createMockElement({
      attributes: { "data-href": "1. Mose 49#14" },
    });
    expect(extractLinkTarget(el)).toBe("1. Mose 49#14");
  });

  it("falls back to href when data-href is not set", () => {
    const el = createMockElement({
      attributes: { href: "Epheser 4" },
    });
    expect(extractLinkTarget(el)).toBe("Epheser 4");
  });

  it("trims whitespace from the target", () => {
    const el = createMockElement({
      attributes: { "data-href": "  1Mo 49:14  " },
    });
    expect(extractLinkTarget(el)).toBe("1Mo 49:14");
  });

  it("returns null when neither attribute is present", () => {
    const el = createMockElement({});
    expect(extractLinkTarget(el)).toBeNull();
  });
});

describe("findLinkElement", () => {
  it("finds frontmatter link element (div.metadata-link-inner.internal-link[data-href])", () => {
    const textNode = createMockElement({ tagName: "span" });
    const linkDiv = createMockElement({
      tagName: "div",
      classes: ["metadata-link-inner", "internal-link"],
      attributes: { "data-href": "1. Mose 49#14" },
      children: [textNode],
    });
    createMockElement({
      tagName: "div",
      classes: ["metadata-property-value"],
      children: [linkDiv],
    });

    // Clicking the text inside the link
    expect(findLinkElement(textNode)).toBe(linkDiv);
    // Clicking the link element itself
    expect(findLinkElement(linkDiv)).toBe(linkDiv);
  });

  it("finds reading view anchor link (a.internal-link)", () => {
    const anchor = createMockElement({
      tagName: "a",
      classes: ["internal-link"],
      attributes: { "data-href": "1. Mose 49#14", href: "1. Mose 49#14" },
    });

    expect(findLinkElement(anchor)).toBe(anchor);
  });

  it("returns null for non-link elements", () => {
    const normalDiv = createMockElement({
      tagName: "div",
      classes: ["markdown-preview-section"],
    });

    expect(findLinkElement(normalDiv)).toBeNull();
    expect(findLinkElement(null)).toBeNull();
  });
});

describe("findEditorLinkElement", () => {
  it("finds span.cm-hmd-internal-link inside .cm-underline", () => {
    const linkSpan = createMockElement({
      tagName: "span",
      classes: ["cm-hmd-internal-link"],
    });
    // Built for its side effect: it becomes the link span's parent.
    createMockElement({
      tagName: "span",
      classes: ["cm-underline"],
      children: [linkSpan],
    });

    expect(findEditorLinkElement(linkSpan, null)).toBe(linkSpan);
  });

  it("returns null if direct linkEl was already found", () => {
    const directLink = createMockElement({});
    const linkSpan = createMockElement({
      tagName: "span",
      classes: ["cm-hmd-internal-link"],
    });

    expect(findEditorLinkElement(linkSpan, directLink)).toBeNull();
  });

  it("finds span.cm-link inside .cm-underline for Markdown links", () => {
    const linkSpan = createMockElement({
      tagName: "span",
      classes: ["cm-link"],
    });
    createMockElement({
      tagName: "span",
      classes: ["cm-underline"],
      children: [linkSpan],
    });

    expect(findEditorLinkElement(linkSpan, null)).toBe(linkSpan);
  });

  it("returns null if clicked outside .cm-underline", () => {
    const linkSpan = createMockElement({
      tagName: "span",
      classes: ["cm-hmd-internal-link"],
    });

    expect(findEditorLinkElement(linkSpan, null)).toBeNull();
  });
});
