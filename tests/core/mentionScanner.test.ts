import { describe, it, expect } from "vitest";
import {
  findMentions,
  linkTarget,
  mentionKeys,
  verseKey,
} from "../../src/core/mentionScanner";
import { spanCoversVerse } from "../__tests__/support/spanCoversVerse";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { bestOf } from "../__tests__/support/timing";

const book = (nr: number) => BIBLE_BOOKS[nr - 1];

describe("wiki links", () => {
  it("finds the vault's main convention", () => {
    const [match] = findMentions("Wie in [[1. Mose 49#14]] zu lesen ist.");
    expect(match.book.number).toBe(1);
    expect(match.chapter).toBe(49);
    expect(match.startVerse).toBe(14);
    expect(match.endVerse).toBe(14);
    expect(match.form).toBe("wikilink");
  });

  it("finds links with an alias", () => {
    const [match] = findMentions("siehe [[Richter 5#15|15]]");
    expect(match.book.number).toBe(7);
    expect(match.startVerse).toBe(15);
  });

  it("uses a matching alias to recognize a range beyond the target verse", () => {
    const [match] = findMentions("[[1. Mose 32#24|1. Mose 32:24-30]]");
    expect(match.book.number).toBe(1);
    expect(match.chapter).toBe(32);
    expect(match.startVerse).toBe(24);
    expect(match.endVerse).toBe(30);
  });

  it("reads a comma alias as two verses only when they follow each other, as in running text", () => {
    const [pair] = findMentions("[[Johannes 3#16|Joh 3:16, 17]]");
    expect([pair.startVerse, pair.endVerse]).toEqual([16, 17]);
    // „16, 18“ lists two verses; 17 is not mentioned.
    const [list] = findMentions("[[Johannes 3#16|Joh 3:16, 18]]");
    expect([list.startVerse, list.endVerse]).toEqual([16, 16]);
  });

  it("does not let an alias from a different passage override the target", () => {
    const [match] = findMentions("[[1. Mose 32#24|1. Mose 32:25-30]]");
    expect(match.startVerse).toBe(24);
    expect(match.endVerse).toBe(24);
  });

  it("finds ranges", () => {
    const [match] = findMentions("[[1. Mose 49#14-15]]");
    expect(match.startVerse).toBe(14);
    expect(match.endVerse).toBe(15);
  });

  it("finds links using short names", () => {
    const [match] = findMentions("[[1Mo 49:14]]");
    expect(match.book.number).toBe(1);
    expect(match.startVerse).toBe(14);
  });

  it("skips chapter links with no verse", () => {
    // "[[1. Mose 49]]" names a chapter; otherwise it would appear on every verse.
    expect(findMentions("[[1. Mose 49]] und [[1. Mose]]")).toEqual([]);
  });

  it("skips links to ordinary notes", () => {
    expect(findMentions("[[Issachar war bereit]] und [[Sterbebettprophezeiung]]")).toEqual([]);
  });

  it("finds several links on one line", () => {
    const match = findMentions("[[2. Samuel 2#4]] und [[1. Chronika 12#32]]");
    expect(match).toHaveLength(2);
    expect(match[0].book.number).toBe(10);
    expect(match[1].book.number).toBe(13);
  });

  it("finds standard Markdown links [alias](target)", () => {
    const matches = findMentions("Siehe [Mt 5:1-3](Matthäus 5#1-3) im Text.");
    expect(matches).toHaveLength(1);
    expect(matches[0].book.number).toBe(40);
    expect(matches[0].startVerse).toBe(1);
    expect(matches[0].endVerse).toBe(3);
    expect(matches[0].matchText).toBe("[Mt 5:1-3](Matthäus 5#1-3)");
    expect(matches[0].form).toBe("markdown");
  });

  it("uses a Markdown alias range when the target links only to its first verse", () => {
    const [match] = findMentions("[1. Mose 32:24-30](1. Mose 32#24)");
    expect(match.book.number).toBe(1);
    expect(match.chapter).toBe(32);
    expect(match.startVerse).toBe(24);
    expect(match.endVerse).toBe(30);
    expect(match.form).toBe("markdown");
  });

  it("finds standard Markdown links with optional title attribute", () => {
    const matches = findMentions('Siehe [Mt 5:1-3](Matthäus 5#1-3 "Bergpredigt") im Text.');
    expect(matches).toHaveLength(1);
    expect(matches[0].book.number).toBe(40);
    expect(matches[0].startVerse).toBe(1);
    expect(matches[0].endVerse).toBe(3);
    expect(matches[0].matchText).toBe('[Mt 5:1-3](Matthäus 5#1-3 "Bergpredigt")');
    expect(matches[0].form).toBe("markdown");
  });
});

