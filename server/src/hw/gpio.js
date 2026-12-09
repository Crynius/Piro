import { spawn } from 'node:child_process';
import { run, hasCommand, log } from '../util.js';

/**
 * GPIO que funciona igual en Raspberry Pi 3, 4 y 5 sin librerías nativas:
 *  - Salidas con `pinctrl` (Pi OS Bookworm/Trixie) o `raspi-gpio` (Pi OS antiguos).
 *  - Entradas y tiempos exactos con `gpiomon` de libgpiod (v1 o v2), que marca
 *    cada flanco con la hora del kernel (sirve para el sensor ultrasónico).
 */
export class Gpio {
  constructor(sim) {
    this.sim = sim;
    this.outTool = null;
    this.chip = 'gpiochip0';
    this.gpiodV2 = false;
    this.hasGpiod = false;
    this.values = new Map();
    this.listeners = new Set();
    this.monitorProc = null;
    this.monitorPins = [];
    this.stopped = false;
  }

  static async create(sim) {
    const g = new Gpio(sim);
    if (!sim) await g.detect();
    return g;
  }

  async detect() {
    for (const tool of ['pinctrl', 'raspi-gpio']) {
      if (await hasCommand(tool)) {
        this.outTool = tool;
        break;
      }
    }
    if (await hasCommand('gpiodetect')) {
      this.hasGpiod = true;
      try {
        const { stdout: ver } = await run('gpiodetect', ['--version']);
        // primera línea: "gpiodetect (libgpiod) v1.6.3" o "... v2.1"
        const m = /libgpiod\)\s*v(\d+)/.exec(ver) || /\bv(\d+)\.\d+/.exec(ver.split('\n')[0]);
        this.gpiodV2 = m ? Number(m[1]) >= 2 : false;
      } catch {
        /* versión desconocida: asumimos v1 */
      }
      try {
        const { stdout } = await run('gpiodetect', []);
        // ej. "gpiochip4 [pinctrl-rp1] (54 lines)" en Pi 5, "gpiochip0 [pinctrl-bcm2711] (58 lines)" en Pi 4
        const header = stdout
          .split('\n')
          .map((l) => /^(gpiochip\d+)\s+\[([^\]]+)\]/.exec(l))
          .find((m) => m && /pinctrl-(rp1|bcm2712|bcm2711|bcm2835)/.test(m[2]));
        if (header) this.chip = header[1];
      } catch (e) {
        log.warn('gpiodetect:', e.message);
      }
    }
    log.info(
      `GPIO: salidas=${this.outTool ?? 'gpioset'} entradas=${this.hasGpiod ? `libgpiod ${this.gpiodV2 ? 'v2' : 'v1'} (${this.chip})` : 'NO DISPONIBLE'}`
    );
    if (!this.hasGpiod) log.warn('Instala libgpiod: sudo apt install gpiod');
  }

  async write(pin, value) {
    value = value ? 1 : 0;
    this.values.set(pin, value);
    if (this.sim) return;
    try {
      if (this.outTool) {
        await run(this.outTool, ['set', String(pin), 'op', value ? 'dh' : 'dl']);
      } else if (this.hasGpiod) {
        const args = this.gpiodV2 ? ['-c', this.chip, '-t0', `${pin}=${value}`] : [this.chip, `${pin}=${value}`];
        await run('gpioset', args);
      }
    } catch (e) {
      log.warn(`GPIO ${pin}:`, e.message);
    }
  }

  /** Varios cambios en un solo proceso (p. ej. el pulso del ultrasónico). */
  async pulse(pin) {
    if (this.sim) return;
    if (this.outTool) {
      const t = this.outTool;
      await run('sh', ['-c', `${t} set ${pin} op dh; ${t} set ${pin} dl`]).catch(() => {});
    } else {
      await this.write(pin, 1);
      await this.write(pin, 0);
    }
  }

  async readOnce(pins) {
    if (this.sim || !this.hasGpiod || !pins.length) return;
    try {
      const args = this.gpiodV2
        ? ['-c', this.chip, '--numeric', ...pins.map(String)]
        : [this.chip, ...pins.map(String)];
      const { stdout } = await run('gpioget', args);
      stdout
        .trim()
        .split(/\s+/)
        .forEach((v, i) => this.values.set(pins[i], v === '1' ? 1 : 0));
    } catch (e) {
      log.warn('gpioget:', e.message);
    }
  }

  get(pin) {
    return this.values.get(pin) ?? 0;
  }

  /** callback(pin, value, timestampSegundos) en cada flanco. */
  onEdge(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  async monitor(pins) {
    this.monitorPins = [...new Set(pins)];
    if (this.sim || !this.hasGpiod || !this.monitorPins.length) return;
    await this.readOnce(this.monitorPins);
    this.startMonitor();
  }

  startMonitor() {
    if (this.stopped) return;
    const pins = this.monitorPins.map(String);
    const args = this.gpiodV2
      ? ['-oL', 'gpiomon', '-c', this.chip, '-F', '%o %E %S', ...pins]
      : ['-oL', 'gpiomon', '--format=%o %e %s %n', this.chip, ...pins];
    const proc = spawn('stdbuf', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.monitorProc = proc;
    let buf = '';
    proc.stdout.on('data', (chunk) => {
      buf += chunk.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        this.parseEvent(buf.slice(0, i).trim());
        buf = buf.slice(i + 1);
      }
    });
    proc.stderr.on('data', (d) => log.warn('gpiomon:', d.toString().trim()));
    proc.on('exit', (code) => {
      this.monitorProc = null;
      if (!this.stopped) {
        log.warn(`gpiomon terminó (código ${code}); reiniciando en 2 s`);
        setTimeout(() => this.startMonitor(), 2000);
      }
    });
  }

  parseEvent(line) {
    if (!line) return;
    const p = line.split(/\s+/);
    const pin = Number(p[0]);
    if (!Number.isFinite(pin)) return;
    let value, ts;
    if (this.gpiodV2) {
      value = p[1] === 'rising' ? 1 : 0;
      ts = Number(p[2]);
    } else {
      value = p[1] === '1' ? 1 : 0;
      ts = Number(p[2]) + Number(p[3]) / 1e9;
    }
    this.values.set(pin, value);
    for (const cb of this.listeners) cb(pin, value, ts);
  }

  close() {
    this.stopped = true;
    this.monitorProc?.kill();
  }
}
