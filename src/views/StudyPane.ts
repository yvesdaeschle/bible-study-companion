import {
  App,
  Component,
  MarkdownRenderer,
  Notice,
  setIcon,
} from "obsidian";
import type { BibleBook, HighlightColor, ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { formatRef } from "../core/referenceParser";
import { noteBodyPreview } from "../core/snippetExtractor";
import { parse as parseHighlights } from "../core/highlightCodec";
import type { VaultVerseIndexer, VerseNoteHit } from "../indexers/VaultVerseIndexer";
import { createVerseNote, openNote } from "../obsidian/noteManager";
import type { MediaIndexManager } from "../indexers/MediaIndexManager";
import { StudyMedia } from "./StudyMedia";
import { MentionList } from "./studyMentions";
import { NoteEditor } from "./noteEditor";
import { abschnitt } from "./studySection";
import { ConfirmModal } from "../modals/ConfirmModal";
import { hoverVorschauImBereich, hoverVorschauFuer } from "./hoverPreview";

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
export class StudyPane extends Component {
  private wurzelEl: HTMLElement;
  private titelEl!: HTMLElement;
  private stromEl!: HTMLElement;

  private book: BibleBook | null = null;
  private chapter = 0;
  private verse: number | null = null;

  /**
   * Laufende Nummer des Zeichenvorgangs.
   *
   * `draw` leert den Strom und haengt danach an — dazwischen liegen mehrere
   * `await` (ein Lesevorgang je Notiz). Zwei Ausloeser dicht hintereinander,
   * etwa ein Versklick und der Rueckruf des Indexers, verschraenkten sich:
   * beide leerten, beide haengten an, und der Bereich zeigte jeden Abschnitt
   * doppelt.
   */
  private drawRun = 0;
  /**
   * Lebenszyklus der gerenderten Notizvorschauen.
   *
   * `MarkdownRenderer.render` haengt Kindkomponenten an — fuer Einbettungen,
   * Codebloecke, Aufklapper. Bekaeme es immer dieselbe Komponente, wuechse
   * die Kinderliste mit jedem Verswechsel weiter. Stattdessen bekommt jeder
   * Zeichenvorgang eine eigene, und die vorige wird entladen.
   */
  private renderTraeger: Component | null = null;
  /**
   * Das offene Vorschaufenster.
   *
   * Obsidian verlangt dieses Feld from jedem, der `hover-link` auslöst: es legt
   * das Fenster hier ab und räumt es darüber wieder weg.
   */
  hoverPopover: unknown = null;

  constructor(
    private readonly app: App,
    container: HTMLElement,
    private readonly settings: () => BibleStudySettings,
    private readonly indexer: VaultVerseIndexer,
    /** Liefert den Verstext ohne Auszeichnung, für neue Notizen. */
    private readonly verstextGeben: (verse: number) => string | null,
    /** Liefert den rohen Verstext mit Auszeichnung, für die Kartenfarbe. */
    private readonly rohtextGeben: (verse: number) => string | null,
    media: MediaIndexManager,
    /** Nimmt einen Ordner from der Erwähnungssuche aus — gereicht an MentionList. */
    excludeFolder: (folder: string) => Promise<void>,
  ) {
    super();
    this.medienBereich = new StudyMedia(app, settings, media, () => this.draw());
    this.erwaehnungsListe = new MentionList(app, excludeFolder);
    this.editor = new NoteEditor(app, () => this.draw());
    this.wurzelEl = container.createDiv({ cls: "bsc-study" });
    this.baueGeruest();
  }

  /** „Medien zum Vers“ — eigener Zustand, eigenes Ziehen-und-Ablegen. */
  private readonly medienBereich: StudyMedia;

  /** „Erwähnungen im Vault“ — eigene Datei, weil er nichts mit dem Rest teilt. */
  private readonly erwaehnungsListe: MentionList;

  /** Der Notiz-Editor — aller Entwurfszustand liegt dort, nicht hier. */
  private readonly editor: NoteEditor;

  private baueGeruest(): void {
    const header = this.wurzelEl.createDiv({ cls: "bsc-study-head" });
    setIcon(header.createSpan({ cls: "bsc-study-icon" }), "book-open");
    const beschriftung = header.createDiv({ cls: "bsc-study-labels" });
    beschriftung.createDiv({ cls: "bsc-study-kicker", text: "Persönliches Studium" });
    this.titelEl = beschriftung.createDiv({
      cls: "bsc-study-ref",
      text: "Kein Vers ausgewählt",
    });

    this.stromEl = this.wurzelEl.createDiv({ cls: "bsc-study-scroll" });
  }

  /**
   * Setzt den Vers, auf den sich der Bereich bezieht.
   *
   * Konnte ein offener Entwurf nicht gesichert werden, bleibt der Bereich, wo
   * er ist. Vorher wurde trotzdem gewechselt: das Feld verschwand mitsamt dem
   * Entwurf vom Schirm — sichtbar nur wieder, wenn man zufällig auf denselben
   * Vers zurückkam —, und `refresh()` stieg from da an immer aus, weil
   * `editingPath` applied blieb. Die Meldung sagte „der Entwurf bleibt stehen“,
   * und genau das stimmte dann nicht mehr.
   */
  async setVerse(book: BibleBook, chapter: number, verse: number | null): Promise<void> {
    const wechsel = this.book?.number !== book.number || this.chapter !== chapter || this.verse !== verse;
    if (wechsel && !(await this.editor.save())) {
      await this.draw();
      return;
    }

    this.book = book;
    this.chapter = chapter;
    this.verse = verse;
    await this.draw();
  }

  /**
   * Ein Neuaufbau, der noch aussteht, weil gerade editingPath wurde.
   *
   * Der Indexer meldet sich nach *jeder* Änderung im Vault — eine
   * Synchronisation im Hintergrund genügt. Wurde daraufhin updated gezeichnet,
   * entstand die Textarea updated: der Entwurf überlebte, aber der Cursor sprang
   * ans Ende und der Bereich scrollte weg. Unter den Händen des Nutzers wird
   * nicht umgebaut; nachgeholt wird, sobald das Feld zu ist.
   */
  private nachholen = false;

  /** Zeichnet updated, ohne den Vers zu wechseln. */
  async refresh(): Promise<void> {
    if (this.editor.isOpen()) {
      this.nachholen = true;
      return;
    }
    await this.draw();
  }

  private reference(): ScriptureRef | null {
    if (!this.book || this.verse === null) return null;
    return {
      book: this.book,
      chapter: this.chapter,
      startVerse: this.verse,
      endVerse: this.verse,
    };
  }

  private async draw(): Promise<void> {
    const run = ++this.drawRun;
    this.nachholen = false;
    const reference = this.reference();
    this.titelEl.setText(reference ? formatRef(reference) : "Kein Vers ausgewählt");
    this.stromEl.empty();

    if (!reference || !this.book || this.verse === null) {
      this.stromEl.createDiv({
        cls: "bsc-study-empty",
        text: "Einen Vers anklicken, um Notizen und Erwähnungen zu sehen.",
      });
      return;
    }

    const notizen = this.indexer.notesFor(this.book, this.chapter, this.verse);
    const erwaehnungen = this.indexer.mentionsFor(this.book, this.chapter, this.verse);

    // Der Strom wird in einem Rutsch aufgebaut und erst am Ende eingehängt.
    // Zwischen den Lesevorgängen kann ein neuerer Zeichenvorgang starten; der
    // ältere darf dann nichts mehr anhängen.
    const bau = createDiv();
    const host = new Component();
    this.addChild(host);

    const verwerfen = () => {
      this.removeChild(host);
    };

    await this.zeichneNotizen(bau, host, notizen, reference);
    if (run !== this.drawRun) return verwerfen();
    await this.erwaehnungsListe.draw(bau, host, erwaehnungen);
    if (run !== this.drawRun) return verwerfen();
    await this.zeichneMedien(bau);
    if (run !== this.drawRun) return verwerfen();

    if (this.renderTraeger) this.removeChild(this.renderTraeger);
    this.renderTraeger = host;
    this.stromEl.replaceChildren(...Array.from(bau.childNodes));
  }

  // ------------------------------------------------------------- Versnotizen

  private async zeichneNotizen(
    parent: HTMLElement,
    host: Component,
    notizen: VerseNoteHit[],
    reference: ScriptureRef,
  ): Promise<void> {
    const area = abschnitt(parent, "Notizen zum Vers", notizen.length);

    for (const note of notizen) {
      await this.zeichneNotizkarte(area, host, note);
    }

    const anlegen = area.createEl("button", { cls: "bsc-dashed" });
    setIcon(anlegen.createSpan(), "plus");
    anlegen.createSpan({ text: "Notiz erstellen" });
    anlegen.onclick = () => void this.createNote(reference);
  }

  private async zeichneNotizkarte(
    area: HTMLElement,
    host: Component,
    note: VerseNoteHit,
  ): Promise<void> {
    const content = await this.app.vault.cachedRead(note.file);
    const wirdBearbeitet = this.editor.path === note.file.path;

    const card = area.createDiv({ cls: "bsc-card" });
    if (wirdBearbeitet) card.addClass("is-editing");

    // Die Kartenfarbe wird nicht gespeichert, sondern jedes Mal aus dem
    // Bibeltext ermittelt — so folgt sie einem Farbwechsel sofort.
    const color = this.farbeDerMarkierung(note.highlight);
    if (color) card.dataset.color = color;

    const header = card.createDiv({ cls: "bsc-card-head" });
    setIcon(header.createSpan({ cls: "bsc-card-icon" }), "notebook-pen");
    const titel = header.createSpan({
      cls: "bsc-card-title is-clickable",
      text: note.file.basename,
      attr: { title: `${note.file.path} (Klick zum Öffnen)` },
    });
    titel.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      void openNote(this.app, note.file);
    };
    hoverVorschauFuer(this.app, titel, note.file.path, note.file.path, host);

    if (wirdBearbeitet) {
      this.editor.drawHeaderButtons(header);
    } else {
      const toggle = header.createEl("button", {
        cls: "bsc-card-act bsc-card-chevron",
        attr: { "aria-label": "Notiz einklappen", title: "Notiz einklappen" },
      });
      setIcon(toggle, "chevron-down");
      toggle.onclick = (e: MouseEvent) => {
        e.stopPropagation();
        card.toggleClass("is-collapsed", !card.hasClass("is-collapsed"));
        const eingeklappt = card.hasClass("is-collapsed");
        toggle.setAttribute("aria-label", eingeklappt ? "Notiz ausklappen" : "Notiz einklappen");
        toggle.setAttribute("title", eingeklappt ? "Notiz ausklappen" : "Notiz einklappen");
      };

      const bearbeiten = header.createEl("button", {
        cls: "bsc-card-act",
        attr: { "aria-label": "Hier bearbeiten" },
      });
      setIcon(bearbeiten, "pencil");
      bearbeiten.onclick = () => void this.editor.begin(note.file, content);

      const oeffnen = header.createEl("button", {
        cls: "bsc-card-act",
        attr: { "aria-label": "In Obsidian öffnen" },
      });
      setIcon(oeffnen, "external-link");
      oeffnen.onclick = () => void openNote(this.app, note.file);

      const loeschen = header.createEl("button", {
        cls: "bsc-card-act bsc-card-danger",
        attr: { "aria-label": "Notiz löschen", title: "Notiz in den Papierkorb verschieben" },
      });
      setIcon(loeschen, "trash-2");
      loeschen.onclick = (e: MouseEvent) => {
        e.stopPropagation();
        new ConfirmModal(
          this.app,
          {
            titel: "Notiz löschen",
            text: `Möchtest du „${note.file.basename}“ wirklich in den Papierkorb verschieben?`,
            bestaetigen: "In den Papierkorb",
            gefaehrlich: true,
          },
          () => {
            void (async () => {
              await this.app.vault.trash(note.file, true);
              new Notice(`„${note.file.basename}“ in den Papierkorb verschoben.`);
            })();
          },
        ).open();
      };
    }

    const bodyEl = card.createDiv({ cls: "bsc-card-content" });

    if (note.highlight) {
      bodyEl.createEl("blockquote", { cls: "bsc-card-quote", text: note.highlight });
    }

    if (wirdBearbeitet) {
      this.editor.drawField(bodyEl);
    } else {
      const vorschau = noteBodyPreview(content);
      if (!vorschau) {
        bodyEl.createDiv({ cls: "bsc-card-body is-empty", text: "Noch nichts geschrieben." });
        return;
      }
      // Gerendert statt als Rohtext applied: sonst stehen **Sternchen**,
      // [[Klammern]] und Aufzählungsstriche wörtlich in der Karte.
      const body = bodyEl.createDiv({ cls: "bsc-card-body markdown-rendered" });
      await MarkdownRenderer.render(this.app, vorschau, body, note.file.path, host);
      hoverVorschauImBereich(this.app, body, note.file.path, host);
    }
  }

  /** Sucht die Farbe der Markierung im aktuellen Bibeltext. */
  private farbeDerMarkierung(markierung?: string): HighlightColor | null {
    if (!markierung || this.verse === null) return null;
    const raw = this.rohtextGeben(this.verse);
    if (!raw) return null;
    const treffer = parseHighlights(raw).find((s) => s.color && s.text === markierung);
    return treffer?.color ?? null;
  }

  // ---------------------------------------------------------- Bearbeitung
















  /** Wartet noch ein Neuaufbau darauf, dass das Feld zugeht? */
  hatAusstehendenNeuaufbau(): boolean {
    return this.nachholen;
  }


  private async createNote(reference: ScriptureRef): Promise<void> {
    const verseText = this.verstextGeben(reference.startVerse ?? 1);
    if (!verseText) {
      new Notice("Der Verstext konnte nicht gelesen werden.");
      return;
    }
    await createVerseNote(this.app, this.settings(), reference, verseText);
  }

  // ----------------------------------------------------------------- Medien

  /**
   * Medien zum Vers — gebaut from `StudyMedia`.
   *
   * Gesammelt wird zuerst, gezeichnet danach: die Zahl im Abschnittskopf
   * steht erst fest, wenn beide Quellen zusammengelaufen sind.
   */
  private async zeichneMedien(parent: HTMLElement): Promise<void> {
    if (!this.book || this.verse === null) return;
    const target = { book: this.book, chapter: this.chapter, verse: this.verse };

    const alle = await this.medienBereich.sammle(target);
    this.medienBereich.drawInto(abschnitt(parent, "Medien zum Vers", alle.length), alle, target);
  }


  /**
   * Vor dem Schliessen der Ansicht: nichts Ungespeichertes zurücklassen.
   *
   * „Der Entwurf bleibt stehen“ gilt nur, solange es ein Feld gibt, in dem er
   * stehen kann. Hier gibt es das gleich nicht mehr — die Ansicht schliesst,
   * das Objekt fällt weg, und mit ihm der Text. Deshalb ist dies die eine
   * Stelle, an der ein nicht speicherbarer Entwurf trotzdem auf die Platte
   * muss: daneben, unter einem eigenen Namen, statt fremde Änderungen zu
   * überschreiben.
   */
  async dispose(): Promise<void> {
    this.editor.detachScope();
    if (await this.editor.save()) return;
    await this.editor.rescue();
  }


  // ------------------------------------------------- Weiterreichung an den Editor

  /*
   * Der Bearbeitungszustand liegt im `NoteEditor`. Die Bibel-Ansicht und die
   * Tastenkürzel sprechen weiterhin den Studienbereich an — er ist das, was
   * sie kennen —, und er reicht durch.
   */

  isEditorActive(): boolean {
    return this.editor.isActive();
  }

  /** Steht ein Bearbeitungsfeld offen? Nur für Prüfungen from aussen. */
  isEditing(): boolean {
    return this.editor.isOpen();
  }

  async saveDraft(): Promise<void> {
    await this.editor.saveDraft();
  }

  async discardDraft(): Promise<void> {
    await this.editor.discardDraft();
  }

  formatBold(): void {
    this.editor.formatBold();
  }

  formatItalic(): void {
    this.editor.formatItalic();
  }

  formatLink(): void {
    this.editor.formatLink();
  }

  fuegeTabEin(): void {
    this.editor.fuegeTabEin();
  }
}
