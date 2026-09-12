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
export interface Versstelle {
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
    private readonly beiAenderung: () => Promise<void>,
  ) {}

  /**
   * Alles, was zu diesem Vers gehört — aus dem Medien-Index.
   */
  async sammle(target: Versstelle): Promise<MediaHit[]> {
    return this.media.forVerse(target.book, target.chapter, target.verse);
  }

  /** Zeichnet die Medien in einen fertigen Abschnitt. */
  drawInto(area: HTMLElement, alle: MediaHit[], target: Versstelle): void {
    for (const medium of alle) this.zeichneMedium(area, medium, target);

    const verknuepfen = area.createEl("button", { cls: "bsc-dashed" });
    setIcon(verknuepfen.createSpan(), "paperclip");
    verknuepfen.createSpan({ text: "Datei hinzufügen" });
    verknuepfen.onclick = () => this.waehleMedium(target);

    this.macheAblegbar(area, target);
  }

  private zeichneMedium(area: HTMLElement, medium: MediaHit, target: Versstelle): void {
    const titel = medium.title ?? fallbackTitle(medium.file);
    const istBild = medium.kind === "image" && medium.resolved !== null;

    const card = area.createDiv({ cls: istBild ? "bsc-media-card" : "bsc-media-row" });

    if (istBild) {
      const bild = card.createEl("img", {
        attr: {
          src: this.app.vault.getResourcePath(medium.resolved as TFile),
          previous: titel,
          loading: "lazy",
        },
      });
      bild.onclick = () => void this.oeffneMedium(medium);
    } else if (medium.resolved === null) {
      // Eine fehlende Datei soll auffallen, nicht stumm verschwinden.
      const fehlt = card.createDiv({ cls: "bsc-media-missing" });
      setIcon(fehlt.createSpan(), "image-off");
      fehlt.createSpan({ text: "Datei nicht im Vault gefunden" });
    }

    const line = card.createDiv({ cls: "bsc-media-cap" });
    setIcon(line.createSpan({ cls: "bsc-card-icon" }), this.symbolFuer(medium.kind));
    const beschriftung = line.createDiv({ cls: "bsc-media-meta" });
    beschriftung.createDiv({ cls: "bsc-media-name", text: titel });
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
        titel,
        async (action) => {
          const entfernt = await this.media.remove(target.book, target.chapter, target.verse, medium.file);
          if (!entfernt) return;
          if (action === "delete" && medium.resolved instanceof TFile) {
            await this.app.vault.trash(medium.resolved, true);
            new Notice(`Verknüpfung aufgehoben und „${titel}“ in den Papierkorb verschoben.`);
          } else {
            new Notice(`Verknüpfung mit ${target.book.shortName} ${target.chapter}:${target.verse} aufgehoben.`);
          }
          await this.beiAenderung();
        },
      ).open();
    };

    if (medium.resolved) {
      card.addClass("is-clickable");
      line.onclick = () => void this.oeffneMedium(medium);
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

  private waehleMedium(target: Versstelle): void {
    new MediaPickerModal(this.app, (file) => {
      void (async () => {
        await this.media.linkMedium(target.book, target.chapter, target.verse, file);
        await this.beiAenderung();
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
  private macheAblegbar(area: HTMLElement, target: Versstelle): void {
    area.addEventListener("dragover", (event) => {
      event.preventDefault();
      area.addClass("is-dragover");
    });
    area.addEventListener("dragleave", () => area.removeClass("is-dragover"));

    area.addEventListener("drop", (event) => {
      event.preventDefault();
      area.removeClass("is-dragover");
      void this.nimmAbgelegtes(event, target);
    });
  }

  private async nimmAbgelegtes(event: DragEvent, target: Versstelle): Promise<void> {
    // Fall 1: aus dem Vault gezogen — der Pfad steht im Nutzdatenblock.
    const text = event.dataTransfer?.getData("text/plain")?.trim();
    if (text) {
      const verweis = text.replace(/^!?\[\[|\]\]$/g, "").split("|")[0];
      const file = this.media.loeseAuf(verweis);
      if (file && mediaKind(file.path) !== "other") {
        await this.media.linkMedium(target.book, target.chapter, target.verse, file);
        await this.beiAenderung();
        return;
      }
    }

    // Fall 2: from ausserhalb — erst in den Vault holen, dann verknüpfen.
    const dateien = event.dataTransfer?.files;
    if (!dateien || dateien.length === 0) {
      new Notice("Damit konnte nichts verknüpft werden.");
      return;
    }

    for (const file of Array.from(dateien)) {
      if (mediaKind(file.name) === "other") {
        new Notice(`${file.name}: kein bekanntes Medienformat.`);
        continue;
      }
      const created = await this.holeInDenVault(file);
      if (created) {
        await this.media.linkMedium(target.book, target.chapter, target.verse, created);
      }
    }
    await this.beiAenderung();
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
  private async holeInDenVault(file: File): Promise<TFile | null> {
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
    let zaehler = 2;
    while (this.app.vault.getAbstractFileByPath(target)) {
      const dot = file.name.lastIndexOf(".");
      const stamm = dot > 0 ? file.name.slice(0, dot) : file.name;
      const endung = dot > 0 ? file.name.slice(dot) : "";
      target = obsidianNormalizePath(`${folder}/${stamm} (${zaehler++})${endung}`);
    }

    try {
      return await this.app.vault.createBinary(target, await file.arrayBuffer());
    } catch (error) {
      new Notice(`${file.name} konnte nicht abgelegt werden: ${String(error)}`);
      return null;
    }
  }
}
