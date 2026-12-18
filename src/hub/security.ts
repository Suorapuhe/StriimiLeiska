import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const newKey = () => randomBytes(32).toString('base64url');

/** Vakioaikainen vertailu: kesto ei paljasta, montako merkkiä osui oikein. */
export function keyMatches(given: unknown, expected: string): boolean {
  if (typeof given !== 'string' || given.length > 200) return false;
  const h = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(h(given), h(expected));
}

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Estää DNS rebinding -hyökkäyksen: vieras verkkotunnus ei kelpaa, vaikka se osoittaisi tähän koneeseen.
 * 'public' on tunnelin osoite, josta pääsee vain kellon dataan.
 */
export function hostKind(host: string | undefined, port: number, publicHost?: string): 'local' | 'public' | null {
  if (publicHost && (host === publicHost || host === `${publicHost}:443`)) return 'public';
  const m = /^(\[::1\]|[^:]+):(\d+)$/.exec(host ?? '');
  return m && LOCAL.has(m[1]!) && Number(m[2]) === port ? 'local' : null;
}

/** Selain lähettää aina Origin-otsakkeen WebSocketissa. Muu sivu ei saa ottaa yhteyttä hubiin. */
export function originAllowed(origin: string | undefined, host: string | undefined, kind: 'local' | 'public'): boolean {
  if (!origin || !host) return false;
  return origin === (kind === 'public' ? `https://${host.replace(/:443$/, '')}` : `http://${host}`);
}

/** Tunnelista näkyvät vain nämä. Overlay ja ohjauspaneeli pysyvät omalla koneella. */
export const publicPath = (path: string) => ['/api/health', '/api/location', '/pulse.html', '/phone.html'].includes(path) || /^\/assets\/[\w.-]+$/.test(path);

const TILES = 'https://tiles.openfreemap.org';
const csp = (connect = '') => [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'",
  `img-src 'self' data: blob: ${TILES}`, `connect-src 'self' ${TILES}${connect}`, "worker-src 'self' blob:",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'",
].join('; ');
export const CSP = csp();
/** Vain overlay saa ottaa yhteyden saman koneen OBS:ään. */
export const OVERLAY_CSP = csp(' ws://127.0.0.1:4455');

/** Bearer-avain, tai OwnTracksin käyttäjätunnus ja salasana (avain on salasana). */
export function sensorKey(authorization: string | null | undefined): string | undefined {
  const [, kind, value = ''] = /^(Bearer|Basic) (.{1,400})$/.exec(authorization ?? '') ?? [];
  if (kind !== 'Basic') return value || undefined;
  try { return atob(value).split(':').slice(1).join(':'); } catch { return undefined; }
}