describe("running text", () => {
  it("finds short names with a colon", () => {
    const [match] = findMentions("Vergleiche 1Mo 49:14 dazu.");
    expect(match.book.number).toBe(1);
    expect(match.startVerse).toBe(14);
    expect(match.form).toBe("plain");
  });

  it("finds full names", () => {
    const [match] = findMentions("In 1. Mose 49:14 steht es.");
    expect(match.book.number).toBe(1);
    expect(match.matchText).toContain("1. Mose 49:14");
  });

  it("finds ranges", () => {
    const [match] = findMentions("1Mo 49:14-15 zeigt es.");
    expect(match.endVerse).toBe(15);
  });

  it("finds the German comma form", () => {
    const [match] = findMentions("Siehe 1. Mose 49,14 dazu.");
    expect(match.startVerse).toBe(14);
  });

  it("finds comma-separated verse sequences in running text", () => {
    const [match] = findMentions("Siehe 1Mo 1:1, 2 im Text.");
    expect(match).toBeDefined();
    expect(match.book.number).toBe(1);
    expect(match.chapter).toBe(1);
    expect(match.startVerse).toBe(1);
    expect(match.endVerse).toBe(2);
    expect(match.form).toBe("plain");
  });

  it("finds full book names with comma-separated verse sequences", () => {
    const [match] = findMentions("Offenbarung 21:3, 4 gibt Hoffnung.");
    expect(match).toBeDefined();
    expect(match.book.number).toBe(66);
    expect(match.chapter).toBe(21);
    expect(match.startVerse).toBe(3);
    expect(match.endVerse).toBe(4);
    expect(match.form).toBe("plain");
  });

  it("skips book names with no reference", () => {
    expect(findMentions("Das Buch 1. Mose erzählt viel.")).toEqual([]);
    expect(findMentions("Matthäus schrieb sein Evangelium.")).toEqual([]);
  });

  it("does not mistake clock times and numbers for references", () => {
    expect(findMentions("Um 14:30 Uhr, Verhältnis 3:1, Seite 22:5.")).toEqual([]);
  });

  it("does not count a reference inside a wiki link twice", () => {
    // The running-text expression must not reach into the link.
    const match = findMentions("[[1. Mose 49#14]]");
    expect(match).toHaveLength(1);
    expect(match[0].form).toBe("wikilink");
  });
});

describe("line numbers and order", () => {
  const DOKUMENT = `Erste Zeile ohne Stelle.

Hier steht [[1. Mose 49#14]] mitten im Text.

Und weiter unten noch 1Mo 49:15 als Fliesstext.
`;

  it("reports the right line", () => {
    const match = findMentions(DOKUMENT);
    expect(match[0].line).toBe(3);
    expect(match[1].line).toBe(5);
  });

  it("returns them in reading order", () => {
    const match = findMentions(DOKUMENT);
    expect(match.map((t) => t.offset)).toEqual([...match.map((t) => t.offset)].sort((a, b) => a - b));
  });

  it("points at the match with offset", () => {
    for (const match of findMentions(DOKUMENT)) {
      expect(DOKUMENT.slice(match.offset, match.offset + match.matchText.length)).toBe(
        match.matchText,
      );
    }
  });
});

describe("mapping to a verse", () => {
  const [area] = findMentions("[[1. Mose 49#14-15]]");

  it("covers every verse of the range", () => {
    expect(spanCoversVerse(area, book(1), 49, 14)).toBe(true);
    expect(spanCoversVerse(area, book(1), 49, 15)).toBe(true);
  });

  it("does not cover the verses beside it", () => {
    expect(spanCoversVerse(area, book(1), 49, 13)).toBe(false);
    expect(spanCoversVerse(area, book(1), 49, 16)).toBe(false);
  });

  it("tells chapter and book apart", () => {
    expect(spanCoversVerse(area, book(1), 48, 14)).toBe(false);
    expect(spanCoversVerse(area, book(2), 49, 14)).toBe(false);
  });

  it("produces a key for every covered verse", () => {
    expect(mentionKeys(area)).toEqual(["1. Mose 49:14", "1. Mose 49:15"]);
  });

  it("builds keys consistently", () => {
    expect(verseKey(book(40), 24, 14)).toBe("Matthäus 24:14");
  });
});

describe("snippets from the real vault", () => {
  it("finds the references from „Issachar war bereit…“", () => {
    const text =
      'Issachar, der sechste Sohn Jakobs, wird in der [[Testnotiz]] ^[Beispiel] mit "einem kurzen Zitat" ([[1. Mose 49#14]]) erwähnt.';
    const match = findMentions(text);
    expect(match).toHaveLength(1);
    expect(match[0].startVerse).toBe(14);
  });

  it("finds the references from „Der Stamm Issachar…“", () => {
    const text =
      "David von den älteren Männern von Juda zum König gesalbt ([[2. Samuel 2#4]]). Zur selben Zeit wurde Isch-Boscheth König ([[2. Samuel 2#10]]).";
    const match = findMentions(text);
    expect(match.map((t) => t.startVerse)).toEqual([4, 10]);
  });

  it("leaves a footnote in square brackets alone", () => {
    expect(findMentions("^[um 1711 v.u.Z.]")).toEqual([]);
  });

  it("copes with an empty document", () => {
    expect(findMentions("")).toEqual([]);
  });
});

