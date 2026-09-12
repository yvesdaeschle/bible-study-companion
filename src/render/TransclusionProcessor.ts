import { App, MarkdownRenderChild, type MarkdownPostProcessorContext } from "obsidian";
import type { BibleStudySettings } from "../core/settings";
import type { ScriptureRef } from "../core/types";
import { parseEmbedTarget } from "../core/embedParser";
import { buildEmbedViewModel } from "../core/embedViewModel";
import { readChapter } from "../obsidian/vaultAccess";
import { buildScriptureCard, buildMissingCard } from "./scriptureCard";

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
  return (element: HTMLElement, kontext: MarkdownPostProcessorContext): void => {
    const einbettungen = Array.from(
      element.querySelectorAll<HTMLElement>(".internal-embed[src]"),
    );

    for (const knoten of einbettungen) {
      const target = knoten.getAttribute("src");
      if (!target) continue;

      const reference = parseEmbedTarget(target);
      if (!reference) continue; // keine Bibelstelle mit Vers — Obsidian macht weiter

      // Immediately, before any await: Obsidian walks the post-processors and
      // afterwards loads every embed not yet carrying `is-loaded`. Without
      // this line it builds the same embed a second time and competes with the
      // card for the same node.
      knoten.addClass("is-loaded");

      kontext.addChild(
        new ScriptureEmbedChild(app, knoten, reference, settings, openInReader),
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
    void this.draw();
  }

  private async draw(): Promise<void> {
    const settings = this.settings();
    const markdown = await readChapter(
      this.app,
      this.reference.book,
      this.reference.chapter,
      settings.bibleFolder,
    );

    // Obsidian's own embed wrapper is silenced, not removed: the class stays
    // so that themes and Obsidian itself are not surprised.
    this.containerEl.addClass("bsc-embed-host");
    this.containerEl.empty();

    if (markdown === null) {
      buildMissingCard(this.containerEl, this.reference, settings);
      return;
    }

    buildScriptureCard(
      this.containerEl,
      buildEmbedViewModel(this.reference, markdown, settings.language),
      { openInReader: this.openInReader },
    );
  }
}
