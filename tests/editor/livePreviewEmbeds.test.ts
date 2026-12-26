import { describe, it, expect } from "vitest";
import { EditorState, RangeSet, RangeSetBuilder, StateField, type StateEffect } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";
import { createLivePreviewEmbeds } from "../../src/editor/livePreviewEmbeds";
import { mergeSettings } from "../../src/core/settings";

/**
 * Live preview, checked without a browser.
 *
 * `EditorState` is pure computation — document, selection, decorations. Only
 * `EditorView` needs a DOM. That makes everything decided here checkable:
 * which embed is replaced, over what range, and whether the decoration counts
 * as a block.
 *
 * Why this was needed: the card used to be supplied from a ViewPlugin, and
 * CodeMirror does not accept block decorations from there —
 *
 *     RangeError: Block decorations may not be specified via plugins
 *
 * The bundle test does load the plugin and call `onload()`, but
 * `registerEditorExtension` was an empty dummy there: the extension that
 * crashes was never registered. So the check now lives here, on the extension
 * itself.
 */

const app = {
  vault: { getAbstractFileByPath: () => null, cachedRead: async () => "" },
  metadataCache: { getFirstLinkpathDest: () => null },
} as never;

function erweiterung() {
  return createLivePreviewEmbeds(app, () => mergeSettings(undefined), () => {});
}

interface Range {
  from: number;
  to: number;
  block: boolean;
}

/**
 * Every replacement the extension plans for this document.
 *
 * `EditorView.decorations` is only the name of the facet the StateField writes
 * into — it is queried on the bare state, with no view at all.
 */
/**
 * Gives the editor focus — through the real wiring.
 *
 * Not by setting an internal field: the facet `focusChangeEffect` is asked for
 * the effect it would dispatch, exactly as `EditorView` does on focus.
 */
function focus(state: EditorState): EditorState {
  const effects = state
    .facet(EditorView.focusChangeEffect)
    .map((make) => make(state, true))
    .filter((effect): effect is StateEffect<unknown> => effect !== null);
  return state.update({ effects }).state;
}

function decorations(doc: string, cursor?: number, focused = false): Range[] {
  let state = EditorState.create({
    doc,
    ...(cursor === undefined ? {} : { selection: { anchor: cursor } }),
    extensions: [editorLivePreviewField, erweiterung()],
  });
  if (focused) state = focus(state);

  const found: Range[] = [];
  for (const menge of state.facet(EditorView.decorations)) {
    const satz = typeof menge === "function" ? null : menge;
    if (!satz) continue;
    satz.between(0, doc.length, (from, to, value) => {
      found.push({ from, to, block: Boolean((value as { block?: boolean }).block) });
    });
  }
  return found;
}

