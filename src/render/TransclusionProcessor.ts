import { App, MarkdownRenderChild, type MarkdownPostProcessorContext } from "obsidian";
import type { BibleStudySettings } from "../core/settings";
import type { ScriptureRef } from "../core/types";
import { parseEmbedTarget } from "../core/embedParser";
import { buildScriptureCard, buildMissingCard, loadScriptureCard } from "./scriptureCard";

/**
 * Renders `![[1. Mose 49#14-15]]` as a scripture card — in reading view.
 *
 * Obsidian cannot resolve a verse range in an embed: it looks for a heading
 * named „14-15“ and finds nothing.
 *
 * This post-processor is **not** enough for live preview. There Obsidian
 * builds embeds in a CodeMirror widget of its own that never walks the
 * post-processor list — visible in Obsidian's app.js, where the embed widget
 * creates the `.internal-embed` node itself and hands it straight to the embed
 * loader. `editor/livePreviewEmbeds.ts` exists for that.
 */
export function createTransclusionProcessor(
  app: App,
  settings: () => BibleStudySettings,
  /** Jumps to the reference in the Bible reader. */
  openInReader: (ref: ScriptureRef) => void,
) {
  return (element: HTMLElement, context: MarkdownPostProcessorContext): void => {
    const embeds = Array.from(
      element.querySelectorAll<HTMLElement>(".internal-embed[src]"),
    );

    for (const node of embeds) {
      if (node.hasClass("bsc-embed-host")) continue;
      const target = node.getAttribute("src");
      if (!target) continue;

      const reference = parseEmbedTarget(target);
      if (!reference) continue; // no verse in it — Obsidian embeds it itself

      // Immediately, before any await: Obsidian walks the post-processors and
      // afterwards loads every embed not yet carrying `is-loaded`. Marking both
      // classes synchronously prevents both Obsidian and a second post-processor
      // pass from racing on the same node while the chapter file is being read.
      node.addClass("is-loaded");
      node.addClass("bsc-embed-host");

      context.addChild(
        new ScriptureEmbedChild(app, node, reference, settings, openInReader),
      );
    }
  };
}

/**
 * Lifecycle of a single card.
 *
 * Registered as a MarkdownRenderChild so Obsidian tears it down again when the
 * block disappears — otherwise scrolling through a long document would leave
 * listeners and timers behind.
 */
class ScriptureEmbedChild extends MarkdownRenderChild {
  private unloaded = false;
  private drawRun = 0;

  constructor(
    private readonly app: App,
    container: HTMLElement,
    private readonly reference: ScriptureRef,
    private readonly settings: () => BibleStudySettings,
    private readonly openInReader: (ref: ScriptureRef) => void,
  ) {
    super(container);
  }

  override onload(): void {
    this.unloaded = false;
    void this.draw();
  }

  override onunload(): void {
    this.unloaded = true;
    this.drawRun++;
  }

  private async draw(): Promise<void> {
    if (this.unloaded) return;
    const run = ++this.drawRun;
    const settings = this.settings();
    const isSpanHost = this.containerEl.tagName?.toUpperCase() === "SPAN";
    const cardOptions = isSpanHost ? { inline: true, blockDisplay: true } : undefined;
    let card;
    try {
      card = await loadScriptureCard(this.app, this.reference, settings);
    } catch (error) {
      console.warn("[Bible Study Companion] Could not load scripture embed:", error);
      if (this.unloaded || run !== this.drawRun) return;
      this.containerEl.empty();
      buildMissingCard(this.containerEl, this.reference, settings, cardOptions);
      return;
    }
    if (this.unloaded || run !== this.drawRun) return;

    this.containerEl.addClass("bsc-embed-host");
    this.containerEl.empty();

    if (card === null) {
      buildMissingCard(this.containerEl, this.reference, settings, cardOptions);
      return;
    }

    buildScriptureCard(this.containerEl, card, { openInReader: this.openInReader }, cardOptions);
  }
}
