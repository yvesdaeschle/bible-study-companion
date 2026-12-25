export interface ReleaseOptions {
  kind: string;
  vault: string | null;
  deploy: boolean;
  push: boolean;
  dryRun: boolean;
  yes: boolean;
}
export function parseReleaseArgs(argv: string[]): ReleaseOptions;
export function releaseProblems(state: {
  branch: string;
  dirtyFiles: string[];
  behind: number;
  tag?: string | null;
  tagExists?: boolean;
}): string[];
export function describeTarget(path: string): string;
export const RELEASE_FILES: string[];
export function dirtyTrackedFiles(porcelain: string): string[];
export function planRelease(state: {
  current: string;
  kind: string;
  currentTagExists: boolean;
}): { version: string; bump: boolean; problem?: undefined } | { problem: string; version?: undefined; bump?: undefined };
