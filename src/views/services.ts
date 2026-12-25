import type { BibleStudySettings } from "../core/settings";
import type { NoteReference } from "../core/noteReferenceList";
import type { MediaIndexManager } from "../indexers/MediaIndexManager";
import type { VaultVerseIndexer } from "../indexers/VaultVerseIndexer";
import type { RefsViewStateCache } from "../core/refsViewStateCache";

/**
 * What the plugin hands its views.
 *
 * One object instead of a growing row of positional parameters: a view names the
 * fields it uses, and a new service is added here and in `main.ts`, not in every
 * constructor. The plugin builds it once; the views share it.
 */
export interface ViewServices {
  settings: () => BibleStudySettings;
  indexer: VaultVerseIndexer;
  media: MediaIndexManager;
  /** Excludes a folder from the mention search. */
  excludeFolder: (folder: string) => Promise<void>;
  /** Ignores a folder from the archive overflow hint banner. */
  ignoreArchiveFolder?: (folder: string) => Promise<void>;
  /** Writes the settings — the dragged width of the study pane lives there. */
  persistSettings?: () => Promise<void>;
  /** Shows a reference in the Bible view. */
  showRef?: (ref: NoteReference) => void | Promise<void>;
  /** Shared view-state cache for the Bible references sidebar across file navigation and lifecycles. */
  refsStateCache?: RefsViewStateCache;
}
