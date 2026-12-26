import { describe, it, expect } from "vitest";
import {
  findScriptureEmbeds,
  touchesSelection,
  strictlyTouches,
  aloneOnLine,
  cardBehindSource,
  fenceToggle,
} from "../../src/core/embedScanner";

describe("findScriptureEmbeds", () => {
  it("finds a verse range", () => {
    const hits = findScriptureEmbeds("Davor\n\n![[1. Mose 49#14-15]]\n\nDanach");
    expect(hits).toHaveLength(1);
    expect(hits[0].ref.book.shortName).toBe("1Mo");
    expect(hits[0].ref.startVerse).toBe(14);
    expect(hits[0].ref.endVerse).toBe(15);
  });

  it("returns positions that enclose exactly the match", () => {
    const text = "Text ![[Matthäus 24#14]] Text";
    const [hit] = findScriptureEmbeds(text);
    expect(text.slice(hit.from, hit.to)).toBe("![[Matthäus 24#14]]");
  });

  it("recognises every spelling", () => {
    const text = "![[1Mo 49:14-15]] ![[Genesis 49#14]] ![[Off 21#3, 4]]";
    expect(findScriptureEmbeds(text)).toHaveLength(3);
  });

  it("leaves an ordinary [[…]] alone", () => {
    expect(findScriptureEmbeds("[[1. Mose 49#14]]")).toEqual([]);
  });

  it("leaves an embed with no verse to Obsidian", () => {
    expect(findScriptureEmbeds("![[1. Mose 49]]")).toEqual([]);
  });

  it("leaves images and other notes alone", () => {
    expect(findScriptureEmbeds("![[Gebiet Issachar.png|400]]")).toEqual([]);
    expect(findScriptureEmbeds("![[Meine Notiz#Abschnitt]]")).toEqual([]);
    expect(findScriptureEmbeds("![[Meine Notiz#^abc123]]")).toEqual([]);
  });

  it("finds several on one line in reading order", () => {
    const hits = findScriptureEmbeds("![[1Mo 1:1]] und ![[Off 21:3]]");
    expect(hits.map((f) => f.ref.book.shortName)).toEqual(["1Mo", "Off"]);
    expect(hits[0].from).toBeLessThan(hits[1].from);
  });

  it("does not run across line boundaries", () => {
    expect(findScriptureEmbeds("![[1. Mose 49#14\n]]")).toEqual([]);
  });

  it("copes with empty text", () => {
    expect(findScriptureEmbeds("")).toEqual([]);
  });
});

describe("touchesSelection", () => {
  it("recognises the cursor inside it", () => {
    expect(touchesSelection(10, 20, [{ from: 15, to: 15 }])).toBe(true);
  });

  it("recognises the cursor immediately before and after", () => {
    expect(touchesSelection(10, 20, [{ from: 10, to: 10 }])).toBe(true);
    expect(touchesSelection(10, 20, [{ from: 20, to: 20 }])).toBe(true);
  });

  it("counts a cursor further away as untouched", () => {
    expect(touchesSelection(10, 20, [{ from: 30, to: 30 }])).toBe(false);
    expect(touchesSelection(10, 20, [{ from: 0, to: 5 }])).toBe(false);
  });

  it("recognises a selection spanning the range", () => {
    expect(touchesSelection(10, 20, [{ from: 0, to: 100 }])).toBe(true);
  });

  it("checks every selection", () => {
    expect(touchesSelection(10, 20, [{ from: 0, to: 1 }, { from: 12, to: 12 }])).toBe(true);
  });

  it("returns false with no selection", () => {
    expect(touchesSelection(10, 20, [])).toBe(false);
  });
});

describe("strictlyTouches", () => {
  it("recognises the cursor inside it", () => {
    expect(strictlyTouches(10, 20, [{ from: 15, to: 15 }])).toBe(true);
  });

  it("recognises the cursor exactly at the boundary", () => {
    expect(strictlyTouches(10, 20, [{ from: 10, to: 10 }])).toBe(true);
    expect(strictlyTouches(10, 20, [{ from: 20, to: 20 }])).toBe(true);
  });

  it("does not count touchesSelection's ±1 padding zone as touching", () => {
    expect(strictlyTouches(10, 20, [{ from: 9, to: 9 }])).toBe(false);
    expect(strictlyTouches(10, 20, [{ from: 21, to: 21 }])).toBe(false);
  });

  it("counts a cursor further away as untouched", () => {
    expect(strictlyTouches(10, 20, [{ from: 30, to: 30 }])).toBe(false);
    expect(strictlyTouches(10, 20, [{ from: 0, to: 5 }])).toBe(false);
  });

  it("recognises a selection spanning the range", () => {
    expect(strictlyTouches(10, 20, [{ from: 0, to: 100 }])).toBe(true);
  });

  it("returns false with no selection", () => {
    expect(strictlyTouches(10, 20, [])).toBe(false);
  });
});

describe("aloneOnLine", () => {
  const nur = (line: string) => {
    const hits = findScriptureEmbeds(line);
    return hits.map((f) => aloneOnLine(line, f));
  };

  it("recognises the embed as the line's only content", () => {
    expect(nur("![[1. Mose 49#14-15]]")).toEqual([true]);
  });

  it("is not troubled by whitespace before and after", () => {
    expect(nur("   ![[1. Mose 49#14-15]]  ")).toEqual([true]);
  });

  it("recognises an embed inside a paragraph", () => {
    expect(nur("Siehe ![[1. Mose 49#14-15]] dazu.")).toEqual([false]);
  });

  it("recognises text only before or only after", () => {
    expect(nur("Siehe ![[1. Mose 49#14-15]]")).toEqual([false]);
    expect(nur("![[1. Mose 49#14-15]] — dazu")).toEqual([false]);
  });

  it("applies to neither of two embeds on the same line", () => {
    expect(nur("![[1. Mose 49#14]] ![[Matthäus 24#14]]")).toEqual([false, false]);
  });
});

