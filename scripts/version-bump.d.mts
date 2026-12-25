/** Types for `version-bump.mjs`, so the tests that import it are type-checked. */

/** The version after a bump; `kind` is `patch`, `minor`, `major` or an exact `X.Y.Z`. */
export function computeNewVersion(oldVersion: string, kind?: string): string;

/** Bumps `package.json`, `manifest.json`, `versions.json` and the README badge in `cwd`. */
export function bumpVersion(
  cwd?: string,
  kind?: string,
): Promise<{ oldVersion: string; newVersion: string }>;
