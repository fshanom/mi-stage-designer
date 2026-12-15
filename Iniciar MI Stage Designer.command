#!/bin/zsh
cd "$(dirname "$0")"

# Garante o Node no PATH mesmo abrindo pelo Finder
export PATH="$HOME/.nvm/versions/node/v22.19.0/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

PORT=4322
URL="http://127.0.0.1:${PORT}"

# Abre o navegador assim que o servidor subir
(sleep 1.2 && open "$URL") &

echo "=========================================="
echo "  MI STAGE DESIGNER"
echo "  Abrindo em $URL"
echo "  Feche esta janela para encerrar"
echo "  (a luz apaga quando o app fecha)."
echo "=========================================="
node server.mjs
