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
import { stelleOrdnerSicher } from "../obsidian/vaultAccess";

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
    private readonly einstellungen: () => BibleStudySettings,
    private readonly medien: MediaIndexManager,
    /** Nach einer Änderung am Bestand: den Studienbereich neu zeichnen. */
    private readonly beiAenderung: () => Promise<void>,
  ) {}

  /**
   * Alles, was zu diesem Vers gehört — aus dem Medien-Index.
   */
  async sammle(ziel: Versstelle): Promise<MediaHit[]> {
    return this.medien.forVerse(ziel.book, ziel.chapter, ziel.verse);
  }

  /** Zeichnet die Medien in einen fertigen Abschnitt. */
  zeichneIn(bereich: HTMLElement, alle: MediaHit[], ziel: Versstelle): void {
    for (const medium of alle) this.zeichneMedium(bereich, medium, ziel);

    const verknuepfen = bereich.createEl("button", { cls: "bsc-dashed" });
    setIcon(verknuepfen.createSpan(), "paperclip");
    verknuepfen.createSpan({ text: "Datei hinzufügen" });
    verknuepfen.onclick = () => this.waehleMedium(ziel);

    this.macheAblegbar(bereich, ziel);
  }

  private zeichneMedium(bereich: HTMLElement, medium: MediaHit, ziel: Versstelle): void {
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

    const delBtn = zeile.createEl("button", {
      cls: "bsc-card-act bsc-card-danger",
      attr: { "aria-label": "Medium entfernen", title: "Medium entfernen" },
    });
    setIcon(delBtn, "trash-2");
    delBtn.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      new MediaDeleteModal(
        this.app,
        medium,
        ziel,
        titel,
        async (aktion) => {
          const entfernt = await this.medien.entferne(ziel.book, ziel.chapter, ziel.verse, medium.file);
          if (!entfernt) return;
          if (aktion === "delete" && medium.resolved instanceof TFile) {
            await this.app.vault.trash(medium.resolved, true);
            new Notice(`Verknüpfung aufgehoben und „${titel}“ in den Papierkorb verschoben.`);
          } else {
            new Notice(`Verknüpfung mit ${ziel.book.shortName} ${ziel.chapter}:${ziel.verse} aufgehoben.`);
          }
          await this.beiAenderung();
        },
      ).open();
    };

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

  private waehleMedium(ziel: Versstelle): void {
    new MediaPickerModal(this.app, (datei) => {
      void (async () => {
        await this.medien.verknuepfe(ziel.book, ziel.chapter, ziel.verse, datei);
        await this.beiAenderung();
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
  private macheAblegbar(bereich: HTMLElement, ziel: Versstelle): void {
    bereich.addEventListener("dragover", (ereignis) => {
      ereignis.preventDefault();
      bereich.addClass("is-dragover");
    });
    bereich.addEventListener("dragleave", () => bereich.removeClass("is-dragover"));

    bereich.addEventListener("drop", (ereignis) => {
      ereignis.preventDefault();
      bereich.removeClass("is-dragover");
      void this.nimmAbgelegtes(ereignis, ziel);
    });
  }

  private async nimmAbgelegtes(ereignis: DragEvent, ziel: Versstelle): Promise<void> {
    // Fall 1: aus dem Vault gezogen — der Pfad steht im Nutzdatenblock.
    const text = ereignis.dataTransfer?.getData("text/plain")?.trim();
    if (text) {
      const verweis = text.replace(/^!?\[\[|\]\]$/g, "").split("|")[0];
      const datei = this.medien.loeseAuf(verweis);
      if (datei && mediaKind(datei.path) !== "other") {
        await this.medien.verknuepfe(ziel.book, ziel.chapter, ziel.verse, datei);
        await this.beiAenderung();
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
        await this.medien.verknuepfe(ziel.book, ziel.chapter, ziel.verse, angelegt);
      }
    }
    await this.beiAenderung();
  }

  /**
   * Legt eine Datei von aussen neben dem Medien-Index ab.
   *
   * Der Ordner wird zuerst sichergestellt. `vault.createBinary` legt ihn nicht
   * an, und auf einem frischen Vault gibt es `Resources/Bibel/Medien/` noch
   * nicht: das *erste* Ziehen-und-Ablegen scheiterte, und beim zweiten Versuch
   * wieder. `verknuepfe` tut dasselbe — nur läuft es später, und bis dahin ist
   * die Datei schon nicht angekommen.
   */
  private async holeInDenVault(datei: File): Promise<TFile | null> {
    const einstellungen = this.einstellungen();
    const ordner = einstellungen.mediaIndexPath.split("/").slice(0, -1).join("/") || "Resources";

    try {
      await stelleOrdnerSicher(this.app, ordner);
    } catch (fehler) {
      new Notice(`${datei.name} konnte nicht abgelegt werden: ${String(fehler)}`);
      return null;
    }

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
}
