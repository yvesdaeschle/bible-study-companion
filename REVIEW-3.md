# Drittes Review — Bible Study Companion

Zehn neue Belegtests liegen als `BELEG.*.test.ts` im Baum. `npm test` ist
dadurch rot (10 von 699). Weg mit:

```bash
find src -name 'BELEG.*.test.ts' -delete && npm run build
```

Kein `src/`-Produktivcode wurde verändert; `git status` zeigt nur die neuen
Testdateien.

---

## Einschätzung

Der Schreibpfad in die Bibeldateien hält, und zwar nachweislich: alle 31 078
Verse des echten Vaults kommen aus `applyHighlight → removeHighlight` **und**
aus `highlightWholeVerse → removeHighlight` zeichengenau zurück, es gibt keinen
mehrzeiligen Vers, kein `==` im Bestand und keine CRLF-Datei. Was zwei Reviews
angesehen haben, ist in Ordnung. Der Schaden sitzt jetzt eine Etage höher: in
den *Übergängen* — zwischen zwei Index-Mechanismen, die je für sich richtig
sind; zwischen einem Entwurf und dem Verswechsel; zwischen dem, was das
Einstellungsfeld schreibt, und dem, was `mergeSettings` beim Laden repariert.
Der einzige echte Datenverlust, den ich gefunden habe, betrifft nicht die
Bibel, sondern die Inline-Bearbeitung: nach einem Speicherkonflikt geht der
Entwurf beim Schliessen der Ansicht verloren, während die Meldung „der Entwurf
bleibt stehen“ verspricht.

Und ein Befund über die Befunde: **von den beiden Leistungswächtern beisst
einer gar nicht und der andere nur in zwei von drei Läufen.** Der Nachtrag in
`PLAN.md` schreibt beiden zu, aus dem Fehler gelernt zu haben.

Auf meinen eigenen Vault würde ich es loslassen — nach B1, und mit `_Archive`
in der Ausschlussliste (siehe B12). Die riskanteste Operation ist besser
abgesichert als in den meisten Community-Plugins, die ich kenne.

---

## 1 · Was Daten des Nutzers verlieren kann

### B1 — Der Entwurf im Studienbereich geht verloren, obwohl er „stehen bleibt“
`src/views/StudyPane.ts:352` · `src/views/StudyPane.ts:552`

`sichereEntwurf()` steigt in zwei Fällen bewusst aus, ohne zu schreiben und
ohne `bearbeitet` zurückzusetzen: bei einem Schreibkonflikt und bei einem
leergeräumten Feld. Das ist richtig. Nur wird es aus `setVerse()` gerufen — und
`setVerse` zeichnet danach den *neuen* Vers. Dort gibt es die Karte nicht mehr,
in der die Textarea sass.

Drei Folgen, alle belegt in `src/__tests__/BELEG.studypane.konflikt.test.ts`:

1. Das Feld verschwindet vom Schirm. Der Entwurf steht nur noch in
   `this.entwurf` — sichtbar wird er wieder, wenn man zufällig auf denselben
   Vers zurückgeht. Das sagt niemand.
2. `refresh()` steigt von da an *immer* aus (`if (this.bearbeitet) { nachholen
   = true; return; }`). Der Studienbereich zieht nie mehr nach, bis der
   unsichtbare Entwurf zufällig geschlossen wird.
3. **`dispose()` verliert ihn endgültig.** `BibleReaderView.onClose` ruft
   `studium.dispose()` → `sichereEntwurf()` → Konflikt → Notice → return. Die
   Ansicht schliesst, das Objekt fällt weg, der Text ist fort. Dasselbe, wenn
   das Plugin abgeschaltet wird.

Belegausgabe:

```
Meldungen: [ '… wurde inzwischen anderswo geändert. Nicht gespeichert — Text sichern …' ]
bearbeitet noch: true
Entwurf noch im Speicher: "---\nverse: x\n---\n\nEine halbe Stunde Arbeit."
Datei danach: "---\nverse: x\n---\n\nVON AUSSEN."
```

