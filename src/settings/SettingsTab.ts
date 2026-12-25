import { App, PluginSettingTab, Setting, TFile, TFolder, type ButtonComponent } from "obsidian";
import type BibleStudyCompanionPlugin from "../main";
import { LANGUAGES, activeLanguages } from "../core/languageService";
import type { LanguageCode } from "../core/languageService";
import type { LiteModeSetting, OpenLocationSetting } from "../core/settings";
import { DEFAULT_SETTINGS, cleanFolderList, cleanPropertyList, normalizeFolder, normalizeFilePath } from "../core/settings";
import { findAbstractFile } from "../obsidian/vaultAccess";
import { failureNotice } from "../ui/failureNotice";

let advancedSectionCounter = 0;
let descCounter = 0;

export class BibleStudySettingTab extends PluginSettingTab {
  private observers: MutationObserver[] = [];

  constructor(
    app: App,
    private readonly plugin: BibleStudyCompanionPlugin,
  ) {
    super(app, plugin);
  }

  private disconnectObservers(): void {
    for (const observer of this.observers) observer.disconnect();
    this.observers = [];
  }

  private async saveSettings(): Promise<void> {
    try {
      await this.plugin.saveSettings();
    } catch (error) {
      failureNotice(
        "Die Einstellungen konnten nicht gespeichert werden.",
        error,
        "Versuche es erneut oder prüfe, ob der Vault beschreibbar ist.",
      );
    }
  }

