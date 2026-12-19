import type { SoundChoice, SoundName } from '../core/config';

// Ilmoitusäänet lasketaan selaimessa. Ei äänitiedostoja eikä tekijänoikeuksia.
// Sävel: [taajuus Hz, alkuhetki s, kesto s, voimakkuus, aaltomuoto]
type Note = [hz: number, at: number, seconds: number, gain: number, wave: OscillatorType];

const bell = (hz: number, at: number, seconds: number, gain = 0.5): Note[] =>
  [[hz, at, seconds, gain, 'sine'], [hz * 2.01, at, seconds * 0.6, gain * 0.35, 'sine'], [hz * 3.02, at, seconds * 0.35, gain * 0.15, 'sine']];
const brass = (hz: number, at: number, seconds: number, gain = 0.2): Note[] => [[hz, at, seconds, gain, 'sawtooth'], [hz * 1.004, at, seconds, gain, 'sawtooth'], [hz / 2, at, seconds, gain, 'triangle']];

export const SOUNDS: Record<Exclude<SoundName, 'off'>, { label: string; notes: Note[] }> = {
  kilahdus: { label: 'Kilahdus', notes: [...bell(1318, 0, 0.9), ...bell(1976, 0.09, 1.1, 0.4)] },
  kolikko: { label: 'Kolikko', notes: [[988, 0, 0.09, 0.22, 'square'], [1319, 0.08, 0.55, 0.22, 'square'], ...bell(2637, 0.08, 0.5, 0.15)] },
  kassa: { label: 'Kolikkosade', notes: [0, 0.07, 0.13, 0.2, 0.26, 0.34, 0.41, 0.5].flatMap((at, i) => bell([1976, 2349, 2093, 2637, 2217, 2794, 2489, 3136][i]!, at, 0.45, 0.25)) },
  fanfaari: { label: 'Fanfaari', notes: [...brass(392, 0, 0.14), ...brass(523, 0.14, 0.14), ...brass(659, 0.28, 0.14), ...brass(784, 0.42, 0.75), ...brass(523, 0.42, 0.75, 0.12)] },
  nousu: { label: 'Tason nousu', notes: [523, 659, 784, 1047, 1319].flatMap((hz, i) => bell(hz, i * 0.08, 0.5 + i * 0.12, 0.35)) },
  kumu: { label: 'Syvä kumahdus', notes: [[65, 0, 1.2, 0.9, 'sine'], [98, 0, 0.7, 0.4, 'triangle'], ...bell(392, 0.05, 1.2, 0.25)] },
};

let ctx: AudioContext | null = null;

/* Omat äänet: haetaan omalta palvelimelta overlayn avaimella, joka kulkee otsakkeessa eikä osoitteessa. */
let key = '';
export const setSoundKey = (value: string) => { key = value; };
const RETRY_MS = 30_000, WAIT_MS = 2000;
const own = new Map<string, Promise<AudioBuffer | null>>();
export function preload(name: SoundChoice): Promise<AudioBuffer | null> {
  if (!name.startsWith('oma:')) return Promise.resolve(null);
  let sound = own.get(name);
  if (!sound) {
    sound = (async () => {
      const r = await fetch(`/api/sound/${name.slice(4)}`, { headers: { authorization: `Bearer ${key}` } });
      if (!r.ok) throw new Error(String(r.status));
      return await (ctx ??= new AudioContext()).decodeAudioData(await r.arrayBuffer());
    })().catch((e) => {
      console.error('Oma ääni ei latautunut', e);
      setTimeout(() => own.delete(name), RETRY_MS);
      return null;
    });
    own.set(name, sound);
  }
  return sound;
}

/** Soittaa äänen heti tai ei lainkaan: estetyt äänet eivät kasaannu jonoon. */
export async function play(name: SoundChoice, volume: number) {
  if (name === 'off' || volume <= 0) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state !== 'running') void ctx.resume();
    const buffer = await Promise.race([preload(name), new Promise<null>((r) => setTimeout(r, WAIT_MS, null))]);
    for (let i = 0; i < 10 && ctx.state !== 'running'; i++) await new Promise((r) => setTimeout(r, 30));
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime + 0.02, out = ctx.createGain(), limit = ctx.createDynamicsCompressor();
    // Korva kuulee voimakkuuden epälineaarisesti.
    out.gain.value = (Math.min(100, volume) / 100) ** 2;
    out.connect(limit).connect(ctx.destination);
    if (buffer) {
      const source = ctx.createBufferSource();
      source.buffer = buffer; source.connect(out); source.start(now);
      return;
    }
    // Jos omaa ääntä ei saada, ilmoitus kuuluu silti.
    const notes = SOUNDS[name.startsWith('oma:') ? 'kilahdus' : (name as Exclude<SoundName, 'off'>)].notes;
    for (const [hz, at, seconds, gain, wave] of notes) {
      const osc = ctx.createOscillator(), env = ctx.createGain(), soft = ctx.createBiquadFilter();
      osc.type = wave; osc.frequency.value = hz;
      soft.type = 'lowpass'; soft.frequency.value = wave === 'sine' ? 12_000 : 3500;
      env.gain.setValueAtTime(0.0001, now + at);
      env.gain.exponentialRampToValueAtTime(gain, now + at + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, now + at + seconds);
      osc.connect(soft).connect(env).connect(out);
      osc.start(now + at); osc.stop(now + at + seconds + 0.05);
    }
  } catch (e) { console.error('Ääni ei toimi', e); }
}
