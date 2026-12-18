import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { parseKickbot } from '../src/kick/kickbot';
import { setup } from './helpers';

const T = 1_800_000_000_000;
let n = 0;
const poll = (votes: number[], o: object = {}) => ({ type: 'poll', id: `p${n++}`, at: T, title: 'Minne?', remaining: 60, duration: 60, show: 10, options: votes.map((v, i) => ({ label: `V${i}`, votes: v })), ...o });

function hub() {
  const s = setup();
  return { ...s, send(body: object, now = T) {
    const r = parseKickbot(body, now);
    assert.ok('event' in r, JSON.stringify(r));
    if (r.event) s.engine.handle(r.event, now);
    s.engine.tick(now);
    return s.engine.publicState(now).slot;
  } };
}

test('KickBot: rikkinäinen, liian suuri tai vanha viesti ei mene läpi', () => {
  for (const bad of [null, 5, [], {}, { type: 'chat', id: 'a', at: T, text: '!stop' }, poll([1]), poll(Array(9).fill(1)), poll([-1, 2]), poll([1.5, 2]), poll([1, 2], { id: '' }), poll([1, 2], { at: 'nyt' }),
    poll([1, 2], { title: 'x'.repeat(501) }), { type: 'raid', id: 'a', at: T, name: 'A', viewers: 'monta' }, poll([1, 2], { at: T - 6 * 60_000 }), poll([1, 2], { at: T + 6 * 60_000 })]) {
    assert.ok('error' in parseKickbot(bad, T), JSON.stringify(bad)?.slice(0, 80));
  }
  assert.deepEqual(parseKickbot({ type: 'hello', id: 'a', at: T }, T), { event: null });
});

test('Kickin polli: äänet päivittyvät, vanha viesti ei kumoa uutta, tulos näkyy ja katoaa', () => {
  const h = hub();
  assert.deepEqual(h.send(poll([0, 0]))!.options.map((o) => o.percent), [0, 0]);
  let s = h.send(poll([3, 1], { at: T + 5000, remaining: 55 }), T + 5000)!;
  assert.deepEqual([s.kick, s.status, s.endsAt, s.options.map((o) => o.percent)], [true, 'Äänestä Kickissä', T + 60_000, [75, 25]]);
  s = h.send(poll([1, 0], { at: T + 2000 }), T + 5100)!;
  assert.deepEqual(s.options.map((o) => o.percent), [75, 25], 'myöhässä tullut vanha viesti');
  // Viestit katkeavat: aika loppuu silti.
  h.engine.tick(T + 60_000);
  s = h.engine.publicState(T + 60_000).slot!;
  assert.deepEqual([s.status, s.endsAt, s.options.map((o) => o.winner)], ['Tulos', null, [true, false]]);
  // Viimeiset äänet ehtivät vielä tulokseen, ja poistoviesti ei vie tulosta kesken.
  s = h.send(poll([3, 9], { at: T + 60_500, remaining: 0 }), T + 60_500)!;
  assert.deepEqual(s.options.map((o) => o.winner), [false, true]);
  assert.ok(h.send({ type: 'pollEnd', id: 'e', at: T + 61_000 }, T + 61_000));
  h.engine.tick(T + 70_100);
  assert.equal(h.engine.publicState(T + 70_100).slot, null);
  assert.equal(h.send(poll([3, 9], { at: T + 71_000, remaining: 0 }), T + 71_000), null, 'päättynyt ei palaa');
  assert.ok(h.send(poll([0, 0], { at: T + 80_000 }), T + 80_000), 'samanniminen uusi polli');
  assert.equal(h.send({ type: 'pollEnd', id: 'e2', at: T + 81_000 }, T + 81_000), null, 'kesken poistettu lähtee heti');
});

test('Kickin polli ja oma polli eivät ole päällekkäin, ja 1/2-äänestys toimii rinnalla', () => {
  const h = hub();
  h.say('m', '!poll A? | x | y', T, 'mod');
  assert.equal(h.engine.publicState(T).slot!.kick, false);
  assert.equal(h.send(poll([1, 2]))!.kick, true);
  assert.match(h.say('m', '!poll A? | x | y', T, 'mod')!, /Kickin oma polli/);
  h.say('m', '!vote', T, 'mod'); h.say('a', '1', T + 1);
  assert.equal(h.engine.publicState(T + 2).vote!.one, 100);
  assert.match(h.say('m', '!poll stop', T, 'mod')!, /pois ruudulta/);
  assert.equal(h.send(poll([2, 2], { at: T + 1000 }), T + 1000), null, 'pysyy poissa, vaikka äänet päivittyvät');
  assert.equal(h.say('m', '!poll A? | x | y', T + 1000, 'mod'), 'Polli alkoi');
});

