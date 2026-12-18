import { el, setText, show, svg, type Widget } from '../../ui';
import './style.css';

const icon = (name: string, ...paths: string[]) => {
  const span = el('span', name);
  span.append(svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, ...paths.map((d) => svg('path', { d }))));
  return span;
};
const BOLT = 'M13.500 1 4 14h6.500L9 23l10-13.500h-6.500z';
const PLUG = 'M8 2v5M16 2v5M5.500 7h13v4a6.500 6.500 0 0 1-13 0zM12 17.500V22';

export default {
  mount(root) {
    const weather = el('span', 'weather'), place = el('span', 'place'), time = el('span', 'num');
    const fill = el('i'), percent = el('span', 'num'), bolt = icon('bolt', BOLT), unplugged = icon('unplugged', PLUG, 'M3 3l18 18');
    const battery = el('span', 'battery', el('span', 'cell', fill), percent, bolt, unplugged);
    const bars = [1, 2, 3, 4].map(() => el('i')), netName = el('span', 'num');
    const net = el('span', 'net', el('span', 'bars', ...bars), netName);
    const box = el('div', 'plate infobar', time, place, weather, net, battery);
    root.append(box);
    return {
      state({ info }) {
        show(weather, !!info.weather); setText(weather, info.weather ?? '');
        show(place, !!info.place); setText(place, info.place ?? '');
        setText(time, new Intl.DateTimeFormat('fi-FI', { hour: '2-digit', minute: '2-digit', timeZone: info.tz ?? undefined }).format(new Date()));
        show(net, !!info.net);
        if (info.net) {
          const { type, bars: n, stale } = info.net;
          setText(netName, type ?? '');
          show(netName, !!type);
          // Katkennut yhteys näyttää tyhjät palkit eikä vanhaa lukemaa.
          bars.forEach((b, i) => b.classList.toggle('on', !stale && i < (n ?? 0)));
          show(bars[0]!.parentElement!, n !== null || stale);
          net.classList.toggle('lost', stale || n === 0);
        }
        show(battery, !!info.battery);
        if (!info.battery) return;
        const b = info.battery;
        setText(percent, `${b.percent} %`);
        fill.style.width = `${b.percent}%`;
        // Vihreä salama = laturissa, punainen yliviivattu pistoke = irti. Jos tietoa ei ole, ei näytetä kumpaakaan.
        show(bolt, b.charging === true);
        show(unplugged, b.charging === false);
        battery.classList.toggle('stale', b.stale);
        battery.classList.toggle('low', b.percent <= 40 && b.percent > 20);
        battery.classList.toggle('alarm', b.percent <= 20 && b.charging !== true);
        battery.classList.toggle('empty', b.percent <= 20);
      },
    };
  },
} satisfies Widget;
