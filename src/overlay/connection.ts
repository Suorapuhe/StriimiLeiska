import type { Dashboard, Effect, MapState, PublicState } from '../core/types';

export type ServerMessage =
  | { type: 'hello'; role: 'overlay' | 'control' | 'sensor'; demo: boolean }
  | { type: 'state'; state: PublicState }
  | { type: 'map'; map: MapState }
  | { type: 'effect'; effect: Effect }
  | { type: 'dash'; dash: Dashboard }
  | { type: 'reply'; text: string };

/** Päivityksen jälkeen yhteys katkeaa hetkeksi. Jos palvelimella on uusi versio, sivu lataa sen itse, joten OBS:ää ei tarvitse päivittää käsin. */
async function refresh() {
  const script = document.querySelector<HTMLScriptElement>('script[type=module][src]')?.getAttribute('src');
  if (!script) return;
  try {
    const r = await fetch(location.pathname, { cache: 'no-store' });
    if (r.ok && !(await r.text()).includes(script)) location.reload();
  } catch { /* yritetään seuraavalla yhteydellä */ }
}

/** Yhteys hubiin. Yhdistää uudelleen itsestään, jos hub käynnistyy uudestaan. */
export function connect(key: string, onMessage: (m: ServerMessage) => void, onStatus?: (s: 'open' | 'closed' | 'denied') => void) {
  let ws: WebSocket;
  let wait = 500, seen = false;
  // Pilvessä avain on muotoa "kanava.salaisuus", ja yhteys ohjataan oikealle kanavalle.
  const channel = /^(\d+)\./.exec(key)?.[1];
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws${channel ? `/${channel}` : ''}`);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', key }));
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as ServerMessage;
      if (m.type === 'hello') { wait = 500; onStatus?.('open'); if (seen) void refresh(); seen = true; }
      onMessage(m);
    };
    ws.onclose = (e) => {
      onStatus?.(e.code === 4001 ? 'denied' : 'closed');
      wait = Math.min(wait * 2, e.code === 4001 ? 60_000 : 10_000);
      setTimeout(open, e.code === 4001 ? 60_000 : wait);
    };
  };
  // Pitää yhteyden hengissä puhelinverkossa ja pilvessä.
  setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"ping"}'); }, 25_000);
  open();
  return (m: object) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
}
