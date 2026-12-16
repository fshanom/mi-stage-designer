#!/bin/bash
# Monta o kit pra instalar os dois apps em outro Mac: dist/Kit MI Show.zip
#   npm run kit                  gera o app de novo e monta o kit
#   npm run kit -- --sem-gerar   usa o app que já está em dist/
# O MI Playback Manager sai do último commit dele (empacotar.sh). Outra pasta: MI_PLAYBACK=/caminho npm run kit
set -euo pipefail
cd "$(dirname "$0")/.."

PLAYBACK="${MI_PLAYBACK:-../mi-playback-manager}"
APP="dist/mac-arm64/MI Stage Designer.app"
KIT="dist/Kit MI Show"

if [ ! -f "$PLAYBACK/empacotar.sh" ]; then
  echo "Não achei o MI Playback Manager em $PLAYBACK. Clona ele do lado deste projeto, ou usa MI_PLAYBACK=/caminho npm run kit."
  exit 1
fi
if [ -n "$(git -C "$PLAYBACK" status --porcelain)" ]; then
  echo "O MI Playback Manager tem mudanças sem commit, e elas ficariam fora do kit. Commita antes."
  exit 1
fi

[ "${1:-}" = "--sem-gerar" ] || npm run build:app
[ -d "$APP" ] || { echo "Falta o app em $APP. Roda sem --sem-gerar."; exit 1; }

rm -rf "$KIT" "$KIT.zip"
mkdir -p "$KIT"
"$PLAYBACK/empacotar.sh"
VERSAO="$(sed -n 's/^-- @version //p' "$PLAYBACK/MI Playback Manager.lua" | head -1)"
ditto -x -k "$PLAYBACK/dist/mi-playback-manager-v$VERSAO.zip" "$KIT"
ditto "$APP" "$KIT/MI Stage Designer.app"
cp kit/instalar.command "$KIT/"
chmod +x "$KIT/instalar.command"
# O passo a passo é o do README: um texto só
sed -n '/<!-- kit:começo -->/,/<!-- kit:fim -->/p' README.md | grep -v '<!-- kit:' > "$KIT/LEIA-ME.txt"
[ -s "$KIT/LEIA-ME.txt" ] || { echo "Não achei o passo a passo no README."; exit 1; }
ditto -c -k --keepParent "$KIT" "$KIT.zip"
rm -rf "$KIT" # só o zip: um segundo .app solto confundiria o Spotlight
echo "Pronto: $KIT.zip ($(du -h "$KIT.zip" | awk '{print $1}')), com o MI Playback Manager v$VERSAO"