**Was ich stattdessen täte.** Ein Entwurf, der nicht in seine Datei kann, muss
irgendwohin, wo er den Prozess überlebt — vor allem in `dispose()`. Am
billigsten: daneben schreiben, `<name>.konflikt-<zeitstempel>.md`, und das in
der Meldung nennen. Zusätzlich sollte `setVerse` bei einem gescheiterten
Sichern gar nicht erst den Vers wechseln (oder den Wechsel rückgängig machen),
statt das Feld unter der Hand wegzuziehen. Und `refresh()` sollte auf
„Bearbeitungsfeld *sichtbar*“ prüfen, nicht auf „`bearbeitet` gesetzt“.

---

## 2 · Was sich falsch verhält, ohne aufzufallen

### B2 — `buildAll` und `arbeiteAb` kreuzen sich; keins der beiden Netze fängt das
`src/indexers/VaultVerseIndexer.ts:104` · `:214`

Das zweite Review hat zwei Nebenläufigkeiten geschlossen: `buildAll` gegen sich
selbst (Laufnummer) und `arbeiteAb` gegen sich selbst (Reihe). **Gegeneinander
ist keins von beidem geschützt.** `buildAll` sammelt in eigene Maps und
übernimmt sie am Ende; alles, was in der Zwischenzeit in die *laufenden* Maps
geschrieben oder daraus entfernt wurde, ist danach weg. `buildAll()` läuft
ausserhalb von `this.reihe`.

Beleg `src/__tests__/BELEG.indexer.cross.test.ts`, beide Richtungen:

| Fall | erwartet | tatsächlich |
| --- | --- | --- |
| Notiz während des Neuaufbaus gelöscht | 119 | **120** — sie kommt als Erwähnung zurück, mit Karte, Abzeichen und „↗ In neuem Tab öffnen“ auf eine Datei, die es nicht gibt |
| Notiz während des Neuaufbaus geändert | 1 | **0** — der entprellte Durchgang hat richtig eingetragen (im Test geprüft), der Neuaufbau bügelt es weg. Bleibt falsch, bis die Datei erneut angefasst wird |

Wie gross das Fenster ist, habe ich gemessen
(`src/__tests__/BELEG.buildall.mess.test.ts`, echter Vault, Lesevorgänge im
Speicher):

```
Vault: 3885 Notizen, 11.3 MB — buildAll: 211 ms
```

Also einige hundert Millisekunden bis wenige Sekunden auf einer echten Platte.
Ausgelöst wird es von genau den Wegen, die es im Alltag gibt: `onLayoutReady`
plus eine anlaufende Synchronisation, oder eine geänderte Einstellung
(`main.ts:210` `ziehenNach → buildAll`) während im Vault noch getippt wird.

**Was ich stattdessen täte.** Ich habe die Reparatur ausprobiert; die
naheliegende Ein-Zeilen-Fassung (`buildAll` in `this.reihe` hängen) **reicht
nicht** — der Löschfall bleibt rot, weil `delete` synchron in `this.mentions`
greift, und der Abmelde-Test wird rot, weil `buildAllIntern` `abgemeldet` nicht
prüft. Was funktioniert (alle 7 Tests grün, inklusive der vier bestehenden):

* `buildAll` in `this.reihe` reihen, plus `if (this.abgemeldet) return;` am
  Anfang und in der Übernahme von `buildAllIntern`;
* ein Feld `aufbauLaeuft` und eine Liste `waehrendAufbau`, in die `vormerken`,
  `delete` und `rename` ihre Pfade legen, solange ein Aufbau läuft;
* nach der Übernahme der Maps diese Pfade einmal durch `entferne`/`indiziere`
  schicken.

### B3 — Quick-Insert fügt einen leeren Zitatblock ein
`src/modals/QuickInsertModal.ts:190`

`lese()` setzt `this.stelle` synchron, `this.verse` erst nach dem Dateizugriff.
`fuehreAus("quote")` prüft nur `this.stelle`. Wer die **vorbelegte** Stelle mit
`⇧↵` bestätigt, bevor die Kapiteldatei gelesen ist, bekommt:

