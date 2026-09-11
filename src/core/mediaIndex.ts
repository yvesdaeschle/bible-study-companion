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
 * Zwei Entscheidungen prägen diese Datei, und sie sind nicht symmetrisch:
 *
 * 1. **Geschrieben wird ausschliesslich durch Einfügen.** Die Datei wird nie
 *    aus einer geparsten Struktur neu gebaut — sonst gingen Kommentare, eigene
 *    Felder und Reihenfolge verloren, und ein Missverständnis beim Lesen
 *    würde stillschweigend Einträge löschen. Das bleibt.
 *
 * 2. **Gelesen wird mit einem echten YAML-Leser.** Hier stand einmal ein
 *    eigener, zeilenweiser Parser. Er war nachsichtig, aber er sah nur, was
 *    er selbst geschrieben hätte: ein von Hand gesetzter Eintrag mit `title`
 *    vor `file` war für ihn unsichtbar — und weil er ihn nicht fand, trug das
 *    Plugin dieselbe Datei ein zweites Mal ein. Das Lesen muss nicht
 *    selbstgebaut sein; Obsidian bringt einen Parser mit. Deshalb nimmt
 *    `readMediaAttachments` eine bereits geparste Frontmatter entgegen, und
 *    das Parsen selbst geschieht im Adapter.
 *
 * Der Kern bleibt dadurch frei von Obsidian — und frei von einem YAML-Parser,
 * der nur so tut als ob.
 */

import { entkleide, zitiere } from "./yaml";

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

// Zitieren und Entkleiden sind nicht Sache des Medien-Index, sondern der
// Regel, nach der hier überhaupt YAML geschrieben wird — siehe core/yaml.ts.
export { zitiere } from "./yaml";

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
 * Liest den Block `media_attachments` aus einer bereits geparsten Frontmatter.
 *
 * Was hier ankommt, hat ein echter YAML-Leser erzeugt — die Struktur stimmt
 * also, aber sie kommt aus einer Datei, die von Hand bearbeitet werden darf.
 * Deshalb wird jeder Wert geprüft statt geglaubt, und was nicht passt, fällt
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

  for (const [schluessel, wert] of Object.entries(block as Record<string, unknown>)) {
    const eintraege = leseEintraege(wert);
    if (eintraege.length === 0) continue;
    // Zwei Schlüssel können nach YAML verschieden sein und trotzdem hierher
    // zusammenfallen (etwa nach einer Normalisierung durch den Aufrufer).
    ergebnis.set(schluessel, [...(ergebnis.get(schluessel) ?? []), ...eintraege]);
  }
  return ergebnis;
}

/**
 * Die Einträge eines Versschlüssels.
 *
 * Erlaubt sind die Liste von Abbildungen, die das Plugin selbst schreibt, ein
 * einzelner Eintrag ohne Liste, und der blosse Dateiname als Zeichenkette —
 * alles drei sind Formen, die von Hand naheliegen. Auf die Reihenfolge von
 * `file` und `title` kommt es nicht an.
 */
function leseEintraege(wert: unknown): MediaEntry[] {
  const liste = Array.isArray(wert) ? wert : [wert];
  const ergebnis: MediaEntry[] = [];

  for (const roh of liste) {
    if (typeof roh === "string") {
      if (roh.trim()) ergebnis.push({ file: roh.trim() });
      continue;
    }
    if (!roh || typeof roh !== "object") continue;

    const eintrag = roh as Record<string, unknown>;
    const datei = eintrag.file;
    if (typeof datei !== "string" || !datei.trim()) continue;

    const titel = eintrag.title;
    ergebnis.push(
      typeof titel === "string" && titel.trim()
        ? { file: datei.trim(), title: titel.trim() }
        : { file: datei.trim() },
    );
  }
  return ergebnis;
}

/**
 * Meinen zwei geschriebene Schlüssel denselben Vers?
 *
 * Ohne Auskunft von aussen bleibt es bei Zeichengleichheit. Der Adapter
 * reicht die Kanonisierung über den Referenz-Parser herein — nur so trifft
 * `1Mo 49:14` auch einen von Hand als `1. Mose 49,14` geschriebenen Block,
 * statt einen zweiten daneben anzulegen.
 */
export type SchluesselVergleich = (a: string, b: string) => boolean;

const ZEICHENGLEICH: SchluesselVergleich = (a, b) => a === b;

