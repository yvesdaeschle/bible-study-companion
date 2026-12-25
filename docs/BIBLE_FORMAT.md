# Bible Markdown Format

This document explains the Markdown chapter format expected by **Bible Study Companion**.

## Directory Structure

The Bible folder contains one directory per book, numbered for sorting:

- **Books 1–39** (Altes Testament / Old Testament)
- **Books 40–66** (Neues Testament / New Testament)

Example directories: `01 1. Mose/`, `40 Matthäus/`.

## File Structure

### Chapter Files
Each chapter of a multi-chapter book is stored in a separate file named:

```text
[Book Name] [Chapter Number].md
```

Example: `1. Mose 1.md`, `Matthäus 2.md`

Single-chapter books (`Obadja.md`, `Philemon.md`, `2. Johannes.md`, `3. Johannes.md`, `Judas.md`) are named after the book itself.

### Book Overview Files
Each book directory may contain an overview file named after the book:

```text
[Book Name].md
```

Example: `1. Mose.md`, `Matthäus.md`

### Main Overview (Optional)
An optional root overview file (for example `Bibel Übersicht.md`) can link to the books.

## Chapter File Format

### Header
```markdown
# [Book Name] [Chapter Number]
```

### Navigation Links (Optional)
```markdown
[[Book Name]] | [[Book Name Chapter|Book Name Chapter →]]
```

### Separator
A horizontal rule separates header/navigation from the verses:

```markdown
***
```

### Verse Content
Each verse is marked with a level 6 heading containing the verse number:

```markdown
###### 1
Am Anfang schuf Gott die Himmel und die Erde.

###### 2
Und die Erde war wüst und leer; und Finsternis war über der Tiefe …
```

*(Example wording from the public-domain Elberfelder Bibel 1905.)*

### Psalm Superscriptions
Optional psalm superscriptions placed before verse 1 use:

```markdown
###### -
*Ein Psalm Davids.*
```

### Stanza Headings (Acrostics)
Level 5 headings before a verse (e.g. Hebrew letters in Psalm 119) are kept outside the verse text.

## Wikilinks Format
- `[[Book Name]]` — link to book overview
- `[[Book Name Chapter|Display Text]]` — link to chapter with display label
- `[[Book Name Chapter#Verse|Display Text]]` — link anchored to a verse

## Example Chapter File

```markdown
# 1. Mose 1

[[1. Mose]] | [[1. Mose 2|1. Mose 2 →]]
***

###### 1
Am Anfang schuf Gott die Himmel und die Erde.

###### 2
Und die Erde war wüst und leer; und Finsternis war über der Tiefe, und der Geist Gottes schwebte über den Wassern.

###### 3
Und Gott sprach: Es werde Licht! Und es ward Licht.
```

*(Example wording from the public-domain Elberfelder Bibel 1905.)*

## Design Principles
- **Verse Numbers:** Unambiguous `###### N` headings
- **Read-only:** The plugin only reads chapter files and never modifies them
- **Consistent Structure:** Works with any Bible translation converted into this format
- **Unicode-safe:** Paths are matched in both NFC and NFD (macOS)
