import type { Config } from './config';

export interface XpSave {
  total: number;
  /** Päivän askeleet, joista XP on jo annettu. Näin sama askel ei tuo XP:tä kahdesti. */
  day: string; counted: number;
}
export type XpKind = 'steps' | 'sub' | 'kicks' | 'goal';

/** Striimaajan taso. XP säilyy striimistä toiseen. Jokainen taso vaatii hieman edellistä enemmän. */
export class Xp {
  private s: XpSave;
  constructor(private cfg: Config['xp'], saved?: XpSave) { this.s = saved ?? { total: 0, day: '', counted: 0 }; }

  toJSON(): XpSave { return this.s; }

  /** Palauttaa uuden tason, jos taso nousi. */
  add(amount: number): number | null {
    const before = this.level();
    this.s = { ...this.s, total: Math.min(Number.MAX_SAFE_INTEGER, this.s.total + Math.max(0, Math.floor(amount))) };
    const after = this.level();
    return after > before ? after : null;
  }

  /** Kello ilmoittaa päivän summan. Vain uudet askeleet lasketaan. Palauttaa ansaitun XP:n. */
  steps(count: number, date: string): number {
    if (date < this.s.day) return 0;
    const counted = date === this.s.day ? this.s.counted : 0;
    this.s = { ...this.s, day: date, counted: Math.max(counted, count) };
    // Kokonaissummien erotus, jotta murto-osat eivät katoa pienissä päivityksissä.
    return Math.max(0, Math.floor(count * this.cfg.perStep) - Math.floor(counted * this.cfg.perStep));
  }

  remove(amount: number) { this.s = { ...this.s, total: Math.max(0, this.s.total - amount) }; }
  set(total: number) { this.s = { ...this.s, total }; }

  /** XP, jolla taso alkaa: taso 2 = 1000, taso 3 = 2500, taso 4 = 4500, kun levelXp on 1000. */
  private start(level: number) { return (this.cfg.levelXp * (level - 1) * (level + 2)) / 4; }
  private level() {
    // Käänteislaskenta yllä olevasta kaavasta. Silmukka korjaa pyöristyksen.
    let n = Math.max(1, Math.floor((-1 + Math.sqrt(9 + (16 * this.s.total) / this.cfg.levelXp)) / 2));
    while (this.start(n + 1) <= this.s.total) n++;
    while (n > 1 && this.start(n) > this.s.total) n--;
    return n;
  }
  view() {
    const level = this.level();
    const from = this.start(level);
    return { level, total: this.s.total, current: Math.floor(this.s.total - from), needed: Math.ceil(this.start(level + 1) - from) };
  }
}
