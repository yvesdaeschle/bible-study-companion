import { describe, it, expect } from "vitest";
import { COMMAND_NAMES, SECTION_NAMES, TAB_LABELS, VIEW_NAMES } from "../../src/core/uiNames";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Project conventions that are checked by reading files, not by running code.
 * Each block says what it guards and why.
 */

/** Every file under `dir` whose name ends in `suffix`, recursively. */
function filesUnder(dir: string, suffix = ".ts"): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path, suffix);
    return path.endsWith(suffix) ? [path] : [];
  });
}

/** Source with comments removed, string literals kept. */
function withoutComments(source: string): string {
  let out = "";
  let i = 0;
  let quote: string | null = null;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (quote) {
      out += c;
      if (c === "\\") {
        out += next ?? "";
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i++;
    } else if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 2;
    } else if (c === "/" && next === "/") {
      const end = source.indexOf("\n", i);
      i = end < 0 ? source.length : end;
    } else {
      if (c === '"' || c === "'" || c === "`") quote = c;
      out += c;
      i++;
    }
  }
  return out;
}

/**
 * No test names the real vault's path.
 *
 * Four suites used to read `process.env.VAULT_PATH ?? "<the real vault>"`, so a
 * plain `npm test` opened the user's notes on every run. A test that wants a
 * real vault gets it through `VAULT_PATH`, set on purpose; nothing under
 * `tests/` spells the path. It is assembled here so this file does not contain
 * it either.
 */
describe("tests do not name the real vault", () => {
  const REAL_VAULT = ["", "Users", "yves", "Documents", "Notes"].join("/");

  it("contain the real vault's path in no file", () => {
    const offenders = filesUnder("tests").filter((f) => readFileSync(f, "utf8").includes(REAL_VAULT));
    expect(offenders).toEqual([]);
  });
});

/** The Bible's EPUB, any `.jwpub` and the JW Library backups stay on this computer. */
describe("local-only data", () => {
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL ?? "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
      },
    });

  it.each([
    "files/nwt_X.epub",
    "anywhere/book.epub",
    "anywhere/book.jwpub",
    "anywhere/UserdataBackup_x.jwlibrary",
  ])("ignores %s", (path) => {
    expect(() => git("check-ignore", "-q", path)).not.toThrow();
  });

  it("tracks no Bible source or backup file", () => {
    const tracked = git("ls-files").split("\n");
    const offenders = tracked.filter((f) => /\.(epub|jwpub|jwlibrary)$/.test(f));
    expect(offenders).toEqual([]);
  });
});

/**
 * The build checks the tests' types too. `tsconfig.json` covers only `src/`
 * (it is what esbuild bundles); `tsconfig.test.json` adds `tests/`, and
 * `npm run build` runs both. Without this, a test could drift away from the
 * signature it tests and Vitest, which transpiles without checking, would say
 * nothing.
 */
describe("type check of the tests", () => {
  it("has a config that covers tests and sources", () => {
    expect(existsSync("tsconfig.test.json")).toBe(true);
    const config = JSON.parse(readFileSync("tsconfig.test.json", "utf8"));
    expect(config.include).toEqual(expect.arrayContaining(["src/**/*.ts", "tests/**/*.ts"]));
  });

  it("runs it as part of the build", () => {
    const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;
    expect(scripts.typecheck).toContain("tsconfig.test.json");
    expect(scripts.build).toContain("tsconfig.test.json");
  });

  it("does not list script files in the main config, where nothing checks them", () => {
    expect(readFileSync("tsconfig.json", "utf8")).not.toContain("scripts/**/*.mjs");
  });
});

/**
 * The first thing a new Mac shows after `npm ci` (README, „So fängst du an“) is
 * the setup's own German output. A postinstall message in between listed English
 * commands the README never mentions, among them one that pushes.
 */
describe("installing the packages", () => {
  it("prints nothing of its own", () => {
    const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;
    expect(scripts.postinstall).toBeUndefined();
  });
});

/**
 * Open and closed are classes, and the stylesheet hides. A view that sets
 * `style.display` by hand duplicates what the classes already say, and the
 * stylesheet cannot hide what has no class.
 */
describe("the views", () => {
  it("assign no inline display", () => {
    const hits: string[] = [];
    for (const path of filesUnder("src/views")) {
      readFileSync(path, "utf8")
        .split("\n")
        .forEach((line, index) => {
          if (/\.style\.display\b/.test(line)) hits.push(`${path}:${index + 1}`);
        });
    }
    expect(hits).toEqual([]);
  });
});

/**
 * A section's caption is written once, in `SECTION_NAMES` (core/uiNames.ts).
 * A view that passes a string literal to `section(` has a second copy of it.
 * A caption chosen at run time (a variable) is fine.
 */
