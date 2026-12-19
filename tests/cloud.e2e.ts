// Koko ketju oikeassa Workers-ajoympäristössä ja keinotekoisella Kickillä: npm run test:cloud
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { encodeWav } from '../src/setup/wav';

const PORT = 48_100 + Math.floor(Math.random() * 500), FAKE = PORT + 1000, BASE = `http://127.0.0.1:${PORT}`;
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const thief = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
const users: Record<string, { user_id: number; name: string }> = { pomo: { user_id: 101, name: 'Pomo' }, kaveri: { user_id: 202, name: 'Kaveri' }, vieras: { user_id: 303, name: 'Vieras' } };
let noChat = false;
const seen: { url: string; body: string }[] = [];
const fake = createServer((q, r) => {
  let body = '';
  q.on('data', (d) => { body += d; });
  q.on('end', () => {
    const url = q.url!;
    seen.push({ url, body });
    const json = (d: object) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(d)); };
    const form = new URLSearchParams(body);
    if (url.endsWith('/oauth/token')) {
      if (form.get('grant_type') === 'refresh_token') return form.get('refresh_token') === 'UUSINTA-1' ? json({ access_token: 'TUORE', refresh_token: 'UUSINTA-2', expires_in: 7200 }) : (r.statusCode = 401, r.end());
      return json({ access_token: form.get('code') ?? 'app', expires_in: 7200, ...(form.get('code') ? { refresh_token: 'UUSINTA-1', scope: noChat ? 'user:read' : 'user:read chat:write' } : {}) });
    }
    if (url.endsWith('/public/v1/chat')) {
      if (q.headers.authorization !== 'Bearer TUORE') { r.statusCode = 401; return r.end(); }
      return json({ data: { is_sent: true, message_id: 'x' } });
    }
    if (url.endsWith('/public-key')) return json({ data: { public_key: publicKey.export({ type: 'spki', format: 'pem' }) } });
    if (url.endsWith('/users')) return json({ data: [users[q.headers.authorization!.slice(7)]] });
    if (url.includes('/events/subscriptions')) return json({ data: q.method === 'POST' ? JSON.parse(body).events.map((e: object) => ({ ...e, subscription_id: 'x' })) : [] });
    if (url.includes('nominatim')) return json({ address: { city: 'Tampere', country: 'Suomi' } });
    if (url.includes('open-meteo')) return json({ timezone: 'Europe/Helsinki', current: { temperature_2m: 5, weather_code: 0 } });
    r.end();
  });
});
let worker: ReturnType<typeof spawn>, log = '';
before(async () => {
  await new Promise<void>((r) => fake.listen(FAKE, '127.0.0.1', r));
  const vars = { KICK_CLIENT_ID: 'id', KICK_CLIENT_SECRET: 'SALAISUUS', ALLOWED_CHANNELS: 'pomo, 202', TEST_UPSTREAM: `http://127.0.0.1:${FAKE}` };
  worker = spawn(process.env.WRANGLER ?? 'node_modules/.bin/wrangler', ['dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', mkdtempSync(join(tmpdir(), 'leiska-')),
    ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, detached: true });
  for (const s of [worker.stdout!, worker.stderr!]) s.on('data', (d) => { log += d; });
  for (let i = 0; i < 120; i++) {
    if (await fetch(`${BASE}/api/me`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Worker ei käynnistynyt:\n${log.slice(-3000)}`);
}, { timeout: 70_000 });
after(() => { if (process.env.DEBUG) console.log(log.slice(-6000)); fake.close(); fake.closeAllConnections(); try { process.kill(-worker.pid!, 'SIGTERM'); } catch { /* jo kiinni */ } });

const get = (path: string, cookie = '') => fetch(BASE + path, { redirect: 'manual', headers: cookie ? { cookie } : {} });
const cookies = (r: Response) => r.headers.getSetCookie().map((c) => c.split(';')[0]!).filter((c) => !c.endsWith('=')).join('; ');
async function login(code: string, query = '') {
  const a = await get(`/auth/login${query}`);
  const state = new URL(a.headers.get('location')!).searchParams.get('state')!;
  const r = await get(`/auth/callback?code=${code}&state=${state}`, cookies(a));
  return { location: r.headers.get('location')!, cookie: cookies(r), raw: r.headers.getSetCookie().join('\n') };
}
const post = (path: string, body: object, headers: Record<string, string>) => fetch(BASE + path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
const me = async (cookie: string) => (await get('/api/me', cookie)).json() as Promise<any>;
let n = 0;
function webhook(type: string, body: object, o: { key?: typeof privateKey; id?: string; at?: string } = {}) {
  const text = JSON.stringify(body), id = o.id ?? `W${n++}`, at = o.at ?? new Date().toISOString();
  return fetch(`${BASE}/webhook`, { method: 'POST', body: text, headers: {
    'Kick-Event-Message-Id': id, 'Kick-Event-Message-Timestamp': at, 'Kick-Event-Type': type,
    'Kick-Event-Signature': sign('sha256', Buffer.from(`${id}.${at}.${text}`), o.key ?? privateKey).toString('base64'),
  } }).then((r) => r.status);
}
function socket(key: string, origin = BASE, channel = key.split('.')[0], headers: Record<string, string> = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws${channel && `/${channel}`}`, { origin, headers });
  const messages: any[] = [];
  const closed = new Promise<number>((r) => { ws.on('close', r); ws.on('unexpected-response', (_q, res) => { ws.terminate(); r(res.statusCode!); }); });
  ws.on('error', () => {});
  ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', key })));
  ws.on('message', (d) => messages.push(JSON.parse(String(d))));
  const state = () => messages.filter((m) => m.type === 'state').at(-1)?.state;
  const until = async (ok: () => unknown) => { for (let i = 0; i < 80; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail(`ei tapahtunut: ${ok}`); };
  return { ws, messages, closed, state, until, send: (m: object) => ws.send(JSON.stringify(m)) };
}
/** Striimaajan näkymä: pelkkä kirjautumiseväste, ei avainta. */
const panel = (cookie: string, origin = BASE) => socket('', origin, '', { cookie });
const B = { broadcaster: { user_id: 101, username: 'Pomo' } };
const who = (user_id: number, username: string, badges: object[] = []) => ({ user_id, username, identity: { badges } });

let pomo: any, pomoCookie: string;
test('kirjautuminen: vain sallittu kanava, ja state-tarkistus', async () => {
  assert.deepEqual(await me(''), { state: 'out' });
  assert.equal((await login('vieras')).location, '/?virhe=kanava');
  const stolen = await get('/auth/callback?code=pomo&state=arvattu', cookies(await get('/auth/login')));
  assert.equal(stolen.headers.get('location'), '/?virhe=kirjautuminen');
  assert.equal((await get('/auth/callback?code=pomo&state=')).headers.get('location'), '/?virhe=kirjautuminen');
  const ok = await login('pomo');
  assert.equal(ok.location, '/');
  assert.match(ok.raw, /__Host-leiska=.*HttpOnly.*/i); assert.match(ok.raw, /Secure/i); assert.match(ok.raw, /SameSite=Lax/i);
  pomoCookie = ok.cookie; pomo = await me(pomoCookie);
  assert.equal(pomo.name, 'Pomo');
  assert.ok(!JSON.stringify(pomo).includes('SALAISUUS'));
  assert.equal((await me(`${pomoCookie.slice(0, -3)}xxx`)).state, 'out');
  assert.equal((await me(pomoCookie.replace('101.', '202.'))).state, 'out', 'toisen kanavan tunnus');
});

test('sivut saavat turvaotsakkeet, eikä salaisuutta ole missään tiedostossa', async () => {
  for (const p of ['/', '/overlay', '/panel', '/phone', '/pulse']) {
    const r = await get(p, pomoCookie);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('content-security-policy')!, /default-src 'none'/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(!(await r.text()).includes('SALAISUUS'));
  }
  for (const p of ['/.env', '/wrangler.jsonc', '/../package.json', '/src/cloud/worker.ts']) assert.equal((await get(p)).status, 404, p);
});

test('asetuksia ei voi muuttaa toiselta sivulta eikä ilman kirjautumista', async () => {
  const cfg = { missions: 'always', map: { enabled: true, delaySeconds: 0, privacyZones: [{ lat: 60.2, lon: 24.9, radiusM: 300 }] } };
  assert.equal((await post('/api/me/config', cfg, { cookie: pomoCookie, origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/api/me/config', cfg, { cookie: pomoCookie })).status, 403);
  assert.equal((await post('/api/me/config', cfg, { origin: BASE })).status, 401);
  assert.deepEqual(await (await post('/api/me/config', cfg, { cookie: pomoCookie, origin: BASE })).json(), { errors: [] });
  const bad = await (await post('/api/me/config', { map: { enabled: true, privacyZones: [] } }, { cookie: pomoCookie, origin: BASE })).json() as { errors: string[] };
  assert.equal(bad.errors.length, 1);
});

test('webhookista ruudulle: väärennös ja toisto eivät mene läpi', async () => {
  const o = socket(pomo.keys.overlay);
  await o.until(() => o.state());
  const sub = { ...B, subscriber: who(7, 'Aino'), duration: 3 };
  assert.equal(await webhook('channel.subscription.renewal', sub, { key: thief }), 401);
  assert.equal(await webhook('channel.subscription.renewal', sub, { at: '2025-01-01T00:00:00Z' }), 401);
  for (let i = 0; i < 2; i++) assert.equal(await webhook('channel.subscription.renewal', sub, { id: 'SAMA' }), 200);
  await o.until(() => o.state().feed.length === 1);
  assert.equal(o.state().feed[0].name, 'Aino');
  assert.equal(o.state().xp.total, 10, 'toisto laskettiin kerran');
  // Lahjasubien saajia ei lasketa toiseen kertaan.
  await webhook('channel.subscription.new', { ...B, subscriber: who(10, 'b'), duration: 1 });
  await webhook('channel.subscription.gifts', { ...B, gifter: who(8, 'Mikko'), giftees: [who(9, 'a'), who(10, 'b')] });
  await webhook('channel.subscription.new', { ...B, subscriber: who(9, 'a'), duration: 1 });
  await o.until(() => o.state().feed.length === 2);
  await webhook('kicks.gifted', { ...B, sender: who(11, 'Kalle'), gift: { amount: 500 } });
  await o.until(() => o.state().feed.length === 3);
  assert.deepEqual(o.state().feed.map((f: any) => f.name), ['Kalle', 'Mikko', 'Aino']);
  assert.equal(o.state().xp.total, 40);
  // Komennot: katsoja ei voi, modi voi tehtävät, vain striimaaja voi lähetyksen.
  const chat = (sender: object, content: string) => webhook('chat.message.sent', { ...B, sender, content });
  await chat(who(12, 'Pomo'), '!stop'); await chat(who(13, 'Modi', [{ type: 'moderator' }]), '!stop');
  await chat(who(13, 'Modi', [{ type: 'moderator' }]), '!addgoal Korvapuusti');
  await o.until(() => o.state().missions.length === 1);
  assert.equal(o.state().scene, 'live');
  await chat(who(101, 'Pomo'), '!start');
  await o.until(() => o.state().scene === 'start');
  assert.ok(o.messages.some((m) => m.type === 'effect' && m.effect.type === 'stream' && m.effect.on));
  o.ws.close();
});

test('live katkeaa: kello seis, jatkuu itse, ja asetusten tallennus ei hävitä mitään', async () => {
  const o = socket(pomo.keys.overlay), c = panel(pomoCookie);
  await o.until(() => o.state()); await c.until(() => c.state());
  const live = (is_live: boolean) => webhook('livestream.status.updated', { ...B, is_live, title: 'x', started_at: new Date().toISOString(), ended_at: null });
  await live(true);
  c.ws.send(JSON.stringify({ type: 'command', text: '!subathon start' }));
  c.ws.send(JSON.stringify({ type: 'command', text: '!poll Minne? | Tori | Satama' }));
  await o.until(() => o.state().subathon?.endsAt && o.state().slot);
  await live(false);
  await o.until(() => o.state().subathon.offline);
  const left = o.state().subathon.pausedLeftMs;
  assert.equal((await post('/api/me/config', { theme: 'peli' }, { cookie: pomoCookie, origin: BASE })).status, 200);
  await o.until(() => o.state().theme === 'peli');
  assert.equal(o.state().subathon.pausedLeftMs, left);
  assert.ok(o.state().slot, 'polli jatkuu');
  // Testinappi toimii vain striimaajan avaimella.
  const alerts = () => o.messages.filter((m) => m.type === 'effect' && m.effect.alert?.name === 'Testi').length;
  o.ws.send(JSON.stringify({ type: 'test', name: 'raid' }));
  c.ws.send(JSON.stringify({ type: 'test', name: 'follow' }));
  await o.until(() => alerts());
  assert.equal(alerts(), 1);
  await live(true);
  await o.until(() => o.state().subathon.endsAt && !o.state().subathon.offline);
  c.ws.send(JSON.stringify({ type: 'command', text: '!subathon off' }));
  await o.until(() => !o.state().subathon);
  o.ws.close(); c.ws.close();
});

test('puhelin: OwnTracks-salasana, yksityisyysalue, paikka ja sää', async () => {
  const basic = { authorization: `Basic ${btoa(`kick:${pomo.keys.sensor}`)}` };
  const at = (lat: number, lon: number) => ({ _type: 'location', lat, lon, batt: 77, bs: 1, tst: Math.floor(Date.now() / 1000) });
  for (const key of [pomo.keys.overlay, '101.x', '']) assert.equal((await post('/api/location', at(61.5, 23.8), { authorization: `Bearer ${key}` })).status, 401);
  const o = socket(pomo.keys.overlay);
  await o.until(() => o.state());
  assert.equal((await post('/api/location', at(60.2, 24.9), basic)).status, 200);
  await o.until(() => o.state().info.battery?.percent === 77);
  await o.until(() => o.state().info.place && o.state().info.weather); // näkyvät, vaikka kartta on piilossa
  assert.ok(!JSON.stringify(o.messages).includes('60.2'), 'koti ei näy');
  await post('/api/location', at(61.4978, 23.761), basic);
  await o.until(() => o.state().info.place === 'Tampere, Suomi' && o.state().info.weather);
  assert.ok(seen.filter((s) => s.url.includes('nominatim')).every((s) => /lat=\d+\.\d\d&lon=\d+\.\d\d&/.test(s.url)), 'vain kilometrin tarkkuus');
  assert.ok(!/"(lat|lon)"/.test(JSON.stringify(o.messages.filter((m) => m.type === 'state'))));
  o.ws.close();
});

test('kello: askeleet ja syke perille kellon avaimella, muilla avaimilla ei', async () => {
  const o = socket(pomo.keys.overlay);
  await o.until(() => o.state());
  for (const key of [pomo.keys.overlay, pomo.keys.bot]) assert.equal((await post('/api/health', { steps: 5 }, { authorization: `Bearer ${key}` })).status, 401);
  assert.equal((await post('/api/health', { heartRate: 92, steps: 1234 }, { authorization: `Bearer ${pomo.keys.sensor}` })).status, 200);
  await o.until(() => o.state().health.heartRate === 92 && o.state().health.steps === 1234);
  o.ws.close();
});

test('WebSocket: vieras sivu, väärä avain ja toisen kanavan avain eivät pääse sisään', async () => {
  assert.equal(await socket(pomo.keys.overlay, 'https://evil.example').closed, 403);
  assert.equal(await socket(`101.${'x'.repeat(43)}`).closed, 4001);
  const kaveri = await me((await login('kaveri')).cookie);
  for (const key of [kaveri.keys.overlay, kaveri.keys.sensor]) assert.equal(await socket(key, BASE, '101').closed, 4001);
  assert.equal(await socket('303.x').closed, 403, 'kirjautumaton kanava');
  const k = socket(kaveri.keys.overlay);
  await k.until(() => k.state());
  assert.deepEqual(k.state().feed, [], 'toisen kanavan tapahtumat eivät näy');
  k.ws.close();
  const s = socket(pomo.keys.sensor);
  await s.until(() => s.messages.length);
  s.send({ type: 'command', text: '!addgoal murto' });
  await new Promise((r) => setTimeout(r, 800));
  assert.deepEqual(s.messages.map((m) => m.type), ['hello']);
  s.ws.close();
});

test('mikin mykistys: OBS:n vastaus overlaylta striimaajalle, muilla ei oikeutta', async () => {
  const c = panel(pomoCookie), o = socket(pomo.keys.overlay), s = socket(pomo.keys.sensor);
  const mic = () => c.messages.filter((m) => m.type === 'dash').at(-1)?.dash.mic;
  await c.until(() => mic()); await o.until(() => o.state()); await s.until(() => s.messages.length);
  assert.equal(mic().link, 'none');
  o.send({ type: 'command', text: '!mute' }); s.send({ type: 'mic', ok: true, muted: true });
  c.send({ type: 'command', text: '!mute' });
  await o.until(() => o.state().micMuted);
  assert.equal(mic().link, 'none', 'anturi ei voi väittää mikin olevan mykkä');
  o.send({ type: 'mic', ok: true, muted: true, scene: 'live' });
  await c.until(() => mic().muted === true && mic().link === 'ok' && mic().manual);
  assert.ok(!o.messages.some((m) => m.type === 'dash'));
  const fixes = () => o.messages.filter((m) => m.type === 'effect' && m.effect.type === 'fix').length;
  c.send({ type: 'command', text: '!fix' }); await o.until(() => fixes() === 1);
  o.ws.close(); await c.until(() => mic().link === 'none');
  c.send({ type: 'command', text: '!unmute' }); c.ws.close(); s.ws.close();
  for (const [p, want] of [['/overlay', true], ['/', false], ['/panel', false]] as const) assert.equal((await get(p, pomoCookie)).headers.get('content-security-policy')!.includes('4455'), want, p);
});

test('KickBot-silta: vain oma avain kelpaa, ja sillä saa vain pollin ja raidin', async () => {
  const c = panel(pomoCookie), o = socket(pomo.keys.overlay);
  await c.until(() => c.state()); await o.until(() => o.state());
  const bot = (body: object, key = pomo.keys.bot) => fetch(`${BASE}/api/kickbot`, { method: 'POST', body: JSON.stringify(body), headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', origin: 'null' } });
  const poll = { type: 'poll', id: 'p1', at: Date.now(), title: 'Minne?', remaining: 60, duration: 60, show: 10, options: [{ label: 'Tori', votes: 3 }, { label: 'Satama', votes: 1 }] };
  for (const key of [pomo.keys.overlay, pomo.keys.sensor, `101.${'x'.repeat(43)}`, `202.${pomo.keys.bot.split('.')[1]}`, 'x', '']) assert.equal((await bot(poll, key)).status, 401, 'väärä avain');
  assert.equal((await bot({ type: 'command', id: 'x', at: Date.now(), text: '!stop' })).status, 400);
  assert.equal((await bot({ ...poll, title: 'x'.repeat(11_000) })).status, 413);
  assert.notEqual(o.state().slot?.kick, true);
  const pre = await fetch(`${BASE}/api/kickbot`, { method: 'OPTIONS', headers: { origin: 'null', 'access-control-request-method': 'POST' } });
  assert.deepEqual([pre.status, pre.headers.get('access-control-allow-origin'), pre.headers.get('access-control-allow-headers')], [204, '*', 'authorization, content-type']);
  const ok = await bot(poll);
  assert.deepEqual([ok.status, ok.headers.get('access-control-allow-origin')], [200, '*']);
  await o.until(() => o.state().slot?.kick && o.state().slot.options[0].percent === 75);
  await c.until(() => c.messages.filter((m) => m.type === 'dash').at(-1)?.dash.botAt);
  await bot({ type: 'raid', id: 'r1', at: Date.now(), name: 'Kaveri', viewers: 12 });
  await o.until(() => o.messages.some((m) => m.type === 'effect' && m.effect.alert?.kind === 'raid'));
  // Muihin osoitteisiin vieras sivu ei saa CORS-lupaa, eikä avain avaa yhteyttä tai sijaintia.
  for (const p of ['/api/me', '/api/location', '/overlay']) assert.equal((await fetch(BASE + p, { headers: { origin: 'null' } })).headers.get('access-control-allow-origin'), null, p);
  assert.equal(await socket(pomo.keys.bot).closed, 4001);
  assert.equal((await post('/api/location', {}, { authorization: `Bearer ${pomo.keys.bot}` })).status, 401);
  assert.equal((await get('/kickbot-silta.zip')).status, 200);
  o.ws.close(); c.ws.close();
});

test('avainten vaihto katkaisee vanhat yhteydet heti', async () => {
  const other = (await login('pomo')).cookie;
  const o = socket(pomo.keys.overlay), s = socket(pomo.keys.sensor);
  await o.until(() => o.state()); await s.until(() => s.messages.length);
  const xp = o.state().xp.total;
  const fresh: any = await (await post('/api/me/rotate', {}, { cookie: pomoCookie, origin: BASE })).json();
  assert.equal(await o.closed, 4001); assert.equal(await s.closed, 4001);
  assert.equal(await panel(other).closed, 403);
  assert.equal((await post('/api/kickbot', { type: 'hello', id: 'h', at: Date.now() }, { authorization: `Bearer ${pomo.keys.bot}` })).status, 401);
  assert.equal((await me(other)).state, 'out', 'muut laitteet kirjautuivat ulos');
  const again = socket(fresh.keys.overlay);
  await again.until(() => again.state());
  assert.equal(again.state().xp.total, xp, 'tila säilyi');
  again.ws.close();
  await post('/api/me/logout', {}, { cookie: pomoCookie, origin: BASE });
  assert.equal((await me(pomoCookie)).state, 'out');
});

test('chattiin kirjoitetaan vain striimaajan omalla luvalla, eikä avain näy missään', async () => {
  const cookie = (await login('kaveri')).cookie, before = await me(cookie);
  assert.equal(before.chat, false);
  const revoked = () => seen.filter((s) => s.url.endsWith('/oauth/revoke')).length;
  const p = panel(cookie), o = socket(before.keys.overlay);
  const reply = () => p.messages.filter((m) => m.type === 'reply').at(-1)?.text ?? '';
  const chats = () => seen.filter((s) => s.url.endsWith('/public/v1/chat')).map((s) => JSON.parse(s.body));
  await p.until(() => p.messages.some((m) => m.type === 'dash'));
  assert.equal(p.messages.find((m) => m.type === 'dash').dash.chatWrite, false);
  p.send({ type: 'say', text: 'moi' }); await p.until(() => reply().startsWith('EI LÄHETETTY: anna ensin lupa'));
  assert.equal(chats().length, 0);

  noChat = true; assert.equal((await login('kaveri', '?chat=1')).location, '/?virhe=chat'); noChat = false;
  const n0 = revoked(), ok = await login('kaveri', '?chat=1');
  assert.equal(ok.location, '/?ok=chat'); assert.equal(revoked(), n0, 'annettu lupa säilyy');
  const now = await me(ok.cookie);
  assert.equal(now.chat, true); assert.ok(!JSON.stringify(now).includes('UUSINTA'));

  // Vanhentunut avain uusitaan kerran, vaikka viestejä tulee monta yhtä aikaa.
  for (const text of ['moi\n kaikki', 'toinen']) p.send({ type: 'say', text });
  await p.until(() => p.messages.filter((m) => m.text === 'Lähetetty chattiin').length === 2);
  assert.deepEqual(chats().slice(-2), [{ broadcaster_user_id: 202, content: 'moi kaikki', type: 'user' }, { broadcaster_user_id: 202, content: 'toinen', type: 'user' }]);
  assert.equal(seen.filter((s) => s.body.includes('grant_type=refresh_token')).length, 1);
  const count = chats().length;
  p.send({ type: 'command', text: '!tasks' }); await p.until(() => reply().startsWith('Tehtäviä ei ole'));
  assert.equal(chats().length, count, 'oma komento ei mene chattiin');
  p.send({ type: 'command', text: '!clip' }); await p.until(() => chats().length === count + 1);
  // Overlayn avaimella ei voi kirjoittaa.
  o.send({ type: 'say', text: 'huijaus' }); await new Promise((r) => setTimeout(r, 400)); assert.equal(chats().length, count + 1);
  assert.ok(![...p.messages, ...o.messages].some((m) => /UUSINTA|TUORE/.test(JSON.stringify(m))) && !/UUSINTA|TUORE/.test(log));

  assert.equal((await post('/api/me/nochat', {}, { cookie: ok.cookie, origin: 'https://evil.example' })).status, 403);
  assert.equal(((await (await post('/api/me/nochat', {}, { cookie: ok.cookie, origin: BASE })).json()) as any).chat, false);
  p.send({ type: 'say', text: 'vielä' }); await p.until(() => reply().startsWith('EI LÄHETETTY: anna ensin lupa')); assert.equal(chats().length, count + 1);
  p.ws.close(); o.ws.close();
});

test('keräyksen voi lopettaa näkymästä, ja puhelin saa siitä tiedon', async () => {
  const cookie = (await login('kaveri')).cookie, k = (await me(cookie)).keys, auth = { authorization: `Bearer ${k.sensor}` };
  const p = panel(cookie), o = socket(k.overlay), dash = () => p.messages.filter((m) => m.type === 'dash').at(-1)?.dash;
  const phone = async (body: object) => (await post('/api/location', body, auth)).headers.get('x-striimileiska');
  await p.until(() => dash());
  assert.equal(await phone({ battery: 70 }), null); await o.until(() => o.state()?.info.battery);
  o.send({ type: 'collect', on: false }); await new Promise((r) => setTimeout(r, 300)); assert.equal(dash().collecting, true, 'overlayn avain ei lopeta');
  p.send({ type: 'collect', on: false }); await o.until(() => o.state().info.battery === null);
  assert.equal(await phone({ battery: 71 }), 'stop');
  assert.equal((await post('/api/health', { heartRate: 90 }, auth)).headers.get('x-striimileiska'), 'stop');
  assert.equal(o.state().info.battery, null);
  assert.equal(await phone({ battery: 72, start: true }), null, 'Aloita-nappi jatkaa');
  await o.until(() => o.state().info.battery?.percent === 72);
  p.ws.close(); o.ws.close();
});

test('striimaajan näkymä: vain kanavan omistajan kirjautuminen kelpaa', async () => {
  const mine = await login('pomo'), friend = await login('kaveri'), keys = (await me(mine.cookie)).keys;
  assert.ok(!('control' in keys), 'ohjausavainta ei ole');
  // Kirjautumaton ohjataan Kickiin, myös jos hänellä on avaimia tai väärennetty eväste.
  for (const path of ['/panel', '/panel.html', `/panel?key=${keys.overlay}`]) for (const cookie of ['', `__Host-leiska=101.${'x'.repeat(43)}`, `__Host-leiska=${keys.sensor}`]) {
    const r = await get(path, cookie);
    assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/auth/login?to=panel');
  }
  assert.equal((await login('vieras', '?to=panel')).location, '/?virhe=kanava', 'satunnainen Kick-tili ei pääse');
  const ok = await login('pomo', '?to=panel');
  assert.equal(ok.location, '/panel'); assert.equal((await get('/panel', ok.cookie)).status, 200);

  // Yhteys ilman kirjautumista, vieraalta sivulta tai itse keksityllä otsakkeella.
  assert.equal(await panel('').closed, 403);
  assert.equal(await panel(mine.cookie, 'https://evil.example').closed, 403);
  assert.equal(await panel(mine.cookie.replace('101.', '202.')).closed, 403);
  assert.equal(await socket('x', BASE, '101', { 'x-session': mine.cookie.split('.')[1]! }).closed, 4001, 'otsake ei mene läpi');
  // Toinen sallittu kanava ohjaa vain omaansa.
  const a = panel(mine.cookie), b = panel(friend.cookie);
  await a.until(() => a.state()); await b.until(() => b.state());
  b.send({ type: 'command', text: '!addgoal kaverin oma' }); await b.until(() => b.state() && b.messages.some((m) => m.type === 'dash' && m.dash.missions.some((x: any) => x.text === 'kaverin oma')));
  assert.ok(!a.messages.some((m) => JSON.stringify(m).includes('kaverin oma')));
  b.ws.close();
  // Uloskirjautuminen sulkee avoimen näkymän, eikä vanha eväste enää kelpaa.
  await post('/api/me/logout', {}, { cookie: mine.cookie, origin: BASE });
  assert.equal(await a.closed, 4000); assert.equal(await panel(mine.cookie).closed, 403);
});

test('Android-sovellus liitetään vain kirjautuneena, ja osoite kelpaa kerran', async () => {
  const { cookie } = await login('pomo');
  assert.equal((await post('/api/me/app', {}, { origin: BASE })).status, 401);
  assert.equal((await post('/api/me/app', {}, { cookie, origin: 'https://evil.example' })).status, 403);
  const link = async () => ((await (await post('/api/me/app', {}, { cookie, origin: BASE })).json()) as { link: string }).link;
  const code = (l: string) => /^http:[^#]+\/app#key=101\.[\w-]{43}&control=(101\.[\w-]{43})$/.exec(l)![1]!;
  const redeem = (key: string) => post('/api/app/link', {}, { authorization: `Bearer ${key}` });
  const old = code(await link()), fresh = code(await link());
  for (const bad of ['', `101.${'x'.repeat(43)}`, old, fresh.replace('101.', '202.')]) assert.equal((await redeem(bad)).status, 401);
  const r = await redeem(fresh);
  const app = `__Host-leiska=${((await r.json()) as { session: string }).session}`;
  assert.equal((await redeem(fresh)).status, 401, 'toinen puhelin ei saa samalla osoitteella mitään');
  assert.equal(await panel(`__Host-leiska=${fresh}`).closed, 403, 'koodi ei ole kirjautuminen');
  assert.equal((await get('/panel', app)).status, 200);
  for (let i = 0; i < 12; i++) await login('pomo');
  const p = panel(app); await p.until(() => p.state());
  // Avainten vaihto irrottaa myös puhelimen.
  const last = (await login('pomo')).cookie;
  await post('/api/me/rotate', {}, { cookie: last, origin: BASE });
  assert.equal(await p.closed, 4001); assert.equal(await panel(app).closed, 403);
});

test('kääntyminen menee overlayhin heti, ja piilotus nollaa sen', async () => {
  const { cookie } = await login('kaveri'), k = (await me(cookie)).keys, auth = { authorization: `Bearer ${k.sensor}` };
  await post('/api/me/config', { map: { delaySeconds: 0, startZoneM: 0 } }, { cookie, origin: BASE });
  const o = socket(k.overlay), p = panel(cookie), turns = () => o.messages.filter((m) => m.type === 'live').map((m) => m.live.deg);
  await o.until(() => o.state()); await p.until(() => p.state());
  const at = { lat: 61.5, lon: 23.8 };
  await post('/api/location', { ...at, dir: 10 }, auth); p.send({ type: 'showmap' });
  await post('/api/location', { ...at, dir: 20 }, auth); await o.until(() => turns().at(-1) === 20);
  const sent = Date.now(); await post('/api/location', { dir: 200, kmh: 6 }, auth); await o.until(() => turns().at(-1) === 200);
  assert.ok(Date.now() - sent < 400);
  assert.equal(o.messages.filter((m) => m.type === 'live').at(-1)!.live.kmh, 6);
  assert.ok(!p.messages.some((m) => m.type === 'live'));
  p.send({ type: 'command', text: '!map hide' }); await o.until(() => turns().at(-1) === null && o.state().heading === 0);
  o.send({ type: 'ping' }); await o.until(() => o.messages.some((m) => m.type === 'pong'));
  o.ws.close(); p.ws.close();
});

test('sovelluksen Lopeta tyhjentää ruudun heti, eikä vanha lopetus pysäytä uutta aloitusta', async () => {
  const { cookie } = await login('kaveri'), k = (await me(cookie)).keys, auth = { authorization: `Bearer ${k.sensor}` };
  const o = socket(k.overlay), phone = (body: object) => post('/api/location', body, auth);
  await o.until(() => o.state());
  await phone({ battery: 60, run: 1000, start: true }); await post('/api/health', { heartRate: 99 }, auth);
  await o.until(() => o.state().info.battery?.percent === 60 && o.state().health.heartRate === 99);
  await phone({ stop: true, run: 1000 }); await o.until(() => o.state().info.battery === null && o.state().health.heartRate === null);
  await post('/api/health', { heartRate: 101 }, auth); await phone({ battery: 61, run: 1000 });
  await new Promise((r) => setTimeout(r, 700)); assert.equal(o.state().health.heartRate, null); assert.equal(o.state().info.battery, null);
  await phone({ battery: 62, run: 2000, start: true }); await phone({ stop: true, run: 1000 });
  await o.until(() => o.state().info.battery?.percent === 62); await new Promise((r) => setTimeout(r, 700)); assert.equal(o.state().info.battery.percent, 62);
  o.ws.close();
});

test('oma ääni: vain striimaaja lisää, vain overlayn avain hakee', async () => {
  const { cookie } = await login('kaveri'), k = (await me(cookie)).keys;
  const wav = (v: number) => encodeWav([new Float32Array(441_000).fill(v), new Float32Array(441_000)]);
  const add = (body: Uint8Array, headers: Record<string, string>) => fetch(`${BASE}/api/sound`, { method: 'POST', body: new Uint8Array(body), headers: { 'content-type': 'audio/wav', origin: BASE, ...headers } });
  assert.equal((await add(wav(0.1), {})).status, 401);
  assert.equal((await add(wav(0.1), { cookie, origin: 'https://evil.example' })).status, 403);
  assert.equal((await add(wav(0.1), { cookie: cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')) })).status, 401);
  assert.equal((await add(new TextEncoder().encode(`<script>${'x'.repeat(99)}`), { cookie })).status, 400);
  assert.equal((await add(new Uint8Array(2_000_000), { cookie })).status, 413);
  const r = await add(wav(0.1), { cookie }); assert.equal(r.status, 200);
  const { id } = (await r.json()) as { id: string };
  const fetchSound = (key: string) => fetch(`${BASE}/api/sound/${id}`, { headers: { authorization: `Bearer ${key}` } });
  assert.equal((await fetchSound(k.sensor)).status, 404); assert.equal((await fetchSound(pomo.keys.overlay)).status, 404, 'toisen kanavan avain');
  const got = await fetchSound(k.overlay);
  assert.deepEqual([got.status, got.headers.get('content-type'), got.headers.get('x-content-type-options')], [200, 'audio/wav', 'nosniff']);
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), wav(0.1));
  assert.deepEqual(await (await post('/api/me/config', { sounds: { sub: `oma:${id}` } }, { cookie, origin: BASE })).json(), { errors: [] });
  // Käytössä oleva ääni säilyy, vaikka uusia ladataan paljon. Vanhimmat käyttämättömät poistuvat.
  const ids: string[] = [];
  for (let i = 1; i <= 9; i++) ids.push(((await (await add(wav(i / 20 + 0.2), { cookie })).json()) as { id: string }).id);
  assert.equal((await fetchSound(k.overlay)).status, 200);
  const old = await fetch(`${BASE}/api/sound/${ids[0]}`, { headers: { authorization: `Bearer ${k.overlay}` } }); assert.equal(old.status, 404);
});
