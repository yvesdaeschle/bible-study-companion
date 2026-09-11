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
 * Bibelstelle suchen, ansehen, einfügen — von überall im Vault.
 *
 * Der Editor, in den eingefügt wird, wird beim Öffnen gemerkt. Sobald das
 * Modal den Fokus hat, ist keine Notiz mehr „aktiv“; ohne diese Notiz wüsste
 * das Modal beim Klick nicht mehr, wohin der Text soll.
 */
export class QuickInsertModal extends Modal {
  private eingabeEl!: HTMLInputElement;
  private statusEl!: HTMLElement;
  private vorschauEl!: HTMLElement;

  private stelle: ScriptureRef | null = null;
  private verse: { number: number; text: string }[] = [];
  private ladeLauf = 0;
  /**
   * Das gerade laufende `lese()`.
   *
   * `lese()` setzt `this.stelle` synchron, `this.verse` erst nach dem
   * Dateizugriff. `fuehreAus` prüfte nur `this.stelle` — wer die vorbelegte
   * Stelle bestätigte, bevor die Kapiteldatei gelesen war, bekam einen
   * Zitatblock ohne Verstext, ohne Meldung. Ausgerechnet der schnellste Weg
   * (Stelle markieren, Kürzel, bestätigen) ist der gefährdete, und für den ist
   * die Vorbelegung ja da.
   */
  private laden: Promise<void> = Promise.resolve();

  /** Der Editor, der beim Öffnen aktiv war. */
  private readonly zielAnsicht: MarkdownView | null;

  constructor(
    app: App,
    private readonly einstellungen: () => BibleStudySettings,
    private readonly imLeserOeffnen: (ref: ScriptureRef) => void,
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
    this.eingabeEl.addEventListener("keydown", (ereignis) => this.beiTaste(ereignis));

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

    for (const [aktion, symbol, beschriftung, kuerzel, betont] of knoepfe) {
      const knopf = leiste.createEl("button", { cls: "bsc-quick-action" });
      if (betont) knopf.addClass("is-primary");
      if (!hatEditor && aktion !== "open") {
        knopf.addClass("is-disabled");
        knopf.setAttribute("title", "Keine Notiz offen zum Einfügen");
      }
      setIcon(knopf.createSpan(), symbol);
      knopf.createSpan({ text: beschriftung });
      if (kuerzel) {
        knopf.createSpan({ cls: "bsc-quick-key", text: kuerzel });
      }
      knopf.onclick = () => void this.fuehreAus(aktion);
    }
  }

  private beiTaste(ereignis: KeyboardEvent): void {
    const meta = ereignis.metaKey || ereignis.ctrlKey;

    if (meta && ereignis.key.toLowerCase() === "g") {
      ereignis.preventDefault();
      void this.fuehreAus("open");
      return;
    }
    if (ereignis.key !== "Enter") return;

    ereignis.preventDefault();
    const hatEditor = this.zielAnsicht?.editor != null;
    if (meta) void this.fuehreAus("embed");
    else if (ereignis.shiftKey) void this.fuehreAus("quote");
    else void this.fuehreAus(hatEditor ? "link" : "open");
  }

  // ------------------------------------------------------------------- Lesen

  /** Startet einen Lesevorgang und merkt ihn sich, damit `fuehreAus` warten kann. */
  private starteLesen(): Promise<void> {
    this.laden = this.lese();
    return this.laden;
  }

