import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { run, hasCommand, log } from './util.js';

const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);

/**
 * Cámara en MJPEG. Solo se enciende mientras alguien está mirando.
 *  - "csi": cámara de cinta (rpicam-vid / libcamera-vid), Pi 3/4/5 con Pi OS Bookworm o más nuevo.
 *  - "usb": webcam USB con ffmpeg.
 *  - "test": imagen de prueba con ffmpeg (modo simulación).
 */
export class Camera extends EventEmitter {
  constructor(cfg, sim) {
    super();
    this.cfg = cfg;
    this.sim = sim;
    this.source = null;
    this.csiCmd = null;
    this.proc = null;
    this.viewers = 0;
    this.profile = cfg.defaultProfile ?? 'med';
    this.lastFrame = null;
    this.fps = 0;
    this.frameCount = 0;
    this.idleTimer = null;
    this.restarting = false;
    setInterval(() => {
      this.fps = this.frameCount;
      this.frameCount = 0;
    }, 1000).unref();
  }

  async detect() {
    const want = this.cfg.source ?? 'auto';
    const hasFfmpeg = await hasCommand('ffmpeg');
    if (this.sim) {
      this.source = hasFfmpeg ? 'test' : null;
    } else {
      for (const c of ['rpicam-vid', 'libcamera-vid']) {
        if (await hasCommand(c)) {
          this.csiCmd = c;
          break;
        }
      }
      let csiOk = false;
      if (this.csiCmd && want !== 'usb') {
        try {
          const { stdout, stderr } = await run(this.csiCmd.replace('-vid', '-hello'), ['--list-cameras'], { timeout: 8000 });
          csiOk = /^\s*0\s*:/m.test(stdout + stderr);
        } catch {
          csiOk = false;
        }
      }
      const usbOk = hasFfmpeg && fs.existsSync(this.cfg.usbDevice ?? '/dev/video0');
      if (want === 'csi') this.source = csiOk ? 'csi' : null;
      else if (want === 'usb') this.source = usbOk ? 'usb' : null;
      else this.source = csiOk ? 'csi' : usbOk ? 'usb' : null;
    }
    log.info(`Cámara: ${this.source ?? 'no encontrada'}`);
    return this.source;
  }

  get available() {
    return !!this.source;
  }

  get profiles() {
    return Object.keys(this.cfg.profiles);
  }

  setProfile(name) {
    if (!this.cfg.profiles[name] || name === this.profile) return;
    this.profile = name;
    if (this.proc) this.restart();
  }

  addViewer() {
    this.viewers++;
    clearTimeout(this.idleTimer);
    if (!this.proc) this.start();
  }

  removeViewer() {
    this.viewers = Math.max(0, this.viewers - 1);
    if (this.viewers === 0) {
      clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => this.stop(), this.cfg.idleStopMs ?? 8000);
    }
  }

  buildCommand() {
    const p = this.cfg.profiles[this.profile];
    const flips = [];
    if (this.source === 'csi') {
      if (this.cfg.hflip) flips.push('--hflip');
      if (this.cfg.vflip) flips.push('--vflip');
      return [
        this.csiCmd,
        ['-t', '0', '-n', '--codec', 'mjpeg', '--width', p.width, '--height', p.height, '--framerate', p.fps, '-q', p.quality, ...flips, '-o', '-'].map(String),
      ];
    }
    const vf = [];
    if (this.cfg.hflip) vf.push('hflip');
    if (this.cfg.vflip) vf.push('vflip');
    const q = String(Math.round(2 + ((100 - p.quality) / 100) * 20));
    if (this.source === 'usb') {
      return [
        'ffmpeg',
        ['-loglevel', 'error', '-f', 'v4l2', '-video_size', `${p.width}x${p.height}`, '-framerate', String(p.fps), '-i', this.cfg.usbDevice ?? '/dev/video0', ...(vf.length ? ['-vf', vf.join(',')] : []), '-f', 'mjpeg', '-q:v', q, '-'],
      ];
    }
    return [
      'ffmpeg',
      ['-loglevel', 'error', '-re', '-f', 'lavfi', '-i', `testsrc2=size=${p.width}x${p.height}:rate=${p.fps}`, '-f', 'mjpeg', '-q:v', q, '-'],
    ];
  }

  start() {
    if (!this.source || this.proc) return;
    const [cmd, args] = this.buildCommand();
    log.info(`Cámara encendida (${this.source}, ${this.profile})`);
    const proc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.proc = proc;
    let buf = Buffer.alloc(0);
    proc.stdout.on('data', (chunk) => {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      for (;;) {
        const s = buf.indexOf(SOI);
        if (s < 0) {
          buf = Buffer.alloc(0);
          break;
        }
        const e = buf.indexOf(EOI, s + 2);
        if (e < 0) {
          if (s > 0) buf = buf.subarray(s);
          if (buf.length > 8 * 1024 * 1024) buf = Buffer.alloc(0);
          break;
        }
        const frame = Buffer.from(buf.subarray(s, e + 2));
        buf = buf.subarray(e + 2);
        this.lastFrame = frame;
        this.frameCount++;
        this.emit('frame', frame);
      }
    });
    proc.stderr.on('data', (d) => log.debug('cámara:', d.toString().trim()));
    proc.on('exit', (code) => {
      if (this.proc === proc) this.proc = null;
      if (this.restarting) return;
      if (this.viewers > 0) {
        log.warn(`La cámara se detuvo (código ${code}); reintentando en 3 s`);
        setTimeout(() => this.viewers > 0 && this.start(), 3000);
      }
    });
  }

  stop() {
    if (!this.proc) return;
    log.info('Cámara apagada (nadie mirando)');
    this.proc.kill('SIGTERM');
    this.proc = null;
  }

  restart() {
    this.restarting = true;
    const old = this.proc;
    this.proc = null;
    if (old) {
      old.once('exit', () => {
        this.restarting = false;
        if (this.viewers > 0) this.start();
      });
      old.kill('SIGTERM');
    } else {
      this.restarting = false;
      this.start();
    }
  }
}
