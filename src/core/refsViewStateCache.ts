export interface NoteRefsViewState {
  /**
   * Keys of heading lanes the user folded away. Lanes start open: a note's
   * sections are what the sidebar is for, and a click on each was a click too many.
   */
  collapsedLanes: string[];
  /** Map of laneKey -> refKeys that are currently expanded. */
  expandedRefs: Record<string, string[]>;
  /** The passage whose study pane is open, and the verse it shows. */
  focused?: { lane: string; ref: string; verse: number; chapter?: number } | null;
  /** Scroll position (in px) of the references sidebar container. */
  scrollTop: number;
  /** Timestamp of when this state was last recorded. */
  updatedAt?: number;
}

export class RefsViewStateCache {
  private readonly cache = new Map<string, NoteRefsViewState>();
  readonly maxEntries: number;

  constructor(maxEntries = 50) {
    this.maxEntries = Number.isFinite(maxEntries) ? Math.max(0, Math.floor(maxEntries)) : 50;
  }

  private key(path: string): string {
    return path.normalize("NFC");
  }

  /**
   * Retrieves the cached view state for a given file path, refreshing its LRU recency.
   */
  get(path: string): NoteRefsViewState | undefined {
    const k = this.key(path);
    const entry = this.cache.get(k);
    if (!entry) return undefined;

    // Refresh recency in insertion-order Map
    this.cache.delete(k);
    this.cache.set(k, entry);
    return entry;
  }

  /**
   * Stores view state for a file path, evicting the least-recently-used entry if capacity is exceeded.
   */
  set(path: string, state: NoteRefsViewState): void {
    if (this.maxEntries <= 0) return;
    const k = this.key(path);
    if (this.cache.has(k)) {
      this.cache.delete(k);
    } else if (this.cache.size >= this.maxEntries) {
      // Evict oldest entry (first item in insertion order)
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }

    this.cache.set(k, {
      ...state,
      updatedAt: Date.now(),
    });
  }

  /**
   * Removes cached state for a specific file path.
   */
  delete(path: string): boolean {
    return this.cache.delete(this.key(path));
  }

  /**
   * Transfers cached state when a note file is renamed.
   */
  rename(oldPath: string, newPath: string): void {
    const oldKey = this.key(oldPath);
    const newKey = this.key(newPath);
    const entry = this.cache.get(oldKey);
    if (entry) {
      this.cache.delete(oldKey);
      this.cache.set(newKey, entry);
    }
  }

  /**
   * Clears all cached states.
   */
  clear(): void {
    this.cache.clear();
  }

  /**
   * Current number of cached note states.
   */
  size(): number {
    return this.cache.size;
  }

  /**
   * Checks if state exists for a file path.
   */
  has(path: string): boolean {
    return this.cache.has(this.key(path));
  }

  /**
   * Prunes cached entries whose paths are not in the provided set of valid/open files.
   */
  prune(validPaths: Set<string>): void {
    const normalized = new Set<string>();
    for (const p of validPaths) normalized.add(this.key(p));
    for (const key of Array.from(this.cache.keys())) {
      if (!normalized.has(key)) {
        this.cache.delete(key);
      }
    }
  }
}
