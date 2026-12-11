#!/usr/bin/env bash
# Quita Piro de la Raspberry y deja el carro solo con LAFVIN.
# Uso:  sudo bash uninstall.sh
set -uo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Ejecuta con sudo:  sudo bash uninstall.sh"
  exit 1
fi

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SAVED_UNIT="$(grep -o '"unit": *"[^"]*"' /var/lib/piro/lafvin.json 2>/dev/null | sed 's/.*"\([^"]*\)"$/\1/' || true)"

echo "==> Deteniendo Piro"
for svc in piro.service piro-selector.service pirover.service; do
  systemctl disable --now "$svc" >/dev/null 2>&1 || true
  rm -f "/etc/systemd/system/$svc"
done
systemctl daemon-reload
rm -rf /var/lib/piro

if [[ -n "$SAVED_UNIT" ]]; then
  echo "==> Asegurando que $SAVED_UNIT (LAFVIN) quede activo"
  systemctl enable "$SAVED_UNIT" >/dev/null 2>&1 || true
  systemctl start "$SAVED_UNIT" >/dev/null 2>&1 || true
fi

echo
echo "Piro quedó desinstalado. Para borrar también sus archivos:"
echo "  sudo rm -rf $(dirname "$DIR")"
echo "Reinicia para dejar todo como antes:  sudo reboot"