```
> [!quote] 1. Mose 49:14, 15 (NWÜ)
>
```

Ohne Meldung, ohne Hinweis. Beleg `src/__tests__/BELEG.quickinsert.test.ts`,
40 ms Lesezeit — eine kalte Datei, ein Vault in der Cloud. Der zweite Test
zeigt, dass derselbe Aufruf mit abgewarteter Lesezeit den vollen Text liefert:
der Unterschied ist reines Timing. Ausgerechnet der schnellste Weg — Stelle im
Text markieren, Kürzel, bestätigen — ist der gefährdete, und für den ist die
Vorbelegung ja da.

**Was ich stattdessen täte.** `fuehreAus` das ausstehende `lese()` abwarten
lassen (ein `private ladeVersprechen: Promise<void>` neben `ladeLauf`), oder
bei `aktion === "quote" && this.verse.length === 0` mit einer Meldung abbrechen
statt einzufügen. Der leere Zweig in `buildQuote` (`insertBuilders.ts:76`) ist
für den Fall „Kapiteldatei fehlt“ gedacht und verdeckt hier den Fehler.

### B4 — Die Live-Vorschau frisst Einbettungssyntax in Codeblöcken
`src/editor/livePreviewEmbeds.ts:113`

`baueDekorationen` geht zeilenweise über das ganze Dokument und kennt keinen
Kontext. Ein `![[1. Mose 49#14-15]]` in einem umzäunten Codeblock oder in
Backticks wird durch die Karte ersetzt — im Blockfall sogar als
Block-Dekoration mitten im Zaun. Die **Leseansicht** zeigt an derselben Stelle
den Quelltext, weil der Nachbearbeiter im gerenderten `<code>` gar keinen
`.internal-embed` findet. Dieselbe Notiz sieht in beiden Ansichten anders aus.

Beleg `src/editor/BELEG.codeblock.test.ts`:

