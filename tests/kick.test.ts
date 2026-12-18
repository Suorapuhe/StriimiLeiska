import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { parsePhone } from '../src/core/location';
import { sensorKey } from '../src/hub/security';
import { Kick } from '../src/kick/client';
import { GiftGate } from '../src/kick/gifts';
import { parseKick } from '../src/kick/events';
import { Surroundings } from '../src/services/surroundings';

const rsa = () => { const k = generateKeyPairSync('rsa', { modulusLength: 2048 }); return { priv: k.privateKey, pem: k.publicKey.export({ type: 'spki', format: 'pem' }) as string }; };
const signed = (priv: ReturnType<typeof rsa>['priv'], id: string, timestamp: string, body: string) => ({ id, timestamp, signature: sign('sha256', Buffer.from(`${id}.${timestamp}.${body}`), priv).toString('base64') });
const NOW = Date.parse('2026-01-01T12:00:00Z'), AT = '2026-01-01T11:59:58Z';

test('webhook: vain Kickin allekirjoittama, tuore ja muuttamaton viesti kelpaa', async () => {
  const kick = rsa(), thief = rsa();
  const k = new Kick('id', 'secret', async () => Response.json({ data: { public_key: kick.pem } }));
  const good = signed(kick.priv, 'A1', AT, '{"a":1}');
  assert.equal(await k.verify(good, '{"a":1}', NOW), true);
  assert.equal(await k.verify(good, '{"a":2}', NOW), false, 'muutettu sisältö');
  assert.equal(await k.verify({ ...good, id: 'A2' }, '{"a":1}', NOW), false, 'vaihdettu tunniste');
  assert.equal(await k.verify({ ...good, timestamp: '2026-01-01T11:59:59Z' }, '{"a":1}', NOW), false, 'vaihdettu aika');
  assert.equal(await k.verify(good, '{"a":1}', NOW + 11 * 60_000), false, 'vanha viesti uudelleen');
  assert.equal(await k.verify(signed(thief.priv, 'A1', AT, '{}'), '{}', NOW), false, 'väärä avain');
  for (const bad of [{ ...good, signature: null }, { ...good, signature: '%%%' }, { ...good, timestamp: 'x' }, { ...good, id: '' }]) assert.equal(await k.verify(bad, '{"a":1}', NOW), false);
});

test('webhook: Kickin avaimen vaihto toimii, ja väärennökset eivät aiheuta hakutulvaa', async () => {
  const old = rsa(), fresh = rsa();
  let pem = old.pem, fetched = 0;
  const k = new Kick('id', 'secret', async () => { fetched++; return Response.json({ data: { public_key: pem } }); });
  assert.equal(await k.verify(signed(old.priv, 'A', AT, '{}'), '{}', NOW), true);
  pem = fresh.pem;
  assert.equal(await k.verify(signed(fresh.priv, 'B', AT, '{}'), '{}', NOW + 61_000), true);
  for (let i = 0; i < 20; i++) await k.verify(signed(old.priv, 'C', AT, '{}'), '{}', NOW + 62_000);
  assert.equal(fetched, 2);
});

test('kirjautuminen: salaisuus ei mene selaimeen ja käyttäjän avain mitätöidään', async () => {
  const calls: { url: string; body: string }[] = [];
  const k = new Kick('id', 'SALAISUUS', async (url, init) => {
    calls.push({ url, body: String(init?.body ?? '') });
    if (url.endsWith('/oauth/token')) return Response.json({ access_token: 'T' });
    if (url.endsWith('/users')) return Response.json({ data: [{ user_id: 5, name: 'Testaaja' }] });
    return new Response('');
  });
  const url = new URL(await k.authorizeUrl('https://x.test/auth/callback', 'tila', 'varmiste'));
  assert.ok(!url.href.includes('SALAISUUS') && !url.href.includes('varmiste'));
  assert.equal(url.searchParams.get('scope'), 'user:read');
  assert.deepEqual(await k.identify('koodi', 'varmiste', 'https://x.test/auth/callback'), { id: 5, name: 'Testaaja' });
  assert.match(calls.at(-1)!.url, /\/oauth\/revoke$/);
});

