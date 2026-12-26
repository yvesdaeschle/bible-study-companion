import { App, Component, MarkdownRenderer, setIcon } from "obsidian";
import { markHit } from "../core/snippetExtractor";
import { linkTarget } from "../core/mentionScanner";
import { formatRef } from "../core/referenceParser";
import type { ScriptureRef } from "../core/types";
import { coveringFolder } from "../core/pathResolver";
import { SECTION_NAMES } from "../core/uiNames";
import type { BibleStudySettings } from "../core/settings";
import { mergeSettings, cleanFolderList } from "../core/settings";
import type { MentionHit } from "../indexers/VaultVerseIndexer";
import { openNote, openAtLine } from "../obsidian/noteManager";
import { hoverPreviewInArea, hoverPreviewFor } from "./hoverPreview";
import { section } from "./studySection";
import { failureNotice } from "../ui/failureNotice";

/** Numbers the mention cards for their titles' ids. */
let mentionCount = 0;

/**
 * „Erwähnungen im Vault“ — which ordinary note quotes this verse.
 *
 * Its own file, because this section shares nothing with the rest of the study
 * pane: no draft, no editing state, no write-back paths. It receives a
 * finished list and draws it. In `StudyPane` it sat between the note editor
 * and the media and made both look longer than they are.
 *
 * „Erwähnungen des Kapitels“ (notes naming the whole chapter) is drawn with the
 * same cards.
 */
export class MentionList {
  constructor(
    private readonly app: App,
    /** Excludes a folder from the mention search. */
    private readonly excludeFolder: (folder: string) => Promise<void>,
    private readonly settings?: () => BibleStudySettings,
    private readonly ignoreArchiveFolder?: (folder: string) => Promise<void>,
    private readonly persistSettings?: () => Promise<void>,
  ) {}

  private static readonly INITIAL_LIMIT = 30;

  async draw(
    parent: HTMLElement,
    host: Component,
    mentions: MentionHit[],
    initiallyCollapsed = false,
    onToggle?: (collapsed: boolean) => void,
    isSuperseded?: () => boolean,
  ): Promise<void> {
    const area = section(parent, SECTION_NAMES.mentions, mentions.length, initiallyCollapsed, onToggle);

    if (mentions.length === 0) {
      area.createDiv({
        cls: "bsc-study-hint",
        text: "Keine weiteren Notizen zitieren diesen Vers.",
      });
      return;
    }

    // `StudyPane.draw()` builds into a detached off-screen container before
    // mounting it, so `area.isConnected` starts as `false` in real DOM. Only
    // treat detachment as cancellation once the section has actually mounted.
    let unloaded = false;
    let wasConnected = area.isConnected === true;
    host.register?.(() => {
      unloaded = true;
    });
    const isCancelled = () => {
      if (unloaded || isSuperseded?.()) return true;
      if (area.isConnected === true) wasConnected = true;
      return wasConnected && area.isConnected === false;
    };

    this.showOverflow(area, mentions);
    await this.drawCards(area, host, mentions, 0, isCancelled);
  }

  /**
   * The cards a page at a time, and a button for the next page. All the rest at
   * once was one Markdown render after another — hundreds for an imported archive.
   */
  private async drawCards(
    area: HTMLElement,
    host: Component,
    mentions: MentionHit[],
    from = 0,
    isCancelled: () => boolean = () => area.isConnected === false,
  ): Promise<HTMLElement | null> {
    const page = mentions.slice(from, from + MentionList.INITIAL_LIMIT);
    const left = mentions.length - from - page.length;

    let first: HTMLElement | null = null;
    for (const match of page) {
      if (isCancelled()) return null;
      const card = await this.drawMentionCard(area, host, match);
      if (isCancelled()) return null;
      first ??= card;
    }

    if (left > 0) {
      const next = Math.min(left, MentionList.INITIAL_LIMIT);
      const label =
        next === left
          ? `Weitere ${left} Erwähnung${left > 1 ? "en" : ""} anzeigen`
          : `Weitere ${next} von ${left} Erwähnungen anzeigen`;
      const moreBtn = area.createEl("button", { cls: "bsc-dashed bsc-more-mentions", attr: { "aria-label": label } });
      setIcon(moreBtn.createSpan(), "chevron-down");
      moreBtn.createSpan({ text: label });
      moreBtn.onclick = async () => {
        if (isCancelled() || moreBtn.disabled) return;
        moreBtn.disabled = true;
        try {
          const firstNewCard = await this.drawCards(area, host, mentions, from + page.length, isCancelled);
          if (!isCancelled()) {
            moreBtn.remove();
            if (firstNewCard && firstNewCard.isConnected !== false) {
              firstNewCard.querySelector<HTMLElement>(".bsc-card-title, button")?.focus();
            }
          }
        } catch (error) {
          moreBtn.disabled = false;
          console.warn("[Bible Study Companion] Could not load more mentions:", error);
          failureNotice("Weitere Erwähnungen konnten nicht geladen werden.", error, "Wähle den Vers erneut aus.");
        }
      };
    }
    return first;
  }

