/** Types for `check-release-version.mjs`, so the test that imports it is type-checked. */

export interface ReleaseCheck {
  ok: boolean;
  /** One sentence per mismatch; empty when `ok`. */
  problems: string[];
}

export function checkReleaseVersion(
  tag: string,
  manifest: { version: string; minAppVersion: string },
  packageJson: { version: string },
  versions: Record<string, string>,
): ReleaseCheck;
