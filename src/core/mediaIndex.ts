/**
 * Der Medien-Index: welche Datei gehört zu welchem Vers.
 *
 * Aufbau von Resources/Bibel/Medien/medien-index.md:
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
 * Zwei Entscheidungen prägen diese Datei:
 *
 * 1. Gelesen wird nachsichtig, Zeile für Zeile. Was nicht verstanden wird,
 *    wird übersprungen statt zum Abbruch zu führen.
 *
 * 2. Geschrieben wird ausschliesslich durch Einfügen. Die Datei wird nie aus
 *    einer geparsten Struktur neu gebaut — sonst gingen Kommentare, eigene
 *    Felder und Reihenfolge verloren, und ein Missverständnis beim Lesen
 *    würde stillschweigend Einträge löschen.
 */

export interface MediaEntry {
  /** Vault-Pfad der Datei. */
  file: string;
  /** Anzeigename; fehlt er, wird der Dateiname genommen. */
  title?: string;
}

export type MediaKind = "image" | "audio" | "video" | "pdf" | "other";

const BILD = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"];
const AUDIO = ["mp3", "m4a", "wav", "ogg", "flac", "aac", "opus"];
const VIDEO = ["mp4", "mkv", "mov", "webm", "avi"];

/** Ordnet eine Datei nach ihrer Endung ein. */
export function mediaKind(pfad: string): MediaKind {
  const endung = pfad.split(".").pop()?.toLowerCase() ?? "";
  if (BILD.includes(endung)) return "image";
  if (AUDIO.includes(endung)) return "audio";
  if (VIDEO.includes(endung)) return "video";
  if (endung === "pdf") return "pdf";
  return "other";
}

