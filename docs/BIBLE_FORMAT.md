# Bible Markdown Format Documentation

This document explains the format used for the New World Translation (NWT) Bible markdown files.

## Directory Structure

The Bible reference is organized into two main sections:

- **Hebräische Schriften** (Hebrew Scriptures / Old Testament) - Books 1-39
- **Christlich-griechische Schriften** (Christian Greek Scriptures / New Testament) - Books 40-66

Each book has its own directory (e.g., `01 1. Mose/`, `40 Matthäus/`) numbered for sorting.

## File Structure

### Chapter Files
Each chapter of a book is stored in a separate file named:
```
[Book Name] [Chapter Number].md
```
Example: `1. Mose 1.md`, `Matthäus 2.md`

### Book Overview Files
Each book directory contains an overview file named after the book:
```
[Book Name].md
```
Example: `1. Mose.md`, `Matthäus.md`

### Main Overview
The root overview file is: `NWT Übersicht.md`

## Chapter File Format

### Header
```
# [Book Name] [Chapter Number]
```
Example: `# 1. Mose 1`

### Navigation Links
Navigation links connect chapters:
```
[[Book Name]] | [[Book Name Chapter|Book Name Chapter →]]
```
Example: `[[1. Mose]] | [[1. Mose 2|1. Mose 2 →]]`

- First link: Links to the book overview
- Second link: Links to the next chapter with a right arrow (→)

### Separator
A horizontal rule separates navigation from content:
```
***
```

### Verse Content
Each verse is marked with a level 6 heading containing the verse number:
```
###### [Verse Number]
[Verse Text]
```

Example:
```
###### 1
Am Anfang erschuf Gott Himmel und Erde.

###### 2
Die Erde nun war formlos und öde...
```

## Wikilinks Format

The markdown files use Wikilink syntax `[[...]]` for internal references:
- `[[Book Name]]` - Simple link to book page
- `[[Book Name Chapter|Display Text]]` - Link with custom display text

## Language

All Bible text is in German (Neue Welt Übersetzung / NWT translation).

## Example Chapter Structure

```markdown
# 1. Mose 1

[[1. Mose]] | [[1. Mose 2|1. Mose 2 →]]
***

###### 1
Am Anfang erschuf Gott Himmel und Erde.

###### 2
Die Erde nun war formlos und öde. Über dem tiefen Wasser war Dunkelheit...

###### 3
Gott sagte: „Es soll Licht erscheinen." Da erschien Licht.
```

## Key Features

- **Verse Numbers**: Easy to identify with level 6 headings
- **Hyperlinked Navigation**: Quick navigation between chapters and books
- **Consistent Formatting**: All chapters follow the same structure
- **Language Preservation**: Original NWT German translation maintained
- **Flat Structure**: Each verse is simply listed in sequence without additional markup
