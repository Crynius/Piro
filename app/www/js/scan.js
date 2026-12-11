import { Car } from './car.js';
import { getPhoneAddresses } from './native.js';

/**
 * Busca carros Piro en la red:
 * 1) las IP guardadas, 2) nombres .local, 3) toda la subred del celular
 * (incluida la del punto de acceso), 4) subredes típicas de hotspot.
 */
export async function scanForCars({ port = 8080, selectorPort = 8081, known = [], onProgress, onFound, signal }) {
  const found = new Map();
  // Pregunta a la vez por Piro (8080) y por el selector (8081, carro en modo LAFVIN)
  const tryHost = async (host) => {
    if (signal?.aborted || found.has(host)) return;
    const [info, sel] = await Promise.all([Car.probe(host, port, 1400), Car.probeSelector(host, selectorPort, 1400)]);
    const result = info || (sel ? { ...sel, viaSelector: true } : null);
    if (result && !found.has(host)) {
      found.set(host, result);
      onFound?.({ host, port, info: result });
    }
  };

  // 1 y 2: rápidos
  await Promise.all([...known, 'pirover.local', 'raspberrypi.local'].map(tryHost));

  // 3 y 4: subredes /24
  const subnets = new Set();
  for (const a of await getPhoneAddresses()) {
    const m = /^(\d+\.\d+\.\d+)\.\d+$/.exec(a.address);
    if (m && !a.address.startsWith('127.')) subnets.add(m[1]);
  }
  if (location.hostname && /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname)) {
    subnets.add(location.hostname.split('.').slice(0, 3).join('.'));
  }
  // Si no sabemos la red del celular (p. ej. en un navegador), probamos las típicas
  if (!subnets.size) ['192.168.43', '172.20.10', '192.168.1', '192.168.0'].forEach((s) => subnets.add(s));

  const hosts = [];
  for (const s of subnets) for (let i = 1; i < 255; i++) hosts.push(`${s}.${i}`);

  let done = 0;
  const total = hosts.length;
  const workers = 48;
  let idx = 0;
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (idx < hosts.length && !signal?.aborted) {
        const h = hosts[idx++];
        await tryHost(h);
        done++;
        if (done % 8 === 0) onProgress?.(done / total);
      }
    })
  );
  onProgress?.(1);
  return [...found.entries()].map(([host, info]) => ({ host, port, info }));
}