```
ersetzt: [ '![[1. Mose 49#14-15]]' ]   ← im ```markdown-Block
ersetzt: [ '![[1. Mose 49#14-15]]' ]   ← in `Backticks`
```

Das trifft ausgerechnet den, der im Vault aufschreiben will, wie die Syntax
lautet — also den Nutzer, der das README dieses Plugins nachbaut.

**Was ich stattdessen täte.** CodeMirrors `syntaxTree(state)` an der Position
befragen und alles überspringen, dessen Knotenname `inline-code`,
`codeblock`, `hmd-codeblock` oder `HyperMD-codeblock` enthält. Das ist die
übliche Prüfung in Obsidian-Erweiterungen und kostet je Fund einen
Baumdurchstieg, nicht einen je Zeile.

### B5 — Das Einstellungsfeld umgeht die Bereinigung, die `mergeSettings` leistet
`src/settings/SettingsTab.ts:135`

`pfadFeld().onChange` schreibt `wert` **roh** in die Einstellungen — nur der
komplett leere Wert fällt auf die Vorgabe zurück. `bereinigeOrdner` (führender
Schrägstrich, Leerraum) läuft ausschliesslich beim Laden. `chapterPath` fängt
nur den *abschliessenden* Schrägstrich ab.

Beleg `src/core/BELEG.pfadfeld.test.ts`:

```
"/Resources/Bibel" → "/Resources/Bibel/01 1. Mose/1. Mose 49.md" · isInsideBibleFolder: false
```

Wer den Pfad aus dem Finder oder aus einer anderen Einstellung hineinkopiert —
mit führendem Schrägstrich oder einem Leerzeichen hinten —, bekommt für **jedes
Kapitel** „wurde nicht gefunden. Stimmt der Bibel-Ordnerpfad in den
Einstellungen?“ und sieht im Feld einen Pfad, der richtig aussieht. Nebenher
liefert `isInsideBibleFolder` `false`, die 1251 Kapiteldateien laufen ab
sofort durch die Erwähnungssuche. Ein Neustart von Obsidian repariert es
lautlos — und macht den Fehler dadurch noch schwerer zu greifen.

**Was ich stattdessen täte.** `bereinigeOrdner`/`bereinigePfad` aus
`core/settings.ts` exportieren und in `pfadFeld().onChange` benutzen. Dann ist
die Regel an einer Stelle, und die vorhandenen Tests decken beide Wege.

### B6 — Fliesstext-Erwähnungen in zerlegter Schreibweise werden nicht gefunden
`src/core/mentionScanner.ts:44`

`getBuchMuster()` baut den Ausdruck aus den Buchnamen in NFC und lässt ihn
gegen den **rohen** Dateiinhalt laufen. Steht „Matthäus 24:14“ zerlegt in der
Datei, trifft der Ausdruck nicht. Wiki-Links sind nicht betroffen: die gehen
durch `parseReference → normalizeBookKey`, und das normalisiert. Betroffen sind
Matthäus, Römer, Sprüche, 1./2. Könige, Hebräer.

Beleg `src/__tests__/BELEG.nfd.test.ts` — und, ehrlicherweise, die Messung
gleich daneben:

```
{ dateienGesamt: 3885, dateienMitNFD: 17, verloreneStellen: 0 }
```

**Heute kostet es in diesem Vault nichts.** Es ist ein echter Defekt mit
Auslöser (Text aus dem Finder, aus einem Dateinamen, aus älteren Mac-Apps
eingefügt) und ohne aktuellen Schaden. Die Prämisse ist allerdings real: der
Vault hat 192 Einträge mit zerlegtem Namen, alle unter `Notes/`.

**Was ich stattdessen täte.** Nicht den Heuhaufen normalisieren — das würde
alle Offsets verschieben, an denen `extractSnippet` und „Zeile X anspringen“
hängen. Stattdessen in `getBuchMuster()` je Bezeichnung **beide** Formen in die
Alternative aufnehmen (`add(name); add(name.normalize("NFD"))`); das `Set`
wirft die Dubletten weg, und für die 60 Bücher ohne Umlaut ändert sich nichts.

### B7 — Die beiden Leistungswächter: einer beisst nicht, der andere würfelt

Der Nachtrag in `PLAN.md` erklärt beide zur Lehre aus dem zweiten Review. Ich
habe für beide den Fehler wieder eingebaut und gemessen.

**`extractSnippet` — der absolute Wächter ist gut.**
`src/core/snippetExtractor.test.ts:268`. Mit den zurückgebauten
`lastIndexOf`-Suchen:

```
7874 Auszüge aus 1 MB in 2327 ms — Schranke 250 ms   → rot
gesunde Fassung: 2–20 ms
```

Faktor 9 über der Schranke, Faktor 12 darunter. Trägt.

**`findMentions` — beide Wächter versagen.**
`src/core/mentionScanner.test.ts:326` und `:354`. Zurückgebaut wurden das
`some()` über alle Wiki-Links und das Zeilenzählen von vorn.

* Der **absolute** Wächter („bleibt bei 8000 Fundstellen weit unterhalb einer
  Sekunde“, `< 500 ms`) lief mit dem wieder eingebauten Quadrat in **267 ms**
  durch. **Grün.** Er fängt den Fehler nicht, für den er dasteht — er beruhigt.
* Der **Verhältnis**-Wächter (`gross < Math.max(20, klein) * 12`) — sechs Läufe
  mit dem Fehler drin:

  | Lauf | klein | gross | Schranke | Ergebnis |
  | --- | --- | --- | --- | --- |
  | 1 | 21 | 254 | 252 | rot (knapp) |
  | 2 | — | — | — | **grün** |
  | 3 | — | — | — | **grün** |
  | 4 (unter Last) | 27 | 394 | 324 | rot |
  | 5 (unter Last) | 26 | 491 | 312 | rot |
  | 6 (unter Last) | 29 | 433 | 348 | rot |

  **Zwei von sechs grün.** Der Grund ist genau die Untergrenze, die den Test
  gegen Rauschen schützen soll: `Math.max(20, klein)` hebt bei einer schnellen
  Kleinmessung die Schranke auf 240 ms — und die gesunde Fassung braucht für
  denselben Text 6–8 ms. Die Schranke steht damit beim Dreissigfachen des
  Gesunden und liegt mitten im Streubereich des Fehlers.

**Was ich stattdessen täte.** Beide durch *eine* feste Schranke ersetzen,
genau wie bei `extractSnippet`. Gemessen (`4000` Absätze, 8000 Fundstellen):
gesund 6–8 ms, mit dem Quadrat 254–491 ms. Eine Grenze bei **60 ms** hat
Faktor 8 gegen Rauschen und Faktor 4 gegen den Fehler — und würfelt nicht.

---

## 3 · Was unter Alltagsbedingungen bricht

### B8 — Der Medien-Index wird nur auf `modify` neu gelesen
`src/main.ts:35`

```ts
this.app.vault.on("modify", (datei) => {
  if (this.medien.istIndexDatei(datei.path)) void this.aktualisiereMedien();
})
```

Kein `create`, kein `delete`, kein `rename`. Wer die Indexdatei von Hand
anlegt, oder wer das Plugin auf einem zweiten Gerät installiert und die
Synchronisation die Datei *nach* `onLayoutReady` hereinbringt, sieht **gar
keine Medien**, bis Obsidian neu startet. `verknuepfe` lädt nach dem eigenen
Anlegen selbst neu — deshalb fällt es beim Entwickeln nicht auf. Ein Ereignis
mehr im selben Rückruf reicht.

### B9 — Ziehen und Ablegen legt den Zielordner nicht an
`src/views/StudyMedia.ts:216`

`holeInDenVault` schreibt mit `vault.createBinary` neben den Medien-Index —
ohne vorher `stelleOrdnerSicher` zu rufen. `verknuepfe` tut es
(`MediaIndexManager.ts:174`), was zeigt, dass die Notwendigkeit bekannt ist;
hier fehlt es. Auf einem frischen Vault, in dem `Resources/Bibel/Medien/` noch
nicht existiert, ist das *erste* Ziehen-und-Ablegen ein Fehlschlag — und
`holeInDenVault` läuft vor `verknuepfe`, das den Ordner anlegen würde. Der
Nutzer bekommt „… konnte nicht abgelegt werden: …“ und beim zweiten Versuch
dasselbe. (Nicht in Obsidian nachgestellt — siehe blinde Flecken.)

### B10 — `MediaIndexManager` sucht als einziger Adapter nicht über beide Unicode-Formen
`src/indexers/MediaIndexManager.ts:99` · `:159`

`vaultAccess.findFile` gibt es genau deshalb, dass `getAbstractFileByPath` bei
zerlegten Pfaden danebengreift, und `noteManager` benutzt `pathVariants` sogar
für die Kollisionsprüfung. `indexDatei()` und `loeseAuf()` fragen nur die
NFC-Form. Mit der Vorgabe `Resources/Bibel/Medien/medien-index.md` ist das
folgenlos — es steht kein Umlaut darin. Verlegt der Nutzer den Index (die
Einstellung lädt dazu ein) auf einen Pfad mit Umlaut, findet `indexDatei()` die
vorhandene Datei nicht, und `verknuepfe` läuft in ein ungefangenes
`vault.create` auf einen Pfad, den es schon gibt: `MediaIndexManager.ts:180`
steht ausserhalb jedes `try`. Der Vault hat 192 zerlegte Einträge; die Prämisse
ist nicht theoretisch.

### B12 — Ab Werk stammen 99 % der Erwähnungen aus dem Archiv
`src/core/settings.ts:45` · `README.md`

Nachgerechnet gegen den echten Vault
(`src/__tests__/BELEG.zahlen.test.ts`):

```
{ stellenGesamt: 9458, davonInArchive: 9356, uebrig: 102 }
```

Die Zahl im README (9192 von 9477) stimmt also, und die Einstellung, die das
löst, ist da. Aber `excludedFolders` ist ab Werk leer, und
`.obsidian/plugins/bible-study-companion/data.json` existiert in deinem Vault
gar nicht — das Plugin läuft dort bisher auf reinen Vorgaben. Der
Studienbereich zeigt also heute 9356 Archivstellen und 102 echte, und nichts im
Programm sagt, dass es dafür einen Schalter gibt. Das ist keine Zeile Code, die
falsch ist; es ist eine fehlende Rückmeldung. Ein Hinweis im Studienbereich
(„1284 von 1290 Erwähnungen stammen aus `_Archive` — ausnehmen?“) wäre das
Nützlichste, was man dem Bereich hinzufügen kann.

---

## 4 · Was die nächste Änderung teuer macht

* **`BookPickerModal.zeichne()` hat eine tote Wache.**
  `src/modals/BookPickerModal.ts:127`: `if (this.zuletztKurz !== null && kennung
  === this.zuletztKennung) return;` — `zuletztKurz` wird nur noch als
  Null/Nicht-Null gelesen, der Vergleich hängt allein an `kennung`. Drei
  Stellen setzen mal `zuletztKurz = null`, mal `zuletztKennung = ""`, um
  dasselbe zu erreichen. Ein Feld weniger, und es liest sich richtig.
* **Enter im Buchraster verliert den Vers.** `BookPickerModal.ts:88`:
  `beiAuswahl(stelle.book, stelle.chapter)` — `stelle.startVerse` fällt weg.
  Wer `1mo 49:14` eintippt und Enter drückt, landet bei Vers 1. Die Omnibox
  daneben kann es (`BibleReaderView.ts:270`). Zwei Eingabefelder für dieselbe
  Sache mit verschiedenem Verhalten.
* **Die Sprachauswahl bietet vier Sprachen an, von denen drei halb gehen.**
  `SettingsTab.ts:23` zählt `LANGUAGES` auf. Wählt man Englisch, ändern sich
  Übersetzungskürzel („NWT“), JW-Library-Links und WOL-Pfade — der Verstext
  bleibt der deutsche aus dem Vault. README und PLAN sagen „aktiv ist eine“;
  die Oberfläche sagt etwas anderes. Entweder auf `de` beschränken, bis es
  Bibeldateien in einer zweiten Sprache gibt, oder die Sprache an den
  Bibelordner koppeln.
* **`scriptureCard` benutzt das globale `window`.**
  `src/render/scriptureCard.ts:99`: `window.open(ziel)`. Der Rest des Projekts
  ist über ausgeklappte Fenster sorgfältig (`BibleReaderView.fenster`,
  `contentEl.ownerDocument.defaultView`), hier nicht. Nebenbei: `window.open`
  wirft bei einem `jwlibrary://`-Schema nicht, sondern gibt `null` zurück —
  der `catch` daneben ist tot, und ein fehlgeschlagener Sprung in die
  JW Library bleibt stumm.
