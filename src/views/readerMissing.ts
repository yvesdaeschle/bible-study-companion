import { App, Platform, TFolder, setIcon } from "obsidian";
import { findBibleFolders } from "../core/bibleFolderSearch";
import { bibleFolderExists } from "../obsidian/vaultAccess";
import { announce } from "../ui/announce";
import { failureNotice } from "../ui/failureNotice";

/**
 * What the reader shows when a chapter cannot be drawn: the chapter file is
 * missing, or the whole Bible folder. On a first start the Bible often lies
 * elsewhere in the vault already; then it is offered („Diesen Ordner
 * verwenden“) rather than sending the reader to type a path. Taken out of
 * `BibleReaderView` (C3).
 */
interface MissingChapter {
  folder: string;
  /** „1. Mose 1“ */
  chapterName: string;
  path: string;
  /** Takes a Bible found elsewhere as the Bible folder. */
  useFolder(folder: string): void;
}

export function drawMissingChapter(parent: HTMLElement, app: App, missing: MissingChapter): void {
  const { folder } = missing;
  // An empty vault (or a wrong setting) lacks the whole folder; saying
  // "chapter not found" 1,189 times over would hide that.
  const noFolder = !bibleFolderExists(app, folder);
  // Announced as it appears: the box stood there silently, the focus far away (critique 5.13).
  const box = parent.createDiv({ cls: "bsc-empty", attr: { role: "status" } });
  const iconWrap = box.createDiv({ cls: "bsc-empty-icon" });
  setIcon(iconWrap, "book-x");
  const title = noFolder ? `Der Bibel-Ordner „${folder}“ wurde nicht gefunden.` : `${missing.chapterName} wurde nicht gefunden.`;
  box.createDiv({ cls: "bsc-empty-title", text: title });
  announce(title);
  box.createEl("code", { text: noFolder ? folder : missing.path });
  const found = noFolder
    ? findBibleFolders(
        // Optional: a vault that cannot list its files (a test double) offers nothing.
        (app.vault.getAllLoadedFiles?.() ?? []).filter((file) => file instanceof TFolder).map((file) => file.path),
      )
    : [];
  box.createDiv({
    cls: "bsc-empty-hint",
    text:
      found.length > 0
        ? `Im Vault liegt eine Bibel unter „${found[0]}“.`
        : noFolder
          ? Platform.isMobile
            ? // On iPhone and iPad the Bible is set up at the Mac and arrives with the sync.
              "Die Bibel wird am Mac eingerichtet und kommt mit der Synchronisierung auf dieses Gerät. " +
              "Ist sie am Mac schon da, warten, bis die Synchronisierung fertig ist; sonst in den Einstellungen den Ordner prüfen."
            : "Lege die Bibeltexte in diesen Ordner oder gib in den Einstellungen den richtigen Ordner an."
          : // The folder is there, one chapter is not: settings are not the cause.
            "Die Datei für dieses Kapitel fehlt im Ordner der Bibel. Wurde sie verschoben oder gelöscht, " +
            "hol sie aus dem Papierkorb zurück. Auf iPhone und iPad: warten, bis die Synchronisierung fertig ist.",
  });
  if (found.length > 0) {
    const useBtn = box.createEl("button", {
      cls: "bsc-study-empty-btn mod-cta",
      text: "Diesen Ordner verwenden",
    });
    useBtn.onclick = () => {
      try {
        void Promise.resolve(missing.useFolder(found[0])).catch((error) => {
          console.warn("[Bible Study Companion] Could not save Bible folder:", error);
          failureNotice("Der Bibel-Ordner konnte nicht gespeichert werden.", error, "Versuche es erneut.");
        });
      } catch (error) {
        console.warn("[Bible Study Companion] Could not save Bible folder:", error);
        failureNotice("Der Bibel-Ordner konnte nicht gespeichert werden.", error, "Versuche es erneut.");
      }
    };
  }
  // Only where the folder itself is missing do the settings help.
  if (!noFolder) return;
  const settingsBtn = box.createEl("button", {
    cls: "bsc-study-empty-btn",
    text: "Einstellungen öffnen",
  });
  settingsBtn.onclick = () => {
    const setting = (app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
    setting?.open();
    setting?.openTabById("bible-study-companion");
  };
}
