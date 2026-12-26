/**
 * The wiki link a position in a line of Markdown belongs to.
 *
 * In reading mode a clicked link is an `<a>` that carries its target in
 * `data-href`. The live-preview editor draws no such element: what is visible
 * is a `span.cm-hmd-internal-link` holding the display text — for
 * `[[Matthäus 24#14|Mt 24:14]]` only „Mt 24:14“, the target is hidden. The
 * target therefore has to be read back from the source line, at the position
 * the editor reports for that span.
 *
 * Returns the link target without its display text, or `null` when the
 * position lies in no wiki link. Embeds (`![[…]]`) count as none: in live
 * preview they are drawn as cards, and a click on a card is not a link click.
 */
export function wikiLinkTargetAt(lineText: string, offset: number): string | null {
  // 1. Wikilinks: [[target]] and [[target|alias]]
  const wikiPattern = /!?\[\[([^[\]\n]+?)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = wikiPattern.exec(lineText)) !== null) {
    const from = match.index;
    const to = from + match[0].length;
    if (offset >= from && offset < to) {
      if (match[0].startsWith("!")) return null;
      /*
       * Inside a table the pipe before the display text is escaped as `\|`,
       * otherwise it would end the cell. The backslash belongs to the table,
       * not to the target.
       */
      const target = match[1].split(/\\?\|/)[0].trim();
      return target === "" ? null : target;
    }
  }

  // 2. Markdown links: [alias](target)
  const mdPattern = /!?\[([^[\]\n]+?)\]\(([^)\n]+?)\)/g;
  while ((match = mdPattern.exec(lineText)) !== null) {
    const from = match.index;
    const to = from + match[0].length;
    if (offset >= from && offset < to) {
      if (match[0].startsWith("!")) return null;
      let target = match[2].trim();
      target = target.replace(/\s+["'][^"']*["']$/, "").trim();
      if (target.startsWith("<") && target.endsWith(">")) target = target.slice(1, -1).trim();
      try {
        target = decodeURIComponent(target);
      } catch {
        // ignore malformed encoding
      }
      return target === "" ? null : target;
    }
  }

  return null;
}
