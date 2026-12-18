// Älykellon data. Muodot: oma yksinkertainen JSON ja avoimen Life Dashboard -sovelluksen webhook.

export interface Health { heartRate?: number; steps?: number; date?: string }

const validBpm = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 25 && n <= 250;
const validSteps = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 1_000_000;
const HR_MAX_AGE_MS = 2 * 60_000;
const DAY_MAX_AGE_MS = 40 * 3600_000;

/** Bluetoothin sykemittauksen vakiomuoto (0x2A37). Palauttaa null, jos kello ei ole ranteessa. */
export function parseHeartRateMeasurement(v: DataView): number | null {
  if (v.byteLength < 2) return null;
  const flags = v.getUint8(0);
  if ((flags & 0b110) === 0b100) return null; // ihokosketusta ei ole
  if (flags & 1 && v.byteLength < 3) return null;
  const bpm = flags & 1 ? v.getUint16(1, true) : v.getUint8(1);
  return validBpm(bpm) ? bpm : null;
}

export function parseHealth(body: unknown, now: number): Health | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const out: Health = {};
  if (validBpm(b.heartRate)) out.heartRate = Math.round(b.heartRate);

  if (typeof b.steps === 'number') {
    if (validSteps(b.steps)) out.steps = Math.floor(b.steps);
  } else if (Array.isArray(b.daily_totals)) {
    // Päivän summa on jo puhdistettu kaksoiskappaleista, kun puhelin ja kello laskevat samat askeleet.
    for (const d of b.daily_totals as Record<string, unknown>[]) {
      if (!d || typeof d.date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(d.date) || !validSteps(d.steps)) continue;
      if (now - Date.parse(d.date) > DAY_MAX_AGE_MS) continue; // vanhojen päivien täydennys
      if (!out.date || d.date > out.date) { out.date = d.date; out.steps = Math.floor(d.steps); }
    }
  }
  if (Array.isArray(b.heart_rate)) {
    // Vanhaa sykettä ei näytetä livenä.
    let newest = now - HR_MAX_AGE_MS;
    for (const h of b.heart_rate as Record<string, unknown>[]) {
      const at = typeof h?.time === 'string' ? Date.parse(h.time) : NaN;
      if (at >= newest && at <= now + 60_000 && validBpm(h.bpm)) { newest = at; out.heartRate = Math.round(h.bpm); }
    }
  }
  return out.heartRate === undefined && out.steps === undefined ? null : out;
}
