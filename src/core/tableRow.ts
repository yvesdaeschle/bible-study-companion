/**
 * Does a position in Markdown stand in a table row? There the pipe inside a link
 * has to be written `\|`: unescaped it ends the cell, the link breaks in two and
 * every later cell of the row moves out of the table.
 */

/** `|---|:--|`, or `--- | ---` without outer pipes. A rule (`---`) has no pipe and is no such row. */
const DELIMITER = /^[ \t>]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

/** How far a row without an outer pipe looks for its delimiter row; a longer line is no table row. */
const ROWS_LOOKED_AT = 50;
const LONGEST_ROW = 4000;

function isDelimiter(line: string): boolean {
  return line.includes("|") && DELIMITER.test(line);
}

export function isTableRow(text: string, offset: number): boolean {
  const lineStart = offset <= 0 ? 0 : text.lastIndexOf("\n", offset - 1) + 1;
  if (/^[ \t>]*\|/.test(text.slice(lineStart, offset))) return true;

  // A table may leave out the outer pipes: `[[a]] | b`. Then the delimiter row decides.
  const newline = text.indexOf("\n", offset);
  const lineEnd = newline === -1 ? text.length : newline;
  if (lineEnd - lineStart > LONGEST_ROW) return false;
  const line = text.slice(lineStart, lineEnd).replace(/\r$/, "");
  if (!line.replace(/\[\[[^\]\n]*\]\]/g, "").includes("|")) return false;

  // The header row: the delimiter comes next.
  if (newline !== -1) {
    const next = text.indexOf("\n", newline + 1);
    if (isDelimiter(text.slice(newline + 1, next === -1 ? text.length : next).replace(/\r$/, ""))) return true;
  }
  let end = lineStart - 1;
  for (let row = 0; row < ROWS_LOOKED_AT && end > 0; row++) {
    const start = text.lastIndexOf("\n", end - 1) + 1;
    const above = text.slice(start, end).replace(/\r$/, "");
    if (above.trim() === "") return false;
    if (isDelimiter(above)) return true;
    end = start - 1;
  }
  return false;
}
