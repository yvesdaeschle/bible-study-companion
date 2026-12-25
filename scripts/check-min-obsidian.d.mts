export const ALLOWED: { match: RegExp; why: string }[];
/** The error lines of a `tsc` run that no entry of `allowed` explains. */
export function unexpectedErrors(output: string, allowed?: { match: RegExp; why: string }[]): string[];
