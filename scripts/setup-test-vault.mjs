/**
 * Richtet den Testvault ein.
 *
 * Gedacht zum Ausprobieren dessen, was sich nicht durch Tests belegen lässt:
 * wie sich Markieren anfühlt, ob das Menü am Bildschirmrand passt, ob eine
 * Wischgeste das trifft, was sie treffen soll.
 *
 * Die wichtigste Zeile dieser Datei ist die Sperre weiter unten. Der echte
 * Vault liegt unter ~/Documents/Notes, und in ihm stehen 1252 Bibeldateien und
 * die Notizen aus Jahren. Hier wird geschrieben, gelöscht und symbolisch
 * verknüpft — dieses Werkzeug darf ihn nie als Ziel annehmen. Gelesen wird
 * daraus, geschrieben nur in den Testvault.
 *
 *   node scripts/setup-test-vault.mjs
 *   node scripts/setup-test-vault.mjs --vault /pfad --source /pfad --force
 */
import { mkdir, cp, writeFile, readFile, symlink, lstat, readlink, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function argument(name, ersatz) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : ersatz;
}
const force = process.argv.includes("--force");
const VAULT = resolve(argument("vault", "/Users/yves/Documents/dev/testVault"));
const QUELLE = resolve(argument("source", "/Users/yves/Documents/Notes"));

// ---------------------------------------------------------------- Die Sperre

/** Liegt `pfad` in `ordner` oder ist er es selbst? */
function liegtIn(pfad, ordner) {
  return pfad === ordner || pfad.startsWith(`${ordner}/`);
}

if (liegtIn(VAULT, QUELLE) || liegtIn(QUELLE, VAULT)) {
  console.error("Abgebrochen — Ziel und Quelle dürfen sich nicht überschneiden.");
  console.error(`  Ziel:   ${VAULT}`);
  console.error(`  Quelle: ${QUELLE}`);
  console.error("\nDieses Werkzeug schreibt und löscht im Ziel. Der echte Vault");
  console.error("wird ausschliesslich gelesen.");
  process.exit(1);
}
if (!existsSync(QUELLE)) {
  console.error(`Abgebrochen — die Quelle gibt es nicht: ${QUELLE}`);
  process.exit(1);
}

// ------------------------------------------------------------ Was kopiert wird

/*
 * Standardmässig die ganze Bibel.
 *
 * Vier Testdateien prüfen nicht gegen erfundene Beispiele, sondern gegen den
 * Vault: alle 1189 Kapitel müssen auflösen, jeder der 31 078 Verse muss sich
 * markieren und wieder befreien lassen. Mit einer Handvoll Kapitel laufen sie
 * nicht — und dann laufen sie gegen den echten Vault oder gar nicht.
 *
 * 7 MB und 1252 Dateien. Das ist nichts gegen den Gewinn, den Schreibpfad auf
 * einer Kopie ausprobieren zu können statt auf dem Original.
 *
 * `--sample` kopiert stattdessen nur die Liste unten — gedacht für einen
 * schnellen Blick auf die Oberfläche, nicht für die Vault-Tests.
 */
const NUR_AUSWAHL = process.argv.includes("--sample");

/*
 * Die Auswahl deckt die Fälle ab, die schon einmal etwas kaputtgemacht haben
 * oder die sich nur von Hand prüfen lassen.
 */
const KAPITEL = [
  ["01 1. Mose", "1. Mose 1.md"],      // Anfang der Bibel — zurückblättern muss hier aufhören
  ["01 1. Mose", "1. Mose 32.md"],     // Ịssachar, Sẹbulon: Buchstaben mit Punkt darunter
  ["01 1. Mose", "1. Mose 49.md"],     // der Vers, an dem die meisten Fehler aufgefallen sind
  ["01 1. Mose", "1. Mose 50.md"],     // letztes Kapitel — Wischen muss nach 2. Mose 1 führen
  ["02 2. Mose", "2. Mose 1.md"],      // das Ziel dieses Wischens
  ["19 Psalm", "Psalm 23.md"],         // kurz
  ["19 Psalm", "Psalm 119.md"],        // 176 Verse — Zeichendauer und Scrollen
  ["31 Obadja", "Obadja.md"],          // Einkapitel-Buch: heisst nicht "Obadja 1.md"
  ["65 Judas", "Judas.md"],            // dasselbe noch einmal
  ["40 Matthäus", "Matthäus 24.md"],   // Umlaut im Ordnernamen (NFD auf der Platte)
  ["66 Offenbarung", "Offenbarung 22.md"], // Ende der Bibel — vorblättern muss hier aufhören
];

