import { App, Notice, Scope, TFile, setIcon } from "obsidian";
import { frontmatterLength } from "../core/snippetExtractor";
import {
  registerEditorShortcuts,
  handleEditorKey,
  type NoteEditorHost,
} from "./noteEditorKeymap";

/**
 * Der Notiz-Editor im Studienbereich.
 *
 * Eine Notiz lässt sich neben dem Bibeltext bearbeiten, ohne den Leser zu
 * verlassen. Das ist der einzige Teil des Studienbereichs mit eigenem
 * Zustand — Entwurf, Grundlage, geschütztes Frontmatter, offener Scope — und
 * der einzige, der in Notizdateien des Nutzers schreibt. Im `StudyPane` lag er
 * zwischen Kartenaufbau und Erwähnungslisten verteilt; hier steht er
 * zusammenhängend, und jede Stelle, die den Entwurf anfasst, ist auf einem
 * Bildschirm zu sehen.
 *
 * Drei Regeln, die den Zustand zusammenhalten:
 *
 * 1. **Ein Entwurf wird nie stillschweigend fallengelassen.** Weder beim
 *    Verswechsel noch beim Klick auf eine Nachbarkarte noch beim Schliessen
 *    der Ansicht. Lässt er sich nicht schreiben, bleibt das Feld offen — und
 *    wo es kein Feld mehr gibt, landet er als eigene Datei daneben.
 * 2. **Geschrieben wird nur auf der Grundlage, auf der er entstand.** Steht in
 *    der Datei inzwischen etwas anderes, wird nicht written.
 * 3. **Das Frontmatter gehört nicht in den Entwurf.** Es wird beim Öffnen
 *    abgetrennt und beim Schreiben wieder vorangestellt, damit ein `verse:`
 *    nicht versehentlich wegeditiert wird — daran hängt der ganze Index.
 */
export class NoteEditor implements NoteEditorHost {
  /** Pfad der Notiz, die gerade editingPath wird. */
  private editingPath: string | null = null;
  private draft = "";
  /**
   * Vorhandener YAML-Frontmatter der Datei, die editingPath wird.
   * Wird beim Bearbeiten ausgeblendet und geschützt und beim Speichern
   * automatisch wieder vorangestellt.
   */
  private frontmatter = "";
  /**
   * Der Dateiinhalt, auf dem der Entwurf aufsetzt.
   *
   * Bearbeitet wird die ganze Datei. Steht beim Speichern etwas anderes auf
   * der Platte als hier, hat jemand anders written — ein zweiter Tab, die
   * Synchronisation, das Plugin selbst. Dann darf der Entwurf nicht einfach
   * darübergebügelt werden; das verlöre die fremde Änderung vollständig.
   */
  private baseline = "";
  /** Das aktive Bearbeitungsfeld, falls gerade eine Notiz editiert wird. */
  private activeTextarea: HTMLTextAreaElement | null = null;
  /** Obsidian-Scope zur Bevorzugung der Editor-Kürzel. */
  private editorScope: Scope | null = null;
  /** Zuhörer am Fenster während der aktiven Bearbeitung. */
  private windowKeydown: ((event: KeyboardEvent) => void) | null = null;
  /**
   * The window `windowKeydown` is attached to.
   *
   * Held on to rather than re-derived in `detachScope` from `activeTextarea`:
   * `save()` clears the field via `clear()` and only then unregisters. The
   * derivation therefore fell back to the global `window` — in a popped-out
   * window the listener was removed from the *main* window, where it never
   * hung, and stayed on the one where it did. Every verse change and every
   * click on another card added one more.
   */
  private scopeWindow: Window | null = null;

  constructor(
    private readonly app: App,
    /** Zeichnet den Studienbereich updated — nach Beginnen, Speichern, Verwerfen. */
    private readonly redrawPane: () => Promise<void>,
  ) {}

  /** Welche Notiz gerade offen ist. */
  get path(): string | null {
    return this.editingPath;
  }

  /** Steht überhaupt ein Entwurf offen? */
  isOpen(): boolean {
    return this.editingPath !== null;
  }

  /** Steht ein Entwurf offen *und* gibt es ein Feld dafür? */
  isActive(): boolean {
    return this.editingPath !== null && this.activeTextarea !== null;
  }

