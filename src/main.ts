import { Plugin } from "obsidian";

/**
 * Bible Study Companion
 *
 * Phase 0: nur das Gerüst. Die Fachlogik entsteht in src/core/ und bleibt
 * dort bewusst frei von Obsidian-Importen, damit sie testbar ist —
 * siehe PLAN.md und src/__tests__/architecture.test.ts.
 */
export default class BibleStudyCompanionPlugin extends Plugin {
  override async onload(): Promise<void> {
    console.log("Bible Study Companion: geladen");
  }

  override onunload(): void {
    console.log("Bible Study Companion: entladen");
  }
}
