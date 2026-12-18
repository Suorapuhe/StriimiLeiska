import { el, show, type Widget } from '../../ui';
import './style.css';

// Kehys toiselle kameralle. Keskusta on läpinäkyvä: kuva tulee OBS:stä overlayn alta, paikka 1392 x 628, koko 480 x 270.
export default {
  mount(root) {
    const frame = el('div', 'camera');
    root.append(frame);
    return { state(s) { show(frame, s.camera); } };
  },
} satisfies Widget;
