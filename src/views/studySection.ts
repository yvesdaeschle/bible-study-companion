import { setIcon } from "obsidian";

/**
 * A collapsible section in the study pane.
 *
 * All personal study sections — notes, mentions, media — look the same and
 * behave the same.
 *
 * Returns the *body*, not the frame — the caller hangs its cards inside and
 * does not deal with the header or the collapsing.
 */
export function section(
  parent: HTMLElement,
  caption: string,
  count: number,
  initiallyCollapsed = false,
  onToggle?: (collapsed: boolean) => void,
  /** One quiet line under the header: what the section answers. */
  hint?: string,
): HTMLElement {
  const area = parent.createDiv({ cls: "bsc-section" });

  // The button inside a heading, as the disclosure pattern has it: a screen
  // reader can jump from section to section (critique 5.5/5.6).
  const level = area.createDiv({ cls: "bsc-section-level", attr: { role: "heading", "aria-level": "3" } });
  const header = level.createEl("button", { cls: "bsc-section-head" });
  header.setAttribute("aria-expanded", String(!initiallyCollapsed));
  setIcon(header.createSpan({ cls: "bsc-section-chevron" }), "chevron-down");
  header.createSpan({ text: caption });
  header.createSpan({ cls: "bsc-section-count", text: String(count) });

  const body = area.createDiv({ cls: "bsc-section-body" });
  if (hint) body.createDiv({ cls: "bsc-section-hint", text: hint });
  if (initiallyCollapsed) {
    area.addClass("is-collapsed");
  }
  header.onclick = () => {
    const isNowCollapsed = !area.hasClass("is-collapsed");
    setSectionCollapsed(area, isNowCollapsed);
    onToggle?.(isNowCollapsed);
  };
  return body;
}

/**
 * Opens or closes a section frame that `section()` built.
 */
export function setSectionCollapsed(area: HTMLElement, collapsed: boolean): void {
  area.toggleClass("is-collapsed", collapsed);
  area.querySelector(".bsc-section-head")?.setAttribute("aria-expanded", String(!collapsed));
}
