import { COMMANDS, commandNames } from '../src/core/commands';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseConfig } from '../src/core/config';
import { percents } from '../src/core/polls';
import { setup } from './helpers';

test('katsoja ei voi käyttää moderaattorin komentoja', () => {
  const { engine, say } = setup();
  for (const c of ['!addgoal hakkeri', '!map hide', '!vote', '!subathon start', '!stop', '!brb', '!start']) assert.equal(say('v', c), null);
  assert.deepEqual(engine.missions, []);
  assert.equal(engine.vote, null);
  assert.equal(engine.location.hidden, false);
  assert.equal(engine.subathon.active, false);
  assert.equal(engine.scene, 'live');
});

test('tehtävän numero ei muutu, kun toinen poistetaan', () => {
  const { engine, say } = setup();
  say('m', '!addgoal yksi', 0, 'mod'); say('m', '!addgoal kaksi', 0, 'mod');
  say('m', '!goal1remove', 0, 'mod'); say('m', '!goal2done', 0, 'mod');
  assert.deepEqual(engine.missions, [{ id: 2, text: 'kaksi', done: true }]);
  say('m', '!addgoal uusi', 0, 'mod');
  assert.deepEqual(engine.missions.map((m) => m.id), [1, 2]);
  say('m', '!goal2undo', 0, 'mod');
  assert.equal(engine.missions[1]!.done, false);
});

test('objektin sisäiset nimet eivät ole komentoja', () => {
  const { say } = setup();
  for (const c of ['!constructor', '!__proto__', '!toString']) assert.equal(say('o', c, 0, 'owner'), null);
});

test('1/2: yksi ääni per käyttäjä, viimeisin jää, muut viestit ohitetaan', () => {
  const { engine, say } = setup();
  say('o', '!vote 60', 0, 'owner');
  say('a', '1', 1); say('a', '2', 2); say('b', '1', 3); say('c', '1 joo', 4); say('d', '3', 5); say('e', '1 \u{e0000}', 6);
  assert.deepEqual(engine.vote!.ballot.counts(), [2, 1]);
  say('f', '2', 60_000); // aika loppui
  assert.deepEqual(engine.vote!.ballot.counts(), [2, 1]);
  engine.tick(60_000);
  assert.equal(engine.publicState(60_000).vote!.ended, true);
  engine.tick(70_000);
  assert.equal(engine.publicState(70_000).vote, null);
});

test('sama tunnus kahdesta lähteestä on kaksi eri äänestäjää', () => {
  const { engine, say } = setup();
  say('o', '!vote', 0, 'owner');
  say('7', '1', 1, 'viewer', 'demo'); say('7', '2', 1, 'viewer', 'kick');
  assert.deepEqual(engine.vote!.ballot.counts(), [1, 1]);
});

test('polli kelpaa myös pilkuilla, ja chat-komennon tulos näkyy striimaajalle', () => {
  const { engine, say } = setup(), last = () => engine.dashboard(0).chat.at(-1)!;
  assert.match(say('o', '!poll Minne Satama, Tori', 0, 'owner', 'kick')!, /Polli ei alkanut/);
  assert.match(last().reply!, /Polli ei alkanut/);
  say('x', '!poll Minne? Satama, Tori', 0, 'viewer', 'kick');
  assert.equal(engine.poll, null); assert.equal(last().reply, 'Ei lupaa tähän komentoon');
  say('m', '!mute', 0, 'mod', 'kick'); assert.equal(last().reply, 'Ei lupaa tähän komentoon');
  say('x', '!clip', 0, 'viewer', 'kick'); say('x', '!constructor', 0, 'viewer', 'kick');
  assert.equal(last().reply, undefined); // muiden bottien komennot jäävät rauhaan
  say('m', '!poll Toimiiko? Kyllä, Ei', 0, 'mod', 'kick');
  const slot = engine.publicState(0).slot!;
  assert.equal(slot.title, 'Toimiiko?'); assert.deepEqual(slot.options.map((o) => o.name), ['Kyllä', 'Ei']);
  assert.equal(last().reply, 'Polli alkoi'); assert.ok(!JSON.stringify(engine.publicState(0)).includes('reply'));
});

test('polli ratkeaa ja vapauttaa paikan', () => {
  const { engine, say } = setup({ pollSeconds: 30 });
  assert.match(say('o', '!poll vain otsikko', 0, 'owner')!, /Muoto/);
  say('o', '!poll Minne? | Satama | Tori', 0, 'owner');
  say('a', 'b', 1);
  assert.match(say('o', '!poll X | A | B', 2, 'owner')!, /Polli on jo auki/);
  engine.tick(30_000);
  const slot = engine.publicState(30_000).slot!;
  assert.ok(slot.options[1]!.winner && !slot.options[0]!.winner);
  engine.tick(40_000);
  assert.equal(engine.publicState(40_000).slot, null);
});

