import { Notice } from "obsidian";

/**
 * Keeps a notice on screen while a long vault pass runs, and removes it when
 * the pass ends — also when it throws. Without it a scan over thousands of
 * files looks like nothing happened.
 */
export async function withProgressNotice<T>(message: string, work: () => Promise<T>): Promise<T> {
  const notice = new Notice(message, 0);
  try {
    return await work();
  } finally {
    notice.hide();
  }
}
