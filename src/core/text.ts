// Näkymättömät ja suuntaa kääntävät merkit pois. Osa chat-ohjelmista lisää
// niitä viestin perään, jolloin "1" ei muuten olisi "1".
const INVISIBLE = /[\p{Cc}\p{Cf}\u034f\u115f\u1160\u3164\ufe00-\ufe0f]|\u{e0000}/gu;

export const clean = (s: string, max = 200): string =>
  [...s.replace(/\s+/g, ' ').replace(INVISIBLE, '').trim()].slice(0, max).join('');
