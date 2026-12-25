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
export function quote(value: string): string {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\u2028\u2029]/g, (ch) =>
      `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
  return `"${escaped}"`;
}

/**
 * Removes surrounding quotes.
 *
 * The unescaping has to be exactly the inverse of `quote` — including for
 * the backslash. Leaving it standing made a path come back different from the
 * way it went in; the duplicate check then no longer matched it and the same
 * file landed in the index a second time.
 */
export function strip(value: string): string {
  const trimmed = value.trim();
  const double = trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length > 1;
  const single = trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length > 1;
  if (!double && !single) return trimmed;

  if (single) {
    for (let i = 1; i < trimmed.length; i++) {
      if (trimmed[i] !== "'") continue;
      if (trimmed[i + 1] === "'") {
        i++;
        continue;
      }
      if (i !== trimmed.length - 1) return trimmed;
    }
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }

  for (let i = 1; i < trimmed.length; i++) {
    if (trimmed[i] === "\\") {
      i++;
      continue;
    }
    if (trimmed[i] === '"' && i !== trimmed.length - 1) return trimmed;
  }

  return trimmed.slice(1, -1).replace(/\\(u[0-9a-fA-F]{4}|["\\rnt])/g, (_whole, token: string) => {
    if (token === "r") return "\r";
    if (token === "n") return "\n";
    if (token === "t") return "\t";
    if (token.startsWith("u")) return String.fromCharCode(parseInt(token.slice(1), 16));
    return token;
  });
}
