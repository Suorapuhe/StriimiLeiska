import { clean } from './text';
import type { PollOption, Slot, StreamEvent } from './types';

export interface Player { key: string; name: string }
const RESULT_MS = 10_000;

/** Pollin vastaukset. Kirjaimia, koska numerot 1 ja 2 kuuluvat 1/2-äänestykselle, ja molemmat voivat olla auki yhtä aikaa. */
export const LETTERS = 'ABCDE';
export const letterIndex = (text: string) => (text.length === 1 ? LETTERS.indexOf(text.toUpperCase()) : -1);

/** Äänet numeroina 1..n. Yksi ääni per käyttäjä, viimeisin jää voimaan. */
export class Ballot {
  private votes = new Map<string, number>();
  constructor(readonly size: number) {}
  cast(p: Player, text: string): boolean {
    if (!/^[1-9]$/.test(text)) return false;
    const n = Number(text);
    if (n > this.size || (this.votes.size >= 100_000 && !this.votes.has(p.key))) return false;
    this.votes.set(p.key, n);
    return true;
  }
  counts() {
    const c = Array<number>(this.size).fill(0);
    for (const v of this.votes.values()) c[v - 1]!++;
    return c;
  }
}

/** Prosentit, joiden summa on aina 100 (tai 0 ilman ääniä). */
export function percents(counts: number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return counts.map(() => 0);
  const exact = counts.map((c) => (c / total) * 100);
  const out = exact.map(Math.floor);
  let rest = 100 - out.reduce((a, b) => a + b, 0);
  for (const { i } of exact.map((e, i) => ({ i, f: e - Math.floor(e) })).sort((a, b) => b.f - a.f)) {
    if (rest-- <= 0) break;
    out[i]!++;
  }
  return out;
}

export function optionView(options: PollOption[], winners: number[] = []) {
  const pc = percents(options.map((o) => o.votes));
  return options.map((o, i) => ({ name: o.name, percent: pc[i]!, winner: winners.includes(i) }));
}

/** Chatin polli. Vain yksi kerrallaan kartan yläpuolella. */
export class ChatPoll {
  /** Kun tämä hetki on ohi, paikka vapautuu */
  removeAt: number | null = null;
  private ballot: Ballot;
  private locked = false;
  private winners: number[] = [];

  constructor(private title: string, private names: string[],
    private endsAt: number) {
    this.ballot = new Ballot(names.length);
  }
  chat(p: Player, text: string, now: number) {
    this.tick(now);
    const i = letterIndex(text);
    return i >= 0 && !this.locked && this.ballot.cast(p, String(i + 1));
  }
  tick(now: number) { if (!this.locked && now >= this.endsAt) this.close(now); }
  close(now: number) {
    if (this.locked) return;
    this.locked = true;
    const counts = this.ballot.counts();
    const best = Math.max(...counts);
    if (best > 0) this.winners = counts.flatMap((c, i) => (c === best ? [i] : []));
    this.removeAt = now + RESULT_MS;
  }
  view(): Slot {
    const counts = this.ballot.counts();
    const status = this.locked ? 'Tulos' : 'Vastaa kirjaimella';
    return {
      kick: false, title: this.title, status, endsAt: this.locked ? null : this.endsAt,
      options: optionView(this.names.map((name, i) => ({ name, votes: counts[i]! })), this.winners),
    };
  }
}

type KickPollEvent = Extract<StreamEvent, { type: 'kickpoll' }>;

/** Kickin oma /poll. Äänet laskee Kick, tämä vain näyttää ne ja pitää ajan, jos viestit katkeavat. */
export class KickPoll {
  removeAt: number | null = null;
  /** !poll stop: pois ruudulta, vaikka polli jatkuu Kickissä */
  hidden = false;
  private options: PollOption[];
  private title: string;
  private endsAt: number;
  private locked = false;

  constructor(private e: KickPollEvent, now: number) {
    this.title = clean(e.title, 120) || 'Polli';
    this.options = KickPoll.read(e);
    this.endsAt = now + (e.remaining ?? e.duration ?? 120) * 1000;
  }
  private static read(e: KickPollEvent) { return e.options.map((o) => ({ name: clean(o.name, 30) || '–', votes: o.votes })); }
  private static key(e: KickPollEvent) { return JSON.stringify([e.title, e.options.map((o) => o.name)]); }

  /** Onko viesti samasta pollista. Samanniminen polli päättyneen jälkeen on uusi. */
  same(e: KickPollEvent) { return KickPoll.key(e) === KickPoll.key(this.e) && !(this.locked && (e.remaining ?? 0) > 2); }
  update(e: KickPollEvent, now: number) {
    this.e = e;
    this.options = KickPoll.read(e);
    // Sekunnin heitto ei saa nykiä laskuria.
    if (!this.locked && e.remaining !== null && Math.abs(now + e.remaining * 1000 - this.endsAt) > 1500) this.endsAt = now + e.remaining * 1000;
    this.tick(now);
  }
  tick(now: number) {
    if (this.locked || now < this.endsAt) return;
    this.locked = true;
    this.removeAt = now + Math.min(30, Math.max(5, this.e.show ?? RESULT_MS / 1000)) * 1000;
  }
  get ended() { return this.locked; }
  view(): Slot | null {
    if (this.hidden) return null;
    const best = Math.max(...this.options.map((o) => o.votes));
    return {
      kick: true, title: this.title, status: this.locked ? 'Tulos' : 'Äänestä Kickissä', endsAt: this.locked ? null : this.endsAt,
      options: optionView(this.options, this.locked && best > 0 ? this.options.flatMap((o, i) => (o.votes === best ? [i] : [])) : []),
    };
  }
}
