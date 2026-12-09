#!/usr/bin/env bash
# Instalador de Piro para Raspberry Pi OS (Bookworm o más nuevo). Pi 3, 4 y 5.
# Uso:  cd pirover/server && sudo bash install.sh
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Ejecuta con sudo:  sudo bash install.sh"
  exit 1
fi

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
echo "==> Instalando Piro desde $DIR"

echo "==> Paquetes del sistema"
apt-get update
apt-get install -y nodejs npm build-essential python3 gpiod i2c-tools ffmpeg

echo "==> Activando I2C y SPI"
if command -v raspi-config >/dev/null; then
  raspi-config nonint do_i2c 0 || true
  raspi-config nonint do_spi 0 || true
fi

echo "==> Dependencias de Node (esto tarda unos minutos la primera vez)"
cd "$DIR"
npm install --omit=dev

if grep -q '"driver": *"ws281x"' config.json; then
  echo "==> Driver de LEDs ws281x (solo Pi 3/4)"
  npm install rpi-ws281x-native || echo "   No se pudo instalar rpi-ws281x-native; los LEDs quedarán apagados."
fi

echo "==> Desactivando el servidor original de LAFVIN (se puede reactivar luego)"
# Busca el servicio que corre el código del kit (/opt/Code) o que usa el puerto 5000
SVCS="main-server.service"
for f in /etc/systemd/system/*.service /lib/systemd/system/*.service; do
  [[ -f "$f" ]] && grep -q "/opt/Code" "$f" && SVCS="$SVCS $(basename "$f")"
done
PID5000="$(ss -ltnpH 'sport = :5000' 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2 || true)"
if [[ -n "$PID5000" ]]; then
  U="$(ps -o unit= -p "$PID5000" 2>/dev/null | tr -d ' ' || true)"
  [[ "$U" == *.service ]] && SVCS="$SVCS $U"
fi
for svc in $(echo $SVCS | tr ' ' '\n' | sort -u); do
  if systemctl list-unit-files "$svc" >/dev/null 2>&1 && systemctl cat "$svc" >/dev/null 2>&1; then
    systemctl disable --now "$svc" || true
    echo "   $svc desactivado. Para volver a él: sudo systemctl enable --now $svc && sudo systemctl disable --now pirover"
  fi
done

echo "==> Servicio systemd"
NODE_BIN="$(command -v node)"
cat > /etc/systemd/system/pirover.service <<EOF
[Unit]
Description=Piro - servidor del carro robot
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$DIR
ExecStart=$NODE_BIN $DIR/src/index.js
Restart=always
RestartSec=3
User=root
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable pirover.service
systemctl restart pirover.service

IP="$(hostname -I | awk '{print $1}')"
echo
echo "Listo. Piro arranca solo al encender el carro."
echo "  Abre la app y conéctate a:  $IP  (puerto 8080)"
echo "  O desde un navegador:       http://$IP:8080"
echo "  Ver registros:              journalctl -u pirover -f"
echo
echo "Si I2C o SPI se acaban de activar, reinicia una vez:  sudo reboot"