describe("Live-Vorschau — Scripture-Karten", () => {
  it("replaces an embed alone on its line as a block", () => {
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
    const [match, ...weitere] = decorations(doc);

    expect(weitere).toHaveLength(0);
    expect(match.block, "block decoration — otherwise the line height breaks").toBe(true);
    // The whole line, without the line break.
    expect(doc.slice(match.from, match.to)).toBe("![[1. Mose 49#14-15]]");
  });

  it("replaces a comma-separated verse list embed as a block", () => {
    const doc = "Vorher\n\n![[Psalm 77#1-2, 4]]\n\nNachher";
    const [match, ...weitere] = decorations(doc);

    expect(weitere).toHaveLength(0);
    expect(match.block).toBe(true);
    expect(doc.slice(match.from, match.to)).toBe("![[Psalm 77#1-2, 4]]");
  });

  it("replaces an embed inside a paragraph inline", () => {
    const doc = "Siehe ![[1. Mose 49#14-15]] dazu.";
    const [match] = decorations(doc);

    expect(match.block, "inline — a block decoration would tear the paragraph open").toBe(false);
    expect(doc.slice(match.from, match.to)).toBe("![[1. Mose 49#14-15]]");
  });

  it("keeps the card with the cursor in the embed while the editor has no focus", () => {
    // Obsidian keeps replacing the whole line then too — the source only
    // appears once the editor is focused. Withdrawing on the cursor alone left
    // only Obsidian's error visible.
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
    const [match, ...rest] = decorations(doc, doc.indexOf("![[") + 5);
    expect(rest).toHaveLength(0);
    expect(doc.slice(match.from, match.to)).toBe("![[1. Mose 49#14-15]]");
  });

  it("shows the source once focused and puts the card on the line break below", () => {
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
    const embedEnd = doc.indexOf("]]") + 2;
    const [match, ...rest] = decorations(doc, doc.indexOf("![[") + 5, true);
    expect(rest).toHaveLength(0);
    expect(match.block).toBe(true);
    expect([match.from, match.to], "the line break, not the source").toEqual([embedEnd, embedEnd + 1]);
    expect(doc.slice(match.from, match.to)).toBe("\n");
  });

  it("replaces the whole line again once the focus leaves", () => {
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
    const [match] = decorations(doc, doc.indexOf("![[") + 5, false);
    expect(doc.slice(match.from, match.to)).toBe("![[1. Mose 49#14-15]]");
  });

  it("has no line break to replace on the very last line — Obsidian's embed stays there", () => {
    // Documented gap, not an oversight.
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]";
    expect(decorations(doc, doc.indexOf("![[") + 5, true)).toHaveLength(0);
  });

  /*
   * An embed inside a paragraph, focused, cursor in it.
   *
   * This test used to pin the gap: nothing drawn, so Obsidian's own embed —
   * for a verse range „nicht gefunden“ — sat behind the source. Its shape has
   * since been measured (a zero-width inline widget at the embed's end), and
   * the card now covers it.
   */
  it("covers the character after an inline embed while focused — the source stays editable", () => {
    const doc = "Siehe ![[1. Mose 49#14-15]] dazu.";
    const end = doc.indexOf("]]") + 2;
    const [match, ...rest] = decorations(doc, doc.indexOf("![[") + 5, true);
    expect(rest).toHaveLength(0);
    expect(match.block, "inline — the paragraph stays one paragraph").toBe(false);
    expect([match.from, match.to]).toEqual([end, end + 1]);
    expect(doc.slice(match.from, match.to)).toBe(" ");
  });

  it("puts the card on the line break when an inline embed ends its line", () => {
    const doc = "Als Einbettung: ![[1. Mose 49#14-15]]\nweiter";
    const end = doc.indexOf("]]") + 2;
    const [match, ...rest] = decorations(doc, doc.indexOf("![[") + 5, true);
    expect(rest).toHaveLength(0);
    expect(match.block).toBe(true);
    expect([match.from, match.to]).toEqual([end, end + 1]);
    expect(doc.slice(match.from, match.to)).toBe("\n");
  });

  it("has nothing to cover when an inline embed ends the very last line", () => {
    // Documented gap, as for an embed alone on the last line.
    const doc = "Als Einbettung: ![[1. Mose 49#14-15]]";
    expect(decorations(doc, doc.indexOf("![[") + 5, true)).toHaveLength(0);
  });

  it("does not cover the start of a second embed directly behind", () => {
    const doc = "Vorher\n\nSiehe ![[1. Mose 1#1]]![[1. Mose 1#2]] dazu.\n\nNachher";
    const ranges = decorations(doc, doc.indexOf("![[") + 5, true);
    // The first stays source with nothing behind it; the second, untouched by
    // the cursor, is replaced as always.
    expect(ranges.map((r) => doc.slice(r.from, r.to))).toEqual(["![[1. Mose 1#2]]"]);
  });

  it("covers a whole emoji, not half of it", () => {
    const doc = "Siehe ![[1. Mose 49#14-15]]😀 dazu.";
    const [match] = decorations(doc, doc.indexOf("![[") + 5, true);
    expect(doc.slice(match.from, match.to)).toBe("😀");
  });

  it("leaves an embed with no verse to Obsidian", () => {
    expect(decorations("![[1. Mose 49]]")).toHaveLength(0);
  });

  it("leaves ordinary notes, images and block references alone", () => {
    expect(decorations("![[Bild.png]]\n\n[[1. Mose 49#14]]\n\n![[Notiz#^abc]]")).toHaveLength(0);
  });

  it("finds the last embed of a long document too", () => {
    // The build used to run over the visible ranges only; anything outside
    // them, or exactly on a boundary, stayed unrendered.
    const doc = `${"Fülltext\n".repeat(5000)}![[1. Mose 49#14-15]]\n`;
    const match = decorations(doc);
    expect(match).toHaveLength(1);
    expect(match[0].block).toBe(true);
  });

  it("counts line starts correctly across several embeds", () => {
    const doc = "![[1. Mose 49#14]]\nText\n\nSiehe ![[Matthäus 24#14]] dort.\n![[Psalm 23#1-3]]";
    // Cursor on the text line — with nothing given it would sit at 0 and
    // touch the first embed, which would then rightly stay source.
    const match = decorations(doc, doc.indexOf("Text") + 2);

    expect(match.map((t) => doc.slice(t.from, t.to))).toEqual([
      "![[1. Mose 49#14]]",
      "![[Matthäus 24#14]]",
      "![[Psalm 23#1-3]]",
    ]);
    expect(match.map((t) => t.block)).toEqual([true, false, true]);
  });
});


