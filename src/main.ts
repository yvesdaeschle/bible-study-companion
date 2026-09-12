import {
  MarkdownView,
  Menu,
  Notice,
  Plugin,
  TFile,
  type TAbstractFile,
  type WorkspaceLeaf,
} from "obsidian";
import type { BibleBook, ScriptureRef } from "./core/types";
import { BIBLE_BOOKS } from "./data/bibleBooks";
import { mergeSettings, type BibleStudySettings, type OpenLocation } from "./core/settings";
import { isInsideBibleFolder, normalizePath } from "./core/pathResolver";
import { scanChapter, mergeStats, formatStats } from "./core/highlightScan";
import { parseReference } from "./core/referenceParser";
import { BibleReaderView, BIBLE_VIEW_TYPE } from "./views/BibleReaderView";
import { BibleStudySettingTab } from "./settings/SettingsTab";
import { VaultVerseIndexer } from "./indexers/VaultVerseIndexer";
import { MediaIndexManager } from "./indexers/MediaIndexManager";
import { createTransclusionProcessor } from "./render/TransclusionProcessor";
import { createLivePreviewEmbeds } from "./editor/livePreviewEmbeds";
import { QuickInsertModal } from "./modals/QuickInsertModal";
import { hidePopover } from "./ui/Popover";
import { parseBibleLink, addPipesToMarkdown } from "./core/pipeMigration";
import {
  scanVaultForPipes,
  applyPipeMigration,
  type MigrationScan,
} from "./obsidian/pipeMigrationRunner";
import { ConfirmModal } from "./modals/ConfirmModal";
import { HOVER_QUELLE } from "./views/hoverPreview";

/**
 * Bible Study Companion
 *
 * Die Fachlogik liegt in src/core/ und kennt Obsidian nicht. Diese Datei
 * verdrahtet sie mit dem Arbeitsbereich: Ansicht, Ribbon, Befehle, Menüs.
 */
export default class BibleStudyCompanionPlugin extends Plugin {
  override settings: BibleStudySettings = mergeSettings(undefined);
  private indexer!: VaultVerseIndexer;
  private medien!: MediaIndexManager;

