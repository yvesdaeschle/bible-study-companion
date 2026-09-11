import {
  App,
  Component,
  MarkdownRenderer,
  Notice,
  Scope,
  TFile,
  setIcon,
} from "obsidian";
import type { BibleBook, HighlightColor, ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { formatRef } from "../core/referenceParser";
import { noteBodyPreview, markiereFundstelle, frontmatterLength } from "../core/snippetExtractor";
import { parse as parseHighlights } from "../core/highlightCodec";
import { linkZiel } from "../core/mentionScanner";
import { ueberdeckenderOrdner } from "../core/pathResolver";
import type { VaultVerseIndexer, MentionHit, VerseNoteHit } from "../indexers/VaultVerseIndexer";
import { createVerseNote, oeffneNotiz, oeffneBeiZeile } from "../obsidian/noteManager";
import type { MediaIndexManager } from "../indexers/MediaIndexManager";
import { StudyMedia } from "./StudyMedia";
import { ConfirmModal } from "../modals/ConfirmModal";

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
   * Vorhandener YAML-Frontmatter der Datei, die bearbeitet wird.
   * Wird beim Bearbeiten ausgeblendet und geschützt und beim Speichern
   * automatisch wieder vorangestellt.
   */
  private frontmatter = "";
  /** Das aktive Bearbeitungsfeld im Studienbereich, falls gerade eine Notiz editiert wird. */
  private aktivesTextfeld: HTMLTextAreaElement | null = null;
  /** Obsidian Scope zur Bevorzugung der Editor-Shortcuts. */
  private editorScope: Scope | null = null;
  /** Window-Capture Tastatur-Listener während der aktiven Bearbeitung. */
  private fensterKeydown: ((ereignis: KeyboardEvent) => void) | null = null;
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
    medien: MediaIndexManager,
    /** Nimmt einen Ordner von der Erwähnungssuche aus. */
    private readonly ordnerAusnehmen: (ordner: string) => Promise<void>,
  ) {
    super();
    this.medienBereich = new StudyMedia(app, einstellungen, medien, () => this.zeichne());
    this.wurzelEl = container.createDiv({ cls: "bsc-study" });
    this.baueGeruest();
  }

  /** „Medien zum Vers“ — eigener Zustand, eigenes Ziehen-und-Ablegen. */
  private readonly medienBereich: StudyMedia;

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
    if (wechsel && !(await this.sichereEntwurf())) {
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
    await this.zeichneErwaehnungen(bau, traeger, erwaehnungen);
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
    const titel = kopf.createSpan({
      cls: "bsc-card-title is-clickable",
      text: notiz.file.basename,
      attr: { title: `${notiz.file.path} (Klick zum Öffnen)` },
    });
    titel.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      void oeffneNotiz(this.app, notiz.file);
    };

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
      bearbeiten.onclick = () => void this.beginneBearbeitung(notiz.file, inhalt);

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
      const editorBox = inhaltEl.createDiv({ cls: "bsc-card-editor" });

      const toolbar = editorBox.createDiv({ cls: "bsc-card-edit-toolbar" });
      const formatGruppe = toolbar.createDiv({ cls: "bsc-card-edit-tools" });

      const addTool = (
        label: string,
        icon: string,
        aktion: () => void,
      ) => {
        const btn = formatGruppe.createEl("button", {
          cls: "bsc-card-tool-btn",
          attr: { "aria-label": label, title: label, type: "button" },
        });
        setIcon(btn, icon);
        // Verhindert auf Mobilgeräten, dass das Textfeld den Fokus verliert
        // und die Bildschirmtastatur beim Tippen eines Formatierknopfs einklappt.
        btn.addEventListener("pointerdown", (e) => e.preventDefault());
        btn.addEventListener("mousedown", (e) => e.preventDefault());
        btn.onclick = (e: MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
          aktion();
        };
      };

      addTool("Fett (**)", "bold", () => this.formatiereFett());
      addTool("Kursiv (*)", "italic", () => this.formatiereKursiv());
      addTool("Zitat (>)", "quote", () => this.formatiereZitat());
      addTool("Aufzählung (-)", "list", () => this.formatiereListe());
      addTool("Wikilink ([[)", "link", () => this.formatiereLink());

      if (this.frontmatter) {
        const fmBadge = toolbar.createSpan({ cls: "bsc-card-fm-badge" });
        setIcon(fmBadge, "shield-check");
        fmBadge.createSpan({ text: "Frontmatter geschützt" });
        fmBadge.setAttribute("title", "YAML-Metadaten bleiben beim Bearbeiten intakt");
      }

      const feld = editorBox.createEl("textarea", {
        cls: "bsc-card-edit",
        attr: { placeholder: "Notizinhalt eingeben…" },
      });
      this.aktivesTextfeld = feld;
      feld.value = this.entwurf;
      feld.addEventListener("input", () => {
        this.entwurf = feld.value;
        feld.style.height = "auto";
        feld.style.height = `${feld.scrollHeight}px`;
      });
      feld.addEventListener("focus", () => this.aktiviereEditorScope());
      feld.addEventListener(
        "keydown",
        (ereignis) => {
          if (ereignis.defaultPrevented) return;
          const modKey = ereignis.metaKey || ereignis.ctrlKey;
          const keyLower = ereignis.key.toLowerCase();

          if (
            modKey &&
            (ereignis.key === "Enter" ||
              ereignis.code === "Enter" ||
              ereignis.code === "NumpadEnter")
          ) {
            ereignis.preventDefault();
            ereignis.stopPropagation();
            ereignis.stopImmediatePropagation();
            void this.speichereEntwurf();
            return;
          }

          if (ereignis.key === "Escape" || ereignis.code === "Escape") {
            ereignis.preventDefault();
            ereignis.stopPropagation();
            ereignis.stopImmediatePropagation();
            void this.verwirfEntwurf();
            return;
          }

          if (modKey && (keyLower === "b" || ereignis.code === "KeyB")) {
            ereignis.preventDefault();
            ereignis.stopPropagation();
            ereignis.stopImmediatePropagation();
            this.formatiereFett();
            return;
          }

          if (modKey && (keyLower === "i" || ereignis.code === "KeyI")) {
            ereignis.preventDefault();
            ereignis.stopPropagation();
            ereignis.stopImmediatePropagation();
            this.formatiereKursiv();
            return;
          }

          if (modKey && (keyLower === "k" || ereignis.code === "KeyK")) {
            ereignis.preventDefault();
            ereignis.stopPropagation();
            ereignis.stopImmediatePropagation();
            this.formatiereLink();
            return;
          }

          if (ereignis.key === "Tab" || ereignis.code === "Tab") {
            ereignis.preventDefault();
            ereignis.stopPropagation();
            ereignis.stopImmediatePropagation();
            this.fuegeTabEin();
            return;
          }
        },
        true,
      );
      const hinweis = editorBox.createDiv({ cls: "bsc-card-hint" });
      hinweis.createSpan({ text: "⌘↵ speichern" });
      hinweis.createSpan({ text: "Esc verwerfen" });
      hinweis.createSpan({ text: "⌘B fett" });
      hinweis.createSpan({ text: "⌘I kursiv" });
      hinweis.createSpan({ text: "⌘K Link" });

      window.setTimeout(() => {
        feld.focus();
        feld.setSelectionRange(feld.value.length, feld.value.length);
        feld.style.height = "auto";
        feld.style.height = `${feld.scrollHeight}px`;
      }, 0);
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

  /**
   * Setzt den Bearbeitungsentwurf wieder mit dem geschützten Frontmatter zusammen.
   * Falls der Entwurf bereits ein Frontmatter enthält (z. B. in Tests), wird
   * dieses nicht doppelt vorangestellt.
   */
  private vollerInhalt(entwurf: string): string {
    if (!this.frontmatter) return entwurf;
    if (entwurf.startsWith("---")) return entwurf;
    return `${this.frontmatter}${entwurf}`;
  }

  private async beginneBearbeitung(datei: TFile, inhalt: string): Promise<void> {
    // Konnte der vorige Entwurf nicht gesichert werden, wird er hier nicht
    // überschrieben — sonst kostet ein Klick auf den Stift der Nachbarkarte
    // genau den Text, den die Meldung gerade zu bewahren versprochen hat.
    if (!(await this.sichereEntwurf())) return;
    this.bearbeitet = datei.path;
    this.grundlage = inhalt;

    const fmLang = frontmatterLength(inhalt);
    if (fmLang > 0) {
      this.frontmatter = inhalt.slice(0, fmLang);
      this.entwurf = inhalt.slice(fmLang);
    } else {
      this.frontmatter = "";
      this.entwurf = inhalt;
    }
    await this.zeichne();
    this.aktiviereEditorScope();
  }

  private aktiviereEditorScope(): void {
    if (this.editorScope) return;

    const istImEditor = () => {
      if (!this.istEditorAktiv() || !this.aktivesTextfeld) return false;
      const dok = this.aktivesTextfeld.ownerDocument;
      const aktiv = dok?.activeElement;
      return (
        aktiv === this.aktivesTextfeld ||
        this.aktivesTextfeld.contains(aktiv as Node) ||
        (aktiv instanceof HTMLElement && aktiv.closest(".bsc-card-editor") !== null)
      );
    };

    const scope = new Scope(this.app.scope);

    const handleBold = (evt: KeyboardEvent) => {
      if (!istImEditor()) return;
      evt.preventDefault();
      this.formatiereFett();
      return false;
    };
    scope.register(["Mod"], "b", handleBold);
    scope.register(["Mod"], "B", handleBold);

    const handleItalic = (evt: KeyboardEvent) => {
      if (!istImEditor()) return;
      evt.preventDefault();
      this.formatiereKursiv();
      return false;
    };
    scope.register(["Mod"], "i", handleItalic);
    scope.register(["Mod"], "I", handleItalic);

    const handleLink = (evt: KeyboardEvent) => {
      if (!istImEditor()) return;
      evt.preventDefault();
      this.formatiereLink();
      return false;
    };
    scope.register(["Mod"], "k", handleLink);
    scope.register(["Mod"], "K", handleLink);

    scope.register(["Mod"], "Enter", (evt: KeyboardEvent) => {
      if (!istImEditor()) return;
      evt.preventDefault();
      void this.speichereEntwurf();
      return false;
    });

    scope.register([], "Escape", (evt: KeyboardEvent) => {
      if (!istImEditor()) return;
      evt.preventDefault();
      void this.verwirfEntwurf();
      return false;
    });

    scope.register([], "Tab", (evt: KeyboardEvent) => {
      if (!istImEditor()) return;
      evt.preventDefault();
      this.fuegeTabEin();
      return false;
    });

    this.editorScope = scope;
    if (this.app.keymap && typeof this.app.keymap.pushScope === "function") {
      this.app.keymap.pushScope(scope);
    }

    const win = this.aktivesTextfeld?.ownerDocument?.defaultView ?? (typeof window !== "undefined" ? window : null);
    if (win && typeof win.addEventListener === "function") {
      this.fensterKeydown = (ereignis: KeyboardEvent) => {
        if (ereignis.defaultPrevented) return;
        if (!istImEditor()) return;

        const modKey = ereignis.metaKey || ereignis.ctrlKey;
        const keyLower = ereignis.key ? ereignis.key.toLowerCase() : "";

        if (
          modKey &&
          (ereignis.key === "Enter" ||
            ereignis.code === "Enter" ||
            ereignis.code === "NumpadEnter")
        ) {
          ereignis.preventDefault();
          ereignis.stopPropagation();
          ereignis.stopImmediatePropagation();
          void this.speichereEntwurf();
          return;
        }

        if (ereignis.key === "Escape" || ereignis.code === "Escape") {
          ereignis.preventDefault();
          ereignis.stopPropagation();
          ereignis.stopImmediatePropagation();
          void this.verwirfEntwurf();
          return;
        }

        if (modKey && (keyLower === "b" || ereignis.code === "KeyB")) {
          ereignis.preventDefault();
          ereignis.stopPropagation();
          ereignis.stopImmediatePropagation();
          this.formatiereFett();
          return;
        }

        if (modKey && (keyLower === "i" || ereignis.code === "KeyI")) {
          ereignis.preventDefault();
          ereignis.stopPropagation();
          ereignis.stopImmediatePropagation();
          this.formatiereKursiv();
          return;
        }

        if (modKey && (keyLower === "k" || ereignis.code === "KeyK")) {
          ereignis.preventDefault();
          ereignis.stopPropagation();
          ereignis.stopImmediatePropagation();
          this.formatiereLink();
          return;
        }

        if (ereignis.key === "Tab" || ereignis.code === "Tab") {
          ereignis.preventDefault();
          ereignis.stopPropagation();
          ereignis.stopImmediatePropagation();
          this.fuegeTabEin();
          return;
        }
      };
      win.addEventListener("keydown", this.fensterKeydown, true);
    }
  }

  private deaktiviereEditorScope(): void {
    if (this.editorScope) {
      if (this.app.keymap && typeof this.app.keymap.popScope === "function") {
        this.app.keymap.popScope(this.editorScope);
      }
      this.editorScope = null;
    }
    if (this.fensterKeydown) {
      const win = this.aktivesTextfeld?.ownerDocument?.defaultView ?? (typeof window !== "undefined" ? window : null);
      if (win && typeof win.removeEventListener === "function") {
        win.removeEventListener("keydown", this.fensterKeydown, true);
      }
      this.fensterKeydown = null;
    }
  }

  /** Prüft, ob der Inline-Editor für eine Notiz gerade aktiv ist. */
  istEditorAktiv(): boolean {
    return this.bearbeitet !== null && this.aktivesTextfeld !== null;
  }

  formatiereFett(): void {
    this.wendeFormatierungAn((vorher, auswahl, nachher) => {
      const t = auswahl || "Text";
      return {
        text: `${vorher}**${t}**${nachher}`,
        cursorStart: vorher.length + 2,
        cursorEnd: vorher.length + 2 + t.length,
      };
    });
  }

  formatiereKursiv(): void {
    this.wendeFormatierungAn((vorher, auswahl, nachher) => {
      const t = auswahl || "Text";
      return {
        text: `${vorher}*${t}*${nachher}`,
        cursorStart: vorher.length + 1,
        cursorEnd: vorher.length + 1 + t.length,
      };
    });
  }

  formatiereZitat(): void {
    this.wendeFormatierungAn((vorher, auswahl, nachher) => {
      const t = auswahl || "Zitat";
      const praefix = vorher.endsWith("\n") || vorher === "" ? "> " : "\n> ";
      return {
        text: `${vorher}${praefix}${t}${nachher}`,
        cursorStart: vorher.length + praefix.length,
        cursorEnd: vorher.length + praefix.length + t.length,
      };
    });
  }

  formatiereListe(): void {
    this.wendeFormatierungAn((vorher, auswahl, nachher) => {
      const t = auswahl || "Punkt";
      const praefix = vorher.endsWith("\n") || vorher === "" ? "- " : "\n- ";
      return {
        text: `${vorher}${praefix}${t}${nachher}`,
        cursorStart: vorher.length + praefix.length,
        cursorEnd: vorher.length + praefix.length + t.length,
      };
    });
  }

  formatiereLink(): void {
    this.wendeFormatierungAn((vorher, auswahl, nachher) => {
      const t = auswahl || "Link";
      return {
        text: `${vorher}[[${t}]]${nachher}`,
        cursorStart: vorher.length + 2,
        cursorEnd: vorher.length + 2 + t.length,
      };
    });
  }

  fuegeTabEin(): void {
    this.wendeFormatierungAn((vorher, _auswahl, nachher) => {
      return {
        text: `${vorher}  ${nachher}`,
        cursorStart: vorher.length + 2,
        cursorEnd: vorher.length + 2,
      };
    });
  }

  private wendeFormatierungAn(
    umschliessen: (vorher: string, auswahl: string, nachher: string) => {
      text: string;
      cursorStart: number;
      cursorEnd: number;
    },
  ): void {
    const feld = this.aktivesTextfeld;
    if (!feld) return;
    const start = feld.selectionStart ?? 0;
    const end = feld.selectionEnd ?? 0;
    const val = feld.value;
    const vorher = val.slice(0, start);
    const auswahl = val.slice(start, end);
    const nachher = val.slice(end);
    const res = umschliessen(vorher, auswahl, nachher);
    feld.value = res.text;
    this.entwurf = res.text;
    feld.focus();
    feld.setSelectionRange(res.cursorStart, res.cursorEnd);
    feld.style.height = "auto";
    feld.style.height = `${feld.scrollHeight}px`;
    feld.dispatchEvent?.(new Event("input", { bubbles: true }));
  }

  async speichereEntwurf(): Promise<void> {
    this.deaktiviereEditorScope();
    const ok = await this.sichereEntwurf();
    if (ok) this.aktivesTextfeld = null;
    await this.zeichne();
  }

  async verwirfEntwurf(): Promise<void> {
    this.deaktiviereEditorScope();
    this.bearbeitet = null;
    this.aktivesTextfeld = null;
    this.entwurf = "";
    this.frontmatter = "";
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
  private async sichereEntwurf(): Promise<boolean> {
    if (!this.bearbeitet) return true;
    const pfad = this.bearbeitet;

    const datei = this.app.vault.getAbstractFileByPath(pfad);
    if (!(datei instanceof TFile)) {
      this.bearbeitet = null;
      this.aktivesTextfeld = null;
      this.entwurf = "";
      this.frontmatter = "";
      this.grundlage = "";
      this.deaktiviereEditorScope();
      return true;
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
      return false;
    }

    const vollerEntwurf = this.vollerInhalt(entwurf);

    await this.app.vault.process(datei, (aktuell) => {
      if (aktuell !== grundlage) {
        konflikt = true;
        return aktuell;
      }
      if (aktuell === vollerEntwurf) return aktuell;
      geschrieben = true;
      return vollerEntwurf;
    });

    if (konflikt) {
      // Feld offen lassen — der Entwurf ist das Einzige, was der Nutzer noch hat.
      new Notice(
        `${datei.basename} wurde inzwischen anderswo geändert. Nicht gespeichert — ` +
          `Text sichern und die Bearbeitung neu beginnen.`,
      );
      return false;
    }

    this.bearbeitet = null;
    this.aktivesTextfeld = null;
    this.entwurf = "";
    this.frontmatter = "";
    this.grundlage = "";
    this.deaktiviereEditorScope();
    if (geschrieben) new Notice(`Gespeichert: ${datei.basename}`);
    return true;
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

  private async zeichneErwaehnungen(
    eltern: HTMLElement,
    traeger: Component,
    erwaehnungen: MentionHit[],
  ): Promise<void> {
    const bereich = this.abschnitt(eltern, "Erwähnungen im Vault", erwaehnungen.length);

    if (erwaehnungen.length === 0) {
      bereich.createDiv({
        cls: "bsc-study-hint",
        text: "Keine weiteren Notizen zitieren diesen Vers.",
      });
      return;
    }

    this.zeigeUebermacht(bereich, erwaehnungen);

    for (const treffer of erwaehnungen) {
      const karte = bereich.createDiv({ cls: "bsc-card" });

      const kopf = karte.createDiv({ cls: "bsc-card-head" });
      setIcon(kopf.createSpan({ cls: "bsc-card-icon" }), "file-text");
      const titel = kopf.createSpan({
        cls: "bsc-card-title is-clickable",
        text: treffer.file.basename,
        attr: { title: `${treffer.file.path} (Zeile ${treffer.mention.line} anspringen)` },
      });
      titel.onclick = (e: MouseEvent) => {
        e.stopPropagation();
        void oeffneBeiZeile(this.app, treffer.file, treffer.mention.line);
      };

      kopf.createSpan({
        cls: "bsc-verse-badge",
        text: `Z. ${treffer.mention.line}`,
        attr: { title: `Zeile ${treffer.mention.line}` },
      });

      const tab = kopf.createEl("button", {
        cls: "bsc-card-act",
        attr: { "aria-label": "In neuem Tab öffnen", title: "In neuem Tab öffnen" },
      });
      setIcon(tab, "external-link");
      tab.onclick = (e: MouseEvent) => {
        e.stopPropagation();
        void oeffneNotiz(this.app, treffer.file);
      };

      await this.zeichneAuszug(karte, traeger, treffer);
    }
  }

  /**
   * Auszug mit hervorgehobener Bibelstelle — als Markdown gerendert.
   *
   * Vorher standen hier fünf `createSpan`, und damit stand in der Karte, was
   * in der Datei steht: `![[1. Mose 1#1-3]]`, `**fett**`, `- ` am Zeilenanfang.
   * Die Notizkarten darüber gehen längst durch `MarkdownRenderer`; hier fehlte
   * es, weil die Hervorhebung an Zeichenpositionen des Quelltextes hängt und
   * die das Rendern nicht überleben.
   *
   * Sie überleben es nicht — also geschieht die Hervorhebung auf beiden Seiten
   * des Renderns, je nach Form der Fundstelle:
   *
   *   Fliesstext  Die Markierung wandert *vorher* in den Quelltext. Eine
   *               Bibelstelle wie `1Mo 49:14` enthält nichts, was Markdown
   *               deuten könnte, ein `<span>` darum ist unschädlich.
   *   Wiki-Link   Umschlossen würde Obsidian ihn nicht mehr auflösen. Er wird
   *               *nachher* am fertigen `<a>` erkannt, über sein Ziel.
   *
   * Die Auslassungspunkte stehen als Klasse am Rahmen und nicht im Text: ein
   * „… “ vor einem Aufzählungsstrich oder einer Überschrift machte aus dem
   * Absatz etwas anderes.
   */
  private async zeichneAuszug(
    karte: HTMLElement,
    traeger: Component,
    treffer: MentionHit,
  ): Promise<void> {
    const koerper = karte.createDiv({ cls: "bsc-card-body markdown-rendered" });
    const { text, matchStart, matchEnd, truncatedBefore, truncatedAfter } = treffer.snippet;

    if (truncatedBefore) koerper.addClass("is-cut-before");
    if (truncatedAfter) koerper.addClass("is-cut-after");

    const ziel = linkZiel(treffer.mention.matchText);
    const quelle = ziel === null ? markiereFundstelle(text, matchStart, matchEnd) : text;

    await MarkdownRenderer.render(this.app, quelle, koerper, treffer.file.path, traeger);

    if (ziel !== null) this.hebeLinkHervor(koerper, ziel);
  }

  /**
   * Weist auf einen Ordner hin, der die Erwähnungen überdeckt — und bietet an,
   * ihn auszunehmen.
   *
   * Die Einstellung dafür gab es längst; sie ist ab Werk leer, und nichts sagte
   * dem Nutzer, dass es sie gibt. Nachgerechnet an einem echten Vault: von 9458
   * gefundenen Bibelstellen stammten 9356 aus einem einzigen OneNote-Import und
   * 102 aus dem laufenden Studium. Der Studienbereich zeigte 99 % Rauschen.
   *
   * Der Hinweis erscheint nur, wo tatsächlich etwas überdeckt ist — ein
   * Hinweis, der immer kommt, wird weggeklickt und hilft dann nicht mehr.
   */
  private zeigeUebermacht(bereich: HTMLElement, erwaehnungen: MentionHit[]): void {
    const treffer = ueberdeckenderOrdner(erwaehnungen.map((e) => e.file.path));
    if (!treffer) return;

    const kasten = bereich.createDiv({ cls: "bsc-study-uebermacht" });
    setIcon(kasten.createSpan({ cls: "bsc-card-icon" }), "filter");
    kasten.createSpan({
      text:
        `${treffer.davon} von ${treffer.gesamt} Erwähnungen stehen in „${treffer.ordner}“. ` +
        `Ein importiertes Archiv überdeckt das laufende Studium leicht.`,
    });

    const knopf = kasten.createEl("button", { cls: "bsc-chip" });
    knopf.createSpan({ text: `„${treffer.ordner}“ ausnehmen` });
    knopf.onclick = () => {
      knopf.setAttribute("disabled", "true");
      void this.ordnerAusnehmen(treffer.ordner);
    };
  }

  /**
   * Markiert den gerenderten Link, der die gesuchte Stelle nennt.
   *
   * Obsidian schreibt das Linkziel unverändert nach `data-href`; verglichen
   * wird also gegen genau das, was zwischen den Klammern stand. Steht dieselbe
   * Stelle im Absatz mehrmals, werden alle markiert — das ist richtiger, als
   * eine davon zu erraten.
   */
  private hebeLinkHervor(koerper: HTMLElement, ziel: string): void {
    for (const link of Array.from(koerper.querySelectorAll?.("a") ?? [])) {
      const gefunden = link.getAttribute("data-href") ?? link.getAttribute("href") ?? "";
      if (gefunden.trim() === ziel) link.addClass("bsc-mention");
    }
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
   * Medien zum Vers — gebaut von `StudyMedia`.
   *
   * Gesammelt wird zuerst, gezeichnet danach: die Zahl im Abschnittskopf
   * steht erst fest, wenn beide Quellen zusammengelaufen sind.
   */
  private async zeichneMedien(eltern: HTMLElement): Promise<void> {
    if (!this.book || this.verse === null) return;
    const ziel = { book: this.book, chapter: this.chapter, verse: this.verse };

    const alle = await this.medienBereich.sammle(ziel);
    this.medienBereich.zeichneIn(this.abschnitt(eltern, "Medien zum Vers", alle.length), alle, ziel);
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
    this.deaktiviereEditorScope();
    if (await this.sichereEntwurf()) return;
    await this.retteEntwurf();
  }

  /**
   * Legt einen Entwurf, der nicht in seine Datei kann, als eigene Datei ab.
   *
   * Der Name trägt den Zeitstempel, damit ein zweiter Versuch den ersten nicht
   * überschreibt, und liegt neben dem Original, damit er dort auftaucht, wo
   * der Nutzer ihn sucht.
   */
  private async retteEntwurf(): Promise<void> {
    this.deaktiviereEditorScope();
    const pfad = this.bearbeitet;
    const vollerEntwurf = this.vollerInhalt(this.entwurf);
    this.bearbeitet = null;
    this.entwurf = "";
    this.frontmatter = "";
    this.grundlage = "";
    if (!pfad || vollerEntwurf.trim() === "") return;

    const stempel = new Date()
      .toISOString()
      .slice(0, 16)
      .replace("T", "-")
      .replace(":", "");
    const ziel = `${pfad.replace(/\.md$/i, "")}.konflikt-${stempel}.md`;

    try {
      await this.app.vault.create(ziel, vollerEntwurf);
      new Notice(`Nicht gespeicherter Entwurf abgelegt unter ${ziel}`, 12000);
    } catch (fehler) {
      new Notice(`Der Entwurf konnte nicht gerettet werden: ${String(fehler)}`, 12000);
    }
  }
}