describe("hits in the frontmatter", () => {
  const note = [
    "---",
    'verse: "[[1. Mose 49#14|1Mo 49:14]]"',
    'siehe: "[[Matthäus 24#14]]"',
    "---",
    "",
    "Im Rumpf steht 1. Mose 49:15.",
    "",
  ].join("\n");

  it("finds them by default", () => {
    const all = findMentions(note);
    expect(all.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "1Mo 49:14",
      "Mt 24:14",
      "1Mo 49:15",
    ]);
  });

  it("skips them with skipFrontmatter", () => {
    const bodyOnly = findMentions(note, { skipFrontmatter: true });
    expect(bodyOnly.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "1Mo 49:15",
    ]);
  });

  it("keeps the positions absolute so the snippet is right", () => {
    const [match] = findMentions(note, { skipFrontmatter: true });
    expect(note.slice(match.offset, match.offset + match.matchText.length)).toBe(
      match.matchText,
    );
  });

  it("is not troubled by a file with no frontmatter at all", () => {
    const without = "Nur Text mit 1. Mose 49:14 darin.";
    expect(findMentions(without, { skipFrontmatter: true })).toHaveLength(1);
  });
});

describe("ambiguous short forms", () => {
  const stumm = [
    "Wir treffen uns am 3, 4 oder 5 Personen stark.",
    "Das ist mal 3, 5 so viel.",
    "Es ist da 2, 3 Wochen her.",
    "na 1, 2, 3 — los!",
    "Die Datei heisst hi 3,4.txt",
    "Termin Mi 5, 6 Uhr",
    "Ich weiss nicht, ob 2, 3 kommen.",
    "Ich hab ne 3, 4 Tage frei.",
  ];

  it.each(stumm)("hält still bei %j", (satz) => {
    expect(findMentions(satz)).toEqual([]);
  });

  it("still finds the same books with a colon", () => {
    const match = findMentions("Siehe Mi 5:6, Mal 3:10 und Da 2:44.");
    expect(match.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "Mi 5:6",
      "Mal 3:10",
      "Da 2:44",
    ]);
  });

  it("leaves written-out names with a comma alone", () => {
    const match = findMentions("Micha 5, 6 und Maleachi 3, 10 und Daniel 2, 44");
    expect(match.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "Mi 5:6",
      "Mal 3:10",
      "Da 2:44",
    ]);
  });

  it("does not interfere in wiki links — the intent is unambiguous there", () => {
    const match = findMentions("[[Mi 5#6]]");
    expect(match).toHaveLength(1);
    expect(match[0].form).toBe("wikilink");
  });
});

describe("a match stays on its line", () => {
  it("does not merge two list items into a range", () => {
    const note = "- Jes 40:8\n\n- 12 Punkte\n";
    const [match] = findMentions(note);
    expect(match.matchText).toBe("Jes 40:8");
    expect(match.startVerse).toBe(8);
    expect(match.endVerse).toBe(8);
    expect(mentionKeys(match)).toEqual(["Jesaja 40:8"]);
  });

  it("does not take the next line's bullet dash along", () => {
    const note = "\t- Jes 40:8\n\n- 2Ti 3:16, 17\n";
    const match = findMentions(note);
    expect(match.map((m) => m.matchText)).toEqual(["Jes 40:8", "2Ti 3:16, 17"]);
  });

  it("reads no non-consecutive comma range in running text", () => {
    // "Jes 40:8, 12 Punkte" does not turn into Isaiah 40:8-12.
    const [match] = findMentions("Siehe Jes 40:8, 12 Punkte dazu.");
    expect(match.startVerse).toBe(8);
    expect(match.endVerse).toBe(8);
  });

  it("still finds a range when it sits on one line", () => {
    const [match] = findMentions("Siehe Jes 40:8-11 dazu.");
    expect(match.startVerse).toBe(8);
    expect(match.endVerse).toBe(11);
  });

  it("is not fooled by a line break between book and chapter", () => {
    expect(findMentions("Jesaja\n40:8")).toEqual([]);
  });

  it("keeps the match short enough for the snippet to show it", () => {
    const note = "Absatz eins mit Jes 40:8\n\nAbsatz zwei.";
    const [match] = findMentions(note);
    expect(match.matchText).not.toContain("\n");
  });
});

/**
 * Running text with periods and non-breaking spaces.
 *
 * Typeset web text often abbreviates with a full stop — „1. Pet. 3:4“,
 * „Joh. 3:16“ — and puts a non-breaking space (U+00A0) between „1.“ and the
 * book.
 */
