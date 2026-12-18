import { bar, countdown, el, setText, show, type Widget } from '../../ui';
import './style.css';

// Subigoal ja subathon-kello vuorottelevat samassa paikassa.
export default {
  mount(root) {
    const count = el('span', 'num big count'), label = el('div', 'label'), progress = bar();
    const goalBox = el('div', 'plate card', el('div', 'row', el('span', 'small', 'Subigoal'), count), progress.node, label);
    const title = el('span', 'small'), happyTime = el('span', 'num'), clock = el('div', 'num big clock');
    const clockBox = el('div', 'plate card', el('div', 'row', title, happyTime), clock);
    root.classList.add('w-right');
    root.append(el('div', 'goal', clockBox, goalBox));
    return {
      state({ goal, subathon }) {
        show(clockBox, !!subathon);
        show(goalBox, !!goal && !subathon);
        if (subathon) {
          const left = subathon.pausedLeftMs ?? (subathon.endsAt ?? 0) - Date.now();
          const happy = subathon.happy && subathon.happy.endsAt > Date.now() ? subathon.happy : null;
          clockBox.classList.toggle('happy', !!happy);
          setText(title, happy ? `Happy hour x${happy.factor}` : subathon.pausedLeftMs !== null ? 'Subathon, tauko' : 'Subathon');
          setText(happyTime, happy ? countdown(happy.endsAt) : '');
          setText(clock, hms(left));
        }
        if (goal) {
          setText(count, `${goal.current} / ${goal.target}`);
          setText(label, goal.label);
          progress.set((goal.current / goal.target) * 100);
        }
      },
    };
  },
} satisfies Widget;

function hms(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
