import { App, Notice, TFile, setIcon } from "obsidian";
import type { BibleBook, HighlightColor, ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { formatRef } from "../core/referenceParser";
import { noteBodyPreview } from "../core/snippetExtractor";
import { parse as parseHighlights } from "../core/highlightCodec";
import type { VaultVerseIndexer, MentionHit, VerseNoteHit } from "../indexers/VaultVerseIndexer";
import { createVerseNote, oeffneNotiz, oeffneBeiZeile } from "../obsidian/noteManager";

/**
 * „Persönliches Studium“ — der Bereich neben dem Bibeltext.
 *
 * Ein einziger, fortlaufender Strom: erst die eigenen Notizen zum Vers, dann
 * die Erwähnungen im übrigen Vault. Bewusst ohne Reiter — wer beim Studium
 * zwischen zwei Karteikästen umschalten muss, verliert den Faden.
 *
 * Notizen lassen sich hier bearbeiten, ohne die Bibel zu verlassen. Bei einem
 * Verswechsel mit offenem Feld wird gespeichert, nicht verworfen.
 */
export class StudyPane {
  private wurzelEl: HTMLElement;
  private titelEl!: HTMLElement;
  private stromEl!: HTMLElement;

  private book: BibleBook | null = null;
  private chapter = 0;
  private verse: number | null = null;

  /** Pfad der Notiz, die gerade bearbeitet wird. */
  private bearbeitet: string | null = null;
  private entwurf = "";

  constructor(
    private readonly app: App,
    container: HTMLElement,
    private readonly einstellungen: () => BibleStudySettings,
    private readonly indexer: VaultVerseIndexer,
    /** Liefert den Verstext ohne Auszeichnung, für neue Notizen. */
    private readonly verstextGeben: (verse: number) => string | null,
    /** Liefert den rohen Verstext mit Auszeichnung, für die Kartenfarbe. */
    private readonly rohtextGeben: (verse: number) => string | null,
  ) {
    this.wurzelEl = container.createDiv({ cls: "bsc-study" });
    this.baueGeruest();
  }

  private baueGeruest(): void {
    const kopf = this.wurzelEl.createDiv({ cls: "bsc-study-head" });
    setIcon(kopf.createSpan({ cls: "bsc-study-icon" }), "book-open");
    const beschriftung = kopf.createDiv({ cls: "bsc-study-labels" });
    beschriftung.createDiv({ cls: "bsc-study-kicker", text: "Persönliches Studium" });
    this.titelEl = beschriftung.createDiv({
      cls: "bsc-study-ref",
      text: "Kein Vers ausgewählt",
    });

    this.stromEl = this.wurzelEl.createDiv({ cls: "bsc-study-scroll" });
  }

  /** Setzt den Vers, auf den sich der Bereich bezieht. */
  async setVerse(book: BibleBook, chapter: number, verse: number | null): Promise<void> {
    const wechsel = this.book?.number !== book.number || this.chapter !== chapter || this.verse !== verse;
    if (wechsel) await this.sichereEntwurf();

    this.book = book;
    this.chapter = chapter;
    this.verse = verse;
    await this.zeichne();
  }

  /** Zeichnet neu, ohne den Vers zu wechseln. */
  async refresh(): Promise<void> {
    await this.zeichne();
  }

  private stelle(): ScriptureRef | null {
    if (!this.book || this.verse === null) return null;
    return {
      book: this.book,
      chapter: this.chapter,
      startVerse: this.verse,
      endVerse: this.verse,
    };
  }

  private async zeichne(): Promise<void> {
    const stelle = this.stelle();
    this.titelEl.setText(stelle ? formatRef(stelle) : "Kein Vers ausgewählt");
    this.stromEl.empty();

    if (!stelle || !this.book || this.verse === null) {
      this.stromEl.createDiv({
        cls: "bsc-study-empty",
        text: "Einen Vers anklicken, um Notizen und Erwähnungen zu sehen.",
      });
      return;
    }

    const notizen = this.indexer.notesFor(this.book, this.chapter, this.verse);
    const erwaehnungen = this.indexer.mentionsFor(this.book, this.chapter, this.verse);

    await this.zeichneNotizen(notizen, stelle);
    this.zeichneErwaehnungen(erwaehnungen);
  }

  // ------------------------------------------------------------- Versnotizen

  private async zeichneNotizen(notizen: VerseNoteHit[], stelle: ScriptureRef): Promise<void> {
    const bereich = this.abschnitt("Notizen zum Vers", notizen.length);

    for (const notiz of notizen) {
      await this.zeichneNotizkarte(bereich, notiz);
    }

    const anlegen = bereich.createEl("button", { cls: "bsc-dashed" });
    setIcon(anlegen.createSpan(), "plus");
    anlegen.createSpan({ text: "Notiz erstellen" });
    anlegen.onclick = () => void this.legeNotizAn(stelle);
  }

  private async zeichneNotizkarte(bereich: HTMLElement, notiz: VerseNoteHit): Promise<void> {
    const inhalt = await this.app.vault.cachedRead(notiz.file);
    const wirdBearbeitet = this.bearbeitet === notiz.file.path;

    const karte = bereich.createDiv({ cls: "bsc-card" });
    if (wirdBearbeitet) karte.addClass("is-editing");

    // Die Kartenfarbe wird nicht gespeichert, sondern jedes Mal aus dem
    // Bibeltext ermittelt — so folgt sie einem Farbwechsel sofort.
    const farbe = this.farbeDerMarkierung(notiz.highlight);
    if (farbe) karte.dataset.color = farbe;

    const kopf = karte.createDiv({ cls: "bsc-card-head" });
    setIcon(kopf.createSpan({ cls: "bsc-card-icon" }), "notebook-pen");
    kopf.createSpan({ cls: "bsc-card-title", text: notiz.file.basename, attr: { title: notiz.file.path } });

    if (wirdBearbeitet) {
      const speichern = kopf.createEl("button", {
        cls: "bsc-card-act is-ok",
        attr: { "aria-label": "Speichern (⌘↵)" },
      });
      setIcon(speichern, "check");
      speichern.onclick = () => void this.speichereEntwurf();

      const verwerfen = kopf.createEl("button", {
        cls: "bsc-card-act",
        attr: { "aria-label": "Verwerfen (Esc)" },
      });
      setIcon(verwerfen, "x");
      verwerfen.onclick = () => void this.verwirfEntwurf();
    } else {
      const bearbeiten = kopf.createEl("button", {
        cls: "bsc-card-act",
        attr: { "aria-label": "Hier bearbeiten" },
      });
      setIcon(bearbeiten, "pencil");
      bearbeiten.onclick = () => void this.beginneBearbeitung(notiz.file, inhalt);

      const oeffnen = kopf.createEl("button", {
        cls: "bsc-card-act",
        attr: { "aria-label": "In Obsidian öffnen" },
      });
      setIcon(oeffnen, "external-link");
      oeffnen.onclick = () => void oeffneNotiz(this.app, notiz.file);
    }

    if (notiz.highlight) {
      karte.createEl("blockquote", { cls: "bsc-card-quote", text: notiz.highlight });
    }

    if (wirdBearbeitet) {
      const feld = karte.createEl("textarea", { cls: "bsc-card-edit" });
      feld.value = this.entwurf;
      feld.addEventListener("input", () => {
        this.entwurf = feld.value;
        feld.style.height = "auto";
        feld.style.height = `${feld.scrollHeight}px`;
      });
      feld.addEventListener("keydown", (ereignis) => {
        if ((ereignis.metaKey || ereignis.ctrlKey) && ereignis.key === "Enter") {
          ereignis.preventDefault();
          void this.speichereEntwurf();
        }
        if (ereignis.key === "Escape") {
          ereignis.preventDefault();
          ereignis.stopPropagation();
          void this.verwirfEntwurf();
        }
      });
      const hinweis = karte.createDiv({ cls: "bsc-card-hint" });
      hinweis.createSpan({ text: "⌘↵ speichern" });
      hinweis.createSpan({ text: "Esc verwerfen" });

      window.setTimeout(() => {
        feld.focus();
        feld.setSelectionRange(feld.value.length, feld.value.length);
        feld.style.height = "auto";
        feld.style.height = `${feld.scrollHeight}px`;
      }, 0);
    } else {
      const vorschau = noteBodyPreview(inhalt);
      karte.createDiv({
        cls: vorschau ? "bsc-card-body" : "bsc-card-body is-empty",
        text: vorschau || "Noch nichts geschrieben.",
      });
    }
  }

  /** Sucht die Farbe der Markierung im aktuellen Bibeltext. */
  private farbeDerMarkierung(markierung?: string): HighlightColor | null {
    if (!markierung || this.verse === null) return null;
    const roh = this.rohtextGeben(this.verse);
    if (!roh) return null;
    const treffer = parseHighlights(roh).find((s) => s.color && s.text === markierung);
    return treffer?.color ?? null;
  }

  // ---------------------------------------------------------- Bearbeitung

  private async beginneBearbeitung(datei: TFile, inhalt: string): Promise<void> {
    await this.sichereEntwurf();
    this.bearbeitet = datei.path;
    // Bearbeitet wird der ganze Dateiinhalt — Frontmatter und Zitat
    // eingeschlossen, damit nichts verloren geht, was der Nutzer nicht sieht.
    this.entwurf = inhalt;
    await this.zeichne();
  }

  private async speichereEntwurf(): Promise<void> {
    await this.sichereEntwurf();
    await this.zeichne();
  }

  private async verwirfEntwurf(): Promise<void> {
    this.bearbeitet = null;
    this.entwurf = "";
    await this.zeichne();
  }

  /** Schreibt einen offenen Entwurf zurück, falls er sich geändert hat. */
  private async sichereEntwurf(): Promise<void> {
    if (!this.bearbeitet) return;
    const pfad = this.bearbeitet;
    this.bearbeitet = null;

    const datei = this.app.vault.getAbstractFileByPath(pfad);
    if (!(datei instanceof TFile)) return;

    const bisher = await this.app.vault.read(datei);
    if (bisher !== this.entwurf && this.entwurf.trim() !== "") {
      await this.app.vault.modify(datei, this.entwurf);
      new Notice(`Gespeichert: ${datei.basename}`);
    }
    this.entwurf = "";
  }

  private async legeNotizAn(stelle: ScriptureRef): Promise<void> {
    const verstext = this.verstextGeben(stelle.startVerse ?? 1);
    if (!verstext) {
      new Notice("Der Verstext konnte nicht gelesen werden.");
      return;
    }
    await createVerseNote(this.app, this.einstellungen(), stelle, verstext);
  }

  // -------------------------------------------------------------- Erwähnungen

  private zeichneErwaehnungen(erwaehnungen: MentionHit[]): void {
    const bereich = this.abschnitt("Erwähnungen im Vault", erwaehnungen.length);

    if (erwaehnungen.length === 0) {
      bereich.createDiv({
        cls: "bsc-study-hint",
        text: "Keine weiteren Notizen zitieren diesen Vers.",
      });
      return;
    }

    for (const treffer of erwaehnungen) {
      const karte = bereich.createDiv({ cls: "bsc-card" });

      const kopf = karte.createDiv({ cls: "bsc-card-head" });
      setIcon(kopf.createSpan({ cls: "bsc-card-icon" }), "file-text");
      // Bewusst nur der Dateiname, kein Ordnerpfad — das lenkt nur ab.
      kopf.createSpan({
        cls: "bsc-card-title",
        text: treffer.file.basename,
        attr: { title: treffer.file.path },
      });

      this.zeichneAuszug(karte, treffer);

      const fuss = karte.createDiv({ cls: "bsc-card-foot" });
      const springen = fuss.createEl("button", { cls: "bsc-chip" });
      setIcon(springen.createSpan(), "pin");
      springen.createSpan({ text: `Zeile ${treffer.mention.line} anspringen` });
      springen.onclick = () => void oeffneBeiZeile(this.app, treffer.file, treffer.mention.line);

      const tab = fuss.createEl("button", { cls: "bsc-chip" });
      setIcon(tab.createSpan(), "external-link");
      tab.createSpan({ text: "In neuem Tab öffnen" });
      tab.onclick = () => void oeffneNotiz(this.app, treffer.file);
    }
  }

  /** Auszug mit hervorgehobener Bibelstelle. */
  private zeichneAuszug(karte: HTMLElement, treffer: MentionHit): void {
    const koerper = karte.createDiv({ cls: "bsc-card-body" });
    const { text, matchStart, matchEnd, truncatedBefore, truncatedAfter } = treffer.snippet;

    if (truncatedBefore) koerper.createSpan({ cls: "bsc-ellipsis", text: "… " });
    koerper.createSpan({ text: text.slice(0, matchStart) });
    koerper.createSpan({ cls: "bsc-mention", text: text.slice(matchStart, matchEnd) });
    koerper.createSpan({ text: text.slice(matchEnd) });
    if (truncatedAfter) koerper.createSpan({ cls: "bsc-ellipsis", text: " …" });
  }

  // ------------------------------------------------------------------ Gerüst

  private abschnitt(beschriftung: string, anzahl: number): HTMLElement {
    const bereich = this.stromEl.createDiv({ cls: "bsc-section" });
    const kopf = bereich.createEl("button", { cls: "bsc-section-head" });
    setIcon(kopf.createSpan({ cls: "bsc-section-chevron" }), "chevron-down");
    kopf.createSpan({ text: beschriftung });
    kopf.createSpan({ cls: "bsc-section-count", text: String(anzahl) });

    const koerper = bereich.createDiv({ cls: "bsc-section-body" });
    kopf.onclick = () => bereich.toggleClass("is-collapsed", !bereich.hasClass("is-collapsed"));
    return koerper;
  }

  /** Vor dem Schliessen der Ansicht: nichts Ungespeichertes zurücklassen. */
  async dispose(): Promise<void> {
    await this.sichereEntwurf();
  }
}
