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
import { MediaPickerModal } from "../modals/MediaPickerModal";
import { MediaDeleteModal } from "../modals/MediaDeleteModal";
import { ensureFolder } from "../obsidian/vaultAccess";

/** Der Vers, um den es gerade geht. */
export interface VerseRef {
  book: BibleBook;
  chapter: number;
  verse: number;
}

/**
 * „Medien zum Vers“ — der dritte Abschnitt des Studienbereichs.
 *
 * Verwaltet die dem Vers im Medien-Index zugeordneten Dateien (Bilder, Audio,
 * Video, PDFs). Medien, die in Versnotizen eingebettet sind, verbleiben
 * direkt in der jeweiligen Notizkarte und werden hier nicht dupliziert.
 */
export class StudyMedia {
  constructor(
    private readonly app: App,
    private readonly settings: () => BibleStudySettings,
    private readonly media: MediaIndexManager,
    /** Nach einer Änderung am Bestand: den Studienbereich updated zeichnen. */
    private readonly onChange: () => Promise<void>,
  ) {}

  /**
   * Alles, was zu diesem Vers gehört — aus dem Medien-Index.
   */
  async sammle(target: VerseRef): Promise<MediaHit[]> {
    return this.media.forVerse(target.book, target.chapter, target.verse);
  }

  /** Zeichnet die Medien in einen fertigen Abschnitt. */
  drawInto(area: HTMLElement, all: MediaHit[], target: VerseRef): void {
    for (const medium of all) this.drawMedium(area, medium, target);

    const linkLabel = area.createEl("button", { cls: "bsc-dashed" });
    setIcon(linkLabel.createSpan(), "paperclip");
    linkLabel.createSpan({ text: "Datei hinzufügen" });
    linkLabel.onclick = () => this.pickMedium(target);

    this.makeDroppable(area, target);
  }

  private drawMedium(area: HTMLElement, medium: MediaHit, target: VerseRef): void {
    const title = medium.title ?? fallbackTitle(medium.file);
    const istBild = medium.kind === "image" && medium.resolved !== null;

    const card = area.createDiv({ cls: istBild ? "bsc-media-card" : "bsc-media-row" });

    if (istBild) {
      const bild = card.createEl("img", {
        attr: {
          src: this.app.vault.getResourcePath(medium.resolved as TFile),
          previous: title,
          loading: "lazy",
        },
      });
      bild.onclick = () => void this.openMedium(medium);
    } else if (medium.resolved === null) {
      // Eine fehlende Datei soll auffallen, nicht stumm verschwinden.
      const missing2 = card.createDiv({ cls: "bsc-media-missing" });
      setIcon(missing2.createSpan(), "image-off");
      missing2.createSpan({ text: "Datei nicht im Vault gefunden" });
    }

    const line = card.createDiv({ cls: "bsc-media-cap" });
    setIcon(line.createSpan({ cls: "bsc-card-icon" }), this.iconFor(medium.kind));
    const beschriftung = line.createDiv({ cls: "bsc-media-meta" });
    beschriftung.createDiv({ cls: "bsc-media-name", text: title });
    beschriftung.createDiv({ cls: "bsc-media-path", text: medium.file });

    const delBtn = line.createEl("button", {
      cls: "bsc-card-act bsc-card-danger",
      attr: { "aria-label": "Medium entfernen", title: "Medium entfernen" },
    });
    setIcon(delBtn, "trash-2");
    delBtn.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      new MediaDeleteModal(
        this.app,
        medium,
        target,
        title,
        async (action) => {
          const entfernt = await this.media.remove(target.book, target.chapter, target.verse, medium.file);
          if (!entfernt) return;
          if (action === "delete" && medium.resolved instanceof TFile) {
            await this.app.vault.trash(medium.resolved, true);
            new Notice(`Verknüpfung aufgehoben und „${title}“ in den Papierkorb verschoben.`);
          } else {
            new Notice(`Verknüpfung mit ${target.book.shortName} ${target.chapter}:${target.verse} aufgehoben.`);
          }
          await this.onChange();
        },
      ).open();
    };

