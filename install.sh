#!/usr/bin/env bash
# Piro: instalación (y actualización) en una línea.
#
#   curl -sSL https://raw.githubusercontent.com/Crynius/Piro/main/install.sh | sudo bash
#
# Opcional al final:  | sudo bash -s -- --solo   o   --compartido
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Ejecuta con sudo:  curl -sSL https://raw.githubusercontent.com/Crynius/Piro/main/install.sh | sudo bash"
  exit 1
fi

REPO="https://github.com/Crynius/Piro.git"
USER_NAME="${SUDO_USER:-pi}"
USER_HOME="$(getent passwd "$USER_NAME" | cut -d: -f6)"
DEST="${USER_HOME:-/home/pi}/Piro"

echo "==> Piro: preparando"
command -v git >/dev/null || { apt-get update && apt-get install -y git; }

if [[ -d "$DEST/.git" ]]; then
  echo "==> Actualizando $DEST"
  git config --global --add safe.directory "$DEST" 2>/dev/null || true
  git -C "$DEST" pull --ff-only
else
  echo "==> Descargando Piro en $DEST"
  git clone --depth 1 "$REPO" "$DEST"
fi
chown -R "$USER_NAME":"$USER_NAME" "$DEST" 2>/dev/null || true

exec bash "$DEST/server/install.sh" "$@"
