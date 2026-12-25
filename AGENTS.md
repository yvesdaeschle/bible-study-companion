# Bible Study Companion

- Nach jedem abgeschlossenen Fix oder zusammengehörigen Fixpaket eine neue Patch-Version erstellen. Bei größeren Änderungen die passende Minor- oder Major-Version wählen.
- Version nur in `manifest.json` pflegen — mit `npm run bump -- patch` (oder `minor`, `major`, `x.y.z`). `package.json` und `package-lock.json` bleiben auf `0.0.0`; README und Workflows nennen keine feste Version. Ein Push auf `main` veröffentlicht neue Manifest-Versionen automatisch als GitHub-Release und behält nur die zwei neuesten Releases.
- Vor dem Abschluss `npm run verify` ausführen. Das Paketieren entfernt ältere versionierte Bible-Study-Companion-ZIPs direkt unter `releases/`. Vault-Sicherungen und andere Archive erhalten.
- `src/core/` und `src/data/` bleiben frei von Obsidian-Imports; keine Node.js-Imports in `src/` (`isDesktopOnly: false`).
