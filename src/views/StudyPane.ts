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
import { section } from "./studySection";
import { ConfirmModal } from "../modals/ConfirmModal";
import { hoverPreviewInArea, hoverPreviewFor } from "./hoverPreview";

/**
 * „Persönliches Studium“ — der Range neben dem Bibeltext.
 *
 * Ein einziger, fortlaufender Strom: erst die eigenen Notizen zum Vers, dann
 * die Erwähnungen im übrigen Vault. Bewusst without Reiter — wer beim Studium
 * zwischen zwei Karteikästen umschalten muss, verliert den Faden.
 *
 * Notizen lassen sich hier bearbeiten, without die Bibel zu verlassen. Bei einem
 * Verswechsel mit offenem Feld wird gespeichert, nicht verworfen.
 */
export class StudyPane extends Component {
  private wurzelEl: HTMLElement;
  private titleEl!: HTMLElement;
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
   * beide leerten, beide haengten an, und der Range zeigte jeden Abschnitt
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
  private renderHost: Component | null = null;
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
    /** Liefert den Verstext without Auszeichnung, für neue Notizen. */
    private readonly provideVerseText: (verse: number) => string | null,
    /** Liefert den rohen Verstext mit Auszeichnung, für die Kartenfarbe. */
    private readonly rohtextGeben: (verse: number) => string | null,
    media: MediaIndexManager,
    /** Nimmt einen Ordner from der Erwähnungssuche aus — gereicht an MentionList. */
    excludeFolder: (folder: string) => Promise<void>,
  ) {
    super();
    this.mediaArea = new StudyMedia(app, settings, media, () => this.draw());
    this.mentionList = new MentionList(app, excludeFolder);
    this.editor = new NoteEditor(app, () => this.draw());
    this.wurzelEl = container.createDiv({ cls: "bsc-study" });
    this.buildScaffold();
  }

  /** „Medien zum Vers“ — eigener Zustand, eigenes Ziehen-und-Ablegen. */
  private readonly mediaArea: StudyMedia;

  /** „Erwähnungen im Vault“ — eigene Datei, weil er nichts mit dem Rest teilt. */
  private readonly mentionList: MentionList;

  /** Der Notiz-Editor — aller Entwurfszustand liegt dort, nicht hier. */
  private readonly editor: NoteEditor;

  private buildScaffold(): void {
    const header = this.wurzelEl.createDiv({ cls: "bsc-study-head" });
    setIcon(header.createSpan({ cls: "bsc-study-icon" }), "book-open");
    const beschriftung = header.createDiv({ cls: "bsc-study-labels" });
    beschriftung.createDiv({ cls: "bsc-study-kicker", text: "Persönliches Studium" });
    this.titleEl = beschriftung.createDiv({
      cls: "bsc-study-ref",
      text: "Kein Vers ausgewählt",
    });

    this.stromEl = this.wurzelEl.createDiv({ cls: "bsc-study-scroll" });
  }

  /**
   * Setzt den Vers, auf den sich der Range bezieht.
   *
   * Konnte ein offener Entwurf nicht gesichert werden, bleibt der Range, wo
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
   * Synchronisation im Hintergrund genügt. Wurde daraufhin updated drawn,
   * entstand die Textarea updated: der Entwurf überlebte, aber der Cursor sprang
   * ans Ende und der Range scrollte weg. Unter den Händen des Nutzers wird
   * nicht umgebaut; nachgeholt wird, sobald das Feld zu ist.
   */
  private catchUp = false;

  /** Zeichnet updated, without den Vers zu wechseln. */
  async refresh(): Promise<void> {
    if (this.editor.isOpen()) {
      this.catchUp = true;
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
    this.catchUp = false;
    const reference = this.reference();
    this.titleEl.setText(reference ? formatRef(reference) : "Kein Vers ausgewählt");
    this.stromEl.empty();

    if (!reference || !this.book || this.verse === null) {
      this.stromEl.createDiv({
        cls: "bsc-study-empty",
        text: "Einen Vers anklicken, um Notizen und Erwähnungen zu sehen.",
      });
      return;
    }

    const notes = this.indexer.notesFor(this.book, this.chapter, this.verse);
    const mentions = this.indexer.mentionsFor(this.book, this.chapter, this.verse);

    // Der Strom wird in einem Rutsch aufgebaut und erst am Ende eingehängt.
    // Zwischen den Lesevorgängen kann ein neuerer Zeichenvorgang starten; der
    // ältere darf dann nichts mehr anhängen.
    const build2 = createDiv();
    const host = new Component();
    this.addChild(host);

    const verwerfen = () => {
      this.removeChild(host);
    };

    await this.drawNotes(build2, host, notes, reference);
    if (run !== this.drawRun) return verwerfen();
    await this.mentionList.draw(build2, host, mentions);
    if (run !== this.drawRun) return verwerfen();
    await this.drawMedia(build2);
    if (run !== this.drawRun) return verwerfen();

    if (this.renderHost) this.removeChild(this.renderHost);
    this.renderHost = host;
    this.stromEl.replaceChildren(...Array.from(build2.childNodes));
  }

  // ------------------------------------------------------------- Versnotizen

  private async drawNotes(
    parent: HTMLElement,
    host: Component,
    notes: VerseNoteHit[],
    reference: ScriptureRef,
  ): Promise<void> {
    const area = section(parent, "Notizen zum Vers", notes.length);

    for (const note of notes) {
      await this.drawNoteCard(area, host, note);
    }

    const anlegen = area.createEl("button", { cls: "bsc-dashed" });
    setIcon(anlegen.createSpan(), "plus");
    anlegen.createSpan({ text: "Notiz erstellen" });
    anlegen.onclick = () => void this.createNote(reference);
  }

  private async drawNoteCard(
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
    const color = this.highlightColor(note.highlight);
    if (color) card.dataset.color = color;

    const header = card.createDiv({ cls: "bsc-card-head" });
    setIcon(header.createSpan({ cls: "bsc-card-icon" }), "notebook-pen");
    const title = header.createSpan({
      cls: "bsc-card-title is-clickable",
      text: note.file.basename,
      attr: { title: `${note.file.path} (Klick zum Öffnen)` },
    });
    title.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      void openNote(this.app, note.file);
    };
    hoverPreviewFor(this.app, title, note.file.path, note.file.path, host);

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

      const openLabel = header.createEl("button", {
        cls: "bsc-card-act",
        attr: { "aria-label": "In Obsidian öffnen" },
      });
      setIcon(openLabel, "external-link");
      openLabel.onclick = () => void openNote(this.app, note.file);

      const deleteLabel = header.createEl("button", {
        cls: "bsc-card-act bsc-card-danger",
        attr: { "aria-label": "Notiz löschen", title: "Notiz in den Papierkorb verschieben" },
      });
      setIcon(deleteLabel, "trash-2");
      deleteLabel.onclick = (e: MouseEvent) => {
        e.stopPropagation();
        new ConfirmModal(
          this.app,
          {
            title: "Notiz löschen",
            text: `Möchtest du „${note.file.basename}“ wirklich in den Papierkorb verschieben?`,
            confirmLabel: "In den Papierkorb",
            danger: true,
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
      hoverPreviewInArea(this.app, body, note.file.path, host);
    }
  }

  /** Sucht die Farbe der Markierung im aktuellen Bibeltext. */
  private highlightColor(highlightText?: string): HighlightColor | null {
    if (!highlightText || this.verse === null) return null;
    const raw = this.rohtextGeben(this.verse);
    if (!raw) return null;
    const match = parseHighlights(raw).find((s) => s.color && s.text === highlightText);
    return match?.color ?? null;
  }

  // ---------------------------------------------------------- Bearbeitung
















  /** Wartet noch ein Neuaufbau darauf, dass das Feld zugeht? */
  hasPendingRebuild(): boolean {
    return this.catchUp;
  }


  private async createNote(reference: ScriptureRef): Promise<void> {
    const verseText = this.provideVerseText(reference.startVerse ?? 1);
    if (!verseText) {
      new Notice("Der Verstext konnte nicht gelesen werden.");
      return;
    }
    await createVerseNote(this.app, this.settings(), reference, verseText);
  }

  // ----------------------------------------------------------------- Medien

  /**
   * Medien zum Vers — built from `StudyMedia`.
   *
   * Gesammelt wird zuerst, drawn danach: die Zahl im Abschnittskopf
   * steht erst fest, wenn beide Quellen zusammengelaufen sind.
   */
  private async drawMedia(parent: HTMLElement): Promise<void> {
    if (!this.book || this.verse === null) return;
    const target = { book: this.book, chapter: this.chapter, verse: this.verse };

    const all = await this.mediaArea.sammle(target);
    this.mediaArea.drawInto(section(parent, "Medien zum Vers", all.length), all, target);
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

  /** Steht ein Bearbeitungsfeld openFence? Nur für Prüfungen from aussen. */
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

  insertTab(): void {
    this.editor.insertTab();
  }
}
