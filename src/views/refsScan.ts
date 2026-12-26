import { MarkdownView, type App, type TFile } from "obsidian";
import type { Mention } from "../core/mentionScanner";
import { groupMentionsByLane, type HeadingEntry, type Lane } from "../core/mentionLanes";

/**
 * What „Bibelstellen in Notiz“ reads of the active note: its text and its
 * sections. Taken out of `BibleRefsSidebarView.rescan` (C3).
 */

/**
 * The note's text, as fresh as there is: the active editor's buffer, then any
 * open editor on it, then the vault's cache, then the file. `found` rather than
 * a falsy check, so an empty note does not fall through to needless reads.
 */
export async function readNoteText(app: App, file: TFile): Promise<string> {
  const activeView = app.workspace?.getActiveViewOfType?.(MarkdownView);
  if (activeView && activeView.file?.path === file.path && activeView.editor) {
    return activeView.editor.getValue();
  }
  for (const leaf of app.workspace?.getLeavesOfType?.("markdown") ?? []) {
    if (leaf.view instanceof MarkdownView && leaf.view.file?.path === file.path && leaf.view.editor) {
      return leaf.view.editor.getValue();
    }
  }
  try {
    return await app.vault.cachedRead(file);
  } catch {
    // Falls through to a plain read.
  }
  if (app.vault.read) {
    try {
      return await app.vault.read(file);
    } catch (error) {
      console.warn(`[Bible Study Companion] Could not read note ${file.path}:`, error);
      return "";
    }
  }
  return "";
}

/** The note's references grouped by its H2 and H3 sections, from Obsidian's metadata cache. */
/** The note's headings as the metadata cache knows them, as one comparable string. */
export function headingsKey(app: App, file: TFile): string {
  const fileCache = typeof app.metadataCache?.getFileCache === "function" ? app.metadataCache.getFileCache(file) : null;
  return (fileCache?.headings ?? []).map((h) => `${h.level}:${h.position.start.line}:${h.heading}`).join("\n");
}

export function lanesOf(app: App, file: TFile, mentions: Mention[]): Lane[] {
  const fileCache = typeof app.metadataCache?.getFileCache === "function" ? app.metadataCache.getFileCache(file) : null;
  const headings: HeadingEntry[] = [];
  let leadTitle: string | undefined;
  for (const h of fileCache?.headings ?? []) {
    if (h.level === 2 || h.level === 3) {
      headings.push({ text: h.heading, level: h.level, line: h.position.start.line + 1 });
    } else if (h.level === 1 && headings.length === 0) {
      // „# Studium“ above the first section: the references under it belong to it,
      // not to „(ohne Abschnitt)“.
      leadTitle = h.heading;
    }
  }
  return groupMentionsByLane(mentions, headings, leadTitle);
}