test('polli ja 1/2-äänestys yhtä aikaa: numerot ja kirjaimet eivät sekoitu', () => {
  const { engine, say } = setup();
  for (const order of [['!poll Minne? | Satama | Tori', '!vote'], ['!vote', '!poll Minne? | Satama | Tori']]) {
    engine.poll = null; engine.vote = null;
    for (const c of order) say('o', c, 0, 'owner');
    say('a', '1', 1); say('b', '1', 1); say('c', '2', 1); say('a', 'B', 2); say('b', 'b', 2); say('d', 'a', 2); say('e', 'c', 2); say('f', 'abc', 2);
    const s = engine.publicState(3);
    assert.deepEqual(engine.vote!.ballot.counts(), [2, 1]);
    assert.deepEqual(s.slot!.options.map((o) => o.percent), [33, 67]);
    assert.ok(s.vote);
  }
  // Pollin lopettaminen ei koske 1/2-äänestykseen.
  say('o', '!poll stop', 4, 'owner');
  assert.ok(engine.vote && !engine.poll);
});

test('kärkilistat: Kicksit lasketaan yhteen nimen kirjainkoosta riippumatta, chattaajat ilman spämmiä ja botteja', () => {
  const { engine, event, say } = setup();
  for (const [name, amount] of [['Aino', 1000], ['Pete', 750], ['aino', 100], ['K', 500], ['Neljäs', 1], ['Paha', -5], ['Paha', NaN]] as const) event({ type: 'kicks', name, amount });
  for (let i = 0; i < 50; i++) say('spam', 'x', i);
  for (let i = 0; i < 3; i++) { say('hyvä', 'moi', i * 2000); say('Nightbot', 'mainos', i * 2000); }
  const s = engine.publicState(0).summary;
  assert.deepEqual(s.chatters, [{ name: 'hyvä', amount: 3 }, { name: 'spam', amount: 1 }]);
  assert.deepEqual(s.kicks, [{ name: 'aino', amount: 1100 }, { name: 'Pete', amount: 750 }, { name: 'K', amount: 500 }]);
  const again = setup({}, JSON.parse(JSON.stringify(engine.save())));
  assert.equal(again.engine.publicState(0).summary.chatters[0]!.name, 'hyvä');
  say('o', '!newstream', 0, 'owner');
  assert.equal(engine.publicState(0).summary.chatters.length, 0);
});

test('lopetuksen subit ja uudet seuraajat: lahjat lasketaan antajalle, ja seuraaja kerran', () => {
  const { engine, event, say } = setup();
  event({ type: 'sub', name: 'Aino', months: 3 }); event({ type: 'gift', name: 'aino', count: 5 }); event({ type: 'gift', name: 'Pete', count: 2 });
  for (const name of ['a', 'b', 'c', 'a', 'd']) event({ type: 'follow', name });
  const check = (e: typeof engine) => {
    const s = e.publicState(0).summary;
    assert.deepEqual(s.subs, [{ name: 'aino', amount: 6 }, { name: 'Pete', amount: 2 }]);
    assert.deepEqual([s.followers, s.newFollowers], [['d', 'c', 'b'], 4]);
  };
  check(engine);
  check(setup({}, JSON.parse(JSON.stringify(engine.save()))).engine);
  // Vanha tallennus ilman uusia listoja avautuu yhä.
  const old = JSON.parse(JSON.stringify(engine.save())); delete old.followers; delete old.boards.subs;
  assert.deepEqual(setup({}, old).engine.publicState(0).summary.subs, []);
  say('o', '!newstream', 0, 'owner');
  assert.deepEqual([engine.publicState(0).summary.subs, engine.publicState(0).summary.newFollowers], [[], 0]);
});

test('tukija näkyy yläkulmassa 60 sekuntia, tai valitun ajan', () => {
  const sub = (id: string, at: number, e: ReturnType<typeof setup>['engine']) => e.handle({ type: 'sub', id, source: 'kick', name: id, months: 1 } as never, at);
  const names = (e: ReturnType<typeof setup>['engine'], now: number) => e.publicState(now).feed.map((f) => f.name);
  const { engine } = setup();
  sub('a', 0, engine); sub('b', 30_000, engine);
  assert.deepEqual(names(engine, 59_999), ['b', 'a']);
  assert.deepEqual(names(engine, 60_000), ['b']);
  assert.deepEqual(names(setup({}, JSON.parse(JSON.stringify(engine.save()))).engine, 89_999), ['b']);
  assert.deepEqual(names(engine, 90_000), []);
  const always = setup({ feedSeconds: 0 }).engine;
  sub('a', 0, always); assert.deepEqual(names(always, 9e9), ['a']);
});

