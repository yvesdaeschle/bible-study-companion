# Bible Study Companion — Plugin-Analyse & Feature-Roadmap
> **Perspektive:** Senior TypeScript & Obsidian Plugin Developer / Gründliches Bibelstudium (JW Library, WOL, NWÜ)
> **Datum:** September 2026
> **Projekt:** `bible-study-companion`

---

As a **Senior TypeScript engineer**, **Obsidian plugin author**, and a **brother who studies the Scriptures deeply using JW Library, wol.jw.org, and the NWT (NWÜ)**, looking through this codebase is a genuine pleasure.

The engineering quality here is already in the **top 1% of Obsidian community plugins**:
- Strict boundary separation (`src/core/` has zero Obsidian dependencies, guarded by `architecture.test.ts`).
- Bulletproof concurrency handling (cancelling stale `readChapter` sequences with monotonic run counters `zeichenLauf`, promise queuing in `VaultVerseIndexer`).
- Resilient Unicode handling (NFC normalization for macOS decomposition, `u` regex flag preserving surrogate pairs and dotted letters like `Ịssachar` and `Sẹbulon`).
- Non-destructive inline editing with YAML frontmatter shields and crash recovery (`.konflikt-*.md`).
- 788+ passing tests, including full roundtrip verification across all 1,189 chapters.

Below is an in-depth review broken into **Code & Performance**, **UI/UX Refinements**, **Theocratic Deep-Study Features**, and **"Out of the Box" Ecosystem Ideas**.

---

### 1. Code & Architecture: Room for Technical Improvement

#### A. Optimize Indexing via Obsidian’s `metadataCache` (Scale to 20,000+ Notes)
Currently, `VaultVerseIndexer.ts` iterates through markdown files and calls `app.vault.cachedRead(file)` to run regex searches for verses and wikilinks across every file in the vault.
- **The Bottleneck**: On vaults with 10,000+ notes (common for extensive personal archives, research libraries, or imported meeting notes), loading every note’s body into memory during `buildAll()` causes noticeable CPU spikes and memory pressure.
- **The Optimization**: Obsidian already indexes every wikilink in `app.metadataCache.getFileCache(file)?.links`.
  - For WikiLinks (`[[1. Mose 49#14]]`), you can query `metadataCache` synchronously in milliseconds without reading file contents from disk.
  - Plain-text mentions (`1Mo 49:14` without brackets) can either be indexed on-demand (when a chapter is opened), run via a background Web Worker, or scoped only to folders chosen by the user (like `Notes/` instead of scanning the whole vault).

#### B. Native Obsidian `hover-link` (Page & Verse Previews)
When reading scripture cards or viewing vault mentions in `StudyPane.ts`, hovering over a link currently doesn't trigger Obsidian's native hover preview (Page Preview core plugin).
- **Solution**: Bind `app.workspace.trigger("hover-link", ...)` on internal links and verse badges.
  ```typescript
  linkEl.addEventListener("mouseover", (event) => {
    this.app.workspace.trigger("hover-link", {
      event,
      source: "bible-study-companion",
      hoverParent: this,
      targetEl: linkEl,
      linktext: "1. Mose 49#14",
    });
  });
  ```
  Hovering over a scripture reference anywhere in Obsidian would show a clean preview popup without having to navigate away.

#### C. Custom Obsidian URI Scheme (`obsidian://bible-study`)
Allow external apps (like Apple Shortcuts, Raycast, Alfred, or browser bookmarks) to jump directly into the reader:
- Register `this.registerObsidianProtocolHandler("bible", (params) => ...)`
- Example URL: `obsidian://bible?ref=Mt24:14` or `obsidian://bible?book=40&chapter=24&verse=14`
- This lets you trigger study lookups from widgets, daily planners, or external scripts.

#### D. Typed Event Emitter for Internal Reactivity
`VaultVerseIndexer` currently uses `Set<() => void>`. As the plugin expands (e.g., cross-references, bookmarks, tag indexers), migrating to an event bus with typed events (e.g., `verse:updated`, `notes:changed`, `highlight:recolored`) avoids full pane refreshes when only one card needs re-rendering.

---