describe("running text with periods and non-breaking spaces", () => {
  const NBSP = " ";
  const found = (text: string) =>
    findMentions(text).map(
      (m) =>
        `${m.book.name} ${m.chapter}:${m.startVerse}` +
        (m.endVerse !== m.startVerse ? `-${m.endVerse}` : ""),
    );

  it.each([
    ["1. Pet. 3:4", "1. Petrus 3:4"],
    [`1.${NBSP}Pet. 3:4`, "1. Petrus 3:4"],
    [`1.${NBSP}Pet.${NBSP}3:4`, "1. Petrus 3:4"],
    ["1 Pet 3:4", "1. Petrus 3:4"],
    ["1Pet. 3:4", "1. Petrus 3:4"],
    ["Joh. 3:16", "Johannes 3:16"],
    ["Röm. 12:2", "Römer 12:2"],
    ["2. Tim. 3:16", "2. Timotheus 3:16"],
    ["Offb. 21:4", "Offenbarung 21:4"],
    ["Ps. 83:18", "Psalm 83:18"],
    ["Mat. 24:14", "Matthäus 24:14"],
    ["1. Mo. 3:15", "1. Mose 3:15"],
    ["5. Mo. 6:5", "5. Mose 6:5"],
    ["Hebr. 11:1", "Hebräer 11:1"],
    [`2.${NBSP}Kö. 5:3`, "2. Könige 5:3"],
    ["Jes. 40:8-11", "Jesaja 40:8-11"],
    ["Mi. 5:2", "Micha 5:2"],
  ])("finds %j", (reference, expected) => {
    expect(found(`Siehe (${reference}) dazu.`)).toEqual([expected]);
  });

  // Spellings the vault uses that the data did not list at all.
  it.each([
    ["1. Thes. 5:3", "1. Thessalonicher 5:3"],
    ["2. Petr. 3:13", "2. Petrus 3:13"],
    ["Matth. 24:14", "Matthäus 24:14"],
    ["Klag. 3:22", "Klagelieder 3:22"],
    ["Rö. 12:2", "Römer 12:2"],
    ["1. Chron. 29:11", "1. Chronika 29:11"],
    ["Philem. 1:10", "Philemon 1:10"],
    ["Esth. 4:14", "Esther 4:14"],
  ])("knows the spelling %j", (reference, expected) => {
    expect(found(`Siehe ${reference} dazu.`)).toEqual([expected]);
  });

  it("takes the number and the full stop into the match", () => {
    const text = `Wie (1.${NBSP}Pet. 3:4) zeigt.`;
    const [match] = findMentions(text);
    expect(match.matchText).toBe(`1.${NBSP}Pet. 3:4`);
    expect(text.slice(match.offset, match.offset + match.matchText.length)).toBe(match.matchText);
  });

  it("finds several on one line", () => {
    expect(found("(Spr. 3:5, 6; Jes. 9:6, 7; 1. Pet. 3:4)")).toEqual([
      "Sprüche 3:5-6",
      "Jesaja 9:6-7",
      "1. Petrus 3:4",
    ]);
  });

  /*
   * The full stop must not turn ordinary prose into a reference.
   *
   * In the real vault a stop-abbreviation followed by „chapter, verse“ was
   * never a scripture reference: „Abs. 6, 7“, „Ca. 1,5“, „Bd. 2, 197“,
   * „Vers. 8,9“ — and a German decimal comma after a sentence end looks just
   * the same. WOL itself writes the colon, so the stop form requires it.
   */
  it.each([
    "Er fuhr nach Rom. 12,5 Stunden dauerte die Reise.",
    "Siehe Joh. 3, 16 dazu.",
    "Termin Mi. 5, 6 Uhr",
    "Abs. 6, 7 und Ca. 1,5 und Bd. 2, 197",
  ])("stays quiet at %j", (sentence) => {
    expect(findMentions(sentence)).toEqual([]);
  });

  it("does not cross a line after the full stop", () => {
    expect(findMentions("Jes.\n40:8")).toEqual([]);
  });

  /*
   * Found against the real vault: three references the old expression found
   * and the new one lost. A list number in front of „Joh“ was read as the
   * book number — and 3. Johannes has no chapter 14, so nothing was left.
   */
  it("reads a list number as a list number when the book has no such chapter", () => {
    expect(found("Prioritäten setzen\n\t3. Joh 14:27\n")).toEqual(["Johannes 14:27"]);
    expect(found("kann.\n\n1. Joh 7:18\n")).toEqual(["Johannes 7:18"]);
  });

  it("keeps the book number where the reference is valid with it", () => {
    expect(found("- 1. Joh 5:4")).toEqual(["1. Johannes 5:4"]);
  });

  /*
   * Also from the vault: „Jesaja 53:5 - 700 Jahre“ with a non-breaking space
   * before the dash. The dash was taken for a range to verse 700, which does
   * not exist, and the whole reference was dropped.
   */
  it("keeps the verse when what follows the dash is no verse", () => {
    const text = `Jesaja 52 und 53; Jesaja 53:5${NBSP} - 700 Jahre vorher`;
    const [match] = findMentions(text);
    expect(found(text)).toEqual(["Jesaja 53:5"]);
    expect(match.matchText).toBe("Jesaja 53:5");
  });
});

/**
 * Standard German spellings and abbreviations for all 66 books.
 *
 * Covers full names, long dotted abbreviations and short forms so running text
 * is matched consistently.
 */
