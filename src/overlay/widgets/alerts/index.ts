import type { Alert } from '../../../core/types';
import type { Config } from '../../../core/config';
import { el, play, preload, setText, show, type Widget } from '../../ui';
import './style.css';

const SHOW_MS = 5000;
/** Suoritettu tehtävä saa enemmän aikaa, eikä jono lyhennä sitä */
const GOAL_MS = 10_000;
const GAP_MS = 400;
const MAX_QUEUE = 30;

export default {
  mount(root) {
    const name = el('b'), text = el('span');
    const box = el('div', 'plate alert', name, text);
    const queue: Alert[] = [];
    let busy = false;
    let sounds: Config['sounds'] | null = null;
    show(box, false);
    root.append(box);

    function next() {
      const a = queue.shift();
      if (!a) { busy = false; return; }
      busy = true;
      setText(name, a.name);
      setText(text, a.text);
      box.classList.toggle('mission-done', a.kind === 'goal');
      show(box, true);
      if (sounds) void play(sounds[a.kind], sounds.volume);
      // Pitkä jono nopeutuu, jotta alertit eivät jää minuuttien päähän.
      const ms = a.kind === 'goal' ? GOAL_MS : queue.length > 5 ? SHOW_MS / 2 : SHOW_MS;
      setTimeout(() => { show(box, false); setTimeout(next, GAP_MS); }, ms);
    }
    return {
      state(s) {
        sounds = s.sounds;
        // Omat äänet haetaan valmiiksi, jotta ne soivat heti ilmoituksen kanssa.
        for (const v of Object.values(sounds)) if (typeof v === 'string') preload(v);
      },
      effect(e) {
        if (e.type === 'level' && sounds) void play(sounds.goal, sounds.volume);
        if (e.type !== 'alert') return;
        if (queue.length >= MAX_QUEUE) {
          // Seuraajat ovat ensimmäisiä, joista voi luopua.
          const i = queue.findIndex((a) => a.kind === 'follow');
          if (i >= 0) queue.splice(i, 1);
          else if (e.alert.kind === 'follow') return;
        }
        // Tehtävä näytetään heti seuraavana, ei pitkän jonon perässä.
        if (e.alert.kind === 'goal') queue.splice(queue.filter((a) => a.kind === 'goal').length, 0, e.alert);
        else queue.push(e.alert);
        if (!busy) next();
      },
    };
  },
} satisfies Widget;
