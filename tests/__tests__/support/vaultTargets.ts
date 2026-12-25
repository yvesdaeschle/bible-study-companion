import { afterAll } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSyntheticVault, type SyntheticVaultInfo } from "./syntheticVault";

/**
 * The vaults the vault suites run against.
 *
 * Always the synthetic one: it is written into a temporary folder for the run,
 * needs nothing on the machine and runs in CI. A real vault is a second target
 * only when the user names one on purpose with `VAULT_PATH`. Nothing reads a
 * vault by default, and nothing under `tests/` spells the path of the user's.
 *
 * What differs between the two is what the real files contain by accident: how
 * many superscriptions there are, how many verses. Those expectations travel
 * with the target.
 */

export interface VaultTarget {
  name: "synthetic" | "real";
  /** The vault's root folder. */
  root: string;
  /** The Bible folder inside the vault, as the plugin's settings name it. */
  bibleFolder: string;
  /** Is this the user's own vault? Text-specific assertions run only there. */
  real: boolean;
  /** A vault with this many verses or fewer is not the whole Bible. */
  minVerses: number;
  superscriptions: { total: number; perBook: Record<string, number> };
}

/**
 * The figures the user's own vault is known to have: 118 superscriptions, all in
 * Psalm. Until the Hebrew stanza headings got their own form (`##### א (Aleph)`),
 * six chapters carried the first one as a superscription — Klagelieder 1–4,
 * Psalm 10 and Psalm 119 — and the count was 124.
 */
const REAL_FIGURES = {
  minVerses: 31000,
  superscriptions: { total: 118, perBook: { Psalm: 118 } },
} as const;

const DEFAULT_BIBLE_FOLDER = "_System/Bibel";

/**
 * The Bible folder the plugin uses in a vault: `bibleFolder` from its
 * `data.json`, or the default when there is no readable setting. A test vault
 * may keep the Bible elsewhere (the one on this machine has `Resources/Bibel`).
 */
export function pluginBibleFolder(vault: string): string | undefined {
  try {
    const data = JSON.parse(
      readFileSync(join(vault, ".obsidian/plugins/bible-study-companion/data.json"), "utf8"),
    ) as { bibleFolder?: unknown };
    return typeof data.bibleFolder === "string" && data.bibleFolder.trim() ? data.bibleFolder.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** The targets for a given synthetic vault and environment. Pure apart from the `exists` and settings checks. */
export function assembleTargets(
  synthetic: Pick<SyntheticVaultInfo, "root" | "verseCount" | "superscriptions">,
  env: Record<string, string | undefined>,
  exists: (path: string) => boolean = existsSync,
  settingFor: (vault: string) => string | undefined = pluginBibleFolder,
): VaultTarget[] {
  const perBook: Record<string, number> = {};
  for (const { book } of synthetic.superscriptions) perBook[book] = (perBook[book] ?? 0) + 1;

  const targets: VaultTarget[] = [
    {
      name: "synthetic",
      root: synthetic.root,
      bibleFolder: DEFAULT_BIBLE_FOLDER,
      real: false,
      // The tests ask for *more* than this many verses.
      minVerses: synthetic.verseCount - 1,
      superscriptions: { total: synthetic.superscriptions.length, perBook },
    },
  ];

  const named = env.VAULT_PATH;
  if (named) {
    // Named on purpose, so a wrong path is an error, not a silent skip.
    const bibleFolder = (env.BIBLE_FOLDER || settingFor(named) || DEFAULT_BIBLE_FOLDER).replace(/\/+$/, "");
    if (!exists(join(named, bibleFolder))) {
      throw new Error(`VAULT_PATH is set to "${named}", but it has no ${bibleFolder} folder.`);
    }
    targets.push({
      name: "real",
      root: named,
      bibleFolder,
      real: true,
      minVerses: REAL_FIGURES.minVerses,
      superscriptions: { total: REAL_FIGURES.superscriptions.total, perBook: { ...REAL_FIGURES.superscriptions.perBook } },
    });
  }
  return targets;
}

/**
 * Builds the synthetic vault and returns the targets. Call it while a test
 * file is being collected: it registers the clean-up for that file.
 */
export function vaultTargets(): VaultTarget[] {
  const root = mkdtempSync(join(tmpdir(), "bsc-vault-"));
  const info = buildSyntheticVault(root);
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  return assembleTargets(info, process.env);
}
