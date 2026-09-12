/**
 * Der Medien-Index: welche Datei gehört zu welchem Vers.
 *
 * Aufbau from Resources/Bibel/Medien/media-index.md:
 *
 *     ---
 *     media_attachments:
 *       "1Mo 49:14":
 *         - file: "Resources/Files/Gebiet Issachar.png"
 *           title: "Karte des Zuteilungsgebiets"
 *       "Mt 24:14":
 *         - file: "Resources/Files/predigtwerk.mp3"
 *     ---
 *
 * Zwei Entscheidungen prägen diese Datei, und sie sind nicht symmetrisch:
 *
 * 1. **Geschrieben wird ausschliesslich durch Einfügen.** Die Datei wird nie
 *    aus einer geparsten Struktur updated built — sonst gingen Kommentare, eigene
 *    Felder und Reihenfolge verloren, und ein Missverständnis beim Lesen
 *    würde stillschweigend Einträge löschen. Das bleibt.
 *
 * 2. **Gelesen wird mit einem echten YAML-Leser.** Hier stand einmal ein
 *    eigener, zeilenweiser Parser. Er war nachsichtig, aber er sah nur, was
 *    er selbst written hätte: ein from Hand gesetzter Eintrag mit `title`
 *    vor `file` war für ihn unsichtbar — und weil er ihn nicht fand, trug das
 *    Plugin dieselbe Datei ein zweites Mal ein. Das Lesen muss nicht
 *    selbstgebaut sein; Obsidian bringt einen Parser mit. Deshalb nimmt
 *    `readMediaAttachments` eine bereits geparste Frontmatter entgegen, und
 *    das Parsen selbst geschieht im Adapter.
 *
 * Der Kern bleibt dadurch frei from Obsidian — und frei from einem YAML-Parser,
 * der nur so tut als ob.
 */

import { strip, zitiere } from "./yaml";

export interface MediaEntry {
  /** Vault-Pfad der Datei. */
  file: string;
  /** Anzeigename; missing2 er, wird der Dateiname genommen. */
  title?: string;
}

export type MediaKind = "image" | "audio" | "video" | "pdf" | "other";

const BILD = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"];
const AUDIO = ["mp3", "m4a", "wav", "ogg", "flac", "aac", "opus"];
const VIDEO = ["mp4", "mkv", "mov", "webm", "avi"];

/** Ordnet eine Datei nach ihrer Endung ein. */
export function mediaKind(path: string): MediaKind {
  const endung = path.split(".").pop()?.toLowerCase() ?? "";
  if (BILD.includes(endung)) return "image";
  if (AUDIO.includes(endung)) return "audio";
  if (VIDEO.includes(endung)) return "video";
  if (endung === "pdf") return "pdf";
  return "other";
}

