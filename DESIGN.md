# Design System: Bible Study Companion

## Overview

**Creative North Star: "The Companion Desk"**

Bible Study Companion organizes a calm, focused reading environment where scripture and personal research sit in clear balance. Like a well-ordered physical study desk, the sacred text remains at the center of attention, while verse annotations, cross-references, vault mentions, and media attachments wait patiently in the margins and side panels until summoned.

The design philosophy is **Scholarly, Focused, and Harmonious**. Rather than imposing an alien aesthetic onto the user's workspace, the interface adopts Obsidian's native theme tokens completely. Dark themes, light themes, and custom typography work effortlessly without hardcoded visual friction. Controls are quiet and restrained, receding into the background until hovered or tapped.

**Key Characteristics:**
- **Scripture First:** The reading pane is clean and spacious; verse numbers run inline with the text; note counters sit in a dedicated left gutter.
- **Harmonious Theme Adoption:** All structural colors, borders, fonts, and hover states derive from Obsidian CSS variables (`--background-primary`, `--interactive-accent`, etc.).
- **Plain Scripture:** The Bible text is shown as it stands; the plugin adds no markings of its own and never writes into it. Personal emphasis lives in notes.
- **Adaptive Workspace:** Splits into two balanced columns on screens ≥ 650px; transforms gracefully into tabbed navigation on narrow or mobile screens.

## Colors

The color system uses native Obsidian adaptive environment tokens only.

