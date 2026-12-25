import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BIBLE_BOOKS } from "../../../src/data/bibleBooks";
import { chapterAnchor, chapterPath, DEFAULT_BIBLE_FOLDER } from "../../../src/core/pathResolver";

/**
 * A whole vault from invented words: the real structure, none of the text.
 *
 * The suites that read every chapter and scan every note need a vault of the
 * real shape.
 * The real one holds copyrighted Bible text, which is not ours to commit;
 * this writes one with the same paths, the same chapter format (see
 * `docs/BIBLE_FORMAT.md`) and the characters that have broken things before,
 * from words made up here.
 *
 * Deterministic: no clock, no `Math.random`. Two runs give the same bytes.
 */

export interface SyntheticVaultInfo {
  root: string;
  /** Chapter files written: 1189. */
  chapterFiles: number;
  /** Verses across all chapters. */
  verseCount: number;
  /** Chapters that begin with a superscription, in book and chapter order. */
  superscriptions: { book: string; chapter: number }[];
  /** Notes written outside the Bible folder. */
  noteCount: number;
  /** Folder names written in decomposed Unicode, as macOS keeps them. */
  nfdFolders: string[];
}

const BIBLE_FOLDER = DEFAULT_BIBLE_FOLDER;

/* ------------------------------------------------------------ Verse counts */

/**
 * Verse counts are facts of the Bible's structure, not of the translation's
 * wording; the tests that name these chapters depend on them. Every other
 * chapter gets a deterministic count between 15 and 44.
 */
function verseNumbers(bookNumber: number, chapter: number): number[] {
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  if (bookNumber === 1 && chapter === 49) return range(1, 33);
  if (bookNumber === 19 && chapter === 23) return range(1, 6);
  // Johannes 8 begins at verse 12: 7:53 to 8:11 is not in the oldest manuscripts.
  if (bookNumber === 43 && chapter === 8) return range(12, 59);
  return range(1, 15 + ((bookNumber * 7 + chapter * 13) % 30));
}

/** Psalms with a number not divisible by five, and the first four chapters of Klagelieder. */
function hasSuperscription(bookNumber: number, chapter: number): boolean {
  return (bookNumber === 19 && chapter % 5 !== 0) || (bookNumber === 25 && chapter <= 4);
}

/* -------------------------------------------------------------- Randomness */

