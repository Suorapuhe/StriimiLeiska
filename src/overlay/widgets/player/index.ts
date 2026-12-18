import { bar, el, number, setText, show, svg, type Widget } from '../../ui';
import './style.css';

const HEART = 'M12 21C5 15.5 2 12 2 8a5.2 5.2 0 0 1 10-2 5.2 5.2 0 0 1 10 2c0 4-3 7.5-10 13z';
const FEET = [
  'M8 2c2.5 0 4 2.2 4 5 0 2-.8 3.500-1 5H5.500C5 10.500 4 9 4 7c0-2.800 1.500-5 4-5zM5.800 14H11c0 2-1 3.500-2.600 3.500S5.800 16 5.800 14z',
  'M16 6.500c2.500 0 4 2.200 4 5 0 2-1 3.500-1.500 5H13c-.2-1.500-1-3-1-5 0-2.800 1.500-5 4-5zM13 18.500h5.200c0 2-1 3.500-2.600 3.500S13 20.500 13 18.500z',
];
const GAUGE = 'M12 4a10 10 0 0 0-8.700 15h3.500A7 7 0 1 1 17.200 19h3.500A10 10 0 0 0 12 4zM17.200 8.600l-6.400 4.600a2.200 2.200 0 1 0 2.900 2.900z';

function stat(name: string, paths: string[]) {
  const value = el('span', 'num'), progress = bar();
  const icon = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, ...paths.map((d) => svg('path', { d }))) as SVGElement;
  const line = el('div', 'line', value);
  line.prepend(icon);
  return { node: el('div', `stat ${name}`, line, progress.node), value, icon, set: progress.set };
}

const zone = (bpm: number) => (bpm >= 160 ? 'max' : bpm >= 130 ? 'hard' : bpm >= 100 ? 'warm' : 'calm');

// Striimaajan tiedot yhtenä boksina oikeassa alakulmassa: syke, askeleet ja nopeus.
export default {
  mount(root) {
    const heart = stat('heart', [HEART]), walk = stat('walk', FEET), speed = stat('speed', [GAUGE]);
    speed.value.after(el('span', 'unit', 'km/h'));
    const box = el('div', 'plate player', heart.node, walk.node, speed.node);
    show(box, false);
    root.append(box);
    let beat = 0, live: number | null = null, slow: number | null = null;
    const drive = () => {
      const kmh = live ?? slow ?? 0;
      setText(speed.value, number(kmh));
      // Neliöjuuri tekee kävelynkin näkyväksi. Palkki on täynnä 120 km/h kohdalla.
      speed.set(Math.sqrt(kmh / 120) * 100);
    };
    return {
      state({ health, speedKmh, heading }) {
        // Nopeus on aina esillä, kun sijainti on käytössä. Piilossa se on 0,
        // koska nopeudesta ja ajasta voisi laskea matkan kotiin.
        const located = heading !== null;
        show(box, health.heartRate !== null || health.steps !== null || located);
        show(heart.node, health.heartRate !== null);
        show(walk.node, health.steps !== null);
        if (health.heartRate !== null) {
          setText(heart.value, String(health.heartRate));
          heart.node.dataset.zone = zone(health.heartRate);
          heart.node.classList.toggle('stale', health.heartRateStale);
          heart.set(((health.heartRate - 40) / 160) * 100);
          // Sydän lyö oikeaan tahtiin. Pieni vaihtelu ei käynnistä animaatiota alusta.
          if (Math.abs(health.heartRate - beat) >= 4) {
            beat = health.heartRate;
            heart.icon.style.animationDuration = `${60 / beat}s`;
          }
        }
        if (health.steps !== null) {
          setText(walk.value, number(health.steps));
          // Palkki täyttyy aina seuraavaan täyteen kymmeneentuhanteen.
          walk.set((health.steps % 10_000) / 100);
        }
        show(speed.node, located);
        slow = speedKmh;
        drive();
      },
      live({ kmh }) { live = kmh; drive(); },
    };
  },
} satisfies Widget;