  private async lese(): Promise<void> {
    const eingabe = this.eingabeEl.value;
    this.stelle = parseReference(eingabe);
    this.verse = [];

    // Ein späterer Tastendruck darf ein früheres Laden überholen.
    const lauf = ++this.ladeLauf;

    this.statusEl.empty();
    this.vorschauEl.empty();

    if (!eingabe.trim()) {
      this.statusEl.createSpan({
        cls: "bsc-quick-hint",
        text: "Bibelstelle eingeben — Kurznamen, Aliase und Bereiche werden erkannt.",
      });
      this.vorschauEl.createDiv({ cls: "bsc-quick-none", text: "Noch keine Eingabe" });
      return;
    }

    if (!this.stelle) {
      this.statusEl.createSpan({ cls: "bsc-quick-bad", text: "✕ nicht erkannt" });
      this.vorschauEl.createDiv({
        cls: "bsc-quick-none",
        text: `„${eingabe}“ ist keine gültige Bibelstelle.`,
      });
      return;
    }

    const einstellungen = this.einstellungen();
    const pfad = chapterPath(this.stelle.book, this.stelle.chapter, einstellungen.bibleFolder);

    this.statusEl.createSpan({ cls: "bsc-quick-ok", text: `✓ ${formatRef(this.stelle)}` });
    this.statusEl.createEl("code", { text: `Buch ${this.stelle.book.number}` });
    this.statusEl.createEl("code", { text: this.stelle.book.shortName });
    this.statusEl.createEl("code", { text: pfad });

    const markdown = await readChapter(
      this.app,
      this.stelle.book,
      this.stelle.chapter,
      einstellungen.bibleFolder,
    );
    if (lauf !== this.ladeLauf) return;

    if (markdown === null) {
      this.vorschauEl.createDiv({
        cls: "bsc-quick-none",
        text: "Die Kapiteldatei wurde nicht gefunden. Die Stelle bleibt trotzdem gültig.",
      });
      return;
    }

    const kapitel = parseChapter(markdown);
    const start = this.stelle.startVerse ?? 1;
    const ende = this.stelle.endVerse ?? start;
    this.verse = extractVerseRange(kapitel, start, ende).map((v) => ({
      number: v.number,
      text: plain(v.text),
    }));

    if (this.verse.length === 0) {
      this.vorschauEl.createDiv({
        cls: "bsc-quick-none",
        text: `Vers ${start} steht nicht in ${this.stelle.book.name} ${this.stelle.chapter}.`,
      });
      return;
    }

    for (const vers of this.verse) {
      this.vorschauEl.createSpan({ cls: "bsc-quick-vnum", text: String(vers.number) });
      this.vorschauEl.createSpan({ text: `${vers.text} ` });
    }
  }

  // ---------------------------------------------------------------- Ausführen

  private async fuehreAus(aktion: Aktion): Promise<void> {
    // Erst zu Ende lesen. Der Verstext des Zitats hängt daran, und ein
    // Tastendruck kommt schneller als eine kalte Datei.
    await this.laden;

    if (!this.stelle) {
      new Notice("Bitte zuerst eine gültige Bibelstelle eingeben.");
      return;
    }
    const stelle = this.stelle;

    if (aktion === "open") {
      this.close();
      this.imLeserOeffnen(stelle);
      return;
    }

    const editor = this.zielAnsicht?.editor;
    if (!editor) {
      new Notice("Keine Notiz offen — nur „Im Bibelleser öffnen“ ist möglich.");
      return;
    }

    let text: string;
    if (aktion === "link") text = buildLink(stelle);
    else if (aktion === "embed") text = buildEmbed(stelle);
    else {
      // Link und Einbettung brauchen nur die Stelle; das Zitat braucht den
      // Wortlaut. Steht der nicht zur Verfügung, wäre ein leerer Zitatblock
      // die falsche Antwort — der Status daneben sagt schon, woran es liegt.
      if (this.verse.length === 0) {
        new Notice(
          `Der Verstext zu ${formatRef(stelle)} konnte nicht gelesen werden — ` +
            `kein Zitat eingefügt.`,
        );
        return;
      }
      text = buildQuote(stelle, this.verse, translationLabel(this.einstellungen().language));
    }

    this.close();
    editor.replaceSelection(text);
    // Nach dem Einfügen soll weitergeschrieben werden können.
    this.app.workspace.setActiveLeaf(this.zielAnsicht!.leaf, { focus: true });
  }
}
