import { mergeSettings } from "../../../src/core/settings";
import type { ViewServices } from "../../../src/views/services";

/**
 * The services a view takes, with inert defaults for the four every view needs,
 * so a test names only what it cares about.
 */
export function makeServices(overrides: Partial<ViewServices> = {}): ViewServices {
  return {
    settings: () => mergeSettings(undefined),
    indexer: { countFor: () => 0, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} } as any,
    media: { forVerse: () => [], resolve: () => null } as any,
    excludeFolder: async () => {},
    ...overrides,
  };
}
