# Piro 🔥

**Software libre y gratis para manejar tu carrito robot con Raspberry Pi desde el celular**, sin depender de la app de la marca del kit. Te conectas con el punto de acceso (hotspot) de tu propio celular: no necesitas Wi-Fi ni internet en casa.

<img src="docs/Piro_QR.png" width="200" alt="QR para descargar Piro.apk">

**App Android:** escanea el QR o abre https://github.com/Crynius/Piro/releases/latest/download/Piro.apk

## ¿Con qué carros funciona?

| Kit | Estado |
|---|---|
| **LAFVIN 4WD Smart Car** (Raspberry Pi) | ✅ Probado |
| **Freenove 4WD Smart Car** y clones con la misma placa (chip PCA9685, 4 motores, 2 servos de cámara) | ✅ Debería funcionar (misma placa) |
| **Carro genérico armado por ti** (chasis de Temu/AliExpress + puente H **TB6612**, L298N o DRV8833) — ver [Arma tu propio carro](#️-arma-tu-propio-carro-más-barato-que-un-kit-de-marca) | 🧪 Listo, sin probar todavía en un carro real |
| Kits con placas propias (SunFounder Robot HAT, Yahboom…) | ⏳ Todavía no; se pueden ir agregando |

Raspberry Pi **3, 4 o 5** con Raspberry Pi OS **Bookworm o más nuevo**.

Si tu kit trae otro programa (como LAFVIN), **Piro no lo borra**: puedes usar los dos.

---

## 🚀 Guía paso a paso (desde cero)

### 1. Lo que necesitas
- El carrito armado con su Raspberry Pi y las baterías cargadas
- Una tarjeta microSD (16 GB o más)
- Un PC (Windows, Mac o Linux) y tu celular Android

> Si tu kit ya trae la tarjeta grabada (como LAFVIN), salta al paso 3.

### 2. Grabar la tarjeta SD
1. Descarga **Raspberry Pi Imager**: https://www.raspberrypi.com/software/
2. Elige tu modelo de Raspberry, **Raspberry Pi OS (64-bit)** y tu tarjeta.
3. Cuando pregunte por **personalizar / editar ajustes**:
   - **Usuario y contraseña**: por ejemplo `pi` y una contraseña que recuerdes
   - **Wi-Fi**: el **nombre y la contraseña del punto de acceso de tu celular**
   - En la pestaña **Servicios**: activa **SSH** (con contraseña)
4. Graba la tarjeta y ponla en la Raspberry.

### 3. Prender y encontrar la IP del carro
1. Activa el **punto de acceso** de tu celular (mejor en **2,4 GHz**) y deja los **datos móviles** prendidos.
2. Prende el carro y espera 1 minuto.
3. En el celular ve a *Ajustes › Punto de acceso › Dispositivos conectados*: ahí aparece `raspberrypi` con su **IP** (por ejemplo `10.158.238.196`). En kits con pantallita OLED también sale ahí.

### 4. Entrar a la Raspberry desde el PC
1. Conecta el PC **al mismo punto de acceso** del celular.
2. Abre **PowerShell** (Windows) o **Terminal** (Mac/Linux) y escribe, con tu IP:
   ```
   ssh pi@10.158.238.196
   ```
3. Si pregunta *"Are you sure…"*, escribe `yes`. Luego la contraseña (no se ven las letras al escribir, es normal).
   En kits con la tarjeta de fábrica la contraseña suele ser `raspberry` (o `admin`).
4. Estás dentro cuando ves algo como `pi@raspberrypi:~ $`.

### 5. Instalar Piro (una sola línea)
Pega esto y Enter:
```
curl -sSL https://raw.githubusercontent.com/Crynius/Piro/main/install.sh | sudo bash
```
- Tarda de 5 a 15 minutos la primera vez.
- Si tu kit ya trae su propio programa, te pregunta el **modo** (mira abajo). Si no, Piro queda arrancando solo.
- Al terminar: `sudo reboot`

### 6. ¡A manejar!
1. Instala la app con el QR de arriba.
2. Ábrela, escribe la IP del carro (o toca **Buscar**) y **Conectar**.
3. La primera vez prueba con las **ruedas en el aire** y en velocidad **Lento**. Si alguna rueda gira al revés, arréglalo en **Ajustes › Calibración**.

---

## 🛠️ Arma tu propio carro (más barato que un kit de marca)

¿No te alcanza para un kit completo? Arma tu carro por **niveles**: con el **Nivel 1** ya anda con Piro y con **la misma fuerza que un kit LAFVIN**. Lo demás lo agregas cuando quieras y **Piro lo detecta solo** (no hay que reinstalar ni configurar nada).

### 🛒 Lista de compras

**Nivel 1 — Que ande** (obligatorio)

| ☐ | Pieza | Notas |
|---|---|---|
| ☐ | Kit de chasis **4WD** con 4 motores amarillos TT y ruedas | Sirve también 2WD (va con menos fuerza) |
| ☐ | Raspberry Pi 3B+, 4 o 5 + microSD de 16 GB | |
| ☐ | Puente H **TB6612FNG** | El recomendado. El L298N también sirve pero pierde ~2 V y va más lento |
| ☐ | Porta pilas para **3 × 18650** + 3 pilas 18650 + cargador | 3 pilas = misma potencia que LAFVIN |
| ☐ | Regulador **step-down 5 V / 3 A** (o un power bank pequeño) | Alimenta la Raspberry |
| ☐ | Cables dupont hembra-hembra y macho-hembra, cinta doble faz o tornillos | |

**Nivel 2 — Ver** (opcional)

| ☐ | Pieza | Qué ganas |
|---|---|---|
| ☐ | Cámara Raspberry Pi (v2/v3) o webcam USB | Video en la app y capturas |

**Nivel 3 — Sensores y luces** (opcional, se puede comprar por partes)

| ☐ | Pieza | Qué ganas |
|---|---|---|
| ☐ | Sensor ultrasónico HC-SR04 + resistencias 1 kΩ y 2 kΩ | Modo **Esquivar**, freno anti-choque, luces Radar |
| ☐ | 3 sensores infrarrojos de línea (TCRT5000) | Modo **Seguir línea** |
| ☐ | Módulo buzzer activo | **Bocina** |
| ☐ | Tira WS2812 de 8 LEDs | **Luces** (15 modos) |

**Nivel 4 — Como un kit de marca** (opcional)

| ☐ | Pieza | Qué ganas |
|---|---|---|
| ☐ | Pantallita OLED 0,91" 128×32 I2C | La **IP** del carro en pantalla |
| ☐ | Módulo PCF8591 (I2C) + resistencias 47 kΩ y 12 kΩ | **Batería en %** y apagado por batería baja |
| ☐ | 2 fotorresistencias + 2 resistencias de 10 kΩ (al PCF8591) | Modo **Seguir luz** |
| ☐ | Módulo PCA9685 + 2 servos SG90 + soporte pan-tilt | **Cámara que se mueve** con las flechas |

> **¿La misma potencia que LAFVIN?** Sí: LAFVIN usa 3 pilas 18650 y motores de este mismo tipo, y Piro les da la misma potencia. Con TB6612 casi no se pierde voltaje. Con L298N el carro va algo más lento, y con 2 pilas también.

En un 4WD conecta **los dos motores de cada lado en paralelo** (izquierdos juntos, derechos juntos).

**Une siempre el GND (negativo) de las pilas con un GND de la Raspberry.**

### Conexiones

Los números son **GPIO** (no el número de pin físico). La velocidad sale por **GPIO12** y **GPIO13**.

**TB6612FNG**

| TB6612 | Raspberry Pi |
|---|---|
| PWMA | GPIO12 |
| AIN1 / AIN2 | GPIO5 / GPIO6 |
| PWMB | GPIO13 |
| BIN1 / BIN2 | GPIO20 / GPIO21 |
| STBY | GPIO16 |
| VCC | 3,3 V |
| VM | + batería de motores |
| GND | GND (común) |
| A01/A02 → motores izquierdos · B01/B02 → motores derechos | |

**L298N** (quita los puentes/jumpers de ENA y ENB)

| L298N | Raspberry Pi |
|---|---|
| ENA | GPIO12 |
| IN1 / IN2 | GPIO5 / GPIO6 |
| ENB | GPIO13 |
| IN3 / IN4 | GPIO20 / GPIO21 |
| 12V | + batería de motores |
| GND | GND (común) |
| OUT1/OUT2 → izquierdos · OUT3/OUT4 → derechos | |

**DRV8833**

| DRV8833 | Raspberry Pi |
|---|---|
| AIN1 / AIN2 | GPIO12 / GPIO6 |
| BIN1 / BIN2 | GPIO13 / GPIO21 |
| VCC/VM | + batería de motores (máx. 10 V) |
| GND | GND (común) |

**Nivel 3 — sensores y luces**

| Pieza | Raspberry Pi |
|---|---|
| Buzzer (señal) | GPIO17 |
| HC-SR04 TRIG | GPIO27 |
| HC-SR04 ECHO | GPIO22 **a través de un divisor**: ECHO → 1 kΩ → GPIO22, y GPIO22 → 2 kΩ → GND |
| Infrarrojos izquierdo / centro / derecho | GPIO14 / GPIO15 / GPIO23 |
| WS2812 (DIN) | GPIO10 |
| Alimentación de sensores y LEDs | 5 V y GND |

**Nivel 4 — módulos I2C** (todos van al mismo bus: SDA → GPIO2, SCL → GPIO3, VCC → 3,3 V, GND → GND)

| Módulo | Detalles |
|---|---|
| OLED 128×32 | Dirección 0x3C (la de fábrica) |
| PCF8591 | Dirección 0x48. **Quita sus jumpers** (traen sensores de prueba). Batería: + pilas → 47 kΩ → **AIN2** → 12 kΩ → GND. Luz: cada fotorresistencia entre 3,3 V y **AIN0** (izquierda) o **AIN1** (derecha), y una de 10 kΩ de esa entrada a GND |
| PCA9685 | Dirección 0x40. Servo de giro (pan) al **canal 8**, servo de inclinación (tilt) al **canal 9**. Los servos se alimentan del regulador de 5 V (borne V+) |

### Instalar con el perfil genérico
El instalador pregunta qué placa tienes. O directo:
```
curl -sSL https://raw.githubusercontent.com/Crynius/Piro/main/install.sh | sudo bash -s -- --solo --perfil=generico --puente=tb6612 --pilas=3
```
(`--puente=l298n` o `--puente=drv8833`, y `--pilas=2` o `--pilas=3`, según lo tuyo). Después **reinicia** (`sudo reboot`): el instalador activa la velocidad por hardware en GPIO12/13.

Si al manejar algún lado va al revés: **Ajustes › Calibración** en la app. Si usas otros pines, cámbialos en `server/profiles/generico.json`.

## Modos: solo Piro o compartido

| Modo | Al prender el carro | Para quién |
|---|---|---|
| **Solo** | Arranca Piro | Tu propio carro, o si no quieres usar el programa de la marca |
| **Compartido** | Arranca el programa original del kit (p. ej. LAFVIN) | Si quieres seguir usando la app de la marca; Piro se activa desde la app con **Activar Piro** y vuelves con **Ajustes › Volver a…** |

Cambiar de modo (en la Raspberry):
```
sudo bash ~/Piro/server/install.sh --solo
sudo bash ~/Piro/server/install.sh --compartido
```

## Actualizar
El mismo comando de instalar sirve para actualizar (conserva tu modo y tu calibración):
```
curl -sSL https://raw.githubusercontent.com/Crynius/Piro/main/install.sh | sudo bash
```
Y reinstala la app con el QR.

## Quitar Piro
```
sudo bash ~/Piro/server/uninstall.sh
sudo rm -rf ~/Piro
sudo reboot
```
Si el kit tenía su programa original, vuelve a quedar como el principal.

## Qué trae la app
- Video en vivo, joystick fácil (centro donde pones el dedo, imán a los ejes) y flechas para la cámara
- Velocidad **Lento / Normal / Rápido** (también para los modos automáticos)
- Modos: **Manual, Esquivar obstáculos, Seguir línea, Seguir luz**
- 15 modos de luces: direccionales, arcoíris, policía, fuego, escáner, **radar** (cambia de color según la distancia), **batería** y más, con barra de color
- Batería, distancia, FPS, temperatura y latencia en pantalla
- Freno anti-choque, manejo inclinando el celular y soporte para control Bluetooth
- Capturas a la galería, varios carros guardados, botón Buscar
- **Calibración** desde el celular (ruedas y cámara), Wi-Fi del carro, reiniciar y apagar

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

## Compilar el APK tú mismo (opcional)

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

## Ajustes avanzados (`server/config.json`)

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

## Probar sin el carro (en tu PC)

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