  override display(): void {
    this.disconnectObservers();
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("bsc-settings-pane");

    new Setting(containerEl).setName("Bibel").setHeading();

    const languages = activeLanguages();
    const languageSetting = new Setting(containerEl)
      .setName("Bibelsprache")
      .setDesc("Bestimmt die Sprache der Bibel im Vault.")
      .addDropdown((selection) => {
        for (const code of languages) {
          const config = LANGUAGES[code];
          selection.addOption(code, config.label);
        }
        selection.setValue(this.plugin.settings.language).onChange(async (value) => {
          this.plugin.settings.language = value as LanguageCode;
          await this.saveSettings();
        });
      });

    if (languages.length === 1) {
      languageSetting.setDesc(
        "Bestimmt die Sprache der Bibel im Vault. Zur Wahl steht jede Sprache, " +
          "die unterstützt wird — aktuell Deutsch.",
      );
    }

    new Setting(containerEl)
      .setName("Wo die Bibel aufgeht")
      .setDesc(
        "Wenn die Bibel noch nicht offen ist. Automatisch: am Computer in der " +
          "rechten Seitenleiste, am iPad und iPhone im Hauptbereich.",
      )
      .addDropdown((selection) => {
        selection
          .addOption("auto", "Automatisch (empfohlen)")
          .addOption("right", "Rechte Seitenleiste")
          .addOption("tab", "Hauptbereich (neuer Tab)")
          .addOption("left", "Linke Seitenleiste")
          .setValue(this.plugin.settings.defaultOpenLocation)
          .onChange(async (value) => {
            this.plugin.settings.defaultOpenLocation = value as OpenLocationSetting;
            await this.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Bibelstellen in der offenen Bibel zeigen")
      .setDesc(
        "Ein Klick auf eine Bibelstelle in einer Notiz zeigt den Vers in der Bibel, die schon offen ist, statt die Kapiteldatei in einem neuen Tab zu öffnen.",
      )
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.openLinksInBibleView)
          .onChange(async (value) => {
            this.plugin.settings.openLinksInBibleView = value;
            await this.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Schlanker Modus")
      .setDesc(
        "Deaktiviert die Hintergrund-Indexierung aller Vault-Notizen sowie die eigenen Bibel- und Studienansichten " +
          "(Bibelstellen öffnen direkt die Kapiteldatei). Gedacht fürs iPhone und große Vaults, um Ladezeit, Akku " +
          "und Speicher zu schonen. Bibelstellen-Karten, Einbettungen, Schnelleinfügen und Links in Notizen bleiben voll funktionsfähig.",
      )
      .addDropdown((selection) => {
        selection
          .addOption("auto", "Automatisch am iPhone (empfohlen)")
          .addOption("on", "Immer aktiv")
          .addOption("off", "Deaktiviert (volles Indexieren)")
          .setValue(this.plugin.settings.liteMode)
          .onChange(async (value) => {
            this.plugin.settings.liteMode = value as LiteModeSetting;
            await this.saveSettings();
          });
      });

    new Setting(containerEl).setName("Ordner und Dateien").setHeading();

    this.pathField(
      containerEl,
      "Ordner der Bibel",
      "Ordner mit dem Bibeltext: je Buch ein Ordner, je Kapitel eine Datei.",
      () => this.plugin.settings.bibleFolder,
      (value) => {
        this.plugin.settings.bibleFolder = value;
      },
      DEFAULT_SETTINGS.bibleFolder,
      normalizeFolder,
      "folder",
    );

    new Setting(containerEl)
      .setName("Ordner von der Erwähnungssuche ausnehmen")
      .setDesc(
        "Ein Ordner je Zeile. Notizen darin zählen nicht bei den Erwähnungen — " +
          "gedacht für importierte Archive mit tausenden Bibelstellen.",
      )
      .addTextArea((field) => {
        field.inputEl.rows = 4;
        field.inputEl.addClass("bsc-setting-textarea");
        field
          .setPlaceholder("_Archive\nVorlagen")
          .setValue(this.plugin.settings.excludedFolders.join("\n"))
          .onChange(async (value) => {
            // The field keeps the typed text; only the stored list is cleaned.
            this.plugin.settings.excludedFolders = cleanFolderList(value.split("\n"));
            await this.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Ordner für Archiv-Hinweis ignorieren")
      .setDesc(
        "Ein Ordner je Zeile. Für diese Ordner wird der Hinweis auf ein mögliches " +
          "importiertes Archiv bei den Erwähnungen nicht mehr eingeblendet. " +
          "Bibelstellen darin werden weiterhin normal gezählt.",
      )
      .addTextArea((field) => {
        field.inputEl.rows = 3;
        field.inputEl.addClass("bsc-setting-textarea");
        field
          .setPlaceholder("Aufzeichnungen\nNotizen")
          .setValue(this.plugin.settings.ignoredArchiveHintFolders.join("\n"))
          .onChange(async (value) => {
            this.plugin.settings.ignoredArchiveHintFolders = cleanFolderList(value.split("\n"));
            await this.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Eigenschaften mit Bibelstellen")
      .setDesc(
        "Eine Eigenschaft je Zeile, zum Beispiel tagestext. Bibelstellen in diesen Eigenschaften " +
          "zählen wie im Text: unter „Erwähnungen im Vault“ und im Abzeichen neben der Versnummer. " +
          "Andere Eigenschaften bleiben außen vor.",
      )
      .addTextArea((field) => {
        field.inputEl.rows = 3;
        field.inputEl.addClass("bsc-setting-textarea");
        field
          .setPlaceholder("tagestext")
          .setValue(this.plugin.settings.referenceProperties.join("\n"))
          .onChange(async (value) => {
            this.plugin.settings.referenceProperties = cleanPropertyList(value.split("\n"));
            await this.saveSettings();
          });
      });

    this.advancedSection(containerEl);
    nameControls(containerEl, this.observers);
  }

  override hide(): void {
    this.disconnectObservers();
    const baseHide = (PluginSettingTab.prototype as unknown as { hide?: () => void }).hide;
    baseHide?.call(this);
  }

  /**
   * Paths almost nobody changes, folded away: the media index.
   */
  private advancedSection(containerEl: HTMLElement): void {
    const advancedId = `bsc-settings-advanced-${++advancedSectionCounter}`;
    let open = false;
    let toggle: ButtonComponent | null = null;
    let box: HTMLElement | null = null;
    const setOpen = (value: boolean): void => {
      open = value;
      box?.toggle(open);
      toggle?.setButtonText(open ? "Ausblenden" : "Anzeigen");
      toggle?.buttonEl.setAttr("aria-expanded", String(open));
    };
    new Setting(containerEl)
      .setName("Erweitert")
      .setDesc("Datei der Medien-Zuordnung.")
      .setClass("bsc-settings-advanced-head")
      .addButton((button) => {
        toggle = button;
        button.buttonEl.setAttr("aria-controls", advancedId);
        button.onClick(() => setOpen(!open));
      });
    box = containerEl.createDiv({ cls: "bsc-settings-advanced", attr: { id: advancedId } });
    setOpen(false);

    this.pathField(
      box,
      "Datei der Medien-Zuordnung",
      "Merkt sich, welche Bilder, Tonaufnahmen und PDFs an welchem Vers hängen.",
      () => this.plugin.settings.mediaIndexPath,
      (value) => {
        this.plugin.settings.mediaIndexPath = value;
      },
      DEFAULT_SETTINGS.mediaIndexPath,
      normalizeFilePath,
      "file",
      true,
    );
  }

  private pathField(
    container: HTMLElement,
    name: string,
    description: string,
    readValue: () => string,
    write: (value: string) => void,
    fallback: string,
    normalize: (value: unknown, replacement: string) => string,
    kind: "folder" | "file",
    createdOnDemand = false,
  ): void {
    const row = new Setting(container).setName(name).setDesc(description);
    const status = row.controlEl.createSpan({ cls: "bsc-path-status", attr: { "aria-live": "polite" } });
    const check = (): void => {
      const found = findAbstractFile(this.app, readValue());
      const there = kind === "folder" ? found instanceof TFolder : found instanceof TFile;
      status.setText(there ? "gefunden" : createdOnDemand ? "nicht da – wird angelegt" : "nicht da");
      status.toggleClass("is-missing", !there && !createdOnDemand);
    };
    row.addText((field) =>
      field
        .setPlaceholder(fallback)
        .setValue(readValue())
        .onChange(async (value) => {
          write(normalize(value, fallback));
          check();
          await this.saveSettings();
        }),
    );
    check();
  }
}

/**
 * Gives every control the name its row shows, links descriptions, and gives
 * every section head the role of a heading.
 */
function nameControls(containerEl: HTMLElement, observers: MutationObserver[]): void {
  for (const item of Array.from(containerEl.querySelectorAll<HTMLElement>(".setting-item"))) {
    const nameEl = item.querySelector<HTMLElement>(".setting-item-name");
    const name = nameEl?.textContent?.trim();
    if (!nameEl || !name) continue;
    if (item.hasClass("setting-item-heading")) {
      nameEl.setAttribute("role", "heading");
      nameEl.setAttribute("aria-level", "2");
      continue;
    }
    const control = item.querySelector<HTMLElement>(".setting-item-control");
    if (!control) continue;
    const descEl = item.querySelector<HTMLElement>(".setting-item-description");
    let descId: string | null = null;
    if (descEl && descEl.textContent?.trim()) {
      descId = descEl.getAttribute("id") || `bsc-setting-desc-${++descCounter}`;
      descEl.setAttribute("id", descId);
    }
    for (const field of Array.from(control.querySelectorAll<HTMLElement>("select, input[type='text'], input[type='range'], textarea"))) {
      if (!field.hasAttribute("aria-label")) field.setAttribute("aria-label", name);
      if (descId && !field.hasAttribute("aria-describedby")) field.setAttribute("aria-describedby", descId);
    }
    for (const toggle of Array.from(control.querySelectorAll<HTMLElement>(".checkbox-container"))) {
      const input = toggle.querySelector<HTMLInputElement>("input");
      const target = input ?? toggle;
      if (input) {
        toggle.removeAttribute("role");
        toggle.removeAttribute("aria-label");
        toggle.removeAttribute("aria-checked");
        input.removeAttribute("aria-hidden");
      }
      target.setAttribute("role", "switch");
      target.setAttribute("aria-label", name);
      if (descId && !target.hasAttribute("aria-describedby")) target.setAttribute("aria-describedby", descId);
      const sync = (): void => target.setAttribute("aria-checked", String(toggle.hasClass("is-enabled")));
      sync();
      const observer = new MutationObserver(sync);
      observer.observe(toggle, { attributes: true, attributeFilter: ["class"] });
      observers.push(observer);
    }
  }
}
