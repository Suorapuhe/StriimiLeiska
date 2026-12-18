import type { Dashboard, Effect, Live, MapState, MapStep, PublicState } from '../core/types';

export type ServerMessage =
  | { type: 'hello'; role: 'overlay' | 'control' | 'sensor'; demo: boolean; pong?: boolean }
  | { type: 'pong' }
  | { type: 'live'; live: Live }
  | { type: 'state'; state: PublicState }
  | { type: 'map'; map: MapState }
  | { type: 'step'; step: MapStep }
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

/**
 * Yhteys hubiin. Yhdistää uudelleen itsestään, jos hub käynnistyy uudestaan.
 * Puhelimen näytön sammuttua tai verkon vaihduttua selain luulee yhteyttä vielä avoimeksi, vaikka se on kuollut.
 * Siksi yhteys kokeillaan aina, kun sivu tulee esiin, ja vaihdetaan uuteen, jos vastausta ei kuulu.
 */
export function connect(key: string, onMessage: (m: ServerMessage) => void, onStatus?: (s: 'open' | 'closed' | 'denied') => void) {
  let ws: WebSocket;
  let wait = 500, seen = false, answers = false;
  let retry: ReturnType<typeof setTimeout> | undefined, check: ReturnType<typeof setTimeout> | undefined;
  // Pilvessä avain on muotoa "kanava.salaisuus", ja yhteys ohjataan oikealle kanavalle.
  const channel = /^(\d+)\./.exec(key)?.[1];
  const open = () => {
    clearTimeout(retry); clearTimeout(check); check = undefined;
    const mine = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws${channel ? `/${channel}` : ''}`);
    ws = mine;
    // Uusi yhteys ei saa jäädä roikkumaan huonossa verkossa.
    const stuck = setTimeout(reconnect, 10_000);
    mine.onopen = () => mine.send(JSON.stringify({ type: 'auth', key }));
    mine.onmessage = (e) => {
      if (ws !== mine) return;
      clearTimeout(check); check = undefined;
      const m = JSON.parse(String(e.data)) as ServerMessage;
      if (m.type === 'hello') { clearTimeout(stuck); answers = !!m.pong; wait = 500; onStatus?.('open'); if (seen) void refresh(); seen = true; }
      if (m.type !== 'pong') onMessage(m);
    };
    mine.onclose = (e) => {
      clearTimeout(stuck);
      if (ws !== mine) return;
      clearTimeout(check); check = undefined;
      onStatus?.(e.code === 4001 ? 'denied' : 'closed');
      if (e.code === 4000) wait = 250;
      wait = Math.min(wait * 2, e.code === 4001 ? 60_000 : 10_000);
      retry = setTimeout(open, e.code === 4001 ? 60_000 : wait);
    };
  };
  /** Vaihtaa yhteyden heti. Kuolleen yhteyden sulkeutumista ei odoteta, koska se voi kestää minuutteja. */
  const reconnect = () => {
    const old = ws;
    open();
    onStatus?.('closed');
    try { old.close(); } catch { /* jo kiinni */ }
  };
  const ping = (limit: number) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send('{"type":"ping"}');
    if (answers) check ??= setTimeout(reconnect, limit);
  };
  const awake = () => { if (document.visibilityState === 'visible') { if (ws.readyState >= WebSocket.CLOSING && wait < 60_000) open(); else ping(2500); } };
  document.addEventListener('visibilitychange', awake);
  addEventListener('online', awake);
  // Pitää yhteyden hengissä puhelinverkossa ja pilvessä.
  setInterval(() => ping(8000), 25_000);
  open();
  return Object.assign((m: object) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); }, { reconnect });
}
