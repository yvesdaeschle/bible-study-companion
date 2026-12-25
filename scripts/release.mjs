/**
 * One release in one command: checks, tests, version bump, build, commit,
 * tag, push and deploy — with the question asked once, before anything changes.
 *
 * Usage:
 *   node scripts/release.mjs [patch|minor|major|X.Y.Z] [options]
 *
 * Options:
 *   --vault <path>   Deploy into <path>/.obsidian/plugins/bible-study-companion
 *                    (default: the target of scripts/deploy.mjs)
 *   --no-deploy      Stop after the push
 *   --no-push        Stop after the commit and tag (no push, no deploy)
 *   --dry-run        Check repository state and print the plan; skip tests and changes
 *   --yes            Do not ask (for the day this runs unattended)
 *
 * The pushed tag `vX.Y.Z` starts the GitHub release workflow
 * (.github/workflows/release.yml).
 *
 * Nothing is changed before the confirmation. Without a terminal and without
 * --yes it refuses instead of guessing.
 *
 * Only changes to tracked files stop it; untracked files are neither a reason
 * to stop nor packed into the release commit, which holds just the files the
 * version bump writes. When the version files already name a version whose tag
 * is missing (a release that stopped after its bump), it tags that version
 * instead of bumping a second time.
 */
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { computeNewVersion } from "./version-bump.mjs";
import { checkReleaseVersion } from "./check-release-version.mjs";
import { NO_TARGET_HINT, resolveDeployTarget } from "./deploy-target.mjs";

const KINDS = /^(patch|minor|major|\d+\.\d+\.\d+)$/;

/** The files `scripts/version-bump.mjs` writes; the release commit holds these and nothing else. */
export const RELEASE_FILES = ["package.json", "manifest.json", "versions.json", "README.md"];

/**
 * The tracked files with uncommitted changes, from `git status --porcelain`.
 * Untracked files (`??`) do not belong to the release and are left out.
 */
export function dirtyTrackedFiles(porcelain) {
  return porcelain
    .split("\n")
    .filter((line) => line.length > 3 && !line.startsWith("??") && !line.startsWith("!!"))
    .map((line) => line.slice(3));
}

/**
 * What this release does. If the tag of the current version is missing, the
 * bump already happened (a release stopped half way): tag that version, do
 * not bump again. Otherwise bump by `kind`.
 */
export function planRelease({ current, kind, currentTagExists }) {
  if (!currentTagExists) {
    const explicit = /^\d+\.\d+\.\d+/.test(kind) ? kind : null;
    if (explicit && explicit !== current) {
      return {
        problem: `Version ${current} is in the files but not tagged yet; release it first (or tag it by hand) before ${explicit}.`,
      };
    }
    return { version: current, bump: false };
  }
  return { version: computeNewVersion(current, kind), bump: true };
}

