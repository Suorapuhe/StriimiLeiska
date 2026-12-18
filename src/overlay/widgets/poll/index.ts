import { bar, countdown, el, setText, show, type Widget } from '../../ui';
import './style.css';

export default {
  mount(root) {
    const status = el('span', 'small'), time = el('span', 'num small'), title = el('h2'), list = el('div');
    const box = el('div', 'plate slot poll', el('div', 'row', status, time), title, list);
    let key = '';
    let rows: { node: HTMLElement; percent: HTMLElement; fill: ReturnType<typeof bar> }[] = [];
    root.classList.add('w-slot');
    root.append(box);
    return {
      state({ slot }) {
        const s = slot;
        show(box, !!s);
        if (!s) return;
        setText(status, s.kick ? s.status : `Polli: ${s.status.toLowerCase()}`);
        setText(time, countdown(s.endsAt));
        setText(title, s.title);
        const next = JSON.stringify([s.kick, s.options.map((o) => o.name)]);
        if (next !== key) {
          key = next;
          rows = s.options.map((o, i) => {
            const percent = el('span', 'num'), fill = bar();
            return { node: el('div', 'option', el('div', 'row', el('span', '', s.kick ? o.name : `${'ABCDE'[i]}  ${o.name}`), percent), fill.node), percent, fill };
          });
          list.replaceChildren(...rows.map((r) => r.node));
        }
        s.options.forEach((o, i) => {
          const r = rows[i]!;
          setText(r.percent, `${o.percent} %`);
          r.fill.set(o.percent);
          r.node.classList.toggle('winner', o.winner);
        });
      },
    };
  },
} satisfies Widget;
