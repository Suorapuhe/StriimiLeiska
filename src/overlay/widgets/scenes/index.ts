import type { MapState, PublicState, Ranked } from '../../../core/types';
import { FULL_ATTRIBUTION, createMap } from '../../map-style';
import { countdown, duration, el, number, setText, show, type Widget } from '../../ui';
import './style.css';

// Aloitus, BRB ja lopetus. Asiat ovat vierekkäin: otsikko ja XP, luvut laattoina, listat ja päivän reitti.
const TEXT = { start: 'Alkaa pian', brb: 'Palaan pian', end: 'Kiitos!' } as const;

type Tile = [label: string, value: string, hot?: boolean];

function tiles(s: PublicState): Tile[] {
  const level: Tile[] = s.xp ? [['Taso', String(s.xp.level)]] : [];
  if (s.scene === 'end') {
    return [
      ...(s.summary.km > 0 ? [['Matka', `${number(s.summary.km)} km`] as Tile] : []),
      ...(s.health.steps !== null ? [['Askeleet tänään', number(s.health.steps)] as Tile] : []),
      ...level,
    ];
  }
  // HUD on piilossa, joten tärkein tavoite näkyy täällä.
  const sub = s.subathon, left = sub ? sub.pausedLeftMs ?? (sub.endsAt ?? 0) - Date.now() : 0;
  return [
    ...(s.sceneEndsAt ? [['Aikaa', countdown(s.sceneEndsAt), true] as Tile] : []),
    ...(sub ? [['Subathon', duration(left, true)] as Tile] : s.goal ? [['Subigoal', `${s.goal.current} / ${s.goal.target}`] as Tile] : []),
    ...level,
  ];
}

type List = { title: string; rows: [name: string, value: string][] };

/** Kaksi listaa: Kicksit ja subit, jos niitä tuli. Puuttuvan tilalle tulee chatti ja sitten uudet seuraajat. */
function lists({ kicks, subs, chatters, followers, newFollowers }: PublicState['summary']): List[] {
  const ranked = (title: string, list: Ranked[]): List => ({ title, rows: list.map((r) => [r.name, number(r.amount)]) });
  return [
    ranked('Eniten Kicksejä', kicks),
    ranked('Eniten subeja', subs),
    ranked('Eniten viestejä', chatters),
    { title: `Uudet seuraajat (${number(newFollowers)})`, rows: followers.map((n): [string, string] => [n, '']) },
  ].filter((l) => l.rows.length).slice(0, 2);
}

/** Rivit liukuvat esiin kerran, ja luvut päivittyvät sen jälkeen paikallaan. */
function ranking() {
  const title = el('h2'), rows = el('ol'), node = el('div', 'list', title, rows);
  let last = '';
  return {
    node,
    set(list: List | undefined) {
      show(node, !!list);
      if (!list) return;
      setText(title, list.title);
      const key = JSON.stringify(list);
      if (key === last) return;
      node.classList.toggle('still', !!last);
      last = key;
      rows.replaceChildren(...list.rows.map(([name, value], i) => {
        const row = el('li', '', el('b', '', String(i + 1)), el('span', 'name', name), el('span', 'num', value));
        row.style.animationDelay = `${0.15 + i * 0.12}s`;
        return row;
      }));
    },
    reset() { last = ''; },
  };
}

export default {
  mount(root) {
    const title = el('h1'), earned = el('b', 'num'), total = el('span'), xp = el('div', 'earned', earned, total);
    const row = el('div', 'tiles'), canvas = el('div', 'canvas');
    const left = ranking(), right = ranking();
    const day = el('div', 'day', canvas, el('div', 'credit-day', FULL_ATTRIBUTION));
    const cols = el('div', 'cols', left.node, right.node, day);
    const box = el('div', 'scene', el('div', 'top', title, xp), row, cols);
    let gl: ReturnType<typeof createMap> | null = null;
    let map: MapState | null = null;
    let failed = false;
    let shownTiles: HTMLElement[] = [];
    show(box, false);
    root.append(box);

    function drawDay() {
      const points = map?.route.flat() ?? [];
      const visible = points.length > 1 && !failed;
      show(day, visible);
      if (!visible) return;
      const lon = points.map((p) => p[0]), lat = points.map((p) => p[1]);
      const west = Math.min(...lon), east = Math.max(...lon), south = Math.min(...lat), north = Math.max(...lat);
      try {
        gl ??= createMap(canvas, [(west + east) / 2, (south + north) / 2], 13);
        gl.update(map!);
        gl.map.fitBounds([west, south, east, north], { padding: 90, maxZoom: 16, animate: false });
      } catch (e) { failed = true; show(day, false); console.error('Kartta ei käynnisty', e); }
    }

    function drawTiles(list: Tile[]) {
      if (list.length !== shownTiles.length) {
        shownTiles = list.map(() => el('div', 'tile', el('span'), el('b', 'num')));
        row.replaceChildren(...shownTiles);
      }
      list.forEach(([label, value, hot], i) => {
        const t = shownTiles[i]!;
        setText(t.children[0]!, label);
        setText(t.children[1]!, value);
        t.classList.toggle('hot', !!hot);
      });
      show(row, list.length > 0);
    }

    return {
      map(m) { map = m; if (!box.hidden && !day.hidden) drawDay(); },
      state(s) {
        show(box, s.scene !== 'live');
        const end = s.scene === 'end';
        show(cols, end);
        if (!end) { left.reset(); right.reset(); }
        if (s.scene === 'live') return;
        box.classList.toggle('wide', !end);
        setText(title, TEXT[s.scene]);
        show(xp, end && !!s.xp);
        if (s.xp) {
          setText(earned, `+${number(s.summary.xp ?? 0)} XP`);
          setText(total, `Yhteensä ${number(s.xp.total)} XP`);
        }
        drawTiles(tiles(s));
        if (!end) return;
        const [a, b] = lists(s.summary);
        left.set(a);
        right.set(b);
        if (!gl) drawDay(); else show(day, !failed && (map?.route.flat().length ?? 0) > 1);
      },
    };
  },
} satisfies Widget;