const who = (user_id: number, username: string, badges: object[] = []) => ({ user_id, username, identity: { badges } });
test('Kickin tapahtumat muuntuvat, ja rooli tulee tunnisteesta eikä nimestä', () => {
  const chat = (sender: object) => parseKick('chat.message.sent', 'M', { broadcaster: who(1, 'Pomo'), sender, content: 'hei [emote:37226:KEKW]' })!.event as { text: string; user: { role: string } };
  assert.equal(chat(who(1, 'Pomo')).user.role, 'owner');
  assert.equal(chat(who(2, 'Pomo')).user.role, 'viewer');
  assert.equal(chat(who(2, 'x', [{ type: 'moderator', text: 'Moderator' }])).user.role, 'mod');
  assert.equal(chat(who(2, 'x', [{ type: 'subscriber', text: 'Moderator' }])).user.role, 'viewer');
  assert.equal(chat(who(2, 'x')).text, 'hei KEKW');
  const b = { broadcaster: who(1, 'Pomo') };
  assert.deepEqual(parseKick('channel.subscription.renewal', 'S', { ...b, subscriber: who(3, 'Aino'), duration: 7 })!.event, { id: 'S', source: 'kick', type: 'sub', name: 'Aino', months: 7 });
  const gift = parseKick('channel.subscription.gifts', 'G', { ...b, gifter: { is_anonymous: true, username: null }, giftees: [who(4, 'a'), who(5, 'b')] })!;
  assert.deepEqual(gift.event, { id: 'G', source: 'kick', type: 'gift', name: 'Anonyymi', count: 2 });
  assert.deepEqual(gift.giftees, [4, 5]);
  assert.deepEqual(parseKick('kicks.gifted', 'K', { ...b, sender: who(6, 'c'), gift: { amount: 500 } })!.event, { id: 'K', source: 'kick', type: 'kicks', name: 'c', amount: 500 });
  for (const raw of [null, [], 'x', {}, { broadcaster: { user_id: '1' } }, { ...b, sender: who(6, 'c'), gift: { amount: -5 } }]) assert.equal(parseKick('kicks.gifted', 'K', raw), null);
  assert.equal(parseKick('tuntematon', 'K', b), null);
});

test('puhelin: oma sivu ja OwnTracks kelpaavat, vanhat ja epätarkat eivät', () => {
  assert.deepEqual(parsePhone({ lat: 60, lon: 24, battery: 55, charging: true }, NOW), { lat: 60, lon: 24, battery: 55, charging: true });
  assert.deepEqual(parsePhone({ _type: 'location', lat: 60, lon: 24, batt: 40, bs: 1, tst: NOW / 1000, acc: 10 }, NOW), { lat: 60, lon: 24, battery: 40, charging: false });
  for (const b of [null, 'x', { lat: '60', lon: 24 }, { lat: 91, lon: 0 }, { lat: NaN, lon: 0 }, { _type: 'waypoint', lat: 60, lon: 24 },
    { _type: 'location', lat: 60, lon: 24, tst: NOW / 1000 - 600 }, { lat: 60, lon: 24, acc: 3000 }]) assert.equal(parsePhone(b, NOW), null);
  assert.equal(sensorKey('Bearer abc'), 'abc');
  assert.equal(sensorKey(`Basic ${btoa('kick:5.abc')}`), '5.abc');
  for (const a of [undefined, '', 'Bearer', 'Basic %%%', 'Digest x']) assert.equal(sensorKey(a), undefined);
});