* **`MediaIndexManager` hat kein `dispose()`.** `main.onunload` räumt
  `this.indexer` und den Zeitgeber ab, `this.medien` nicht. Heute folgenlos
  (`registerEvent` meldet ab), aber die Asymmetrie lädt beim nächsten Zustand
  in dieser Klasse zum Fehler ein.
* **`markiereGanzenVers` fragt über einen veralteten Stand.**
  `BibleReaderView.ts:614`: `bestehende` wird *vor* dem Modal gezählt,
  geschrieben wird *danach*. Ändert die Synchronisation den Vers, während die
  Rückfrage offensteht, hat der Nutzer „eine Markierung wird ersetzt“
  bestätigt und drei verliert. Der Wortlaut reist über `applyToVerse` mit, die
  *Anzahl* in der Frage nicht.

---

## Was nie jemand angesehen hat

Ermittelt aus: kein `*.test.ts` daneben, keine Zeile in einem der vierzehn
Review-Commits, keine Erwähnung in `PLAN.md`/`README.md`.

| Datei | Zeilen geändert in beiden Reviews | Ergebnis |
| --- | --- | --- |
| `src/modals/QuickInsertModal.ts` | 0 | **B3** — leerer Zitatblock |
| `src/modals/BookPickerModal.ts` | 0 | tote Wache, Enter verliert den Vers (Abschnitt 4) |
| `src/modals/MediaPickerModal.ts` | 0 | nichts gefunden. 43 Zeilen, ausschliesslich Obsidians `FuzzySuggestModal`; `getItems` sortiert nach `mtime`, `mediaKind`-Filter ist getestet |
| `src/settings/SettingsTab.ts` | 23+ | **B5** — Bereinigung umgangen; Sprachauswahl (Abschnitt 4) |
| `src/obsidian/noteManager.ts` | 11+/11− | nichts gefunden. `pathVariants` in der Kollisionsprüfung ist richtig, `vault.create` gefangen. Einziger Rest: `oeffneBeiZeile` benutzt `eState: { line }` ohne `mode` — funktioniert, ist aber nirgends geprüft |
| `src/obsidian/vaultAccess.ts` | 21+/1− | nichts gefunden — das ist die Datei, die den NFD-Fall *richtig* macht |
| `src/render/scriptureCard.ts` | im Review 1 entstanden, kein eigener Test | `window.open` (Abschnitt 4); sonst reines Bauen |
| `src/core/navigation.ts` | 0 | nichts. Buchgrenzen in beide Richtungen, Enden der Bibel — durch `navigation.test.ts` gedeckt |
| `src/core/languageService.ts` | 0 | die Matrix stimmt; das Problem ist, dass sie angeboten wird (Abschnitt 4) |
| `src/core/highlightScan.ts` | 0 | nichts. `zaehleMarkierungen` liest 1251 Dateien nacheinander mit `cachedRead` — bei 0 Markierungen im Vault gerade so vertretbar |
| `src/core/yaml.ts` | im Review 2 entstanden | `zitiere`/`entkleide` sind exakte Umkehrungen, `yaml.test.ts` deckt Rückstrich und Zeilenumbruch |
| `src/data/bibleBooks.ts` | 0 | 66 Bücher, 1189 Kapitel, nachgerechnet |
| `src/main.ts` | 88+/38− | **B8** — Medien-Index nur auf `modify` |

