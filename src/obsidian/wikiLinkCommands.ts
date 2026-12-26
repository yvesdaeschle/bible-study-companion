import { MarkdownView, Notice, TFile, type App, type Editor, type MarkdownFileInfo } from "obsidian";
import { convertMentionsToWikiLinks, planWikiLinkConversion, type LinkConversion } from "../core/wikiLinkConversion";
import { ConfirmModal } from "../modals/ConfirmModal";
import { failureNotice } from "../ui/failureNotice";
import { withProgressNotice } from "../ui/progressNotice";
import {
  applyWikiLinkConversion,
  isConvertibleNote,
  releaseVaultMigrationLock,
  scanVaultForWikiLinks,
  tryAcquireVaultMigrationLock,
  type ConversionFolders,
  type MigrationExample,
  type MigrationResult,
} from "./pipeMigrationRunner";

/**
 * The two commands „Bibelstellen in Wiki-Links umwandeln“ — for the active
 * note and for the whole vault.
 *
 * Both follow the short-name commands' pattern: count first, show what would
 * change, ask, then write against the wording the note has *at that moment*,
 * and say what was skipped. What counts as a reference and what stays
 * untouched is decided in `core/wikiLinkConversion.ts`.
 */

const TITLE = "Bibelstellen in Wiki-Links umwandeln";

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The preview lines: „Zeile 3: Joh 3:16 → [[Johannes 3#16|Joh 3:16]]“. */
function previewLines(examples: readonly { line: number; original: string; replacement: string; path?: string }[], total: number): string {
  const lines = examples.map(
    (e) => `• ${e.path ? `${e.path}, ` : ""}Zeile ${e.line}: ${previewChange(e.original, e.replacement)}`,
  );
  if (total > examples.length) lines.push(`• … und ${total - examples.length} weitere`);
  return lines.join("\n");
}

/**
 * One change as the note will read afterwards: „Ruth 3:11“ → Link „Rut 3:11“.
 * The raw `[[Ruth 3#11|Rut 3:11]]` hid that the visible words become the short
 * form; that is what a reader sees in the note, so the preview says it.
 */
export function previewChange(original: string, replacement: string): string {
  const shown = /\|((?:[^\]\\]|\\.)+)\]\]$/.exec(replacement)?.[1]?.replace(/\\\|/g, "|");
  if (!shown) return `„${original}“ → ${replacement}`;
  return shown === original ? `„${original}“ wird zum Link` : `„${original}“ → Link „${shown}“`;
}

/**
 * The active note. Written through the editor when the note is still the one
 * shown — so nothing typed but not yet saved is lost, and one undo takes it
 * back — otherwise through `vault.process`.
 */
export function convertActiveNote(
  app: App,
  editor: Editor,
  info: MarkdownFileInfo,
  folders: ConversionFolders,
): void {
  const file = info.file;
  if (!file) return;
  if (!isConvertibleNote(file.path, folders)) {
    new Notice(
      "Diese Notiz liegt in einem Ordner, den die Umwandlung auslässt " +
        "(Bibel oder von den Erwähnungen ausgenommen).",
    );
    return;
  }

  const conversions = planWikiLinkConversion(editor.getValue());
  if (conversions.length === 0) {
    new Notice("Keine Bibelstellen im Fließtext gefunden, die noch kein Link sind.");
    return;
  }

  new ConfirmModal(
    app,
    {
      title: TITLE,
      text:
        `${plural(conversions.length, "Bibelstelle", "Bibelstellen")} im Fließtext ` +
        `${conversions.length === 1 ? "wird" : "werden"} zum Wiki-Link:\n\n` +
        previewLines(conversions.slice(0, 5), conversions.length) +
        "\n\nCode, Frontmatter, Überschriften und vorhandene Links bleiben, wie sie sind.",
      confirmText: "Umwandeln",
    },
    () => void writeActiveNote(app, editor, info, file, conversions.length),
  ).open();
}

async function writeActiveNote(
  app: App,
  editor: Editor,
  info: MarkdownFileInfo,
  file: TFile,
  announced: number,
): Promise<void> {
  let written = 0;
  const cmDom = (editor as unknown as { cm?: { dom?: { isConnected?: boolean } } }).cm?.dom;
  const inSourceMode = !(info instanceof MarkdownView) || typeof info.getMode !== "function" || info.getMode() === "source";
  const editorUsable = info.file?.path === file.path && inSourceMode && cmDom?.isConnected !== false;
  let wroteThroughEditor = false;
  if (editorUsable) {
    try {
      // Recomputed on what the editor holds now.
      const conversions = planWikiLinkConversion(editor.getValue());
      written = conversions.length;
      if (written > 0) editor.transaction({ changes: editorChanges(editor, conversions) });
      wroteThroughEditor = true;
    } catch (error) {
      console.warn("[Bible Study Companion] Editor transaction failed, falling back to vault.process:", error);
    }
  }
  if (!wroteThroughEditor) {
    try {
      await app.vault.process(file, (current) => {
        const { updated, replacements } = convertMentionsToWikiLinks(current);
        written = replacements;
        return replacements === 0 ? current : updated;
      });
    } catch (error) {
      failureNotice(`${file.path} konnte nicht geschrieben werden — nichts geändert.`, error, "Versuche es erneut.");
      return;
    }
  }

  if (written === 0) {
    new Notice("Nichts geändert — die Notiz wurde inzwischen bearbeitet.", 0);
    return;
  }
  const parts = [`${plural(written, "Bibelstelle", "Bibelstellen")} in Wiki-Links umgewandelt.`];
  if (written < announced) parts.push(`${announced - written} angekündigte waren inzwischen nicht mehr da.`);
  new Notice(parts.join("\n"), 6000);
}