/*
 * What sits in code is an example, not an embed.
 *
 * `buildDecorations` walked the document line by line and knew no context: a
 * `![[…#v]]` inside a fenced block or in backticks was replaced by the card,
 * in the fenced case as a block decoration in the middle of the fence. Reading
 * view showed the source at the same spot — the post-processor finds no
 * `.internal-embed` inside a rendered `<code>`. The same note looked different
 * in the two views, and it hit precisely the person who writes down in their
 * vault what the syntax is.
 */
describe("live preview — embed syntax as an example", () => {
  it("leaves a fenced code block alone", () => {
    const doc = [
      "So schreibt man eine Scripture-Karte:",
      "",
      "```markdown",
      "![[1. Mose 49#14-15]]",
      "```",
      "",
      "Fertig.",
    ].join("\n");
    expect(decorations(doc, 0)).toEqual([]);
  });

  it("leaves a tilde fence alone too", () => {
    const doc = ["~~~", "![[1. Mose 49#14-15]]", "~~~"].join("\n");
    expect(decorations(doc, 0)).toEqual([]);
  });

  it("leaves backticks alone", () => {
    const doc = "Die Syntax lautet `![[1. Mose 49#14-15]]` — nicht mehr.";
    expect(decorations(doc, 0)).toEqual([]);
  });

  it("resumes after the fence ends", () => {
    const doc = [
      "```",
      "![[1. Mose 49#14-15]]",
      "```",
      "",
      "![[Matthäus 24#14]]",
    ].join("\n");
    const match = decorations(doc, 0);
    expect(match).toHaveLength(1);
    expect(doc.slice(match[0].from, match[0].to)).toBe("![[Matthäus 24#14]]");
  });

  it("does not mistake a single backtick for a code span", () => {
    const doc = "Ein Apostroph ` und dann ![[1. Mose 49#14-15]] dazu.";
    const match = decorations(doc, 0);
    expect(match).toHaveLength(1);
    expect(match[0].block, "inside a paragraph it stays inline").toBe(false);
  });

  it("decorates embeds inside nested list items instead of mistaking indentation for code", () => {
    const doc = "- Punkt 1\n    - ![[1. Mose 49#14-15]]\n\t- ![[Matthäus 24#14]]";
    const match = decorations(doc, 0);
    expect(match.map((m) => doc.slice(m.from, m.to))).toEqual([
      "![[1. Mose 49#14-15]]",
      "![[Matthäus 24#14]]",
    ]);
  });

  it("skips YAML frontmatter", () => {
    const doc = "---\nverse: '![[1. Mose 49#14-15]]'\n---\n\n![[Psalm 23#1]]";
    const match = decorations(doc, 0);
    expect(match.map((m) => doc.slice(m.from, m.to))).toEqual(["![[Psalm 23#1]]"]);
  });

  it("does not let unclosed comment or math delimiters swallow the rest of the document", () => {
    for (const open of ["%% unclosed", "<!-- unclosed", "$$ unclosed"]) {
      const doc = `${open}\n\n![[1. Mose 49#14-15]]`;
      const match = decorations(doc, 0);
      expect(match.map((m) => doc.slice(m.from, m.to)), open).toEqual(["![[1. Mose 49#14-15]]"]);
    }
  });
});