---

## Widerlegte Verdachte

| Verdacht | Wie widerlegt |
| --- | --- |
| `highlightWholeVerse` trimmt (`plain(v.text).trim()`) und verändert damit den Wortlaut | Über **alle 31 078 Verse** des Vaults geprüft: `highlightWholeVerse → removeHighlight` gibt den **originalen** Verstext zurück, 0 Abweichungen. `src/__tests__/BELEG.inventur.test.ts` |
| Ein mehrzeiliger Vers ergibt beim Ganz-Markieren ein `==` über eine Absatzgrenze | Im echten Vault: `mehrzeilig: 0`, `mitLeerzeile: 0`. Auch `mitGleichGleich: 0` und `crlfDateien: 0` — der Bestand ist gleichförmiger als die Tests annehmen |
| `parseReference` bricht bei zerlegten Umlauten | `normalizeBookKey` normalisiert nach NFC, bevor es umschreibt. Wiki-Links in NFD werden gefunden (Beleg in `BELEG.nfd.test.ts`) |
| Das StateField der Live-Vorschau rechnet je Tastendruck über das ganze Dokument und wird bei langen Notizen spürbar | Gemessen: **0,07 ms** je Anschlag an der grössten echten Notiz (57 KB), **0,86 ms** bei 1,1 MB. Die Entscheidung gegen ein ViewPlugin kostet nichts. `src/editor/BELEG.perf.test.ts` |
| `minAppVersion: 1.4.0` ist zu niedrig für die benutzten APIs | Gegen `obsidian.d.ts` 1.13.1 geprüft: `Vault.process` @1.1.0, `createFolder` @1.4.0, `Setting.setHeading` @0.9.16, `registerEditorExtension` @0.12.8, `editorCheckCallback` @0.12.2, `getFirstLinkpathDest` @0.12.5. Nichts darüber. `revealLeaf` gibt erst seit 1.7.2 ein Promise zurück — das `await` davor ist unter 1.4.0 harmlos |
| Die README-Zahl „9192 von 9477 aus einem OneNote-Import“ ist geschönt | Nachgerechnet: 9458 gesamt, 9356 unter `_Archive/`. Stimmt |
| Der Wächter über `extractSnippet` beisst nicht | Fehler zurückgebaut: 2327 ms gegen eine Schranke von 250 ms. Beisst, mit Luft nach beiden Seiten |
| Ziehen aus dem Editor (freier Text) auf den Medienbereich legt etwas Falsches an | `mediaKind` einer `.md` ist `"other"`, Fall 1 fällt durch, `dataTransfer.files` ist bei internen Zügen leer → Meldung, kein Schreibvorgang |
| `uniqueNoteFileName` kann endlos laufen | Deckel bei 1000, danach Zeitstempel |

