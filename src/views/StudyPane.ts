import {
  App,
  Component,
  MarkdownRenderer,
  Notice,
  TFile,
  setIcon,
  normalizePath as obsidianNormalizePath,
} from "obsidian";
import type { BibleBook, HighlightColor, ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { formatRef } from "../core/referenceParser";
import { noteBodyPreview } from "../core/snippetExtractor";
import { parse as parseHighlights } from "../core/highlightCodec";
import type { VaultVerseIndexer, MentionHit, VerseNoteHit } from "../indexers/VaultVerseIndexer";
import { createVerseNote, oeffneNotiz, oeffneBeiZeile } from "../obsidian/noteManager";
import type { MediaIndexManager, MediaHit } from "../indexers/MediaIndexManager";
import { findNoteEmbeds } from "../core/noteEmbedScanner";
import { mediaKind, fallbackTitle } from "../core/mediaIndex";
import { MediaPickerModal } from "./MediaPickerModal";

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

  /** Pfad der Notiz, die gerade bearbeitet wird. */
  private bearbeitet: string | null = null;
  private entwurf = "";
  /**
   * Der Dateiinhalt, auf dem der Entwurf aufsetzt.
   *
   * Bearbeitet wird die ganze Datei. Steht beim Speichern etwas anderes auf
   * der Platte als hier, hat jemand anders geschrieben — ein zweiter Tab, die
   * Synchronisation, das Plugin selbst. Dann darf der Entwurf nicht einfach
   * darübergebügelt werden; das verlöre die fremde Änderung vollständig.
   */
  private grundlage = "";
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

  constructor(
    private readonly app: App,
    container: HTMLElement,
    private readonly einstellungen: () => BibleStudySettings,
    private readonly indexer: VaultVerseIndexer,
    /** Liefert den Verstext ohne Auszeichnung, für neue Notizen. */
    private readonly verstextGeben: (verse: number) => string | null,
    /** Liefert den rohen Verstext mit Auszeichnung, für die Kartenfarbe. */
    private readonly rohtextGeben: (verse: number) => string | null,
    private readonly medien: MediaIndexManager,
  ) {
    super();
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
    if (this.bearbeitet) {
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
    this.zeichneErwaehnungen(bau, erwaehnungen);
    await this.zeichneMedien(bau, notizen);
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
    const bereich = this.abschnitt(eltern, "Notizen zum Vers", notizen.length);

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
      if (!vorschau) {
        karte.createDiv({ cls: "bsc-card-body is-empty", text: "Noch nichts geschrieben." });
        return;
      }
      // Gerendert statt als Rohtext gesetzt: sonst stehen **Sternchen**,
      // [[Klammern]] und Aufzählungsstriche wörtlich in der Karte.
      const koerper = karte.createDiv({ cls: "bsc-card-body markdown-rendered" });
      await MarkdownRenderer.render(this.app, vorschau, koerper, notiz.file.path, traeger);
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
    this.grundlage = inhalt;
    await this.zeichne();
  }

  private async speichereEntwurf(): Promise<void> {
    await this.sichereEntwurf();
    await this.zeichne();
  }

  private async verwirfEntwurf(): Promise<void> {
    this.bearbeitet = null;
    this.entwurf = "";
    this.grundlage = "";
    await this.zeichne();
  }

  /** Steht ein Bearbeitungsfeld offen? Nur für Prüfungen von aussen. */
  bearbeitetGerade(): boolean {
    return this.bearbeitet !== null;
  }

  /** Wartet noch ein Neuaufbau darauf, dass das Feld zugeht? */
  hatAusstehendenNeuaufbau(): boolean {
    return this.nachholen;
  }

  /**
   * Schreibt einen offenen Entwurf zurück, falls er sich geändert hat.
   *
   * Lesen, Vergleichen und Schreiben geschehen in einem `vault.process`, damit
   * zwischen Prüfung und Schreibvorgang nichts dazwischenkommt. Hat sich die
   * Datei seit dem Öffnen des Feldes geändert, wird **nicht** geschrieben —
   * der Entwurf bleibt offen, damit der Nutzer entscheiden kann.
   */
  private async sichereEntwurf(): Promise<void> {
    if (!this.bearbeitet) return;
    const pfad = this.bearbeitet;

    const datei = this.app.vault.getAbstractFileByPath(pfad);
    if (!(datei instanceof TFile)) {
      this.bearbeitet = null;
      this.entwurf = "";
      this.grundlage = "";
      return;
    }

    const entwurf = this.entwurf;
    const grundlage = this.grundlage;
    let konflikt = false;
    let geschrieben = false;

    /*
     * Ein leerer Entwurf wird nicht geschrieben — aber er wird auch nicht
     * stillschweigend verworfen.
     *
     * Vorher passierte genau das: das Feld ging zu, die alte Fassung kam
     * zurück, und es gab keine Meldung. Wer die Notiz absichtlich geleert
     * hatte, sah seine Arbeit rückgängig gemacht, ohne zu erfahren, warum.
     * Jetzt bleibt das Feld offen und sagt, was zu tun ist.
     */
    if (entwurf.trim() === "" && grundlage.trim() !== "") {
      new Notice(
        `${datei.basename} wurde nicht geleert. Eine Notiz hier ganz zu löschen ` +
          `ginge zu leicht von der Hand — dafür bitte die Datei selbst öffnen. ` +
          `Der Entwurf bleibt stehen.`,
      );
      return;
    }

    await this.app.vault.process(datei, (aktuell) => {
      if (aktuell !== grundlage) {
        konflikt = true;
        return aktuell;
      }
      if (aktuell === entwurf) return aktuell;
      geschrieben = true;
      return entwurf;
    });

    if (konflikt) {
      // Feld offen lassen — der Entwurf ist das Einzige, was der Nutzer noch hat.
      new Notice(
        `${datei.basename} wurde inzwischen anderswo geändert. Nicht gespeichert — ` +
          `Text sichern und die Bearbeitung neu beginnen.`,
      );
      return;
    }

    this.bearbeitet = null;
    this.entwurf = "";
    this.grundlage = "";
    if (geschrieben) new Notice(`Gespeichert: ${datei.basename}`);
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

  private zeichneErwaehnungen(eltern: HTMLElement, erwaehnungen: MentionHit[]): void {
    const bereich = this.abschnitt(eltern, "Erwähnungen im Vault", erwaehnungen.length);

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

  private abschnitt(eltern: HTMLElement, beschriftung: string, anzahl: number): HTMLElement {
    const bereich = eltern.createDiv({ cls: "bsc-section" });
    const kopf = bereich.createEl("button", { cls: "bsc-section-head" });
    setIcon(kopf.createSpan({ cls: "bsc-section-chevron" }), "chevron-down");
    kopf.createSpan({ text: beschriftung });
    kopf.createSpan({ cls: "bsc-section-count", text: String(anzahl) });

    const koerper = bereich.createDiv({ cls: "bsc-section-body" });
    kopf.onclick = () => bereich.toggleClass("is-collapsed", !bereich.hasClass("is-collapsed"));
    return koerper;
  }

  // ----------------------------------------------------------------- Medien

  /**
   * Medien zum Vers.
   *
   * Zwei Quellen laufen hier zusammen: der Medien-Index und Einbettungen, die
   * bereits in einer Versnotiz stehen. Letztere werden gekennzeichnet, damit
   * erkennbar bleibt, woher sie kommen.
   */
  private async zeichneMedien(eltern: HTMLElement, notizen: VerseNoteHit[]): Promise<void> {
    if (!this.book || this.verse === null) return;

    const ausIndex = this.medien.forVerse(this.book, this.chapter, this.verse);
    const ausNotizen = await this.medienAusNotizen(notizen, ausIndex);
    const alle = [...ausIndex, ...ausNotizen];

    const bereich = this.abschnitt(eltern, "Medien zum Vers", alle.length);
    for (const medium of alle) this.zeichneMedium(bereich, medium);

    const verknuepfen = bereich.createEl("button", { cls: "bsc-dashed" });
    setIcon(verknuepfen.createSpan(), "paperclip");
    verknuepfen.createSpan({ text: "Medium hinzufügen" });
    verknuepfen.onclick = () => this.waehleMedium();

    this.macheAblegbar(bereich);
  }

  /** Eingebettete Medien aus den Versnotizen, ohne Doppelungen. */
  private async medienAusNotizen(
    notizen: VerseNoteHit[],
    bereitsDa: MediaHit[],
  ): Promise<MediaHit[]> {
    const bekannt = new Set(bereitsDa.map((m) => m.resolved?.path ?? m.file));
    const ergebnis: MediaHit[] = [];

    for (const notiz of notizen) {
      const inhalt = await this.app.vault.cachedRead(notiz.file);
      for (const einbettung of findNoteEmbeds(inhalt)) {
        const datei = this.medien.loeseAuf(einbettung.target, notiz.file.path);
        const kennung = datei?.path ?? einbettung.target;
        if (bekannt.has(kennung)) continue;
        bekannt.add(kennung);

        ergebnis.push({
          file: datei?.path ?? einbettung.target,
          ...(einbettung.alias ? { title: einbettung.alias } : {}),
          kind: mediaKind(einbettung.target),
          resolved: datei,
          source: "note",
        });
      }
    }
    return ergebnis;
  }

  private zeichneMedium(bereich: HTMLElement, medium: MediaHit): void {
    const titel = medium.title ?? fallbackTitle(medium.file);
    const istBild = medium.kind === "image" && medium.resolved !== null;

    const karte = bereich.createDiv({ cls: istBild ? "bsc-media-card" : "bsc-media-row" });

    if (istBild) {
      const bild = karte.createEl("img", {
        attr: {
          src: this.app.vault.getResourcePath(medium.resolved as TFile),
          alt: titel,
          loading: "lazy",
        },
      });
      bild.onclick = () => void this.oeffneMedium(medium);
    } else if (medium.resolved === null) {
      // Eine fehlende Datei soll auffallen, nicht stumm verschwinden.
      const fehlt = karte.createDiv({ cls: "bsc-media-missing" });
      setIcon(fehlt.createSpan(), "image-off");
      fehlt.createSpan({ text: "Datei nicht im Vault gefunden" });
    }

    const zeile = karte.createDiv({ cls: "bsc-media-cap" });
    setIcon(zeile.createSpan({ cls: "bsc-card-icon" }), this.symbolFuer(medium.kind));
    const beschriftung = zeile.createDiv({ cls: "bsc-media-meta" });
    beschriftung.createDiv({ cls: "bsc-media-name", text: titel });
    beschriftung.createDiv({ cls: "bsc-media-path", text: medium.file });

    if (medium.source === "note") {
      zeile.createSpan({ cls: "bsc-media-src", text: "aus Notiz" });
    }

    if (medium.resolved) {
      karte.addClass("is-clickable");
      zeile.onclick = () => void this.oeffneMedium(medium);
    }
  }

  private symbolFuer(kind: MediaHit["kind"]): string {
    if (kind === "image") return "image";
    if (kind === "audio") return "music";
    if (kind === "video") return "video";
    if (kind === "pdf") return "file-text";
    return "paperclip";
  }

  private async oeffneMedium(medium: MediaHit): Promise<void> {
    if (!medium.resolved) {
      new Notice(`${medium.file} liegt nicht im Vault.`);
      return;
    }
    await this.app.workspace.getLeaf("tab").openFile(medium.resolved);
  }

  private waehleMedium(): void {
    if (!this.book || this.verse === null) return;
    const buch = this.book;
    const kapitel = this.chapter;
    const vers = this.verse;

    new MediaPickerModal(this.app, (datei) => {
      void (async () => {
        await this.medien.verknuepfe(buch, kapitel, vers, datei);
        await this.zeichne();
      })();
    }).open();
  }

  /**
   * Nimmt Dateien per Ziehen und Ablegen entgegen.
   *
   * Zwei Fälle: eine Datei aus Obsidians Dateibaum wird nur verknüpft; eine
   * Datei von aussen wird zuerst neben den Medien-Index gelegt und dann
   * verknüpft. In keinem Fall entsteht eine leere Notiz.
   */
  private macheAblegbar(bereich: HTMLElement): void {
    bereich.addEventListener("dragover", (ereignis) => {
      ereignis.preventDefault();
      bereich.addClass("is-dragover");
    });
    bereich.addEventListener("dragleave", () => bereich.removeClass("is-dragover"));

    bereich.addEventListener("drop", (ereignis) => {
      ereignis.preventDefault();
      bereich.removeClass("is-dragover");
      void this.nimmAbgelegtes(ereignis);
    });
  }

  private async nimmAbgelegtes(ereignis: DragEvent): Promise<void> {
    if (!this.book || this.verse === null) return;

    // Fall 1: aus dem Vault gezogen — der Pfad steht im Nutzdatenblock.
    const text = ereignis.dataTransfer?.getData("text/plain")?.trim();
    if (text) {
      const verweis = text.replace(/^!?\[\[|\]\]$/g, "").split("|")[0];
      const datei = this.medien.loeseAuf(verweis);
      if (datei && mediaKind(datei.path) !== "other") {
        await this.medien.verknuepfe(this.book, this.chapter, this.verse, datei);
        await this.zeichne();
        return;
      }
    }

    // Fall 2: von ausserhalb — erst in den Vault holen, dann verknüpfen.
    const dateien = ereignis.dataTransfer?.files;
    if (!dateien || dateien.length === 0) {
      new Notice("Damit konnte nichts verknüpft werden.");
      return;
    }

    for (const datei of Array.from(dateien)) {
      if (mediaKind(datei.name) === "other") {
        new Notice(`${datei.name}: kein bekanntes Medienformat.`);
        continue;
      }
      const angelegt = await this.holeInDenVault(datei);
      if (angelegt) {
        await this.medien.verknuepfe(this.book, this.chapter, this.verse, angelegt);
      }
    }
    await this.zeichne();
  }

  /** Legt eine Datei von aussen neben dem Medien-Index ab. */
  private async holeInDenVault(datei: File): Promise<TFile | null> {
    const einstellungen = this.einstellungen();
    const ordner = einstellungen.mediaIndexPath.split("/").slice(0, -1).join("/") || "Resources";

    let ziel = obsidianNormalizePath(`${ordner}/${datei.name}`);
    // Vorhandenes nicht überschreiben.
    let zaehler = 2;
    while (this.app.vault.getAbstractFileByPath(ziel)) {
      const punkt = datei.name.lastIndexOf(".");
      const stamm = punkt > 0 ? datei.name.slice(0, punkt) : datei.name;
      const endung = punkt > 0 ? datei.name.slice(punkt) : "";
      ziel = obsidianNormalizePath(`${ordner}/${stamm} (${zaehler++})${endung}`);
    }

    try {
      return await this.app.vault.createBinary(ziel, await datei.arrayBuffer());
    } catch (fehler) {
      new Notice(`${datei.name} konnte nicht abgelegt werden: ${String(fehler)}`);
      return null;
    }
  }

  /** Vor dem Schliessen der Ansicht: nichts Ungespeichertes zurücklassen. */
  async dispose(): Promise<void> {
    await this.sichereEntwurf();
  }
}