async function main() {
  console.log(`Ziel:   ${VAULT}`);
  console.log(`Quelle: ${QUELLE}  (nur lesend)\n`);

  await mkdir(join(VAULT, ".obsidian", "plugins"), { recursive: true });
  await mkdir(join(VAULT, "Resources", "Bibel", "Medien"), { recursive: true });
  await mkdir(join(VAULT, "Notes", "Bibelstudium"), { recursive: true });
  await mkdir(join(VAULT, "_Archiv"), { recursive: true });

  await verknuepfePlugin();
  await schalteEin();
  await kopiereKapitel();
  await legeNotizenAn();
  await legeArchivAn();
  await setzeMarkierungen();

  console.log("\nFertig. Als Nächstes:");
  console.log("  1. npm run build");
  console.log(`  2. Obsidian öffnen: open -a Obsidian "obsidian://open?path=${encodeURIComponent(VAULT)}"`);
  console.log("  3. Einstellungen → Community-Plugins → Bible Study Companion einschalten");
  console.log("  4. npm run test:vault");
}

/**
 * Verknüpft dist/ in den Plugin-Ordner.
 *
 * Symbolisch und nicht kopiert: `npm run dev` schreibt dann direkt dorthin,
 * und ein Neuladen in Obsidian genügt.
 */
async function verknuepfePlugin() {
  const ziel = join(VAULT, ".obsidian", "plugins", "bible-study-companion");
  const dist = join(WURZEL, "dist");

  if (existsSync(ziel)) {
    const info = await lstat(ziel);
    if (info.isSymbolicLink()) {
      if (resolve(await readlink(ziel)) === dist) {
        console.log("  ✓ Verknüpfung steht bereits");
        return;
      }
      await rm(ziel);
    } else if (force) {
      await rm(ziel, { recursive: true });
    } else {
      // Ein echter Ordner kann Plugin-Daten enthalten; er wird nicht
      // stillschweigend ersetzt.
      console.error(`  ! ${ziel} ist ein echter Ordner, keine Verknüpfung.`);
      console.error("    Von Hand löschen, oder mit --force noch einmal aufrufen.");
      process.exit(1);
    }
  }
  await symlink(dist, ziel, "dir");
  console.log("  ✓ dist/ verknüpft");
}

/** Trägt das Plugin in die Liste der eingeschalteten ein. */
async function schalteEin() {
  const pfad = join(VAULT, ".obsidian", "community-plugins.json");
  let liste = [];
  if (existsSync(pfad)) {
    try {
      liste = JSON.parse(await readFile(pfad, "utf8"));
    } catch {
      liste = [];
    }
  }
  if (!liste.includes("bible-study-companion")) liste.push("bible-study-companion");
  await writeFile(pfad, `${JSON.stringify(liste, null, 2)}\n`);
  console.log("  ✓ Plugin eingeschaltet");
}

/**
 * Kopiert den Bibelordner aus dem echten Vault.
 *
 * Kopiert, nicht verknüpft: auf diesen Dateien wird markiert, und eine
 * Verknüpfung führte jede Markierung in den echten Vault.
 */
async function kopiereKapitel() {
  const vonWurzel = join(QUELLE, "Resources", "Bibel");
  const nachWurzel = join(VAULT, "Resources", "Bibel");

  if (!NUR_AUSWAHL) {
    // `force: false` lässt vorhandene Dateien stehen — wer im Testvault
    // markiert hat, verliert das beim nächsten Aufruf nicht.
    await cp(vonWurzel, nachWurzel, { recursive: true, force, errorOnExist: false });
    const zahl = await zaehleMarkdown(nachWurzel);
    console.log(`  ✓ Bibelordner kopiert (${zahl} Dateien)`);
    return;
  }

  let kopiert = 0;
  const fehlend = [];
  for (const [ordner, datei] of KAPITEL) {
    const von = join(vonWurzel, ordner, datei);
    if (!existsSync(von)) {
      fehlend.push(`${ordner}/${datei}`);
      continue;
    }
    const nach = join(nachWurzel, ordner, datei);
    await mkdir(dirname(nach), { recursive: true });
    await cp(von, nach);
    kopiert++;
  }
  console.log(`  ✓ ${kopiert} Kapiteldateien kopiert (Auswahl)`);
  if (fehlend.length) console.log(`  ! nicht gefunden: ${fehlend.join(", ")}`);
}

/** Zählt die Markdown-Dateien unterhalb eines Ordners. */
async function zaehleMarkdown(ordner) {
  const { readdir } = await import("node:fs/promises");
  let zahl = 0;
  for (const eintrag of await readdir(ordner, { withFileTypes: true })) {
    if (eintrag.isDirectory()) zahl += await zaehleMarkdown(join(ordner, eintrag.name));
    else if (eintrag.name.endsWith(".md")) zahl++;
  }
  return zahl;
}

