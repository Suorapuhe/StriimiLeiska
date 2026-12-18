import { ATTRIBUTION, createMap } from '../../map-style';
import type { MapState } from '../../../core/types';
import { el, show, svg, type Widget } from '../../ui';
import './style.css';

const ZOOM = 16.3;
/** Kallistettu 3D-näkymä. Pelaaja on keskikohdan alapuolella, jotta eteen näkyy enemmän. */
const PITCH = 52;
const AHEAD = 56;
const CREDIT_MS = 10_000;

/** Kompassikehä: asteviivat ja ilmansuunnat pyörivät kartan mukana. */
function compass() {
  const ring = svg('g', { class: 'ring' });
  for (let d = 0; d < 360; d += 10) {
    if (d % 90 === 0) continue;
    ring.append(svg('line', { x1: 182, x2: 182, y1: 10, y2: d % 30 ? 16 : 21, transform: `rotate(${d} 182 182)` }));
  }
  const letters = (['P', 'I', 'E', 'L'] as const).map((name, i) => {
    const a = (i * Math.PI) / 2;
    const x = 182 + 166 * Math.sin(a), y = 182 - 166 * Math.cos(a);
    const t = svg('text', { x, y, class: i === 0 ? 'north' : '' });
    t.textContent = name;
    ring.append(t);
    return { t, x, y };
  });
  const node = svg('svg', { viewBox: '0 0 364 364', class: 'compass', 'aria-hidden': 'true' },
    svg('circle', { cx: 182, cy: 182, r: 166, class: 'band' }), svg('circle', { cx: 182, cy: 182, r: 180, class: 'rim' }),
    svg('circle', { cx: 182, cy: 182, r: 151, class: 'rim thin' }), ring);
  return {
    node,
    turn(deg: number) {
      ring.setAttribute('transform', `rotate(${deg} 182 182)`);
      for (const l of letters) l.t.setAttribute('transform', `rotate(${-deg} ${l.x} ${l.y})`);
    },
  };
}

export default {
  mount(root) {
    const canvas = el('div', 'canvas'), ring = compass();
    const box = el('div', 'minimap', el('div', 'lens', canvas, el('div', 'cone'), el('div', 'glass')), ring.node, el('div', 'me'));
    const credit = el('div', 'credit', ATTRIBUTION);
    let gl: ReturnType<typeof createMap> | null = null;
    let failed = false, shown = false;
    let hide: ReturnType<typeof setTimeout> | undefined;
    // Kartta-aineiston lisenssi vaatii tekijän nimen. Se saa poistua ruudulta, kun sen on ehtinyt lukea, ja on myös lopetusruudussa.
    const cite = () => { clearTimeout(hide); show(credit, shown && !failed); hide = setTimeout(() => show(credit, false), CREDIT_MS); };
    let live: number | null = null, last: MapState['position'] = null;
    /** Uusi liike katkaisee edellisen, joten paikka ja suunta annetaan aina yhdessä. */
    const move = (duration: number) => { if (gl && last) gl.map.easeTo({ center: last.point, bearing: live ?? last.heading, duration, easing: (t) => t }); };
    show(box, false); show(credit, false);
    root.append(box, credit);

    return {
      map(m) {
        show(box, !!m.position && !failed);
        if (!!m.position !== shown) { shown = !!m.position; cite(); }
        if (!m.position || failed) return;
        if (!gl) {
          try {
            const made = createMap(canvas, m.position.point, ZOOM, PITCH);
            made.map.setPadding({ top: AHEAD * 2, bottom: 0, left: 0, right: 0 });
            made.map.on('rotate', () => ring.turn(-made.map.getBearing()));
            gl = made;
          } catch (e) {
            // Ilman WebGL:ää muu overlay toimii, kartta jää pois.
            failed = true; dispatchEvent(new Event('mapbroken')); show(box, false); show(credit, false); console.error('Kartta ei käynnisty', e);
            return;
          }
        }
        gl.update(m);
        last = m.position;
        move(900);
      },
      live({ deg }) { if (deg !== live) { live = deg; move(600); } },
    };
  },
} satisfies Widget;