/**
 * Where the card goes while an embed's source is shown for editing.
 *
 * Obsidian then puts its own embed right behind the source — zero-width, at
 * the embed's end, or at the line end for an embed alone on its line. Only a
 * replacement that spans that spot hides it.
 */
describe("cardBehindSource", () => {
  const spot = (line: string, lastLine = false) => {
    const [hit] = findScriptureEmbeds(line);
    const found = cardBehindSource(line, hit, lastLine);
    return found && { ...found, text: line.slice(found.from, found.to) || "⏎" };
  };

  it("takes the line break for an embed alone on its line", () => {
    const line = "![[1. Mose 49#14-15]]";
    expect(spot(line)).toEqual({ from: line.length, to: line.length + 1, block: true, text: "⏎" });
  });

  it("takes the line break for an embed ending its line after text", () => {
    const line = "Als Einbettung: ![[1. Mose 49#14-15]]";
    expect(spot(line)).toEqual({ from: line.length, to: line.length + 1, block: true, text: "⏎" });
  });

  it("finds no spot on the very last line", () => {
    expect(spot("![[1. Mose 49#14-15]]", true)).toBeNull();
    expect(spot("Als Einbettung: ![[1. Mose 49#14-15]]", true)).toBeNull();
  });

  it("takes the character after an embed mid-sentence, inline", () => {
    const line = "Siehe ![[1. Mose 49#14-15]] dazu.";
    const end = line.indexOf("]]") + 2;
    expect(spot(line)).toEqual({ from: end, to: end + 1, block: false, text: " " });
  });

  it("still takes the character after a mid-sentence embed on the last line", () => {
    expect(spot("Siehe ![[1. Mose 49#14-15]] dazu.", true)?.text).toBe(" ");
  });

  it("takes the space right behind, not the line break, when only spaces follow", () => {
    // Obsidian's widget sits at the embed's end; a card on the line break
    // would leave it visible.
    const line = "Siehe ![[1. Mose 49#14-15]]  ";
    expect(spot(line)).toMatchObject({ block: false, text: " " });
  });

  it("covers punctuation right behind", () => {
    expect(spot("Siehe ![[1. Mose 49#14-15]]!")?.text).toBe("!");
  });

  it("takes both halves of an emoji", () => {
    expect(spot("Siehe ![[1. Mose 49#14-15]]😀 dazu.")?.text).toBe("😀");
  });

  it("finds no spot when a second embed starts right behind", () => {
    expect(spot("![[1. Mose 1#1]]![[1. Mose 1#2]]")).toBeNull();
  });
});

describe("fenceToggle", () => {
  // [line, open fence before, open fence after]
  it.each([
    ["opens on three backticks", "```", null, "```"],
    ["opens with an info string too", "```markdown", null, "```"],
    ["closes with the same character", "```", "```", null],
    ["closes with a longer fence too", "`````", "```", null],
    ["does not close with a shorter one", "```", "`````", "`````"],
    ["does not close with the other character", "~~~", "```", "```"],
    ["does not close when something else is on the line", "``` und mehr", "```", "```"],
    ["leaves the state unchanged for ordinary lines (open)", "![[1. Mose 49#14-15]]", "```", "```"],
    ["leaves the state unchanged for ordinary lines (closed)", "![[1. Mose 49#14-15]]", null, null],
    ["allows up to three spaces of indentation", "   ```", null, "```"],
    ["takes four spaces for code, not a fence", "    ```", null, null],
    ["takes a backtick info string containing a backtick for no fence", "``` `nein`", null, null],
    ["does not let a list prefix close an open fence", "- ```", "```", "```"],
  ] as const)("%s", (_name, line, before, after) => {
    expect(fenceToggle(line, before)).toBe(after);
  });

  it("handles pathological blockquote nesting in linear time (no ReDoS)", () => {
    const start = performance.now();
    expect(fenceToggle(">".repeat(35) + "a", null)).toBeNull();
    expect(performance.now() - start).toBeLessThan(50);
  });
});

describe("findScriptureEmbeds — code spans on the line", () => {
  it("skips what sits between backticks", () => {
    expect(findScriptureEmbeds("Syntax: `![[1. Mose 49#14-15]]`")).toEqual([]);
  });

  it("finds what sits beside it", () => {
    const hits = findScriptureEmbeds("`![[Ob#3]]` aber ![[1. Mose 49#14-15]] schon");
    expect(hits).toHaveLength(1);
    expect(hits[0].target).toBe("1. Mose 49#14-15");
  });

  it("needs a counterpart — a single backtick is no span", () => {
    expect(findScriptureEmbeds("` ![[1. Mose 49#14-15]]")).toHaveLength(1);
  });

  it("respects the length of the backtick run", () => {
    expect(findScriptureEmbeds("``![[1. Mose 49#14-15]]``")).toEqual([]);
    expect(findScriptureEmbeds("``![[1. Mose 49#14-15]]`")).toHaveLength(1);
  });
});
