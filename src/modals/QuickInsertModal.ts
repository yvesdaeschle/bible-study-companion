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
 * Modal den Fokus hat, ist keine Notiz mehr „active“; ohne diese Notiz wüsste
 * das Modal beim Klick nicht mehr, wohin der Text soll.
 */
export class QuickInsertModal extends Modal {
  private eingabeEl!: HTMLInputElement;
  private statusEl!: HTMLElement;
  private vorschauEl!: HTMLElement;

  private reference: ScriptureRef | null = null;
  private verse: { number: number; text: string }[] = [];
  private ladeLauf = 0;
  /**
   * Das gerade laufende `lese()`.
   *
   * `lese()` setzt `this.reference` synchron, `this.verse` erst nach dem
   * Dateizugriff. `execute` prüfte nur `this.reference` — wer die vorbelegte
   * Stelle bestätigte, bevor die Kapiteldatei gelesen war, bekam einen
   * Zitatblock ohne Verstext, ohne Meldung. Ausgerechnet der schnellste Weg
   * (Stelle markieren, Kürzel, bestätigen) ist der gefährdete, und für den ist
   * die Vorbelegung ja da.
   */
  private laden: Promise<void> = Promise.resolve();

  /** Der Editor, der beim Öffnen active war. */
  private readonly zielAnsicht: MarkdownView | null;

  constructor(
    app: App,
    private readonly settings: () => BibleStudySettings,
    private readonly openInReader: (ref: ScriptureRef) => void,
    /** Vorbelegung, z. B. aus der Auswahl im Editor. */
    private readonly vorbelegung = "",
  ) {
    super(app);
    this.zielAnsicht = app.workspace.getActiveViewOfType(MarkdownView);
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
    this.vorschauEl = contentEl.createDiv({ cls: "bsc-quick-preview" });

    this.baueKnoepfe(contentEl.createDiv({ cls: "bsc-quick-actions" }));

    this.eingabeEl.addEventListener("input", () => void this.starteLesen());
    this.eingabeEl.addEventListener("keydown", (event) => this.beiTaste(event));

    this.eingabeEl.value = this.vorbelegung;
    void this.starteLesen();
    window.setTimeout(() => {
      this.eingabeEl.focus();
      this.eingabeEl.select();
    }, 0);
  }

  override onClose(): void {
    this.contentEl.empty();
  }

  // ------------------------------------------------------------------ Aufbau

  private baueKnoepfe(leiste: HTMLElement): void {
    const meta = Platform.isMacOS ? "⌘" : "Strg";
    const hatEditor = this.zielAnsicht?.editor != null;
    const knoepfe: [Aktion, string, string, string, boolean][] = [
      ["open", "book-open", "Im Bibelleser öffnen", hatEditor ? `${meta}G` : "↵", true],
      ["link", "link", "Als Link einfügen", hatEditor ? "↵" : "", false],
      ["quote", "quote", "Als Text-Zitat einfügen", hatEditor ? "⇧↵" : "", false],
      ["embed", "zap", "Als Einbettung einfügen", hatEditor ? `${meta}↵` : "", false],
    ];

    for (const [action, symbol, beschriftung, kuerzel, betont] of knoepfe) {
      const button = leiste.createEl("button", { cls: "bsc-quick-action" });
      if (betont) button.addClass("is-primary");
      if (!hatEditor && action !== "open") {
        button.addClass("is-disabled");
        button.setAttribute("title", "Keine Notiz offen zum Einfügen");
      }
      setIcon(button.createSpan(), symbol);
      button.createSpan({ text: beschriftung });
      if (kuerzel) {
        button.createSpan({ cls: "bsc-quick-key", text: kuerzel });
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
    const hatEditor = this.zielAnsicht?.editor != null;
    if (meta) void this.execute("embed");
    else if (event.shiftKey) void this.execute("quote");
    else void this.execute(hatEditor ? "link" : "open");
  }

  // ------------------------------------------------------------------- Lesen

  /** Startet einen Lesevorgang und merkt ihn sich, damit `execute` warten kann. */
  private starteLesen(): Promise<void> {
    this.laden = this.lese();
    return this.laden;
  }

  private async lese(): Promise<void> {
    const input = this.eingabeEl.value;
    this.reference = parseReference(input);
    this.verse = [];

    // Ein späterer Tastendruck darf ein früheres Laden überholen.
    const run = ++this.ladeLauf;

    this.statusEl.empty();
    this.vorschauEl.empty();

    if (!input.trim()) {
      this.statusEl.createSpan({
        cls: "bsc-quick-hint",
        text: "Bibelstelle eingeben — Kurznamen, Aliase und Bereiche werden erkannt.",
      });
      this.vorschauEl.createDiv({ cls: "bsc-quick-none", text: "Noch keine Eingabe" });
      return;
    }

    if (!this.reference) {
      this.statusEl.createSpan({ cls: "bsc-quick-bad", text: "✕ nicht erkannt" });
      this.vorschauEl.createDiv({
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
    if (run !== this.ladeLauf) return;

    if (markdown === null) {
      this.vorschauEl.createDiv({
        cls: "bsc-quick-none",
        text: "Die Kapiteldatei wurde nicht gefunden. Die Stelle bleibt trotzdem gültig.",
      });
      return;
    }

    const kapitel = parseChapter(markdown);
    const start = this.reference.startVerse ?? 1;
    const end = this.reference.endVerse ?? start;
    this.verse = extractVerseRange(kapitel, start, end).map((v) => ({
      number: v.number,
      text: plain(v.text),
    }));

    if (this.verse.length === 0) {
      this.vorschauEl.createDiv({
        cls: "bsc-quick-none",
        text: `Vers ${start} steht nicht in ${this.reference.book.name} ${this.reference.chapter}.`,
      });
      return;
    }

    for (const vers of this.verse) {
      this.vorschauEl.createSpan({ cls: "bsc-quick-vnum", text: String(vers.number) });
      this.vorschauEl.createSpan({ text: `${vers.text} ` });
    }
  }

  // ---------------------------------------------------------------- Ausführen

  private async execute(action: Aktion): Promise<void> {
    // Erst zu Ende lesen. Der Verstext des Zitats hängt daran, und ein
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

    const editor = this.zielAnsicht?.editor;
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
    this.app.workspace.setActiveLeaf(this.zielAnsicht!.leaf, { focus: true });
  }
}
