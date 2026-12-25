import { joinStyles } from "../../../scripts/styles.mjs";

/** The plugin's stylesheet as the build writes it (src/styles/*.css joined). */
export function readStyles(): string {
  return joinStyles();
}