### 1. Obsidian Native Adaptive Environment
- **Accent:** `var(--interactive-accent)` — Active selections, focus rings, and primary action indicators.
- **Surface Primary:** `var(--background-primary)` — Main scripture reading background.
- **Surface Secondary:** `var(--background-secondary)` — Study pane background, sidebar panels, and modal shells.
- **Surface Hover:** `var(--background-modifier-hover)` — Subtle interactive hover states on buttons and list items.
- **Border Subtle:** `var(--background-modifier-border)` — Crisp 1px structural dividing lines.
- **Text Normal:** `var(--text-normal)` — High-contrast scripture prose and primary headings.
- **Text Muted:** `var(--text-muted)` — Verse numbers in gutter, secondary labels, and timestamps.
- **Text Faint:** `var(--text-faint)` — decoration only (icons, separators); placeholders use Text Muted.
- **Accent Text (plugin token):** `--bsc-accent-text: color-mix(in srgb, var(--interactive-accent) 65%, var(--text-normal))` — every piece of text set in the accent colour (verse numbers, links, active labels). Pure accent on a light background falls below 4.5:1 in many themes (Minimal's #00a868 among them); pulling it toward the text colour keeps the hue and the contrast. Never write `color: var(--interactive-accent)` for text.
- **Scrim on images (the one fixed colour):** the play mark on a video thumbnail is `rgba(0, 0, 0, 0.55)` with a `#fff` glyph. It sits on a photo, not on the theme, so a theme token would not guarantee contrast there.

## Typography

Typography prioritizes continuous, fatigue-free reading comfort for scripture alongside clear, scannable UI hierarchy.

- **Scripture Body (`body`):** Uses Obsidian's reading font `var(--font-text)`, sized at `var(--font-text-size)` with generous line height `var(--line-height-normal)`. Verse paragraphs flow naturally with small raised inline verse numbers that add no height to their lines.
- **Interface & Chrome (`headline`, `title`, `label`):** Uses `var(--font-interface)` for navigation controls, book selectors, modal titles, and section headers.
- **Section Headers:** Uppercase, tracked small labels (`var(--font-ui-smaller)`, letter-spacing ~0.05em, `font-weight: 600`) for accordion panels (e.g. `NOTIZEN ZUM VERS`, `ERWÄHNUNGEN IM VAULT`).
- **Verse Numbers & Counters:** Verse numbers are raised inline buttons (0.7em of the reading size, so they grow with Obsidian's font size) in `--bsc-accent-text`. Hover and the active verse invert: `--bsc-accent-text` as a small filled background, `--background-primary` as the digit colour — legible in light and dark, and visible without relying on hue alone. Note count badges sit in the left gutter beside their verse. A second click on the active verse's text opens its menu.
- **Code & Anchors:** Monospace `var(--font-monospace)` used for keyboard shortcut hints, verse reference syntax, and raw markdown previews.

## Layout

The layout adapts between dual-column and tabbed modes based on container width.

- **Compact Header (Container < 780px):** the omnibox collapses into a small pill (search icon plus the label "Springen" — the icon alone on the phone — 28px high, 44px on touch) beside the chapter title and expands on focus to at most 360 px from the right edge, so the chapter title stays in view (E5); on the phone it still takes the whole bar. The class `is-compact-header` is set from the view's width (not a container query), so there is one source of truth for the state.
- **Dual-Column Mode (Container ≥ 650px):**
  - Left column: Scripture reader (`.bsc-reader`), flexible width.
  - Right column: Personal study panel (`.bsc-study`), 330 px or the dragged width; on an upright iPad 40 % until dragged (E22).
  - Dividing line: 1px `var(--background-modifier-border)`.
- **Single-Column / Mobile Tabbed Mode (Container < 650px):**
  - Top tab strip toggling between `Text` and `Studium` (`Vers 14` once a verse is chosen).
  - Ensures neither scripture reading nor note taking is compressed into an unreadable sub-300px sliver.
- **Where the view opens:** setting „Wo die Bibel aufgeht“, default „Automatisch“ — right sidebar on a computer, main area on iPad and iPhone (a sidebar there is a drawer that hides the text).
- **Gutter Geometry:**
  - Desktop: `--bsc-gutter-width: 44px`.
  - Mobile: `--bsc-gutter-width: 40px`.
  - Houses the verse number and interactive note indicator badge without shifting verse line indentation.

## Elevation & Depth

- **Tonal Layering First:** Surfaces are flat and separated by value contrast (`--background-primary` vs `--background-secondary`) and 1px borders (`--background-modifier-border`). Heavy decorative drop shadows are strictly avoided.
- **Floating Overlays & Popovers:** Dropdown menus (chapter picker, book selection grid, verse action popovers) use subtle ambient elevation matching Obsidian's standard popover tokens (`box-shadow: var(--shadow-s)` or `var(--shadow-l)`).
- **Z-Index Hierarchy (as implemented):**
  - Base scripture & study stream: `z-index: 1`.
  - Expanded compact omnibox, laid over the title bar: `var(--layer-popover, 30)`.
  - Floating verse action popover: `var(--layer-popover, 30)`.
  - Modals (chapter/book picker, shortcuts, quick insert) are Obsidian's own and carry its layering; the plugin sets no value for them.
- **One shared rhythm for state change:** every hover, press and focus transition uses `--bsc-fast` (0.12s, `ease`). Popover and omnibox entrances are the only longer motions, and all of it is switched off under `prefers-reduced-motion`.

## Shapes

- **Base Radius:** `--radius-s` (~4px) for cards, editor containers, buttons, and input fields.
- **Pill Badges:** Fully rounded `9999px` for note count indicators, status pills, and chapter search match chips.
- **Borders:** Crisp 1px solid borders using `var(--background-modifier-border)`. No heavy outer strokes.

## Components

### 1. Navigation Header (`.bsc-nav`)
- Sticky bar with chapter navigation chevron buttons (`‹`, `›`), book & chapter title button trigger, and quick search.
- One quiet "ghost" stage for every button here (arrows, chapter title, keyboard help, collapsed omnibox): transparent at rest, `var(--background-modifier-hover)` on hover, `--radius-s`, focus ring from `--bsc-focus-ring`. Only the chapter-footer navigation carries a border, and it stays muted until hovered.
- The collapsed omnibox names its action ("Springen"); the label exists only in that state. On the phone it is the magnifier alone, so the chapter title keeps its room; a title that still does not fit takes the short form („1Th 5“).
- „Zurück“ is drawn as `undo-2`, not an arrow, with a gap before the chapter group: ‹ › turn the chapter, Obsidian's ← sits above. Its history opens on right-click, long press or ↓; the empty omnibox lists the last five places beneath it as a combobox (E26), in Obsidian's menu look. A chapter arrow that leads past 1. Mose 1 or Offenbarung 22 is disabled and dimmed.
- The two-pane switch on narrow screens is a real tablist: each tab is tied to its panel (`aria-controls`, `role="tabpanel"`) and the active tab alone is in the tab order.

### 2. Scripture Reader (`.bsc-reader`)
- Vertical scrolling container with dedicated left gutter.
- Plain verse text; the active verse gets a subtle outline when selected.

### 3. Verse Action Popover (`.bsc-popover`)
- Floating toolbar appearing on text selection or a click on the verse number.
- One row of actions: copy with source, and an overflow menu labelled „Mehr“ holding attach medium and copy link.

### 4. Study Panel ("Persönliches Studium") (`.bsc-study`)
- Header displaying current selected verse (e.g. `1. Mose 49:14`).
- Collapsible accordion sections with count chips:
  1. `ERWÄHNUNGEN IM VAULT` — notes referencing the verse.
  2. `MEDIEN ZUM VERS` — attached images, audio, and PDFs managed via the media index.

### 5. Book Selection Grid Modal
- Full book overview grouped into biblical canons (Pentateuch, Historical, Poetic, Prophets, Gospels, Epistles).
- Each group tints its cells through `--bsc-book-tint` (the accent mixed in at 38 / 24 / 13 / 4 %); the text stays `--text-normal`. The current book gets an inset accent ring, not a coloured edge.

## Words

Visible text is German and direct:

| Use | Not |
| --- | --- |
| In der Bibel öffnen | im Bibelleser / Leser öffnen |

Settings name what a person sees, not the mechanism: „Ordner der Bibel“, not „Bibel-Ordnerpfad“; no build commands (`npm …`) in the interface — those belong in the README. Write „und“, not „&“.

## Do's and Don'ts

### Do's
- **DO** use Obsidian's CSS custom properties for all chrome, surfaces, text, and borders.
- **DO** respect the 650px breakpoint between two-column split and tabbed view.
- **DO** keep buttons and interactive controls quiet and minimal until hovered or activated.
- **DO** take the focus ring from `--bsc-focus-ring` and the transition time from `--bsc-fast`; never restate them per component. Where a component replaces the outline it must show another visible indicator (ring, border or fill).
- **DO** set information in `--text-muted`. `--text-faint` is for decoration only (icons, separators, chevrons); it falls below 4.5:1 in many themes.
- **DO** let font sizes follow `--font-ui-*`. The one fixed exception is 16px on touch inputs, which keeps iOS from zooming.
- **DO** keep a mobile override beside the rule it changes and limit it to dimensions, so the state is described once.
- **DO** ensure verse text remains the undisputed focal point of the reading interface.

### Don'ts
- **DON'T** hardcode dark/light hex codes for backgrounds, borders, or text copy.
- **DON'T** use saturated AI gradients, glowing shadows, or pulsing animated dots.
- **DON'T** nest cards inside cards inside the study panel.
- **DON'T** override user font families or line heights with non-standard hardcoded styles.
- **DON'T** compress scripture text below comfortable reading widths on mobile.
