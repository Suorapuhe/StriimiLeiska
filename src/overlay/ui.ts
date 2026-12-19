import type { Effect, Live, MapState, PublicState } from '../core/types';

export { play, preload } from './sounds';

/**
 * Widget on kansio widgets/<nimi>/index.ts, joka vie tämän oletuksena.
 * Kansion voi poistaa tai lisätä ilman muita muutoksia.
 */
export interface Widget {
  mount(stage: HTMLElement): {
    /** Kutsutaan tilan muuttuessa ja kerran sekunnissa */
    state?(s: PublicState): void;
    map?(m: MapState, s: PublicState | null): void;
    /** Puhelimen suunta ja nopeus heti, ilman kartan viivettä */
    live?(l: Live): void;
    effect?(e: Effect): void;
  };
}

/** Luo elementin. Teksti asetetaan aina textContentilla, joten chatista ei voi tulla HTML:ää. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
}

export function setText(e: Element, text: string) { if (e.textContent !== text) e.textContent = text; }
export function show(e: HTMLElement, visible: boolean) { if (e.hidden === visible) e.hidden = !visible; }

export function bar() {
  const fill = el('i');
  return { node: el('div', 'bar', fill), set(percent: number) { fill.style.width = `${Math.max(0, Math.min(100, percent))}%`; } };
}

const NS = 'http://www.w3.org/2000/svg';
export function svg(tag: string, attrs: Record<string, string | number>, ...children: Node[]) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.append(...children);
  return e;
}

export const number = (n: number) => n.toLocaleString('fi-FI');
const pad = (n: number) => String(n).padStart(2, '0');

/** 75 s on "1:15", ja tunnit näkyvät muodossa "05:42:18" */
export function duration(ms: number, hours = false) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return hours || h ? `${pad(h)}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
export const countdown = (endsAt: number | null) => (endsAt === null ? '' : duration(endsAt - Date.now()));
