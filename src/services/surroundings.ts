import { distanceM } from '../core/location';
import type { Point } from '../core/types';

const EVERY_MS = 15 * 60_000, RETRY_MS = 2 * 60_000, MOVED_M = 3000, MIN_GAP_MS = 60_000;
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
type Event = { type: 'place'; city: string; country: string; tz: string | null } | { type: 'weather'; tempC: number; text: string };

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

type Weather = { tempC: number; text: string; tz: string | null };
type Place = { city: string; country: string };

function openMeteo(v: unknown): Weather | null {
  const w = v as { timezone?: string; current?: { temperature_2m?: number; weather_code?: number } };
  const { temperature_2m: tempC, weather_code: code } = w.current ?? {};
  return typeof tempC === 'number' && typeof code === 'number' ? { tempC, text: weatherText(code), tz: w.timezone ?? null } : null;
}

/** Norjan ilmatieteen laitoksen sanat. Järjestys ratkaisee: "rainshowers" ennen sanaa "rain". */
const MET_WORDS: [string, string][] = [
  ['thunder', 'ukkosta'], ['sleetshowers', 'räntäkuuroja'], ['sleet', 'räntää'], ['snowshowers', 'lumikuuroja'], ['snow', 'lumisadetta'],
  ['rainshowers', 'sadekuuroja'], ['rain', 'sadetta'], ['fog', 'sumua'], ['clearsky', 'selkeää'], ['fair', 'puolipilvistä'], ['partlycloudy', 'puolipilvistä'], ['cloudy', 'pilvistä'],
];
function metNo(v: unknown): Weather | null {
  type Hour = { data?: { instant?: { details?: { air_temperature?: number } }; next_1_hours?: { summary?: { symbol_code?: string } } } };
  const d = (v as { properties?: { timeseries?: Hour[] } }).properties?.timeseries?.[0]?.data;
  const tempC = d?.instant?.details?.air_temperature, symbol = d?.next_1_hours?.summary?.symbol_code ?? '';
  const text = MET_WORDS.find(([word]) => symbol.includes(word))?.[1];
  return typeof tempC === 'number' && text ? { tempC, text, tz: null } : null;
}

function nominatim(v: unknown): Place | null {
  const a = (v as { address?: Record<string, string> }).address;
  const city = a?.city ?? a?.town ?? a?.village ?? a?.municipality ?? a?.county ?? a?.state;
  return city && a?.country ? { city, country: a.country } : null;
}
function photon(v: unknown): Place | null {
  const p = (v as { features?: { properties?: Record<string, string> }[] }).features?.[0]?.properties;
  const city = p?.city ?? (p?.type === 'city' ? p.name : undefined) ?? p?.county ?? p?.state;
  return city && p?.country ? { city, country: p.country } : null;
}

/** Ensimmäinen vastaus, joka kelpaa. Virhe tai outo vastaus siirtyy seuraavaan. */
async function first<T>(...tries: (() => Promise<T | null>)[]): Promise<T | null> {
  for (const run of tries) {
    const r = await run().catch(() => null);
    if (r) return r;
  }
  return null;
}

/**
 * Paikannimi ja sää ilmaisista palveluista. Piste on viivästetty,
 * ja palveluille lähtee se vain noin kilometrin tarkkuudella. Katsojille näkyy kaupunki, maa ja sää.
 */
export class Surroundings {
  private last: { point: Point; at: number } | null = null;
  private busy = false;
  private failed = false;
  constructor(private fetch: Fetch, private onEvent: (e: Event) => void, private agent: string) {}

  async tick(point: Point | null, now: number) {
    if (!point || this.busy) return;
    const age = this.last ? now - this.last.at : Infinity;
    if (age < MIN_GAP_MS || (age < (this.failed ? RETRY_MS : EVERY_MS) && distanceM(this.last!.point, point) < MOVED_M)) return;
    this.busy = true;
    this.last = { point, at: now };
    const lat = point[1].toFixed(2), lon = point[0].toFixed(2);
    const get = async (url: string) => {
      const r = await this.fetch(url, { headers: { 'user-agent': this.agent }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    };
    try {
      // Pilvessä moni käyttäjä jakaa saman osoitteen, joten palvelu voi torjua pyynnön. Silloin kysytään varapalvelulta.
      const [weather, place] = await Promise.all([
        first(() => get(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=auto`).then(openMeteo),
          () => get(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`).then(metNo)),
        first(() => get(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=jsonv2&zoom=10&accept-language=fi`).then(nominatim),
          () => get(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}&limit=1`).then(photon)),
      ]);
      if (place) this.onEvent({ type: 'place', ...place, tz: weather?.tz ?? null });
      // Katkon jälkeen yritetään pian uudelleen eikä vasta vartin päästä.
      this.failed = !place || !weather;
      if (weather) this.onEvent({ type: 'weather', tempC: weather.tempC, text: weather.text });
    } finally { this.busy = false; }
  }
}
