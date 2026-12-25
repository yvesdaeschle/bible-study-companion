import { describe, expect, it } from "vitest";
import { readMediaAttachments, rewriteMediaPaths } from "../../src/core/mediaIndex";
import { load as yamlLoad } from "js-yaml";

/**
 * How entries in the media index follow a renamed or moved file.
 * Paths are invented.
 */

describe("rewriteMediaPaths", () => {
  const INDEX = [
    "---",
    "# eigener Kommentar",
    "media_attachments:",
    '  "1Mo 1:1":',
    '    - file: "_System/Bibel/Karte.png"',
    '      title: "Karte"',
    "  Joh 3:16:",
    "    - file: _System/Bibel/Liste.pdf",
    "    - file: '_System/Anhänge/Foto.jpg'",
    "eigenes_feld: 1",
    "---",
    "",
    "# Medien zur Bibel",
    "Text mit _System/Bibel/Karte.png bleibt.",
    "",
  ].join("\n");
  const moves = new Map([
    ["_System/Bibel/Karte.png", "_System/Medien/Karte.png"],
    ["_System/Bibel/Liste.pdf", "_System/Medien/Liste (2).pdf"],
  ]);

  it("rewrites the short forms the reader accepts too: a bare list item, a key with a path, a bare name", () => {
    const short = [
      "---",
      "media_attachments:",
      '  "1Mo 1:1":',
      '    - "_System/Bibel/Karte.png"',
      '  "1Mo 1:2": _System/Bibel/Liste.pdf',
      '  "1Mo 1:3":',
      "    - file: Liste.pdf",
      '  "1Mo 1:4": "_System/Anhänge/Foto.jpg"',
      "---",
      "",
    ].join("\n");
    const { text, rewritten } = rewriteMediaPaths(short, moves);
    expect(rewritten).toBe(3);
    const read = readMediaAttachments(yamlLoad(text.split("---")[1]));
    expect(read.get("1Mo 1:1")).toEqual([{ file: "_System/Medien/Karte.png" }]);
    expect(read.get("1Mo 1:2")).toEqual([{ file: "_System/Medien/Liste (2).pdf" }]);
    // The bare name meant the moved file; its new name differs, so it gets the full path.
    expect(read.get("1Mo 1:3")).toEqual([{ file: "_System/Medien/Liste (2).pdf" }]);
    expect(read.get("1Mo 1:4")).toEqual([{ file: "_System/Anhänge/Foto.jpg" }]);
  });

  it("rewrites exactly the entries of moved files and nothing else", () => {
    const { text, rewritten } = rewriteMediaPaths(INDEX, moves);
    expect(rewritten).toBe(2);
    expect(text).toContain('    - file: "_System/Medien/Karte.png"');
    expect(text).toContain('    - file: "_System/Medien/Liste (2).pdf"');
    expect(text).toContain("    - file: '_System/Anhänge/Foto.jpg'");
    expect(text).toContain("# eigener Kommentar");
    expect(text).toContain("Text mit _System/Bibel/Karte.png bleibt.");
    const yaml = yamlLoad(text.split("---")[1]) as Record<string, unknown>;
    const entries = readMediaAttachments(yaml);
    expect([...entries.values()].flat().map((e) => e.file).sort()).toEqual([
      "_System/Anhänge/Foto.jpg",
      "_System/Medien/Karte.png",
      "_System/Medien/Liste (2).pdf",
    ]);
    expect(yaml.eigenes_feld).toBe(1);
  });

  it("changes nothing a second time", () => {
    const once = rewriteMediaPaths(INDEX, moves).text;
    expect(rewriteMediaPaths(once, moves)).toEqual({ text: once, rewritten: 0 });
  });

  it("keeps CRLF line endings", () => {
    const crlf = INDEX.replace(/\n/g, "\r\n");
    const { text } = rewriteMediaPaths(crlf, moves);
    expect(text).toContain('    - file: "_System/Medien/Karte.png"\r\n');
    expect(text.replace(/\r\n/g, "")).not.toContain("\n");
  });
});