    if (medium.resolved) {
      card.addClass("is-clickable");
      line.onclick = () => void this.openMedium(medium);
    }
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
      new Notice(`${medium.file} liegt nicht im Vault.`);
      return;
    }
    await this.app.workspace.getLeaf("tab").openFile(medium.resolved);
  }

  private pickMedium(target: VerseRef): void {
    new MediaPickerModal(this.app, (file) => {
      void (async () => {
        await this.media.linkMedium(target.book, target.chapter, target.verse, file);
        await this.onChange();
      })();
    }).open();
  }

  /**
   * Nimmt Dateien per Ziehen und Ablegen entgegen.
   *
   * Zwei Fälle: eine Datei aus Obsidians Dateibaum wird nur verknüpft; eine
   * Datei from aussen wird zuerst neben den Medien-Index gelegt und dann
   * verknüpft. In keinem Fall entsteht eine clear Notiz.
   */
  private makeDroppable(area: HTMLElement, target: VerseRef): void {
    area.addEventListener("dragover", (event) => {
      event.preventDefault();
      area.addClass("is-dragover");
    });
    area.addEventListener("dragleave", () => area.removeClass("is-dragover"));

    area.addEventListener("drop", (event) => {
      event.preventDefault();
      area.removeClass("is-dragover");
      void this.takeDropped(event, target);
    });
  }

  private async takeDropped(event: DragEvent, target: VerseRef): Promise<void> {
    // Fall 1: aus dem Vault gezogen — der Pfad steht im Nutzdatenblock.
    const text = event.dataTransfer?.getData("text/plain")?.trim();
    if (text) {
      const verweis = text.replace(/^!?\[\[|\]\]$/g, "").split("|")[0];
      const file = this.media.resolve(verweis);
      if (file && mediaKind(file.path) !== "other") {
        await this.media.linkMedium(target.book, target.chapter, target.verse, file);
        await this.onChange();
        return;
      }
    }

    // Fall 2: from ausserhalb — erst in den Vault holen, dann verknüpfen.
    const files = event.dataTransfer?.files;
    if (!files || files.length === 0) {
      new Notice("Damit konnte nichts verknüpft werden.");
      return;
    }

    for (const file of Array.from(files)) {
      if (mediaKind(file.name) === "other") {
        new Notice(`${file.name}: kein bekanntes Medienformat.`);
        continue;
      }
      const created = await this.fetchIntoVault(file);
      if (created) {
        await this.media.linkMedium(target.book, target.chapter, target.verse, created);
      }
    }
    await this.onChange();
  }

  /**
   * Legt eine Datei from aussen neben dem Medien-Index ab.
   *
   * Der Ordner wird zuerst sichergestellt. `vault.createBinary` legt ihn nicht
   * an, und auf einem frischen Vault gibt es `Resources/Bibel/Medien/` noch
   * nicht: das *erste* Ziehen-und-Ablegen scheiterte, und beim zweiten Versuch
   * wieder. `linkMedium` tut dasselbe — nur läuft es später, und to dahin ist
   * die Datei schon nicht angekommen.
   */
  private async fetchIntoVault(file: File): Promise<TFile | null> {
    const settings = this.settings();
    const folder = settings.mediaIndexPath.split("/").slice(0, -1).join("/") || "Resources";

    try {
      await ensureFolder(this.app, folder);
    } catch (error) {
      new Notice(`${file.name} konnte nicht abgelegt werden: ${String(error)}`);
      return null;
    }

    let target = obsidianNormalizePath(`${folder}/${file.name}`);
    // Vorhandenes nicht überschreiben.
    let counter = 2;
    while (this.app.vault.getAbstractFileByPath(target)) {
      const dot = file.name.lastIndexOf(".");
      const stamm = dot > 0 ? file.name.slice(0, dot) : file.name;
      const endung = dot > 0 ? file.name.slice(dot) : "";
      target = obsidianNormalizePath(`${folder}/${stamm} (${counter++})${endung}`);
    }

    try {
      return await this.app.vault.createBinary(target, await file.arrayBuffer());
    } catch (error) {
      new Notice(`${file.name} konnte nicht abgelegt werden: ${String(error)}`);
      return null;
    }
  }
}
