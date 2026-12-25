import {
  App,
  Notice,
  TFile,
  setIcon,
  normalizePath as obsidianNormalizePath,
} from "obsidian";
import type { BibleBook } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import type { MediaIndexManager, MediaHit } from "../indexers/MediaIndexManager";
import { mediaKind, fallbackTitle } from "../core/mediaIndex";
import { verseKey } from "../core/mentionScanner";
import { MediaPickerModal } from "../modals/MediaPickerModal";
import { MediaDeleteModal, type MediaDeleteAction } from "../modals/MediaDeleteModal";
import { ensureFolder, findAbstractFile } from "../obsidian/vaultAccess";
import { failureNotice } from "../ui/failureNotice";

/** Warn and skip dropped files above 50 MB to avoid exhausting memory. */
const MAX_DROP_FILE_BYTES = 50 * 1024 * 1024;

/** The verse currently in question. */
export interface VerseRef {
  book: BibleBook;
  chapter: number;
  verse: number;
}

/**
 * „Medien zum Vers“ — the study pane's third section.
 *
 * Manages the files assigned to the verse in the media index (images, audio,
 * video, PDFs). Media embedded in verse notes stay in their own note card and
 * are not duplicated here.
 */
export class StudyMedia {
  private dropInFlight = false;

  constructor(
    private readonly app: App,
    private readonly settings: () => BibleStudySettings,
    private readonly media: MediaIndexManager,
    /** After a change to the contents: redraw the study pane. */
    private readonly onChange: () => Promise<void>,
  ) {}

  /**
   * Everything belonging to this verse — from the media index.
   */
  async collect(target: VerseRef): Promise<MediaHit[]> {
    return this.media.forVerse(target.book, target.chapter, target.verse);
  }

  /** Draws the media into a finished section. */
  drawInto(area: HTMLElement, all: MediaHit[], target: VerseRef): void {
    for (const medium of all) {
      const mediumTarget: VerseRef =
        medium.verse != null ? { ...target, verse: medium.verse } : target;
      this.drawMedium(area, medium, mediumTarget);
    }

    const linkBtn = area.createEl("button", { cls: "bsc-dashed" });
    setIcon(linkBtn.createSpan(), "paperclip");
    linkBtn.createSpan({ text: "Datei hinzufügen" });
    linkBtn.onclick = () => this.pickMedium(target);

    this.makeDroppable(area, target);
  }

