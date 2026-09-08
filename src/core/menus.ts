import type { HighlightColor, ScriptureRef } from "./types";
import type { LanguageCode } from "./languageService";
import { formatRef } from "./referenceParser";
import { jwLibraryUrl, wolUrl, translationLabel } from "./languageService";
import { buildLink } from "./insertBuilders";

/**
 * Was die drei Kontextmenüs anbieten.
 *
 * *Welche* Einträge ein Menü hat, in welcher Reihenfolge, welcher davon
 * gefährlich ist und welcher Text beim Kopieren herauskommt — das sind
 * Entscheidungen. Sie lagen bisher mitten in `BibleReaderView` zwischen dem
 * Zeichnen des Kapitels und dem Schreiben in die Datei, und kein Test hat sie
 * je angesehen, obwohl über sie der gesamte Schreibpfad läuft.
 *
 * Möglich ist das, weil ein Menüeintrag nichts *tut*: er trägt einen Rückruf,
 * den der Aufrufer mitbringt. Das Bauen der Leiste bleibt in `ui/Popover.ts`,
 * das Ausführen in der Ansicht.
 */

export interface PopoverAction {
  kind: "icon";
  icon: string;
  label: string;
  danger?: boolean;
  run: () => void;
}

export interface PopoverColors {
  kind: "colors";
  /** Die Farbe, die als aktiv markiert wird. */
  active?: HighlightColor;
  run: (farbe: HighlightColor) => void;
}

export interface PopoverDivider {
  kind: "divider";
}

export type PopoverEntry = PopoverAction | PopoverColors | PopoverDivider;

// --------------------------------------------------------------- Menü 1

/** Klick auf die Versnummer. */
export interface VersMenue {
  stelle: ScriptureRef;
  sprache: LanguageCode;
  notizAnlegen(): void;
  mediumAnhaengen(): void;
  oeffneExtern(url: string): void;
  /** Bekommt den fertigen Text und die Meldung, die danach erscheinen soll. */
  kopiere(text: string, meldung: string): void;
  /** Markiert den ganzen Vers — der Aufrufer fragt nach, wenn dabei etwas wegfiele. */
  faerbeVers(farbe: HighlightColor): void;
}

export function versMenue(m: VersMenue): PopoverEntry[] {
  // Derselbe Link, den auch das Quick-Insert-Modal einfügt. Der Anker zeigt
  // auf den Anfangsvers, der Anzeigetext auf die Kurzform.
  const link = buildLink(m.stelle);

  return [
    {
      kind: "icon",
      icon: "notebook-pen",
      label: "Notiz zum Vers",
      run: () => m.notizAnlegen(),
    },
    {
      kind: "icon",
      icon: "paperclip",
      label: "Datei oder Bild anhängen",
      run: () => m.mediumAnhaengen(),
    },
    {
      kind: "icon",
      icon: "smartphone",
      label: "In JW Library öffnen",
      run: () => m.oeffneExtern(jwLibraryUrl(m.stelle, m.sprache)),
    },
    {
      kind: "icon",
      icon: "globe",
      label: "Auf wol.jw.org öffnen",
      run: () => m.oeffneExtern(wolUrl(m.stelle, m.sprache)),
    },
    {
      kind: "icon",
      icon: "link",
      label: "Link kopieren",
      run: () => m.kopiere(link, `Kopiert: ${link}`),
    },
    { kind: "divider" },
    { kind: "colors", run: (farbe) => m.faerbeVers(farbe) },
  ];
}

// --------------------------------------------------------------- Menü 2

/** Text im Vers ausgewählt. */
export interface AuswahlMenue {
  stelle: ScriptureRef;
  sprache: LanguageCode;
  /** Der ausgewählte Klartext, bereits von Leerraum befreit. */
  auswahl: string;
  faerbeAuswahl(farbe: HighlightColor): void;
  notizAusAuswahl(): void;
  kopiere(text: string, meldung: string): void;
}

/** Zitat mit Quellenangabe, so wie es in eine fremde Notiz gehört. */
export function zitatMitQuelle(
  auswahl: string,
  stelle: ScriptureRef,
  sprache: LanguageCode,
): string {
  return `„${auswahl}“ — ${formatRef(stelle)} (${translationLabel(sprache)})`;
}

export function auswahlMenue(m: AuswahlMenue): PopoverEntry[] {
  return [
    // Die Farben zuerst: markieren ist das, was man mit einer Auswahl fast
    // immer will. Der Rest steht hinter dem Trenner.
    { kind: "colors", run: (farbe) => m.faerbeAuswahl(farbe) },
    { kind: "divider" },
    {
      kind: "icon",
      icon: "notebook-pen",
      label: "Notiz aus Auswahl",
      run: () => m.notizAusAuswahl(),
    },
    {
      kind: "icon",
      icon: "copy",
      label: "Mit Quellenangabe kopieren",
      run: () =>
        m.kopiere(
          zitatMitQuelle(m.auswahl, m.stelle, m.sprache),
          "Mit Quellenangabe kopiert.",
        ),
    },
  ];
}

// --------------------------------------------------------------- Menü 3

/** Klick auf eine bestehende Markierung. */
export interface MarkierungsMenue {
  /** Die Farbe, die die Markierung gerade hat — sie bekommt den Ring. */
  aktuelleFarbe: HighlightColor;
  faerbeMarkierung(farbe: HighlightColor): void;
  notizZurMarkierung(): void;
  entferneMarkierung(): void;
}

export function markierungsMenue(m: MarkierungsMenue): PopoverEntry[] {
  return [
    {
      kind: "colors",
      active: m.aktuelleFarbe,
      // Dieselbe Farbe noch einmal ist keine Änderung — und ein Schreibvorgang
      // ohne Änderung wäre einer zu viel in einer Bibeldatei.
      run: (farbe) => {
        if (farbe !== m.aktuelleFarbe) m.faerbeMarkierung(farbe);
      },
    },
    { kind: "divider" },
    {
      kind: "icon",
      icon: "notebook-pen",
      label: "Notiz zur Markierung",
      run: () => m.notizZurMarkierung(),
    },
    {
      kind: "icon",
      icon: "trash-2",
      label: "Markierung entfernen",
      danger: true,
      run: () => m.entferneMarkierung(),
    },
  ];
}