function editorChanges(editor: Editor, conversions: readonly LinkConversion[]) {
  return conversions.map((change) => ({
    from: editor.offsetToPos(change.offset),
    to: editor.offsetToPos(change.offset + change.original.length),
    text: change.replacement,
  }));
}

/** The whole vault: counted from the cache, written file by file against the current state. */
export async function convertVault(app: App, folders: ConversionFolders): Promise<void> {
  if (!tryAcquireVaultMigrationLock()) {
    new Notice("Eine Umwandlung oder Formatierung läuft bereits.");
    return;
  }
  let scan;
  try {
    scan = await withProgressNotice("Vault wird nach Bibelstellen durchsucht …", () =>
      scanVaultForWikiLinks(app, folders),
    );
  } catch (error) {
    releaseVaultMigrationLock();
    failureNotice("Der Vault konnte nicht durchsucht werden — nichts geändert.", error, "Versuche es erneut.");
    return;
  }

  if (scan.total === 0) {
    releaseVaultMigrationLock();
    new Notice("Im Vault wurden keine Bibelstellen im Fließtext gefunden, die noch kein Link sind.");
    return;
  }

  const examples: MigrationExample[] = scan.examples ?? [];
  new ConfirmModal(
    app,
    {
      title: `${TITLE} (ganzer Vault)`,
      text:
        `${plural(scan.total, "Bibelstelle", "Bibelstellen")} im Fließtext in ` +
        `${plural(scan.affected.length, "Notiz", "Notizen")} ` +
        `${scan.total === 1 ? "wird" : "werden"} zum Wiki-Link, zum Beispiel:\n\n` +
        previewLines(examples, scan.total) +
        "\n\nBibelordner und ausgenommene Ordner bleiben außen vor; " +
        "Code, Frontmatter, Überschriften und vorhandene Links ebenso. " +
        "Ein Rückgängig für alle Notizen auf einmal gibt es nicht.",
      confirmText: "Jetzt umwandeln",
    },
    () => void runVault(scan.total, () => applyWikiLinkConversion(app, scan)),
    () => {
      releaseVaultMigrationLock();
    },
  ).open();
}

async function runVault(
  total: number,
  apply: () => Promise<MigrationResult>,
): Promise<void> {
  let result: MigrationResult;
  try {
    result = await withProgressNotice(`${plural(total, "Bibelstelle wird", "Bibelstellen werden")} umgewandelt …`, apply);
  } catch (error) {
    failureNotice("Die Umwandlung konnte nicht abgeschlossen werden.", error, "Versuche es erneut.");
    return;
  } finally {
    releaseVaultMigrationLock();
  }

  if (result.failed && result.failed.length > 0 && result.written === 0) {
    failureNotice(
      "Die Umwandlung konnte nicht geschrieben werden — nichts geändert.",
      result.failed[0].error,
      "Prüfe, ob der Vault beschreibbar ist, und versuche es erneut.",
    );
    return;
  }

  if (result.written === 0) {
    new Notice(
      "Nichts geändert — die gefundenen Notizen wurden inzwischen anderswo bearbeitet oder sind schon umgewandelt.",
      0,
    );
    return;
  }
  const parts = [
    `Fertig: ${plural(result.written, "Bibelstelle", "Bibelstellen")} in ` +
      `${plural(result.files, "Notiz", "Notizen")} umgewandelt.`,
  ];
  if (result.skipped.length > 0) {
    parts.push(
      `${plural(result.skipped.length, "Notiz wurde", "Notizen wurden")} übersprungen ` +
        `(inzwischen geändert, gelöscht oder schon umgewandelt): ${result.skipped.slice(0, 3).join(", ")}` +
        `${result.skipped.length > 3 ? " …" : ""}`,
    );
  }
  if (result.failed && result.failed.length > 0) {
    parts.push(
      `${plural(result.failed.length, "Notiz konnte", "Notizen konnten")} nicht geschrieben werden: ` +
        `${result.failed.slice(0, 3).map((f) => f.path).join(", ")}` +
        `${result.failed.length > 3 ? " …" : ""}`,
    );
  }
  new Notice(parts.join("\n"), result.failed?.length ? 0 : 10000);
}
