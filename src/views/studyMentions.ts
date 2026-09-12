import { App, Component, MarkdownRenderer, setIcon } from "obsidian";
import { markHit } from "../core/snippetExtractor";
import { linkZiel } from "../core/mentionScanner";
import { coveringFolder } from "../core/pathResolver";
import type { MentionHit } from "../indexers/VaultVerseIndexer";
import { openNote, openAtLine } from "../obsidian/noteManager";
import { hoverPreviewInArea, hoverPreviewFor } from "./hoverPreview";
import { section } from "./studySection";

/**
 * „Erwähnungen im Vault“ — which ordinary note quotes this verse.
 *
 * Its own file, because this section shares nothing with the rest of the study
 * pane: no draft, no editing state, no write-back paths. It receives a
 * finished list and draws it. In `StudyPane` it sat between the note editor
 * and the media and made both look longer than they are.
 */
export class MentionList {
  constructor(
    private readonly app: App,
    /** Excludes a folder from the mention search. */
    private readonly excludeFolder: (folder: string) => Promise<void>,
  ) {}

  async draw(
    parent: HTMLElement,
    host: Component,
    mentions: MentionHit[],
  ): Promise<void> {
    const area = section(parent, "Erwähnungen im Vault", mentions.length);

    if (mentions.length === 0) {
      area.createDiv({
        cls: "bsc-study-hint",
        text: "Keine weiteren Notizen zitieren diesen Vers.",
      });
      return;
    }

    this.showOverflow(area, mentions);

    for (const match of mentions) {
      const card = area.createDiv({ cls: "bsc-card" });

      const header = card.createDiv({ cls: "bsc-card-head" });
      setIcon(header.createSpan({ cls: "bsc-card-icon" }), "file-text");
      const title = header.createSpan({
        cls: "bsc-card-title is-clickable",
        text: match.file.basename,
        attr: { title: `${match.file.path} (Zeile ${match.mention.line} anspringen)` },
      });
      title.onclick = (e: MouseEvent) => {
        e.stopPropagation();
        void openAtLine(this.app, match.file, match.mention.line);
      };
      hoverPreviewFor(this.app, title, match.file.path, match.file.path, host);

      header.createSpan({
        cls: "bsc-verse-badge",
        text: `Z. ${match.mention.line}`,
        attr: { title: `Zeile ${match.mention.line}` },
      });

      const tab = header.createEl("button", {
        cls: "bsc-card-act",
        attr: { "aria-label": "In neuem Tab öffnen", title: "In neuem Tab öffnen" },
      });
      setIcon(tab, "external-link");
      tab.onclick = (e: MouseEvent) => {
        e.stopPropagation();
        void openNote(this.app, match.file);
      };

      await this.drawSnippet(card, host, match);
    }
  }

  /**
   * Snippet with the scripture reference highlighted — rendered as Markdown.
   *
   * Five `createSpan` calls used to stand here, so the card showed what is in
   * the file: `![[1. Mose 1#1-3]]`, `**fett**`, `- ` at the start of a line.
   * The note cards have long gone through `MarkdownRenderer`; it was missing
   * here because the highlight hangs off character positions in the source,
   * and those do not survive rendering.
   *
   * They do not survive it — so the highlighting happens on both sides of the
   * rendering, depending on the shape of the hit:
   *
   *   running text  The marker goes into the source *before*. A reference like
   *                 `1Mo 49:14` contains nothing Markdown could interpret, so
   *                 a `<span>` around it is harmless.
   *   wiki link     Wrapped, Obsidian would stop resolving it. It is
   *                 recognised *after*, on the finished `<a>`, via its target.
   *
   * The ellipsis sits as a class on the frame and not in the text: a „… “
   * before a bullet dash or a heading turned the paragraph into something
   * else.
   */
  private async drawSnippet(
    card: HTMLElement,
    host: Component,
    match: MentionHit,
  ): Promise<void> {
    const body = card.createDiv({ cls: "bsc-card-body markdown-rendered" });
    const { text, matchStart, matchEnd, truncatedBefore, truncatedAfter } = match.snippet;

    if (truncatedBefore) body.addClass("is-cut-before");
    if (truncatedAfter) body.addClass("is-cut-after");

    const target = linkZiel(match.mention.matchText);
    const source = target === null ? markHit(text, matchStart, matchEnd) : text;

    await MarkdownRenderer.render(this.app, source, body, match.file.path, host);
    hoverPreviewInArea(this.app, body, match.file.path, host);

    if (target !== null) this.hebeLinkHervor(body, target);
  }

  /**
   * Points out a folder that is swamping the mentions — and offers to exclude
   * it.
   *
   * The setting has existed for a long time; it ships empty, and nothing told
   * the user it was there. Measured against a real vault: of 9458 scripture
   * references found, 9356 came from a single OneNote import and 102 from
   * actual study. The study pane was showing 99 % noise.
   *
   * The hint only appears where something really is swamped — a hint that
   * always fires gets clicked away and then helps no more.
   */
  private showOverflow(area: HTMLElement, mentions: MentionHit[]): void {
    const match = coveringFolder(mentions.map((e) => e.file.path));
    if (!match) return;

    const box = area.createDiv({ cls: "bsc-study-uebermacht" });
    setIcon(box.createSpan({ cls: "bsc-card-icon" }), "filter");
    box.createSpan({
      text:
        `${match.ofThose} von ${match.total} Erwähnungen stehen in „${match.folder}“. ` +
        `Ein importiertes Archiv überdeckt das laufende Studium leicht.`,
    });

    const button = box.createEl("button", { cls: "bsc-chip" });
    button.createSpan({ text: `„${match.folder}“ ausnehmen` });
    button.onclick = () => {
      button.setAttribute("disabled", "true");
      void this.excludeFolder(match.folder);
    };
  }

  /**
   * Marks the rendered link that names the reference being looked for.
   *
   * Obsidian writes the link target unchanged into `data-href`, so the
   * comparison is against exactly what stood between the brackets. If the same
   * reference appears several times in the paragraph, all are highlighted —
   * that is more correct than guessing at one of them.
   */
  private hebeLinkHervor(body: HTMLElement, target: string): void {
    for (const link of Array.from(body.querySelectorAll?.("a") ?? [])) {
      const found = link.getAttribute("data-href") ?? link.getAttribute("href") ?? "";
      if (found.trim() === target) link.addClass("bsc-mention");
    }
  }
}