test('sää ja paikka: palveluille lähtee vain karkea sijainti, ja toisen katko ei estä toista', async () => {
  const urls: string[] = [], events: object[] = [];
  let down = false;
  const s = new Surroundings(async (url) => {
    urls.push(url);
    if (url.includes('nominatim')) return down ? new Response('', { status: 500 }) : Response.json({ address: { city: 'Helsinki', country: 'Suomi' } });
    return Response.json({ timezone: 'Europe/Helsinki', current: { temperature_2m: -3.2, weather_code: 73 } });
  }, (e) => events.push(e), 'testi');
  await s.tick(null, 0); assert.equal(urls.length, 0);
  await s.tick([24.94921, 60.18423], 0);
  assert.ok(urls.every((u) => u.includes('=60.18&') && u.includes('=24.95&')), urls.join());
  assert.deepEqual(events, [{ type: 'place', city: 'Helsinki', country: 'Suomi', tz: 'Europe/Helsinki' }, { type: 'weather', tempC: -3.2, text: 'lumisadetta' }]);
  await s.tick([24.94921, 60.18423], 5 * 60_000); assert.equal(urls.length, 2, 'ei turhia pyyntöjä');
  down = true; await s.tick([24.94921, 60.18423], 20 * 60_000); assert.equal(events.length, 3);
  down = false; await s.tick([24.94921, 60.18423], 21 * 60_000); assert.equal(events.length, 3, 'ei heti');
  await s.tick([24.94921, 60.18423], 23 * 60_000); assert.equal(events.length, 5, 'katkon jälkeen yritetään pian uudelleen');
});

test('lahjasubit: yksi ilmoitus lahjoittajasta, eikä saajia ilmoiteta', () => {
  const b = { broadcaster: who(1, 'Pomo') };
  const sub = (id: number) => parseKick('channel.subscription.new', `S${id}`, { ...b, subscriber: who(id, `s${id}`), duration: 1 })!;
  const gift = (id: string, ...g: number[]) => parseKick('channel.subscription.gifts', id, { ...b, gifter: who(3, 'Mikko'), giftees: g.map((n) => who(n, `s${n}`)) })!;
  const gate = new GiftGate();
  // Saaja 10 ennen lahjaa, 11 sen jälkeen, ja lahja kahdessa osassa. 99 on oikea uusi subi.
  for (const k of [sub(10), sub(99), gift('G1', 10, 11), sub(11), gift('G2', 12)]) assert.equal(gate.hold(k, 0), true);
  assert.deepEqual(gate.due(2000), []);
  assert.deepEqual(gate.due(3000).map((k) => k.event).map((e) => e.type === 'gift' && [e.name, e.count]), [['Mikko', 3]]);
  assert.equal(gate.hold(sub(12), 4000), true);
  assert.deepEqual(gate.due(60_000).map((k) => k.subscriber), [99]);
  assert.equal(gate.next(60_000), null);
  const renewal = parseKick('channel.subscription.renewal', 'R', { ...b, subscriber: who(7, 'Aino'), duration: 3 })!;
  assert.equal(gate.hold(renewal, 0), false, 'jatkuva subi näkyy heti');
  assert.equal(gate.hold(parseKick('channel.followed', 'F', { ...b, follower: who(5, 'x') })!, 0), false);
});

test('paikka ja sää varapalveluista, kun ensimmäiset torjuvat pyynnön', async () => {
  const events: object[] = [], urls: string[] = [];
  const s = new Surroundings(async (url) => {
    urls.push(url);
    if (url.includes('photon')) return Response.json({ features: [{ properties: { type: 'street', name: 'Testitie', city: 'Petäjävesi', country: 'Suomi' } }] });
    if (url.includes('met.no')) return Response.json({ properties: { timeseries: [{ data: { instant: { details: { air_temperature: -4 } }, next_1_hours: { summary: { symbol_code: 'lightsnowshowers_night' } } } }] } });
    return new Response('', { status: 429 });
  }, (e) => events.push(e), 'testi');
  await s.tick([25.39876, 62.29654], 0);
  assert.deepEqual(events, [{ type: 'place', city: 'Petäjävesi', country: 'Suomi', tz: null }, { type: 'weather', tempC: -4, text: 'lumikuuroja' }]);
  assert.ok(urls.length === 4 && urls.every((u) => u.includes('=62.30&') && /lon=25\.40(&|$)/.test(u) || u.includes('longitude=25.40&')), 'varapalvelutkin saavat vain karkean paikan');
});
