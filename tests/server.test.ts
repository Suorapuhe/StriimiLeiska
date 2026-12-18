import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { createApp } from '../src/server/app';
import { newKey } from '../src/hub/security';
import { Store } from '../src/server/store';
import { setup } from './helpers';

const port = 47_470 + Math.floor(Math.random() * 1000);
const secrets = { overlayKey: newKey(), controlKey: newKey(), sensorKey: newKey() };
const tunnel = 'kone.verkko.ts.net';
const { engine } = setup({ publicHost: tunnel });
const app = createApp({ engine, secrets, port, staticDir: './src' });
const good = `http://localhost:${port}`;

before(() => new Promise<void>((r) => app.server.listen(port, '127.0.0.1', r)));
after(() => app.close());

/** Palauttaa viestit ja sulkukoodin. 403 näkyy koodina 403. */
function talk(send: object[], origin = good, host?: string) {
  return new Promise<{ code: number; messages: any[] }>((done) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`, { origin, headers: host ? { host } : {} });
    const messages: any[] = [];
    let timer: NodeJS.Timeout;
    ws.on('unexpected-response', (_q, res) => { ws.terminate(); done({ code: res.statusCode!, messages }); });
    ws.on('error', () => {});
    ws.on('message', (d) => messages.push(JSON.parse(String(d))));
    ws.on('open', () => { for (const m of send) ws.send(JSON.stringify(m)); timer = setTimeout(() => ws.close(1000), 300); });
    ws.on('close', (code) => { clearTimeout(timer); done({ code, messages }); });
  });
}
const get = (path: string, host: string) => new Promise<{ status: number; csp: unknown }>((done, fail) => {
  request({ port, host: '127.0.0.1', path, headers: { host } }, (r) => { r.resume(); done({ status: r.statusCode!, csp: r.headers['content-security-policy'] }); }).on('error', fail).end();
});

test('vieras sivu tai verkkotunnus ei pääse hubiin', async () => {
  const auth = [{ type: 'auth', key: secrets.controlKey }];
  assert.equal((await talk(auth, 'https://evil.example')).code, 403);
  assert.equal((await talk(auth, `http://evil.example:${port}`, `evil.example:${port}`)).code, 403);
  assert.equal((await get('/index.html', `evil.example:${port}`)).status, 403);
  const ok = await get('/index.html', `localhost:${port}`);
  assert.equal(ok.status, 200);
  assert.match(String(ok.csp), /default-src 'none'/);
  assert.notEqual((await get('/../package.json', `localhost:${port}`)).status, 200);
  assert.notEqual((await get('/%2e%2e/package.json', `localhost:${port}`)).status, 200);
});

test('väärä avain tai komento ennen kirjautumista katkaisee yhteyden ilman tietoja', async () => {
  for (const m of [{ type: 'auth', key: 'x' }, { type: 'auth' }, { type: 'command', text: '!calm' }]) {
    const r = await talk([m]);
    assert.equal(r.code, 4001);
    assert.deepEqual(r.messages, []);
  }
});

test('overlay-avain näkee tilan mutta ei voi ohjata', async () => {
  const r = await talk([{ type: 'auth', key: secrets.overlayKey }, { type: 'command', text: '!addgoal murto' }]);
  assert.ok(r.messages.some((m) => m.type === 'state'));
  assert.equal(engine.missions.length, 0);
  assert.ok(!JSON.stringify(r.messages).includes(secrets.controlKey));
});

test('ohjausavain voi ohjata', async () => {
  const r = await talk([{ type: 'auth', key: secrets.controlKey }, { type: 'command', text: '!addgoal toimii' }]);
  assert.equal(r.messages.find((m) => m.type === 'reply').text, 'Tehtävä 1 lisätty. Näytä lista: !tasks');
});

const post = (key: string | null, body: string, host = `localhost:${port}`) => new Promise<number>((done, fail) => {
  const q = request({ port, host: '127.0.0.1', method: 'POST', path: '/api/health', headers: { host, 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) } },
    (r) => { r.resume(); done(r.statusCode!); });
  q.on('error', fail); q.end(body);
});

test('kellon data vaatii oman avaimen', async () => {
  const body = JSON.stringify({ heartRate: 92, steps: 12345 });
  for (const k of [null, 'x', secrets.overlayKey, secrets.controlKey]) assert.equal(await post(k, body), 401);
  assert.equal(engine.publicState(Date.now()).health.steps, null);
  assert.equal(await post(secrets.sensorKey, body), 200);
  assert.equal(await post(secrets.sensorKey, '{rikki'), 400);
  assert.deepEqual(engine.publicState(Date.now()).health, { heartRate: 92, heartRateStale: false, steps: 12345 });
});

test('tunnelista pääsee vain kellon dataan, ei paneeliin eikä overlayhin', async () => {
  assert.equal(await post(secrets.sensorKey, '{"steps":1}', tunnel), 200);
  assert.equal((await get('/pulse.html', tunnel)).status, 200);
  for (const p of ['/', '/index.html', '/panel.html', '/assets/../panel.html', '/assets/%2e%2e/panel.html']) assert.ok([400, 404].includes((await get(p, tunnel)).status), p);
  for (const key of [secrets.controlKey, secrets.overlayKey]) assert.equal((await talk([{ type: 'auth', key }], `https://${tunnel}`, tunnel)).code, 4001);
  assert.equal((await talk([{ type: 'auth', key: secrets.sensorKey }], `http://${tunnel}`, tunnel)).code, 403);
});

test('kellon avain voi vain lähettää: ei tilaa, sijaintia eikä komentoja', async () => {
  const before = engine.missions.length;
  const r = await talk([{ type: 'auth', key: secrets.sensorKey }, { type: 'command', text: '!addgoal murto' }, { type: 'health', heartRate: 101 }], `https://${tunnel}`, tunnel);
  assert.deepEqual(r.messages.map((m) => m.type), ['hello']);
  assert.equal(engine.missions.length, before);
  assert.equal(engine.publicState(Date.now()).health.heartRate, 101);
});

test('liian monta viestiä sekunnissa katkaisee yhteyden', async () => {
  const r = await talk([{ type: 'auth', key: secrets.controlKey }, ...Array(40).fill({ type: 'noop' })]);
  assert.equal(r.code, 4008);
});

test('avaimet tallentuvat vain omistajan luettavaksi ja pysyvät samoina', () => {
  const dir = mkdtempSync(join(tmpdir(), 'leiska-'));
  const a = new Store(dir).secrets();
  assert.deepEqual(new Store(dir).secrets(), a);
  // Vanhaan tiedostoon lisätään puuttuva avain muita muuttamatta.
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify({ overlayKey: a.overlayKey, controlKey: a.controlKey }));
  const b = new Store(dir).secrets();
  assert.ok(b.overlayKey === a.overlayKey && b.controlKey === a.controlKey && b.sensorKey);
  if (process.platform !== 'win32') assert.equal(statSync(join(dir, 'secrets.json')).mode & 0o777, 0o600);
});

test('käyttöliittymä ei käytä vaarallisia HTML-rajapintoja', () => {
  const files = ['src/overlay', 'src/panel', 'src/pulse'].flatMap((d) => readdirSync(d, { recursive: true }).map((f) => join(d, String(f)))).filter((f) => f.endsWith('.ts'));
  assert.ok(files.length > 10);
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/, f);
});