/**
 * Ahead of Obsidian's own embed decoration.
 *
 * Obsidian places a replace decoration of its own on every `![[…]]` in live
 * preview — on exactly the range the card replaces, as a block when the embed
 * is alone on its line. Of two replace decorations on the same range
 * CodeMirror draws the one from the earlier source in the decorations facet,
 * and Obsidian's editor extensions sit in the state before a plugin's.
 *
 * That is how it looked in Obsidian 1.13.7, read off with the developer tools:
 * Obsidian's set at facet index 3, the card at index 4 on the same ranges, and
 * three native `.internal-embed` against zero cards in the DOM. Every test
 * above stayed green meanwhile — none of them had a competitor in the state.
 */
class ObsidianLikeEmbed extends WidgetType {
  override toDOM(): HTMLElement {
    return {} as HTMLElement;
  }
}

/** Replaces every `![[…]]` the way Obsidian's live preview does. */
function obsidianLikeEmbeds() {
  return StateField.define<DecorationSet>({
    create(state) {
      const builder = new RangeSetBuilder<Decoration>();
      const text = state.doc.toString();
      for (const match of text.matchAll(/!\[\[[^\]]+\]\]/g)) {
        const at = match.index ?? 0;
        const line = state.doc.lineAt(at);
        const alone = line.text.trim() === match[0];
        builder.add(
          alone ? line.from : at,
          alone ? line.to : at + match[0].length,
          Decoration.replace({ widget: new ObsidianLikeEmbed(), block: alone }),
        );
      }
      return builder.finish();
    },
    update: (value) => value,
    provide: (field) => EditorView.decorations.from(field),
  });
}

/** In facet order: whose widgets each decoration source carries. */
function sourceOrder(state: EditorState, doc: string): string[] {
  const order: string[] = [];
  for (const source of state.facet(EditorView.decorations)) {
    if (typeof source === "function") continue;
    let kind: string | null = null;
    source.between(0, doc.length, (_from, _to, value) => {
      const widget = (value as { spec?: { widget?: { ref?: unknown } } }).spec?.widget;
      if (widget) kind = widget.ref ? "card" : "obsidian";
    });
    if (kind) order.push(kind);
  }
  return order;
}

describe("live preview — ahead of Obsidian's own embed decoration", () => {
  it("comes first for an embed alone on its line", () => {
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
    const state = EditorState.create({
      doc,
      // Obsidian's extension first, the plugin's after — as in Obsidian.
      extensions: [editorLivePreviewField, obsidianLikeEmbeds(), erweiterung()],
    });
    expect(sourceOrder(state, doc)).toEqual(["card", "obsidian"]);
  });

  it("comes first for an embed inside a paragraph too", () => {
    const doc = "Siehe ![[1. Mose 1#2]] und weiter.";
    const state = EditorState.create({
      doc,
      extensions: [editorLivePreviewField, obsidianLikeEmbeds(), erweiterung()],
    });
    expect(sourceOrder(state, doc)).toEqual(["card", "obsidian"]);
  });

  it("still leaves an embed with no verse entirely to Obsidian", () => {
    // Precedence only matters where the card decorates at all.
    const doc = "![[1. Mose 49]]";
    const state = EditorState.create({
      doc,
      extensions: [editorLivePreviewField, obsidianLikeEmbeds(), erweiterung()],
    });
    expect(sourceOrder(state, doc)).toEqual(["obsidian"]);
  });
});