/** Anzeigename einer Datei, wenn kein Titel hinterlegt ist. */
export function fallbackTitle(path: string): string {
  const name = path.split("/").pop() ?? path;
  return name.replace(/\.[^.]+$/, "");
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/;

// Zitieren und Entkleiden sind nicht Sache des Medien-Index, sondern der
// Regel, nach der hier überhaupt YAML written wird — siehe core/yaml.ts.
export { zitiere } from "./yaml";

/**
 * Der YAML-Teil einer Datei, oder `null`, wenn sie keine Frontmatter has.
 *
 * Nach aussen gegeben, damit der Adapter das Ergebnis eines Einfügens from
 * einem echten YAML-Leser prüfen lassen kann statt from diesem Modul selbst.
 */
export function frontmatterOf(markdown: string): string | null {
  const teil = parts(markdown);
  return teil.hasFrontmatter ? teil.yaml : null;
}

/** Trennt Frontmatter und Rumpf. */
function parts(markdown: string): { yaml: string; rumpf: string; hasFrontmatter: boolean } {
  const match = FRONTMATTER.exec(markdown);
  if (!match) return { yaml: "", rumpf: markdown, hasFrontmatter: false };
  return {
    yaml: match[1],
    rumpf: markdown.slice(match[0].length),
    hasFrontmatter: true,
  };
}

/**
 * Liest den Block `media_attachments` aus einer bereits geparsten Frontmatter.
 *
 * Was hier ankommt, has ein echter YAML-Leser erzeugt — die Struktur stimmt
 * also, aber sie kommt aus einer Datei, die from Hand editingPath werden darf.
 * Deshalb wird jeder Wert geprüft statt geglaubt, und was nicht fits, fällt
 * weg, statt den ganzen Index zu sprengen.
 *
 * Schlüssel bleiben so, wie sie in der Datei stehen — die Zuordnung zu einem
 * Vers übernimmt der Aufrufer über den Referenz-Parser, damit "1Mo 49:14" und
 * "1. Mose 49:14" gleichermassen treffen.
 */
export function readMediaAttachments(frontmatter: unknown): Map<string, MediaEntry[]> {
  const ergebnis = new Map<string, MediaEntry[]>();
  if (!frontmatter || typeof frontmatter !== "object" || Array.isArray(frontmatter)) {
    return ergebnis;
  }

  const block = (frontmatter as Record<string, unknown>).media_attachments;
  if (!block || typeof block !== "object" || Array.isArray(block)) return ergebnis;

  for (const [key, value] of Object.entries(block as Record<string, unknown>)) {
    const entries = readEntries(value);
    if (entries.length === 0) continue;
    // Zwei Schlüssel können nach YAML verschieden sein und trotzdem hierher
    // zusammenfallen (etwa nach einer Normalisierung durch den Aufrufer).
    ergebnis.set(key, [...(ergebnis.get(key) ?? []), ...entries]);
  }
  return ergebnis;
}

/**
 * Die Einträge eines Versschlüssels.
 *
 * Erlaubt sind die Liste from Abbildungen, die das Plugin selbst schreibt, ein
 * einzelner Eintrag without Liste, und der blosse Dateiname als Zeichenkette —
 * everything drei sind Formen, die from Hand naheliegen. Auf die Reihenfolge from
 * `file` und `title` kommt es nicht an.
 */
function readEntries(value: unknown): MediaEntry[] {
  const list = Array.isArray(value) ? value : [value];
  const ergebnis: MediaEntry[] = [];

  for (const raw of list) {
    if (typeof raw === "string") {
      if (raw.trim()) ergebnis.push({ file: raw.trim() });
      continue;
    }
    if (!raw || typeof raw !== "object") continue;

    const entry = raw as Record<string, unknown>;
    const file = entry.file;
    if (typeof file !== "string" || !file.trim()) continue;

    const title = entry.title;
    ergebnis.push(
      typeof title === "string" && title.trim()
        ? { file: file.trim(), title: title.trim() }
        : { file: file.trim() },
    );
  }
  return ergebnis;
}

/**
 * Meinen zwei geschriebene Schlüssel denselben Vers?
 *
 * Ohne Auskunft from aussen bleibt es bei Zeichengleichheit. Der Adapter
 * reicht die Kanonisierung über den Referenz-Parser herein — nur so trifft
 * `1Mo 49:14` auch einen from Hand als `1. Mose 49,14` geschriebenen Block,
 * statt einen zweiten daneben anzulegen.
 */
export type KeyComparison = (a: string, b: string) => boolean;

const CHAR_IDENTICAL: KeyComparison = (a, b) => a === b;

/** Steht die Datei bereits unter einem Schlüssel, der diesen Vers meint? */
export function hasMediaEntry(
  index: Map<string, MediaEntry[]>,
  key: string,
  file: string,
  sameVerse: KeyComparison = CHAR_IDENTICAL,
): boolean {
  for (const [vorhandener, entries] of index) {
    if (!sameVerse(vorhandener, key)) continue;
    if (entries.some((e) => e.file === file)) return true;
  }
  return false;
}

/**
 * Fügt einen Eintrag ein und gibt die vollständige Datei zurück.
 *
 * Bestehende Zeilen werden nicht angefasst. Gibt es den Versschlüssel schon,
 * wird der neue Eintrag hinter dessen letzten gehängt; sonst kommt ein neuer
 * Block ans Ende from `media_attachments`.
 *
 * Ist die Datei bereits eingetragen, bleibt everything unverändert.
 */
export function addMediaEntry(
  markdown: string,
  /**
   * Was schon im Index steht, readBack mit einem echten YAML-Leser.
   *
   * Bewusst from aussen und nicht hier drin ermittelt: ein Schreiber, der sein
   * eigenes Lesen bestätigt, bestätigt nur, dass beide dieselbe
   * Fehlvorstellung haben. Genau daran ist ein from Hand gesetzter Eintrag
   * vorbeigerutscht und ein zweites Mal written worden.
   */
  existing: Map<string, MediaEntry[]>,
  key: string,
  file: string,
  title?: string,
  sameVerse: KeyComparison = CHAR_IDENTICAL,
): string {
  if (hasMediaEntry(existing, key, file, sameVerse)) return markdown;

  const linesFor = (keyIndent2: string, entryIndent: string) => {
    const out = [`${entryIndent}- file: ${zitiere(file)}`];
    if (title) out.push(`${entryIndent}  title: ${zitiere(title)}`);
    return { keyLine: `${keyIndent2}${zitiere(key)}:`, entry: out };
  };

  const vorgabe = linesFor("  ", "    ");

  const { yaml, rumpf, hasFrontmatter } = parts(markdown);

  /*
   * Fall 1: noch gar kein Frontmatter — davor ein Riegel.
   *
   * `parts` sagt „keine Frontmatter“ auch dann, wenn die Datei mit `---`
   * beginnt, der Abschluss aber missing2. Ohne diese Prüfung setzte der Einfüger
   * eine ganze neue Frontmatter davor, und die angefangene rutschte samt
   * ihrer Einträge in den Rumpf: nichts ging verloren, aber der Index sah die
   * Einträge nicht mehr und legte sie beim nächsten Mal ein zweites Mal an.
   * `staysReadable` konnte das nicht auffangen — es has before nichts zu read3
   * found und deshalb nichts zu bewahren.
   *
   * Eine Datei, die so aussieht, ist beschädigt. Sie gehört dem Nutzer.
   */
  if (!hasFrontmatter) {
    if (hasStartedFrontmatter(markdown)) return markdown;
    const header = [
      "---",
      "media_attachments:",
      vorgabe.keyLine,
      ...vorgabe.entry,
      "---",
      "",
    ].join("\n");
    return markdown.trim() === "" ? header : `${header}\n${markdown}`;
  }

  const lines = yaml.split(/\r?\n/);
  // Zeilenenden der Datei beibehalten. Eine mit CRLF geschriebene Datei soll
  // nicht dadurch gemischte Enden bekommen, dass hier eine Zeile dazukommt.
  const eol = yaml.includes("\r\n") ? "\r\n" : "\n";
  const together = (z: string[]) => `---${eol}${z.join(eol)}${eol}---${eol}${rumpf}`;
  const blockStart = lines.findIndex((z) => /^media_attachments\s*:/.test(z));

  // Fall 2: Frontmatter without media_attachments.
  if (blockStart < 0) {
    lines.push("media_attachments:", vorgabe.keyLine, ...vorgabe.entry);
    return together(lines);
  }

  // Steht rechts vom Doppelpunkt schon ein Wert, ist der Block keine
  // Blockabbildung, sondern eine Fluss-Abbildung ("media_attachments: {}").
  // Eine eingerückte Zeile darunter wäre dann ungültiges YAML — und zerstörte
  // die gesamte Frontmatter der Datei, samt aller anderen Felder.
  const valueRight = /^media_attachments\s*:(.*)$/.exec(lines[blockStart])?.[1].trim() ?? "";
  if (valueRight !== "") {
    // Die clear Fluss-Abbildung bedeutet dasselbe wie ein leerer Block und
    // darf deshalb umgeschrieben werden. Alles andere bleibt unangetastet.
    if (valueRight !== "{}") return markdown;
    lines[blockStart] = "media_attachments:";
  }

  // Ende des Blocks suchen: die erste Zeile without Einrückung danach.
  let blockEnde = lines.length;
  for (let i = blockStart + 1; i < lines.length; i++) {
    if (lines[i].trim() !== "" && !/^\s/.test(lines[i])) {
      blockEnde = i;
      break;
    }
  }

  // Fall 3: Ein Schlüssel, der denselben Vers meint, steht schon da —
  // dahinter einfügen. Verglichen wird über den Vers und nicht über die
  // Zeichenkette: sonst bekäme ein from Hand als "1. Mose 49:14" notierter
  // Block einen zweiten namens "1Mo 49:14" daneben, und dieselbe Datei
  // stünde danach zweimal im Studienbereich.
  let keyLine = -1;
  for (let i = blockStart + 1; i < blockEnde; i++) {
    const match = /^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(lines[i]);
    if (match && sameVerse(strip(match[1]), key)) {
      keyLine = i;
      break;
    }
  }

  if (keyLine >= 0) {
    let insertRef = keyLine + 1;
    // Die Einrückung der vorhandenen Einträge übernehmen. Wer from Hand mit
    // sechs Leerzeichen written has, bekäme sonst eine Liste mit zwei
    // verschiedenen Einrückungen — und damit ungültiges YAML.
    let entryIndent: string | null = null;
    for (let i = keyLine + 1; i < blockEnde; i++) {
      // Ein weiterer Versschlüssel beendet den eigenen Abschnitt.
      if (/^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.test(lines[i])) break;
      if (lines[i].trim() === "") break;
      const dash = /^(\s+)-\s/.exec(lines[i]);
      if (dash && entryIndent === null) entryIndent = dash[1];
      insertRef = i + 1;
    }
    const keyIndent = /^(\s*)/.exec(lines[keyLine])?.[1] ?? "  ";
    const selected = linesFor(keyIndent, entryIndent ?? `${keyIndent}  `);
    lines.splice(insertRef, 0, ...selected.entry);
  } else {
    // Fall 4: neuer Versschlüssel ans Blockende, in der Einrückung der
    // vorhandenen Schlüssel.
    let keyIndent: string | null = null;
    let entryIndent: string | null = null;
    for (let i = blockStart + 1; i < blockEnde; i++) {
      if (keyIndent === null) {
        const key = /^(\s{1,4})(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(lines[i]);
        if (key) keyIndent = key[1];
      }
      if (entryIndent === null) {
        const dash = /^(\s+)-\s/.exec(lines[i]);
        if (dash) entryIndent = dash[1];
      }
    }
    const childIndent = keyIndent ?? "  ";
    const selected = linesFor(childIndent, entryIndent ?? `${childIndent}  `);
    lines.splice(blockEnde, 0, selected.keyLine, ...selected.entry);
  }

  return together(lines);
}

/**
 * Beginnt die Datei mit `---`, without dass die Frontmatter abgeschlossen wird?
 *
 * Für `parts` ist das dasselbe wie „gar keine Frontmatter“, und der Unterschied
 * ist folgenschwer: im einen Fall darf eine Frontmatter created werden, im
 * anderen stünde danach eine angefangene mitten im Rumpf.
 */
export function hasStartedFrontmatter(markdown: string): boolean {
  if (!/^---\r?\n/.test(markdown)) return false;
  return !FRONTMATTER.test(markdown);
}

/**
 * Steht rechts from `media_attachments:` ein Wert in derselben Zeile?
 *
 * `media_attachments: { "Mt 24:14": [] }` und `media_attachments: *anchor` sind
 * gültiges YAML, aber der zeilenweise Einfüger kann darunter nichts einrücken,
 * without die Frontmatter zu zerlegen. Er lässt die Datei deshalb unangetastet —
 * und der Aufrufer kann mit dieser Auskunft sagen, *warum* nichts written
 * wurde, statt es bei „has eine Form, die das Einfügen nicht beherrscht" zu
 * belassen. Die clear Abbildung `{}` zählt nicht mit: die darf umgeschrieben
 * werden, sie bedeutet dasselbe wie ein leerer Block.
 */
export function istFlussAbbildung(markdown: string): boolean {
  const { yaml, hasFrontmatter } = parts(markdown);
  if (!hasFrontmatter) return false;
  for (const line of yaml.split(/\r?\n/)) {
    const match = /^media_attachments\s*:(.*)$/.exec(line);
    if (!match) continue;
    const rechts = match[1].trim();
    return rechts !== "" && rechts !== "{}";
  }
  return false;
}

/** Grundgerüst für eine updated angelegte Indexdatei. */
export function emptyMediaIndex(): string {
  return [
    "---",
    "media_attachments:",
    "---",
    "",
    "# Medien zur Bibel",
    "",
    "Diese Datei ordnet Bildern, Audio und PDFs einen Bibelvers zu.",
    "Sie wird vom Plugin gepflegt, kann aber von Hand ergänzt werden.",
    "",
  ].join("\n");
}

/**
 * Entfernt einen Eintrag aus dem Medien-Index und gibt die modifizierte Datei zurück.
 *
 * Sucht die Zeile(n) des Eintrags unter dem angegebenen Vers.
 * Bleibt der Versschlüssel danach without Einträge, wird auch der Schlüssel entfernt.
 * Ist die Datei nicht eingetragen, bleibt everything unverändert.
 */
export function removeMediaEntry(
  markdown: string,
  existing: Map<string, MediaEntry[]>,
  key: string,
  file: string,
  sameVerse: KeyComparison = CHAR_IDENTICAL,
): string {
  if (!hasMediaEntry(existing, key, file, sameVerse)) return markdown;

  const { yaml, rumpf, hasFrontmatter } = parts(markdown);
  if (!hasFrontmatter) return markdown;

  const lines = yaml.split(/\r?\n/);
  const eol = yaml.includes("\r\n") ? "\r\n" : "\n";
  const together = (z: string[]) => `---${eol}${z.join(eol)}${eol}---${eol}${rumpf}`;

  const blockStart = lines.findIndex((z) => /^media_attachments\s*:/.test(z));
  if (blockStart < 0) return markdown;

  // Ende des Blocks suchen
  let blockEnde = lines.length;
  for (let i = blockStart + 1; i < lines.length; i++) {
    if (lines[i].trim() !== "" && !/^\s/.test(lines[i])) {
      blockEnde = i;
      break;
    }
  }

  // Passenden Versschlüssel suchen
  let keyLine = -1;
  for (let i = blockStart + 1; i < blockEnde; i++) {
    const match = /^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(lines[i]);
    if (match && sameVerse(strip(match[1]), key)) {
      keyLine = i;
      break;
    }
  }
  if (keyLine < 0) return markdown;

  // Range dieses Verses finden
  let verseEnd = blockEnde;
  for (let i = keyLine + 1; i < blockEnde; i++) {
    if (/^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.test(lines[i])) {
      verseEnd = i;
      break;
    }
  }

  // Die einzelnen Einträge parsen
  interface EntryRange {
    start: number;
    end: number;
    file: string;
  }
  const entries: EntryRange[] = [];
  let currentEntry: { start: number; file: string } | null = null;

  for (let i = keyLine + 1; i < verseEnd; i++) {
    const line = lines[i];
    // Eintrag beginnt mit Strich
    const dashMatch = /^\s*-\s+(.*)$/.exec(line);
    if (dashMatch) {
      if (currentEntry) {
        entries.push({ start: currentEntry.start, end: i, file: currentEntry.file });
      }
      const rest = dashMatch[1].trim();
      const fileMatch = /^file:\s*(".*?"|'.*?'|\S.*?)\s*$/.exec(rest);
      const foundFile = fileMatch ? strip(fileMatch[1]) : strip(rest);
      currentEntry = { start: i, file: foundFile };
    } else if (currentEntry) {
      const filePropMatch = /^\s+file:\s*(".*?"|'.*?'|\S.*?)\s*$/.exec(line);
      if (filePropMatch) {
        currentEntry.file = strip(filePropMatch[1]);
      }
    }
  }
  if (currentEntry) {
    entries.push({ start: currentEntry.start, end: verseEnd, file: currentEntry.file });
  }

  const indexToDelete = entries.findIndex((e) => e.file === file);
  if (indexToDelete < 0) return markdown;

  const toDelete = entries[indexToDelete];

  // Wenn dies der einzige Eintrag für diesen Vers war: die gesamte Vers-Sektion entfernen
  if (entries.length <= 1) {
    lines.splice(keyLine, verseEnd - keyLine);
  } else {
    // Nur die Zeilen dieses Eintrags entfernen
    lines.splice(toDelete.start, toDelete.end - toDelete.start);
  }

  return together(lines);
}
