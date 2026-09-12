import { App, PluginSettingTab, Setting } from "obsidian";
import type BibleStudyCompanionPlugin from "../main";
import { LANGUAGES, aktiveSprachen } from "../core/languageService";
import type { LanguageCode } from "../core/languageService";
import type { OpenLocation } from "../core/settings";
import { DEFAULT_SETTINGS, normalizeFolder, bereinigePfad } from "../core/settings";

export class BibleStudySettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: BibleStudyCompanionPlugin,
  ) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("Bibel").setHeading();

    /*
     * Only the languages that actually have Bible text in the vault.
     *
     * The whole matrix used to be listed. Choosing English gave you English
     * links and the abbreviation „NWT" above verse text that still came in
     * German from the chapter files — the plugin cannot supply the
     * translation. The matrix stays open, the offer does not.
     */
    const sprachen = aktiveSprachen();
    const spracheinstellung = new Setting(containerEl)
      .setName("Bibelsprache")
      .setDesc("Bestimmt die Übersetzung sowie die Parameter der Links zu JW Library und wol.jw.org.")
      .addDropdown((selection) => {
        for (const code of sprachen) {
          const config = LANGUAGES[code];
          selection.addOption(code, `${config.label} (${config.wtSymbol})`);
        }
        selection.setValue(this.plugin.settings.language).onChange(async (value) => {
          this.plugin.settings.language = value as LanguageCode;
          await this.plugin.saveSettings();
        });
      });

    if (sprachen.length === 1) {
      spracheinstellung.setDesc(
        "Bestimmt die Übersetzung sowie die Parameter der Links zu JW Library und " +
          "wol.jw.org. Zur Wahl steht, wofür im Vault auch Bibeltext liegt — " +
          "weitere Sprachen brauchen einen Bibelordner in dieser Sprache und einen " +
          "Eintrag in src/core/languageService.ts.",
      );
    }

    new Setting(containerEl)
      .setName("Standard-Öffnungsort")
      .setDesc("Wo die Bibel-Ansicht aufgeht, wenn sie noch nicht offen ist.")
      .addDropdown((selection) => {
        selection
          .addOption("right", "Rechte Seitenleiste (empfohlen)")
          .addOption("tab", "Neuer Haupt-Tab")
          .addOption("left", "Linke Seitenleiste")
          .setValue(this.plugin.settings.defaultOpenLocation)
          .onChange(async (value) => {
            this.plugin.settings.defaultOpenLocation = value as OpenLocation;
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Bibel-Links im Bibelleser öffnen")
      .setDesc(
        "Öffnet angeklickte Bibelstellen in der geöffneten Bibel-Ansicht (z. B. in der Seitenleiste), anstatt ein neues Notiz-Tab zu öffnen.",
      )
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.openLinksInBibleView)
          .onChange(async (value) => {
            this.plugin.settings.openLinksInBibleView = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl).setName("Ordner und Dateien").setHeading();

    this.pfadFeld(
      containerEl,
      "Bibel-Ordnerpfad",
      "Ordner mit den Kapiteldateien, gegliedert nach Buchordnern.",
      () => this.plugin.settings.bibleFolder,
      (value) => {
        this.plugin.settings.bibleFolder = value;
      },
      DEFAULT_SETTINGS.bibleFolder,
      normalizeFolder,
    );

    this.pfadFeld(
      containerEl,
      "Studiennotizen-Ordnerpfad",
      "Hier legt das Plugin neue Versnotizen ab.",
      () => this.plugin.settings.studyNotesFolder,
      (value) => {
        this.plugin.settings.studyNotesFolder = value;
      },
      DEFAULT_SETTINGS.studyNotesFolder,
      normalizeFolder,
    );

    this.pfadFeld(
      containerEl,
      "Medien-Indexpfad",
      "Datei, die Verse mit Bildern, Audio und PDFs verknüpft.",
      () => this.plugin.settings.mediaIndexPath,
      (value) => {
        this.plugin.settings.mediaIndexPath = value;
      },
      DEFAULT_SETTINGS.mediaIndexPath,
      bereinigePfad,
    );

    new Setting(containerEl)
      .setName("Ordner von der Erwähnungssuche ausnehmen")
      .setDesc(
        "Ein Ordner je Zeile. Notizen darin tauchen nicht mehr unter " +
          "„Erwähnungen im Vault“ auf und zählen nicht mehr im Abzeichen neben der " +
          "Versnummer. Gedacht für importierte Archive: die enthalten oft tausende " +
          "Bibelstellen, die mit dem laufenden Studium nichts zu tun haben.",
      )
      .addTextArea((field) => {
        field.inputEl.rows = 4;
        field.inputEl.addClass("bsc-setting-textarea");
        field
          .setPlaceholder("_Archive\nVorlagen")
          .setValue(this.plugin.settings.excludedFolders.join("\n"))
          .onChange(async (value) => {
            this.plugin.settings.excludedFolders = value
              .split("\n")
              .map((z) => z.trim())
              .filter((z) => z !== "");
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl).setName("Notizen").setHeading();

    new Setting(containerEl)
      .setName("Maximale Titellänge einer Versnotiz")
      .setDesc(
        "Der Dateiname beginnt immer mit der Bibelstelle; der Titelteil dahinter wird an " +
          "der Wortgrenze gekürzt. Zwischen 10 und 200 Zeichen.",
      )
      .addSlider((regler) =>
        regler
          .setLimits(10, 200, 5)
          .setValue(this.plugin.settings.noteTitleMaxLength)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.noteTitleMaxLength = value;
            await this.plugin.saveSettings();
          }),
      );
  }

  /**
   * Text field for a path.
   *
   * Cleaned with the same rule `mergeSettings` applies on load — it comes in
   * as a parameter rather than standing here a second time. Before, `value`
   * was written raw and only a wholly empty value fell back to the default: a
   * pasted „/Resources/Bibel" or a trailing space made every chapter path
   * unusable until Obsidian restarted and caught the cleanup up.
   *
   * The field itself keeps the typed wording — someone in the middle of a path
   * should not have it rewritten under their fingers.
   */
  private pfadFeld(
    container: HTMLElement,
    name: string,
    description: string,
    read3: () => string,
    write: (value: string) => void,
    vorgabe: string,
    bereinige: (value: unknown, ersatz: string) => string,
  ): void {
    new Setting(container)
      .setName(name)
      .setDesc(description)
      .addText((field) =>
        field
          .setPlaceholder(vorgabe)
          .setValue(read3())
          .onChange(async (value) => {
            write(bereinige(value, vorgabe));
            await this.plugin.saveSettings();
          }),
      );
  }
}
