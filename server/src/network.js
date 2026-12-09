import os from 'node:os';
import { run, hasCommand } from './util.js';

export function localIps() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) out.push({ iface: name, address: a.address });
    }
  }
  return out;
}

export function mainIp() {
  const ips = localIps();
  return (ips.find((i) => i.iface.startsWith('wlan')) ?? ips[0])?.address ?? 'sin red';
}

/** Divide una línea de `nmcli -t` respetando los ":" escapados. */
function splitTerse(line) {
  return line.split(/(?<!\\):/).map((s) => s.replace(/\\:/g, ':').replace(/\\\\/g, '\\'));
}

const PREFIX = 'Piro-';

/**
 * Redes Wi-Fi guardadas en la Raspberry (NetworkManager, Pi OS Bookworm o más nuevo).
 * Así el carro se conecta solo al punto de acceso del celular.
 */
export class Wifi {
  constructor(sim) {
    this.sim = sim;
    this.available = false;
    this.simSaved = [{ name: 'MiCasa', ssid: 'MiCasa', priority: 0, active: true }];
  }

  async init() {
    this.available = this.sim || (await hasCommand('nmcli'));
    return this.available;
  }

  async list() {
    if (this.sim) return this.simSaved;
    const { stdout } = await run('nmcli', ['-t', '-f', 'NAME,TYPE,AUTOCONNECT-PRIORITY,ACTIVE', 'connection', 'show']);
    const nets = [];
    for (const line of stdout.split('\n').filter(Boolean)) {
      const [name, type, priority, active] = splitTerse(line);
      if (!/wireless|wifi/.test(type)) continue;
      let ssid = name;
      try {
        const r = await run('nmcli', ['-g', '802-11-wireless.ssid', 'connection', 'show', 'id', name]);
        ssid = r.stdout.trim() || name;
      } catch {
        /* sin ssid */
      }
      nets.push({ name, ssid, priority: Number(priority) || 0, active: active === 'yes' });
    }
    return nets;
  }

  async scan() {
    if (this.sim) return [{ ssid: 'Hotspot de mi cel', signal: 80, security: 'WPA2' }];
    const { stdout } = await run('nmcli', ['-t', '-f', 'SSID,SIGNAL,SECURITY', 'dev', 'wifi', 'list', '--rescan', 'yes'], { timeout: 20000 });
    const seen = new Map();
    for (const line of stdout.split('\n').filter(Boolean)) {
      const [ssid, signal, security] = splitTerse(line);
      if (!ssid) continue;
      const s = Number(signal) || 0;
      if (!seen.has(ssid) || seen.get(ssid).signal < s) seen.set(ssid, { ssid, signal: s, security });
    }
    return [...seen.values()].sort((a, b) => b.signal - a.signal);
  }

  async add(ssid, password, priority = 10) {
    ssid = String(ssid ?? '').trim();
    password = String(password ?? '');
    if (!ssid) throw new Error('Falta el nombre de la red');
    if (password && password.length < 8) throw new Error('La contraseña Wi-Fi debe tener al menos 8 caracteres');
    const name = PREFIX + ssid;
    if (this.sim) {
      this.simSaved = this.simSaved.filter((n) => n.name !== name);
      this.simSaved.push({ name, ssid, priority, active: false });
      return { name };
    }
    await run('nmcli', ['connection', 'delete', 'id', name]).catch(() => {});
    const args = ['connection', 'add', 'type', 'wifi', 'con-name', name, 'ifname', 'wlan0', 'ssid', ssid,
      'connection.autoconnect', 'yes', 'connection.autoconnect-priority', String(priority)];
    if (password) args.push('wifi-sec.key-mgmt', 'wpa-psk', 'wifi-sec.psk', password);
    await run('nmcli', args);
    return { name };
  }

  async remove(name) {
    if (this.sim) {
      this.simSaved = this.simSaved.filter((n) => n.name !== name);
      return;
    }
    await run('nmcli', ['connection', 'delete', 'id', String(name)]);
  }

  /** Cambia de red ya mismo (la app perderá la conexión con el carro). */
  connectLater(name) {
    if (this.sim) return;
    setTimeout(() => run('nmcli', ['connection', 'up', 'id', String(name)]).catch(() => {}), 1500);
  }
}