/** Legt Notizen an, die der Indexer finden soll. */
async function legeNotizenAn() {
  const notizen = {
    // Versnotiz mit Frontmatter — der Regelfall.
    "Notes/Bibelstudium/1Mo 49-14 Ịssachar ist ein Esel.md":
      '---\nverse: "[[1. Mose 49#14|1Mo 49:14]]"\nhighlight: "ein Esel mit starken Knochen"\n---\n\n' +
      "Jakobs Segen über Ịssachar. Vergleiche [[Josua 19#17|Jos 19:17]].\n",
    // Ohne Frontmatter — nur über den Dateinamen erkennbar.
    "Notes/Bibelstudium/1Mo 49-15 Er wird sehen.md":
      "Ohne Frontmatter. Der Indexer muss die Stelle aus dem Dateinamen lesen.\n",
    // Gewöhnliche Notiz mit Erwähnungen in beiden Schreibweisen.
    "Notes/Predigtdienst.md":
      "# Vorbereitung\n\nKernstelle [[Matthäus 24#14|Mt 24:14]] — das Predigtwerk.\n\n" +
      "Im Fliesstext ohne Klammern: 1Mo 49:14 und Ps 23:1.\n\n" +
      "Als Einbettung: ![[1. Mose 49#14-15]]\n",
  };
  for (const [rel, inhalt] of Object.entries(notizen)) {
    const pfad = join(VAULT, rel);
    if (existsSync(pfad) && !force) continue;
    await mkdir(dirname(pfad), { recursive: true });
    await writeFile(pfad, inhalt);
  }
  console.log(`  ✓ ${Object.keys(notizen).length} Notizen angelegt`);
}

/**
 * Ein Archiv, das den Studienbereich überdeckt.
 *
 * Der Hinweis „x von y Erwähnungen stehen in …“ erscheint ab acht Fundstellen,
 * wenn ein Ordner mehr als 60 % davon stellt. Ohne solche Daten ist er von
 * Hand nicht zu sehen.
 */
async function legeArchivAn() {
  for (let i = 1; i <= 12; i++) {
    const pfad = join(VAULT, "_Archiv", `Alter Eintrag ${i}.md`);
    if (existsSync(pfad) && !force) continue;
    await writeFile(pfad, `Notiz aus einem Import.\n\nSiehe 1Mo 49:14.\n`);
  }
  console.log("  ✓ 12 Archiv-Notizen angelegt (für den Überdeckungshinweis)");
}

/**
 * Setzt ein paar Markierungen, damit beim ersten Blick etwas zu sehen ist.
 *
 * Der Bibelordner des echten Vaults ist unmarkiert — das Format `==🟡 Text==`
 * gibt es dort noch nirgends. Ohne diese Zeilen sähe der Testvault aus wie ein
 * Leser ohne Farben, und ob eine Markierung *richtig* dargestellt wird, liesse
 * sich erst nach dem ersten eigenen Klick beurteilen.
 */
async function setzeMarkierungen() {
  /*
   * Psalm 23 und nicht 1. Mose 49.
   *
   * 1. Mose 49 ist das Prüfkapitel mehrerer Vault-Tests: sie markieren dort an
   * festen Positionen und erwarten den Vers zeichengenau zurück. Eine
   * vorgesetzte Markierung an genau dieser Stelle liess sie fehlschlagen — der
   * Testvault hätte einen Fehler gemeldet, den es im Plugin nicht gibt.
   */
  const pfad = join(VAULT, "Resources", "Bibel", "19 Psalm", "Psalm 23.md");
  if (!existsSync(pfad)) return;

  let inhalt = await readFile(pfad, "utf8");
  if (inhalt.includes("==")) {
    console.log("  ✓ Markierungen stehen bereits");
    return;
  }

  const proben = [
    ["Jehova ist mein Hirte", "\u{1F7E1}"],   // gelb
    ["Mir wird nichts fehlen", "\u{1F535}"],  // blau
  ];
  let gesetzt = 0;
  for (const [text, emoji] of proben) {
    if (!inhalt.includes(text) || inhalt.includes(`==${emoji} ${text}==`)) continue;
    inhalt = inhalt.replace(text, `==${emoji} ${text}==`);
    gesetzt++;
  }
  if (gesetzt) await writeFile(pfad, inhalt);
  console.log(`  ✓ ${gesetzt} Markierungen in Psalm 23 gesetzt`);
}

await main();
