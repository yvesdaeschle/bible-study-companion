/**
 * Werte in YAML schreiben.
 *
 * An zwei Stellen schreibt das Plugin YAML from Hand: in den Medien-Index und
 * in die Frontmatter einer neuen Versnotiz. Beide brauchen dieselbe Regel,
 * und beide haben sie einmal unvollständig gehabt — der Medien-Index liess
 * den Rückstrich stehen, die Versnotiz maskierte nur das Anführungszeichen.
 * Darum steht sie hier, einmal, mit Tests.
 */

/**
 * Setzt Anführungszeichen um einen Wert und maskiert, was darin nicht
 * unmaskiert stehen darf.
 *
 * Doppelt zitiert, weil das die einzige YAML-Form ist, in der sich alles
 * ausdrücken lässt: Doppelpunkte, Anführungszeichen, Rückstriche und
 * Zeilenumbrüche. Ein Zeilenumbruch im Wert würde die Zeile sonst beenden und
 * die Frontmatter zerlegen.
 */
export function zitiere(value: string): string {
  const maskiert = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t");
  return `"${maskiert}"`;
}

/**
 * Entfernt umschliessende Anführungszeichen.
 *
 * Die Maskierung muss genau die Umkehrung from `zitiere` sein — auch für den
 * Rückstrich. Wurde er stehen gelassen, kam ein Pfad anders zurück, als er
 * hineingeschrieben wurde; die Dublettenprüfung traf ihn dann nicht mehr und
 * dieselbe Datei landete ein zweites Mal im Index.
 */
export function strip(value: string): string {
  const getrimmt = value.trim();
  const doppelt = getrimmt.startsWith('"') && getrimmt.endsWith('"') && getrimmt.length > 1;
  const einfach = getrimmt.startsWith("'") && getrimmt.endsWith("'") && getrimmt.length > 1;
  if (!doppelt && !einfach) return getrimmt;

  const innen = getrimmt.slice(1, -1);
  // Einfach zitiert kennt YAML keine Rückstrich-Maskierung; dort steht `''`
  // für ein Anführungszeichen.
  if (einfach) return innen.replace(/''/g, "'");

  return innen.replace(/\\(["\\rnt])/g, (_ganz, zeichen: string) => {
    if (zeichen === "r") return "\r";
    if (zeichen === "n") return "\n";
    if (zeichen === "t") return "\t";
    return zeichen;
  });
}
