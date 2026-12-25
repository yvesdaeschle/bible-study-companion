import { describe, it, expect } from "vitest";
import {
  VIEW_NAMES,
  TAB_LABELS,
  studyTabLabel,
  studyBadgeLabel,
  COMMAND_NAMES,
} from "../../src/core/uiNames";

describe("view names", () => {
  it("has three views under one name each", () => {
    expect(VIEW_NAMES).toEqual({
      reader: "Bibel",
      study: "Persönliches Studium",
      refs: "Bibelstellen in Notiz",
    });
  });
});

describe("the narrow reader's tabs", () => {
  it("labels text and study by their content, with the study name shortened to fit", () => {
    expect(TAB_LABELS).toEqual({ text: "Text", study: "Studium" });
  });

  it("names the verse once one is active", () => {
    expect(studyTabLabel(null)).toBe("Studium");
    expect(studyTabLabel(14)).toBe("Vers 14");
  });
});

describe("command names", () => {
  it("are exactly the ones meant for users, under the ids they always had", () => {
    expect(COMMAND_NAMES).toEqual({
      "open-bible": "Bibel öffnen",
      "open-study": "Persönliches Studium öffnen",
      "open-bible-refs-sidebar": "Bibelstellen in Notiz anzeigen",
      "quick-insert": "Bibelstelle suchen / einfügen",
      "open-bible-at-selection": "Markierte Bibelstelle in der Bibel öffnen",
      "add-pipes-active-note": "Bibelstellen-Links mit Kurznamen versehen (aktive Notiz)",
      "add-pipes-vault": "Bibelstellen-Links mit Kurznamen versehen (ganzer Vault)",
      "convert-mentions-active-note": "Bibelstellen in Wiki-Links umwandeln (aktive Notiz)",
      "convert-mentions-vault": "Bibelstellen in Wiki-Links umwandeln (ganzer Vault)",
    });
  });

  it("use no jargon and none of the retired names", () => {
    for (const name of Object.values(COMMAND_NAMES)) {
      expect(name).not.toMatch(/Pipe|Blatt|Studienbereich/);
    }
  });
});

describe("study badge label", () => {
  it("names the mention count", () => {
    expect(studyBadgeLabel(1)).toBe("1 Erwähnung anzeigen");
    expect(studyBadgeLabel(3)).toBe("3 Erwähnungen anzeigen");
  });
});