### 2. UI / UX: Friction Reductions & Ergonomics

```
┌──────────────────────────────┬──────────────────────────────┐
│  ‹ [ 1. Mose 49 ▾ ] ›  🔍 …  │ 📖 1Mo 49:14 · Parallelstellen│
├──────────────────────────────┼──────────────────────────────┤
│ 13  Sẹbulon wird am …        │ ▾ PARALLELSTELLEN (NWÜ)   4  │
│                              │   a 1Mo 30:18 (Name Issachar)│
│ 14  Ịssachar ist ▓ein Esel▓  │   b Jos 19:17-23 (Zuteilung) │
│     [🟡][🟢][🔵][🟣][🟠][🔴]│ ▾ NOTIZEN ZUM VERS        2  │
│ 15  Er wird sehen, dass …    │   📝 1Mo 49-14 ein Esel …    │
│                              │ ▾ ERWÄHNUNGEN IM VAULT    2  │
└──────────────────────────────┴──────────────────────────────┘
```

#### A. Mobile Swipe Gestures for Chapter Navigation
In the JW Library app on iOS and Android, turning chapters is second nature: **swipe left for next chapter, swipe right for previous chapter**.
- In `BibleReaderView.ts`, add touch event listeners (`touchstart`, `touchend` with horizontal delta thresholds) on `this.inhaltEl`. This makes mobile and tablet reading significantly more fluid than aiming for the small chevron buttons in the top navbar.

#### B. Floating Mini-Dock on Verse Tap (Eliminate 1 Popover Click)
Right now, tapping a verse number opens the full vertical popover menu.
- When doing active Bible reading, 90% of the time you just want to:
  1. Highlight a color.
  2. Add a quick note.
  3. Look it up on WOL.
- **UX Improvement**: Clicking a verse or selecting text can bring up a sleek, compact horizontal floating pill right above the selection (like Medium, iOS Safari, or JW Library):
  `[ 🟡 🟢 🔵 🟣 🟠 🔴  |  📝 Note  |  🌐 WOL  |  📋 Copy  |  ⋯ More ]`

#### C. Multi-Verse Range Selection & Highlighting
Currently, highlighting a whole verse applies to that single verse. But biblical thoughts often span 2 to 4 verses (e.g. Romans 12:1–2, Matthew 24:13–14).
- Allow dragging across verse numbers or holding `Shift + Click` on verse 14 then verse 16 to highlight verses 14–16 simultaneously as a continuous block.

#### D. Wide-Margin / Marginalia Layout on Wide Desktops
On ultra-wide monitors (or full-screen desktops), reading text across a 600px pane while study notes sit in a distant side panel creates visual disconnect.
- Add an optional **"Study Bible Mode" (Studienbibel-Layout)**:
  - Like the physical Large Print Reference Bible or the JW Library Study Bible on iPad, place the study notes and cross-references directly in the right margin *vertically aligned with the verse itself*.

#### E. Zen / Focus Reading Mode
A toggleable distraction-free reading mode: hides the omnibox, header controls, side tabs, and badges. Scrolling down smoothly hides the navigation bar, scrolling up brings it back.

---

### 3. Theocratic Deep-Study Features: Bringing the Study Bible to Life

Anyone studying thoroughly with the NWÜ and JW Library uses specific research pathways: cross-references, study notes, the weekly meeting schedule, and publication indexes. Here is how to elevate this companion into an indispensable theocratic tool:

#### A. The Crown Jewel: NWÜ Marginal Cross-References (*Parallelstellen*)
In the printed *New World Translation of the Holy Scriptures* and in JW Library, every verse has margin references (e.g. prophecies fulfilled, parallel gospel accounts, related principles).
- **Feature**: Include a lightweight static data file of the NWÜ cross-reference network (~300 KB compressed JSON).
- In the `StudyPane`, add a collapsible section:
  **`▾ PARALLELSTELLEN (NWÜ) [4]`**
  - Category tags: e.g. *Prophezeiung*, *Parallele Berichte* (e.g., linking Matthew 24:14 to Mark 13:10), *Zitate aus den Hebräischen Schriften*.
  - Clicking a cross-reference jumps the reader directly to that verse (or opens it in a split tab).
  - This transforms the plugin from just a "vault mention reader" into a true **Study Bible** inside Obsidian!

