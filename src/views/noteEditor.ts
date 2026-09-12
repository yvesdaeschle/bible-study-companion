import { App, Notice, Scope, TFile, setIcon } from "obsidian";
import { frontmatterLength } from "../core/snippetExtractor";
import {
  registerEditorShortcuts,
  handleEditorKey,
  type NoteEditorHost,
} from "./noteEditorKeymap";

/**
 * The note editor in the study pane.
 *
 * A note can be edited beside the Bible text without leaving the reader. This
 * is the only part of the study pane with state of its own — draft, baseline,
 * protected frontmatter, open scope — and the only one that writes into the
 * user's note files. In `StudyPane` it was spread between card building and
 * mention lists; here it sits together, and every place that touches the draft
 * fits on one screen.
 *
 * Three rules hold the state together:
 *
 * 1. **A draft is never silently dropped.** Not on a verse change, not on a
 *    click on a neighbouring card, not on closing the view. If it cannot be
 *    written the field stays open — and where there is no field any more, it
 *    lands as a file of its own beside the original.
 * 2. **Writing happens only on the baseline it came from.** If the file
 *    meanwhile holds something else, nothing is written.
 * 3. **The frontmatter does not belong in the draft.** It is split off on
 *    opening and prepended again on writing, so that a `verse:` cannot be
 *    edited away by accident — the whole index hangs off it.
 */
export class NoteEditor implements NoteEditorHost {
  /** Path of the note currently being edited. */
  private editingPath: string | null = null;
  private draft = "";
  /**
   * Existing YAML frontmatter of the file being edited. Hidden and protected
   * while editing, and automatically prepended again on save.
   */
  private frontmatter = "";
  /**
   * The file content the draft builds on.
   *
   * The whole file is edited. If on save something else sits on disk than
   * here, somebody else wrote — a second tab, sync, the plugin itself. The
   * draft must not simply be pressed over it; that would lose the other change
   * entirely.
   */
  private baseline = "";
  /** The active editing field, while a note is being edited. */
  private activeTextarea: HTMLTextAreaElement | null = null;
  /** Obsidian scope that gives the editor's shortcuts precedence. */
  private editorScope: Scope | null = null;
  /** Listener on the window while editing is active. */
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
    /** Redraws the study pane — after beginning, saving, discarding. */
    private readonly redrawPane: () => Promise<void>,
  ) {}

  /** Which note is currently open. */
  get path(): string | null {
    return this.editingPath;
  }

  /** Is there a draft open at all? */
  isOpen(): boolean {
    return this.editingPath !== null;
  }

  /** Is a draft open *and* is there a field for it? */
  isActive(): boolean {
    return this.editingPath !== null && this.activeTextarea !== null;
  }

  // -------------------------------------------------------------- Beginning

  async begin(file: TFile, content: string): Promise<void> {
    // If the previous draft could not be saved, it is not overwritten here —
    // otherwise a click on the neighbouring card's pencil costs exactly the
    // text the notice just promised to preserve.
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

  // ---------------------------------------------------------------- Drawing

  /** Save and discard in the card's header. */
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

  /** Toolbar, textarea and shortcut hint. */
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
      // Stops the textarea losing focus on mobile, which would collapse the
      // on-screen keyboard when a formatting button is tapped.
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
        // The same list as in the scope and the window capture. If no key
        // matches, the event continues unchanged into the textarea.
        handleEditorKey(event, this, () => this.isActive());
      },
      true,
    );

    const hint = editorBox.createDiv({ cls: "bsc-card-hint" });
    hint.createSpan({ text: "⌘↵ speichern" });
    hint.createSpan({ text: "Esc verwerfen" });
    hint.createSpan({ text: "⌘B fett" });
    hint.createSpan({ text: "⌘I kursiv" });
    hint.createSpan({ text: "⌘K Link" });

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
     * Additionally on the window, in the capture phase.
     *
     * A listener on the window runs before one on the document — and Obsidian
     * listens on the document. Without this layer Obsidian's own `Mod+B` got
     * there first, before the textarea ever saw the key.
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

  /** Unregisters the scope and the window listener. */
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

  // ------------------------------------------------------------- Formatting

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
      const prefix = before.endsWith("\n") || before === "" ? "> " : "\n> ";
      return {
        text: `${before}${prefix}${t}${after}`,
        cursorStart: before.length + prefix.length,
        cursorEnd: before.length + prefix.length + t.length,
      };
    });
  }

  formatList(): void {
    this.applyFormatting((before, selection, after) => {
      const t = selection || "Punkt";
      const prefix = before.endsWith("\n") || before === "" ? "- " : "\n- ";
      return {
        text: `${before}${prefix}${t}${after}`,
        cursorStart: before.length + prefix.length,
        cursorEnd: before.length + prefix.length + t.length,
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

  insertTab(): void {
    this.applyFormatting((before, _selection, after) => ({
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

  // ----------------------------------------------------------------- Saving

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

  /** Resets all draft state. */
  private clear(): void {
    this.editingPath = null;
    this.activeTextarea = null;
    this.draft = "";
    this.frontmatter = "";
    this.baseline = "";
  }

  /**
   * Reassembles the draft with the protected frontmatter.
   *
   * If the draft already contains a frontmatter (in tests, say), it is not
   * prepended twice.
   */
  private fullContent(draft: string): string {
    if (!this.frontmatter) return draft;
    if (draft.startsWith("---")) return draft;
    return `${this.frontmatter}${draft}`;
  }

  /**
   * Writes an open draft back, if it changed.
   *
   * Reading, comparing and writing happen inside one `vault.process` so that
   * nothing can come between the check and the write. If the file changed
   * since the field was opened, **nothing** is written — the draft stays open
   * so the user can decide.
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
     * An empty draft is not written — but neither is it silently discarded.
     *
     * That is exactly what used to happen: the field closed, the old version
     * came back, and there was no notice. Anyone who had emptied the note
     * deliberately saw their work undone without learning why. Now the field
     * stays open and says what to do.
     */
    if (draft.trim() === "" && baseline.trim() !== "") {
      new Notice(
        `${file.basename} wurde nicht geleert. Eine Notiz hier ganz zu löschen ` +
          `ginge zu leicht von der Hand — dafür bitte die Datei selbst öffnen. ` +
          `Der Entwurf bleibt stehen.`,
      );
      return false;
    }

    const fullDraft = this.fullContent(draft);

    await this.app.vault.process(file, (current) => {
      if (current !== baseline) {
        konflikt = true;
        return current;
      }
      if (current === fullDraft) return current;
      written = true;
      return fullDraft;
    });

    if (konflikt) {
      // Leave the field open — the draft is all the user has left.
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
   * Files a draft that cannot reach its own file as a file of its own.
   *
   * The name carries a timestamp so a second attempt does not overwrite the
   * first, and it sits beside the original so it turns up where the user will
   * look for it.
   */
  async rescue(): Promise<void> {
    this.detachScope();
    const path = this.editingPath;
    const fullDraft = this.fullContent(this.draft);
    this.clear();
    if (!path || fullDraft.trim() === "") return;

    const stempel = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "");
    const target = `${path.replace(/\.md$/i, "")}.konflikt-${stempel}.md`;

    try {
      await this.app.vault.create(target, fullDraft);
      new Notice(`Nicht gespeicherter Entwurf abgelegt unter ${target}`, 12000);
    } catch (error) {
      new Notice(`Der Entwurf konnte nicht gerettet werden: ${String(error)}`, 12000);
    }
  }
}
