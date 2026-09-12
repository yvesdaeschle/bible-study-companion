import { App, MarkdownView, Modal, Notice, Platform, setIcon } from "obsidian";
import type { ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { parseReference, formatRef } from "../core/referenceParser";
import { parseChapter, extractVerseRange } from "../core/chapterParser";
import { plain } from "../core/highlightCodec";
import { chapterPath } from "../core/pathResolver";
import { translationLabel } from "../core/languageService";
import { buildLink, buildEmbed, buildQuote } from "../core/insertBuilders";
import { readChapter } from "../obsidian/vaultAccess";

type Aktion = "open" | "link" | "quote" | "embed";

/**
 * Bibelstelle suchen, ansehen, einfügen — from überall im Vault.
 *
 * Der Editor, in den eingefügt wird, wird beim Öffnen gemerkt. Sobald das
 * Modal den Fokus has, ist keine Notiz mehr „active“; without diese Notiz wüsste
 * das Modal beim Klick nicht mehr, wohin der Text soll.
 */
export class QuickInsertModal extends Modal {
  private eingabeEl!: HTMLInputElement;
  private statusEl!: HTMLElement;
  private previewEl!: HTMLElement;

  private reference: ScriptureRef | null = null;
  private verse: { number: number; text: string }[] = [];
  private loadRun = 0;
  /**
   * Das gerade laufende `read2()`.
   *
   * `read2()` setzt `this.reference` synchron, `this.verse` erst nach dem
   * Dateizugriff. `execute` prüfte nur `this.reference` — wer die vorbelegte
   * Stelle bestätigte, bevor die Kapiteldatei readBack war, bekam einen
   * Zitatblock without Verstext, without Meldung. Ausgerechnet der schnellste Weg
   * (Stelle markieren, Kürzel, bestätigen) ist der gefährdete, und für den ist
   * die Vorbelegung ja da.
   */
  private laden: Promise<void> = Promise.resolve();

  /** Der Editor, der beim Öffnen active war. */
  private readonly targetView: MarkdownView | null;

  constructor(
    app: App,
    private readonly settings: () => BibleStudySettings,
    private readonly openInReader: (ref: ScriptureRef) => void,
    /** Vorbelegung, z. B. aus der Auswahl im Editor. */
    private readonly vorbelegung = "",
  ) {
    super(app);
    this.targetView = app.workspace.getActiveViewOfType(MarkdownView);
  }

  override onOpen(): void {
    const { contentEl, modalEl } = this;
    modalEl.addClass("bsc-quick-modal");
    contentEl.empty();

    const eingabeZeile = contentEl.createDiv({ cls: "bsc-quick-input" });
    setIcon(eingabeZeile.createSpan({ cls: "bsc-quick-input-icon" }), "search");
    this.eingabeEl = eingabeZeile.createEl("input", {
      attr: {
        type: "text",
        placeholder: "Bibelstelle …  1mo 49:14-15 · gen 49:14 · mt 24:14",
      },
    });

    this.statusEl = contentEl.createDiv({ cls: "bsc-quick-status" });
    this.previewEl = contentEl.createDiv({ cls: "bsc-quick-preview" });

    this.buildButtons(contentEl.createDiv({ cls: "bsc-quick-actions" }));

    this.eingabeEl.addEventListener("input", () => void this.startReading());
    this.eingabeEl.addEventListener("keydown", (event) => this.beiTaste(event));

    this.eingabeEl.value = this.vorbelegung;
    void this.startReading();
    window.setTimeout(() => {
      this.eingabeEl.focus();
      this.eingabeEl.select();
    }, 0);
  }

  override onClose(): void {
    this.contentEl.empty();
  }

  // ------------------------------------------------------------------ Aufbau

  private buildButtons(bar: HTMLElement): void {
    const meta = Platform.isMacOS ? "⌘" : "Strg";
    const hasEditor = this.targetView?.editor != null;
    const buttons: [Aktion, string, string, string, boolean][] = [
      ["open", "book-open", "Im Bibelleser öffnen", hasEditor ? `${meta}G` : "↵", true],
      ["link", "link", "Als Link einfügen", hasEditor ? "↵" : "", false],
      ["quote", "quote", "Als Text-Zitat einfügen", hasEditor ? "⇧↵" : "", false],
      ["embed", "zap", "Als Einbettung einfügen", hasEditor ? `${meta}↵` : "", false],
    ];

    for (const [action, symbol, beschriftung, shortcut, betont] of buttons) {
      const button = bar.createEl("button", { cls: "bsc-quick-action" });
      if (betont) button.addClass("is-primary");
      if (!hasEditor && action !== "open") {
        button.addClass("is-disabled");
        button.setAttribute("title", "Keine Notiz offen zum Einfügen");
      }
      setIcon(button.createSpan(), symbol);
      button.createSpan({ text: beschriftung });
      if (shortcut) {
        button.createSpan({ cls: "bsc-quick-key", text: shortcut });
      }
      button.onclick = () => void this.execute(action);
    }
  }

  private beiTaste(event: KeyboardEvent): void {
    const meta = event.metaKey || event.ctrlKey;

    if (meta && event.key.toLowerCase() === "g") {
      event.preventDefault();
      void this.execute("open");
      return;
    }
    if (event.key !== "Enter") return;

    event.preventDefault();
    const hasEditor = this.targetView?.editor != null;
    if (meta) void this.execute("embed");
    else if (event.shiftKey) void this.execute("quote");
    else void this.execute(hasEditor ? "link" : "open");
  }

  // ------------------------------------------------------------------- Lesen

  /** Startet einen Lesevorgang und merkt ihn sich, damit `execute` warten kann. */
  private startReading(): Promise<void> {
    this.laden = this.read2();
    return this.laden;
  }

  private async read2(): Promise<void> {
    const input = this.eingabeEl.value;
    this.reference = parseReference(input);
    this.verse = [];

    // Ein späterer Tastendruck darf ein früheres Laden überholen.
    const run = ++this.loadRun;

    this.statusEl.empty();
    this.previewEl.empty();

    if (!input.trim()) {
      this.statusEl.createSpan({
        cls: "bsc-quick-hint",
        text: "Bibelstelle eingeben — Kurznamen, Aliase und Bereiche werden erkannt.",
      });
      this.previewEl.createDiv({ cls: "bsc-quick-none", text: "Noch keine Eingabe" });
      return;
    }

    if (!this.reference) {
      this.statusEl.createSpan({ cls: "bsc-quick-bad", text: "✕ nicht erkannt" });
      this.previewEl.createDiv({
        cls: "bsc-quick-none",
        text: `„${input}“ ist keine gültige Bibelstelle.`,
      });
      return;
    }

    const settings = this.settings();
    const path = chapterPath(this.reference.book, this.reference.chapter, settings.bibleFolder);

    this.statusEl.createSpan({ cls: "bsc-quick-ok", text: `✓ ${formatRef(this.reference)}` });
    this.statusEl.createEl("code", { text: `Buch ${this.reference.book.number}` });
    this.statusEl.createEl("code", { text: this.reference.book.shortName });
    this.statusEl.createEl("code", { text: path });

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
      return;
    }

    const chapter = parseChapter(markdown);
    const start = this.reference.startVerse ?? 1;
    const end = this.reference.endVerse ?? start;
    this.verse = extractVerseRange(chapter, start, end).map((v) => ({
      number: v.number,
      text: plain(v.text),
    }));

    if (this.verse.length === 0) {
      this.previewEl.createDiv({
        cls: "bsc-quick-none",
        text: `Vers ${start} steht nicht in ${this.reference.book.name} ${this.reference.chapter}.`,
      });
      return;
    }

    for (const verse of this.verse) {
      this.previewEl.createSpan({ cls: "bsc-quick-vnum", text: String(verse.number) });
      this.previewEl.createSpan({ text: `${verse.text} ` });
    }
  }

  // ---------------------------------------------------------------- Ausführen

  private async execute(action: Aktion): Promise<void> {
    // Erst zu Ende read3. Der Verstext des Zitats hängt daran, und ein
    // Tastendruck kommt schneller als eine kalte Datei.
    await this.laden;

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

    const editor = this.targetView?.editor;
    if (!editor) {
      new Notice("Keine Notiz offen — nur „Im Bibelleser öffnen“ ist möglich.");
      return;
    }

    let text: string;
    if (action === "link") text = buildLink(reference);
    else if (action === "embed") text = buildEmbed(reference);
    else {
      // Link und Einbettung brauchen nur die Stelle; das Zitat braucht den
      // Wortlaut. Steht der nicht zur Verfügung, wäre ein leerer Zitatblock
      // die falsche Antwort — der Status daneben sagt schon, woran es liegt.
      if (this.verse.length === 0) {
        new Notice(
          `Der Verstext zu ${formatRef(reference)} konnte nicht gelesen werden — ` +
            `kein Zitat eingefügt.`,
        );
        return;
      }
      text = buildQuote(reference, this.verse, translationLabel(this.settings().language));
    }

    this.close();
    editor.replaceSelection(text);
    // Nach dem Einfügen soll weitergeschrieben werden können.
    this.app.workspace.setActiveLeaf(this.targetView!.leaf, { focus: true });
  }
}
