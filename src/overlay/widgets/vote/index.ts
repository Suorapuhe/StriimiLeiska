import { countdown, el, setText, show, type Widget } from '../../ui';
import './style.css';

export default {
  mount(root) {
    const one = el('span', 'num'), two = el('span', 'num'), time = el('span', 'num');
    const left = el('div', 'one', el('span', 'answer', el('b', '', '1'), 'Kyllä'), one);
    const right = el('div', 'two', two, el('span', 'answer', 'Ei', el('b', '', '2')));
    const winner = el('span', 'big'), score = el('span', 'num');
    const result = el('div', 'result', winner, score);
    const hint = el('div', 'hint', el('span', '', 'Äänestä chatissa: 1 tai 2'), time);
    const box = el('div', 'vote', hint, el('div', 'track', left, right, result));
    root.append(box);
    return {
      state({ vote }) {
        show(box, !!vote);
        if (!vote) return;
        const votes = vote.one + vote.two > 0;
        setText(one, `${vote.one} %`);
        setText(two, `${vote.two} %`);
        setText(time, countdown(vote.endsAt));
        show(hint, !vote.ended);
        show(result, vote.ended);
        // Molemmille puolille jää aina tilaa tekstille.
        left.style.width = `${25 + (votes ? vote.one : 50) * 0.5}%`;
        const won = !vote.ended ? '' : !votes || vote.one === vote.two ? 'tie' : vote.one > vote.two ? 'yes' : 'no';
        box.dataset.won = won;
        if (!vote.ended) return;
        setText(winner, won === 'yes' ? 'Kyllä voitti' : won === 'no' ? 'Ei voitti' : votes ? 'Tasapeli' : 'Ei ääniä');
        setText(score, votes ? `${Math.max(vote.one, vote.two)} %` : '');
      },
    };
  },
} satisfies Widget;