---

## Meine eigenen blinden Flecken

* **Ich habe das Plugin nicht in Obsidian bedient.** Obsidian lief die ganze
  Zeit mit deinem echten Vault, und der riskanteste Pfad — das Markieren —
  hätte eine Kopie gebraucht, um ihn ehrlich zu prüfen. Ich habe stattdessen
  den gebauten Bundle und die Adapter gegen den Stub gefahren. **Was dadurch
  ungeprüft blieb:** alles Sichtbare (Kartenfarben, das Ausblenden des Emoji im
  Reader, das Umschalten auf Reiter unter 650 px, ob die drei Menüs an der
  richtigen Stelle aufgehen), und ob `vault.process` unter echtem Obsidian
  dieselben Zusicherungen hat wie im Stub. B9 (fehlender Ordner) und B10
  (`vault.create` auf einen NFD-Pfad) sind aus dem Code abgeleitet, nicht
  ausgelöst. Wer hier weitermacht, fängt mit einer Vault-Kopie an.
* **Ordner umbenennen und Ordner löschen habe ich nicht auflösen können.**
  `VaultVerseIndexer.events()` behandelt in `delete` und `rename` nur
  `datei instanceof TFile`; ein `TFolder`-Ereignis fällt durch. Ob Obsidian
  beim Löschen eines Ordners zusätzlich je Kind ein `delete` feuert, sagt weder
  `obsidian.d.ts` noch die Dokumentation, und ohne laufendes Obsidian konnte
  ich es nicht feststellen. **Feuert es nur für den Ordner, bleibt der ganze
  Inhalt im Index stehen** — mit Karten und Abzeichen auf Dateien, die es nicht
  mehr gibt. Das ist die erste Frage für das nächste Review, und sie ist mit
  einem `console.log` in einem Testvault in zwei Minuten beantwortet.
