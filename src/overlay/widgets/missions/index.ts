import { el, number, setText, show, type Widget } from '../../ui';
import './style.css';

/** Vieritysnopeus. Hidas, jotta rivit ehtii lukea. */
const PX_PER_SECOND = 45;

export default {
  mount(root) {
    const list = el('ol');
    const view = el('div', 'view', list);
    const count = el('span', 'num'), reward = el('span', 'reward num');
    const box = el('div', 'plate missions', el('div', 'row', el('span', 'big', 'Tehtävät'), reward, count), view);
    let last = '', shift = -1;
    /** Vierii vain, jos kaikki ei mahdu. Edestakaisin, jotta alku ja loppu ehtii lukea. */
    function scroll() {
      const extra = Math.max(0, list.offsetHeight - view.clientHeight);
      if (extra === shift) return;
      shift = extra;
      view.classList.toggle('long', extra > 0);
      list.style.setProperty('--shift', `${-extra}px`);
      list.style.setProperty('--time', `${Math.max(5, extra / PX_PER_SECOND / 0.7)}s`);
    }
    root.classList.add('w-right');
    root.append(box);
    return {
      state({ missions, missionXp }) {
        show(box, missions.length > 0);
        if (box.hidden) { last = ''; return; }
        const key = JSON.stringify([missions, missionXp]);
        if (key === last) return scroll();
        last = key;
        show(reward, missionXp > 0);
        setText(reward, `+${number(missionXp)} XP`);
        setText(count, `${missions.filter((m) => m.done).length} / ${missions.length}`);
        list.replaceChildren(...missions.map((m) => el('li', m.done ? 'done' : '', el('b', '', String(m.id)), el('span', '', m.text))));
        scroll();
      },
    };
  },
} satisfies Widget;
