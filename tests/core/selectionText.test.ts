import { describe, it, expect } from "vitest";
import { selectionText } from "../../src/core/selectionText";

/**
 * The text a selection hands on — to a note, a quote with its source.
 *
 * A selection over two lines of a verse contains the line break the layout put
 * between them, and that break has no business in a quote or a note.
 */
describe("selectionText", () => {
  it("turns a line break with its surrounding spaces into one space", () => {
    expect(selectionText("erste Zeile \n  zweite Zeile")).toBe("erste Zeile zweite Zeile");
  });

  it("collapses several line breaks into one space", () => {
    expect(selectionText("eins\n\n\nzwei\r\n\r\ndrei")).toBe("eins zwei drei");
  });

  it("keeps single inner spaces as they are", () => {
    expect(selectionText("ein ganz normaler Satz")).toBe("ein ganz normaler Satz");
  });

  it("trims the ends, breaks included", () => {
    expect(selectionText("\n  mitten drin \n")).toBe("mitten drin");
  });

  it("leaves text without a break untouched", () => {
    expect(selectionText("Kein Umbruch, kein Problem.")).toBe("Kein Umbruch, kein Problem.");
  });

  it("gives nothing for a selection of only white space", () => {
    expect(selectionText(" \n ")).toBe("");
  });

  it("does not touch two spaces inside a line", () => {
    expect(selectionText("zwei  Leerzeichen")).toBe("zwei  Leerzeichen");
  });
});
