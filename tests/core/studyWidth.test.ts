import { describe, it, expect } from "vitest";
import {
  clampStudyWidth,
  studyWidthAtPointer,
  STUDY_WIDTH_DEFAULT,
  STUDY_WIDTH_MAX,
  STUDY_WIDTH_MIN,
  TEXT_MIN_WIDTH,
} from "../../src/core/studyWidth";

describe("clampStudyWidth", () => {
  it("keeps a width inside the limits as it is", () => {
    expect(clampStudyWidth(400)).toBe(400);
  });

  it("does not go below the minimum", () => {
    expect(clampStudyWidth(50)).toBe(STUDY_WIDTH_MIN);
  });

  it("does not go above the maximum", () => {
    expect(clampStudyWidth(5000)).toBe(STUDY_WIDTH_MAX);
  });

  it("leaves the Bible text its room", () => {
    // 900 shared: the text keeps 280, the pane gets at most 620.
    expect(clampStudyWidth(700, 900)).toBe(900 - TEXT_MIN_WIDTH);
  });

  it("keeps the pane's minimum when the split is too narrow for both", () => {
    expect(clampStudyWidth(400, 500)).toBe(STUDY_WIDTH_MIN);
  });

  it("falls back to the default for nonsense", () => {
    expect(clampStudyWidth(Number.NaN)).toBe(STUDY_WIDTH_DEFAULT);
    expect(clampStudyWidth(Number.POSITIVE_INFINITY)).toBe(STUDY_WIDTH_DEFAULT);
  });

  it("returns whole pixels", () => {
    expect(clampStudyWidth(333.6)).toBe(334);
  });
});

describe("studyWidthAtPointer", () => {
  it("measures from the pointer to the split's right edge", () => {
    // Split from 100 to 1300; pointer at 900 → pane 400 wide.
    expect(studyWidthAtPointer(900, 1300, 1200)).toBe(400);
  });

  it("gets wider as the edge moves left", () => {
    expect(studyWidthAtPointer(800, 1300, 1200)).toBeGreaterThan(studyWidthAtPointer(900, 1300, 1200));
  });

  it("stops at the limits while dragging", () => {
    expect(studyWidthAtPointer(1290, 1300, 1200)).toBe(STUDY_WIDTH_MIN);
    expect(studyWidthAtPointer(0, 1300, 1200)).toBe(STUDY_WIDTH_MAX);
  });
});
