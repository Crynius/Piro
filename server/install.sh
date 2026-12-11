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
PROFILE=""
BRIDGE=""
CELLS=""
for a in "$@"; do
  case "$a" in
    --solo) MODE=solo ;;
    --compartido|--shared) MODE=compartido ;;
    --perfil=*) PROFILE="${a#*=}" ;;
    --puente=*) BRIDGE="${a#*=}" ;;
    --pilas=*) CELLS="${a#*=}" ;;
  esac
done
LOCAL_CFG="$DIR/config.local.json"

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

# ---------- perfil de hardware ----------
# lafvin   = placa con chip PCA9685 (LAFVIN, Freenove y clones)
# generico = chasis con puente H (TB6612, L298N o DRV8833) conectado directo a la Raspberry
if [[ -z "$PROFILE" && -f "$LOCAL_CFG" ]]; then
  PROFILE="$(grep -o '"profile": *"[^"]*"' "$LOCAL_CFG" 2>/dev/null | sed 's/.*"\([^"]*\)"$/\1/' || true)"
fi
if [[ -z "$PROFILE" ]]; then
  if [[ "$HAS_KIT" == yes ]] || { command -v i2cget >/dev/null && i2cget -y 1 0x40 0x00 >/dev/null 2>&1; }; then
    PROFILE=lafvin
  else
    PROFILE=generico
  fi
  if [[ -r /dev/tty ]]; then
    echo
    echo "¿Qué placa controla los motores de tu carro?"
    echo "  1) Placa del kit con chip PCA9685 (LAFVIN, Freenove y parecidas)"
    echo "  2) Puente H conectado directo a la Raspberry (TB6612, L298N o DRV8833)"
    def=1; [[ "$PROFILE" == generico ]] && def=2
    read -r -p "Elige 1 o 2 [$def]: " ans < /dev/tty || true
    case "${ans:-$def}" in 2) PROFILE=generico ;; *) PROFILE=lafvin ;; esac
  fi
fi
if [[ "$PROFILE" == generico && -z "$BRIDGE" ]]; then
  BRIDGE="$(grep -o '"type": *"[^"]*"' "$LOCAL_CFG" 2>/dev/null | head -1 | sed 's/.*"\([^"]*\)"$/\1/' || true)"
  if [[ -z "$BRIDGE" ]]; then
    BRIDGE=tb6612
    if [[ -r /dev/tty ]]; then
      echo
      echo "¿Qué puente H tienes?"
      echo "  1) TB6612FNG   2) L298N   3) DRV8833"
      read -r -p "Elige 1, 2 o 3 [1]: " ans < /dev/tty || true
      case "${ans:-1}" in 2) BRIDGE=l298n ;; 3) BRIDGE=drv8833 ;; *) BRIDGE=tb6612 ;; esac
    fi
  fi
fi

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

if [[ "$PROFILE" == generico && -z "$CELLS" ]]; then
  CELLS="$(grep -o '"cells": *[0-9]' "$LOCAL_CFG" 2>/dev/null | grep -o '[0-9]$' || true)"
  if [[ -z "$CELLS" ]]; then
    CELLS=3
    if [[ -r /dev/tty ]]; then
      echo
      echo "¿Cuántas pilas 18650 alimentan los motores?"
      echo "  2) 2 pilas (7,4 V)     3) 3 pilas (11,1 V)"
      read -r -p "Elige 2 o 3 [3]: " ans < /dev/tty || true
      [[ "${ans:-3}" == 2 ]] && CELLS=2
    fi
  fi
fi
if [[ "$PROFILE" == generico && "$CELLS" == 3 && "$BRIDGE" == drv8833 ]]; then
  echo
  echo "AVISO: el DRV8833 aguanta máximo ~10 V. Con 3 pilas (12,6 V cargadas) se puede dañar."
  echo "       Usa 2 pilas, o cambia a un TB6612 o L298N."
fi
echo "==> Perfil de hardware: $PROFILE${BRIDGE:+ ($BRIDGE)}${CELLS:+, $CELLS pilas}"
node -e "
const fs=require('fs'); const p='$LOCAL_CFG';
let c={}; try{c=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){}
c.profile='$PROFILE';
if ('$BRIDGE') c.hbridge={...(c.hbridge||{}), type:'$BRIDGE'};
if ('$CELLS') {
  // 3 pilas = misma potencia que el kit LAFVIN · 2 pilas = un poco menos, se compensa el arranque
  const three = '$CELLS' === '3';
  c.cells = Number('$CELLS');
  c.motors = { ...(c.motors||{}), speedLevels: three ? [0.4, 0.7, 1.0] : [0.5, 0.8, 1.0], minDuty: three ? 600 : 900 };
  // divisor de batería recomendado: 47 kΩ arriba y 12 kΩ abajo (x4,92)
  c.battery = three ? { multiplier: 4.92, full: 12.6, empty: 9.9, cutoff: 9.6 } : { multiplier: 4.92, full: 8.4, empty: 6.6, cutoff: 6.3 };
}
fs.writeFileSync(p, JSON.stringify(c,null,2));
"

NEED_REBOOT=no
if [[ "$PROFILE" == generico ]]; then
  BOOTCFG=/boot/firmware/config.txt; [[ -f "$BOOTCFG" ]] || BOOTCFG=/boot/config.txt
  if [[ -f "$BOOTCFG" ]] && ! grep -q "^dtoverlay=pwm-2chan" "$BOOTCFG"; then
    echo "==> Activando PWM por hardware en GPIO12 y GPIO13 (velocidad de los motores)"
    printf '\n[all]\n# Piro: velocidad de los motores (puente H)\ndtoverlay=pwm-2chan,pin=12,func=4,pin2=13,func2=4\n' >> "$BOOTCFG"
    NEED_REBOOT=yes
  fi
fi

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
echo "  Cambiar de placa:  sudo bash $DIR/install.sh --perfil=generico --puente=l298n --pilas=3   (o --perfil=lafvin)"
echo "  Quitar Piro:       sudo bash $DIR/uninstall.sh"
echo
if [[ "$NEED_REBOOT" == yes ]]; then
  echo "IMPORTANTE: reinicia ahora para activar la velocidad de los motores:  sudo reboot"
else
  echo "Si I2C o SPI se acaban de activar, reinicia una vez:  sudo reboot"
fi