/** Anzeigename einer Datei, wenn kein Titel hinterlegt ist. */
export function fallbackTitle(pfad: string): string {
  const name = pfad.split("/").pop() ?? pfad;
  return name.replace(/\.[^.]+$/, "");
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/;

/**
 * Der YAML-Teil einer Datei, oder `null`, wenn sie keine Frontmatter hat.
 *
 * Nach aussen gegeben, damit der Adapter das Ergebnis eines Einfügens von
 * einem echten YAML-Leser prüfen lassen kann statt von diesem Modul selbst.
 */
export function frontmatterOf(markdown: string): string | null {
  const teil = teile(markdown);
  return teil.hatFrontmatter ? teil.yaml : null;
}

/** Trennt Frontmatter und Rumpf. */
function teile(markdown: string): { yaml: string; rumpf: string; hatFrontmatter: boolean } {
  const treffer = FRONTMATTER.exec(markdown);
  if (!treffer) return { yaml: "", rumpf: markdown, hatFrontmatter: false };
  return {
    yaml: treffer[1],
    rumpf: markdown.slice(treffer[0].length),
    hatFrontmatter: true,
  };
}

/**
 * Entfernt umschliessende Anführungszeichen.
 *
 * Die Maskierung muss genau die Umkehrung von `zitiere` sein — auch für den
 * Rückstrich. Wurde er hier stehen gelassen, kam ein Pfad anders zurück, als
 * er hineingeschrieben wurde; `hasMediaEntry` traf ihn dann nicht mehr und
 * dieselbe Datei landete ein zweites Mal im Index.
 */
function entkleide(wert: string): string {
  const getrimmt = wert.trim();
  if (
    (getrimmt.startsWith('"') && getrimmt.endsWith('"') && getrimmt.length > 1) ||
    (getrimmt.startsWith("'") && getrimmt.endsWith("'") && getrimmt.length > 1)
  ) {
    return getrimmt.slice(1, -1).replace(/\\(["\\\\])/g, "$1");
  }
  return getrimmt;
}

/** Setzt Anführungszeichen, damit auch Doppelpunkte im Wert sicher sind. */
export function zitiere(wert: string): string {
  return `"${wert.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Liest den Index.
 *
 * Schlüssel bleiben so, wie sie in der Datei stehen — die Zuordnung zu einem
 * Vers übernimmt der Aufrufer über den Referenz-Parser, damit "1Mo 49:14" und
 * "1. Mose 49:14" gleichermassen treffen.
 */
export function parseMediaIndex(markdown: string): Map<string, MediaEntry[]> {
  const ergebnis = new Map<string, MediaEntry[]>();
  const { yaml } = teile(markdown);
  if (!yaml) return ergebnis;

  // Der Schlüssel darf selbst Doppelpunkte enthalten ("1Mo 1:2:"). Strenges
  // YAML verlangt dort Anführungszeichen, von Hand geschrieben fehlen sie
  // aber leicht — der genügsame Ausdruck greift bis zum letzten Doppelpunkt.
  const zeilen = yaml.split(/\r?\n/);
  let imBlock = false;
  let schluessel: string | null = null;
  let aktuell: MediaEntry | null = null;

  const ablegen = () => {
    if (schluessel && aktuell) {
      const liste = ergebnis.get(schluessel) ?? [];
      liste.push(aktuell);
      ergebnis.set(schluessel, liste);
    }
    aktuell = null;
  };

  for (const zeile of zeilen) {
    if (/^media_attachments\s*:/.test(zeile)) {
      imBlock = true;
      continue;
    }
    if (!imBlock) continue;

    // Ein Feld ohne Einrückung beendet den Block.
    if (zeile.trim() !== "" && !/^\s/.test(zeile)) {
      ablegen();
      imBlock = false;
      continue;
    }
    if (zeile.trim() === "" || zeile.trim().startsWith("#")) continue;

    const versSchluessel = /^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(zeile);
    if (versSchluessel) {
      ablegen();
      schluessel = entkleide(versSchluessel[1]);
      continue;
    }

    const eintrag = /^\s+-\s+file\s*:\s*(.+?)\s*$/.exec(zeile);
    if (eintrag) {
      ablegen();
      aktuell = { file: entkleide(eintrag[1]) };
      continue;
    }

    const titel = /^\s+title\s*:\s*(.+?)\s*$/.exec(zeile);
    if (titel && aktuell) {
      aktuell.title = entkleide(titel[1]);
      continue;
    }
  }
  ablegen();

  return ergebnis;
}

/** Steht die Datei bereits unter diesem Schlüssel? */
export function hasMediaEntry(
  index: Map<string, MediaEntry[]>,
  schluessel: string,
  datei: string,
): boolean {
  return (index.get(schluessel) ?? []).some((e) => e.file === datei);
}

/**
 * Fügt einen Eintrag ein und gibt die vollständige Datei zurück.
 *
 * Bestehende Zeilen werden nicht angefasst. Gibt es den Versschlüssel schon,
 * wird der neue Eintrag hinter dessen letzten gehängt; sonst kommt ein neuer
 * Block ans Ende von `media_attachments`.
 *
 * Ist die Datei bereits eingetragen, bleibt alles unverändert.
 */
export function addMediaEntry(
  markdown: string,
  schluessel: string,
  datei: string,
  titel?: string,
): string {
  if (hasMediaEntry(parseMediaIndex(markdown), schluessel, datei)) return markdown;

  const zeilenFuer = (schluesselEinzug: string, eintragEinzug: string) => {
    const raus = [`${eintragEinzug}- file: ${zitiere(datei)}`];
    if (titel) raus.push(`${eintragEinzug}  title: ${zitiere(titel)}`);
    return { schluesselZeile: `${schluesselEinzug}${zitiere(schluessel)}:`, eintrag: raus };
  };

  const vorgabe = zeilenFuer("  ", "    ");

  const { yaml, rumpf, hatFrontmatter } = teile(markdown);

  // Fall 1: noch gar kein Frontmatter.
  if (!hatFrontmatter) {
    const kopf = [
      "---",
      "media_attachments:",
      vorgabe.schluesselZeile,
      ...vorgabe.eintrag,
      "---",
      "",
    ].join("\n");
    return markdown.trim() === "" ? kopf : `${kopf}\n${markdown}`;
  }

  const zeilen = yaml.split(/\r?\n/);
  // Zeilenenden der Datei beibehalten. Eine mit CRLF geschriebene Datei soll
  // nicht dadurch gemischte Enden bekommen, dass hier eine Zeile dazukommt.
  const eol = yaml.includes("\r\n") ? "\r\n" : "\n";
  const zusammen = (z: string[]) => `---${eol}${z.join(eol)}${eol}---${eol}${rumpf}`;
  const blockStart = zeilen.findIndex((z) => /^media_attachments\s*:/.test(z));

  // Fall 2: Frontmatter ohne media_attachments.
  if (blockStart < 0) {
    zeilen.push("media_attachments:", vorgabe.schluesselZeile, ...vorgabe.eintrag);
    return zusammen(zeilen);
  }

  // Steht rechts vom Doppelpunkt schon ein Wert, ist der Block keine
  // Blockabbildung, sondern eine Fluss-Abbildung ("media_attachments: {}").
  // Eine eingerückte Zeile darunter wäre dann ungültiges YAML — und zerstörte
  // die gesamte Frontmatter der Datei, samt aller anderen Felder.
  const wertRechts = /^media_attachments\s*:(.*)$/.exec(zeilen[blockStart])?.[1].trim() ?? "";
  if (wertRechts !== "") {
    // Die leere Fluss-Abbildung bedeutet dasselbe wie ein leerer Block und
    // darf deshalb umgeschrieben werden. Alles andere bleibt unangetastet.
    if (wertRechts !== "{}") return markdown;
    zeilen[blockStart] = "media_attachments:";
  }

  // Ende des Blocks suchen: die erste Zeile ohne Einrückung danach.
  let blockEnde = zeilen.length;
  for (let i = blockStart + 1; i < zeilen.length; i++) {
    if (zeilen[i].trim() !== "" && !/^\s/.test(zeilen[i])) {
      blockEnde = i;
      break;
    }
  }

  // Fall 3: Versschlüssel steht schon da — dahinter einfügen.
  let schluesselZeile = -1;
  for (let i = blockStart + 1; i < blockEnde; i++) {
    const treffer = /^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(zeilen[i]);
    if (treffer && entkleide(treffer[1]) === schluessel) {
      schluesselZeile = i;
      break;
    }
  }

  if (schluesselZeile >= 0) {
    let einfuegeStelle = schluesselZeile + 1;
    // Die Einrückung der vorhandenen Einträge übernehmen. Wer von Hand mit
    // sechs Leerzeichen geschrieben hat, bekäme sonst eine Liste mit zwei
    // verschiedenen Einrückungen — und damit ungültiges YAML.
    let eintragEinzug: string | null = null;
    for (let i = schluesselZeile + 1; i < blockEnde; i++) {
      // Ein weiterer Versschlüssel beendet den eigenen Abschnitt.
      if (/^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.test(zeilen[i])) break;
      if (zeilen[i].trim() === "") break;
      const strich = /^(\s+)-\s/.exec(zeilen[i]);
      if (strich && eintragEinzug === null) eintragEinzug = strich[1];
      einfuegeStelle = i + 1;
    }
    const einzugDesSchluessels = /^(\s*)/.exec(zeilen[schluesselZeile])?.[1] ?? "  ";
    const gewaehlt = zeilenFuer(einzugDesSchluessels, eintragEinzug ?? `${einzugDesSchluessels}  `);
    zeilen.splice(einfuegeStelle, 0, ...gewaehlt.eintrag);
  } else {
    // Fall 4: neuer Versschlüssel ans Blockende, in der Einrückung der
    // vorhandenen Schlüssel.
    let einzugDesSchluessels: string | null = null;
    let eintragEinzug: string | null = null;
    for (let i = blockStart + 1; i < blockEnde; i++) {
      if (einzugDesSchluessels === null) {
        const key = /^(\s{1,4})(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(zeilen[i]);
        if (key) einzugDesSchluessels = key[1];
      }
      if (eintragEinzug === null) {
        const strich = /^(\s+)-\s/.exec(zeilen[i]);
        if (strich) eintragEinzug = strich[1];
      }
    }
    const kEinzug = einzugDesSchluessels ?? "  ";
    const gewaehlt = zeilenFuer(kEinzug, eintragEinzug ?? `${kEinzug}  `);
    zeilen.splice(blockEnde, 0, gewaehlt.schluesselZeile, ...gewaehlt.eintrag);
  }

  return zusammen(zeilen);
}

/** Grundgerüst für eine neu angelegte Indexdatei. */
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
