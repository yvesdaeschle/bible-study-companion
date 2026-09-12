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
import { createVerseNote, oeffneNotiz } from "../obsidian/noteManager";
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
   * `zeichne` leert den Strom und haengt danach an — dazwischen liegen mehrere
   * `await` (ein Lesevorgang je Notiz). Zwei Ausloeser dicht hintereinander,
   * etwa ein Versklick und der Rueckruf des Indexers, verschraenkten sich:
   * beide leerten, beide haengten an, und der Bereich zeigte jeden Abschnitt
   * doppelt.
   */
  private zeichenLauf = 0;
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
   * Obsidian verlangt dieses Feld von jedem, der `hover-link` auslöst: es legt
   * das Fenster hier ab und räumt es darüber wieder weg.
   */
  hoverPopover: unknown = null;

  constructor(
    private readonly app: App,
    container: HTMLElement,
    private readonly einstellungen: () => BibleStudySettings,
    private readonly indexer: VaultVerseIndexer,
    /** Liefert den Verstext ohne Auszeichnung, für neue Notizen. */
    private readonly verstextGeben: (verse: number) => string | null,
    /** Liefert den rohen Verstext mit Auszeichnung, für die Kartenfarbe. */
    private readonly rohtextGeben: (verse: number) => string | null,
    medien: MediaIndexManager,
    /** Nimmt einen Ordner von der Erwähnungssuche aus — gereicht an MentionList. */
    ordnerAusnehmen: (ordner: string) => Promise<void>,
  ) {
    super();
    this.medienBereich = new StudyMedia(app, einstellungen, medien, () => this.zeichne());
    this.erwaehnungsListe = new MentionList(app, ordnerAusnehmen);
    this.editor = new NoteEditor(app, () => this.zeichne());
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

  /**
   * Setzt den Vers, auf den sich der Bereich bezieht.
   *
   * Konnte ein offener Entwurf nicht gesichert werden, bleibt der Bereich, wo
   * er ist. Vorher wurde trotzdem gewechselt: das Feld verschwand mitsamt dem
   * Entwurf vom Schirm — sichtbar nur wieder, wenn man zufällig auf denselben
   * Vers zurückkam —, und `refresh()` stieg von da an immer aus, weil
   * `bearbeitet` gesetzt blieb. Die Meldung sagte „der Entwurf bleibt stehen“,
   * und genau das stimmte dann nicht mehr.
   */
  async setVerse(book: BibleBook, chapter: number, verse: number | null): Promise<void> {
    const wechsel = this.book?.number !== book.number || this.chapter !== chapter || this.verse !== verse;
    if (wechsel && !(await this.editor.sichere())) {
      await this.zeichne();
      return;
    }

    this.book = book;
    this.chapter = chapter;
    this.verse = verse;
    await this.zeichne();
  }

  /**
   * Ein Neuaufbau, der noch aussteht, weil gerade bearbeitet wurde.
   *
   * Der Indexer meldet sich nach *jeder* Änderung im Vault — eine
   * Synchronisation im Hintergrund genügt. Wurde daraufhin neu gezeichnet,
   * entstand die Textarea neu: der Entwurf überlebte, aber der Cursor sprang
   * ans Ende und der Bereich scrollte weg. Unter den Händen des Nutzers wird
   * nicht umgebaut; nachgeholt wird, sobald das Feld zu ist.
   */
  private nachholen = false;

  /** Zeichnet neu, ohne den Vers zu wechseln. */
  async refresh(): Promise<void> {
    if (this.editor.istOffen()) {
      this.nachholen = true;
      return;
    }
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
    const lauf = ++this.zeichenLauf;
    this.nachholen = false;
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

    // Der Strom wird in einem Rutsch aufgebaut und erst am Ende eingehängt.
    // Zwischen den Lesevorgängen kann ein neuerer Zeichenvorgang starten; der
    // ältere darf dann nichts mehr anhängen.
    const bau = createDiv();
    const traeger = new Component();
    this.addChild(traeger);

    const verwerfen = () => {
      this.removeChild(traeger);
    };

    await this.zeichneNotizen(bau, traeger, notizen, stelle);
    if (lauf !== this.zeichenLauf) return verwerfen();
    await this.erwaehnungsListe.zeichne(bau, traeger, erwaehnungen);
    if (lauf !== this.zeichenLauf) return verwerfen();
    await this.zeichneMedien(bau);
    if (lauf !== this.zeichenLauf) return verwerfen();

    if (this.renderTraeger) this.removeChild(this.renderTraeger);
    this.renderTraeger = traeger;
    this.stromEl.replaceChildren(...Array.from(bau.childNodes));
  }

  // ------------------------------------------------------------- Versnotizen

  private async zeichneNotizen(
    eltern: HTMLElement,
    traeger: Component,
    notizen: VerseNoteHit[],
    stelle: ScriptureRef,
  ): Promise<void> {
    const bereich = abschnitt(eltern, "Notizen zum Vers", notizen.length);

    for (const notiz of notizen) {
      await this.zeichneNotizkarte(bereich, traeger, notiz);
    }

    const anlegen = bereich.createEl("button", { cls: "bsc-dashed" });
    setIcon(anlegen.createSpan(), "plus");
    anlegen.createSpan({ text: "Notiz erstellen" });
    anlegen.onclick = () => void this.legeNotizAn(stelle);
  }

  private async zeichneNotizkarte(
    bereich: HTMLElement,
    traeger: Component,
    notiz: VerseNoteHit,
  ): Promise<void> {
    const inhalt = await this.app.vault.cachedRead(notiz.file);
    const wirdBearbeitet = this.editor.pfad === notiz.file.path;

    const karte = bereich.createDiv({ cls: "bsc-card" });
    if (wirdBearbeitet) karte.addClass("is-editing");

    // Die Kartenfarbe wird nicht gespeichert, sondern jedes Mal aus dem
    // Bibeltext ermittelt — so folgt sie einem Farbwechsel sofort.
    const farbe = this.farbeDerMarkierung(notiz.highlight);
    if (farbe) karte.dataset.color = farbe;

    const kopf = karte.createDiv({ cls: "bsc-card-head" });
    setIcon(kopf.createSpan({ cls: "bsc-card-icon" }), "notebook-pen");
    const titel = kopf.createSpan({
      cls: "bsc-card-title is-clickable",
      text: notiz.file.basename,
      attr: { title: `${notiz.file.path} (Klick zum Öffnen)` },
    });
    titel.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      void oeffneNotiz(this.app, notiz.file);
    };
    hoverVorschauFuer(this.app, titel, notiz.file.path, notiz.file.path, traeger);

    if (wirdBearbeitet) {
      this.editor.zeichneKopfknoepfe(kopf);
    } else {
      const toggle = kopf.createEl("button", {
        cls: "bsc-card-act bsc-card-chevron",
        attr: { "aria-label": "Notiz einklappen", title: "Notiz einklappen" },
      });
      setIcon(toggle, "chevron-down");
      toggle.onclick = (e: MouseEvent) => {
        e.stopPropagation();
        karte.toggleClass("is-collapsed", !karte.hasClass("is-collapsed"));
        const eingeklappt = karte.hasClass("is-collapsed");
        toggle.setAttribute("aria-label", eingeklappt ? "Notiz ausklappen" : "Notiz einklappen");
        toggle.setAttribute("title", eingeklappt ? "Notiz ausklappen" : "Notiz einklappen");
      };

      const bearbeiten = kopf.createEl("button", {
        cls: "bsc-card-act",
        attr: { "aria-label": "Hier bearbeiten" },
      });
      setIcon(bearbeiten, "pencil");
      bearbeiten.onclick = () => void this.editor.beginne(notiz.file, inhalt);

      const oeffnen = kopf.createEl("button", {
        cls: "bsc-card-act",
        attr: { "aria-label": "In Obsidian öffnen" },
      });
      setIcon(oeffnen, "external-link");
      oeffnen.onclick = () => void oeffneNotiz(this.app, notiz.file);

      const loeschen = kopf.createEl("button", {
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
            text: `Möchtest du „${notiz.file.basename}“ wirklich in den Papierkorb verschieben?`,
            bestaetigen: "In den Papierkorb",
            gefaehrlich: true,
          },
          () => {
            void (async () => {
              await this.app.vault.trash(notiz.file, true);
              new Notice(`„${notiz.file.basename}“ in den Papierkorb verschoben.`);
            })();
          },
        ).open();
      };
    }

    const inhaltEl = karte.createDiv({ cls: "bsc-card-content" });

    if (notiz.highlight) {
      inhaltEl.createEl("blockquote", { cls: "bsc-card-quote", text: notiz.highlight });
    }

    if (wirdBearbeitet) {
      this.editor.zeichneFeld(inhaltEl);
    } else {
      const vorschau = noteBodyPreview(inhalt);
      if (!vorschau) {
        inhaltEl.createDiv({ cls: "bsc-card-body is-empty", text: "Noch nichts geschrieben." });
        return;
      }
      // Gerendert statt als Rohtext gesetzt: sonst stehen **Sternchen**,
      // [[Klammern]] und Aufzählungsstriche wörtlich in der Karte.
      const koerper = inhaltEl.createDiv({ cls: "bsc-card-body markdown-rendered" });
      await MarkdownRenderer.render(this.app, vorschau, koerper, notiz.file.path, traeger);
      hoverVorschauImBereich(this.app, koerper, notiz.file.path, traeger);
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
















  /** Wartet noch ein Neuaufbau darauf, dass das Feld zugeht? */
  hatAusstehendenNeuaufbau(): boolean {
    return this.nachholen;
  }


  private async legeNotizAn(stelle: ScriptureRef): Promise<void> {
    const verstext = this.verstextGeben(stelle.startVerse ?? 1);
    if (!verstext) {
      new Notice("Der Verstext konnte nicht gelesen werden.");
      return;
    }
    await createVerseNote(this.app, this.einstellungen(), stelle, verstext);
  }

  // ----------------------------------------------------------------- Medien

  /**
   * Medien zum Vers — gebaut von `StudyMedia`.
   *
   * Gesammelt wird zuerst, gezeichnet danach: die Zahl im Abschnittskopf
   * steht erst fest, wenn beide Quellen zusammengelaufen sind.
   */
  private async zeichneMedien(eltern: HTMLElement): Promise<void> {
    if (!this.book || this.verse === null) return;
    const ziel = { book: this.book, chapter: this.chapter, verse: this.verse };

    const alle = await this.medienBereich.sammle(ziel);
    this.medienBereich.zeichneIn(abschnitt(eltern, "Medien zum Vers", alle.length), alle, ziel);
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
    this.editor.scopeAb();
    if (await this.editor.sichere()) return;
    await this.editor.rette();
  }


  // ------------------------------------------------- Weiterreichung an den Editor

  /*
   * Der Bearbeitungszustand liegt im `NoteEditor`. Die Bibel-Ansicht und die
   * Tastenkürzel sprechen weiterhin den Studienbereich an — er ist das, was
   * sie kennen —, und er reicht durch.
   */

  istEditorAktiv(): boolean {
    return this.editor.istAktiv();
  }

  /** Steht ein Bearbeitungsfeld offen? Nur für Prüfungen von aussen. */
  bearbeitetGerade(): boolean {
    return this.editor.istOffen();
  }

  async speichereEntwurf(): Promise<void> {
    await this.editor.speichereEntwurf();
  }

  async verwirfEntwurf(): Promise<void> {
    await this.editor.verwirfEntwurf();
  }

  formatiereFett(): void {
    this.editor.formatiereFett();
  }

  formatiereKursiv(): void {
    this.editor.formatiereKursiv();
  }

  formatiereLink(): void {
    this.editor.formatiereLink();
  }

  fuegeTabEin(): void {
    this.editor.fuegeTabEin();
  }
}