describe("section captions", () => {
  it("are not written out in a view", () => {
    const offenders: string[] = [];
    for (const path of filesUnder("src/views")) {
      const text = readFileSync(path, "utf8");
      for (const m of text.matchAll(/\bsection\(\s*[^,()]+,\s*(["'`])/g)) {
        offenders.push(`${path}:${text.slice(0, m.index).split("\n").length}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

/**
 * What was retired stays retired. The study pane once had four names because
 * every place spelled its own. The names now live in `src/core/uiNames.ts`;
 * this fails if an old one is written into a string again. Comments are exempt:
 * history in a comment is not interface.
 */
describe("the interface's vocabulary", () => {
  const RETIRED = [/Studienbereich/, /\bBlatt\b/, /Pipe-Alias/, /Bibelstellen der aktiven Notiz/, /In aktiver Notiz/];
  const files = filesUnder("src");

  it("finds the source files it is meant to scan", () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it("uses no retired name in any string of the plugin", () => {
    const hits: string[] = [];
    for (const file of files) {
      const code = withoutComments(readFileSync(file, "utf8"));
      for (const pattern of RETIRED) if (pattern.test(code)) hits.push(`${file}: ${pattern}`);
    }
    expect(hits).toEqual([]);
  });

  it("finds every view, section, tab and command name in the README", () => {
    // What the README tells to click has to be what the plugin shows.
    const readme = readFileSync("README.md", "utf8");
    const names = [VIEW_NAMES, SECTION_NAMES, TAB_LABELS, COMMAND_NAMES].flatMap((group) => Object.values(group) as string[]);
    expect(names.length).toBeGreaterThan(10);
    expect(names.filter((name) => !readme.includes(name))).toEqual([]);
  });

  it("writes every notice in German", () => {
    // The literal text of each `new Notice(…)` and `failureNotice(…)`; English that
    // reaches the reader comes in as a reason and is translated by errorReason.
    const ENGLISH = /\b(the|failed|error|could|please|cannot|not found|unable|invalid|saved|loading)\b/i;
    const notices: string[] = [];
    for (const file of files) {
      const code = withoutComments(readFileSync(file, "utf8"));
      for (const match of code.matchAll(/(?:new Notice|failureNotice)\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*)\1/g)) {
        notices.push(`${file}: ${match[2].replace(/\$\{[^}]*\}/g, "")}`);
      }
    }
    expect(notices.length).toBeGreaterThan(30);
    expect(notices.filter((text) => ENGLISH.test(text.slice(text.indexOf(": ") + 2)))).toEqual([]);
  });

  it("keeps a failure notice until it is clicked (E21)", () => {
    // A failure says „konnte nicht“, „wurde nicht geändert“, „Nichts geändert“ …;
    // such a notice is given 0, as failureNotice does. Success keeps its timeout.
    const FAILURE = /konnte nicht|nicht gelesen|Nicht gespeichert|nicht geändert|Nichts geändert|ließen sich nicht|liegt nicht im Vault|kein bekanntes|Nichts wurde|nichts verknüpft|Nicht gespeicherter Entwurf/;
    const timed: string[] = [];
    for (const file of files) {
      const code = withoutComments(readFileSync(file, "utf8"));
      for (const match of code.matchAll(/new Notice\(([\s\S]*?)\);\s*\n/g)) {
        const call = match[1];
        if (FAILURE.test(call) && !/,\s*0\s*,?\s*$/.test(call)) timed.push(`${file}: ${call.trim().slice(0, 60)}`);
      }
    }
    expect(timed).toEqual([]);
  });

  it("names no source file or repository folder on the settings page", () => {
    const code = withoutComments(readFileSync("src/settings/SettingsTab.ts", "utf8"));
    const strings = [...code.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
    for (const text of strings) expect(text).not.toMatch(/src\/|scripts\/|\.ts\b/);
  });

  it("contains no third-party trademark, translation, or personal path references", () => {
    // Assembled dynamically so this guard itself does not trigger the check.
    const forbidden = [
      ["jw", "\\.org"].join(""),
      ["jw", "library"].join(""),
      ["jw", "pub"].join(""),
      ["wol", "\\."].join(""),
      ["nwt", "sty"].join(""),
      ["wt", "locale"].join(""),
      ["neue", "[\\s-]*welt"].join(""),
      ["new", "\\s+world"].join(""),
      ["watch", "tower"].join(""),
      ["wach", "turm"].join(""),
      ["\\b", "nwt", "\\b"].join(""),
      ["\\b", "nwü", "\\b"].join(""),
      ["studien", "bibel"].join(""),
      ["", "Users", "yves"].join("/"),
    ];
    const pattern = new RegExp(forbidden.join("|"), "i");
    const targets = [
      ...filesUnder("src"),
      ...filesUnder("src", ".css"),
      ...filesUnder("scripts", ".mjs"),
      ...filesUnder("docs", ".md"),
      "README.md",
      "DESIGN.md",
      "manifest.json",
      "package.json",
      "versions.json",
    ];
    const offenders = targets.filter((f) => pattern.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