test('subathon: subit, lahjasubit, 500 Kicksin askeleet ja katto', () => {
  const { engine, event, say } = setup({ subathon: { startSeconds: 100, maxSeconds: 5000 } });
  const left = () => engine.subathon.left(0) / 1000;
  say('o', '!subathon start', 0, 'owner');
  event({ type: 'sub', name: 'a', months: 1 }); assert.equal(left(), 400);
  event({ type: 'gift', name: 'a', count: 2 }); assert.equal(left(), 1000);
  event({ type: 'kicks', name: 'a', amount: 499 }); assert.equal(left(), 1000);
  event({ type: 'kicks', name: 'a', amount: 1200 }); assert.equal(left(), 1600);
  event({ type: 'kicks', name: 'a', amount: 500 }); assert.equal(left(), 1900);
  event({ type: 'kicks', name: 'a', amount: -9999 }); assert.equal(left(), 1900);
  event({ type: 'gift', name: 'a', count: 100 }); assert.equal(left(), 5000);
});

test('subathon: tauko pitää ajan, tuki ei herätä päättynyttä kelloa, tila säilyy', () => {
  const a = setup({ subathon: { startSeconds: 100 } });
  a.say('o', '!subathon start', 0, 'owner'); a.say('o', '!subathon pause', 40_000, 'owner');
  const b = setup({ subathon: { startSeconds: 100 } }, JSON.parse(JSON.stringify(a.engine.save())));
  b.engine.subathon.resume(1_000_000);
  assert.equal(b.engine.subathon.left(1_000_000), 60_000);
  b.event({ type: 'sub', name: 'a', months: 1 }, 2_000_000);
  assert.equal(b.engine.subathon.left(2_000_000), 0);
});

test('happy hour tuplaa tuen ajan tunnin ajan ja loppuu itse', () => {
  const { engine, event, say } = setup({ subathon: { startSeconds: 10_000 } });
  const H = 3600_000;
  assert.equal(say('o', '!happyhour2', 0, 'owner'), 'Subathon ei ole käynnissä');
  say('o', '!subathon start', 0, 'owner');
  assert.equal(say('v', '!happyhour2'), null);
  assert.equal(say('m', '!happyhour2', 0, 'mod'), 'Happy hour x2, 60 min');
  const added = (f: () => void, now: number) => { const a = engine.subathon.left(now); f(); return (engine.subathon.left(now) - a) / 1000; };
  assert.equal(added(() => event({ type: 'sub', name: 'a', months: 1 }, 1), 1), 600);
  assert.equal(added(() => event({ type: 'gift', name: 'a', count: 2 }, 1), 1), 1200);
  assert.equal(added(() => event({ type: 'kicks', name: 'a', amount: 500 }, 1), 1), 600);
  assert.equal(added(() => say('o', '!subathon add 10', 1, 'owner'), 1), 600); // käsikorjausta ei tuplata
  // Säilyy tauon ja uudelleenkäynnistyksen yli.
  say('o', '!subathon pause', 2, 'owner'); say('o', '!subathon resume', 3, 'owner');
  const b = setup({}, JSON.parse(JSON.stringify(engine.save())));
  assert.deepEqual(b.engine.publicState(H - 1).subathon!.happy, { factor: 2, endsAt: H });
  assert.equal(engine.publicState(H).subathon!.happy, null);
  assert.equal(added(() => event({ type: 'sub', name: 'a', months: 1 }, H), H), 300);
  say('o', '!happyhour3 30', H, 'owner');
  assert.equal(added(() => event({ type: 'sub', name: 'a', months: 1 }, H + 1), H + 1), 900);
  say('o', '!happyhour off', H, 'owner');
  assert.equal(engine.publicState(H).subathon!.happy, null);
  for (const c of ['!happyhour1', '!happyhour9', '!happyhour2 -5', '!happyhour2 x']) assert.match(say('o', c, 0, 'owner')!, /Muoto/);
});

test('kahdesti lähetetty tapahtuma lasketaan kerran, myös uudelleenkäynnistyksen jälkeen', () => {
  const a = setup();
  const e = { id: 'x', source: 'kick', type: 'sub', name: 'a', months: 1 } as const;
  a.engine.handle(e, 0); a.engine.handle(e, 1);
  assert.equal(a.engine.subs, 1);
  const b = setup({}, JSON.parse(JSON.stringify(a.engine.save())));
  b.engine.handle(e, 2);
  assert.equal(b.engine.subs, 1);
});

test('subigoal siirtyy seuraavaan', () => {
  const { engine, say } = setup();
  say('o', '!subs 10', 0, 'owner');
  assert.equal(engine.publicState(0).goal!.label, 'B');
});