  private drawMedium(area: HTMLElement, medium: MediaHit, target: VerseRef): void {
    const title = medium.title ?? fallbackTitle(medium.file);
    const isImage = medium.kind === "image" && medium.resolved !== null;

    const card = area.createDiv({ cls: isImage ? "bsc-media-card" : "bsc-media-row" });

    if (isImage) {
      const image = card.createEl("img", {
        attr: {
          src: this.app.vault.getResourcePath(medium.resolved as TFile),
          alt: title,
          loading: "lazy",
          role: "button",
          tabindex: "0",
          "aria-label": `${title} öffnen`,
        },
      });
      image.onclick = () => void this.openMedium(medium);
      image.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          void this.openMedium(medium);
        }
      });
    } else if (medium.resolved === null) {
      // A missing file should be noticed, not disappear silently.
      const missingEl = card.createDiv({ cls: "bsc-media-missing" });
      setIcon(missingEl.createSpan(), "image-off");
      missingEl.createSpan({ text: "Datei nicht im Vault gefunden" });
    }

    const line = card.createDiv({ cls: "bsc-media-cap" });
    setIcon(line.createSpan({ cls: "bsc-card-icon" }), this.iconFor(medium.kind));
    const caption = line.createDiv({ cls: "bsc-media-meta" });
    caption.createDiv({ cls: "bsc-media-name", text: title });
    caption.createDiv({ cls: "bsc-media-path", text: medium.file });

    const delBtn = line.createEl("button", {
      cls: "bsc-card-act bsc-card-danger",
      attr: { "aria-label": "Medium entfernen" },
    });
    setIcon(delBtn, "trash-2");
    delBtn.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      const here = verseKey(target.book, target.chapter, target.verse);
      const elsewhere = this.media.versesOf(medium.file).filter((verse) => verse !== here);
      new MediaDeleteModal(this.app, medium, target, title, (action) =>
        this.unlink(medium, target, title, action),
        elsewhere,
      ).open();
    };

    if (medium.resolved) {
      card.addClass("is-clickable");
      // The name is the button; the delete button beside it is not inside it.
      caption.setAttribute("role", "button");
      caption.setAttribute("tabindex", "0");
      caption.setAttribute("aria-label", `${title} öffnen`);
      caption.onclick = () => void this.openMedium(medium);
      caption.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          void this.openMedium(medium);
        }
      });
    }
  }

  /**
   * Unlinks a medium and, if asked, deletes its file the way Obsidian is set to delete files.
   *
   * The index answers with one of three things (see `MediaIndexManager.remove`).
   * „Already gone“ is as good as done. „Could not“ has been reported by the
   * index itself, and then nothing else happens: least of all deleting the file
   * behind a link that is still there.
   */
  private async unlink(
    medium: MediaHit,
    target: VerseRef,
    title: string,
    action: MediaDeleteAction,
  ): Promise<void> {
    // Called from a click through `void`: an error has to be said here, or only the console sees it (C8).
    let outcome: Awaited<ReturnType<MediaIndexManager["remove"]>>;
    try {
      outcome = await this.media.remove(target.book, target.chapter, target.verse, medium.file);
    } catch (error) {
      failureNotice("Die Verknüpfung konnte nicht aufgehoben werden.", error, "Noch einmal versuchen oder den Eintrag im Medien-Index von Hand entfernen.");
      return;
    }
    if (outcome === "unsafe") return;

    if (action === "delete" && medium.resolved instanceof TFile) {
      try {
        await this.app.fileManager.trashFile(medium.resolved);
        new Notice(
          outcome === "absent"
            ? `Verknüpfung war bereits entfernt; „${title}“ gelöscht.`
            : `Verknüpfung aufgehoben und „${title}“ gelöscht.`,
        );
      } catch (error) {
        failureNotice(
          outcome === "absent"
            ? `Verknüpfung war bereits entfernt, aber „${title}“ ließ sich nicht löschen.`
            : `Verknüpfung aufgehoben, aber „${title}“ ließ sich nicht löschen.`,
          error,
          "Die Datei liegt noch im Vault; von Hand löschen.",
        );
      }
    } else if (outcome === "absent") {
      new Notice("Verknüpfung war bereits entfernt.");
    } else {
      new Notice(`Verknüpfung mit ${target.book.shortName} ${target.chapter}:${target.verse} aufgehoben.`);
    }
    await this.onChange();
  }

  private iconFor(kind: MediaHit["kind"]): string {
    if (kind === "image") return "image";
    if (kind === "audio") return "music";
    if (kind === "video") return "video";
    if (kind === "pdf") return "file-text";
    return "paperclip";
  }

  private async openMedium(medium: MediaHit): Promise<void> {
    if (!medium.resolved) {
      new Notice(`${medium.file} liegt nicht im Vault.\nLege die Datei zurück oder hebe die Verknüpfung auf.`, 0);
      return;
    }
    await this.app.workspace.getLeaf("tab").openFile(medium.resolved);
  }

  pickMedium(target: VerseRef): void {
    new MediaPickerModal(this.app, (file) => {
      void (async () => {
        try {
          await this.media.linkMedium(target.book, target.chapter, target.verse, file);
          await this.onChange();
        } catch (error) {
          console.warn("[Bible Study Companion] Could not link medium:", error);
          failureNotice("Das Medium konnte nicht verknüpft werden.", error, "Versuche es erneut.");
        }
      })();
    }).open();
  }

  /**
   * Accepts files by drag and drop.
   *
   * Two cases: a file from Obsidian's file tree is only linked; a file from
   * outside is first placed beside the media index and then linked. In neither
   * case is an empty note created.
   */
  private makeDroppable(area: HTMLElement, target: VerseRef): void {
    let dragDepth = 0;
    area.addEventListener("dragenter", (event) => {
      event.preventDefault();
      dragDepth++;
      area.addClass("is-dragover");
    });
    area.addEventListener("dragover", (event) => {
      event.preventDefault();
      area.addClass("is-dragover");
    });
    area.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) area.removeClass("is-dragover");
    });

    area.addEventListener("drop", (event) => {
      event.preventDefault();
      dragDepth = 0;
      area.removeClass("is-dragover");
      void this.takeDropped(event, target);
    });
  }

  private async takeDropped(event: DragEvent, target: VerseRef): Promise<void> {
    if (this.dropInFlight) return;
    this.dropInFlight = true;
    try {
      // Case 1: dragged from the vault — the path is in the payload.
      const text = event.dataTransfer?.getData("text/plain")?.trim();
      if (text) {
        const linkTarget = text.replace(/^!?\[\[|\]\]$/g, "").split("|")[0];
        const file = this.media.resolve(linkTarget);
        if (file && mediaKind(file.path) !== "other") {
          await this.media.linkMedium(target.book, target.chapter, target.verse, file);
          await this.onChange();
          return;
        }
      }

      // Case 2: from outside — fetch into the vault first, then link.
      const files = event.dataTransfer?.files;
      if (!files || files.length === 0) {
        new Notice("Damit konnte nichts verknüpft werden.\nZiehe eine Datei aus dem Vault oder vom Computer auf den Vers.", 0);
        return;
      }

      for (const file of Array.from(files)) {
        if (mediaKind(file.name) === "other") {
          new Notice(`${file.name}: kein bekanntes Medienformat.\nUnterstützt sind Bilder, Audio, Video und PDF.`, 0);
          continue;
        }
        if (typeof file.size === "number" && file.size > MAX_DROP_FILE_BYTES) {
          new Notice(`${file.name} ist größer als 50 MB und konnte nicht übernommen werden.`, 0);
          continue;
        }
        const created = await this.fetchIntoVault(file);
        if (created) {
          await this.media.linkMedium(target.book, target.chapter, target.verse, created);
        }
      }
      await this.onChange();
    } catch (error) {
      console.warn("[Bible Study Companion] Could not handle dropped media:", error);
      failureNotice("Die abgelegte Datei konnte nicht verknüpft werden.", error, "Versuche es erneut.");
    } finally {
      this.dropInFlight = false;
    }
  }

  /**
   * Files an outside file beside the media index.
   *
   * The folder is ensured first. `vault.createBinary` does not create it, and
   * on a fresh vault `_System/Medien/` does not exist yet: the *first*
   * drag and drop failed, and so did the second attempt. `linkMedium` does the
   * same thing — only it runs later, and by then the file has already failed
   * to arrive.
   */
  private async fetchIntoVault(file: File): Promise<TFile | null> {
    const settings = this.settings();
    const folder = settings.mediaIndexPath.split("/").slice(0, -1).join("/");

    try {
      await ensureFolder(this.app, folder);
    } catch (error) {
      failureNotice(`${file.name} konnte nicht abgelegt werden.`, error, "Prüfe den Ordner des Medien-Index in den Einstellungen.");
      return null;
    }

    let target = obsidianNormalizePath(`${folder}/${file.name}`);
    // Do not overwrite what is already there (NFC/NFD-safe).
    let counter = 2;
    while (findAbstractFile(this.app, target)) {
      const dot = file.name.lastIndexOf(".");
      const stem = dot > 0 ? file.name.slice(0, dot) : file.name;
      const extension = dot > 0 ? file.name.slice(dot) : "";
      target = obsidianNormalizePath(`${folder}/${stem} (${counter++})${extension}`);
    }

    try {
      return await this.app.vault.createBinary(target, await file.arrayBuffer());
    } catch (error) {
      failureNotice(`${file.name} konnte nicht abgelegt werden.`, error, "Versuche es erneut oder lege die Datei von Hand im Vault ab.");
      return null;
    }
  }
}
