#!/usr/bin/env bash
# Instalador de Piro para Raspberry Pi OS (Bookworm o más nuevo). Pi 3, 4 y 5.
#
# Dos modos:
#   solo        Piro arranca solo al prender el carro. Para carros sin otro programa,
#               o si prefieres usar solo Piro.
#   compartido  El programa original del kit (por ejemplo LAFVIN) sigue arrancando
#               como siempre y Piro se activa desde la app ("Activar Piro").
#
# Uso:  sudo bash install.sh              (pregunta o detecta el modo)
#       sudo bash install.sh --solo
#       sudo bash install.sh --compartido
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Ejecuta con sudo:  sudo bash install.sh"
  exit 1
fi

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE=/var/lib/piro
mkdir -p "$STATE"

MODE=""
for a in "$@"; do
  case "$a" in
    --solo) MODE=solo ;;
    --compartido|--shared) MODE=compartido ;;
  esac
done

# ---------- ¿el carro ya trae otro programa? ----------
KIT_UNIT=""
find_kit_unit() {
  local pid unit
  pid="$(ss -ltnpH 'sport = :5000' 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2 || true)"
  if [[ -n "$pid" ]]; then
    unit="$(grep -o 'system.slice/[^/]*\.service' "/proc/$pid/cgroup" 2>/dev/null | head -1 | cut -d/ -f2 || true)"
    [[ -n "$unit" && "$unit" != piro*.service ]] && { echo "$unit"; return; }
  fi
  for f in /etc/systemd/system/*.service /lib/systemd/system/*.service; do
    [[ -f "$f" ]] && grep -q "/opt/Code" "$f" && { basename "$f"; return; }
  done
  grep -o '"unit": *"[^"]*"' "$STATE/lafvin.json" 2>/dev/null | sed 's/.*"\([^"]*\)"$/\1/' || true
}
KIT_UNIT="$(find_kit_unit)"
HAS_KIT=no
if [[ -n "$KIT_UNIT" || -d /opt/Code ]] || ss -ltnH 'sport = :5000' 2>/dev/null | grep -q .; then HAS_KIT=yes; fi

# ---------- elegir modo ----------
if [[ -z "$MODE" && -f "$STATE/mode" ]]; then
  MODE="$(cat "$STATE/mode")"   # al actualizar se conserva el modo elegido
fi
if [[ -z "$MODE" ]]; then
  if [[ "$HAS_KIT" == yes ]]; then
    MODE=compartido
    if [[ -r /dev/tty ]]; then
      echo
      echo "Este carro ya trae su propio programa (${KIT_UNIT:-programa del kit})."
      echo "  1) Compartido: el programa del kit sigue siendo el principal y Piro se activa desde la app (recomendado)"
      echo "  2) Solo Piro: Piro arranca solo al prender el carro (el programa del kit queda pausado)"
      read -r -p "Elige 1 o 2 [1]: " ans < /dev/tty || true
      [[ "${ans:-1}" == 2 ]] && MODE=solo
    fi
  else
    MODE=solo
  fi
fi
echo "$MODE" > "$STATE/mode"
echo "==> Instalando Piro desde $DIR (modo: $MODE)"

# ---------- dependencias ----------
echo "==> Paquetes del sistema"
apt-get update
apt-get install -y nodejs npm build-essential python3 gpiod i2c-tools ffmpeg git

echo "==> Activando I2C y SPI"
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

# ---------- servicios ----------
echo "==> Servicios"
NODE_BIN="$(command -v node)"

cat > /etc/systemd/system/piro.service <<EOF
[Unit]
Description=Piro - servidor del carro
After=network-online.target
Wants=network-online.target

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

# Selector: siempre encendido, no toca el hardware; cambia entre Piro y el programa del kit
cat > /etc/systemd/system/piro-selector.service <<EOF
[Unit]
Description=Piro - selector entre Piro y el programa del kit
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
systemctl enable piro-selector.service
systemctl restart piro-selector.service

if [[ "$MODE" == solo ]]; then
  if [[ -n "$KIT_UNIT" ]]; then
    echo "==> Pausando $KIT_UNIT (programa del kit) para que no choque con Piro"
    systemctl disable --now "$KIT_UNIT" || true
    printf '{ "unit": "%s", "disabledBySolo": true }\n' "$KIT_UNIT" > "$STATE/lafvin.json"
  fi
  systemctl enable piro.service
  systemctl restart piro.service
else
  systemctl disable piro.service >/dev/null 2>&1 || true
  systemctl stop piro.service >/dev/null 2>&1 || true
  # si antes estaba en modo solo, el programa del kit vuelve a ser el principal
  if grep -q '"disabledBySolo": true' "$STATE/lafvin.json" 2>/dev/null && [[ -n "$KIT_UNIT" ]]; then
    systemctl enable --now "$KIT_UNIT" || true
    printf '{ "unit": "%s" }\n' "$KIT_UNIT" > "$STATE/lafvin.json"
  fi
fi

IP="$(hostname -I | awk '{print $1}')"
echo
if [[ "$MODE" == solo ]]; then
  echo "Listo. Piro arranca solo cada vez que prendes el carro."
  echo "  Abre la app Piro y conéctate a $IP (o toca Buscar)."
else
  echo "Listo. El carro sigue arrancando con su programa original como siempre."
  echo "  Para usar Piro: abre la app Piro, conéctate a $IP y toca 'Activar Piro'."
  echo "  Para volver al programa del kit: botón en Ajustes de la app, o apaga y prende el carro."
fi
echo "  Cambiar de modo:   sudo bash $DIR/install.sh --solo   (o --compartido)"
echo "  Quitar Piro:       sudo bash $DIR/uninstall.sh"
echo
echo "Si I2C o SPI se acaban de activar, reinicia una vez:  sudo reboot"
