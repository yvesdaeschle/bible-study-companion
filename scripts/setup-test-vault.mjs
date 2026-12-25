/**
 * Sets up the test vault.
 *
 * Meant for trying out what tests cannot prove: whether the menu fits at the
 * screen edge, whether a swipe hits what it should.
 *
 * The most important lines of this file are the guard below. The real vault
 * lives under ~/Documents/Notes and holds 1252 Bible files and years of notes.
 * This tool writes, deletes and creates symlinks — it must never accept the
 * real vault as its target. It reads from it, and writes only into the test vault.
 *
 *   node scripts/setup-test-vault.mjs
 *   node scripts/setup-test-vault.mjs --vault /path --source /path --force
 */
import { mkdir, cp, writeFile, readFile, symlink, lstat, readlink, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function argument(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const force = process.argv.includes("--force");
const vaultArg = argument("vault", "");
const sourceArg = argument("source", "");
if (!vaultArg || !sourceArg) {
  console.error("Usage: node scripts/setup-test-vault.mjs --vault <target> --source <source> [--force]");
  process.exit(1);
}
const VAULT = resolve(vaultArg);
const SOURCE = resolve(sourceArg);

// ---------------------------------------------------------------- The guard

/** Is `path` inside `folder`, or the folder itself? */
function isInside(path, folder) {
  return path === folder || path.startsWith(`${folder}/`);
}

if (isInside(VAULT, SOURCE) || isInside(SOURCE, VAULT)) {
  console.error("Aborted — target and source must not overlap.");
  console.error(`  Target: ${VAULT}`);
  console.error(`  Source: ${SOURCE}`);
  console.error("\nThis tool writes and deletes in the target. The real vault");
  console.error("is only ever read.");
  process.exit(1);
}
if (!existsSync(SOURCE)) {
  console.error(`Aborted — the source does not exist: ${SOURCE}`);
  process.exit(1);
}

// ------------------------------------------------------------ What is copied

/*
 * The whole Bible by default.
 *
 * The vault tests do not check against invented examples but against the
 * vault: all 1189 chapters must resolve and every verse must parse. With a
 * handful of chapters they do not run — and then they run against the real
 * vault or not at all.
 *
 * 7 MB and 1252 files.
 *
 * `--sample` copies only the list below instead — meant for a quick look at
 * the interface, not for the vault tests.
 */
const SAMPLE_ONLY = process.argv.includes("--sample");

/*
 * The selection covers the cases that have broken something before, or that
 * can only be checked by hand.
 */
const CHAPTERS = [
  ["01 1. Mose", "1. Mose 1.md"],      // start of the Bible — paging back has to stop here
  ["01 1. Mose", "1. Mose 32.md"],     // Ịssachar, Sẹbulon: letters with a dot below
  ["01 1. Mose", "1. Mose 49.md"],     // the verse where most bugs turned up
  ["01 1. Mose", "1. Mose 50.md"],     // last chapter — swiping has to lead to 2. Mose 1
  ["02 2. Mose", "2. Mose 1.md"],      // the target of that swipe
  ["19 Psalm", "Psalm 23.md"],         // short
  ["19 Psalm", "Psalm 119.md"],        // 176 verses — drawing time and scrolling
  ["31 Obadja", "Obadja.md"],          // single-chapter book: not called "Obadja 1.md"
  ["65 Judas", "Judas.md"],            // the same once more
  ["40 Matthäus", "Matthäus 24.md"],   // umlaut in the folder name (NFD on disk)
  ["66 Offenbarung", "Offenbarung 22.md"], // end of the Bible — paging forward has to stop here
];

async function main() {
  console.log(`Target: ${VAULT}`);
  console.log(`Source: ${SOURCE}  (read only)\n`);

  await mkdir(join(VAULT, ".obsidian", "plugins"), { recursive: true });
  await mkdir(join(VAULT, "_System", "Bibel"), { recursive: true });
  await mkdir(join(VAULT, "_System", "Bibelnotizen"), { recursive: true });
  await mkdir(join(VAULT, "_Archiv"), { recursive: true });

  await linkPlugin();
  await enablePlugin();
  await copyChapters();
  await createNotes();
  await createArchive();

  console.log("\nDone. Next:");
  console.log("  1. npm run build");
  console.log(`  2. Open Obsidian: open -a Obsidian "obsidian://open?path=${encodeURIComponent(VAULT)}"`);
  console.log("  3. Settings → Community plugins → enable Bible Study Companion");
  console.log("  4. npm run test:vault");
}

/**
 * Links dist/ into the plugin folder.
 *
 * A symlink rather than a copy: `npm run dev` then writes straight there, and
 * a reload in Obsidian is enough.
 */
async function linkPlugin() {
  const target = join(VAULT, ".obsidian", "plugins", "bible-study-companion");
  const dist = join(ROOT, "dist");

  if (existsSync(target)) {
    const info = await lstat(target);
    if (info.isSymbolicLink()) {
      if (resolve(await readlink(target)) === dist) {
        console.log("  ✓ Link already in place");
        return;
      }
      await rm(target);
    } else if (force) {
      await rm(target, { recursive: true });
    } else {
      // A real folder can hold plugin data; it is not replaced silently.
      console.error(`  ! ${target} is a real folder, not a link.`);
      console.error("    Delete it by hand, or run again with --force.");
      process.exit(1);
    }
  }
  await symlink(dist, target, "dir");
  console.log("  ✓ dist/ linked");
}

/** Adds the plugin to the list of enabled ones. */
async function enablePlugin() {
  const path = join(VAULT, ".obsidian", "community-plugins.json");
  let list = [];
  if (existsSync(path)) {
    try {
      list = JSON.parse(await readFile(path, "utf8"));
    } catch {
      list = [];
    }
  }
  if (!list.includes("bible-study-companion")) list.push("bible-study-companion");
  await writeFile(path, `${JSON.stringify(list, null, 2)}\n`);
  console.log("  ✓ Plugin enabled");
}

/**
 * Copies the Bible folder from the real vault.
 *
 * Copied, not linked: whatever happens to the test vault must never reach the
 * real one.
 */
async function copyChapters() {
  const fromRoot = join(SOURCE, "_System", "Bibel");
  const toRoot = join(VAULT, "_System", "Bibel");

  if (!SAMPLE_ONLY) {
    // `force: false` leaves existing files alone; `--force` copies them afresh.
    await cp(fromRoot, toRoot, { recursive: true, force, errorOnExist: false });
    const count = await countMarkdown(toRoot);
    console.log(`  ✓ Bible folder copied (${count} files)`);
    return;
  }

  let copied = 0;
  const missing = [];
  for (const [folder, file] of CHAPTERS) {
    const from = join(fromRoot, folder, file);
    if (!existsSync(from)) {
      missing.push(`${folder}/${file}`);
      continue;
    }
    const to = join(toRoot, folder, file);
    await mkdir(dirname(to), { recursive: true });
    await cp(from, to);
    copied++;
  }
  console.log(`  ✓ ${copied} chapter files copied (sample)`);
  if (missing.length) console.log(`  ! not found: ${missing.join(", ")}`);
}

/** Counts the Markdown files below a folder. */
async function countMarkdown(folder) {
  const { readdir } = await import("node:fs/promises");
  let count = 0;
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) count += await countMarkdown(join(folder, entry.name));
    else if (entry.name.endsWith(".md")) count++;
  }
  return count;
}

