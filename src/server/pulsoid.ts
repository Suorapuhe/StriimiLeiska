import { WebSocket } from 'ws';

const URL = 'wss://dev.pulsoid.net/api/v1/data/real_time';

/** Live-syke Pulsoidista. Tunnus on maksullisen tilauksen ominaisuus, joten tämä on valinnainen. */
export function connectPulsoid(token: string, onHeartRate: (bpm: number) => void, url = URL) {
  let wait = 1000;
  let stopped = false;
  let ws: WebSocket;
  const open = () => {
    ws = new WebSocket(url, { headers: { Authorization: `Bearer ${token}` }, maxPayload: 4096 });
    ws.on('unexpected-response', (_req, res) => {
      console.error(`Pulsoid ei hyväksynyt yhteyttä (${res.statusCode}). Tarkista PULSOID_TOKEN.`);
      wait = 60_000;
      ws.terminate();
    });
    ws.on('message', (data) => {
      wait = 1000;
      try {
        const bpm = (JSON.parse(String(data)) as { data?: { heart_rate?: unknown } }).data?.heart_rate;
        if (typeof bpm === 'number' && bpm >= 25 && bpm <= 250) onHeartRate(Math.round(bpm));
      } catch { /* tuntematon viesti ohitetaan */ }
    });
    ws.on('error', () => {});
    ws.on('close', () => { if (!stopped) { setTimeout(open, wait).unref(); wait = Math.min(wait * 2, 60_000); } });
  };
  open();
  return () => { stopped = true; ws.terminate(); };
}
