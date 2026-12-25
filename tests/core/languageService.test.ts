import { describe, it, expect } from "vitest";
import {
  LANGUAGES,
  activeLanguages,
  DEFAULT_LANGUAGE,
} from "../../src/core/languageService";

describe("language table", () => {
  it("lists every language with a display label", () => {
    for (const [code, config] of Object.entries(LANGUAGES)) {
      expect(config.label, code).toBeTruthy();
      expect(typeof config.active, code).toBe("boolean");
    }
  });
});

describe("activeLanguages", () => {
  it("names exactly the languages currently supported", () => {
    expect(activeLanguages()).toEqual(["de"]);
  });

  it("always includes the default language", () => {
    expect(activeLanguages()).toContain(DEFAULT_LANGUAGE);
  });

  it("keeps further entries open for later", () => {
    expect(Object.keys(LANGUAGES).sort()).toEqual(["de", "en", "es", "fr"]);
  });
});
