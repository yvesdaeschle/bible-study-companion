import { describe, it, expect } from "vitest";
import { drawViewHeader } from "../../src/views/viewHeader";
import { El } from "../__tests__/support/fakedom";

/**
 * The header the study pane and the references view share: icon, small-caps
 * kicker, title. The common look lives under common class names; each view keeps
 * its own class on the same element for what differs (the box around it).
 */

const own = { root: "bsc-x-head", icon: "bsc-x-icon", labels: "bsc-x-labels", kicker: "bsc-x-kicker", title: "bsc-x-title" };
const has = (el: El, cls: string) => el.cls.split(/\s+/).includes(cls);

describe("drawViewHeader", () => {
  it("builds icon, kicker and title under the common classes, with the view's own on the same elements", () => {
    const parent = new El();
    const { header, titleEl } = drawViewHeader(parent as unknown as HTMLElement, {
      icon: "gem",
      kicker: "Persönliches Studium",
      title: "1. Mose 49:14",
      classes: own,
    }) as unknown as { header: El; titleEl: El };

    expect(has(header, "bsc-view-head") && has(header, "bsc-x-head")).toBe(true);
    const [icon, labels] = header.children;
    expect(has(icon, "bsc-view-head-icon") && has(icon, "bsc-x-icon")).toBe(true);
    expect(has(labels, "bsc-view-head-labels") && has(labels, "bsc-x-labels")).toBe(true);
    const [kicker, title] = labels.children;
    expect(has(kicker, "bsc-view-head-kicker") && has(kicker, "bsc-x-kicker")).toBe(true);
    expect(kicker.text).toBe("Persönliches Studium");
    expect(has(title, "bsc-view-head-title") && has(title, "bsc-x-title")).toBe(true);
    expect(title.text).toBe("1. Mose 49:14");
    expect(titleEl).toBe(title);
  });

  it("puts a tooltip on the title only when it is given", () => {
    const draw = (tooltip?: string) => {
      const { titleEl } = drawViewHeader(new El() as unknown as HTMLElement, {
        icon: "gem",
        kicker: "k",
        title: "t",
        tooltip,
        classes: own,
      }) as unknown as { titleEl: El };
      return titleEl.getAttribute("title");
    };
    expect(draw("Notes/Eine Notiz.md")).toBe("Notes/Eine Notiz.md");
    expect(draw()).toBeNull();
  });
});
