import { describe, it, expect } from "vitest";
import { RefsViewStateCache, type NoteRefsViewState } from "../../src/core/refsViewStateCache";

describe("RefsViewStateCache", () => {
  it("stores and retrieves view state for a file path", () => {
    const cache = new RefsViewStateCache(10);
    const state: NoteRefsViewState = {
      collapsedLanes: ["Section 1", "Section 2"],
      expandedRefs: { "Section 1": ["1:1:1:1"] },
      focused: { lane: "Section 1", ref: "1:1:1:1", verse: 1 },
      scrollTop: 145,
    };

    cache.set("Notes/A.md", state);

    expect(cache.has("Notes/A.md")).toBe(true);
    expect(cache.has("Notes/B.md")).toBe(false);
    expect(cache.size()).toBe(1);

    const retrieved = cache.get("Notes/A.md");
    expect(retrieved).toBeDefined();
    expect(retrieved?.collapsedLanes).toEqual(["Section 1", "Section 2"]);
    expect(retrieved?.expandedRefs).toEqual({ "Section 1": ["1:1:1:1"] });
    expect(retrieved?.focused).toEqual({ lane: "Section 1", ref: "1:1:1:1", verse: 1 });
    expect(retrieved?.scrollTop).toBe(145);
    expect(retrieved?.updatedAt).toBeGreaterThan(0);
  });

  it("evicts the least-recently used entry when capacity is exceeded (memory leak prevention)", () => {
    const cache = new RefsViewStateCache(3);

    cache.set("file1.md", { collapsedLanes: [], expandedRefs: {}, scrollTop: 10 });
    cache.set("file2.md", { collapsedLanes: [], expandedRefs: {}, scrollTop: 20 });
    cache.set("file3.md", { collapsedLanes: [], expandedRefs: {}, scrollTop: 30 });

    expect(cache.size()).toBe(3);

    // Access file1 to make it recently used: order is now file2, file3, file1
    cache.get("file1.md");

    // Add file4: file2 is the oldest and should be evicted
    cache.set("file4.md", { collapsedLanes: [], expandedRefs: {}, scrollTop: 40 });

    expect(cache.size()).toBe(3);
    expect(cache.has("file2.md")).toBe(false);
    expect(cache.has("file1.md")).toBe(true);
    expect(cache.has("file3.md")).toBe(true);
    expect(cache.has("file4.md")).toBe(true);
  });

  it("handles renaming of files without losing state", () => {
    const cache = new RefsViewStateCache(5);
    cache.set("old/path.md", {
      collapsedLanes: ["L1"],
      expandedRefs: { L1: ["ref1"] },
      scrollTop: 50,
    });

    cache.rename("old/path.md", "new/path.md");

    expect(cache.has("old/path.md")).toBe(false);
    expect(cache.has("new/path.md")).toBe(true);
    expect(cache.get("new/path.md")?.collapsedLanes).toEqual(["L1"]);
    expect(cache.get("new/path.md")?.scrollTop).toBe(50);
  });

  it("handles deletion of files", () => {
    const cache = new RefsViewStateCache(5);
    cache.set("file.md", { collapsedLanes: [], expandedRefs: {}, scrollTop: 0 });

    expect(cache.delete("file.md")).toBe(true);
    expect(cache.delete("file.md")).toBe(false);
    expect(cache.has("file.md")).toBe(false);
    expect(cache.size()).toBe(0);
  });

  it("clears all entries", () => {
    const cache = new RefsViewStateCache(5);
    cache.set("f1.md", { collapsedLanes: [], expandedRefs: {}, scrollTop: 0 });
    cache.set("f2.md", { collapsedLanes: [], expandedRefs: {}, scrollTop: 0 });

    cache.clear();
    expect(cache.size()).toBe(0);
    expect(cache.get("f1.md")).toBeUndefined();
  });

  it("prunes entries that are not in valid paths set", () => {
    const cache = new RefsViewStateCache(5);
    cache.set("keep1.md", { collapsedLanes: [], expandedRefs: {}, scrollTop: 0 });
    cache.set("keep2.md", { collapsedLanes: [], expandedRefs: {}, scrollTop: 0 });
    cache.set("drop.md", { collapsedLanes: [], expandedRefs: {}, scrollTop: 0 });

    cache.prune(new Set(["keep1.md", "keep2.md"]));

    expect(cache.has("drop.md")).toBe(false);
    expect(cache.has("keep1.md")).toBe(true);
    expect(cache.has("keep2.md")).toBe(true);
    expect(cache.size()).toBe(2);
  });
});
