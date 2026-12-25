import { App, editorLivePreviewField } from "obsidian";
import {
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import type { BibleStudySettings } from "../core/settings";
import type { ScriptureRef } from "../core/types";
import {
  findScriptureEmbeds,
  strictlyTouches,
  aloneOnLine,
  cardBehindSource,
  fenceToggle,
} from "../core/embedScanner";
import { buildScriptureCard, buildMissingCard, loadScriptureCard } from "../render/scriptureCard";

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
/**
 * Whether the editor currently has focus.
 *
 * Obsidian decides what an embed looks like by focus *and* cursor, not by the
 * cursor alone. Measured in Obsidian 1.13.7 with the developer tools:
 *
 *   - unfocused, cursor on the embed: Obsidian keeps replacing the whole line
 *     (`68–86 block`) — no source text visible.
 *   - focused, cursor on the embed: Obsidian shows the source line and places
 *     a zero-width block widget at the line end (`86–86 block side 1`) — its
 *     own embed below the source, which for a verse range is the error
 *     „“1-3” in 1. Mose 1 nicht gefunden“.
 *
 * The card used to withdraw on the cursor alone. Both states therefore had a
 * gap in which only Obsidian's error was visible. A StateField sees no focus,
 * so the focus arrives as an effect.
 */
const focusChanged = StateEffect.define<boolean>();

/**
 * Asks every card to be built anew — after a setting the cards read from
 * changed (the Bible folder, the language). Without it a card stayed on
 * „nicht gefunden“ until the note was reopened. The generation keeps `eq` from
 * reusing the old widget for the same source.
 */
export const embedsStale = StateEffect.define<null>();
let generation = 0;
export function nextEmbedGeneration(): void {
  generation++;
}

const editorFocused = StateField.define<boolean>({
  // Unknown until the first focus change; „unfocused“ keeps the card, which is
  // the safe side — the source appears with the first click into the editor.
  create: () => false,
  update(focused, tr) {
    for (const effect of tr.effects) if (effect.is(focusChanged)) return effect.value;
    return focused;
  },
});

type BlockDelimiter = "%%" | "<!--" | "$$";

function closeOf(delim: BlockDelimiter): string {
  return delim === "<!--" ? "-->" : delim;
}

function matchingBacktickClose(lineText: string, start: number, len: number): number {
  let pos = start + len;
  while (pos < lineText.length) {
    const idx = lineText.indexOf("`", pos);
    if (idx === -1) return -1;
    let end = idx;
    while (end < lineText.length && lineText[end] === "`") end++;
    if (end - idx === len) return end;
    pos = end;
  }
  return -1;
}

function scanIgnoredSpans(
  lineText: string,
  openBlock: BlockDelimiter | null,
): { spans: [number, number][]; openBlock: BlockDelimiter | null; skipLine: boolean } {
  const spans: [number, number][] = [];
  let i = 0;

  if (openBlock !== null) {
    const closer = closeOf(openBlock);
    const closeIdx = lineText.indexOf(closer, 0);
    if (closeIdx === -1) {
      return { spans, openBlock, skipLine: true };
    }
    spans.push([0, closeIdx + closer.length]);
    i = closeIdx + closer.length;
    openBlock = null;
  }

  while (i < lineText.length) {
    if (lineText[i] === "`") {
      let end = i;
      while (end < lineText.length && lineText[end] === "`") end++;
      const closeEnd = matchingBacktickClose(lineText, i, end - i);
      i = closeEnd !== -1 ? closeEnd : end;
      continue;
    }

    let opened: BlockDelimiter | null = null;
    if (lineText.startsWith("%%", i)) opened = "%%";
    else if (lineText.startsWith("<!--", i)) opened = "<!--";
    else if (lineText.startsWith("$$", i)) opened = "$$";

    if (opened !== null) {
      const closer = closeOf(opened);
      const closeIdx = lineText.indexOf(closer, i + opened.length);
      if (closeIdx === -1) {
        spans.push([i, lineText.length]);
        return { spans, openBlock: opened, skipLine: false };
      }
      spans.push([i, closeIdx + closer.length]);
      i = closeIdx + closer.length;
      continue;
    }

    i++;
  }

  return { spans, openBlock, skipLine: false };
}

function stripQuotePrefix(lineText: string): { unquoted: string; quoteDepth: number } {
  const match = /^(?: {0,3}> ?)+/.exec(lineText);
  if (!match) return { unquoted: lineText, quoteDepth: 0 };
  const quoteDepth = (match[0].match(/>/g) ?? []).length;
  return { unquoted: lineText.slice(match[0].length), quoteDepth };
}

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
      private readonly asBlock: boolean,
      /** Is the embed the sole content inside a blockquote/callout line? */
      private readonly inBlockquote = false,
      private readonly built = generation,
    ) {
      super();
    }

    /**
     * Two widgets count as equal when they show the same reference.
     *
     * Without this CodeMirror rebuilt every card on every keystroke in the
     * document — complete with a fresh read and visible flicker.
     */
    override eq(other: ScriptureWidget): boolean {
      return (
        other.source === this.source &&
        other.asBlock === this.asBlock &&
        other.inBlockquote === this.inBlockquote &&
        other.built === this.built
      );
    }

    override toDOM(): HTMLElement {
      // A block decoration requires a block-level element; if the embed sits
      // inside a paragraph or blockquote line it has to stay phrasing content.
      const wrapper = this.asBlock
        ? createDiv({ cls: "bsc-embed-host cm-embed-block" })
        : createSpan({ cls: "bsc-embed-host is-inline" });
      if (!this.asBlock && this.inBlockquote) wrapper.addClass("is-block-display");
      // The content comes from a read and therefore only later; CodeMirror
      // widgets have to return an element synchronously.
      void this.fill(wrapper);
      return wrapper;
    }

    private async fill(wrapper: HTMLElement): Promise<void> {
      const config = settings();
      let card;
      try {
        card = await loadScriptureCard(app, this.ref, config);
      } catch (error) {
        console.warn("[Bible Study Companion] Could not load scripture embed:", error);
        return;
      }
      if (wrapper.isConnected === false) return;
      wrapper.empty();

      const cardOptions = this.asBlock ? undefined : { inline: true, blockDisplay: this.inBlockquote };
      if (card === null) {
        buildMissingCard(wrapper, this.ref, config, cardOptions);
        return;
      }
      buildScriptureCard(wrapper, card, { openInReader }, cardOptions);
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
    const focused = state.field(editorFocused, false) ?? false;
    let lineStart = 0;
    // A fence, comment, or math block spans lines, an embed never does.
    let fence: string | null = null;
    let fenceQuoteDepth = 0;
    let openBlock: BlockDelimiter | null = null;

    for (const lineText of state.doc.iterLines()) {
      const { unquoted, quoteDepth } = stripQuotePrefix(lineText);
      if (fence !== null && quoteDepth < fenceQuoteDepth) {
        fence = null;
        fenceQuoteDepth = 0;
      }
      const fenceBefore = fence;
      if (openBlock === null) {
        const nextFence = fenceToggle(unquoted, fence);
        if (fenceBefore === null && nextFence !== null) fenceQuoteDepth = quoteDepth;
        if (fenceBefore !== null && nextFence === null) fenceQuoteDepth = 0;
        fence = nextFence;
      }
      // The fence lines themselves and everything between stay source.
      if (fenceBefore !== null || fence !== null) {
        lineStart += lineText.length + 1;
        continue;
      }

      if (openBlock === null && /^(?: {4}|\t)/.test(lineText)) {
        lineStart += lineText.length + 1;
        continue;
      }

      const scanned = scanIgnoredSpans(lineText, openBlock);
      openBlock = scanned.openBlock;
      if (scanned.skipLine) {
        lineStart += lineText.length + 1;
        continue;
      }

      for (const hit of findScriptureEmbeds(lineText)) {
        if (scanned.spans.some(([a, b]) => hit.from < b && hit.to > a)) continue;
        const from = lineStart + hit.from;
        const to = lineStart + hit.to;
        const lineEnd = lineStart + lineText.length;
        const inBlockquote =
          quoteDepth > 0 && unquoted.trim() === lineText.slice(hit.from, hit.to).trim();

        /*
         * Focused, with the cursor strictly inside the embed: the source has
         * to be editable.
         *
         * Obsidian then shows the source and puts its own embed right behind
         * it as a zero-width widget — a block at the line end for an embed
         * alone on its line, an inline widget at the embed's end inside a
         * paragraph (both measured in Obsidian 1.13.7). A zero-length
         * replacement at the same spot does *not* hide that widget; CodeMirror
         * draws both, in either precedence order. A replacement that actually
         * spans it does. So the card replaces what comes right after the
         * source — the line break, or inside a paragraph the next character —
         * and Obsidian's widget lies inside that range. Where exactly is
         * `cardBehindSource`'s decision.
         *
         * Two cases stay with Obsidian, deliberately and visibly: an embed
         * ending the very last line (nothing after it to replace), and an
         * embed with a second one directly behind it.
         *
         * `strictlyTouches` (unlike `touchesSelection`, which pads ±1 so the
         * embed stays reachable with the arrow keys) requires the cursor
         * strictly within the embed. Obsidian's own reveal does not extend
         * to that ±1 padding: one character outside the strict range,
         * Obsidian draws its normal full embed instead of source, exactly as
         * when unfocused. Left undecorated there, that full embed would win
         * unopposed and show next to the card — the bug this distinction
         * fixes. So the source-reveal path below applies only where
         * `strictlyTouches` holds; the padding-only zone falls through to the
         * normal full-replacement path, which already wins against
         * Obsidian's own decoration via `Prec.highest` — and lands the
         * cursor exactly on the strict boundary on the very next arrow-key
         * press, since CodeMirror jumps a cursor straight across an atomic
         * replacement to its far edge, never past it. So arrow-key
         * reachability holds even though `touchesSelection`'s wider padding
         * is no longer consulted here — it stays exported and tested for the
         * boundary its own tests document.
         *
         * Unfocused, the card stays even with the cursor inside, exactly as
         * Obsidian keeps its own replacement then.
         */
        if (focused && strictlyTouches(from, to, selections)) {
          const spot = cardBehindSource(lineText, hit, lineEnd === state.doc.length);
          if (spot) {
            builder.add(
              lineStart + spot.from,
              lineStart + spot.to,
              Decoration.replace({
                widget: new ScriptureWidget(hit.ref, hit.target, spot.block, inBlockquote && !spot.block),
                block: spot.block,
                /*
                 * Obsidian's widget sits at exactly the position the card
                 * starts, with `side: 1`. A replacement with an exclusive start
                 * begins *after* such a widget, and `RangeSet.spans` drew both
                 * — Obsidian's embed, then the card. Inclusive, the replacement
                 * begins before it and takes it in.
                 *
                 * CodeMirror already makes a *block* replacement inclusive by
                 * default, which is why the line-break card worked from the
                 * start; an inline one is exclusive unless told otherwise. So
                 * `true` for both — `false` for the block broke the case that
                 * had worked.
                 */
                inclusiveStart: true,
              }),
            );
          }
          continue;
        }

        const asBlock = aloneOnLine(lineText, hit);
        builder.add(
          asBlock ? lineStart : from,
          asBlock ? lineEnd : to,
          Decoration.replace({
            widget: new ScriptureWidget(hit.ref, hit.target, asBlock, inBlockquote && !asBlock),
            block: asBlock,
          }),
        );
      }
      lineStart += lineText.length + 1;
    }

    return builder.finish();
  }

  /*
   * **Why `Prec.highest`.** Obsidian places replace decorations of its own on
   * every `![[…]]` in live preview — as a block widget for an embed alone on its
   * line, on exactly the same range as ours. Of two replace decorations on the
   * same range CodeMirror draws the one from the earlier source in the
   * decorations facet, and Obsidian's editor extensions are registered before a
   * plugin's. So the card was built, sat in the editor state — and was thrown
   * away; the note showed Obsidian's „“14-15” nicht gefunden“ instead.
   *
   * Observed in Obsidian 1.13.7 with the developer tools: Obsidian's decoration
   * set at facet index 3 with `replace block` on 36–52, 68–86 and 104–120, ours
   * at index 4 on the very same ranges, and in the DOM three `.internal-embed`
   * against zero `.bsc-embed-host`. `Prec.highest` moves this field ahead of
   * Obsidian's. Nothing else is overridden by that: the field only ever
   * decorates embeds `embedScanner` recognised as a verse reference.
   */
  const cards = Prec.highest(StateField.define<DecorationSet>({
    create: (state) => buildDecorations(state),
    update(previous, tr) {
      // With no change to the text, the selection, the view mode or the focus
      // everything stays as it is — otherwise the build would run on every
      // trifle.
      const modeChanged =
        tr.state.field(editorLivePreviewField, false) !==
        tr.startState.field(editorLivePreviewField, false);
      const focusChange = tr.effects.some((effect) => effect.is(focusChanged) || effect.is(embedsStale));
      if (
        !tr.docChanged &&
        !modeChanged &&
        !focusChange &&
        tr.startState.selection.eq(tr.state.selection)
      ) {
        return previous;
      }
      return buildDecorations(tr.state);
    },
    provide: (field) => EditorView.decorations.from(field),
  }));

  // Sync the initial focus state from `view.hasFocus` when an editor mounts already focused.
  const syncInitialFocus = ViewPlugin.fromClass(
    class {
      constructor(view: EditorView) {
        if (view.hasFocus && view.state.field(editorFocused, false) !== true) {
          queueMicrotask(() => {
            if (view.dom.isConnected && view.hasFocus && view.state.field(editorFocused, false) !== true) {
              view.dispatch({ effects: focusChanged.of(true) });
            }
          });
        }
      }
    },
  );

  return [
    editorFocused,
    EditorView.focusChangeEffect.of((_state, focusing) => focusChanged.of(focusing)),
    syncInitialFocus,
    cards,
  ];
}
