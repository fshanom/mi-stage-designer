#!/bin/zsh
# Instala o alinhamento automático de letra (stable-ts + Whisper) só nesta pasta.
# Apagar ia/.venv e ia/modelos remove tudo.
set -e
cd "$(dirname "$0")"
MODELO="${1:-small}"

if [[ ! -x .venv/bin/python ]]; then
  echo "==> Criando o ambiente Python em ia/.venv"
  python3 -m venv .venv
fi

if ! .venv/bin/python -c "import stable_whisper" 2>/dev/null; then
  echo "==> Instalando stable-ts (Whisper + PyTorch). Demora uns minutos."
  .venv/bin/python -m pip install --upgrade pip --quiet
  .venv/bin/python -m pip install --quiet "stable-ts==2.19.1" "openai-whisper==20250625" numpy certifi
fi

# O Python do python.org pode vir sem certificados (falta rodar o "Install Certificates").
# Usa a lista do certifi só aqui dentro, sem mexer no Python do sistema.
export SSL_CERT_FILE="$(.venv/bin/python -c 'import certifi; print(certifi.where())')"

echo "==> Baixando o modelo Whisper '$MODELO' (cerca de 480 MB) em ia/modelos"
mkdir -p modelos
.venv/bin/python -c "import stable_whisper; stable_whisper.load_model('$MODELO', download_root='modelos', device='cpu'); print('modelo ok')"

echo "$MODELO" > .instalado
echo "==> Pronto."