  private async drawMentionCard(
    area: HTMLElement,
    host: Component,
    match: MentionHit,
  ): Promise<HTMLElement> {
    // A group named by the note's title and line, as the note cards are: the
    // buttons in it („Notiz einklappen“, „In neuem Tab öffnen“) say whose.
    const titleId = `bsc-mention-title-${++mentionCount}`;
    const card = area.createDiv({ cls: "bsc-card bsc-mention-card", attr: { role: "group", "aria-labelledby": titleId } });

    const header = card.createDiv({ cls: "bsc-card-head" });
    setIcon(header.createSpan({ cls: "bsc-card-icon" }), "file-text");
    // Deliberately no native `title` attribute: Obsidian triggers hover-link preview on
    // the card title, and a native HTML title tooltip would compete and overlap with it.
    const title = header.createSpan({
      cls: "bsc-card-title is-clickable",
      text: match.file.basename,
      attr: {
        id: titleId,
        role: "button",
        tabindex: "0",
      },
    });
    title.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      void openAtLine(this.app, match.file, match.mention.line);
    };
    title.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        void openAtLine(this.app, match.file, match.mention.line);
      }
    });
    hoverPreviewFor(this.app, title, match.file.path, match.file.path, host);

    // „Z. 3“ jumps to that line (E14); the title opens the note there too, but
    // the chip is where the eye looks for the place.
    const chip = header.createEl("button", {
      cls: "bsc-verse-badge bsc-line-chip",
      text: `Z. ${match.mention.line}`,
      attr: { "aria-label": `Zur Zeile ${match.mention.line} springen` },
    });
    chip.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      void openAtLine(this.app, match.file, match.mention.line);
    };

    const toggle = header.createEl("button", {
      cls: "bsc-card-act bsc-card-chevron",
      attr: { "aria-label": "Notiz einklappen", "aria-expanded": "true" },
    });
    setIcon(toggle, "chevron-down");
    toggle.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      card.toggleClass("is-collapsed", !card.hasClass("is-collapsed"));
      const collapsed = card.hasClass("is-collapsed");
      toggle.setAttribute("aria-label", collapsed ? "Notiz ausklappen" : "Notiz einklappen");
      toggle.setAttribute("aria-expanded", String(!collapsed));
    };

    const tab = header.createEl("button", {
      cls: "bsc-card-act",
      attr: { "aria-label": "In neuem Tab öffnen" },
    });
    setIcon(tab, "external-link");
    tab.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      void openNote(this.app, match.file);
    };

    await this.drawSnippet(card, host, match);
    return card;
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
    const bodyEl = card.createDiv({ cls: "bsc-card-content" });
    const body = bodyEl.createDiv({ cls: "bsc-card-body markdown-rendered" });
    const { text, matchStart, matchEnd, truncatedBefore, truncatedAfter } = match.snippet;

    if (truncatedBefore) body.addClass("is-cut-before");
    if (truncatedAfter) body.addClass("is-cut-after");

    // A note that embeds the verse: the pane is about that verse already, so a
    // whole scripture card here was a card inside a card, the verse a third time.
    if (match.mention.matchText.startsWith("![[")) {
      body.addClass("is-embed");
      const mention = match.mention as Partial<ScriptureRef>;
      const label = mention.book ? formatRef(mention as ScriptureRef, true) : (linkTarget(match.mention.matchText) ?? match.mention.matchText);
      body.setText(`Bettet ${label} als Karte ein.`);
      return;
    }

    const target = linkTarget(match.mention.matchText);
    const source = target === null ? markHit(text, matchStart, matchEnd) : text;

    await MarkdownRenderer.render(this.app, source, body, match.file.path, host);
    hoverPreviewInArea(this.app, body, match.file.path, host);

    if (target !== null) this.highlightLink(body, target);
  }

  /**
   * Points out a folder that is swamping the mentions — and offers to exclude
   * it.
   *
   * The setting has existed for a long time; it ships empty, and nothing told
   * the user it was there. One import can bring thousands of references (see
   * the README) and drown out the few from actual study.
   *
   * The hint only appears where something really is swamped — a hint that
   * always fires gets clicked away and then helps no more.
   */
  private showOverflow(area: HTMLElement, mentions: MentionHit[]): void {
    const currentSettings = this.settings?.() ?? mergeSettings(undefined);
    const ignored = currentSettings.ignoredArchiveHintFolders ?? [];

    const match = coveringFolder(
      mentions.map((e) => e.file.path),
      8,
      0.6,
      ignored,
    );
    if (!match) return;

    const box = area.createDiv({ cls: "bsc-study-uebermacht" });
    setIcon(box.createSpan({ cls: "bsc-card-icon" }), "filter");
    box.createSpan({
      cls: "bsc-study-uebermacht-text",
      text:
        `${match.share} von ${match.total} Erwähnungen stehen in „${match.folder}“. ` +
        `Ein importiertes Archiv überdeckt das laufende Studium leicht.`,
    });

    const actions = box.createDiv({ cls: "bsc-study-uebermacht-actions" });

    const ignoreAction = this.ignoreArchiveFolder ?? (async (folder: string) => {
      const [clean] = cleanFolderList([folder]);
      if (!clean) return;
      if (!currentSettings.ignoredArchiveHintFolders.includes(clean)) {
        currentSettings.ignoredArchiveHintFolders = [...currentSettings.ignoredArchiveHintFolders, clean];
      }
      if (this.persistSettings) {
        await this.persistSettings();
      } else {
        console.warn("[Bible Study Companion] Ignored archive hint folder could not be persisted (no persistSettings callback).");
      }
    });

    const ignoreButton = actions.createEl("button", {
      cls: "bsc-study-uebermacht-ignore",
      text: "Nicht mehr vorschlagen",
    });
    ignoreButton.onclick = () => {
      ignoreButton.setAttribute("disabled", "true");
      const nextFocus =
        area.querySelector<HTMLElement>(".bsc-mention-card .bsc-card-title, .bsc-mention-card button") ??
        area.parentElement?.querySelector<HTMLElement>(".bsc-section-head") ??
        null;
      box.remove();
      nextFocus?.focus?.({ preventScroll: true });
      void Promise.resolve(ignoreAction(match.folder)).catch((error) => {
        console.warn("[Bible Study Companion] Could not ignore archive hint folder:", error);
      });
    };

    const excludeButton = actions.createEl("button", { cls: "bsc-chip" });
    excludeButton.createSpan({ text: `„${match.folder}“ ausnehmen` });
    excludeButton.onclick = async () => {
      excludeButton.setAttribute("disabled", "true");
      try {
        await this.excludeFolder(match.folder);
      } catch (error) {
        console.warn("[Bible Study Companion] Could not exclude folder:", error);
        failureNotice(`„${match.folder}“ konnte nicht ausgenommen werden.`, error, "Versuche es erneut.");
      } finally {
        excludeButton.removeAttribute("disabled");
      }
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
  private highlightLink(body: HTMLElement, target: string): void {
    for (const link of Array.from(body.querySelectorAll?.("a") ?? [])) {
      const found = link.getAttribute("data-href") ?? link.getAttribute("href") ?? "";
      const trimmed = found.trim();
      let decoded = trimmed;
      try {
        decoded = decodeURIComponent(trimmed);
      } catch {
        // ignore malformed URI
      }
      if (trimmed === target || decoded === target) link.addClass("bsc-mention");
    }
  }
}
