/**
 * Writing values as YAML.
 *
 * The plugin writes YAML by hand in two places: into the media index and into
 * the frontmatter of a new verse note. Both need the same rule, and both had
 * an incomplete version of it once — the media index left the backslash
 * standing, the verse note escaped only the quote. So it lives here, once,
 * with tests.
 */

/**
 * Puts quotes around a value and escapes whatever may not stand unescaped
 * inside it.
 *
 * Double-quoted, because that is the only YAML form in which everything can be
 * expressed: colons, quotes, backslashes and line breaks. A line break in the
 * value would otherwise end the line and take the frontmatter apart.
 */
export function zitiere(value: string): string {
  const maskiert = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t");
  return `"${maskiert}"`;
}

/**
 * Removes surrounding quotes.
 *
 * The unescaping has to be exactly the inverse of `zitiere` — including for
 * the backslash. Leaving it standing made a path come back different from the
 * way it went in; the duplicate check then no longer matched it and the same
 * file landed in the index a second time.
 */
export function strip(value: string): string {
  const trimmed = value.trim();
  const double = trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length > 1;
  const single = trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length > 1;
  if (!double && !single) return trimmed;

  const inner = trimmed.slice(1, -1);
  // Single-quoted YAML has no backslash escaping; there `''` stands for one
  // quote character.
  if (single) return inner.replace(/''/g, "'");

  return inner.replace(/\\(["\\rnt])/g, (_whole, char: string) => {
    if (char === "r") return "\r";
    if (char === "n") return "\n";
    if (char === "t") return "\t";
    return char;
  });
}