  override async onload(): Promise<void> {
    await this.loadSettings();

    this.indexer = new VaultVerseIndexer(this.app, () => this.settings);
    for (const ereignis of this.indexer.events()) this.registerEvent(ereignis);

    this.medien = new MediaIndexManager(this.app, () => this.settings);
    /*
     * Der Medien-Index ist eine einzelne Datei; sie neu zu lesen ist billig.
     *
     * Alle vier Ereignisse, nicht nur `modify`. Wer die Indexdatei von Hand
     * anlegt, oder wer das Plugin auf einem zweiten Gerät installiert und die
     * Synchronisation die Datei erst *nach* `onLayoutReady` hereinbringt, sah
     * sonst gar keine Medien, bis Obsidian neu startete. Beim Löschen und
     * Umbenennen blieb der alte Bestand stehen. Aufgefallen ist es nie, weil
     * `verknuepfe` nach dem eigenen Anlegen selbst neu lädt.
     *
     * Beim Umbenennen zählt auch der alte Pfad: heisst die Datei jetzt anders,
     * ist der Index unter der eingestellten Adresse weg.
     */
    const betrifftIndex = (datei: TAbstractFile, alterPfad?: string): boolean =>
      this.medien.istIndexDatei(datei.path) ||
      (alterPfad !== undefined && this.medien.istIndexDatei(alterPfad));

    // Einzeln registriert und nicht in einer Schleife: `vault.on` ist je
    // Ereignisnamen überladen und nimmt keinen Vereinigungstyp entgegen.
    this.registerEvent(
      this.app.vault.on("modify", (datei) => {
        if (betrifftIndex(datei)) void this.aktualisiereMedien();
      }),
    );
    this.registerEvent(
      this.app.vault.on("create", (datei) => {
        if (betrifftIndex(datei)) void this.aktualisiereMedien();
      }),
    );
    this.registerEvent(
      this.app.vault.on("delete", (datei) => {
        if (betrifftIndex(datei)) void this.aktualisiereMedien();
      }),
    );
    this.registerEvent(
      this.app.vault.on("rename", (datei, alterPfad) => {
        if (betrifftIndex(datei, alterPfad)) void this.aktualisiereMedien();
      }),
    );

    this.registerView(
      BIBLE_VIEW_TYPE,
      (leaf: WorkspaceLeaf) =>
        new BibleReaderView(leaf, () => this.settings, this.indexer, this.medien, (ordner) =>
          this.nimmOrdnerAus(ordner),
        ),
    );

    // Der erste Durchlauf wartet, bis Obsidian den Vault eingelesen hat —
    // vorher liefert getMarkdownFiles() nur einen Teil.
    this.app.workspace.onLayoutReady(() => {
      this.zuletztIndiziert = this.indexRelevanteEinstellungen();
      this.zuletztGezeichnet = this.ansichtsRelevanteEinstellungen();
      void this.indexer.buildAll();
      void this.medien.reload();
    });

    const ribbon = this.addRibbonIcon("book-open", "Bibel öffnen", () => {
      void this.oeffneBibel();
    });
    /*
     * Rechtsklick bietet die Öffnungsorte an, ohne den Umweg über die
     * Einstellungen — und die Stellensuche.
     *
     * Bewusst ein einziges Ribbon-Symbol: die Richtlinien des Community-Stores
     * bitten darum, und eine zweite Schaltfläche für etwas, das ohnehin als
     * Befehl und über ein selbstvergebenes Kürzel erreichbar ist, kostet mehr
     * Platz in der Leiste, als sie einbringt.
     */
    ribbon.addEventListener("contextmenu", (ereignis) => {
      ereignis.preventDefault();
      const menue = new Menu();
      const eintraege: [OpenLocation, string, string][] = [
        ["right", "Rechte Seitenleiste", "panel-right"],
        ["tab", "Hauptfenster / Tab", "layout"],
        ["left", "Linke Seitenleiste", "panel-left"],
      ];
      for (const [ort, beschriftung, symbol] of eintraege) {
        menue.addItem((eintrag) =>
          eintrag
            .setTitle(`Bibel öffnen: ${beschriftung}`)
            .setIcon(symbol)
            .onClick(() => void this.oeffneBibel(ort)),
        );
      }
      menue.addSeparator();
      menue.addItem((eintrag) =>
        eintrag
          .setTitle("Bibelstelle suchen / einfügen")
          .setIcon("search")
          .onClick(() => this.oeffneQuickInsert()),
      );
      menue.showAtMouseEvent(ereignis);
    });

    this.addCommand({
      id: "open-bible",
      name: "Bibel öffnen",
      callback: () => void this.oeffneBibel(),
    });

    this.addCommand({
      id: "open-bible-at-selection",
      name: "Markierte Bibelstelle in der Bibel öffnen",
      editorCheckCallback: (pruefen, editor) => {
        const auswahl = editor.getSelection().trim();
        const stelle = auswahl ? parseReference(auswahl) : null;
        if (!stelle) return false;
        if (pruefen) return true;
        void this.zeigeStelle(stelle.book, stelle.chapter, stelle.startVerse);
        return true;
      },
    });

    this.addCommand({
      id: "quick-insert",
      name: "Bibelstelle suchen / einfügen",
      // Bewusst ohne Vorgabe: ein mitgeliefertes Kürzel kollidiert leicht mit
      // dem, was der Nutzer oder ein anderes Plugin schon belegt hat. Unter
      // Einstellungen → Tastenkürzel lässt es sich in einem Griff setzen.
      callback: () => this.oeffneQuickInsert(),
    });

    this.addCommand({
      id: "scan-highlights",
      name: "Markierungen im Bibelordner zählen",
      callback: () => void this.zaehleMarkierungen(),
    });

    this.addCommand({
      id: "add-pipes-active-note",
      name: "Bibelstellen in aktiver Notiz mit Pipe-Aliasen versehen",
      editorCallback: (editor) => {
        const inhalt = editor.getValue();
        const { updated, replacements } = addPipesToMarkdown(inhalt);
        if (replacements === 0) {
          new Notice("Keine Bibelstellen ohne Pipe-Alias gefunden.");
          return;
        }
        editor.setValue(updated);
        new Notice(
          `${replacements} Bibelstellen-Link${replacements > 1 ? "e" : ""} mit Pipe-Alias versehen.`,
        );
      },
    });

    this.addCommand({
      id: "add-pipes-vault",
      name: "Bibelstellen-Links im gesamten Vault mit Pipe-Aliasen versehen",
      callback: () => void this.formatiereBibelLinksImVault(),
    });

    this.registriereLinkKlickInterception();

    // Rechtsklick auf eine Bibeldatei im Dateibaum.
    this.registerEvent(
      this.app.workspace.on("file-menu", (menue, datei) => {
        if (!(datei instanceof TFile)) return;
        if (!isInsideBibleFolder(datei.path, this.settings.bibleFolder)) return;
        const position = this.stelleAusPfad(datei.path);
        if (!position) return;

        menue.addItem((eintrag) =>
          eintrag
            .setTitle("In der Bibel öffnen")
            .setIcon("book-open")
            .onClick(() => void this.zeigeStelle(position.book, position.chapter, null)),
        );
      }),
    );

    // Versbereiche in Einbettungen rendert Obsidian nicht selbst. Es braucht
    // beide Wege: der Nachbearbeiter greift in der Leseansicht, das
    // CodeMirror-Plugin in der Live-Vorschau. Obsidians Einbettungs-Widget im
    // Editor läuft nicht durch die Nachbearbeiter.
    const imLeserOeffnen = (ref: ScriptureRef) =>
      void this.zeigeStelle(ref.book, ref.chapter, ref.startVerse);

    this.registerMarkdownPostProcessor(
      createTransclusionProcessor(this.app, () => this.settings, imLeserOeffnen),
    );
    this.registerEditorExtension(
      createLivePreviewEmbeds(this.app, () => this.settings, imLeserOeffnen),
    );

    /*
     * Die Seitenvorschau anmelden.
     *
     * Damit taucht „Bible Study Companion" unter Einstellungen → Seitenvorschau
     * als eigene Quelle auf und lässt sich dort getrennt ein- und ausschalten.
     * `defaultMod: true` heisst: Vorschau beim Schweben mit gedrückter
     * Strg-/Befehlstaste — dieselbe Vorgabe wie im Editor.
     */
    if (typeof this.registerHoverLinkSource === "function") {
      this.registerHoverLinkSource(HOVER_QUELLE, {
        display: "Bible Study Companion",
        defaultMod: true,
      });
    }

    this.addSettingTab(new BibleStudySettingTab(this.app, this));
  }

