/**
 * Conexión con el servidor Piro de la Raspberry:
 * WebSocket para comandos/telemetría, HTTP para video, Wi-Fi y sistema.
 */
export class Car extends EventTarget {
  constructor({ host, port = 8080, pin = '' }) {
    super();
    this.host = host;
    this.port = Number(port) || 8080;
    this.pin = pin || '';
    this.ws = null;
    this.state = null;
    this.connected = false;
    this.latency = null;
    this.closedByUser = false;
    this.retry = 0;
    this.pingTimer = null;
  }

  get base() {
    return `http://${this.host}:${this.port}`;
  }

  url(path) {
    const sep = path.includes('?') ? '&' : '?';
    return this.base + path + (this.pin ? `${sep}pin=${encodeURIComponent(this.pin)}` : '');
  }

  get streamUrl() {
    return this.url('/stream.mjpg') + (this.pin ? '&' : '?') + 't=' + Date.now();
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  connect() {
    this.closedByUser = false;
    const wsUrl = `ws://${this.host}:${this.port}/ws` + (this.pin ? `?pin=${encodeURIComponent(this.pin)}` : '');
    const ws = new WebSocket(wsUrl);
    this.ws = ws;
    const openTimeout = setTimeout(() => ws.readyState !== 1 && ws.close(), 5000);

    ws.onopen = () => {
      clearTimeout(openTimeout);
      this.connected = true;
      this.retry = 0;
      this.emit('status', { connected: true });
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.send({ t: 'ping', ts: performance.now() }), 1000);
    };
    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.t === 'pong') {
        this.latency = Math.round(performance.now() - msg.ts);
        this.emit('latency', this.latency);
      } else if (msg.t === 'state') {
        this.state = msg;
        this.emit('state', msg);
      } else if (msg.t === 'tel') {
        this.emit('tel', msg);
      } else if (msg.t === 'toast') {
        this.emit('toast', msg);
      }
    };
    ws.onclose = () => {
      clearTimeout(openTimeout);
      clearInterval(this.pingTimer);
      const was = this.connected;
      this.connected = false;
      if (this.ws !== ws) return;
      this.emit('status', { connected: false, was });
      if (!this.closedByUser) {
        this.retry++;
        const wait = Math.min(5000, 600 * this.retry);
        setTimeout(() => !this.closedByUser && this.connect(), wait);
      }
    };
    ws.onerror = () => {};
  }

  send(obj) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  close() {
    this.closedByUser = true;
    clearInterval(this.pingTimer);
    try {
      this.send({ t: 'stop' });
      this.ws?.close();
    } catch {
      /* nada */
    }
    this.ws = null;
  }

  async api(path, { method = 'GET', body, timeout = 8000 } = {}) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(this.url(path), {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      return data;
    } finally {
      clearTimeout(t);
    }
  }

  /** Comprueba rápido si hay un Piro en host:port. */
  static async probe(host, port = 8080, timeout = 1500) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(`http://${host}:${port}/api/info`, { signal: ctrl.signal, cache: 'no-store' });
      const data = await res.json();
      return data && data.app === 'pirover' ? data : null;
    } catch {
      return null;
    } finally {
      clearTimeout(t);
    }
  }
}