/** Creates notes for the indexer to find. */
async function createNotes() {
  const notes = {
    // A verse note with frontmatter — the regular case.
    "_System/Bibelnotizen/1Mo 49-14 Ịssachar ist ein Esel.md":
      '---\nverse: "[[1. Mose 49#14|1Mo 49:14]]"\nquote: "ein Esel mit starken Knochen"\n---\n\n' +
      "Jakobs Segen über Ịssachar. Vergleiche [[Josua 19#17|Jos 19:17]].\n",
    // Without frontmatter — recognisable by the file name only.
    "_System/Bibelnotizen/1Mo 49-15 Er wird sehen.md":
      "Ohne Frontmatter. Der Indexer muss die Stelle aus dem Dateinamen lesen.\n",
    // An ordinary note with mentions in both spellings.
    "Notes/Predigtdienst.md":
      "# Vorbereitung\n\nKernstelle [[Matthäus 24#14|Mt 24:14]] — das Predigtwerk.\n\n" +
      "Im Fliesstext ohne Klammern: 1Mo 49:14 und Ps 23:1.\n\n" +
      "Als Einbettung: ![[1. Mose 49#14-15]]\n",
  };
  for (const [rel, content] of Object.entries(notes)) {
    const path = join(VAULT, rel);
    if (existsSync(path) && !force) continue;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
  console.log(`  ✓ ${Object.keys(notes).length} notes created`);
}

/**
 * An archive that swamps the study pane.
 *
 * The hint "x of y mentions are in …" appears from eight hits upwards, when
 * one folder supplies more than 60 % of them. Without such data it cannot be
 * seen by hand.
 */
async function createArchive() {
  for (let i = 1; i <= 12; i++) {
    const path = join(VAULT, "_Archiv", `Alter Eintrag ${i}.md`);
    if (existsSync(path) && !force) continue;
    await writeFile(path, `Notiz aus einem Import.\n\nSiehe 1Mo 49:14.\n`);
  }
  console.log("  ✓ 12 archive notes created (for the swamping hint)");
}

await main();
