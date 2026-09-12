# Claude Opus Prompt: Study Bible Reverse-Engineering & Resilient Import Architecture
## Für die Konzeption einer vollständigen Bibel-Generierung mit unterbrechungsfreien Updates & Highlight-Erhalt

Dieses Dokument enthält einen spezialisierten **System- & Architektur-Prompt für Claude 3 Opus**. 

Er beauftragt das Modell, das gesamte Datenformat der Bibel für unser Obsidian-Plugin (`bible-study-companion`) von Grund auf neu zu durchdenken und eine robuste Lösung für das größte Dilemma von Notiz-Apps zu entwerfen:
> **Wie aktualisiert man eine importierte Bibel auf eine neuere Version (z. B. Neuauflagen der Studienbibel), OHNE dass die mühsam gesetzten Markierungen (`==Farbe Text==`), Randnotizen und Verknüpfungen des Nutzers verloren gehen oder korrumpiert werden?**

---

## 1. Anleitung zur Verwendung mit Claude Opus

1. Öffne Claude (idealerweise Claude 3 Opus oder Claude 3.5 Sonnet mit Artifacts).
2. Kopiere den folgenden Prompt im Block **"Prompt für Claude Opus"**.
3. Hänge idealerweise folgende Dokumente als Kontext an (oder füge sie ein):
   - [`/Users/yves/Documents/dev/nwt/JWPUB_ARCHITECTURE.md`](file:///Users/yves/Documents/dev/nwt/JWPUB_ARCHITECTURE.md) (unsere Entschlüsselungs-Erkenntnisse)
   - [`/Users/yves/Documents/dev/bible-study-companion/docs/BIBLE_FORMAT.md`](file:///Users/yves/Documents/dev/bible-study-companion/docs/BIBLE_FORMAT.md) (das aktuelle Bibel-Format)

---

## 2. Der Prompt für Claude Opus (Kopieren & Einfügen)

```text
You are an elite Principal Software Architect, Compiler/AST Specialist, and expert on Obsidian Plugin Architecture and Watchtower MEPS / .jwpub database formats.

### 1. BACKGROUND & PROVEN GROUND TRUTH (DO NOT RE-INVENT)
We have already reverse-engineered and extracted the German New World Translation Study Edition (`nwtsty_X.jwpub`, 126 MB).
Key verified facts:
1. `nwtsty_X.jwpub` contains an inner ZIP (`contents`) with `nwtsty_X.db` (SQLite) and 482 uncompressed high-resolution images/maps (JPEGs/SVGs).
2. The SQLite database uses MEPS format `"contentFormat": "z-a"`.
   Key derivation: `SHA256("2_nwtsty_2025") ^ 11cbb5587e32846d4c26790c633da289f66fe5842a3a585ce1bc3a294af5ada7`
   First 16 bytes = AES-128-CBC key, last 16 bytes = IV. Decrypting + zlib inflating yields clean UTF-8 HTML in < 0.2s for the whole Bible.
3. `nwtsty_X.db` is a complete SUPERSET of the entire Bible:
   - Complete Bible text: All 66 books, 1,189 chapters, 31,194 verses (OT text is verbatim identical to standard NWT).
   - 88,389 marginal cross-references mapped to exact word boundaries via `<span data-mid="X" class="m">...</span>`.
   - 9,736 footnotes mapped to exact word boundaries via `<span data-fnid="X" class="fn">...</span>`.
   - 3,557 Study Edition notes (`VerseCommentary`) covering Matthew to Hebrews.
   - 482 images, maps, and architectural reconstructions mapped to 1,090 verse occurrences.
   - 5,790 chapter outline items (`BibleOutlineEntry`).
   - Hierarchical Media Gallery (`PublicationViewItem`) categorized into Maps, Reconstructions, Coins/Weights, and 19 Book Galleries.

### 2. THE CORE PROBLEM TO SOLVE
Currently, our Obsidian plugin (`bible-study-companion`) reads individual Markdown files per chapter from a `Bibel/` folder (e.g. `01 1. Mose/1Mo 1.md`).
Users actively interact with this Bible:
- They highlight verse segments using Obsidian syntax: `==#e5a00d Gelber Text==` (6 specific highlight colors).
- They link personal study notes from `Notes/Bibelstudium/` via frontmatter `verse: "[[Matthäus 24#14|Mt 24:14]]"`.
- They attach media via `Resources/Bibel/Medien/medien-index.md`.

**The Critical Challenge:**
When the Watchtower Society updates `nwtsty_X.jwpub` (e.g. releasing new books like Acts, Romans, or revising footnotes/renderings), or when we regenerate the Bible:
- How do we perform a clean re-import / update of the Bible text, study notes, cross-references, and media WITHOUT overwriting, shifting, or corrupting the user's existing highlights, manual inline notes, or links?
- If the wording or punctuation of a verse changes slightly in a new edition, naive file replacement destroys all user annotations.

### 3. YOUR MISSION: ARCHITECTURAL REDESIGN & IMPLEMENTATION PLAN
Act as the Lead Architect and deliver an exhaustive, production-grade technical design covering:

#### TASK 1: Rethink the Storage Format (Markdown vs. Database vs. Hybrid Layering)
Critically evaluate how the Bible should be stored and consumed inside Obsidian:
- Option A: Pure Markdown Files (1,189 chapter files). Evaluate pros (native Obsidian search, Graph view, zero vendor lock-in) vs. cons (merge fragility during updates, file system clutter).
- Option B: SQLite / IndexedDB / JSON as read-only base layer + Virtual Markdown / Dynamic DOM rendering.
- Option C: Hybrid Layered Architecture — An immutable canonical scripture layer (read-only base from .jwpub) coupled with a decoupled Annotation/Overlay Layer (storing highlights as `{ verseId, range: [start, end], color, textSnapshot, created }`).
- What is your definitive recommendation for a tool that must feel like native Markdown in Obsidian while remaining 100% resilient to upstream Bible updates?

#### TASK 2: Non-Destructive Update & Merge Engine (The "Highlight Preservation" Algorithm)
Design the exact reconciliation algorithm for Bible updates:
1. AST-based 3-way reconciliation: How to parse the existing Markdown chapters, extract user highlights (`==color text==`) and user block quotes/comments, map them to stable anchors (`BookNumber:Chapter:Verse` + fuzzy word matching), and re-apply them to the updated text from the new `.jwpub`.
2. Fallback & Conflict Resolution: What happens when the underlying verse text changed so significantly that a highlight cannot cleanly re-align? (e.g., Conflict callout, fuzzy Levenshtein alignment, or `.konflikt` backup).
3. Provide a complete TypeScript/Python algorithm or pseudocode showing how this merge works.

#### TASK 3: Architecture for Study Notes & Static Media
1. Studienanmerkungen (Study Notes):
   - Design the schema and folder hierarchy for the 3,557 study notes in Markdown (`Notes/Bibelstudium/Studienbibel/...`).
   - How should they link to verses so `VaultVerseIndexer` indexes them automatically?
   - How should future note updates be merged without overwriting personal notes added to those files?
2. Media Architecture (`media.json`):
   - Provide the complete JSON schema for `media.json`, containing both `by_verse` lookups and `by_section` galleries (Maps, Reconstructions, Coins/Weights, Book Galleries).
   - Explain how the plugin can consume this statically without YAML parsing overhead.

#### TASK 4: Actionable Step-by-Step Implementation Plan
Provide a phased roadmap:
1. Python extraction & builder CLI (`build_bible_suite.py`).
2. The Reconciliation / Migration command (for handling updates).
3. Plugin-side updates to `BibleReaderView`, `StudyPane`, and `MediaIndexManager`.

Deliver your response with architectural rigor, concrete data structures, and production-ready code snippets.
```

---

## 3. Was diese Vorlage bewirkt

- **Kein Zeitverlust mit Grundlagen:** Claude Opus erfährt sofort alle entschlüsselten Details (AES-Schlüssel, SQLite-Tabellen, Superset-Erkenntnis) und verschwendet keine Token darauf, das Format zu erraten.
- **Fokus auf das härteste Problem:** Der Prompt zwingt Opus, das **Highlight- und Update-Dilemma** algorithmisch zu lösen (AST-Merge vs. Layered Overlay vs. Fuzzy Matching).
- **Format-Reflexion:** Opus soll hinterfragen, ob 1.189 Markdown-Dateien wirklich das Nonplusultra sind oder ob eine Overlay-Architektur (wie in echten E-Readern und JW Library) langfristig überlegen ist.
