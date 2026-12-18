import type { Config } from './config';

export interface SubathonSave {
  endsAt: number | null; pausedLeftMs: number | null;
  /** Happy hour: tuki tuo moninkertaisen ajan tähän hetkeen asti */
  happy?: { factor: number; endsAt: number } | null;
  /** Live katkesi: kello odottaa ja jatkuu itse. Striimaajan oma tauko ei jatku itsestään. */
  auto?: boolean;
  /** Happy hourin jäljellä oleva aika, kun live on poikki */
  heldHappy?: { factor: number; leftMs: number } | null;
  /** Milloin kello viimeksi lähti käyntiin */
  ranFrom?: number;
}

/** Kello tallentaa päättymishetken, joten se jatkuu oikein uudelleenkäynnistyksen jälkeen. */
export class Subathon {
  constructor(private cfg: Config['subathon'], private s: SubathonSave = { endsAt: null, pausedLeftMs: null }) {}

  toJSON() { return this.s; }
  get active() { return this.s.endsAt !== null || this.s.pausedLeftMs !== null; }
  view(now: number) {
    const { endsAt, pausedLeftMs } = this.s;
    return this.active ? { endsAt, pausedLeftMs, happy: this.happy(now), offline: !!this.s.auto } : null;
  }
  happy(now: number) { return this.s.happy && now < this.s.happy.endsAt ? this.s.happy : null; }
  setHappy(factor: number, ms: number, now: number) {
    this.s = this.s.auto ? { ...this.s, happy: null, heldHappy: { factor, leftMs: ms } } : { ...this.s, happy: { factor, endsAt: now + ms }, heldHappy: null };
  }
  stopHappy() { this.s = { ...this.s, happy: null, heldHappy: null }; }
  left(now: number) { return this.s.pausedLeftMs ?? Math.max(0, (this.s.endsAt ?? now) - now); }

  start(now: number) { this.s = { endsAt: now + this.cfg.startSeconds * 1000, pausedLeftMs: null, ranFrom: now }; }
  stop() { this.s = { endsAt: null, pausedLeftMs: null }; }
  pause(now: number) {
    if (this.s.endsAt !== null) this.s = { ...this.s, endsAt: null, pausedLeftMs: this.left(now) };
    this.s = { ...this.s, auto: false };
  }
  resume(now: number) {
    const { pausedLeftMs, heldHappy, happy } = this.s;
    if (pausedLeftMs === null) return;
    this.s = {
      endsAt: now + pausedLeftMs, pausedLeftMs: null, ranFrom: now,
      happy: heldHappy ? { factor: heldHappy.factor, endsAt: now + heldHappy.leftMs } : happy ?? null,
    };
  }
  /** Live on poikki. `since` on viimeinen hetki, jolloin live oli varmasti päällä: sen jälkeinen aika palautetaan. */
  offline(now: number, since = now) {
    if (this.s.endsAt === null) return;
    const from = Math.min(now, Math.max(since, this.s.ranFrom ?? since)), happy = this.happy(from);
    const leftMs = Math.max(0, this.s.endsAt - from);
    if (!leftMs) return;
    this.s = { endsAt: null, pausedLeftMs: leftMs, auto: true, happy: null, heldHappy: happy && { factor: happy.factor, leftMs: happy.endsAt - from } };
  }
  /** Tauko muuttuu odotukseksi: kello lähtee, kun live alkaa. */
  waitForLive() { if (this.s.pausedLeftMs !== null) this.s = { ...this.s, auto: true }; }
  online(now: number) { if (this.s.auto) this.resume(now); }

  /** Tuki ei herätä jo päättynyttä kelloa, mutta käsikorjaus (`force`) herättää. */
  add(seconds: number, now: number, force = false) {
    if (!this.active || (!force && this.left(now) === 0)) return;
    const left = Math.min(Math.max(0, this.left(now) + seconds * 1000), this.cfg.maxSeconds * 1000);
    if (this.s.pausedLeftMs !== null) this.s.pausedLeftMs = left;
    else this.s.endsAt = now + left;
  }

  private support(seconds: number, now: number) { this.add(seconds * ((this.happy(now) ?? this.s.heldHappy)?.factor ?? 1), now); }
  sub(now: number) { this.support(this.cfg.subSeconds, now); }
  gift(count: number, now: number) { this.support(this.cfg.giftSeconds * count, now); }
  /** Vain täydet askeleet lasketaan: 1200 Kicksiä on kaksi 500 Kicksin askelta. */
  kicks(amount: number, now: number) { this.support(Math.floor(amount / this.cfg.kicksStep) * this.cfg.kicksStepSeconds, now); }
}
