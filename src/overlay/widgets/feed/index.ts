import type { FeedItem } from '../../../core/types';
import { el, show, svg, type Widget } from '../../ui';
import './style.css';

const STAR = 'M12 2l3 6.600 7.200.8-5.400 4.800 1.600 7.100L12 17.600 5.600 21.300l1.600-7.100L1.800 9.400 9 8.600z';
const GIFT = 'M3 8h5.200A3 3 0 0 1 12 4a3 3 0 0 1 3.800 4H21v5H3zM4 14.500h7V22H4zM13 14.500h7V22h-7z';
const COIN = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4.500L17.500 12 12 17.500 6.500 12z';
const ICONS: Partial<Record<FeedItem['kind'], string>> = { gift: GIFT, kicks: COIN };

// Pelien tapahtumasyöte: uusin tuki liukuu ylimmäksi, vanhemmat himmenevät ja häipyvät ajan täytyttyä.
export default {
  mount(root) {
    const list = el('ol', 'feed');
    root.append(list);
    const rows = new Map<number, HTMLElement>();
    return {
      state({ feed, slot }) {
        // Pitkä polli tarvitsee tilan. Lyhyen kanssa mahtuu kaksi riviä.
        const room = !slot ? 3 : slot.options.length > 3 ? 0 : 2;
        const items = feed.slice(0, room);
        // Aikansa näkynyt rivi häipyy pehmeästi. Uuden rivin tai pollin tieltä se lähtee heti.
        const crowded = items.length >= room || items.some((i) => !rows.has(i.id));
        if (crowded) list.querySelectorAll('.gone').forEach((row) => row.remove());
        for (const [id, row] of rows) {
          if (items.some((i) => i.id === id)) continue;
          rows.delete(id);
          if (crowded) { row.remove(); continue; }
          row.classList.add('gone');
          setTimeout(() => { row.remove(); show(list, list.childElementCount > 0); }, 600);
        }
        for (const item of items) {
          if (rows.has(item.id)) continue;
          const icon = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: ICONS[item.kind] ?? STAR }));
          const tag = el('span', 'tag');
          tag.append(icon);
          const row = el('li', item.kind, tag, el('b', '', item.name), el('span', 'what', item.text));
          rows.set(item.id, row);
        }
        items.forEach((item, i) => {
          const row = rows.get(item.id)!;
          if (list.children[i] !== row) list.insertBefore(row, list.children[i] ?? null);
        });
        show(list, list.childElementCount > 0);
      },
    };
  },
} satisfies Widget;