  // ------------------------------------------------------------- Beginnen

  async begin(file: TFile, content: string): Promise<void> {
    // Konnte der vorige Entwurf nicht gesichert werden, wird er hier nicht
    // überschrieben — sonst kostet ein Klick auf den Stift der Nachbarkarte
    // genau den Text, den die Meldung gerade zu bewahren versprochen hat.
    if (!(await this.save())) return;
    this.editingPath = file.path;
    this.baseline = content;

    const fmLang = frontmatterLength(content);
    if (fmLang > 0) {
      this.frontmatter = content.slice(0, fmLang);
      this.draft = content.slice(fmLang);
    } else {
      this.frontmatter = "";
      this.draft = content;
    }
    await this.redrawPane();
    this.attachScope();
  }

  // -------------------------------------------------------------- Zeichnen

  /** Speichern und Verwerfen in der Kopfzeile der Karte. */
  drawHeaderButtons(header: HTMLElement): void {
    const speichern = header.createEl("button", {
      cls: "bsc-card-act is-ok",
      attr: { "aria-label": "Speichern (⌘↵)" },
    });
    setIcon(speichern, "check");
    speichern.onclick = () => void this.saveDraft();

    const verwerfen = header.createEl("button", {
      cls: "bsc-card-act",
      attr: { "aria-label": "Verwerfen (Esc)" },
    });
    setIcon(verwerfen, "x");
    verwerfen.onclick = () => void this.discardDraft();
  }

  /** Werkzeugleiste, Textfeld und Kürzelhinweis. */
  drawField(parent: HTMLElement): void {
    const editorBox = parent.createDiv({ cls: "bsc-card-editor" });

    const toolbar = editorBox.createDiv({ cls: "bsc-card-edit-toolbar" });
    const formatGruppe = toolbar.createDiv({ cls: "bsc-card-edit-tools" });

    const addTool = (label: string, icon: string, action: () => void) => {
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
        action();
      };
    };

    addTool("Fett (**)", "bold", () => this.formatBold());
    addTool("Kursiv (*)", "italic", () => this.formatItalic());
    addTool("Zitat (>)", "quote", () => this.formatQuote());
    addTool("Aufzählung (-)", "list", () => this.formatList());
    addTool("Wikilink ([[)", "link", () => this.formatLink());

    if (this.frontmatter) {
      const fmBadge = toolbar.createSpan({ cls: "bsc-card-fm-badge" });
      setIcon(fmBadge, "shield-check");
      fmBadge.createSpan({ text: "Frontmatter geschützt" });
      fmBadge.setAttribute("title", "YAML-Metadaten bleiben beim Bearbeiten intakt");
    }

