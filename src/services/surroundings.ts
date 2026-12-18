import { distanceM } from '../core/location';
import type { Point } from '../core/types';

const EVERY_MS = 15 * 60_000, MOVED_M = 3000, MIN_GAP_MS = 60_000;
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
type Event = { type: 'place'; city: string; country: string; tz: string } | { type: 'weather'; tempC: number; text: string };

/** WMO-sääkoodit, joita Open-Meteo käyttää */
export function weatherText(code: number): string {
  if (code === 0) return 'selkeää';
  if (code <= 2) return 'puolipilvistä';
  if (code === 3) return 'pilvistä';
  if (code <= 48) return 'sumua';
  if (code <= 57) return 'tihkua';
  if (code === 66 || code === 67) return 'jäätävää sadetta';
  if (code <= 65) return 'sadetta';
  if (code <= 77) return 'lumisadetta';
  if (code <= 82) return 'sadekuuroja';
  if (code <= 86) return 'lumikuuroja';
  return 'ukkosta';
}

/**
 * Paikannimi ja sää ilmaisista palveluista. Piste on viivästetty,
 * ja palveluille lähtee se vain noin kilometrin tarkkuudella. Katsojille näkyy kaupunki, maa ja sää.
 */
export class Surroundings {
  private last: { point: Point; at: number } | null = null;
  private busy = false;
  constructor(private fetch: Fetch, private onEvent: (e: Event) => void, private agent: string) {}

  async tick(point: Point | null, now: number) {
    if (!point || this.busy) return;
    const age = this.last ? now - this.last.at : Infinity;
    if (age < MIN_GAP_MS || (age < EVERY_MS && distanceM(this.last!.point, point) < MOVED_M)) return;
    this.busy = true;
    this.last = { point, at: now };
    const lat = point[1].toFixed(2), lon = point[0].toFixed(2);
    const get = async (url: string) => {
      const r = await this.fetch(url, { headers: { 'user-agent': this.agent }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    };
    try {
      // Toisen palvelun katko ei estä toista.
      const [w, p] = await Promise.allSettled([
        get(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=auto`),
        get(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=jsonv2&zoom=10&accept-language=fi`),
      ]);
      const weather = w.status === 'fulfilled' ? (w.value as { timezone?: string; current?: { temperature_2m?: number; weather_code?: number } }) : null;
      const a = p.status === 'fulfilled' ? (p.value as { address?: Record<string, string> }).address : null;
      const city = a?.city ?? a?.town ?? a?.village ?? a?.municipality ?? a?.county ?? a?.state;
      if (city && a?.country && weather?.timezone) this.onEvent({ type: 'place', city, country: a.country, tz: weather.timezone });
      const { temperature_2m: tempC, weather_code: code } = weather?.current ?? {};
      if (typeof tempC === 'number' && typeof code === 'number') this.onEvent({ type: 'weather', tempC, text: weatherText(code) });
    } finally { this.busy = false; }
  }
}
