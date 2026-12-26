import { App, MarkdownView, Modal, Notice, Platform, setIcon } from "obsidian";
import type { ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { formatRef } from "../core/referenceParser";
import { parseLenient } from "../core/jumpInput";
import { buildEmbedViewModel } from "../core/embedViewModel";
import { endChapterOf } from "../core/refRange";
import { chapterPath } from "../core/pathResolver";
import { buildLink, buildEmbed, buildQuote, type QuoteVerse } from "../core/insertBuilders";
import { readChapter } from "../obsidian/vaultAccess";
import { bindVisualViewportHeight, isImeComposing, modalWindow, trapModalTab } from "../ui/dialog";

type Action = "open" | "link" | "quote" | "embed";

/**
 * Search, view and insert a scripture reference — from anywhere in the vault.
 *
 * The editor to insert into is remembered on opening. Once the modal has
 * focus, no note is "active" any more; without that note the modal would no
 * longer know where the text should go when clicked.
 */
export class QuickInsertModal extends Modal {
  private queryInput!: HTMLInputElement;
  private statusEl!: HTMLElement;
  private previewEl!: HTMLElement;
  private actionsEl: HTMLElement | null = null;

  private reference: ScriptureRef | null = null;
  private verse: QuoteVerse[] = [];
  private loadRun = 0;
  private debounceTimer: number | null = null;
  private focusTimer: number | null = null;
  private closed = false;
  private acting = false;
  private cleanupViewport: (() => void) | null = null;
  private onTrapKeydown: ((event: KeyboardEvent) => void) | null = null;
  /**
   * The `loadVerse()` currently in flight.
   *
   * `loadVerse()` sets `this.reference` synchronously but `this.verse` only after
   * the file access. `runAction` checked only `this.reference` — confirming the
   * prefilled reference before the chapter file had been read produced a quote
   * block with no verse text and no notice. The fastest route of all (select
   * the reference, shortcut, confirm) is the one at risk, and that is exactly
   * what the prefill is for.
   */
  private load: Promise<void> = Promise.resolve();

  /** The editor that was active when the modal opened. */
  private readonly targetView: MarkdownView | null;

  constructor(
    app: App,
    private readonly settings: () => BibleStudySettings,
    private readonly openInReader: (ref: ScriptureRef) => void,
    /** Prefill, e.g. from the selection in the editor. */
    private readonly prefill = "",
  ) {
    super(app);
    this.targetView = app.workspace.getActiveViewOfType(MarkdownView);
  }

  override onOpen(): void {
    const { contentEl, modalEl } = this;
    this.closed = false;
    this.acting = false;
    this.cleanupViewport?.();
    this.cleanupViewport = bindVisualViewportHeight(modalEl);

    modalEl.addClass("bsc-quick-modal");
    contentEl.empty();

    // A dialog with a name: the field alone said „Bibelstelle suchen oder einfügen“.
    modalEl.setAttribute("role", "dialog");
    modalEl.setAttribute("aria-modal", "true");
    modalEl.setAttribute("aria-label", "Bibelstelle einfügen");

    const inputRow = contentEl.createDiv({ cls: "bsc-quick-input" });
    setIcon(inputRow.createSpan({ cls: "bsc-quick-input-icon" }), "search");
    this.queryInput = inputRow.createEl("input", {
      attr: {
        type: "text",
        placeholder: "Bibelstelle …  1mo 49:14-15 · gen 49:14 · mt 24:14",
        "aria-label": "Bibelstelle suchen oder einfügen",
        enterkeyhint: "go",
      },
    });

    // Recognised or not is said as it changes, for a screen reader too.
    this.statusEl = contentEl.createDiv({ cls: "bsc-quick-status", attr: { "aria-live": "polite" } });
    this.previewEl = contentEl.createDiv({ cls: "bsc-quick-preview" });

    this.actionsEl = contentEl.createDiv({ cls: "bsc-quick-actions" });
    this.buildButtons(this.actionsEl);

    const win = modalWindow(modalEl);
    this.queryInput.addEventListener("input", () => {
      if (this.debounceTimer !== null) {
        win.clearTimeout(this.debounceTimer);
      }
      this.debounceTimer = win.setTimeout(() => {
        this.debounceTimer = null;
        void this.startReading();
      }, 100);
    });
    this.queryInput.addEventListener("keydown", (event) => this.onKey(event));

    if (this.onTrapKeydown) modalEl.removeEventListener("keydown", this.onTrapKeydown);
    this.onTrapKeydown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || isImeComposing(event)) return;
      trapModalTab(modalEl, event);
    };
    modalEl.addEventListener("keydown", this.onTrapKeydown);

    this.queryInput.value = this.prefill;
    void this.startReading();
    if (this.focusTimer !== null) win.clearTimeout(this.focusTimer);
    this.focusTimer = win.setTimeout(() => {
      this.focusTimer = null;
      if (this.closed) return;
      this.queryInput.focus();
      if (typeof this.queryInput.select === "function") this.queryInput.select();
    }, 0);
  }

  override onClose(): void {
    const win = modalWindow(this.modalEl);
    this.closed = true;
    this.loadRun++;
    if (this.debounceTimer !== null) {
      win.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.focusTimer !== null) {
      win.clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    if (this.onTrapKeydown) {
      this.modalEl.removeEventListener("keydown", this.onTrapKeydown);
      this.onTrapKeydown = null;
    }
    this.cleanupViewport?.();
    this.cleanupViewport = null;
    this.contentEl.empty();
  }

  // ------------------------------------------------------------------- Build

  private buildButtons(bar: HTMLElement): void {
    const meta = usesCommandKey() ? "⌘" : "Strg";
    const hasEditor = this.targetView?.editor != null;
    const buttons: [Action, string, string, string, boolean][] = [
      // The filled button is the one Enter runs: with a note open that is the link.
      ["open", "book-open", "In der Bibel öffnen", hasEditor ? `${meta}G` : "↵", !hasEditor],
      ["link", "link", "Als Link einfügen", hasEditor ? "↵" : "", hasEditor],
      ["quote", "quote", "Als Text-Zitat einfügen", hasEditor ? "⇧↵" : "", false],
      ["embed", "zap", "Als Einbettung einfügen", hasEditor ? `${meta}↵` : "", false],
    ];

    for (const [action, symbol, caption, shortcut, emphasised] of buttons) {
      const button = bar.createEl("button", { cls: "bsc-quick-action" });
      if (emphasised) button.addClass("is-primary");
      if (!hasEditor && action !== "open") {
        button.addClass("is-disabled");
        button.setAttribute("aria-disabled", "true");
        button.setAttribute("title", "Keine Notiz offen zum Einfügen");
      }
      setIcon(button.createSpan(), symbol);
      button.createSpan({ text: caption });
      if (shortcut) {
        button.createSpan({ cls: "bsc-quick-key", text: shortcut });
      }
      button.onclick = () => void this.runAction(action);
    }
  }

  private onKey(event: KeyboardEvent): void {
    if (isImeComposing(event)) return;
    const meta = event.metaKey || event.ctrlKey;

    if (meta && !event.altKey && event.key.toLowerCase() === "g") {
      event.preventDefault();
      void this.runAction("open");
      return;
    }
    if (event.key !== "Enter") return;

    event.preventDefault();
    const hasEditor = this.targetView?.editor != null;
    if (meta) void this.runAction("embed");
    else if (event.shiftKey) void this.runAction("quote");
    else void this.runAction(hasEditor ? "link" : "open");
  }

  /**
   * Without a recognised passage the actions wait: the filled button looked
   * ready and its click ended in a notice (critique 5.12). A button disabled
   * for want of an open note stays so.
   */
  private markWaiting(waiting: boolean): void {
    this.actionsEl?.toggleClass("is-waiting", waiting);
    for (const button of Array.from(this.actionsEl?.querySelectorAll<HTMLElement>(".bsc-quick-action") ?? [])) {
      if (button.hasClass("is-disabled")) continue;
      if (waiting) button.setAttribute("aria-disabled", "true");
      else button.removeAttribute("aria-disabled");
    }
  }

  // ----------------------------------------------------------------- Reading

  /** Starts a read and remembers it so `runAction` can wait for it. */
  private startReading(): Promise<void> {
    this.load = this.loadVerse();
    return this.load;
  }

  private async loadVerse(): Promise<void> {
    const input = this.queryInput.value;
    const read = parseLenient(input);
    this.reference = read.ref;
    this.verse = [];

    // A later keystroke may overtake an earlier load.
    const run = ++this.loadRun;

    this.statusEl.empty();
    this.previewEl.empty();
    this.markWaiting(!this.reference);

    if (!input.trim()) {
      // One line says it; „Noch keine Eingabe“ beneath it said it again.
      this.statusEl.createSpan({
        cls: "bsc-quick-hint",
        text: "Bibelstelle eingeben — Kurznamen, Aliase und Bereiche werden erkannt.",
      });
      return;
    }

    if (!this.reference) {
      this.statusEl.createSpan({ cls: "bsc-quick-bad", text: "✕ nicht erkannt" });
      this.previewEl.createDiv({
        cls: "bsc-quick-none",
        text: read.problem ?? `„${input}“ ist keine gültige Bibelstelle.`,
      });
      return;
    }

    const settings = this.settings();
    const path = chapterPath(this.reference.book, this.reference.chapter, settings.bibleFolder);

    // The passage, in words. Book number, short name and file path were the
    // program's view of it; the path helps only when the file is missing.
    this.statusEl.createSpan({ cls: "bsc-quick-ok", text: `✓ ${formatRef(this.reference)}` });

    const markdown = await readChapter(
      this.app,
      this.reference.book,
      this.reference.chapter,
      settings.bibleFolder,
    );
    if (run !== this.loadRun) return;

    if (markdown === null) {
      this.previewEl.createDiv({
        cls: "bsc-quick-none",
        text: "Die Kapiteldatei wurde nicht gefunden. Die Stelle bleibt trotzdem gültig.",
      });
      this.previewEl.createEl("code", { text: path });
      return;
    }

    const start = this.reference.startVerse ?? 1;
    // A passage across chapters reads the following chapter files too; the
    // card's model knows how to put them together.
    const laterChapters = new Map<number, string | null>();
    for (let chapter = this.reference.chapter + 1; chapter <= endChapterOf(this.reference); chapter++) {
      laterChapters.set(chapter, await readChapter(this.app, this.reference.book, chapter, settings.bibleFolder));
      if (run !== this.loadRun) return;
    }
    const model = buildEmbedViewModel(this.reference, markdown, laterChapters);
    this.verse = model.verses.map((v) => ({
      number: v.number,
      text: v.text,
      ...(v.chapter !== this.reference!.chapter ? { chapter: v.chapter } : {}),
    }));

    if (this.verse.length === 0) {
      // Not a success: „✓ Johannes 3:99“ stood above „Vers 99 steht nicht …“,
      // and only the line with the tick was announced (critique 5.12).
      this.statusEl.empty();
      this.statusEl.createSpan({
        cls: "bsc-quick-bad",
        text: `✕ Vers ${start} steht nicht in ${this.reference.book.name} ${this.reference.chapter}`,
      });
      return;
    }

    let previousChapter: number | undefined;
    for (const verse of this.verse) {
      const enters = verse.chapter !== undefined && verse.chapter !== previousChapter;
      previousChapter = verse.chapter;
      this.previewEl.createSpan({
        cls: "bsc-quick-vnum",
        text: enters ? `${verse.chapter}:${verse.number}` : String(verse.number),
      });
      this.previewEl.createSpan({ text: `${verse.text} ` });
    }
  }

  // --------------------------------------------------------------- Executing

  private isTargetViewAttached(): boolean {
    const view = this.targetView;
    if (!view?.editor) return false;
    const container = (view as { containerEl?: { isConnected?: boolean } }).containerEl;
    if (container && container.isConnected === false) return false;
    const leaf = (view as { leaf?: unknown }).leaf;
    const ws = this.app.workspace as { getLeavesOfType?: (type: string) => unknown[] } | undefined;
    if (leaf && typeof ws?.getLeavesOfType === "function") {
      const leaves = ws.getLeavesOfType("markdown");
      if (!leaves.includes(leaf)) return false;
    }
    return true;
  }

  private async runAction(action: Action): Promise<void> {
    if (this.acting || this.closed) return;
    this.acting = true;
    try {
      // Flush any pending input debounce so ⌘G and button clicks act on the
      // current query rather than a stale passage.
      if (this.debounceTimer !== null) {
        modalWindow(this.modalEl).clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
        void this.startReading();
      }
      // Finish reading first. The quote's verse text depends on it, and a
      // keystroke arrives faster than a cold file.
      await this.load;
      if (this.closed) return;

      if (!this.reference) {
        new Notice("Bitte zuerst eine gültige Bibelstelle eingeben.");
        return;
      }
      const reference = this.reference;

      if (action === "open") {
        this.close();
        this.openInReader(reference);
        return;
      }

      if (!this.isTargetViewAttached()) {
        new Notice("Keine Notiz offen — nur „In der Bibel öffnen“ ist möglich.");
        return;
      }
      const editor = this.targetView!.editor;

      let text: string;
      if (action === "link") text = buildLink(reference);
      else if (action === "embed") text = buildEmbed(reference);
      else {
        // Link and embed need only the reference; the quote needs the wording.
        // When that is unavailable an empty quote block would be the wrong
        // answer — the status beside it already says what the matter is.
        if (this.verse.length === 0) {
          new Notice(
            `Der Verstext zu ${formatRef(reference)} konnte nicht gelesen werden — ` +
              `kein Zitat eingefügt.`,
            0,
          );
          return;
        }
        text = buildQuote(reference, this.verse);
      }

      this.close();
      editor.replaceSelection(text);
      // After inserting, writing should be able to continue.
      this.app.workspace.setActiveLeaf(this.targetView!.leaf, { focus: true });
    } finally {
      this.acting = false;
    }
  }
}

function usesCommandKey(): boolean {
  const p = Platform as { isMacOS?: boolean; isIosApp?: boolean; isPhone?: boolean };
  if (p.isMacOS) return true;
  return Boolean(p.isIosApp && !p.isPhone);
}
