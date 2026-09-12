import { App, editorLivePreviewField } from "obsidian";
import { RangeSetBuilder, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import type { BibleStudySettings } from "../core/settings";
import type { ScriptureRef } from "../core/types";
import {
  findScriptureEmbeds,
  touchesSelection,
  aloneOnLine,
  fenceToggle,
} from "../core/embedScanner";
import { buildEmbedViewModel } from "../core/embedViewModel";
import { readChapter } from "../obsidian/vaultAccess";
import { buildScriptureCard, buildMissingCard } from "../render/scriptureCard";

/**
 * Scripture cards in live preview.
 *
 * Why this is needed even though a Markdown post-processor already exists: in
 * live preview Obsidian builds embeds inside a CodeMirror widget of its own.
 * That widget creates the `.internal-embed` node itself and hands it straight
 * to the embed loader — the post-processor list is never walked. The
 * post-processor therefore only applies in reading view (and, because that
 * goes through the general block renderer, in callouts). Without this plugin a
 * `![[1. Mose 49#14-15]]` on its own line in the editor stayed Obsidian's
 * error message „konnte Überschrift 14-15 nicht finden“.
 *
 * **Why a StateField and not a ViewPlugin.** An embed alone on its line is
 * replaced by a block-level card — and block decorations change line heights.
 * CodeMirror therefore only accepts them from a StateField and throws as soon
 * as they come from a ViewPlugin:
 *
 *     RangeError: Block decorations may not be specified via plugins
 *
 * That is not a console warning but an exception in the middle of CodeMirror's
 * update cycle — the editor stops drawing the note afterwards. The documented
 * main case was precisely the one affected.
 *
 * The price: a StateField sees no viewport, it always covers the whole
 * document. So the work goes line by line via `iterLines` rather than over a
 * string of the entire text, and only when something really changed. A second
 * bug falls away with it: an embed exactly on the boundary between two
 * viewports used to be missed.
 *
 * The adapter stays thin: *which* embed is taken over is `core/embedScanner`'s
 * decision, *what* is on the card is `core/embedViewModel`'s, and it is built
 * by `render/scriptureCard` — the same function the post-processor uses.
 */
export function createLivePreviewEmbeds(
  app: App,
  settings: () => BibleStudySettings,
  openInReader: (ref: ScriptureRef) => void,
): Extension {
  class ScriptureWidget extends WidgetType {
    constructor(
      private readonly ref: ScriptureRef,
      private readonly source: string,
      /** Is the embed alone on its line? */
      private readonly alsBlock: boolean,
    ) {
      super();
    }

    /**
     * Two widgets count as equal when they show the same reference.
     *
     * Without this CodeMirror rebuilt every card on every keystroke in the
     * document — complete with a fresh read and visible flicker.
     */
    override eq(anderer: ScriptureWidget): boolean {
      return anderer.source === this.source && anderer.alsBlock === this.alsBlock;
    }

    override toDOM(): HTMLElement {
      // A block decoration requires a block-level element; if the embed sits
      // inside a paragraph it has to stay inline.
      const wrapper = this.alsBlock
        ? createDiv({ cls: "bsc-embed-host cm-embed-block" })
        : createSpan({ cls: "bsc-embed-host is-inline" });
      // The content comes from a read and therefore only later; CodeMirror
      // widgets have to return an element synchronously.
      void this.fill(wrapper);
      return wrapper;
    }

    private async fill(wrapper: HTMLElement): Promise<void> {
      const konfig = settings();
      const markdown = await readChapter(app, this.ref.book, this.ref.chapter, konfig.bibleFolder);
      wrapper.empty();

      if (markdown === null) {
        buildMissingCard(wrapper, this.ref, konfig);
        return;
      }
      buildScriptureCard(
        wrapper,
        buildEmbedViewModel(this.ref, markdown, konfig.language),
        { openInReader },
      );
    }

    /** Clicks belong to the card, not the editor. */
    override ignoreEvent(): boolean {
      return true;
    }
  }

  function buildDecorations(state: EditorState): DecorationSet {
    const builder = new RangeSetBuilder<Decoration>();
    // In source view the source stays. The second parameter prevents an
    // exception in editors where Obsidian does not register the field at all.
    if (!state.field(editorLivePreviewField, false)) return builder.finish();

    const selections = state.selection.ranges;
    let zeilenAnfang = 0;
    // A fence spans lines, an embed never does — so the state has to travel
    // through the loop.
    let fence: string | null = null;

    for (const lineText of state.doc.iterLines()) {
      const fenceBefore = fence;
      fence = fenceToggle(lineText, fence);
      // The fence lines themselves and everything between stay source.
      if (fenceBefore !== null || fence !== null) {
        zeilenAnfang += lineText.length + 1;
        continue;
      }

      for (const hit of findScriptureEmbeds(lineText)) {
        const from = zeilenAnfang + hit.from;
        const to = zeilenAnfang + hit.to;

        // With the cursor inside, live preview shows the source — otherwise
        // the embed could no longer be edited.
        if (touchesSelection(from, to, selections)) continue;

        const alsBlock = aloneOnLine(lineText, hit);
        builder.add(
          alsBlock ? zeilenAnfang : from,
          alsBlock ? zeilenAnfang + lineText.length : to,
          Decoration.replace({
            widget: new ScriptureWidget(hit.ref, hit.target, alsBlock),
            block: alsBlock,
          }),
        );
      }
      zeilenAnfang += lineText.length + 1;
    }

    return builder.finish();
  }

  return StateField.define<DecorationSet>({
    create: (state) => buildDecorations(state),
    update(previous, tr) {
      // With no change to the text, the selection or the view mode everything
      // stays as it is — otherwise the build would run on every trifle.
      const modusGewechselt =
        tr.state.field(editorLivePreviewField, false) !==
        tr.startState.field(editorLivePreviewField, false);
      if (!tr.docChanged && !modusGewechselt && tr.startState.selection.eq(tr.state.selection)) {
        return previous;
      }
      return buildDecorations(tr.state);
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}
