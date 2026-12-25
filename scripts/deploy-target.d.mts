export const PLUGIN_ID: string;
export const DEPLOY_TARGET_FILE: string;
export const NO_TARGET_HINT: string;
/** The vault path in a `.deploy-target` file, or null. */
export function readDeployTargetFile(path?: string): string | null;
/** The plugin folder a deploy writes to: `--vault <path>`, `OBSIDIAN_PLUGIN_DIR`, `.deploy-target` — or null. */
export function resolveDeployTarget(
  argv?: string[],
  env?: Record<string, string | undefined>,
  readLocal?: () => string | null,
): string | null;
