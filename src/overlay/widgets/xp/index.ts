import { el, number, setText, show, type Widget } from '../../ui';
import './style.css';

const POP_MS = 2200;
const LEVEL_MS = 4500;

// XP-viiva ruudun alareunassa, +XP-numerot ja tason nousu.
export default {
  mount(root) {
    const level = el('span', 'big'), count = el('span', 'num'), fill = el('i');
    const box = el('div', 'xpbar', level, el('div', 'meter', fill), count);
    const pops = el('div', 'pops');
    const bannerLevel = el('b', 'big');
    const banner = el('div', 'level-up', el('span', 'big', 'Taso nousi'), bannerLevel);
    show(box, false); show(banner, false);
    root.append(box, pops, banner);
    let timer = 0;
    return {
      state({ xp }) {
        show(box, !!xp);
        if (!xp) return;
        setText(level, `Taso ${xp.level}`);
        setText(count, `${number(xp.current)} / ${number(xp.needed)} XP`);
        fill.style.width = `${Math.min(100, (xp.current / xp.needed) * 100)}%`;
      },
      effect(e) {
        // Yksittäiset askeleet vain täyttävät palkkia. Suurempi erä näkyy myös numerona.
        if (e.type === 'xp' && (e.kind !== 'steps' || e.amount >= 100)) {
          const pop = el('div', 'pop big', `+${number(e.amount)} XP`);
          if (pops.childElementCount >= 3) pops.firstElementChild!.remove();
          pops.append(pop);
          setTimeout(() => pop.remove(), POP_MS);
        }
        if (e.type === 'level') {
          setText(bannerLevel, String(e.level));
          show(banner, false);
          void banner.offsetWidth; // animaatio alkaa alusta
          show(banner, true);
          box.classList.add('leveled');
          clearTimeout(timer);
          timer = window.setTimeout(() => { show(banner, false); box.classList.remove('leveled'); }, LEVEL_MS);
        }
      },
    };
  },
} satisfies Widget;