/** Steht die Datei bereits unter einem Schlüssel, der diesen Vers meint? */
export function hasMediaEntry(
  index: Map<string, MediaEntry[]>,
  schluessel: string,
  datei: string,
  gleicherVers: SchluesselVergleich = ZEICHENGLEICH,
): boolean {
  for (const [vorhandener, eintraege] of index) {
    if (!gleicherVers(vorhandener, schluessel)) continue;
    if (eintraege.some((e) => e.file === datei)) return true;
  }
  return false;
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
  /**
   * Was schon im Index steht, gelesen mit einem echten YAML-Leser.
   *
   * Bewusst von aussen und nicht hier drin ermittelt: ein Schreiber, der sein
   * eigenes Lesen bestätigt, bestätigt nur, dass beide dieselbe
   * Fehlvorstellung haben. Genau daran ist ein von Hand gesetzter Eintrag
   * vorbeigerutscht und ein zweites Mal geschrieben worden.
   */
  vorhanden: Map<string, MediaEntry[]>,
  schluessel: string,
  datei: string,
  titel?: string,
  gleicherVers: SchluesselVergleich = ZEICHENGLEICH,
): string {
  if (hasMediaEntry(vorhanden, schluessel, datei, gleicherVers)) return markdown;

  const zeilenFuer = (schluesselEinzug: string, eintragEinzug: string) => {
    const raus = [`${eintragEinzug}- file: ${zitiere(datei)}`];
    if (titel) raus.push(`${eintragEinzug}  title: ${zitiere(titel)}`);
    return { schluesselZeile: `${schluesselEinzug}${zitiere(schluessel)}:`, eintrag: raus };
  };

  const vorgabe = zeilenFuer("  ", "    ");

  const { yaml, rumpf, hatFrontmatter } = teile(markdown);

  /*
   * Fall 1: noch gar kein Frontmatter — davor ein Riegel.
   *
   * `teile` sagt „keine Frontmatter“ auch dann, wenn die Datei mit `---`
   * beginnt, der Abschluss aber fehlt. Ohne diese Prüfung setzte der Einfüger
   * eine ganze neue Frontmatter davor, und die angefangene rutschte samt
   * ihrer Einträge in den Rumpf: nichts ging verloren, aber der Index sah die
   * Einträge nicht mehr und legte sie beim nächsten Mal ein zweites Mal an.
   * `bleibtLesbar` konnte das nicht auffangen — es hat vorher nichts zu lesen
   * gefunden und deshalb nichts zu bewahren.
   *
   * Eine Datei, die so aussieht, ist beschädigt. Sie gehört dem Nutzer.
   */
  if (!hatFrontmatter) {
    if (hatAngefangeneFrontmatter(markdown)) return markdown;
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

  // Fall 3: Ein Schlüssel, der denselben Vers meint, steht schon da —
  // dahinter einfügen. Verglichen wird über den Vers und nicht über die
  // Zeichenkette: sonst bekäme ein von Hand als "1. Mose 49:14" notierter
  // Block einen zweiten namens "1Mo 49:14" daneben, und dieselbe Datei
  // stünde danach zweimal im Studienbereich.
  let schluesselZeile = -1;
  for (let i = blockStart + 1; i < blockEnde; i++) {
    const treffer = /^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(zeilen[i]);
    if (treffer && gleicherVers(entkleide(treffer[1]), schluessel)) {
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

/**
 * Beginnt die Datei mit `---`, ohne dass die Frontmatter abgeschlossen wird?
 *
 * Für `teile` ist das dasselbe wie „gar keine Frontmatter“, und der Unterschied
 * ist folgenschwer: im einen Fall darf eine Frontmatter angelegt werden, im
 * anderen stünde danach eine angefangene mitten im Rumpf.
 */
export function hatAngefangeneFrontmatter(markdown: string): boolean {
  if (!/^---\r?\n/.test(markdown)) return false;
  return !FRONTMATTER.test(markdown);
}

/**
 * Steht rechts von `media_attachments:` ein Wert in derselben Zeile?
 *
 * `media_attachments: { "Mt 24:14": [] }` und `media_attachments: *anker` sind
 * gültiges YAML, aber der zeilenweise Einfüger kann darunter nichts einrücken,
 * ohne die Frontmatter zu zerlegen. Er lässt die Datei deshalb unangetastet —
 * und der Aufrufer kann mit dieser Auskunft sagen, *warum* nichts geschrieben
 * wurde, statt es bei „hat eine Form, die das Einfügen nicht beherrscht" zu
 * belassen. Die leere Abbildung `{}` zählt nicht mit: die darf umgeschrieben
 * werden, sie bedeutet dasselbe wie ein leerer Block.
 */
export function istFlussAbbildung(markdown: string): boolean {
  const { yaml, hatFrontmatter } = teile(markdown);
  if (!hatFrontmatter) return false;
  for (const zeile of yaml.split(/\r?\n/)) {
    const treffer = /^media_attachments\s*:(.*)$/.exec(zeile);
    if (!treffer) continue;
    const rechts = treffer[1].trim();
    return rechts !== "" && rechts !== "{}";
  }
  return false;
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

/**
 * Entfernt einen Eintrag aus dem Medien-Index und gibt die modifizierte Datei zurück.
 *
 * Sucht die Zeile(n) des Eintrags unter dem angegebenen Vers.
 * Bleibt der Versschlüssel danach ohne Einträge, wird auch der Schlüssel entfernt.
 * Ist die Datei nicht eingetragen, bleibt alles unverändert.
 */
export function removeMediaEntry(
  markdown: string,
  vorhanden: Map<string, MediaEntry[]>,
  schluessel: string,
  datei: string,
  gleicherVers: SchluesselVergleich = ZEICHENGLEICH,
): string {
  if (!hasMediaEntry(vorhanden, schluessel, datei, gleicherVers)) return markdown;

  const { yaml, rumpf, hatFrontmatter } = teile(markdown);
  if (!hatFrontmatter) return markdown;

  const zeilen = yaml.split(/\r?\n/);
  const eol = yaml.includes("\r\n") ? "\r\n" : "\n";
  const zusammen = (z: string[]) => `---${eol}${z.join(eol)}${eol}---${eol}${rumpf}`;

  const blockStart = zeilen.findIndex((z) => /^media_attachments\s*:/.test(z));
  if (blockStart < 0) return markdown;

  // Ende des Blocks suchen
  let blockEnde = zeilen.length;
  for (let i = blockStart + 1; i < zeilen.length; i++) {
    if (zeilen[i].trim() !== "" && !/^\s/.test(zeilen[i])) {
      blockEnde = i;
      break;
    }
  }

  // Passenden Versschlüssel suchen
  let schluesselZeile = -1;
  for (let i = blockStart + 1; i < blockEnde; i++) {
    const treffer = /^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(zeilen[i]);
    if (treffer && gleicherVers(entkleide(treffer[1]), schluessel)) {
      schluesselZeile = i;
      break;
    }
  }
  if (schluesselZeile < 0) return markdown;

  // Bereich dieses Verses finden
  let versEnde = blockEnde;
  for (let i = schluesselZeile + 1; i < blockEnde; i++) {
    if (/^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.test(zeilen[i])) {
      versEnde = i;
      break;
    }
  }

  // Die einzelnen Einträge parsen
  interface EintragBereich {
    start: number;
    ende: number;
    datei: string;
  }
  const eintraege: EintragBereich[] = [];
  let aktuellerEintrag: { start: number; datei: string } | null = null;

  for (let i = schluesselZeile + 1; i < versEnde; i++) {
    const zeile = zeilen[i];
    // Eintrag beginnt mit Strich
    const strichTreffer = /^\s*-\s+(.*)$/.exec(zeile);
    if (strichTreffer) {
      if (aktuellerEintrag) {
        eintraege.push({ start: aktuellerEintrag.start, ende: i, datei: aktuellerEintrag.datei });
      }
      const rest = strichTreffer[1].trim();
      const fileMatch = /^file:\s*(".*?"|'.*?'|\S.*?)\s*$/.exec(rest);
      const gefundeneDatei = fileMatch ? entkleide(fileMatch[1]) : entkleide(rest);
      aktuellerEintrag = { start: i, datei: gefundeneDatei };
    } else if (aktuellerEintrag) {
      const filePropMatch = /^\s+file:\s*(".*?"|'.*?'|\S.*?)\s*$/.exec(zeile);
      if (filePropMatch) {
        aktuellerEintrag.datei = entkleide(filePropMatch[1]);
      }
    }
  }
  if (aktuellerEintrag) {
    eintraege.push({ start: aktuellerEintrag.start, ende: versEnde, datei: aktuellerEintrag.datei });
  }

  const indexZuLoeschen = eintraege.findIndex((e) => e.datei === datei);
  if (indexZuLoeschen < 0) return markdown;

  const zuLoeschen = eintraege[indexZuLoeschen];

  // Wenn dies der einzige Eintrag für diesen Vers war: die gesamte Vers-Sektion entfernen
  if (eintraege.length <= 1) {
    zeilen.splice(schluesselZeile, versEnde - schluesselZeile);
  } else {
    // Nur die Zeilen dieses Eintrags entfernen
    zeilen.splice(zuLoeschen.start, zuLoeschen.ende - zuLoeschen.start);
  }

  return zusammen(zeilen);
}
