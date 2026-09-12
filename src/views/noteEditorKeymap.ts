import type { Modifier, Scope } from "obsidian";

/**
 * Die Tastenkürzel des Notiz-Editors im Studienbereich — an einer Stelle.
 *
 * Dieselben sechs Kürzel wurden an vier Stellen abgefangen: in der Scope der
 * Bibel-Ansicht, in einer eigenen Scope des Studienbereichs, in einem Zuhörer
 * am Fenster und in einem am Textfeld. Rund zweihundert fast gleiche Zeilen,
 * die schon auseinandergelaufen waren — die eine Fassung prüfte nur, ob ein
 * Entwurf offen ist, die andere zusätzlich, ob der Fokus wirklich im Feld
 * steht.
 *
 * Die vier Stellen bleiben. Sie sind nicht aus Versehen entstanden: Obsidian
 * fing `Mod+B`, `Mod+K` und `Tab` vorher global ab, und welche der Schichten
 * das am Ende verhindert, lässt sich nur in Obsidian selbst feststellen, nicht
 * hier. Was hier zusammenläuft, ist die Frage *welche Taste was tut* — sie
 * wird jetzt einmal beantwortet statt viermal.
 *
 * Die Reihenfolge der Prüfungen im Ereignis ist wesentlich: `key` meldet unter
 * einem anderen Tastaturlayout etwas anderes als `code`, und der Ziffernblock
 * meldet `NumpadEnter` statt `Enter`. Beide Wege werden geprüft, damit das
 * Kürzel auf einer Schweizer Tastatur genauso greift wie auf einer deutschen.
 */

/** Was der Editor können muss, damit die Kürzel etwas zu tun haben. */
export interface NoteEditorHost {
  speichereEntwurf(): Promise<void>;
  verwirfEntwurf(): Promise<void>;
  formatiereFett(): void;
  formatiereKursiv(): void;
  formatiereLink(): void;
  fuegeTabEin(): void;
}

interface Kuerzel {
  /** Modifikatoren für `Scope.register`. */
  scopeMod: Modifier[];
  /** Tastenbezeichnungen für `Scope.register` — Gross und klein einzeln. */
  scopeTasten: string[];
  /** Trifft dieses rohe Tastaturereignis das Kürzel? */
  passt(ereignis: KeyboardEvent): boolean;
  fuehreAus(host: NoteEditorHost): void;
}

/** Die Befehlstaste auf dem Mac, Strg überall sonst. */
function mod(ereignis: KeyboardEvent): boolean {
  return ereignis.metaKey || ereignis.ctrlKey;
}

/** Ein Buchstabenkürzel, unabhängig von Layout und Gross-/Kleinschreibung. */
function buchstabe(ereignis: KeyboardEvent, klein: string, code: string): boolean {
  return mod(ereignis) && ((ereignis.key ?? "").toLowerCase() === klein || ereignis.code === code);
}

export const EDITOR_KUERZEL: Kuerzel[] = [
  {
    scopeMod: ["Mod"],
    scopeTasten: ["Enter"],
    passt: (e) =>
      mod(e) && (e.key === "Enter" || e.code === "Enter" || e.code === "NumpadEnter"),
    fuehreAus: (host) => void host.speichereEntwurf(),
  },
  {
    scopeMod: [],
    scopeTasten: ["Escape"],
    passt: (e) => e.key === "Escape" || e.code === "Escape",
    fuehreAus: (host) => void host.verwirfEntwurf(),
  },
  {
    scopeMod: ["Mod"],
    scopeTasten: ["b", "B"],
    passt: (e) => buchstabe(e, "b", "KeyB"),
    fuehreAus: (host) => host.formatiereFett(),
  },
  {
    scopeMod: ["Mod"],
    scopeTasten: ["i", "I"],
    passt: (e) => buchstabe(e, "i", "KeyI"),
    fuehreAus: (host) => host.formatiereKursiv(),
  },
  {
    scopeMod: ["Mod"],
    scopeTasten: ["k", "K"],
    passt: (e) => buchstabe(e, "k", "KeyK"),
    fuehreAus: (host) => host.formatiereLink(),
  },
  {
    scopeMod: [],
    scopeTasten: ["Tab"],
    passt: (e) => e.key === "Tab" || e.code === "Tab",
    fuehreAus: (host) => host.fuegeTabEin(),
  },
];

/**
 * Hängt die Kürzel in eine Obsidian-Scope.
 *
 * `host` wird bei jedem Anschlag neu erfragt: die Bibel-Ansicht baut ihre
 * Scope im Konstruktor auf, den Studienbereich gibt es zu dem Zeitpunkt noch
 * nicht. `aktiv` entscheidet, ob das Kürzel überhaupt greift — steht kein
 * Entwurf offen, gibt der Rückruf `undefined` zurück und Obsidian reicht die
 * Taste an seine eigenen Befehle weiter.
 */
export function registriereEditorKuerzel(
  scope: Scope,
  host: () => NoteEditorHost | null,
  aktiv: () => boolean,
): void {
  for (const kuerzel of EDITOR_KUERZEL) {
    for (const taste of kuerzel.scopeTasten) {
      scope.register(kuerzel.scopeMod, taste, (ereignis: KeyboardEvent) => {
        const ziel = host();
        if (!ziel || !aktiv()) return;
        ereignis.preventDefault();
        kuerzel.fuehreAus(ziel);
        return false;
      });
    }
  }
}

/**
 * Behandelt ein rohes `keydown` — für die Zuhörer am Fenster und am Textfeld.
 *
 * Liefert `true`, wenn die Taste verbraucht wurde. Die Ausbreitung wird dabei
 * vollständig gestoppt, auch zu weiteren Zuhörern am selben Element: sonst
 * fängt eine der anderen drei Schichten dasselbe Kürzel ein zweites Mal ab und
 * der Text wird doppelt formatiert.
 */
export function behandleEditorTaste(
  ereignis: KeyboardEvent,
  host: NoteEditorHost | null,
  aktiv: () => boolean,
): boolean {
  if (ereignis.defaultPrevented) return false;
  if (!host || !aktiv()) return false;

  const kuerzel = EDITOR_KUERZEL.find((k) => k.passt(ereignis));
  if (!kuerzel) return false;

  ereignis.preventDefault();
  ereignis.stopPropagation();
  ereignis.stopImmediatePropagation();
  kuerzel.fuehreAus(host);
  return true;
}
