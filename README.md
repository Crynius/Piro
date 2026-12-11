# Piro

## 📱 Descargar la app (Android)

<img src="docs/Piro_QR.png" width="220" alt="QR para descargar Piro.apk">

Escanea el QR con la cámara del celular o abre: **https://github.com/Crynius/piro/releases/latest/download/Piro.apk**

Al abrir el archivo, Android pedirá permitir "instalar apps desconocidas": acéptalo e instala.

App Android + servidor en Node.js para manejar un carro robot con Raspberry Pi desde el celular, conectándolo al punto de acceso (hotspot) del propio celular. Está pensada para el kit **LAFVIN 4WD Smart Car** (y kits parecidos tipo Freenove), pero todo se ajusta en un archivo de configuración.

## Qué trae

**App (APK)**
- Video en vivo de la cámara a pantalla completa, en horizontal y sin barras del sistema
- Joystick de manejo y joystick de cámara (paneo/inclinación) usables a la vez con dos dedos
- 3 velocidades, bocina (mantener presionado) y botón STOP
- Modos: Manual, Esquivar obstáculos, Seguir línea y Seguir luz
- Luces: fijas, **direccionales** (blancas al avanzar, rojas al frenar, ámbar al girar), arcoíris, respirar, policía y persecución, con color y brillo
- Telemetría: batería (% y voltios), distancia al obstáculo, FPS, temperatura de la Pi y latencia
- **Freno anti-choque**: no deja avanzar si hay algo a menos de 15 cm
- **Manejo inclinando el celular**
- Soporte para **control Bluetooth** (palanca izquierda maneja, derecha mueve la cámara, A = bocina, B = STOP, LB/RB = velocidad)
- Capturas de la cámara guardadas en la galería (Pictures/Piro)
- Botón **Buscar** que encuentra el carro solo en la red del celular (también en el hotspot)
- Guarda varios carros
- **Wi-Fi del carro**: guardas en la Pi la red del hotspot de tu celular desde la app
- Reiniciar y apagar la Raspberry desde la app

**Servidor (Raspberry Pi)**
- Node.js puro; funciona en **Pi 3, Pi 4 y Pi 5** con Raspberry Pi OS Bookworm o más nuevo
- Muestra la IP en la pantallita OLED
- Se detiene solo si la app pierde conexión (vigilancia de 0,7 s) o si la batería está baja
- La cámara solo se enciende cuando alguien mira (ahorra batería)
- Modo simulación para probar todo en el PC sin carro
- También sirve la misma app como página web: abre `http://IP-del-carro:8080` en cualquier navegador

## Carpetas

```
Piro/
├── app/                  App (HTML/CSS/JS + Capacitor)
│   ├── www/              ← aquí está toda la interfaz (edítala como una web)
│   └── android/          Proyecto Android listo para Android Studio
├── server/               Servidor para la Raspberry
│   ├── config.json       ← pines, canales y calibración
│   ├── install.sh        Instalador (servicio que arranca solo)
│   └── src/
└── .github/workflows/    Compilación del APK en GitHub (opcional)
```

---

## 1. Compilar el APK en tu PC

Necesitas:
- **Node.js 22 o más nuevo**: https://nodejs.org (la versión LTS)
- **Android Studio**: https://developer.android.com/studio (trae su propio Java)

Pasos:

```bash
cd Piro/app
npm install
npx cap sync android
npx cap open android        # o abre la carpeta app/android desde Android Studio
```

En Android Studio:
1. Espera a que termine "Gradle sync" la primera vez (descarga cosas y tarda varios minutos).
2. Menú **Build › Build App Bundle(s) / APK(s) › Build APK(s)**.
3. Cuando termine, toca **locate** en el aviso. El archivo es `app/android/app/build/outputs/apk/debug/app-debug.apk`.
4. Pásalo al celular (cable, Drive, WhatsApp a ti mismo…) e instálalo. Android te pedirá permitir "instalar apps de origen desconocido".

Si tienes el celular conectado por USB con la depuración activada, también puedes darle al botón ▶ de Android Studio y la instala directo.

**Cada vez que cambies algo en `app/www`**, corre `npx cap sync android` antes de volver a compilar.

**Opción sin Android Studio:** este repositorio ya está en GitHub. El archivo `.github/workflows/build-apk.yml` compila el APK en la nube y lo deja en la pestaña *Actions* como "Piro-apk".

## 2. Instalar el servidor en la Raspberry (sin quitar LAFVIN)

Entra a la Raspberry por SSH (`ssh pi@IP-del-carro`) y ejecuta:

```bash
git clone https://github.com/Crynius/Piro.git
cd Piro/server
sudo bash install.sh
sudo reboot        # solo la primera vez, para activar SPI
```

**El carro sigue arrancando con LAFVIN como siempre.** El instalador:
- instala Node.js, `gpiod`, `i2c-tools` y `ffmpeg`
- activa I2C y SPI (no afecta a LAFVIN)
- crea el servicio `piro`, que **no** arranca solo
- crea el servicio `piro-selector` (puerto 8081): siempre encendido, no toca el hardware; solo cambia entre LAFVIN y Piro cuando la app lo pide

