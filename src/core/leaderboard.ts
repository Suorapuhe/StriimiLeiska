import type { Ranked } from './types';

type Entry = [key: string, value: { name: string; amount: number }];
export type BoardSave = Entry[];

const MAX_SAVED = 2000;

/** Lähetyksen kärkilista. Summat kertyvät avaimen mukaan, näkyvä nimi on viimeisin. */
export class Board {
  private map: Map<string, { name: string; amount: number }>;
  constructor(saved: BoardSave = []) { this.map = new Map(saved); }

  add(key: string, name: string, amount: number) {
    if (!(amount > 0) || (this.map.size >= 100_000 && !this.map.has(key))) return;
    this.map.set(key, { name, amount: (this.map.get(key)?.amount ?? 0) + amount });
  }
  top(n: number): Ranked[] { return this.sorted().slice(0, n).map(([, v]) => ({ ...v })); }
  clear() { this.map.clear(); }
  toJSON(): BoardSave { return this.sorted().slice(0, MAX_SAVED); }
  private sorted() { return [...this.map].sort((a, b) => b[1].amount - a[1].amount); }
}
