#!/bin/zsh
# Doppelklick im Finder: richtet Bible Study Companion auf diesem Mac ein.
# Fragt nach dem Vault und ruft dann npm run einrichten auf (siehe README, „So fängst du an“).
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js fehlt. Installieren mit:  brew install node   (Homebrew: https://brew.sh)"
  read -r "?Eingabetaste zum Schließen …"
  exit 1
fi

echo "Bible Study Companion einrichten"
echo
echo "Den Vault-Ordner aus dem Finder hierher ziehen (oder den Pfad tippen), dann Eingabetaste:"
read -r VAULT
VAULT="${VAULT%\"}"; VAULT="${VAULT#\"}"; VAULT="${VAULT%\'}"; VAULT="${VAULT#\'}"
VAULT="${VAULT%% }"
VAULT="${VAULT//\\ / }"

if [ ! -d node_modules ]; then
  echo
  echo "━━ Node-Pakete werden installiert (npm ci) …"
  npm ci --no-fund --no-audit || { read -r "?Fehler. Eingabetaste zum Schließen …"; exit 1; }
fi

npm run einrichten --silent -- --vault "$VAULT"
STATUS=$?
echo
read -r "?Eingabetaste zum Schließen …"
exit $STATUS