    const field = editorBox.createEl("textarea", {
      cls: "bsc-card-edit",
      attr: { placeholder: "Notizinhalt eingeben…" },
    });
    this.activeTextarea = field;
    field.value = this.draft;
    field.addEventListener("input", () => {
      this.draft = field.value;
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight}px`;
    });
    field.addEventListener("focus", () => this.attachScope());
    field.addEventListener(
      "keydown",
      (event) => {
        // Dieselbe Liste wie in Scope und Fenster-Aufnahme. Greift keine
        // Taste, läuft das Ereignis unverändert weiter ins Textfeld.
        handleEditorKey(event, this, () => this.isActive());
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
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight}px`;
    }, 0);
  }

  // ----------------------------------------------------------------- Scope

  private attachScope(): void {
    if (this.editorScope) return;

    const isInEditor = () => {
      if (!this.isActive() || !this.activeTextarea) return false;
      const dok = this.activeTextarea.ownerDocument;
      const active = dok?.activeElement;
      return (
        active === this.activeTextarea ||
        this.activeTextarea.contains(active as Node) ||
        (active instanceof HTMLElement && active.closest(".bsc-card-editor") !== null)
      );
    };

    const scope = new Scope(this.app.scope);
    registerEditorShortcuts(scope, () => this, isInEditor);

    this.editorScope = scope;
    if (this.app.keymap && typeof this.app.keymap.pushScope === "function") {
      this.app.keymap.pushScope(scope);
    }

    /*
     * Zusätzlich am Fenster, in der Aufnahmephase.
     *
     * Ein Zuhörer am Fenster läuft vor dem am Dokument — und Obsidian hört am
     * Dokument. Ohne diese Schicht griff Obsidians eigenes `Mod+B` zuerst zu,
     * bevor das Textfeld die Taste überhaupt sah.
     */
    const win =
      this.activeTextarea?.ownerDocument?.defaultView ??
      (typeof window !== "undefined" ? window : null);
    if (win && typeof win.addEventListener === "function") {
      this.windowKeydown = (event: KeyboardEvent) => {
        handleEditorKey(event, this, isInEditor);
      };
      this.scopeWindow = win;
      win.addEventListener("keydown", this.windowKeydown, true);
    }
  }

  /** Meldet Scope und Fensterzuhörer wieder ab. */
  detachScope(): void {
    if (this.editorScope) {
      if (this.app.keymap && typeof this.app.keymap.popScope === "function") {
        this.app.keymap.popScope(this.editorScope);
      }
      this.editorScope = null;
    }
    if (this.windowKeydown) {
      // Exactly the window it hangs on — not whichever one is reachable now.
      const win = this.scopeWindow;
      if (win && typeof win.removeEventListener === "function") {
        win.removeEventListener("keydown", this.windowKeydown, true);
      }
      this.windowKeydown = null;
      this.scopeWindow = null;
    }
  }

  // ---------------------------------------------------------- Formatierung

  formatBold(): void {
    this.applyFormatting((before, selection, after) => {
      const t = selection || "Text";
      return {
        text: `${before}**${t}**${after}`,
        cursorStart: before.length + 2,
        cursorEnd: before.length + 2 + t.length,
      };
    });
  }

  formatItalic(): void {
    this.applyFormatting((before, selection, after) => {
      const t = selection || "Text";
      return {
        text: `${before}*${t}*${after}`,
        cursorStart: before.length + 1,
        cursorEnd: before.length + 1 + t.length,
      };
    });
  }

  formatQuote(): void {
    this.applyFormatting((before, selection, after) => {
      const t = selection || "Zitat";
      const praefix = before.endsWith("\n") || before === "" ? "> " : "\n> ";
      return {
        text: `${before}${praefix}${t}${after}`,
        cursorStart: before.length + praefix.length,
        cursorEnd: before.length + praefix.length + t.length,
      };
    });
  }

  formatList(): void {
    this.applyFormatting((before, selection, after) => {
      const t = selection || "Punkt";
      const praefix = before.endsWith("\n") || before === "" ? "- " : "\n- ";
      return {
        text: `${before}${praefix}${t}${after}`,
        cursorStart: before.length + praefix.length,
        cursorEnd: before.length + praefix.length + t.length,
      };
    });
  }

  formatLink(): void {
    this.applyFormatting((before, selection, after) => {
      const t = selection || "Link";
      return {
        text: `${before}[[${t}]]${after}`,
        cursorStart: before.length + 2,
        cursorEnd: before.length + 2 + t.length,
      };
    });
  }

  fuegeTabEin(): void {
    this.applyFormatting((before, _auswahl, after) => ({
      text: `${before}  ${after}`,
      cursorStart: before.length + 2,
      cursorEnd: before.length + 2,
    }));
  }

  private applyFormatting(
    wrapSelection: (
      before: string,
      selection: string,
      after: string,
    ) => { text: string; cursorStart: number; cursorEnd: number },
  ): void {
    const field = this.activeTextarea;
    if (!field) return;
    const start = field.selectionStart ?? 0;
    const end = field.selectionEnd ?? 0;
    const val = field.value;
    const before = val.slice(0, start);
    const selection = val.slice(start, end);
    const after = val.slice(end);
    const res = wrapSelection(before, selection, after);
    field.value = res.text;
    this.draft = res.text;
    field.focus();
    field.setSelectionRange(res.cursorStart, res.cursorEnd);
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
    field.dispatchEvent?.(new Event("input", { bubbles: true }));
  }

  // -------------------------------------------------------- Speichern

  async saveDraft(): Promise<void> {
    this.detachScope();
    const ok = await this.save();
    if (ok) this.activeTextarea = null;
    await this.redrawPane();
  }

  async discardDraft(): Promise<void> {
    this.detachScope();
    this.clear();
    await this.redrawPane();
  }

  /** Setzt allen Entwurfszustand zurück. */
  private clear(): void {
    this.editingPath = null;
    this.activeTextarea = null;
    this.draft = "";
    this.frontmatter = "";
    this.baseline = "";
  }

  /**
   * Setzt den Entwurf wieder mit dem geschützten Frontmatter zusammen.
   *
   * Falls der Entwurf bereits ein Frontmatter enthält (z. B. in Tests), wird
   * dieses nicht doppelt vorangestellt.
   */
  private fullContent(draft: string): string {
    if (!this.frontmatter) return draft;
    if (draft.startsWith("---")) return draft;
    return `${this.frontmatter}${draft}`;
  }

  /**
   * Schreibt einen offenen Entwurf zurück, falls er sich geändert hat.
   *
   * Lesen, Vergleichen und Schreiben geschehen in einem `vault.process`, damit
   * zwischen Prüfung und Schreibvorgang nichts dazwischenkommt. Hat sich die
   * Datei seit dem Öffnen des Feldes geändert, wird **nicht** written —
   * der Entwurf bleibt offen, damit der Nutzer entscheiden kann.
   */
  async save(): Promise<boolean> {
    if (!this.editingPath) return true;
    const path = this.editingPath;

    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) {
      this.clear();
      this.detachScope();
      return true;
    }

    const draft = this.draft;
    const baseline = this.baseline;
    let konflikt = false;
    let written = false;

    /*
     * Ein leerer Entwurf wird nicht written — aber er wird auch nicht
     * stillschweigend verworfen.
     *
     * Vorher passierte genau das: das Feld ging zu, die alte Fassung kam
     * zurück, und es gab keine Meldung. Wer die Notiz absichtlich geleert
     * hatte, sah seine Arbeit rückgängig gemacht, ohne zu erfahren, warum.
     * Jetzt bleibt das Feld offen und sagt, was zu tun ist.
     */
    if (draft.trim() === "" && baseline.trim() !== "") {
      new Notice(
        `${file.basename} wurde nicht geleert. Eine Notiz hier ganz zu löschen ` +
          `ginge zu leicht von der Hand — dafür bitte die Datei selbst öffnen. ` +
          `Der Entwurf bleibt stehen.`,
      );
      return false;
    }

    const vollerEntwurf = this.fullContent(draft);

    await this.app.vault.process(file, (current) => {
      if (current !== baseline) {
        konflikt = true;
        return current;
      }
      if (current === vollerEntwurf) return current;
      written = true;
      return vollerEntwurf;
    });

    if (konflikt) {
      // Feld offen lassen — der Entwurf ist das Einzige, was der Nutzer noch hat.
      new Notice(
        `${file.basename} wurde inzwischen anderswo geändert. Nicht gespeichert — ` +
          `Text sichern und die Bearbeitung neu beginnen.`,
      );
      return false;
    }

    this.clear();
    this.detachScope();
    if (written) new Notice(`Gespeichert: ${file.basename}`);
    return true;
  }

  /**
   * Legt einen Entwurf, der nicht in seine Datei kann, als eigene Datei ab.
   *
   * Der Name trägt den Zeitstempel, damit ein zweiter Versuch den ersten nicht
   * überschreibt, und liegt neben dem Original, damit er dort auftaucht, wo
   * der Nutzer ihn sucht.
   */
  async rescue(): Promise<void> {
    this.detachScope();
    const path = this.editingPath;
    const vollerEntwurf = this.fullContent(this.draft);
    this.clear();
    if (!path || vollerEntwurf.trim() === "") return;

    const stempel = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "");
    const target = `${path.replace(/\.md$/i, "")}.konflikt-${stempel}.md`;

    try {
      await this.app.vault.create(target, vollerEntwurf);
      new Notice(`Nicht gespeicherter Entwurf abgelegt unter ${target}`, 12000);
    } catch (error) {
      new Notice(`Der Entwurf konnte nicht gerettet werden: ${String(error)}`, 12000);
    }
  }
}