* **Ich habe zu spät gemerkt, dass ich den falschen Wächter zuerst geprüft
  habe.** Ich fing bei `extractSnippet` an (der gute) und hätte den
  `findMentions`-Wächter fast durchgewinkt, weil mein erster Rückbau ihn rot
  machte. Erst als ich ihn ein zweites Mal laufen liess, war er grün. Ein
  einzelner Lauf beweist bei einem Zeitwächter nichts — ich habe erst nach
  sechs Läufen ein Bild gehabt. Für jeden weiteren Leistungstest in diesem
  Projekt gilt: mindestens fünf Läufe, davon einige unter Last.
* **CSS und Layout habe ich gar nicht angesehen** — 34 KB `styles.css`, kein
  einziger Blick. Die im Plan genannte Falle (`flex: 0 0 42px` ohne
  `min/max-width`) habe ich nicht nachgeprüft.
* **`mockup.html` (154 KB) habe ich nicht mit der Umsetzung verglichen.** Wenn
  darin Verhalten steht, das die Umsetzung anders löst, ist es mir entgangen.
* **Der Medien-Schreibpfad** hat mit `media.write.test.ts` 14 Fälle von Hand
  geschriebener Frontmatter. Ich habe sie gelesen und für gut befunden, aber
  keinen neuen Rückbau daran versucht — B10 ist eine Lücke im *Finden* der
  Datei, nicht im Schreiben.