  override onunload(): void {
    if (this.neuaufbau !== null) window.clearTimeout(this.neuaufbau);
    this.indexer?.dispose();
    this.medien?.dispose();
    // Das Menü hängt an document.body, nicht an der Ansicht. Wird das Plugin
    // bei offenem Menü abgeschaltet, bliebe es samt seiner globalen Zuhörer
    // stehen.
    hidePopover();
    // Die Ansicht selbst räumt in onClose auf; Obsidian entfernt die Leaves.
  }

  async loadSettings(): Promise<void> {
    this.settings = mergeSettings(await this.loadData());
  }

  /**
   * Merkt sich, worauf Index und Ansichten zuletzt eingestellt waren.
   *
   * Das Einstellungsfeld speichert bei jedem Tastenanschlag. Ohne diesen
   * Vergleich liefe beim Tippen eines Ordnerpfades für jedes einzelne Zeichen
   * ein vollständiger Durchlauf über den Vault — und, was lange übersehen
   * wurde, für jedes Zeichen auch ein vollständiges Neuzeichnen jeder offenen
   * Bibel-Ansicht: Datei lesen, Kapitel aufbauen, gegen einen Pfad, den es
   * nach drei Buchstaben noch gar nicht gibt.
   */
  private zuletztIndiziert = "";
  private zuletztGezeichnet = "";

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);

    // Erst kurz abwarten: beim Tippen folgt gleich der nächste Anschlag.
    if (this.neuaufbau !== null) window.clearTimeout(this.neuaufbau);
    this.neuaufbau = window.setTimeout(() => {
      this.neuaufbau = null;
      this.ziehenNach();
    }, 400);
  }

  /**
   * Zieht nach, was sich seit dem letzten Mal wirklich geändert hat.
   *
   * Zwei getrennte Vergleiche: die Ansicht hängt an anderen Feldern als der
   * Index, und ein Durchlauf über den ganzen Vault ist um Grössenordnungen
   * teurer als ein Neuzeichnen.
   */
  private ziehenNach(): void {
    const fuerAnsicht = this.ansichtsRelevanteEinstellungen();
    if (fuerAnsicht !== this.zuletztGezeichnet) {
      this.zuletztGezeichnet = fuerAnsicht;
      // Die Leseposition darf dabei nicht verloren gehen — dafür sorgt die
      // Ansicht selbst.
      for (const leaf of this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE)) {
        if (leaf.view instanceof BibleReaderView) void leaf.view.refresh();
      }
    }

    const fuerIndex = this.indexRelevanteEinstellungen();
    if (fuerIndex !== this.zuletztIndiziert) {
      this.zuletztIndiziert = fuerIndex;
      void this.indexer.buildAll();
      void this.medien.reload();
    }
  }

  private neuaufbau: number | null = null;

  /** Alles, dessen Änderung einen Neuaufbau des Index nötig macht. */
  private indexRelevanteEinstellungen(): string {
    return [
      this.settings.bibleFolder,
      this.settings.studyNotesFolder,
      this.settings.mediaIndexPath,
      this.settings.excludedFolders.join("\u0001"),
    ].join("\u0000");
  }

  /** Alles, dessen Änderung die Bibel-Ansicht neu zeichnen muss. */
  private ansichtsRelevanteEinstellungen(): string {
    return [this.settings.bibleFolder, this.settings.language].join("\u0000");
  }

  /** Öffnet die Bibel-Ansicht und rückt sie in den Vordergrund. */
  async oeffneBibel(ort: OpenLocation = this.settings.defaultOpenLocation): Promise<BibleReaderView | null> {
    const vorhanden = this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE)[0];
    if (vorhanden) {
      await this.app.workspace.revealLeaf(vorhanden);
      return vorhanden.view instanceof BibleReaderView ? vorhanden.view : null;
    }

    const leaf = this.holeLeaf(ort);
    if (!leaf) {
      new Notice("Die Bibel-Ansicht konnte nicht geöffnet werden.");
      return null;
    }

    await leaf.setViewState({ type: BIBLE_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
    return leaf.view instanceof BibleReaderView ? leaf.view : null;
  }

  /**
   * Öffnet das Quick-Insert-Modal.
   *
   * Eine Auswahl im Editor wird als Vorbelegung übernommen: wer „1Mo 49:14“
   * im Text markiert und Alt+B drückt, muss es nicht abtippen.
   */
  private oeffneQuickInsert(): void {
    const ansicht = this.app.workspace.getActiveViewOfType(MarkdownView);
    const auswahl = ansicht?.editor.getSelection().trim() ?? "";
    const vorbelegung = auswahl && parseReference(auswahl) ? auswahl : "";

    new QuickInsertModal(
      this.app,
      () => this.settings,
      (stelle) => void this.zeigeStelle(stelle.book, stelle.chapter, stelle.startVerse),
      vorbelegung,
    ).open();
  }

  /** Öffnet die Bibel-Ansicht und springt an eine bestimmte Stelle. */
  async zeigeStelle(book: BibleBook, chapter: number, verse: number | null): Promise<void> {
    const ansicht = await this.oeffneBibel();
    await ansicht?.gotoPosition(book, chapter, verse);
  }

  /**
   * Zählt alle Markierungen im Bibelordner.
   *
   * Derselbe Weg, den eine spätere Formatmigration nehmen wird: alle
   * Kapiteldateien durchgehen, jeden Vers durch den Codec schicken. Heute
   * wird nur gezählt, später wird zurückgeschrieben.
   */
  private async zaehleMarkierungen(): Promise<void> {
    const dateien = this.app.vault
      .getMarkdownFiles()
      .filter((datei) => isInsideBibleFolder(datei.path, this.settings.bibleFolder));

    if (dateien.length === 0) {
      new Notice(`Keine Dateien in ${this.settings.bibleFolder} gefunden.`);
      return;
    }

    const teile = [];
    for (const datei of dateien) {
      teile.push(scanChapter(await this.app.vault.cachedRead(datei)));
    }

    const gesamt = mergeStats(teile);
    new Notice(`${dateien.length} Kapiteldateien geprüft\n${formatStats(gesamt)}`, 10000);
  }

  /**
   * Nimmt einen Ordner von der Erwähnungssuche aus.
   *
   * Die Einstellung dafür gibt es längst, sie ist nur ab Werk leer, und nichts
   * im Programm sagte, dass es sie gibt. Nachgerechnet an einem echten Vault:
   * von 9458 gefundenen Bibelstellen stammten 9356 aus einem OneNote-Import.
   * Der Studienbereich bietet den Ausschluss jetzt dort an, wo das auffällt —
   * hier wird er nur eingetragen.
   */
  private async nimmOrdnerAus(ordner: string): Promise<void> {
    if (this.settings.excludedFolders.includes(ordner)) return;
    this.settings.excludedFolders = [...this.settings.excludedFolders, ordner];
    await this.saveSettings();
    new Notice(
      `${ordner} wird nicht mehr nach Bibelstellen durchsucht. ` +
        `Rückgängig unter Einstellungen → Bible Study Companion.`,
      8000,
    );
  }

  /** Liest den Medien-Index neu und zeichnet offene Ansichten nach. */
  private async aktualisiereMedien(): Promise<void> {
    await this.medien.reload();
    for (const leaf of this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE)) {
      if (leaf.view instanceof BibleReaderView) void leaf.view.refreshStudy();
    }
  }

  private holeLeaf(ort: OpenLocation): WorkspaceLeaf | null {
    if (ort === "right") return this.app.workspace.getRightLeaf(false);
    if (ort === "left") return this.app.workspace.getLeftLeaf(false);
    return this.app.workspace.getLeaf("tab");
  }

  /**
   * Leitet aus einem Vault-Pfad die Bibelstelle ab.
   *
   * Der Dateiname trägt sie bereits ("1. Mose 49.md"), bei Einkapitel-Büchern
   * steht dort nur der Buchname.
   */
  private stelleAusPfad(pfad: string): { book: BibleBook; chapter: number } | null {
    const name = normalizePath(pfad).split("/").pop()?.replace(/\.md$/i, "") ?? "";
    const stelle = parseReference(name);
    if (stelle) return { book: stelle.book, chapter: stelle.chapter };

    // Ohne Kapitelnummer im Namen: Einkapitel-Buch oder Buchübersicht.
    const treffer = BIBLE_BOOKS.find((b) => normalizePath(b.name) === name);
    return treffer ? { book: treffer, chapter: 1 } : null;
  }

  /**
   * Sucht ein geöffnetes Leaf mit der Bibel-Ansicht.
   * Bevorzugt Seitenleisten (links oder rechts), greift sonst auf das erste offene Leaf zurück.
   */
  holeOffenesBibelLeaf(): WorkspaceLeaf | null {
    const leaves = this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE);
    if (leaves.length === 0) return null;

    const inSeitenleiste = leaves.find((leaf) => {
      const root = leaf.getRoot();
      return root === this.app.workspace.leftSplit || root === this.app.workspace.rightSplit;
    });

    return inSeitenleiste ?? leaves[0] ?? null;
  }

  /**
   * Prüft, ob ein Linktext zu einer Bibelstelle auflöst.
   */
  loeseBibelLinkAuf(linktext: string): ScriptureRef | null {
    return parseBibleLink(linktext);
  }

  /**
   * Fängt Klicks auf Bibelstellen-Links ab und navigiert die offene
   * Bibel-Ansicht dorthin, statt ein neues Notiz-Tab zu öffnen.
   *
   * Nur über die Ereignisse, nicht über `app.workspace.openLinkText`.
   *
   * Dort stand einmal ein Austausch der Methode: die ursprüngliche merken,
   * eine eigene hinsetzen, beim Abschalten zurücksetzen. Das ist nicht
   * zusammensetzbar. Tauscht ein zweites Plugin dieselbe Methode *nach* uns
   * aus, setzt unser Zurücksetzen dessen Fassung wieder ab — und wer nach uns
   * kommt, konserviert unsere und gibt sie beim Abschalten zurück, obwohl es
   * das Plugin dann längst nicht mehr gibt. Ein Klick auf einen gewöhnlichen
   * Link liefe danach durch Code, der nicht mehr geladen ist.
   *
   * Der Klick selbst genügt: jede Oberfläche, die interne Links zeigt —
   * Editor, Leseansicht, Rückverweise, Suche, Vorschau-Fenster — erzeugt
   * dafür ein `a.internal-link`. Was `openLinkText` darüber hinaus abdeckte,
   * waren ausgeklappte Fenster; die bekommen jetzt ihren eigenen Zuhörer.
   */
  private registriereLinkKlickInterception(): void {
    if (typeof this.registerDomEvent !== "function") return;

    if (typeof document !== "undefined") this.lauscheAufLinkKlicks(document);

    // Obsidian lässt Blätter in ein eigenes Fenster ausklappen. Das hat sein
    // eigenes `document`; ein Zuhörer am Hauptfenster erreicht es nicht.
    this.registerEvent(
      this.app.workspace.on("window-open", (_blatt, fenster) => {
        if (fenster?.document) this.lauscheAufLinkKlicks(fenster.document);
      }),
    );
  }

  /** Hängt den Klick-Zuhörer an ein Dokument. */
  private lauscheAufLinkKlicks(dokument: Document): void {
    this.registerDomEvent(
      dokument,
      "click",
      (ereignis: MouseEvent) => {
        if (!this.settings.openLinksInBibleView) return;

        /*
         * Zusatztasten und Nebentasten gehören Obsidian.
         *
         * Strg/Cmd öffnet in einem neuen Tab, Alt in einem neuen Fenster,
         * Umschalt in einer Teilung. Die Umschalttaste fehlte hier — wer
         * eine Bibelstelle bewusst neben die Notiz legen wollte, sah sie
         * stattdessen in der Seitenleiste umspringen.
         */
        if (ereignis.ctrlKey || ereignis.metaKey || ereignis.altKey || ereignis.shiftKey) {
          return;
        }
        if (ereignis.button !== 0) return;

        // Zuerst die billigste Frage: war das überhaupt ein interner Link?
        // Das fällt für nahezu jeden Klick im Programm sofort durch.
        const ziel = ereignis.target as HTMLElement | null;
        const linkEl = ziel?.closest("a.internal-link, a.cm-underline[data-href]");
        if (!linkEl) return;

        // Dann: gibt es überhaupt eine Ansicht, die das aufnehmen könnte?
        // Auch das ist billiger als die Stelle zu zerlegen.
        const bibleLeaf = this.holeOffenesBibelLeaf();
        if (!bibleLeaf || !(bibleLeaf.view instanceof BibleReaderView)) return;

        const zielText = linkEl.getAttribute("data-href") || linkEl.getAttribute("href");
        if (!zielText) return;

        const stelle = this.loeseBibelLinkAuf(zielText);
        if (!stelle) return;

        // Verhindert, dass Obsidian daneben noch ein Tab öffnet.
        ereignis.preventDefault();
        ereignis.stopPropagation();

        const ansicht = bibleLeaf.view;
        void (async () => {
          await this.app.workspace.revealLeaf(bibleLeaf);
          await ansicht.gotoPosition(stelle.book, stelle.chapter, stelle.startVerse);
        })();
      },
      true,
    );
  }

  /**
   * Durchsucht den Vault nach Bibelstellen ohne Pipe-Alias und bietet deren
   * Formatierung an.
   *
   * Gefunden wird aus dem Zwischenspeicher, geschrieben gegen den aktuellen
   * Stand der Datei — warum das nicht dasselbe ist, steht in
   * `obsidian/pipeMigrationRunner.ts`.
   */
  private async formatiereBibelLinksImVault(): Promise<void> {
    const fund = await scanVaultForPipes(this.app, this.settings.bibleFolder);

    if (fund.gesamt === 0) {
      new Notice("Im Vault wurden keine Bibelstellen ohne Pipe-Alias gefunden.");
      return;
    }

    const dateien = fund.betroffen.length;
    new ConfirmModal(
      this.app,
      {
        titel: "Bibelstellen im Vault formatieren",
        text:
          `Es wurden ${fund.gesamt} Bibelstellen-Links in ${dateien} Notizen gefunden, ` +
          `die noch keinen Kurznamen-Alias haben.\n\n` +
          `Möchtest du diese Links jetzt mit Pipe-Aliasen ` +
          `(z. B. [[1. Mose 49#14|1Mo 49:14]]) versehen?`,
        bestaetigen: "Jetzt formatieren",
      },
      () => void this.fuehreFormatierungAus(fund),
    ).open();
  }

  /** Schreibt die bestätigte Formatierung und meldet, was dabei herauskam. */
  private async fuehreFormatierungAus(fund: MigrationScan): Promise<void> {
    const ergebnis = await applyPipeMigration(this.app, fund);

    if (ergebnis.geschrieben === 0) {
      new Notice(
        "Nichts geändert — die gefundenen Notizen wurden inzwischen anderswo " +
          "bearbeitet oder sind schon formatiert.",
        8000,
      );
      return;
    }

    const teile = [
      `Fertig: ${ergebnis.geschrieben} Bibelstellen-Link` +
        `${ergebnis.geschrieben > 1 ? "e" : ""} in ${ergebnis.dateien} Notizen formatiert.`,
    ];
    // Weniger zu tun als angekündigt gehört gesagt, sonst sucht der Nutzer
    // später nach Links, die er formatiert glaubte.
    if (ergebnis.uebersprungen.length > 0) {
      teile.push(
        `${ergebnis.uebersprungen.length} Notiz` +
          `${ergebnis.uebersprungen.length > 1 ? "en wurden" : " wurde"} ` +
          `übersprungen (inzwischen geändert, gelöscht oder schon formatiert).`,
      );
    }
    new Notice(teile.join("\n"), 8000);
  }
}