/**
 * Focused, with the cursor in the embed: covering Obsidian's embed below.
 *
 * Measured in Obsidian 1.13.7: with focus and the cursor on an embed alone on
 * its line, Obsidian shows the source and places a zero-width block widget at
 * the line end — for a verse range the error „“1-3” … nicht gefunden“ below
 * the source line. Offline, with CodeMirror's own `RangeSet.spans`, a
 * zero-length replacement at that spot did not hide it in any variant; a
 * replacement spanning the line break did. This is the check the view relies
 * on.
 */
function obsidianLikeEmbedBelowSource() {
  return StateField.define<DecorationSet>({
    create(state) {
      const builder = new RangeSetBuilder<Decoration>();
      for (let n = 1; n <= state.doc.lines; n++) {
        const line = state.doc.line(n);
        if (/^!\[\[[^\]]+\]\]$/.test(line.text.trim())) {
          builder.add(line.to, line.to, Decoration.widget({ widget: new ObsidianLikeEmbed(), block: true, side: 1 }));
        }
      }
      return builder.finish();
    },
    update: (value) => value,
    provide: (field) => EditorView.decorations.from(field),
  });
}

/** What the renderer would actually draw, in order. */
function drawn(state: EditorState, doc: string): string[] {
  const sets = state
    .facet(EditorView.decorations)
    .filter((source): source is DecorationSet => typeof source !== "function");
  const out: string[] = [];
  RangeSet.spans(sets, 0, doc.length, {
    span() {},
    point(from, to, value) {
      const widget = (value as { spec?: { widget?: { ref?: unknown } } }).spec?.widget;
      if (widget) out.push(`${widget.ref ? "card" : "obsidian"}@${from}-${to}`);
    },
  });
  return out;
}

describe("live preview — focused, cursor in the embed", () => {
  it("draws only the card below the source line, not Obsidian's embed", () => {
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
    const end = doc.indexOf("]]") + 2;
    const state = focus(
      EditorState.create({
        doc,
        selection: { anchor: doc.indexOf("![[") + 5 },
        extensions: [editorLivePreviewField, obsidianLikeEmbedBelowSource(), erweiterung()],
      }),
    );
    expect(drawn(state, doc)).toEqual([`card@${end}-${end + 1}`]);
  });

  it("would draw Obsidian's embed without the card — the test really sees it", () => {
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
    const end = doc.indexOf("]]") + 2;
    const state = EditorState.create({
      doc,
      extensions: [editorLivePreviewField, obsidianLikeEmbedBelowSource()],
    });
    expect(drawn(state, doc)).toEqual([`obsidian@${end}-${end}`]);
  });
});

/**
 * Focused, with the cursor in an embed inside a paragraph.
 *
 * Measured in Obsidian 1.13.7: Obsidian then shows the source and places a
 * zero-width *inline* widget directly at the embed's end (`120–120 zero side
 * 1`) — its own embed behind the source, for a verse range „nicht gefunden“.
 * There is no line break at that spot to replace. Whether replacing the
 * character after the embed hides the widget is exactly what `drawn` answers
 * with CodeMirror's own `RangeSet.spans`.
 */
function obsidianLikeEmbedBehindInlineSource() {
  return StateField.define<DecorationSet>({
    create(state) {
      const builder = new RangeSetBuilder<Decoration>();
      const text = state.doc.toString();
      for (const match of text.matchAll(/!\[\[[^\]]+\]\]/g)) {
        const at = match.index ?? 0;
        if (state.doc.lineAt(at).text.trim() === match[0]) continue;
        const end = at + match[0].length;
        builder.add(end, end, Decoration.widget({ widget: new ObsidianLikeEmbed(), side: 1 }));
      }
      return builder.finish();
    },
    update: (value) => value,
    provide: (field) => EditorView.decorations.from(field),
  });
}