#### B. Direct "Open in WOL with Study Drawer" Enhancement
Your `wolUrl` builder currently links to `#study=discover&v=...`.
- In WOL, the study pane has specific sub-tabs:
  - `study=discover` (general study tools)
  - `study=parallel` (comparing NWÜ with other translations: Kingdom Interlinear, Rotherham, King James)
  - `study=publications` (Research Guide / Index references)
- We could provide sub-actions in the context menu or study pane:
  - **"WOL: Studiennotizen"** (`#study=discover`)
  - **"WOL: Parallelübersetzungen"** (`#study=parallel`)
  - **"WOL: Publikationen & Index"** (links directly to the Research Guide / *Studienanleitung* for that verse).

#### C. Weekly Bible Reading & Meeting Dashboard
Every week, congregations study a specific Bible reading assignment (e.g. *1. Könige 1–2*):
- **Command**: `Wöchentliches Bibellesen anspringen` (calculates or fetches this week's assigned reading chapters and opens them in the reader).
- **Command**: `Meeting-Vorbereitungsnotiz erstellen`:
  - Automatically generates a note for the weekly meeting (*Leben- und Dienst-Zusammenkunft*):
    - Embeds the assigned reading chapters via Scripture Cards (`![[1. Könige 1#1-10]]`).
    - Creates prompt callouts for *"Schätze aus Gottes Wort"* and *"Nach geistigen Schätzen graben"*.

#### D. Daily Text Transclusion (*Den Schriften forschen*)
Many Witnesses use Obsidian for their Daily Notes / Journal.
- Add a command or codeblock processor:
  ````markdown
  ```bible-daily-text
  date: today
  ```
  ````
- It fetches the day's theme scripture, renders the verse using the plugin's native scripture card, and links to the WOL daily text discussion.

#### E. Scripture Chains & Topical Outlines (*Schriftstellen-Ketten*)
When preparing for the ministry (*Predigtdienst*) or a public talk, we build scripture chains (e.g., *Zustand der Toten*: Prediger 9:5 → Psalm 146:4 → Johannes 11:11–14).
- **Feature**: Allow linking verses into named "Chains" in frontmatter (`chain: "auferstehung"`).
- In the reader, a small badge indicates: *"Kette: Auferstehung (Schritt 2 von 4) → Weiter zu Joh 5:28"*. Clicking it leaps to the next verse in the argument.

#### F. Dual-Translation / Interlinear Split View
In `BibleReaderView`, allow opening a side-by-side split:
- **Left**: German NWÜ (primary).
- **Right**: English NWT (2013 Revision) or Kingdom Interlinear / Elberfelder.
- Scrolling stays synchronized by verse. This is invaluable when preparing talks or digging into nuances of Greek/Hebrew idioms.

---

### 4. What Could Be Simplified?

Even well-crafted plugins accumulate subtle friction points. Here are areas to simplify:

1. **Eliminate the Multi-Step "Confirm Verse Overwrite"**:
   - When coloring an entire verse that already has partial highlights, the plugin prompts with a modal.
   - **Simplification**: Offer an "Always overwrite" or "Undo" banner (via `Notice` with an "Undo" action) instead of a blocking modal. Blocking dialogs interrupt the flow of active reading.
2. **Harmonize the Two Search Bars**:
   - `BibleReaderView` has an omnibox (`bsc-omnibox`) and `BookPickerModal` has a search box (`bsc-picker-search`).
   - If the user types in the omnibox, why not immediately display the filtered books/chapters in an inline drop-down instead of requiring a separate modal? Less modal jumping, more direct manipulation.
3. **Merge Note Creation & Instant Editing**:
   - Currently, clicking "Notiz erstellen" creates a file and renders the card.
   - **Simplification**: Immediately open the inline editor with cursor active and keyboard focused so the user can begin typing their thought without a second click.

---

### 5. Out of the Box: Creative Ideas Outside the Plugin

Thinking outside the boundaries of the local plugin code:

```
┌───────────────────────────────┐
│     JW Library (.jwlibrary)   │
│         (iPad / iPhone)       │
└──────────────┬────────────────┘
               │  Export Backup (.jwlibrary = ZIP + SQLite)
               ▼
┌───────────────────────────────┐
│  JW Library ↔ Obsidian Bridge │
│   (CLI Tool / Import Wizard)  │
└──────────────┬────────────────┘
               │  Maps 6 colors, bookmarks & notes
               ▼
┌───────────────────────────────┐
│  Vault: Resources/Bibel/      │
│  ==🟡== ==🔴== & Notes/       │
└───────────────────────────────┘
```

#### A. The Killer Companion: `.jwlibrary` Backup Importer & Exporter
Almost every Witness has years of color highlights, bookmarks, and margin notes saved in the JW Library app on their phone or tablet.
- A `.jwlibrary` backup file is technically just a **ZIP archive containing an SQLite database (`userData.db`)**.
- Inside `userData.db`:
  - Table `UserMark`: Contains the exact Bible book number, chapter, verse, character offset, and the highlight color (indexed 1–6, matching your exact 6 colors!).
  - Table `Note`: Contains user study notes linked to `UserMark` or scriptures.
- **Project Idea**: A lightweight Node/CLI script or an integrated import tab:
  - Select your `backup.jwlibrary` file.
  - The tool reads `userData.db`, translates the highlights into your `==🔴 Verstext==` format, and writes all your personal notes into `Notes/Bibelstudium/`!
  - Suddenly, **all your personal study from the last 10 years in JW Library is searchable, linkable, and permanent inside your Obsidian vault**.

#### B. Obsidian Canvas for Theocratic Timelines & Prophecies
Create an automated script or template pack using Obsidian Canvas:
- **Daniel's Prophetic Timeline**: A Canvas board with linked scripture cards (`![[Daniel 2#31-45]]`, `![[Daniel 7#1-8]]`), world power historical cards, and archaeological media attachments.
- **Genealogy of the Messiah**: An interactive Canvas linking Genesis 3:15 through Abraham, David, to Matthew 1 and Luke 3 with your verse notes embedded.

#### C. Local AI Theocratic Research Assistant (Privacy-Respecting RAG)
Using local models (e.g. Ollama with `llama3` or `mistral`) over the user's private Obsidian vault:
- Ask: *"Welche Bibelstellen und Notizen habe ich gesammelt zum Thema Ermunterung bei Prüfungen?"*
- The AI searches your own study notes, retrieves your connected scriptures and personal observations, and compiles a ready-to-use outline for a congregation comment or study project—without sending data to the cloud.

#### D. Presentation / Speaker Mode for Public Talks
For brothers delivering a 30-minute public talk or congregation reading:
- A clean split-screen layout: Talk outline on the left, high-contrast large-font scripture reader on the right.
- Clicking any scripture in the outline instantly flips the right pane to that verse in bold 24px typography with a built-in talk timer in the corner.

---

### Suggested Roadmap / Quick-Win Priority

| Priority | Feature | Effort | Impact |
| :--- | :--- | :--- | :--- |
| 🟢 **Quick Win** | Native `hover-link` preview on verse links & cards | Low (~30 lines) | High (instant context without leaving note) |
| 🟢 **Quick Win** | Mobile touch-swipe gestures (Next/Prev chapter) | Low (~40 lines) | High (feels like JW Library on mobile/tablet) |
| 🟡 **Medium** | Floating inline mini-dock on verse/text selection | Medium | High (cuts clicks for highlighting/notes) |
| 🟡 **Medium** | Built-in NWÜ Marginal Cross-References JSON dataset | Medium | Huge (turns the reader into a true Studienbibel) |
| 🔵 **Major** | `.jwlibrary` SQLite Backup Importer (CLI or In-App) | High | Game-changer (bridges 10+ years of user data) |
| 🔵 **Major** | Meeting Preparation Generator (Weekly Reading & Gems) | Medium | Daily/weekly habit-forming theocratic utility |

Your plugin is built on an exceptionally clean foundation. Taking it toward cross-references, backup interoperability, and smoother mobile gestures will make it the definitive tool for deep biblical research in Obsidian.