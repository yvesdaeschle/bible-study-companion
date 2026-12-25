import { Notice, Platform, type App, type Command } from "obsidian";
import type { ScriptureRef } from "./core/types";
import { isLiteMode, type BibleStudySettings } from "./core/settings";
import { selectedReference } from "./core/referenceParser";
import { addPipesToMarkdown } from "./core/pipeMigration";
import { COMMAND_NAMES } from "./core/uiNames";
import { isConvertibleNote } from "./obsidian/pipeMigrationRunner";
import { convertActiveNote, convertVault } from "./obsidian/wikiLinkCommands";

/**
 * The plugin's commands in the palette. Taken out of `main.ts` (C3): the
 * plugin hands in what the commands may ask of it.
 */
interface CommandHost {
  app: App;
  addCommand(command: Command): Command;
  settings(): BibleStudySettings;
  openBible(): Promise<unknown>;
  openStudy(): Promise<unknown>;
  openBibleRefsSidebar(): Promise<unknown>;
  showPassage(ref: ScriptureRef): Promise<void>;
  openQuickInsert(): void;
  formatBibleLinksInVault(): Promise<void>;
}

export function registerCommands(host: CommandHost): void {
  host.addCommand({
    id: "open-bible",
    name: COMMAND_NAMES["open-bible"],
    callback: () => {
      if (isLiteMode(host.settings(), Platform.isPhone)) {
        new Notice("Im Schlanken Modus nicht verfügbar.");
        return;
      }
      void host.openBible();
    },
  });

  host.addCommand({
    id: "open-study",
    name: COMMAND_NAMES["open-study"],
    callback: () => {
      if (isLiteMode(host.settings(), Platform.isPhone)) {
        new Notice("Im Schlanken Modus nicht verfügbar.");
        return;
      }
      void host.openStudy();
    },
  });

  host.addCommand({
    id: "open-bible-refs-sidebar",
    name: COMMAND_NAMES["open-bible-refs-sidebar"],
    callback: () => {
      if (isLiteMode(host.settings(), Platform.isPhone)) {
        new Notice("Im Schlanken Modus nicht verfügbar.");
        return;
      }
      void host.openBibleRefsSidebar();
    },
  });

  host.addCommand({
    id: "open-bible-at-selection",
    name: COMMAND_NAMES["open-bible-at-selection"],
    editorCheckCallback: (check, editor) => {
      const reference = selectedReference(editor.getSelection());
      if (!reference) return false;
      if (check) return true;
      void host.showPassage(reference);
      return true;
    },
  });

  host.addCommand({
    id: "quick-insert",
    name: COMMAND_NAMES["quick-insert"],
    // Deliberately without a default: a shipped shortcut easily collides
    // with what the user or another plugin already occupies. Under
    // Settings → Hotkeys it can be set in one move.
    callback: () => host.openQuickInsert(),
  });

  host.addCommand({
    id: "add-pipes-active-note",
    name: COMMAND_NAMES["add-pipes-active-note"],
    editorCallback: (editor, info) => {
      if (info?.file?.path && !isConvertibleNote(info.file.path, host.settings())) {
        new Notice(
          "Diese Notiz liegt in einem Ordner, den die Formatierung auslässt " +
            "(Bibel oder von den Erwähnungen ausgenommen).",
        );
        return;
      }
      const content = editor.getValue();
      const { updated, replacements } = addPipesToMarkdown(content);
      if (replacements === 0) {
        new Notice("Keine Bibelstellen ohne Kurznamen gefunden.");
        return;
      }
      let prefix = 0;
      const minLen = Math.min(content.length, updated.length);
      while (prefix < minLen && content.charCodeAt(prefix) === updated.charCodeAt(prefix)) {
        prefix++;
      }
      let suffix = 0;
      while (
        suffix < minLen - prefix &&
        content.charCodeAt(content.length - 1 - suffix) === updated.charCodeAt(updated.length - 1 - suffix)
      ) {
        suffix++;
      }
      editor.transaction({
        changes: [
          {
            from: editor.offsetToPos(prefix),
            to: editor.offsetToPos(content.length - suffix),
            text: updated.slice(prefix, updated.length - suffix),
          },
        ],
      });
      new Notice(
        `${replacements} Bibelstellen-Link${replacements > 1 ? "e" : ""} mit Kurznamen versehen.`,
      );
    },
  });

  host.addCommand({
    id: "add-pipes-vault",
    name: COMMAND_NAMES["add-pipes-vault"],
    callback: () => void host.formatBibleLinksInVault(),
  });

  host.addCommand({
    id: "convert-mentions-active-note",
    name: COMMAND_NAMES["convert-mentions-active-note"],
    editorCallback: (editor, info) => convertActiveNote(host.app, editor, info, host.settings()),
  });

  host.addCommand({
    id: "convert-mentions-vault",
    name: COMMAND_NAMES["convert-mentions-vault"],
    callback: () => void convertVault(host.app, host.settings()),
  });
}