describe("standard German book spellings", () => {
  const JW_ORG: [number, string, string, string][] = [
    [1, "1. Mose", "1. Mo.", "1Mo"],
    [2, "2. Mose", "2. Mo.", "2Mo"],
    [3, "3. Mose", "3. Mo.", "3Mo"],
    [4, "4. Mose", "4. Mo.", "4Mo"],
    [5, "5. Mose", "5. Mo.", "5Mo"],
    [6, "Josua", "Jos.", "Jos"],
    [7, "Richter", "Ri.", "Ri"],
    [8, "Ruth", "Ruth", "Ru"],
    [9, "1. Samuel", "1. Sam.", "1Sa"],
    [10, "2. Samuel", "2. Sam.", "2Sa"],
    [11, "1. Könige", "1. Kö.", "1Kö"],
    [12, "2. Könige", "2. Kö.", "2Kö"],
    [13, "1. Chronika", "1. Chr.", "1Ch"],
    [14, "2. Chronika", "2. Chr.", "2Ch"],
    [15, "Esra", "Esra", "Esr"],
    [16, "Nehemia", "Neh.", "Ne"],
    [17, "Esther", "Esth.", "Est"],
    [18, "Hiob", "Hiob", "Hi"],
    [19, "Psalmen", "Ps.", "Ps"],
    [20, "Sprüche", "Spr.", "Spr"],
    [21, "Prediger", "Pred.", "Pr"],
    [22, "Hohes Lied", "Hoh.", "Hoh"],
    [23, "Jesaja", "Jes.", "Jes"],
    [24, "Jeremia", "Jer.", "Jer"],
    [25, "Klagelieder", "Klag.", "Klg"],
    [26, "Hesekiel", "Hes.", "Hes"],
    [27, "Daniel", "Dan.", "Da"],
    [28, "Hosea", "Hos.", "Hos"],
    [29, "Joel", "Joel", "Joel"],
    [30, "Amos", "Am.", "Am"],
    [31, "Obadja", "Ob.", "Ob"],
    [32, "Jona", "Jona", "Jon"],
    [33, "Micha", "Mi.", "Mi"],
    [34, "Nahum", "Nah.", "Nah"],
    [35, "Habakuk", "Hab.", "Hab"],
    [36, "Zephanja", "Zeph.", "Ze"],
    [37, "Haggai", "Hag.", "Hag"],
    [38, "Sacharja", "Sach.", "Sach"],
    [39, "Maleachi", "Mal.", "Mal"],
    [40, "Matthäus", "Mat.", "Mat"],
    [41, "Markus", "Mar.", "Mar"],
    [42, "Lukas", "Luk.", "Luk"],
    [43, "Johannes", "Joh.", "Joh"],
    [44, "Apostelgeschichte", "Apg.", "Apg"],
    [45, "Römer", "Röm.", "Rö"],
    [46, "1. Korinther", "1. Kor.", "1Ko"],
    [47, "2. Korinther", "2. Kor.", "2Ko"],
    [48, "Galater", "Gal.", "Gal"],
    [49, "Epheser", "Eph.", "Eph"],
    [50, "Philipper", "Phil.", "Php"],
    [51, "Kolosser", "Kol.", "Kol"],
    [52, "1. Thessalonicher", "1. Thes.", "1Th"],
    [53, "2. Thessalonicher", "2. Thes.", "2Th"],
    [54, "1. Timotheus", "1. Tim.", "1Ti"],
    [55, "2. Timotheus", "2. Tim.", "2Ti"],
    [56, "Titus", "Tit.", "Tit"],
    [57, "Philemon", "Philem.", "Phm"],
    [58, "Hebräer", "Heb.", "Heb"],
    [59, "Jakobus", "Jak.", "Jak"],
    [60, "1. Petrus", "1. Pet.", "1Pe"],
    [61, "2. Petrus", "2. Pet.", "2Pe"],
    [62, "1. Johannes", "1. Joh.", "1Jo"],
    [63, "2. Johannes", "2. Joh.", "2Jo"],
    [64, "3. Johannes", "3. Joh.", "3Jo"],
    [65, "Judas", "Jud.", "Jud"],
    [66, "Offenbarung", "Offb.", "Off"],
  ];

  const bookOf = (text: string) => findMentions(`Siehe ${text} dazu.`).map((m) => m.book.number);

  it("lists all 66 books", () => {
    expect(JW_ORG.map(([number]) => number)).toEqual(BIBLE_BOOKS.map((b) => b.number));
  });

  it.each(JW_ORG)("finds book %i as %j, %j and %j", (number, full, long, short) => {
    expect(bookOf(`${full} 1:1`), full).toEqual([number]);
    expect(bookOf(`${long.replace(/^(\d\.) /, "$1 ")} 1:1`), long).toEqual([number]);
    expect(bookOf(`${long} 1:1`), long).toEqual([number]);
    expect(bookOf(`${short} 1:1`), short).toEqual([number]);
  });
});

/**
 * The cost grows with the number of hits — not with its square.
 *
 * Before, every hit counted line breaks from the top, and every running-text
 * match ran over all the wiki links so far. Measured: 1000 hits 50 ms, 2000
 * 172 ms, 4000 842 ms, 8000 2757 ms. Since `indexFileInto` does not yield
 * within a file, the interface froze for exactly that long — and again after
 * every save.
 */
