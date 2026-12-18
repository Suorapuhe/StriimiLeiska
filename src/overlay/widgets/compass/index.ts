import { el, setText, show, type Widget } from '../../ui';
import './style.css';

const NAMES: Record<number, string> = { 0: 'P', 45: 'KO', 90: 'I', 135: 'KA', 180: 'E', 225: 'LO', 270: 'L', 315: 'LU' };
const PX = 8; // pikseliä astetta kohti
// Koko ruutu on 240 astetta, joten nauha jatkuu 120 astetta kummankin ääripään yli.
const FROM = -300, TO = 660;
const mod = (n: number) => ((n % 360) + 360) % 360;

// Räiskintäpeleistä tuttu kompassinauha. Suunta tulee puhelimen kompassista reaaliajassa tai, jos sitä ei ole,
// samasta viivästetystä sijainnista kuin kartta. Se on 0 astetta, kun kartta on piilossa.
export default {
  mount(root) {
    const tape = el('div', 'tape'), degrees = el('span', 'num degrees');
    for (let d = FROM; d <= TO; d += 5) {
      const name = NAMES[mod(d)];
      const mark = el('span', name ? `name${name.length === 1 ? ' main' : ''}` : d % 15 === 0 ? 'number' : 'tick', name ?? (d % 15 === 0 ? String(mod(d)) : ''));
      mark.style.left = `${(d - FROM) * PX}px`;
      tape.append(mark);
    }
    const box = el('div', 'compass-strip', el('div', 'window', tape), degrees);
    show(box, false);
    root.append(box);
    let at = 0;
    let shown: number | null = null;
    const move = (d: number) => { tape.style.transform = `translateX(${-(d - FROM) * PX}px)`; };
    let live: number | null = null, base: number | null = null;
    const draw = () => {
        const heading = base === null ? null : live ?? base;
        show(box, heading !== null);
        if (heading === null || heading === shown) return;
        shown = heading;
        const target = mod(heading);
        // Palataan ensin huomaamatta alueelle 0–360, sitten käännytään lyhintä reittiä.
        tape.style.transition = 'none';
        move((at = mod(at)));
        void tape.offsetWidth;
        tape.style.transition = '';
        at += mod(target - at + 180) - 180;
        move(at);
        setText(degrees, `${Math.round(target) % 360}°`);
    };
    return {
      state({ heading }) { base = heading; draw(); },
      live({ deg }) { live = deg; draw(); },
    };
  },
} satisfies Widget;