test('prosenttien summa on 100', () => {
  assert.deepEqual(percents([1, 1, 1]).reduce((a, b) => a + b), 100);
  assert.deepEqual(percents([0, 0]), [0, 0]);
});

test('asetukset: kartta vaatii yksityisyysalueen ja kirjoitusvirhe huomataan', () => {
  assert.throws(() => parseConfig({ map: { enabled: true } }), /yksityisyysalue/);
  assert.throws(() => parseConfig({ teema: 'yo' }));
  assert.equal(parseConfig({}).map.enabled, false);
});

test('tapahtumasyöte: kolme uusinta tukea, nimi siivottu, säilyy käynnistyksen yli', () => {
  const { engine, event } = setup();
  event({ type: 'follow', name: 'f' });
  event({ type: 'sub', name: 'a', months: 1 }); event({ type: 'gift', name: 'b', count: 5 });
  event({ type: 'kicks', name: 'c', amount: 500 }); event({ type: 'kicks', name: 'x'.repeat(60), amount: 5 });
  const feed = engine.publicState(0).feed;
  assert.deepEqual(feed.map((i) => i.kind), ['kicks', 'kicks', 'gift']);
  assert.ok(feed[0]!.name.length <= 25);
  assert.equal(new Set(feed.map((i) => i.id)).size, 3);
  assert.deepEqual(setup({}, engine.save()).engine.publicState(0).feed, feed);
  engine.resetStream(0);
  assert.deepEqual(engine.publicState(0).feed, []);
});

test('komentolistassa ovat kaikki komennot, ja jokainen listattu komento tunnetaan', () => {
  const listed = COMMANDS.flatMap((g) => g.items.map(([c]) => c));
  for (const name of commandNames) assert.ok(listed.some((c) => c.split(' ')[0] === `!${name}`), name);
  const { say } = setup();
  say('o', '!addgoal a', 0, 'owner');
  for (const c of listed) assert.notEqual(say('o', c, 0, 'owner'), null, c);
});

test('testinapit näyttävät ilmoituksen, mutta eivät muuta lukuja', () => {
  const { engine, say } = setup({ goals: [{ target: 100, label: 'x' }] });
  const numbers = () => { const { feed, ...s } = engine.save() as unknown as Record<string, unknown>; return JSON.stringify(s); };
  const before = numbers(), shown: string[] = [];
  (engine as unknown as { onEffect: (e: { type: string }) => void }).onEffect = (e) => { shown.push(e.type); };
  for (const t of ['follow', 'sub', 'gift', 'kicks', 'raid', 'kickpoll']) assert.match(engine.test(t, 0), /lähetetty/);
  assert.deepEqual(shown, Array(5).fill('alert'));
  assert.equal(numbers(), before);
  assert.equal(engine.publicState(0).slot!.options[0]!.percent, 75);
  assert.match(engine.test('kickpoll', 1), /jo ruudulla/);
  assert.equal(engine.test('hakkeri', 1), 'Tuntematon testi');
  engine.tick(21_000); engine.tick(60_000);
  assert.equal(engine.publicState(60_000).slot, null);
  assert.ok(say('o', '!poll A? x, y', 60_000, 'owner'));
});

test('1/2-äänestys alkaa itsestään kolmesta eri katsojasta ja päättyy itsestään', () => {
  const { engine, say } = setup();
  const tick = (t: number) => engine.tick(t);
  for (let t = 0; t < 5; t++) say('a', '1', t * 1000);
  say('b', '2', 5000); say('b', 'moi 1', 5500);
  assert.equal(engine.vote, null, 'yksi spämmääjä ei riitä');
  say('c', '1', 40_000); assert.equal(engine.vote, null, 'vanhat numerot eivät kerry');
  say('a', '2', 41_000); say('b', '1', 42_000);
  assert.deepEqual(engine.vote!.ballot.counts(), [2, 1], 'aloittaneet äänet lasketaan');
  say('d', '2', 43_000); say('a', '1', 44_000);
  assert.deepEqual(engine.vote!.ballot.counts(), [3, 1]);
  tick(102_000); assert.equal(engine.publicState(102_000).vote!.ended, true);
  tick(112_000); assert.equal(engine.vote, null);
  for (const u of ['a', 'b', 'c']) say(u, '1', 113_000);
  assert.equal(engine.vote, null, 'myöhästyneet eivät aloita uutta');
  for (const u of ['a', 'b', 'c']) say(u, '1', 140_000);
  assert.ok(engine.vote);
  const off = setup({ voteAutoPeople: 0 });
  for (const u of ['a', 'b', 'c', 'd']) off.say(u, '1', 0);
  assert.equal(off.engine.vote, null);
});