function mix(...values: number[]): number {
  let hash = 0x811c9dc5;
  for (const value of values) {
    hash ^= value;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** mulberry32: a small seeded generator. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(list: readonly T[], next: () => number): T {
  return list[Math.floor(next() * list.length)];
}

/* -------------------------------------------------------------- The words */

/** Invented names. Five carry a dotted letter — two code points, the kind that has broken text handling before. */
const PLAIN_NAMES = [
  "Alomer", "Berikan", "Dolmuth", "Esarem", "Falorin", "Gethur", "Hamuel", "Jarodan",
  "Kelmeth", "Lorasim", "Merunel", "Orsathe", "Pelunor", "Rimoth", "Tamerin",
];
const DOTTED_NAMES = ["Ịmorel", "Ẹdunar", "Ịthavur", "Sẹmiral", "Nẹbarim"];
const NAMES = [...PLAIN_NAMES, ...DOTTED_NAMES];

/** Everyday words, with umlauts and ß among them. */
const WORDS = [
  "und", "der", "die", "das", "sagte", "zu", "dem", "von", "ging", "kam", "nicht", "sehr",
  "alle", "seine", "ihre", "wurde", "dort", "aber", "auch", "dann", "als", "mit", "für",
  "über", "unter", "Haus", "Land", "Volk", "Tag", "Nacht", "Berg", "Wasser", "Stein", "Weg",
  "Mann", "Frau", "Kind", "hörte", "sah", "fand", "nahm", "gab", "Möwen", "Größe", "Bäume",
  "Füße", "süß", "schön", "Brüder", "Städte",
];

function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** One verse's plain words. `forcedName` is placed near the start. */
function verseWords(seed: number, forcedName?: string): string[] {
  const next = random(seed);
  const words: string[] = [];
  const count = 8 + Math.floor(next() * 15);
  for (let i = 0; i < count; i++) {
    words.push(next() < 0.1 ? pick(NAMES, next) : pick(WORDS, next));
  }
  if (forcedName) words[1] = forcedName;
  words[0] = capitalise(words[0]);

  // A quotation in about one verse in five, in German quotation marks.
  if (next() < 0.2 && words.length > 6) {
    const from = 2 + Math.floor(next() * 3);
    const to = from + 2 + Math.floor(next() * 3);
    words[from] = `„${words[from]}`;
    words[to] = `${words[to]}“`;
  }
  for (let i = 1; i < words.length - 1; i++) {
    if (next() < 0.12 && !words[i].endsWith("“")) words[i] += ",";
  }
  words[words.length - 1] += ".";
  while (words.join(" ").length < 45) words.splice(words.length - 1, 0, pick(WORDS, next));
  return words;
}

/* --------------------------------------------------------------- Chapters */

interface ChapterResult {
  verses: number;
}

function chapterFile(bookIndex: number, chapter: number): { content: string } & ChapterResult {
  const book = BIBLE_BOOKS[bookIndex];
  const numbers = verseNumbers(book.number, chapter);
  const title = chapterAnchor(book, chapter);

  const lines: string[] = [`# ${title}`, ""];
  const links: string[] = [];
  if (chapter > 1) links.push(`[[${chapterAnchor(book, chapter - 1)}|← ${chapterAnchor(book, chapter - 1)}]]`);
  links.push(`[[${book.name}]]`);
  if (chapter < book.chapters) links.push(`[[${chapterAnchor(book, chapter + 1)}|${chapterAnchor(book, chapter + 1)} →]]`);
  lines.push(links.join(" | "), "***", "");

  if (hasSuperscription(book.number, chapter)) {
    const next = random(mix(book.number, chapter, 5));
    lines.push("###### -", `*Ein Lied von ${pick(NAMES, next)}.*`, "");
  }

  for (const verse of numbers) {
    const forced = book.number === 1 && chapter === 49 && verse === 14 ? "Ịmorel" : undefined;
    const words = verseWords(mix(book.number, chapter, verse), forced);
    const text = words.join(" ");
    lines.push(`###### ${verse}`, text, "");
  }
  return { content: lines.join("\n"), verses: numbers.length };
}

/* ------------------------------------------------------------------ Notes */

/** Notes outside the Bible folder, in several top folders and with the spellings in use. */
function notes(): { path: string; content: string }[] {
  const pool = [
    "1. Mose 49:14", "1Mo 49:14-15", "Jes 40:8, 12", "Matthäus 24:14", "Offenbarung 21:3, 4",
    "Siehe Jes 40:8-11", "Mi 5:6", "Johannes 3:16", "Römer 8:28", "1. Chronika 12:32",
    "Siehe 1. Mose 49,14", "[[1. Mose 49#14|1Mo 49:14]]", "[[Matthäus 24#14]]", "[[2. Samuel 2#4]]",
  ];
  const folders = ["Notes/Predigten", "Notes/Gedanken", "Projects/Themen", "_Archive/Import"];
  const out: { path: string; content: string }[] = [];

  folders.forEach((folder, folderIndex) => {
    for (let i = 0; i < 4; i++) {
      const start = (folderIndex * 4 + i * 3) % pool.length;
      const refs = [0, 1, 2].map((k) => pool[(start + k) % pool.length]);
      out.push({
        path: `${folder}/Gedanke ${folderIndex + 1}-${i + 1}.md`,
        content:
          `# Gedanke ${folderIndex + 1}-${i + 1}\n\n` +
          `Erst ${refs[0]} gelesen, danach ${refs[1]}.\n\n` +
          `Und schließlich ${refs[2]} — ein ruhiger Abend, Beginn um 14:30 Uhr, Verhältnis 3:1.\n`,
      });
    }
  });

  // Notes the plugin itself writes: the mention sits in the frontmatter as well.
  // The first carries its excerpt under the older key `highlight`.
  out.push({
    path: "_System/Bibelnotizen/01 1. Mose/1Mo 49-14 Ein Esel.md",
    content: '---\nverse: "[[1. Mose 49#14|1Mo 49:14]]"\nhighlight: "ein Esel mit Knochen"\n---\n\nMein Gedanke dazu, siehe auch 1. Mose 49:15.\n',
  });
  out.push({
    path: "_System/Bibelnotizen/40 Matthäus/Mt 24-14 Predigt.md",
    content: '---\nverse: "[[Matthäus 24#14|Mt 24:14]]"\n---\n\nDie gute Botschaft wird gepredigt.\n',
  });
  // A note with nothing to find.
  out.push({ path: "Notes/Einkaufsliste.md", content: "# Einkaufsliste\n\nBrot, Milch, um 14:30 Uhr, Seite 22:5.\n" });
  return out;
}

/* ------------------------------------------------------------------ Build */

/** Writes the whole vault below `root` and says what it wrote. */
export function buildSyntheticVault(root: string): SyntheticVaultInfo {
  const info: SyntheticVaultInfo = {
    root,
    chapterFiles: 0,
    verseCount: 0,
    superscriptions: [],
    noteCount: 0,
    nfdFolders: [],
  };

  const write = (relativePath: string, content: string) => {
    const full = join(root, relativePath);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  };

  BIBLE_BOOKS.forEach((book, bookIndex) => {
    // macOS keeps a name with an umlaut in decomposed form; the code must find it either way.
    const decomposed = /[äöüÄÖÜ]/.test(book.name);
    if (decomposed) info.nfdFolders.push(book.folder.normalize("NFD"));

    for (let chapter = 1; chapter <= book.chapters; chapter++) {
      const { content, verses } = chapterFile(bookIndex, chapter);
      const path = chapterPath(book, chapter, BIBLE_FOLDER);
      write(decomposed ? path.normalize("NFD") : path, content);
      info.chapterFiles++;
      info.verseCount += verses;
      if (hasSuperscription(book.number, chapter)) info.superscriptions.push({ book: book.name, chapter });
    }
  });

  for (const note of notes()) {
    write(note.path, note.content);
    info.noteCount++;
  }
  return info;
}