/** Reads the command line into a plain options object. Throws on what it does not know. */
export function parseReleaseArgs(argv) {
  const options = { kind: "patch", vault: null, deploy: true, push: true, dryRun: false, yes: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--vault") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error("--vault needs a path");
      options.vault = value;
    } else if (arg === "--no-deploy") options.deploy = false;
    else if (arg === "--no-push") {
      options.push = false;
      options.deploy = false;
    } else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--yes") options.yes = true;
    else if (KINDS.test(arg)) options.kind = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

/** What is wrong with the repository for a release, as a list of sentences. Empty means fine. */
export function releaseProblems({ branch, dirtyFiles, behind, tag = null, tagExists = false }) {
  const problems = [];
  if (branch !== "main") problems.push(`Not on main (on "${branch}").`);
  if (dirtyFiles.length > 0) {
    problems.push(`Uncommitted changes: ${dirtyFiles.slice(0, 5).join(", ")}${dirtyFiles.length > 5 ? ", …" : ""}.`);
  }
  if (behind > 0) problems.push(`origin/main is ${behind} commit(s) ahead — pull first.`);
  if (tagExists) problems.push(`Tag ${tag} already exists.`);
  return problems;
}

/** Names the deploy target so a confirmation cannot be given for the wrong vault by accident. */
export function describeTarget(path) {
  const test = /testvault/i.test(path);
  return test ? `${path}  (test vault)` : `${path}  (REAL VAULT)`;
}

function run(cmd, args, { capture = false, raw = false } = {}) {
  // Captured commands keep their stderr to themselves (git fetch reports progress there).
  const result = spawnSync(cmd, args, { encoding: "utf8", stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit" });
  if (result.status !== 0) {
    const why = capture && result.stderr ? `: ${result.stderr.trim()}` : "";
    throw new Error(`${cmd} ${args.join(" ")} failed${result.status === null ? "" : ` (exit ${result.status})`}${why}`);
  }
  // `raw` keeps leading blanks: the first column of `git status --porcelain` is one.
  return capture ? (raw ? result.stdout : result.stdout.trim()) : "";
}

async function confirm(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${question} [j/N] `)).trim().toLowerCase();
    return answer === "j" || answer === "y" || answer === "ja" || answer === "yes";
  } finally {
    rl.close();
  }
}

async function main() {
  const options = parseReleaseArgs(process.argv.slice(2));

  const readJson = async (file) => JSON.parse(await readFile(resolve(file), "utf8"));
  const pkg = await readJson("package.json");

  run("git", ["fetch", "origin", "main", "--tags"], { capture: true });
  const tagExists = (name) => run("git", ["tag", "--list", name], { capture: true }) !== "";
  const plan = planRelease({ current: pkg.version, kind: options.kind, currentTagExists: tagExists(`v${pkg.version}`) });
  if (plan.problem) {
    console.error(`Release stopped:\n  - ${plan.problem}`);
    process.exit(1);
  }
  const next = plan.version;
  const tag = `v${next}`;
  const problems = releaseProblems({
    branch: run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { capture: true }),
    dirtyFiles: dirtyTrackedFiles(run("git", ["status", "--porcelain"], { capture: true, raw: true })),
    behind: Number(run("git", ["rev-list", "--count", "HEAD..origin/main"], { capture: true })),
    tag,
    tagExists: tagExists(tag),
  });
  if (!plan.bump) {
    // Tag only: the files must already agree on the version, as the release workflow will check.
    const check = checkReleaseVersion(tag, await readJson("manifest.json"), pkg, await readJson("versions.json"));
    problems.push(...check.problems);
  }
  if (problems.length) {
    console.error(`Release stopped:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    process.exit(1);
  }

  const target = options.deploy
    ? resolveDeployTarget(options.vault ? ["node", "deploy", "--vault", options.vault] : ["node", "deploy"])
    : null;
  if (options.deploy && !target) {
    console.error(`Release stopped: no vault to deploy to.\n${NO_TARGET_HINT}\nOr release with --no-deploy.`);
    process.exit(1);
  }
  const ahead = run("git", ["log", "--oneline", "origin/main..HEAD"], { capture: true });

  console.log(plan.bump ? `\nRelease ${pkg.version} -> ${next}` : `\nRelease ${next} (already bumped, tag missing: tag only)`);
  console.log(`  Commit: ${plan.bump ? RELEASE_FILES.join(", ") : "none"}`);
  console.log(`  Commits not yet on origin: ${ahead ? `\n${ahead.replace(/^/gm, "    ")}` : "none"}`);
  console.log(`  Tag:    ${tag}${options.push ? " (starts the GitHub release)" : " (local only)"}`);
  console.log(`  Push:   ${options.push ? "origin/main" : "no"}`);
  console.log(`  Deploy: ${target ? describeTarget(target) : "no"}\n`);

  if (options.dryRun) {
    console.log("Dry run — nothing changed.");
    return;
  }

  if (!options.yes) {
    if (!process.stdin.isTTY) {
      console.error("No terminal to ask on. Run it in a terminal, or pass --yes on purpose.");
      process.exit(1);
    }
    if (!(await confirm("Continue?"))) {
      console.log("Cancelled — nothing changed.");
      return;
    }
  }

  run("npx", ["vitest", "run"]);
  run("node", ["scripts/check-min-obsidian.mjs"]);
  // Alone on the machine: beside the parallel suite no clock means anything.
  run("npm", ["run", "test:perf"]);
  if (plan.bump) run("node", ["scripts/version-bump.mjs", options.kind]);
  run("npm", ["run", "build"]);
  if (plan.bump) {
    run("git", ["add", "--", ...RELEASE_FILES]);
    run("git", ["commit", "-m", `chore: version bump ${next}`, "--", ...RELEASE_FILES]);
  }
  run("git", ["tag", tag]);
  if (options.push) run("git", ["push", "origin", "HEAD", tag]);
  if (target) run("node", ["scripts/deploy.mjs", ...(options.vault ? ["--vault", options.vault] : [])]);
  console.log(`\nRelease ${next} done.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Release failed: ${error.message}`);
    process.exit(1);
  });
}
