import { BIBLE_BOOKS } from "../data/bibleBooks";

/**
 * Where in a vault the Bible lies, when it is not where the settings say.
 *
 * A Bible folder holds one folder per book, named as `BIBLE_BOOKS` names them
 * ("01 1. Mose" … "66 Offenbarung"). A folder that holds the first and the last
 * of them is taken for one. Folder names are compared in NFC: on macOS the file
 * system hands them out decomposed.
 *
 * Returns the candidates shortest path first, so a copy nested in a backup comes
 * after the folder the reader means.
 */
export function findBibleFolders(folderPaths: readonly string[]): string[] {
  const first = BIBLE_BOOKS[0].folder.normalize("NFC");
  const last = BIBLE_BOOKS[BIBLE_BOOKS.length - 1].folder.normalize("NFC");
  const withFirst = new Set<string>();
  const withLast = new Set<string>();
  for (const raw of folderPaths) {
    const path = raw.normalize("NFC");
    const slash = path.lastIndexOf("/");
    const name = path.slice(slash + 1);
    const parent = slash < 0 ? "" : path.slice(0, slash);
    if (name === first) withFirst.add(parent);
    if (name === last) withLast.add(parent);
  }
  return [...withFirst]
    .filter((parent) => parent !== "" && withLast.has(parent))
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
}
