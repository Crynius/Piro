import { probe } from './i2c.js';
import { glyph } from './font5x7.js';
import { log } from '../util.js';

/** Pantalla OLED SSD1306 (128x64 o 128x32) por I2C. Muestra la IP del carro. */
export class Oled {
  constructor(bus, cfg) {
    this.bus = bus;
    this.addr = cfg.address ?? 0x3c;
    this.height = cfg.height ?? 64;
    this.pages = this.height / 8;
    this.ok = false;
    this.last = '';
  }

  cmd(...bytes) {
    this.bus.i2cWriteSync(this.addr, bytes.length + 1, Buffer.from([0x00, ...bytes]));
  }

  init() {
    if (!probe(this.bus, this.addr)) return false;
    try {
      const h = this.height;
      this.cmd(0xae, 0xd5, 0x80, 0xa8, h - 1, 0xd3, 0x00, 0x40, 0x8d, 0x14, 0x20, 0x00);
      this.cmd(0xa1, 0xc8, 0xda, h === 64 ? 0x12 : 0x02, 0x81, 0xcf, 0xd9, 0xf1, 0xdb, 0x40, 0xa4, 0xa6, 0xaf);
      this.ok = true;
      log.info('OLED detectada');
    } catch (e) {
      log.warn('OLED:', e.message);
    }
    return this.ok;
  }

  /** Dibuja hasta 8 líneas (o 4 en 128x32) de 21 caracteres. */
  show(lines) {
    if (!this.ok) return;
    const key = lines.join('\n');
    if (key === this.last) return;
    this.last = key;
    const fb = Buffer.alloc(128 * this.pages);
    lines.slice(0, this.pages).forEach((text, page) => {
      let x = 0;
      for (const ch of String(text).slice(0, 21)) {
        for (const col of glyph(ch)) fb[page * 128 + x++] = col;
        x++;
      }
    });
    try {
      this.cmd(0x21, 0, 127, 0x22, 0, this.pages - 1);
      for (let i = 0; i < fb.length; i += 32) {
        const chunk = fb.subarray(i, i + 32);
        this.bus.i2cWriteSync(this.addr, chunk.length + 1, Buffer.concat([Buffer.from([0x40]), chunk]));
      }
    } catch (e) {
      log.debug('OLED:', e.message);
    }
  }

  clear() {
    this.show(['']);
  }
}
