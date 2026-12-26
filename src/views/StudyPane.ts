import {
  App,
  Component,
  Menu,
  setIcon,
} from "obsidian";
import type { BibleBook, ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { formatRef } from "../core/referenceParser";
import { samePath } from "../core/pathResolver";
import type { VaultVerseIndexer } from "../indexers/VaultVerseIndexer";
import type { MediaIndexManager } from "../indexers/MediaIndexManager";
import { StudyMedia, type VerseRef } from "./StudyMedia";
import { MentionList } from "./studyMentions";
import { section } from "./studySection";
import { SECTION_NAMES, VIEW_NAMES } from "../core/uiNames";
import { drawViewHeader } from "./viewHeader";
import { verseMenu } from "../core/menus";
import { fillMenu } from "../ui/entryMenu";
import { failureNotice } from "../ui/failureNotice";
import { copyWithNotice } from "../ui/clipboard";

interface StudyPaneOptions {
  /**
   * A note to leave out of „Erwähnungen“ — in „Bibelstellen in Notiz“ the note
   * the sidebar is about: it mentions every one of its passages, and listing
   * it under each of them says nothing.
   */
  excludeSource?: () => string | null;
  /** Writes the settings — collapsed section states live there. */
  persistSettings?: () => Promise<void>;
  /** Ignores a folder from the archive overflow hint banner. */
  ignoreArchiveFolder?: (folder: string) => Promise<void>;
}

/**
 * „Persönliches Studium“ — the pane beside the Bible text.
 *
 * Shows mentions elsewhere in the vault and media attached to the active verse.
 */
export class StudyPane extends Component {
  private rootEl: HTMLElement;
  private titleEl!: HTMLElement;
  private menuBtn!: HTMLElement;
  private streamEl!: HTMLElement;
  /** Sticky verse text shown at the top of the study scroll area on narrow screens. */
  private versePreviewEl!: HTMLElement;
  private versePreviewRefEl!: HTMLElement;
  private versePreviewTextEl!: HTMLElement;

  private book: BibleBook | null = null;
  private chapter = 0;
  private verse: number | null = null;

  private drawRun = 0;
  private unloaded = false;
  private lastFailureNotice = 0;
  private renderHost: Component | null = null;

  private readonly mediaArea: StudyMedia;
  private readonly mentionList: MentionList;

  constructor(
    app: App,
    container: HTMLElement,
    private readonly settings: () => BibleStudySettings,
    private readonly indexer: VaultVerseIndexer,
    private readonly provideVerseText: (verse: number) => string | null,
    media: MediaIndexManager,
    excludeFolder: (folder: string) => Promise<void>,
    private readonly options: StudyPaneOptions = {},
  ) {
    super();
    this.mediaArea = new StudyMedia(app, settings, media, () => this.draw());
    this.mentionList = new MentionList(
      app,
      excludeFolder,
      this.settings,
      this.options.ignoreArchiveFolder,
      this.options.persistSettings,
    );
    this.rootEl = container.createDiv({ cls: "bsc-study" });
    this.buildScaffold();
  }

  private buildScaffold(): void {
    const { titleEl, labels } = drawViewHeader(this.rootEl, {
      icon: "gem",
      kicker: VIEW_NAMES.study,
      title: "Kein Vers ausgewählt",
      classes: {
        root: "bsc-study-head",
        icon: "bsc-study-icon",
        labels: "bsc-study-labels",
        kicker: "bsc-study-kicker",
        title: "bsc-study-ref",
      },
    });
    this.titleEl = titleEl;
    this.titleEl.addEventListener("contextmenu", (event: MouseEvent) => {
      if (this.verse === null) return;
      event.preventDefault();
      event.stopPropagation();
      this.openVerseActionMenu(event);
    });

    this.menuBtn = labels.createEl("button", {
      cls: "clickable-icon bsc-study-menu-btn is-hidden",
      attr: {
        "aria-label": "Aktionen zum Vers",
      },
    });
    setIcon(this.menuBtn, "more-horizontal");
    this.menuBtn.onclick = (event: MouseEvent) => {
      event.stopPropagation();
      this.openVerseActionMenu(event);
    };
    this.menuBtn.addEventListener("contextmenu", (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      this.openVerseActionMenu(event);
    });

    this.streamEl = this.rootEl.createDiv({ cls: "bsc-study-scroll" });

    this.versePreviewEl = this.streamEl.createDiv({
      cls: "bsc-study-verse-preview",
    });
    this.versePreviewRefEl = this.versePreviewEl.createSpan({
      cls: "bsc-study-verse-preview-ref",
    });
    this.versePreviewTextEl = this.versePreviewEl.createSpan({
      cls: "bsc-study-verse-preview-text",
    });
  }

  async setVerse(book: BibleBook, chapter: number, verse: number | null): Promise<void> {
    this.book = book;
    this.chapter = chapter;
    this.verse = verse;
    await this.draw();
  }

  async refresh(): Promise<void> {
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

  override onunload(): void {
    this.unloaded = true;
    this.drawRun++;
    this.renderHost = null;
    super.onunload();
  }

  private async saveSettingsSafely(): Promise<void> {
    if (!this.options.persistSettings) return;
    try {
      await this.options.persistSettings();
    } catch (error) {
      console.warn("[Bible Study Companion] Settings could not be saved:", error);
    }
  }

  private async draw(): Promise<void> {
    if (this.unloaded) return;
    const run = ++this.drawRun;
    const reference = this.reference();

    if (!reference || !this.book || this.verse === null) {
      if (this.renderHost) {
        this.removeChild(this.renderHost);
        this.renderHost = null;
      }
      this.titleEl.setText("Kein Vers ausgewählt");
      this.menuBtn.addClass("is-hidden");
      this.versePreviewRefEl.setText("");
      this.versePreviewTextEl.setText("");
      this.versePreviewEl.addClass("is-hidden");
      this.streamEl.empty();
      this.streamEl.appendChild(this.versePreviewEl);
      this.streamEl.createDiv({
        cls: "bsc-study-empty",
        text: "Einen Vers im Bibelleser anklicken oder antippen, um Medien und Erwähnungen zu sehen.",
      });
      return;
    }

    const excluded = this.options.excludeSource?.() ?? null;
    const mentions = this.indexer
      .mentionsFor(this.book, this.chapter, this.verse)
      .filter((m) => !samePath(m.sourcePath, excluded));
    const target: VerseRef = { book: this.book, chapter: this.chapter, verse: this.verse };

    const doc = this.rootEl.ownerDocument;
    const stream = typeof doc?.createElement === "function" ? doc.createElement("div") : createDiv();
    const host = new Component();
    this.addChild(host);

    const discardHost = () => {
      this.removeChild(host);
    };
    const isSuperseded = () => this.unloaded || run !== this.drawRun;

    try {
      const allMedia = await this.mediaArea.collect(target);
      if (isSuperseded()) return discardHost();

      if (mentions.length === 0 && allMedia.length === 0) {
        this.drawEmptyVerse(stream, target);
      }

      if (mentions.length > 0) {
        await this.mentionList.draw(
          stream,
          host,
          mentions,
          this.settings().mentionsCollapsed,
          (collapsed) => {
            this.settings().mentionsCollapsed = collapsed;
            void this.saveSettingsSafely();
          },
          isSuperseded,
        );
        if (isSuperseded()) return discardHost();
      }

      if (allMedia.length > 0 || mentions.length > 0) {
        this.mediaArea.drawInto(
          section(stream, SECTION_NAMES.media, allMedia.length, this.settings().mediaCollapsed, (collapsed) => {
            this.settings().mediaCollapsed = collapsed;
            void this.saveSettingsSafely();
          }),
          allMedia,
          target,
        );
        if (isSuperseded()) return discardHost();
      }
    } catch (error) {
      discardHost();
      if (isSuperseded()) return;
      console.warn("[Bible Study Companion] The study pane could not be rebuilt:", error);
      if (!this.rootEl.querySelector(".bsc-study-stale")) {
        const stale = this.streamEl.createDiv({
          cls: "bsc-study-stale",
          text: "Zeigt den vorigen Stand — beim nächsten Vers wird neu geladen.",
          attr: { role: "status" },
        });
        this.streamEl.prepend(stale);
      }
      if (Date.now() - this.lastFailureNotice > 60_000) {
        this.lastFailureNotice = Date.now();
        failureNotice(
          `„${VIEW_NAMES.study}“ konnte nicht aktualisiert werden und zeigt noch den vorigen Stand.`,
          error,
          "Wähle den Vers erneut aus.",
        );
      }
      return;
    }

    if (isSuperseded()) return discardHost();

    if (this.renderHost) this.removeChild(this.renderHost);
    this.renderHost = host;
    this.rootEl.querySelector(".bsc-study-stale")?.remove();
    const refLabel = formatRef(reference);
    this.titleEl.setText(refLabel);
    this.menuBtn.removeClass("is-hidden");
    this.versePreviewRefEl.setText(refLabel);
    const plainText = this.verse !== null ? this.provideVerseText(this.verse) : null;
    this.versePreviewTextEl.setText(plainText ?? "");
    this.versePreviewEl.toggleClass("is-hidden", plainText === null);
    this.streamEl.replaceChildren(this.versePreviewEl, ...Array.from(stream.childNodes));
  }

  /** Opens the media picker for the verse on screen. */
  pickMedium(): void {
    if (!this.book || this.verse === null) return;
    this.mediaArea.pickMedium({ book: this.book, chapter: this.chapter, verse: this.verse });
  }

  /** The verse the pane shows, or null. */
  currentVerse(): { book: BibleBook; chapter: number; verse: number } | null {
    return this.book && this.verse !== null ? { book: this.book, chapter: this.chapter, verse: this.verse } : null;
  }

  private drawEmptyVerse(parent: HTMLElement, target: VerseRef): void {
    const row = parent.createDiv({ cls: "bsc-study-start" });
    row.createSpan({ cls: "bsc-study-start-text", text: "Keine Erwähnungen oder Medien." });

    const mediaBtn = row.createEl("button", {
      cls: "bsc-study-start-btn",
      attr: { "aria-label": "Datei oder Bild an diesen Vers hängen" },
    });
    setIcon(mediaBtn.createSpan({ cls: "bsc-study-start-icon" }), "paperclip");
    mediaBtn.createSpan({ text: "Datei" });
    mediaBtn.onclick = () => this.mediaArea.pickMedium(target);
  }

  private copyToClipboard(text: string, message: string): Promise<void> {
    return copyWithNotice(text, message);
  }

  private openVerseActionMenu(event: MouseEvent): void {
    const reference = this.reference();
    if (!reference || !this.book || this.verse === null) return;

    const target: VerseRef = { book: this.book, chapter: this.chapter, verse: this.verse };
    const menu = fillMenu(
      new Menu(),
      verseMenu({
        reference,
        verseText: this.provideVerseText(this.verse) ?? undefined,
        attachMedium: () => this.mediaArea.pickMedium(target),
        copyToClipboard: (text, message) => void this.copyToClipboard(text, message),
      }),
    );

    if (event && (event.clientX || event.clientY)) {
      menu.showAtMouseEvent(event);
    } else {
      const rect = this.menuBtn.getBoundingClientRect();
      menu.showAtPosition({ x: rect.left, y: rect.bottom + 4 }, this.menuBtn.ownerDocument);
    }
  }

  detach(): void {
    this.rootEl.remove();
  }
}