**Cambiar de modo**
- **Activar Piro:** en la app Piro conéctate al carro. Si está en LAFVIN te pregunta "¿Activar Piro?". LAFVIN se pausa mientras usas Piro.
- **Volver a LAFVIN:** Ajustes › **Volver a LAFVIN**, o simplemente **apaga y prende el carro**.
- Si Piro no logra arrancar, el selector devuelve el carro a LAFVIN solo.

**Quitar Piro del todo:**
```bash
sudo bash ~/Piro/server/uninstall.sh
sudo rm -rf ~/Piro
sudo reboot
```

Ver qué está pasando: `journalctl -u piro -f` y `journalctl -u piro-selector -f`

## 3. Conectarlo al hotspot del celular

La Raspberry tiene que conocer la red del punto de acceso de tu celular. Dos formas:

**A. Desde la app (la más cómoda).** Con el carro conectado a tu Wi-Fi de casa, entra a ⚙ **Ajustes › Wi-Fi del carro**, escribe el nombre y la contraseña del hotspot de tu celular y toca **Guardar red**. La próxima vez que el carro encienda sin tu Wi-Fi de casa, se conectará solo al celular.

**B. Al grabar la tarjeta SD.** En Raspberry Pi Imager, en "Configure wireless LAN" pon el nombre y la contraseña del hotspot.

Luego:
1. Activa el punto de acceso del celular.
2. Enciende el carro y espera unos 30–60 s. La IP aparece en la pantalla OLED (y Android la muestra en *Punto de acceso › Dispositivos conectados*).
3. Abre la app y toca **Buscar**, o escribe la IP y toca **Conectar**.

Consejo: usa la banda de **2,4 GHz** en el hotspot si la Pi no lo ve.

## 4. Ajustar a tu hardware (`server/config.json`)

Los valores vienen del diseño Freenove 4WD, que es la base del kit LAFVIN (las librerías del kit en `/opt/Code/Pi4/Server` tienen los mismos nombres: `Motor.py`, `ADC.py`, `Ultrasonic.py`…). **No pude probarlo con tu carro**, así que revisa esto la primera vez:

| Si pasa esto | Cambia en `config.json` |
|---|---|
| Un lado de ruedas gira al revés | `motors.invertLeft` o `motors.invertRight` → `true` |
| Al girar a la izquierda va a la derecha | `motors.swapSides` → `true` |
| Una sola rueda va al revés | intercambia `forward` y `reverse` de esa rueda |
| La cámara se mueve al revés | Ajustes de la app › Invertir eje (o `servos[].invert`) |
| La batería marca un voltaje raro | mide con multímetro y ajusta `battery.multiplier` |
| Los LEDs no prenden en Pi 3/4 | prueba `leds.driver: "ws281x"` (usa GPIO18) y reinstala |
| La pantallita OLED se ve rara | `oled.height`: 32 o 64 según tu pantalla |
| Pines distintos | `buzzer.pin`, `ultrasonic`, `lineSensors` (números BCM) |

Para comparar con los pines del kit original:
```bash
grep -n "GPIO\|pin\|0x" /opt/Code/Pi4/Server/*.py     # en Pi 5: /opt/Code/Pi5/Server-pi5
```

Después de editar: `sudo systemctl restart piro` (si está en modo Piro)

Otros ajustes útiles:
- `name`: nombre que sale en la app
- `pin`: pon un número (ej. `"1234"`) para que nadie más pueda manejar tu carro
- `motors.speedLevels`: potencia de las 3 velocidades
- `camera.hflip` / `camera.vflip`: voltear la imagen

## 5. Probar sin el carro (en tu PC)

```bash
cd Piro/server
npm install
npm run sim
```
Abre http://127.0.0.1:8080 y se conecta solo. Verás una imagen de prueba; maneja con **W A S D**, cámara con las flechas, bocina con la barra espaciadora, velocidad con 1/2/3 y STOP con Esc. Con `DEBUG=1 npm run sim` ves en la consola lo que harían los motores.

## Cómo hablan la app y el carro

Todo va por el puerto **8080**:
- `ws://IP:8080/ws` — comandos y telemetría en JSON, por ejemplo `{"t":"drive","x":0.2,"y":0.8}`, `{"t":"led","mode":"rainbow"}`, `{"t":"horn","on":true}`, `{"t":"mode","name":"avoid"}`
- `http://IP:8080/stream.mjpg` — video MJPEG
- `http://IP:8080/snapshot.jpg` — última imagen
- `/api/info`, `/api/wifi`, `/api/wifi/scan`, `/api/system`

Los mensajes están en `server/src/index.js` (`handleMessage`) y en `app/www/js/main.js`.

## Problemas comunes

- **"No encontré el carro"**: el celular y el carro deben estar en la misma red. Si el celular es el hotspot, el celular no debe estar conectado a otro Wi-Fi.
- **No hay video**: revisa la cinta de la cámara y prueba `rpicam-hello --list-cameras` en la Pi.
- **Los motores no se mueven y el log dice "MODO SIMULACIÓN"**: I2C no está activo o falló `npm install`. Corre `sudo i2cdetect -y 1`; debería aparecer `40` (PCA9685).
- **Sensores sin datos**: instala `gpiod` (`sudo apt install gpiod`) y revisa que el servicio de LAFVIN esté detenido.
