import { describe, expect, it } from "vitest";
import { parseJumpInput } from "../../src/core/jumpInput";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

const book = (name: string) => BIBLE_BOOKS.find((b) => b.name === name)!;
const psalm = book("Psalm");

/** "Book chapter:verse" for a compact comparison. */
function read(input: string, current = psalm): string {
  const result = parseJumpInput(input, current);
  if (!result.ref) return `— ${result.problem ?? ""}`.trim();
  const { ref } = result;
  return `${ref.book.name} ${ref.chapter}${ref.startVerse ? `:${ref.startVerse}` : ""}`;
}

describe("parseJumpInput — what a reader types into „Springen“", () => {
  it("reads every ordinary reference as the strict parser does", () => {
    expect(read("1Mo 1:1")).toBe("1. Mose 1:1");
    expect(read("Joh 3")).toBe("Johannes 3");
    expect(read("Jud 5")).toBe("Judas 1:5");
  });

  it("opens a book named on its own at its first chapter", () => {
    expect(read("Judas")).toBe("Judas 1");
    expect(read("Obadja")).toBe("Obadja 1");
    expect(read("Jakobus")).toBe("Jakobus 1");
    expect(read("offenb")).toBe("Offenbarung 1");
  });

  it("forgives one slip in the book's name", () => {
    expect(read("Johanes 3:16")).toBe("Johannes 3:16");
    expect(read("Jhoannes 3")).toBe("Johannes 3");
    expect(read("Matthaüs 5")).toBe("Matthäus 5");
    expect(read("Philiper 4:13")).toBe("Philipper 4:13");
  });

  it("does not guess at a word far from every book", () => {
    expect(read("Xylophon 3").startsWith("—")).toBe(true);
    expect(read("Hallo").startsWith("—")).toBe(true);
  });

  it("reads a bare chapter or chapter and verse in the book on screen", () => {
    expect(read("23")).toBe("Psalm 23");
    expect(read("3:16", book("Johannes"))).toBe("Johannes 3:16");
    expect(read("119,176")).toBe("Psalm 119:176");
    const judasPair = parseJumpInput("1, 2", book("Judas"));
    expect(judasPair.ref).toMatchObject({ book: { number: 65 }, chapter: 1, startVerse: 1, endVerse: 2 });
    expect(read("\u200B\uFEFF1Mo 1:1")).toBe("1. Mose 1:1");
  });

  it("explains a chapter the book does not have instead of saying nothing", () => {
    expect(read("Ps 151")).toBe("— Psalm hat 150 Kapitel.");
    expect(read("Joh 22")).toBe("— Johannes hat 21 Kapitel.");
    expect(read("200")).toBe("— Psalm hat 150 Kapitel.");
  });

  it("reads nothing out of empty input", () => {
    expect(parseJumpInput("   ", psalm).ref).toBeNull();
  });
});

describe("parseLenient — the quick-insert dialog", () => {
  it("forgives a slip but has no book on screen to read a bare number in", async () => {
    const { parseLenient } = await import("../../src/core/jumpInput");
    expect(parseLenient("Johanes 3:16").ref?.book.name).toBe("Johannes");
    expect(parseLenient("3:16").ref).toBeNull();
  });
});
