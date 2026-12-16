#!/bin/bash
# Kit MI Show: instala o MI Stage Designer e o MI Playback Manager neste Mac e diz o que falta.
# Duplo clique (ou, no Terminal: bash instalar.command). Pode rodar de novo quando quiser.
#
# Opções:
#   --conferir         não instala nada, só diz o que falta
#   --destino <pasta>  onde pôr o app (padrão: /Applications)
#   --sem-playback     não instala o MI Playback Manager
set -u

KIT="$(cd "$(dirname "$0")" && pwd)"
APP="MI Stage Designer.app"
DESTINO="/Applications"
INSTALAR=1
PLAYBACK=1
while [ $# -gt 0 ]; do
  case "$1" in
    --conferir) INSTALAR=0; shift ;;
    --destino) DESTINO="${2:?falta a pasta}"; shift 2 ;;
    --sem-playback) PLAYBACK=0; shift ;;
    *) echo "Opção desconhecida: $1"; exit 2 ;;
  esac
done

titulo() { printf '\n\033[1m%s\033[0m\n' "$1"; }
ok()     { printf '  \033[32m✓\033[0m %s\n' "$1"; }
falta()  { printf '  \033[33m!\033[0m %s\n' "$1"; }
fim() {
  echo
  if [ -t 0 ]; then read -r -p "Aperta Enter pra fechar. " _; fi
  exit "$1"
}

if [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" != "1" ]; then
  falta "Este Mac é Intel. O MI Stage Designer só roda em Mac com chip Apple (M1 ou mais novo)."
  fim 1
fi
if [ "$(sw_vers -productVersion | cut -d. -f1)" -lt 13 ]; then
  falta "O MI Stage Designer precisa do macOS 13 ou mais novo. Este Mac tem o $(sw_vers -productVersion)."
  fim 1
fi

if [ "$INSTALAR" = 1 ]; then
  titulo "1. MI Stage Designer"
  [ -d "$KIT/$APP" ] || { falta "Não achei o app do lado deste instalador. Descompacta o kit inteiro e tenta de novo."; fim 1; }
  while pgrep -f "$DESTINO/$APP/Contents/MacOS/" >/dev/null; do
    falta "O MI Stage Designer está aberto (a luz apaga quando ele fecha)."
    [ -t 0 ] || fim 1
    read -r -p "    Fecha ele e aperta Enter. " _
  done
  # Copia do lado e só então troca: se a cópia falhar, o app que já estava continua
  NOVO="$DESTINO/.$APP.novo"
  rm -rf "$NOVO"
  if ! ditto "$KIT/$APP" "$NOVO"; then rm -rf "$NOVO"; falta "Não consegui copiar pra $DESTINO."; fim 1; fi
  rm -rf "${DESTINO:?}/$APP"
  mv "$NOVO" "$DESTINO/$APP" || { falta "Não consegui pôr o app em $DESTINO."; fim 1; }
  ok "Instalado em $DESTINO. O show guardado neste Mac não foi mexido."

  if [ "$PLAYBACK" = 1 ]; then
    titulo "2. MI Playback Manager"
    if [ -f "$KIT/mi-playback-manager/instalar-mac.command" ]; then
      bash "$KIT/mi-playback-manager/instalar-mac.command" </dev/tty || falta "O MI Playback não terminou de instalar. Resolve o que está acima e roda este instalador de novo."
    else
      falta "Não achei a pasta mi-playback-manager no kit."
    fi
  fi
fi

titulo "O que falta neste Mac"
if grep -qs "MI Show" "$HOME/Library/Audio/MIDI Configurations/"*.mcfg; then ok "Porta MIDI MI Show"
else falta "Criar a porta MIDI MI Show (passo 3 do LEIA-ME)"; fi
if grep -qs '^csurf_[0-9]*=HTTP ' "$HOME/Library/Application Support/REAPER/reaper.ini"; then ok "Interface web do Reaper"
else falta "Ligar a interface web do Reaper (passo 4 do LEIA-ME)"; fi
echo "  Daqui não dá pra conferir: a saída MIDI no Reaper (passo 4) e o show importado (passo 5)."
fim 0
