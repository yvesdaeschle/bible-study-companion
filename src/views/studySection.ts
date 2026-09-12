import { setIcon } from "obsidian";

/**
 * A collapsible section in the study pane.
 *
 * All four sections — notes, study notes, mentions, media — look the same and
 * behave the same. That is deliberate: someone searching while studying should
 * be able to read the number in the header without first working out which
 * kind of section is in front of them.
 *
 * Returns the *body*, not the frame — the caller hangs its cards inside and
 * does not deal with the header or the collapsing.
 */
export function section(
  parent: HTMLElement,
  beschriftung: string,
  count: number,
): HTMLElement {
  const area = parent.createDiv({ cls: "bsc-section" });
  const header = area.createEl("button", { cls: "bsc-section-head" });
  setIcon(header.createSpan({ cls: "bsc-section-chevron" }), "chevron-down");
  header.createSpan({ text: beschriftung });
  header.createSpan({ cls: "bsc-section-count", text: String(count) });

  const body = area.createDiv({ cls: "bsc-section-body" });
  header.onclick = () => area.toggleClass("is-collapsed", !area.hasClass("is-collapsed"));
  return body;
}
