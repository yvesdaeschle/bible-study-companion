import type { VaultVerseIndexer } from "../indexers/VaultVerseIndexer";
import type { MediaIndexManager } from "../indexers/MediaIndexManager";
import type { NoteReference } from "../core/noteReferenceList";
import { samePath } from "../core/pathResolver";
import { versesOf, type LastVerseOf } from "../core/refRange";

/**
 * The number beside a passage in „Bibelstellen in Notiz“: one count for
 * mentions elsewhere and attached media — with a label that names the parts.
 */
interface RefsCountSources {
  indexer?: VaultVerseIndexer;
  media?: MediaIndexManager;
  lastVerseOf: LastVerseOf;
  /** The note the sidebar is about: it mentions all its passages and counts for none. */
  ownPath(): string | undefined;
}

interface VaultCounts {
  mentions: number;
  media: number;
}

/** Mentions and media for the passage — the note itself left out; null while indexing. */
function vaultCounts(sources: RefsCountSources, ref: NoteReference): VaultCounts | null {
  const { indexer, media } = sources;
  if (indexer && !indexer.hasCompletedInitialBuild) return null;
  const own = sources.ownPath();
  const mentions = new Set<string>();
  let mediaCount = 0;
  for (const { chapter, verse } of versesOf(ref, sources.lastVerseOf)) {
    for (const mention of indexer?.mentionsFor(ref.book, chapter, verse) ?? []) {
      if (!samePath(mention.sourcePath, own)) mentions.add(`${mention.sourcePath}:${mention.mention.offset}`);
    }
    mediaCount += media?.forVerse(ref.book, chapter, verse).length ?? 0;
  }
  return { mentions: mentions.size, media: mediaCount };
}

/** What the badge shows and says: the number, and a label that names every part. */
export function describeCounts(vault: VaultCounts | null): { text: string; label: string; total: number } {
  const parts: string[] = [];
  if (vault) {
    if (vault.mentions) parts.push(`${vault.mentions} ${vault.mentions === 1 ? "Erwähnung" : "Erwähnungen"}`);
    if (vault.media) parts.push(`${vault.media} ${vault.media === 1 ? "Medium" : "Medien"}`);
  }
  const total = vault ? vault.mentions + vault.media : 0;
  return {
    text: total > 0 ? String(total) : "",
    label: parts.length ? parts.join(", ") : "Nichts weiter zu dieser Stelle",
    total,
  };
}

/** Fills count badges from the vault index. */
export class CountBadges {
  constructor(private readonly sources: RefsCountSources) {}

  update(badge: HTMLElement, ref: NoteReference): void {
    const shown = describeCounts(vaultCounts(this.sources, ref));
    badge.setText(shown.text);
    badge.toggleClass("is-empty", shown.total === 0);
    badge.setAttribute("aria-label", shown.label);
    if (shown.total > 0) badge.setAttribute("role", "img");
    else badge.removeAttribute("role");
    badge.setAttribute("title", shown.label);
  }
}
