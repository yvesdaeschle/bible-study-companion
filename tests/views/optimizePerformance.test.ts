import { describe, it, expect } from "vitest";
import { Component } from "obsidian";
import { MentionList } from "../../src/views/studyMentions";
import { El } from "../__tests__/support/fakedom";

function allWithClass(el: El, cls: string): El[] {
  const hit = el.cls.split(/\s+/).includes(cls) ? [el] : [];
  return [...hit, ...el.children.flatMap((child) => allWithClass(child, cls))];
}

describe("Performance optimizations", () => {
  describe("MentionList progressive rendering", () => {
    it("draws the rest a page of 30 at a time, not all at once (critique 4.6)", async () => {
      const app: any = { workspace: { getActiveViewOfType: () => null }, vault: { cachedRead: () => Promise.resolve("content") } };
      const list = new MentionList(app, async () => {});
      const parent = new El("div");
      const mentions: any[] = Array.from({ length: 75 }, (_, i) => ({
        file: { path: `Notes/n${i}.md`, basename: `n${i}` },
        mention: { line: i + 1, matchText: "1Mo 1:1" },
        snippet: { text: `Erfunden ${i}`, matchStart: 0, matchEnd: 7, truncatedBefore: false, truncatedAfter: false },
      }));
      await list.draw(parent as any, new Component(), mentions);
      let more = allWithClass(parent, "bsc-more-mentions")[0];
      expect(more?.textContent).toContain("Weitere 30 von 45 Erwähnungen anzeigen");
      await (more.onclick as any)();
      expect(allWithClass(parent, "bsc-mention-card").length).toBe(60);
      more = allWithClass(parent, "bsc-more-mentions")[0];
      expect(more?.textContent).toContain("Weitere 15 Erwähnungen anzeigen");
    });

    it("renders up to 30 mentions initially and provides a show-more button for overflow", async () => {
      const app: any = {
        workspace: { getActiveViewOfType: () => null },
        vault: { cachedRead: () => Promise.resolve("content") },
      };
      const list = new MentionList(app, async () => {});
      const parent = new El("div");
      const host = new Component();

      // Create 35 dummy mentions
      const dummyMentions: any[] = Array.from({ length: 35 }, (_, i) => ({
        file: { path: `Notes/note${i}.md`, basename: `note${i}` },
        mention: { line: i + 1, matchText: "1Mo 1:1" },
        snippet: {
          text: `Sample quote for line ${i + 1}`,
          matchStart: 0,
          matchEnd: 7,
          truncatedBefore: false,
          truncatedAfter: false,
        },
      }));

      await list.draw(parent as any, host, dummyMentions);

      const cards = allWithClass(parent, "bsc-mention-card");
      expect(cards.length).toBe(30);

      // Verify the "more" button exists with remaining count
      const moreBtn = allWithClass(parent, "bsc-more-mentions")[0];
      expect(moreBtn).toBeDefined();
      expect(moreBtn?.textContent).toContain("Weitere 5 Erwähnungen anzeigen");

      // Click to load remaining
      if (moreBtn && typeof moreBtn.onclick === "function") {
        await (moreBtn.onclick as any)();
      }

      const allCards = allWithClass(parent, "bsc-mention-card");
      expect(allCards.length).toBe(35);
    });
  });
});
