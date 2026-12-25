import { setIcon, type App } from "obsidian";
import type { NoteReference } from "../core/noteReferenceList";
import { formatRef } from "../core/referenceParser";
import { parseChapter } from "../core/chapterParser";
import { chapterSegments, type LastVerseOf } from "../core/refRange";
import { readChapter } from "../obsidian/vaultAccess";
import { drawPassage, type PassageVerse } from "./passage";

/**
 * A passage of „Bibelstellen in Notiz“, read and drawn by the reader's own
 * builder (views/passage.ts). Taken out of `BibleRefsSidebarView` (C3).
 */

/** One chapter's part of a passage; a passage across chapters has two. */
interface PassagePiece {
  chapter: number;
  verses: PassageVerse[];
}

/**
 * Reads a passage's chapters. `superseded` is asked after every read; when it
 * says so the result is null. A missing first chapter ends the passage there;
 * a missing later one is left out.
 */
export async function readPassage(
  app: App,
  ref: NoteReference,
  source: { bibleFolder: string; lastVerseOf: LastVerseOf; superseded(): boolean },
): Promise<PassagePiece[] | null> {
  const pieces: PassagePiece[] = [];
  for (const segment of chapterSegments(ref, source.lastVerseOf)) {
    const markdown = await readChapter(app, ref.book, segment.chapter, source.bibleFolder);
    if (source.superseded()) return null;
    if (markdown === null) {
      if (segment.chapter === ref.chapter) break;
      continue;
    }
    const parsed = parseChapter(markdown);
    const verses: PassageVerse[] = [];
    for (let v = segment.startVerse; v <= segment.endVerse; v++) {
      const verse = parsed.byNumber.get(v);
      if (verse) verses.push({ number: v, plainText: verse.text, stanzas: verse.stanzas ?? [] });
    }
    pieces.push({ chapter: segment.chapter, verses });
  }
  return pieces;
}

/** What the drawn passage asks of the sidebar. */
interface PassageHost {
  openInBible(): void;
  /** Whether the study pane stands on this verse. */
  isActive(chapter: number, verse: number): boolean;
  /** Whether the study pane is currently open under this passage. */
  isStudyOpen?(): boolean;
  /** Toggles the study pane under this passage. */
  toggleStudy?(): void;
  verseMenu(chapter: number, verse: number, anchor: DOMRect): void;
  /** A click on the verse (not a selection): it becomes the study pane's verse. */
  selectVerse(chapter: number, verse: number): void;
  /** Whether text is selected in the sidebar's window. */
  hasSelection(): boolean;
}

/** Draws the passage into `container`: the „In der Bibel öffnen“ head, then each chapter's part. */
export function drawRefsPassage(container: HTMLElement, ref: NoteReference, pieces: PassagePiece[], host: PassageHost): void {
  if (pieces.length === 0) {
    container.createDiv({ cls: "bsc-refs-empty-state", text: `${ref.book.name} ${ref.chapter} wurde nicht gefunden.` });
    return;
  }

  const card = container.createDiv({ cls: "bsc-refs-scripture" });
  const head = card.createDiv({ cls: "bsc-refs-scripture-head" });
  const title = head.createEl("button", {
    cls: "bsc-refs-scripture-title",
    attr: { type: "button", "aria-label": `${formatRef(ref)} in der Bibel öffnen` },
  });
  setIcon(title.createSpan({ cls: "bsc-refs-scripture-icon" }), "book-open");
  title.createSpan({ text: "In der Bibel öffnen" });
  title.onclick = (e: MouseEvent) => {
    e.stopPropagation();
    host.openInBible();
  };

  if (host.toggleStudy) {
    const isStudyOpen = !!host.isStudyOpen?.();
    const studyBtn = head.createEl("button", {
      cls: "bsc-refs-scripture-study-btn",
      attr: {
        type: "button",
        "aria-label": isStudyOpen ? "Persönliches Studium ausblenden" : "Persönliches Studium anzeigen",
        "aria-expanded": String(isStudyOpen),
      },
    });
    if (isStudyOpen) studyBtn.addClass("is-active");
    setIcon(studyBtn.createSpan({ cls: "bsc-refs-scripture-icon" }), "gem");
    studyBtn.createSpan({
      text: isStudyOpen ? "Studium schließen" : "Studium öffnen",
    });
    studyBtn.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      host.toggleStudy?.();
    };
  }

  for (const piece of pieces) {
    const { chapter } = piece;
    const body = card.createDiv({ cls: "bsc-passage bsc-refs-scripture-body" });
    drawPassage(body, piece.verses, {
      verse: (parent, verse) => {
        const wrap = parent.createSpan({
          cls: "bsc-verse",
          attr: { "data-verse": String(verse.number), "data-chapter": String(chapter) },
        });
        if (host.isActive(chapter, verse.number)) wrap.addClass("is-active");
        // The first verse of a following chapter names its chapter: „50:1“.
        const label = chapter !== ref.chapter && verse === piece.verses[0] ? `${chapter}:${verse.number}` : String(verse.number);
        const num = wrap.createEl("button", {
          cls: "bsc-verse-num",
          text: label,
          attr: { type: "button", "aria-label": `Vers ${label} · Klick: Menü` },
        });
        num.onclick = (event) => {
          event.stopPropagation();
          host.verseMenu(chapter, verse.number, num.getBoundingClientRect());
        };
        wrap.addEventListener("click", () => {
          if (host.hasSelection()) return;
          host.selectVerse(chapter, verse.number);
        });
        return wrap;
      },
    });
  }
}
