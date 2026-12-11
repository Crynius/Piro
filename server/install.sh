#!/usr/bin/env bash
# Instalador de Piro para Raspberry Pi OS (Bookworm o más nuevo). Pi 3, 4 y 5.
#
# NO cambia lo de LAFVIN: el carro sigue arrancando con LAFVIN como siempre.
# Piro solo se activa cuando lo pides desde la app (botón "Activar Piro"),
# y vuelve a LAFVIN con "Volver a LAFVIN" o al apagar y prender el carro.
#
# Uso:  cd Piro/server && sudo bash install.sh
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

echo "==> Activando I2C y SPI (no afecta a LAFVIN)"
if command -v raspi-config >/dev/null; then
  raspi-config nonint do_i2c 0 || true
  raspi-config nonint do_spi 0 || true
fi

echo "==> Dependencias de Node (unos minutos la primera vez)"
cd "$DIR"
npm install --omit=dev

if grep -q '"driver": *"ws281x"' config.json; then
  npm install rpi-ws281x-native || echo "   No se pudo instalar rpi-ws281x-native; los LEDs quedarán apagados."
fi

echo "==> Limpiando instalaciones anteriores de Piro"
for old in pirover.service; do
  if [[ -f "/etc/systemd/system/$old" ]]; then
    systemctl disable --now "$old" || true
    rm -f "/etc/systemd/system/$old"
  fi
done

echo "==> Servicios"
NODE_BIN="$(command -v node)"

# Piro: NO arranca solo; lo prende el selector cuando la app lo pide
cat > /etc/systemd/system/piro.service <<EOF
[Unit]
Description=Piro - servidor del carro (se activa desde la app)
After=network-online.target

[Service]
Type=simple
WorkingDirectory=$DIR
ExecStart=$NODE_BIN $DIR/src/index.js
Restart=on-failure
RestartSec=3
User=root

[Install]
WantedBy=multi-user.target
EOF

# Selector: siempre encendido, no toca el hardware
cat > /etc/systemd/system/piro-selector.service <<EOF
[Unit]
Description=Piro - selector entre LAFVIN y Piro
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$DIR
ExecStart=$NODE_BIN $DIR/src/selector.js
Restart=always
RestartSec=3
User=root

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl disable piro.service >/dev/null 2>&1 || true
systemctl stop piro.service >/dev/null 2>&1 || true
systemctl enable piro-selector.service
systemctl restart piro-selector.service

# Aviso si existe main-server.service desactivado (la primera versión de Piro lo desactivaba)
if systemctl cat main-server.service >/dev/null 2>&1 && ! systemctl is-enabled main-server.service >/dev/null 2>&1; then
  echo
  echo "AVISO: main-server.service está desactivado. Si lo desactivó una versión anterior de Piro,"
  echo "       vuelve a activarlo con:  sudo systemctl enable --now main-server"
fi

IP="$(hostname -I | awk '{print $1}')"
echo
echo "Listo. El carro sigue arrancando con LAFVIN como siempre."
echo "  Para usar Piro: abre la app Piro, conéctate a $IP y toca 'Activar Piro'."
echo "  Para volver a LAFVIN: botón 'Volver a LAFVIN' en la app, o apaga y prende el carro."
echo "  Para quitar Piro del todo:  sudo bash $DIR/uninstall.sh"
echo
echo "Si I2C o SPI se acaban de activar, reinicia una vez:  sudo reboot"