describe("findMentions — cost", () => {
  function largeFile(count: number): string {
    const lines: string[] = [];
    for (let i = 0; i < count; i++) {
      lines.push(`Absatz ${i}: siehe 1Mo 49:14 und [[Matthäus 24#14]] dazu.\n`);
    }
    return lines.join("\n");
  }

  /*
   * An absolute bound, not a growth ratio — and one instead of two.
   *
   * Two guards used to stand here, and with the quadratic put back in for a
   * trial neither of them held:
   *
   *   "well under a second" (< 500 ms)   passed in 267 ms. Green.
   *   "does not grow disproportionately" was green in two runs out of six.
   *
   * The second failed on the floor meant to protect it against noise:
   * `Math.max(20, small) * 12` lifts the bound to 240 ms on a fast small
   * measurement, while the healthy version needs 6–9 ms. The bound therefore
   * stood at thirty times healthy and right in the bug's spread. A guard that
   * rolls dice only reassures.
   *
   * Measured against the same file (4000 paragraphs, 8000 hits):
   *
   *     healthy             6–9 ms
   *     with the quadratic  254–491 ms
   *
   * A single run against a fixed 60 ms limit still rolled dice on CI: one
   * slow scheduler slice on the runner gave 69 ms for code that takes 14 ms
   * locally. So the measurement is the fastest of five runs — a slow slice
   * can only make a run slower, while the bug is slow in every run — against
   * a fixed limit. The same construction as the guard over `extractSnippet`,
   * which holds for the same reason.
   */
  /*
   * Only in `npm run test:perf`, which runs alone. Beside the parallel suite no
   * clock tells healthy from broken: this measured 100 ms here and 533 ms under
   * load without a line of code changing, and a ratio against a smaller file
   * swung between 35 and 103. `npm run release` runs it.
   */
  it.runIf(process.env.BSC_PERF === "1")("[perf] needs under 200 ms for 8000 hits (best of five)", { timeout: 120000 }, () => {
    findMentions(largeFile(500)); // warm up so the expression is compiled

    const text = largeFile(4000);
    let hits = 0;
    const took = bestOf(5, () => {
      hits = findMentions(text).length;
    });

    expect(hits).toBe(8000);
    expect(took, `${hits} hits in ${took.toFixed(0)} ms (best of 5)`).toBeLessThan(200);
  });
});

describe("findMentions — line numbers", () => {
  it("counts the first hit's line from 1", () => {
    expect(findMentions("1Mo 49:14 steht hier.")[0].line).toBe(1);
  });

  it("counts correctly across many lines", () => {
    const text = `${"Füllzeile\n".repeat(500)}Siehe 1Mo 49:14.`;
    expect(findMentions(text)[0].line).toBe(501);
  });

  it("gets the line right when the hit sits at the start of it", () => {
    const text = "eins\nzwei\n1Mo 49:14 am Anfang der dritten Zeile";
    expect(findMentions(text)[0].line).toBe(3);
  });

  it("counts blank lines too", () => {
    const text = "eins\n\n\nSiehe 1Mo 49:14.";
    expect(findMentions(text)[0].line).toBe(4);
  });

  it("gives every hit its own line", () => {
    const text = "[[1. Mose 49#14]]\nText\nSiehe Mt 24:14 dazu.\n\n[[Psalm 23#1]]";
    expect(findMentions(text).map((f) => f.line)).toEqual([1, 3, 5]);
  });
});

/*
 * After rendering, all that remains of `[[1. Mose 1#1-3]]` is an `<a>`.
 *
 * The study pane recognises it again by its target — exactly what Obsidian
 * writes into `data-href`.
 */
describe("linkTarget", () => {
  it("reads a wiki link's target", () => {
    expect(linkTarget("[[1. Mose 1#1-3]]")).toBe("1. Mose 1#1-3");
  });

  it("drops the display text", () => {
    expect(linkTarget("[[Richter 5#15|15]]")).toBe("Richter 5#15");
  });

  it("takes an embed too", () => {
    expect(linkTarget("![[1. Mose 1#1-3]]")).toBe("1. Mose 1#1-3");
  });

  it("returns null for a running-text reference", () => {
    expect(linkTarget("1Mo 49:14")).toBeNull();
    expect(linkTarget("Gen 1:10")).toBeNull();
  });

  it("matches what findMentions reports as the wording", () => {
    const [wiki] = findMentions("Siehe [[1. Mose 49#14|1Mo 49:14]] dazu.");
    expect(linkTarget(wiki.matchText)).toBe("1. Mose 49#14");
    const [fliess] = findMentions("Siehe 1Mo 49:14 dazu.");
    expect(linkTarget(fliess.matchText)).toBeNull();
  });

  it("extracts target from Markdown links [alias](target)", () => {
    expect(linkTarget("[Mt 5:1-3](Matthäus 5#1-3)")).toBe("Matthäus 5#1-3");
    expect(linkTarget("[Mt 5:1-3](<Matthäus 5#1-3>)")).toBe("Matthäus 5#1-3");
    expect(linkTarget("[Mt 5:1-3](Matth%C3%A4us%205%231-3)")).toBe("Matthäus 5#1-3");
    expect(linkTarget('[Mt 5:1-3](Matthäus 5#1-3 "Bergpredigt")')).toBe("Matthäus 5#1-3");
    expect(linkTarget("[Mt 5:1-3](<Matthäus 5#1-3> 'Bergpredigt')")).toBe("Matthäus 5#1-3");
  });
});

/*
 * Decomposed umlauts in running text.
 *
 * The expression runs against the raw file content, and on macOS an umlaut
 * arrives either as one character or as a letter plus a combining diaeresis,
 * depending on the source. Wiki links were never affected — they go through
 * `parseReference` and hence through `normalizeBookKey`. Running text was:
 * Matthäus, Römer, Sprüche, 1./2. Könige and Hebräer are the books concerned.
 */
