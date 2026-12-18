import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WebSocketServer } from 'ws';
import { parseHealth, parseHeartRateMeasurement } from '../src/core/health';
import { connectPulsoid } from '../src/server/pulsoid';
import { setup } from './helpers';

const view = (...b: number[]) => new DataView(Uint8Array.from(b).buffer);
const now = Date.parse('2026-12-18T12:00:00Z');

test('Bluetooth-syke: 8 ja 16 bittiä, ihokosketus ja vajaat viestit', () => {
  assert.equal(parseHeartRateMeasurement(view(0, 92)), 92);
  assert.equal(parseHeartRateMeasurement(view(1, 150, 0)), 150);
  assert.equal(parseHeartRateMeasurement(view(0b110, 80)), 80);
  assert.equal(parseHeartRateMeasurement(view(0b100, 80)), null);
  assert.equal(parseHeartRateMeasurement(view(0, 0)), null);
  assert.equal(parseHeartRateMeasurement(view(1, 80)), null);
  assert.equal(parseHeartRateMeasurement(view(0)), null);
});

test('Life Dashboard: uusin päivä, vanhat päivät ja vanha syke ohitetaan', () => {
  assert.deepEqual(parseHealth({
    source: 'health_connect',
    daily_totals: [{ date: '2026-12-18', steps: 8421 }, { date: '2026-12-17', steps: 20000 }, { date: '2026-10-01', steps: 1 }],
    steps: [{ count: 5 }],
    heart_rate: [{ bpm: 61, time: '2026-12-18T08:00:00Z' }, { bpm: 97, time: '2026-12-18T11:59:30Z' }],
  }, now), { date: '2026-12-18', steps: 8421, heartRate: 97 });
  assert.equal(parseHealth({ daily_totals: [{ date: '2026-12-01', steps: 5 }] }, now), null);
  assert.equal(parseHealth({ test: true, source: 'health_connect' }, now), null);
});

test('roskadata ei mene läpi', () => {
  for (const b of [null, 'x', [], {}, { heartRate: 900 }, { heartRate: '92' }, { steps: -1 }, { steps: 1e9 }, { daily_totals: [null, { date: 1 }] }, { heart_rate: [null] }]) assert.equal(parseHealth(b, now), null);
});

test('syke himmenee ja katoaa, eilinen ei korvaa tätä päivää, piilotus toimii', () => {
  const { engine, event, say } = setup();
  const h = (t: number) => engine.publicState(t).health;
  event({ type: 'health', heartRate: 90, steps: 12_000, date: '2026-12-18' }, now);
  event({ type: 'health', steps: 25_000, date: '2026-12-17' }, now);
  assert.deepEqual(h(now), { heartRate: 90, heartRateStale: false, steps: 12_000 });
  assert.equal(h(now + 30_000).heartRateStale, true);
  assert.equal(h(now + 200_000).heartRate, null);
  say('m', '!health hide', now, 'mod');
  assert.deepEqual(h(now), { heartRate: null, heartRateStale: false, steps: null });
});

test('Pulsoid: syke luetaan ja tunnus kulkee otsakkeessa, ei osoitteessa', async () => {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => server.once('listening', r));
  const seen: { auth?: string; url?: string } = {};
  server.on('connection', (ws, req) => {
    seen.auth = req.headers.authorization; seen.url = req.url;
    ws.send('roskaa'); ws.send('{"measured_at":1,"data":{"heart_rate":88}}');
  });
  const address = server.address() as { port: number };
  const bpm = await new Promise<number>((r) => { const stop = connectPulsoid('tok', (n) => { stop(); r(n); }, `ws://127.0.0.1:${address.port}/`); });
  server.close();
  assert.equal(bpm, 88);
  assert.deepEqual(seen, { auth: 'Bearer tok', url: '/' });
});
