import { App, Notice, Scope, TFile, setIcon } from "obsidian";
import { frontmatterLength } from "../core/snippetExtractor";
import {
  registriereEditorKuerzel,
  behandleEditorTaste,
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
 *    der Datei inzwischen etwas anderes, wird nicht geschrieben.
 * 3. **Das Frontmatter gehört nicht in den Entwurf.** Es wird beim Öffnen
 *    abgetrennt und beim Schreiben wieder vorangestellt, damit ein `verse:`
 *    nicht versehentlich wegeditiert wird — daran hängt der ganze Index.
 */
export class NoteEditor implements NoteEditorHost {
  /** Pfad der Notiz, die gerade bearbeitet wird. */
  private bearbeitet: string | null = null;
  private entwurf = "";
  /**
   * Vorhandener YAML-Frontmatter der Datei, die bearbeitet wird.
   * Wird beim Bearbeiten ausgeblendet und geschützt und beim Speichern
   * automatisch wieder vorangestellt.
   */
  private frontmatter = "";
  /**
   * Der Dateiinhalt, auf dem der Entwurf aufsetzt.
   *
   * Bearbeitet wird die ganze Datei. Steht beim Speichern etwas anderes auf
   * der Platte als hier, hat jemand anders geschrieben — ein zweiter Tab, die
   * Synchronisation, das Plugin selbst. Dann darf der Entwurf nicht einfach
   * darübergebügelt werden; das verlöre die fremde Änderung vollständig.
   */
  private grundlage = "";
  /** Das aktive Bearbeitungsfeld, falls gerade eine Notiz editiert wird. */
  private aktivesTextfeld: HTMLTextAreaElement | null = null;
  /** Obsidian-Scope zur Bevorzugung der Editor-Kürzel. */
  private editorScope: Scope | null = null;
  /** Zuhörer am Fenster während der aktiven Bearbeitung. */
  private fensterKeydown: ((ereignis: KeyboardEvent) => void) | null = null;
  /**
   * The window `fensterKeydown` is attached to.
   *
   * Held on to rather than re-derived in `scopeAb` from `aktivesTextfeld`:
   * `sichere()` clears the field via `leere()` and only then unregisters. The
   * derivation therefore fell back to the global `window` — in a popped-out
   * window the listener was removed from the *main* window, where it never
   * hung, and stayed on the one where it did. Every verse change and every
   * click on another card added one more.
   */
  private scopeWindow: Window | null = null;

  constructor(
    private readonly app: App,
    /** Zeichnet den Studienbereich neu — nach Beginnen, Speichern, Verwerfen. */
    private readonly neuZeichnen: () => Promise<void>,
  ) {}

  /** Welche Notiz gerade offen ist. */
  get pfad(): string | null {
    return this.bearbeitet;
  }

  /** Steht überhaupt ein Entwurf offen? */
  istOffen(): boolean {
    return this.bearbeitet !== null;
  }

  /** Steht ein Entwurf offen *und* gibt es ein Feld dafür? */
  istAktiv(): boolean {
    return this.bearbeitet !== null && this.aktivesTextfeld !== null;
  }

  // ------------------------------------------------------------- Beginnen

  async beginne(datei: TFile, inhalt: string): Promise<void> {
    // Konnte der vorige Entwurf nicht gesichert werden, wird er hier nicht
    // überschrieben — sonst kostet ein Klick auf den Stift der Nachbarkarte
    // genau den Text, den die Meldung gerade zu bewahren versprochen hat.
    if (!(await this.sichere())) return;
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
    await this.neuZeichnen();
    this.scopeAn();
  }

  // -------------------------------------------------------------- Zeichnen

  /** Speichern und Verwerfen in der Kopfzeile der Karte. */
  zeichneKopfknoepfe(kopf: HTMLElement): void {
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
  }

  /** Werkzeugleiste, Textfeld und Kürzelhinweis. */
  zeichneFeld(eltern: HTMLElement): void {
    const editorBox = eltern.createDiv({ cls: "bsc-card-editor" });

    const toolbar = editorBox.createDiv({ cls: "bsc-card-edit-toolbar" });
    const formatGruppe = toolbar.createDiv({ cls: "bsc-card-edit-tools" });

    const addTool = (label: string, icon: string, aktion: () => void) => {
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
    feld.addEventListener("focus", () => this.scopeAn());
    feld.addEventListener(
      "keydown",
      (ereignis) => {
        // Dieselbe Liste wie in Scope und Fenster-Aufnahme. Greift keine
        // Taste, läuft das Ereignis unverändert weiter ins Textfeld.
        behandleEditorTaste(ereignis, this, () => this.istAktiv());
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
  }

  // ----------------------------------------------------------------- Scope

  private scopeAn(): void {
    if (this.editorScope) return;

    const istImEditor = () => {
      if (!this.istAktiv() || !this.aktivesTextfeld) return false;
      const dok = this.aktivesTextfeld.ownerDocument;
      const aktiv = dok?.activeElement;
      return (
        aktiv === this.aktivesTextfeld ||
        this.aktivesTextfeld.contains(aktiv as Node) ||
        (aktiv instanceof HTMLElement && aktiv.closest(".bsc-card-editor") !== null)
      );
    };

    const scope = new Scope(this.app.scope);
    registriereEditorKuerzel(scope, () => this, istImEditor);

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
      this.aktivesTextfeld?.ownerDocument?.defaultView ??
      (typeof window !== "undefined" ? window : null);
    if (win && typeof win.addEventListener === "function") {
      this.fensterKeydown = (ereignis: KeyboardEvent) => {
        behandleEditorTaste(ereignis, this, istImEditor);
      };
      this.scopeWindow = win;
      win.addEventListener("keydown", this.fensterKeydown, true);
    }
  }

  /** Meldet Scope und Fensterzuhörer wieder ab. */
  scopeAb(): void {
    if (this.editorScope) {
      if (this.app.keymap && typeof this.app.keymap.popScope === "function") {
        this.app.keymap.popScope(this.editorScope);
      }
      this.editorScope = null;
    }
    if (this.fensterKeydown) {
      // Exactly the window it hangs on — not whichever one is reachable now.
      const win = this.scopeWindow;
      if (win && typeof win.removeEventListener === "function") {
        win.removeEventListener("keydown", this.fensterKeydown, true);
      }
      this.fensterKeydown = null;
      this.scopeWindow = null;
    }
  }

  // ---------------------------------------------------------- Formatierung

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
    this.wendeFormatierungAn((vorher, _auswahl, nachher) => ({
      text: `${vorher}  ${nachher}`,
      cursorStart: vorher.length + 2,
      cursorEnd: vorher.length + 2,
    }));
  }

  private wendeFormatierungAn(
    umschliessen: (
      vorher: string,
      auswahl: string,
      nachher: string,
    ) => { text: string; cursorStart: number; cursorEnd: number },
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

  // -------------------------------------------------------- Speichern

  async speichereEntwurf(): Promise<void> {
    this.scopeAb();
    const ok = await this.sichere();
    if (ok) this.aktivesTextfeld = null;
    await this.neuZeichnen();
  }

  async verwirfEntwurf(): Promise<void> {
    this.scopeAb();
    this.leere();
    await this.neuZeichnen();
  }

  /** Setzt allen Entwurfszustand zurück. */
  private leere(): void {
    this.bearbeitet = null;
    this.aktivesTextfeld = null;
    this.entwurf = "";
    this.frontmatter = "";
    this.grundlage = "";
  }

  /**
   * Setzt den Entwurf wieder mit dem geschützten Frontmatter zusammen.
   *
   * Falls der Entwurf bereits ein Frontmatter enthält (z. B. in Tests), wird
   * dieses nicht doppelt vorangestellt.
   */
  private vollerInhalt(entwurf: string): string {
    if (!this.frontmatter) return entwurf;
    if (entwurf.startsWith("---")) return entwurf;
    return `${this.frontmatter}${entwurf}`;
  }

  /**
   * Schreibt einen offenen Entwurf zurück, falls er sich geändert hat.
   *
   * Lesen, Vergleichen und Schreiben geschehen in einem `vault.process`, damit
   * zwischen Prüfung und Schreibvorgang nichts dazwischenkommt. Hat sich die
   * Datei seit dem Öffnen des Feldes geändert, wird **nicht** geschrieben —
   * der Entwurf bleibt offen, damit der Nutzer entscheiden kann.
   */
  async sichere(): Promise<boolean> {
    if (!this.bearbeitet) return true;
    const pfad = this.bearbeitet;

    const datei = this.app.vault.getAbstractFileByPath(pfad);
    if (!(datei instanceof TFile)) {
      this.leere();
      this.scopeAb();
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

    this.leere();
    this.scopeAb();
    if (geschrieben) new Notice(`Gespeichert: ${datei.basename}`);
    return true;
  }

  /**
   * Legt einen Entwurf, der nicht in seine Datei kann, als eigene Datei ab.
   *
   * Der Name trägt den Zeitstempel, damit ein zweiter Versuch den ersten nicht
   * überschreibt, und liegt neben dem Original, damit er dort auftaucht, wo
   * der Nutzer ihn sucht.
   */
  async rette(): Promise<void> {
    this.scopeAb();
    const pfad = this.bearbeitet;
    const vollerEntwurf = this.vollerInhalt(this.entwurf);
    this.leere();
    if (!pfad || vollerEntwurf.trim() === "") return;

    const stempel = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "");
    const ziel = `${pfad.replace(/\.md$/i, "")}.konflikt-${stempel}.md`;

    try {
      await this.app.vault.create(ziel, vollerEntwurf);
      new Notice(`Nicht gespeicherter Entwurf abgelegt unter ${ziel}`, 12000);
    } catch (fehler) {
      new Notice(`Der Entwurf konnte nicht gerettet werden: ${String(fehler)}`, 12000);
    }
  }
}
