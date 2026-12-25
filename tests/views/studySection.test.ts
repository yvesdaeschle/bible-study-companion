import { describe, it, expect } from "vitest";
import { section, setSectionCollapsed } from "../../src/views/studySection";
import { El } from "../__tests__/support/fakedom";

/** The button sits inside a heading (role="heading", level 3). */
const heading = (parent: El) => parent.children[0].children[0];
const head = (parent: El) => heading(parent).children[0];
const area = (parent: El) => parent.children[0];

describe("section", () => {
  it("starts open by default and shows caption and count", () => {
    const parent = new El();
    section(parent as unknown as HTMLElement, "Notizen zum Vers", 2);
    expect(area(parent).hasClass("is-collapsed")).toBe(false);
    expect(head(parent).getAttribute("aria-expanded")).toBe("true");
    expect(parent.textContent).toContain("Notizen zum Vers");
    expect(parent.textContent).toContain("2");
    expect(heading(parent).getAttribute("role")).toBe("heading");
    expect(heading(parent).getAttribute("aria-level")).toBe("3");
    expect(head(parent).tag).toBe("button");
  });

  it("toggles collapsed state on click and updates aria-expanded", async () => {
    const parent = new El();
    section(parent as unknown as HTMLElement, "Notizen zum Vers", 1);

    expect(area(parent).hasClass("is-collapsed")).toBe(false);
    expect(head(parent).getAttribute("aria-expanded")).toBe("true");

    await head(parent).click();
    expect(area(parent).hasClass("is-collapsed")).toBe(true);
    expect(head(parent).getAttribute("aria-expanded")).toBe("false");

    await head(parent).click();
    expect(area(parent).hasClass("is-collapsed")).toBe(false);
    expect(head(parent).getAttribute("aria-expanded")).toBe("true");
  });

  it("can be collapsed programmatically via setSectionCollapsed", () => {
    const parent = new El();
    section(parent as unknown as HTMLElement, "Notizen zum Vers", 1);

    setSectionCollapsed(area(parent) as unknown as HTMLElement, true);
    expect(area(parent).hasClass("is-collapsed")).toBe(true);
    expect(head(parent).getAttribute("aria-expanded")).toBe("false");

    setSectionCollapsed(area(parent) as unknown as HTMLElement, false);
    expect(area(parent).hasClass("is-collapsed")).toBe(false);
    expect(head(parent).getAttribute("aria-expanded")).toBe("true");
  });
});