describe("findMentions — both Unicode spellings", () => {
  const withUmlaut = [
    "Siehe Matthäus 24:14 dazu.",
    "Vergleiche Römer 8:28 damit.",
    "In Sprüche 4:18 steht es.",
    "Nach 1. Könige 8:27 nämlich.",
    "Wie Hebräer 11:1 sagt.",
  ];

  for (const satz of withUmlaut) {
    it(`findet „${satz.trim()}“ in beiden Formen`, () => {
      const nfc = satz.normalize("NFC");
      const nfd = satz.normalize("NFD");
      expect(nfc, "the two forms really are different").not.toBe(nfd);
      expect(findMentions(nfc), "NFC").toHaveLength(1);
      expect(findMentions(nfd), "NFD").toHaveLength(1);
    });
  }

  it("returns the same reference for both forms", () => {
    const [nfc] = findMentions("Siehe Matthäus 24:14 dazu.".normalize("NFC"));
    const [nfd] = findMentions("Siehe Matthäus 24:14 dazu.".normalize("NFD"));
    expect(nfd.book.number).toBe(nfc.book.number);
    expect(nfd.chapter).toBe(nfc.chapter);
    expect(nfd.startVerse).toBe(nfc.startVerse);
  });

  it("still points at the matched text with offset", () => {
    const text = "Siehe Matthäus 24:14 dazu.".normalize("NFD");
    const [hit] = findMentions(text);
    expect(text.slice(hit.offset, hit.offset + hit.matchText.length)).toBe(hit.matchText);
  });

  it("wiki links were never affected and still are not", () => {
    expect(findMentions("Siehe [[Matthäus 24#14]] dazu.".normalize("NFD"))).toHaveLength(1);
  });

  it("invents nothing new — books without an umlaut stay as they were", () => {
    expect(findMentions("Siehe 1. Mose 49:14 dazu.")).toHaveLength(1);
    expect(findMentions("Termin Mi 5, 6 Uhr")).toHaveLength(0);
  });
});

describe("book-less continuations in a reference list", () => {
  const NBSP = " ";
  const found = (text: string, options = {}) =>
    findMentions(text, options).map(
      (m) =>
        `${m.book.name} ${m.chapter}:${m.startVerse}` +
        (m.endVerse !== m.startVerse ? `-${m.endVerse}` : ""),
    );

  it("reads a semicolon list with one book name", () => {
    expect(found("Jesaja 1:18; 38:17")).toEqual(["Jesaja 1:18", "Jesaja 38:17"]);
  });

  it("reads a comma followed by chapter and verse", () => {
    expect(found("Jesaja 1:18, 38:17")).toEqual(["Jesaja 1:18", "Jesaja 38:17"]);
  });

  it("reads a chapter after a comma even when it looks like a verse range", () => {
    expect(found("Jes 1:18, 19:5")).toEqual(["Jesaja 1:18", "Jesaja 19:5"]);
  });

  it("reads a continuation with a verse range", () => {
    expect(found("Jes 1:18; 38:17-19")).toEqual(["Jesaja 1:18", "Jesaja 38:17-19"]);
  });

  it("accepts a non-breaking space or no space after the separator", () => {
    expect(found(`Jes 1:18;${NBSP}38:17`)).toEqual(["Jesaja 1:18", "Jesaja 38:17"]);
    expect(found("Jes 1:18;38:17")).toEqual(["Jesaja 1:18", "Jesaja 38:17"]);
  });

  it("gives every continuation its own position and matched text", () => {
    const text = "Siehe Jesaja 1:18; 38:17 und mehr.";
    const [, second] = findMentions(text);
    expect(second.matchText).toBe("38:17");
    expect(second.offset).toBe(text.indexOf("38:17"));
    expect(second.form).toBe("plain");
  });

  it("chains any number of passages", () => {
    expect(found("Jes 1:18; 38:17; 40:8")).toEqual([
      "Jesaja 1:18",
      "Jesaja 38:17",
      "Jesaja 40:8",
    ]);
  });

  it("starts a new chain at the next book name", () => {
    expect(found("Jes 1:18; 38:17; Ps 23:1; 27:1")).toEqual([
      "Jesaja 1:18",
      "Jesaja 38:17",
      "Psalm 23:1",
      "Psalm 27:1",
    ]);
  });

  it("does not cross a line", () => {
    expect(found("Jes 1:18;\n38:17")).toEqual(["Jesaja 1:18"]);
  });

  it("ends the chain at a chapter the book does not have", () => {
    expect(found("Jes 1:18; 99:1; 40:8")).toEqual(["Jesaja 1:18"]);
  });

  it("ends the chain at a bare number", () => {
    expect(found("Jes 1:18; 38")).toEqual(["Jesaja 1:18"]);
  });

  it("leaves the bare-number verse list as it was", () => {
    expect(found("Jes 1:18, 20")).toEqual(["Jesaja 1:18"]);
    expect(found("2Ti 3:16, 17 und 18")).toEqual(["2. Timotheus 3:16-17"]);
  });

  it("carries on past a bare-number verse", () => {
    expect(found("Jes 1:18, 20; 38:17")).toEqual(["Jesaja 1:18", "Jesaja 38:17"]);
    expect(found("Ps 23:1, 4; 27:1")).toEqual(["Psalm 23:1", "Psalm 27:1"]);
  });

  it("does not read a book number as a continuation", () => {
    expect(found("Jes 1:18; 1. Mose 3:4")).toEqual(["Jesaja 1:18", "1. Mose 3:4"]);
    expect(found("Jes 1:18; 2Ti 3:16")).toEqual(["Jesaja 1:18", "2. Timotheus 3:16"]);
  });

  it("drops a range that is no verse, but keeps the continuation", () => {
    const text = "Jes 1:18; 38:17 - 700 Jahre vorher";
    expect(found(text)).toEqual(["Jesaja 1:18", "Jesaja 38:17"]);
    expect(findMentions(text)[1].matchText).toBe("38:17");
  });

  it("keeps the existing behaviour after a consecutive comma pair", () => {
    expect(found("(Spr. 3:5, 6; 4:1)")).toEqual(["Sprüche 3:5-6", "Sprüche 4:1"]);
  });

  it("starts a chain after a wiki link", () => {
    const text = "[[Jesaja 1#18]]; 38:17";
    const all = findMentions(text);
    expect(all.map((m) => `${m.chapter}:${m.startVerse}`)).toEqual(["1:18", "38:17"]);
    expect(all.map((m) => m.form)).toEqual(["wikilink", "plain"]);
  });

  it("starts no chain after a link without a verse", () => {
    expect(found("[[Jesaja 1]]; 38:17")).toEqual([]);
  });

  it("skips a chain that starts in the frontmatter", () => {
    const note = ["---", "verse: Jes 1:18; 38:17", "---", "", "Text mit Ps 23:1; 27:1."].join("\n");
    expect(found(note, { skipFrontmatter: true })).toEqual(["Psalm 23:1", "Psalm 27:1"]);
  });
});