function focusedInline(doc: string, withCard: boolean): EditorState {
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.indexOf("![[") + 5 },
    extensions: [
      editorLivePreviewField,
      obsidianLikeEmbedBehindInlineSource(),
      ...(withCard ? [erweiterung()] : []),
    ],
  });
  return focus(state);
}

describe("live preview — focused, cursor in an inline embed", () => {
  it("draws only the card behind the source mid-sentence, not Obsidian's embed", () => {
    const doc = "Siehe ![[1. Mose 49#14-15]] dazu.";
    const end = doc.indexOf("]]") + 2;
    expect(drawn(focusedInline(doc, true), doc)).toEqual([`card@${end}-${end + 1}`]);
  });

  it("draws only the card when the inline embed ends its line", () => {
    const doc = "Als Einbettung: ![[1. Mose 49#14-15]]\nweiter";
    const end = doc.indexOf("]]") + 2;
    expect(drawn(focusedInline(doc, true), doc)).toEqual([`card@${end}-${end + 1}`]);
  });

  it("would draw Obsidian's embed without the card — the test really sees it", () => {
    const doc = "Siehe ![[1. Mose 49#14-15]] dazu.";
    const end = doc.indexOf("]]") + 2;
    expect(drawn(focusedInline(doc, false), doc)).toEqual([`obsidian@${end}-${end}`]);
  });
});

/**
 * Focused, cursor one character before or after the embed — inside
 * `touchesSelection`'s ±1 padding, but not strictly inside it.
 *
 * Obsidian's own reveal does not extend to that padding (measured in
 * Obsidian 1.13.7): it draws its normal full embed there, exactly as when
 * unfocused, not source. `obsidianLikeEmbeds()` (above) models exactly that
 * unconditional full replacement — the real trigger for the bug this fixes,
 * not the zero-width widget `obsidianLikeEmbedBelowSource` /
 * `obsidianLikeEmbedBehindInlineSource` model for the strictly-inside case.
 */
function focusedAtBoundary(doc: string, anchor: number, withCard: boolean): EditorState {
  const state = EditorState.create({
    doc,
    selection: { anchor },
    extensions: [editorLivePreviewField, obsidianLikeEmbeds(), ...(withCard ? [erweiterung()] : [])],
  });
  return focus(state);
}

describe("live preview — cursor at the ±1 boundary of an embed alone on its line", () => {
  const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
  const start = doc.indexOf("![[");
  const end = doc.indexOf("]]") + 2;

  it("draws only the card, cursor one character before", () => {
    expect(drawn(focusedAtBoundary(doc, start - 1, true), doc)).toEqual([`card@${start}-${end}`]);
  });

  it("draws only the card, cursor one character after", () => {
    expect(drawn(focusedAtBoundary(doc, end + 1, true), doc)).toEqual([`card@${start}-${end}`]);
  });

  it("would draw Obsidian's embed without the card — the test really sees it", () => {
    expect(drawn(focusedAtBoundary(doc, start - 1, false), doc)).toEqual([`obsidian@${start}-${end}`]);
  });
});

describe("live preview — cursor at the ±1 boundary of a mid-sentence embed", () => {
  const doc = "Siehe ![[1. Mose 49#14-15]] dazu.";
  const start = doc.indexOf("![[");
  const end = doc.indexOf("]]") + 2;

  it("draws only the card, cursor one character before", () => {
    expect(drawn(focusedAtBoundary(doc, start - 1, true), doc)).toEqual([`card@${start}-${end}`]);
  });

  it("draws only the card, cursor one character after", () => {
    expect(drawn(focusedAtBoundary(doc, end + 1, true), doc)).toEqual([`card@${start}-${end}`]);
  });

  it("would draw Obsidian's embed without the card — the test really sees it", () => {
    expect(drawn(focusedAtBoundary(doc, end + 1, false), doc)).toEqual([`obsidian@${start}-${end}`]);
  });
});