test('Kickin polli: asetusten tallennus ei katkaise, ja tekstit siivotaan', () => {
  const h = hub(), next = setup();
  h.send(poll([1, 1], { title: `<b>\u202ekoe\n${'x'.repeat(200)}`, options: [{ label: '\u200b', votes: 1 }, { label: '<img onerror=x>', votes: 0 }] }));
  next.engine.takeOver(h.engine);
  const s = next.engine.publicState(T).slot!;
  assert.ok(s.title.startsWith('<b>koe x') && s.title.length <= 120);
  assert.deepEqual(s.options.map((o) => o.name), ['–', '<img onerror=x>']);
});

test('raidi KickBotista: ilmoitus kerran, vaikka widget on auki kahdessa paikassa', () => {
  const h = hub(), raids = () => h.effects.filter((e) => e.type === 'alert' && e.alert.kind === 'raid').length;
  const raid = (id: string, at: number) => h.send({ type: 'raid', id, at, name: 'Kaveri', viewers: 312 }, at);
  raid('a', T); raid('a', T); raid('b', T + 900);
  assert.equal(raids(), 1);
  raid('c', T + 10 * 60_000);
  assert.equal(raids(), 2);
});

test('KickBotin widget: lähettää vain pollin ja raidin, vain annettuun osoitteeseen, eikä mitään esikatselusta', async () => {
  const run = async (env: string, osoite: string, status = 200) => {
    const on: Record<string, (d: unknown) => void> = {}, sent: { url: string; auth: string; body: any }[] = [], box = { hidden: true, textContent: '' };
    vm.runInNewContext(readFileSync('kickbot/script.js', 'utf8'), {
      kb: { env, settings: { osoite }, on: (name: string, f: (d: unknown) => void) => { on[name] = f; } },
      document: { getElementById: () => box }, crypto, console: { log() {} }, setInterval() {}, setTimeout: (f: () => void) => setImmediate(f),
      fetch: async (url: string, o: { headers: { authorization: string }; body: string }) => { sent.push({ url, auth: o.headers.authorization, body: JSON.parse(o.body) }); return { ok: status === 200, status, text: async () => 'virhe' }; },
    });
    const wait = () => new Promise((r) => setTimeout(r, 30));
    await wait();
    on.raid!({ user: { username: 'Kaveri' }, viewers: 5 });
    on.PollUpdateEvent!({ poll: { title: 'A', options: [{ id: 0, label: 'x', votes: 1 }, { id: 1, label: 'y', votes: 2 }], duration: 60, remaining: 50, result_display_duration: 15, has_voted: false } });
    on.PollUpdateEvent!({ poll: null }); on.PollUpdateEvent!({});
    await wait();
    on.PollDeleteEvent!([]);
    await wait();
    assert.deepEqual(Object.keys(on).sort(), ['PollDeleteEvent', 'PollUpdateEvent', 'raid', 'settings'], 'ei kuuntele chattia tai muuta');
    return { sent, box };
  };
  const key = `101.${'k'.repeat(43)}`, good = `https://oma.workers.dev/api/kickbot#${key}`;
  const { sent, box } = await run('obs', good);
  assert.deepEqual(sent.map((s) => s.body.type), ['hello', 'raid', 'poll', 'pollEnd']);
  for (const s of sent) {
    assert.deepEqual([s.url, s.auth], ['https://oma.workers.dev/api/kickbot', `Bearer ${key}`], 'avain ei ole osoitteessa');
    assert.ok('event' in parseKickbot(s.body, Date.now()), JSON.stringify(s.body));
  }
  assert.equal(box.hidden, true, 'striimissä ei näy mitään');
  const p = await run('preview', good);
  assert.deepEqual([p.sent.map((s) => s.body.type), p.box.hidden, p.box.textContent], [['hello'], false, 'Yhteys StriimiLeiskaan toimii']);
  for (const bad of ['', 'http://oma.dev/api/kickbot#' + key, `https://oma.dev/#${key}`, 'javascript:alert(1)']) assert.equal((await run('obs', bad)).sent.length, 0, bad);
  assert.equal((await run('obs', good, 401)).sent.filter((s) => s.body.type === 'raid').length, 1, 'väärää avainta ei yritetä uudelleen');
  assert.equal((await run('obs', good, 500)).sent.filter((s) => s.body.type === 'raid').length, 3, 'palvelimen virhe yritetään uudelleen');
});

test('widgetin index.html viittaa koodiin ja tyyleihin, muuten KickBot jättää ne pois tuonnissa', () => {
  const html = readFileSync(new URL('../kickbot/index.html', import.meta.url), 'utf8');
  assert.match(html, /<link rel="stylesheet" href="style\.css">/); assert.match(html, /<script src="script\.js"><\/script>/);
});