describe("findMentions — code", () => {
  it("counts no reference in a fenced block or in longer inline code (N3), but one alone in backticks (E8)", () => {
    const text = "Siehe Joh 3:16 und `Röm 12:1` hier, `x = Mt 5:3`.\n```\nPs 23:1\n```\nDann 1Mo 1:1.";
    const found = findMentions(text).map((m) => `${m.book.name} ${m.chapter}:${m.startVerse}@${m.offset}`);
    expect(found).toEqual([
      `Johannes 3:16@6`,
      `Römer 12:1@${text.indexOf("Röm")}`,
      `1. Mose 1:1@${text.indexOf("1Mo")}`,
    ]);
  });

  it("keeps a lone backtick from hiding what follows it", () => {
    expect(findMentions("Ein ` Zeichen, dann Joh 3:16.").length).toBe(1);
  });

  it("skips display math blocks", () => {
    const text = "Vorher $$\nJoh 3:16\n$$ nachher Ps 23:1.";
    const hits = findMentions(text);
    expect(hits.map((h) => `${h.book.shortName} ${h.chapter}:${h.startVerse}`)).toEqual(["Ps 23:1"]);
  });
});

describe("findMentions — boundary and Unicode edge cases", () => {
  const summary = (text: string, opts = {}) =>
    findMentions(text, opts).map((m) =>
      `${m.book.shortName} ${m.chapter}:${m.startVerse}` +
      (m.endVerse !== m.startVerse ? `-${m.endVerse}` : ""),
    );

  it("does not let a comma verse swallow a following numbered book", () => {
    expect(summary("1Mo 1:1, 2. Mose 1:1")).toEqual(["1Mo 1:1", "2Mo 1:1"]);
    expect(summary("Ps 23:1, 2. Timotheus 3:16")).toEqual(["Ps 23:1", "2Ti 3:16"]);
    expect(summary("Judas 1, 2Jo 3")).toEqual(["Jud 1:1", "2Jo 1:3"]);
  });

  it("does not split a multi-digit year into a verse range on continuations", () => {
    const text = "Jes 1:18; 38:17 - 1800 Jahre vorher";
    expect(summary(text)).toEqual(["Jes 1:18", "Jes 38:17"]);
    expect(findMentions(text)[1].matchText).toBe("38:17");
  });

  it("does not match a single-chapter book when digits are glued to letters", () => {
    expect(findMentions("Judas 3mal erwähnt")).toEqual([]);
  });

  it("does not match inside a word with decomposed NFD umlauts", () => {
    expect(findMentions("Er scha\u0308mt 3:1 heute")).toEqual([]);
  });

  it("recognises path-qualified and .md wiki links", () => {
    expect(summary("Siehe [[_System/Bibel/01 1. Mose/1. Mose 49.md#14]] dazu.")).toEqual(["1Mo 49:14"]);
  });

  it("reads zero-indent YAML lists and NFD property names when properties is set", () => {
    const note = [
      "---",
      "Bibelst\u0065llen:",
      "- 1Mo 49:14",
      "",
      "# Kommentar",
      "- Ps 23:1",
      "schlu\u0308ssel: Joh 3:16",
      "---",
      "",
      "Fliesstext.",
    ].join("\n");
    expect(
      summary(note, {
        skipFrontmatter: true,
        properties: ["Bibelstellen", "schlüssel"],
      }),
    ).toEqual(["1Mo 49:14", "Ps 23:1", "Joh 3:16"]);
  });
});
