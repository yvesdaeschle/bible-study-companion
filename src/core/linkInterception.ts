/**
 * Pure decision functions for link element detection, target extraction,
 * and click interception across Obsidian note views and properties.
 *
 * Adheres to Constitution Principle I (no Obsidian imports, pure logic only)
 * and Principle II (decisions get tested).
 */

interface ClickModifiers {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  button: number;
}

/**
 * Checks whether a click event qualifies for link interception.
 *
 * Modifier keys (Ctrl/Cmd for new tab, Alt for new window, Shift for split)
 * and secondary buttons belong to Obsidian's default window management.
 */
export function shouldInterceptClick(
  event: ClickModifiers,
  openLinksInBibleView: boolean,
): boolean {
  if (!openLinksInBibleView) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  if (event.button !== 0) return false;
  return true;
}

/**
 * Selectors for elements representing internal links:
 * - `a.internal-link`: reading view, hover popovers, backlinks, search
 * - `a.cm-underline[data-href]`: live preview editor underline when anchor present
 * - `.metadata-link-inner[data-href]`: Obsidian native properties / frontmatter
 * - `.metadata-link [data-href]`: child within properties link container
 * - `[data-href].internal-link`: generic internal link element with data-href
 * - `.internal-link[data-href]`, `.internal-link[href]`: standard internal links
 */
const INTERNAL_LINK_SELECTOR = [
  "a.internal-link",
  "a.cm-underline[data-href]",
  ".metadata-link-inner[data-href]",
  ".metadata-link [data-href]",
  ".internal-link[data-href]",
  ".internal-link[href]",
].join(", ");

/**
 * Finds the nearest link element containing the clicked target in reading view
 * or frontmatter properties. Returns null if the target is not part of an internal link.
 */
export function findLinkElement(target: Element | null): HTMLElement | null {
  if (!target || typeof target.closest !== "function") return null;

  const directLink = target.closest<HTMLElement>(INTERNAL_LINK_SELECTOR);
  if (directLink) return directLink;

  // In Obsidian properties, a click inside a property value may hit a child of a metadata link.
  const metadataProperty = target.closest(".metadata-property-value");
  if (metadataProperty) {
    const closestDataHref = target.closest<HTMLElement>(".metadata-link-inner[data-href], [data-href]");
    if (closestDataHref && metadataProperty.contains(closestDataHref)) return closestDataHref;
    const inner = metadataProperty.querySelector<HTMLElement>(".metadata-link-inner[data-href], [data-href]");
    if (inner && (inner === target || inner.contains(target))) return inner;
  }

  return null;
}

/**
 * Detects whether the clicked element is inside a Live Preview editor link.
 *
 * In Live Preview, the editor renders no `<a>` tag and no `data-href`.
 * Instead, CodeMirror renders a `span.cm-hmd-internal-link` wrapped in `.cm-underline`.
 */
export function findEditorLinkElement(
  target: Element | null,
  linkEl: HTMLElement | null,
): HTMLElement | null {
  if (linkEl || !target || typeof target.closest !== "function") return null;
  if (!target.closest(".cm-underline")) return null;
  return target.closest<HTMLElement>(".cm-hmd-internal-link, .cm-link, .cm-underline");
}

/**
 * Extracts the target link path from a link element.
 * Prioritizes `data-href`, falling back to `href`.
 */
export function extractLinkTarget(linkEl: HTMLElement): string | null {
  const dataHref = linkEl.getAttribute("data-href");
  if (dataHref && dataHref.trim()) return dataHref.trim();

  const href = linkEl.getAttribute("href");
  if (href && href.trim()) return href.trim();

  return null;
}
