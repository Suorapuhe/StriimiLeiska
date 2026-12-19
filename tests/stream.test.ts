import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { WebSocketServer } from 'ws';
import { parseConfig } from '../src/core/config';
import { connectObs } from '../src/server/obs';
import { setup } from './helpers';

const stream = (effects: object[]) => effects.filter((e) => 'type' in e && e.type === 'stream');

test('moderaattori ei voi aloittaa, lopettaa tai avata kuvaa', () => {
  const { engine, say, effects } = setup();
  for (const c of ['!start', '!stop', '!brb', '!STOP']) assert.equal(say('m', c, 0, 'mod'), null, c);
  assert.equal(engine.scene, 'live');
  say('o', '!brb', 0, 'owner');
  assert.equal(say('m', '!live', 0, 'mod'), null);
  assert.equal(engine.scene, 'brb');
  assert.deepEqual(stream(effects), []);
});

test('!start: lähetys päälle, laskuri ja sitten kuva aukeaa itse', () => {
  const { engine, say, effects } = setup();
  say('o', '!start', 0, 'owner');
  assert.deepEqual(stream(effects), [{ type: 'stream', on: true }]);
  assert.equal(say('o', '!start', 10, 'owner'), 'Striimi on jo alkamassa');
  engine.tick(59_999); assert.equal(engine.scene, 'start');
  engine.tick(60_000); assert.equal(engine.scene, 'live');
  assert.equal(stream(effects).length, 1);
});

test('!stop: lopetusruutu 2 minuuttia, sitten lähetys sammuu kerran', () => {
  const { engine, say, effects } = setup();
  say('o', '!stop', 0, 'owner'); say('o', '!stop', 60_000, 'owner');
  assert.equal(engine.sceneEndsAt, 120_000);
  engine.tick(119_999); assert.deepEqual(stream(effects), []);
  engine.tick(120_000); engine.tick(121_000);
  assert.deepEqual(stream(effects), [{ type: 'stream', on: false }]);
  assert.equal(engine.scene, 'end');
});

test('!live ja !brb peruvat lopetuksen', () => {
  for (const c of ['!live', '!brb']) {
    const { engine, say, effects } = setup();
    say('o', '!stop', 0, 'owner'); say('o', c, 1000, 'owner');
    engine.tick(200_000);
    assert.deepEqual(stream(effects), [], c);
  }
});

test('tauko jää päälle laskurin ja uudelleenkäynnistyksen jälkeen', () => {
  const a = setup();
  a.say('o', '!brb 10', 0, 'owner');
  const b = setup({}, JSON.parse(JSON.stringify(a.engine.save())));
  assert.equal(b.engine.scene, 'brb');
  b.engine.tick(600_000);
  assert.equal(b.engine.scene, 'brb');
});

test('eilinen lopetus ei katkaise uutta lähetystä', () => {
  const a = setup();
  a.say('o', '!stop', 0, 'owner');
  const b = setup({}, JSON.parse(JSON.stringify(a.engine.save())));
  b.engine.tick(86_400_000);
  assert.deepEqual(stream(b.effects), []);
});

test('uusi striimi tyhjentää edellisen kärkilistat mutta ei tehtäviä eikä XP:tä', () => {
  const { engine, event, say } = setup();
  event({ type: 'kicks', name: 'K', amount: 500 });
  say('o', '!stop', 0, 'owner'); engine.tick(120_000);
  say('o', '!addgoal uusi', 130_000, 'owner'); say('o', '!start', 140_000, 'owner');
  assert.equal(engine.publicState(0).summary.kicks.length, 0);
  assert.equal(engine.missions.length, 1);
  assert.equal(engine.publicState(0).xp!.total, 10);
});

test('OBS-yhteys toiselle koneelle vaatii salauksen', () => {
  const url = (u: string) => parseConfig({ obs: { url: u } }).obs.url;
  for (const ok of ['ws://127.0.0.1:4455', 'ws://localhost:4455', 'wss://kone.verkko.ts.net']) assert.equal(url(ok), ok);
  for (const bad of ['ws://192.168.1.5:4455', 'ws://127.0.0.1.paha.fi', 'ws://localhost@paha.fi', 'http://127.0.0.1']) assert.throws(() => url(bad), bad);
});

test('OBS: kirjautuu haasteella, mykistää ennen aloitusta ja palautuu katkosta', async (t) => {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => server.once('listening', r));
  const sha = (s: string) => createHash('sha256').update(s).digest('base64');
  const got: string[] = [];
  let wake = () => {};
  server.on('connection', (ws) => {
    ws.send(JSON.stringify({ op: 0, d: { rpcVersion: 1, authentication: { challenge: 'c', salt: 's' } } }));
    ws.on('message', (data) => {
      const m = JSON.parse(String(data));
      if (m.op === 1) {
        got.push(m.d.authentication === sha(sha('salas' + 's') + 'c') ? 'auth ok' : 'auth väärin');
        ws.send(JSON.stringify({ op: 2, d: {} }));
      } else got.push([m.d.requestType, m.d.requestData?.inputName, m.d.requestData?.inputMuted].filter((x) => x !== undefined).join(' '));
      wake();
    });
  });
  const until = async (n: number) => { while (got.length < n) await new Promise<void>((r) => { wake = r; }); };
  const { port } = server.address() as { port: number };
  const obs = connectObs({ url: `ws://127.0.0.1:${port}`, password: 'salas', muteInputs: ['Puhelin'] }, () => {});
  t.after(() => { obs.close(); server.close(); });
  // Pyynnöt ennen yhteyttä odottavat.
  obs.mute(true); obs.stream(true);
  await until(3);
  assert.deepEqual(got, ['auth ok', 'SetInputMute Puhelin true', 'StartStream']);
  for (const c of server.clients) c.terminate();
  await until(5);
  // Katkon jälkeen mykistys asetetaan uudelleen, mutta aloitusta ei toisteta.
  assert.deepEqual(got.slice(3), ['auth ok', 'SetInputMute Puhelin true']);
  obs.stream(false);
  await until(7);
  assert.deepEqual(got.slice(5), ['SetInputMute Puhelin true', 'StopStream']);
  obs.fix();
  await until(8);
  assert.match(got[7]!, /^TriggerMediaInputAction Puhelin/);
});

test('mikki: mykkä tauolla ja omasta napista, eikä oma mykistys aukea kuvan mukana', () => {
  const { engine, say } = setup();
  const muted = () => engine.publicState(0).micMuted;
  assert.equal(muted(), false);
  for (const [c, want] of [['!brb', true], ['!live', false], ['!start', true], ['!live', false], ['!stop', true], ['!live', false], ['!mute', true], ['!brb', true], ['!live', true], ['!unmute', false]] as const) {
    say('o', c, 0, 'owner'); assert.equal(muted(), want, c);
  }
  // Avaaminen tauolla ei avaa mikkiä ennen kuvaa.
  say('o', '!brb', 0, 'owner'); say('o', '!mute', 0, 'owner'); say('o', '!unmute', 0, 'owner'); assert.equal(muted(), true);
  say('o', '!live', 0, 'owner'); say('o', '!mute', 0, 'owner');
  for (const role of ['mod', 'viewer'] as const) assert.equal(say('x', '!unmute', 0, role), null);
  assert.equal(setup({}, JSON.parse(JSON.stringify(engine.save()))).engine.micMuted, true, 'säilyy uudelleenkäynnistyksen yli');
});

test('OBS: mykistys vahvistetaan vain OBS:n vastauksesta, ja virhe tai katko näkyy', async (t) => {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => server.once('listening', r));
  server.on('connection', (ws) => {
    ws.send(JSON.stringify({ op: 0, d: { rpcVersion: 1 } }));
    ws.on('message', (data) => {
      const m = JSON.parse(String(data));
      if (m.op === 1) return ws.send(JSON.stringify({ op: 2, d: {} }));
      const result = m.d.requestData?.inputName !== 'Väärä';
      ws.send(JSON.stringify({ op: 7, d: { requestType: m.d.requestType, requestId: m.d.requestId, requestStatus: { result, code: result ? 100 : 600 } } }));
    });
  });
  const { port } = server.address() as { port: number };
  const link = (muteInputs: string[]) => {
    const got: object[] = [];
    let wake = () => {};
    const obs = connectObs({ url: `ws://127.0.0.1:${port}`, muteInputs }, () => {}, (r) => { got.push(r); wake(); });
    t.after(() => obs.close());
    return { obs, got, until: async (want: object) => { while (JSON.stringify(got.at(-1)) !== JSON.stringify(want)) await new Promise<void>((r) => { wake = r; }); } };
  };
  t.after(() => server.close());
  const good = link(['Puhelin', 'Mikki']);
  good.obs.mute(true); await good.until({ ok: true, muted: true });
  assert.ok(!good.got.some((r: any) => r.muted === false));
  // Joku avaa toisen mikin käsin OBS:stä.
  for (const c of server.clients) c.send(JSON.stringify({ op: 5, d: { eventType: 'InputMuteStateChanged', eventData: { inputName: 'Mikki', inputMuted: false } } }));
  await good.until({ ok: true, muted: false });
  for (const c of server.clients) c.terminate();
  await good.until({ ok: false, muted: null });
  const bad = link(['Puhelin', 'Väärä']);
  bad.obs.mute(true); await bad.until({ ok: false, muted: null });
});

test('ilmoitusäänet voi valita, ja tuntematon ääni hylätään', () => {
  const c = parseConfig({ sounds: { follow: 'off', kicks: 'kassa', volume: 30 } });
  assert.deepEqual([c.sounds.follow, c.sounds.kicks, c.sounds.sub, c.sounds.volume], ['off', 'kassa', 'fanfaari', 30]);
  assert.throws(() => parseConfig({ sounds: { follow: 'https://paha.example/a.mp3' } }));
  assert.throws(() => parseConfig({ sounds: { volume: 500 } }));
});

const MIN = 60_000, HOUR = 60 * MIN;
test('subathon-kello seisoo, kun live katkeaa, ja jatkuu, kun live palaa', () => {
  const { engine, event, say } = setup({ subathon: { startSeconds: 36_000 } });
  const view = (now: number) => engine.publicState(now).subathon!;
  event({ type: 'live', on: true }, 0);
  say('o', '!subathon start', 0, 'owner'); say('o', '!happyhour2 60', 0, 'owner');
  event({ type: 'live', on: false }, 30 * MIN);
  assert.equal(engine.subathon.left(9 * HOUR), 9.5 * HOUR);
  assert.equal(view(9 * HOUR).offline, true);
  // Tila säilyy levyllä katkon yli, ja tuki lisää aikaa myös kun live on poikki.
  const b = setup({ subathon: { startSeconds: 36_000 } }, JSON.parse(JSON.stringify(engine.save())));
  b.event({ id: 'subi', type: 'sub', name: 'a', months: 1 }, 9 * HOUR);
  assert.equal(b.engine.subathon.left(9 * HOUR), 9.5 * HOUR + 10 * MIN);
  b.event({ id: 'paluu', type: 'live', on: true }, 20 * HOUR);
  assert.equal(b.engine.subathon.left(21 * HOUR), 8.5 * HOUR + 10 * MIN);
  assert.deepEqual(b.engine.publicState(20 * HOUR).subathon, { endsAt: 29.5 * HOUR + 10 * MIN, pausedLeftMs: null, offline: false, happy: { factor: 2, endsAt: 20.5 * HOUR } });
});
test('subathon: oma tauko ei jatku itsestään, ja kello odottaa liven alkua', () => {
  const { engine, event, say } = setup({ subathon: { startSeconds: 3600 } });
  event({ type: 'live', on: false }, 0);
  assert.match(say('o', '!subathon start', 1000, 'owner')!, /kun live alkaa/);
  assert.equal(engine.subathon.left(5 * HOUR), HOUR);
  event({ type: 'live', on: true }, 5 * HOUR);
  assert.equal(engine.subathon.left(5 * HOUR + MIN), HOUR - MIN);
  say('o', '!subathon pause', 5 * HOUR + MIN, 'owner');
  event({ type: 'live', on: false }, 5 * HOUR + 2 * MIN); event({ type: 'live', on: true }, 5 * HOUR + 3 * MIN);
  assert.equal(engine.subathon.left(6 * HOUR), HOUR - MIN);
  event({ type: 'live', on: false }, 6 * HOUR);
  assert.match(say('o', '!subathon resume', 6 * HOUR, 'owner')!, /kun live alkaa/);
  event({ type: 'live', on: true }, 7 * HOUR);
  assert.equal(engine.subathon.left(7 * HOUR), HOUR - MIN);
  assert.equal(engine.subathon.left(7 * HOUR + MIN), HOUR - 2 * MIN);
});
test('liven loppuminen huomataan tarkistuksella, vaikka Kickin viesti jää tulematta', () => {
  const { engine, event, say } = setup({ subathon: { startSeconds: 36_000 } });
  event({ type: 'live', on: true }, 0);
  say('o', '!subathon start', 0, 'owner');
  engine.setLive(false, 30_000, true);
  assert.equal(engine.live, true, 'yksi tuore "ei" ei riitä');
  engine.setLive(true, 60 * MIN, true);
  engine.setLive(false, 62 * MIN, true);
  assert.equal(engine.live, false);
  assert.equal(engine.subathon.left(5 * HOUR), 9 * HOUR);
  // Kello ei voi saada lisää aikaa ajasta ennen aloitusta.
  const late = setup({ subathon: { startSeconds: 3600 } });
  late.event({ type: 'live', on: true }, 0);
  late.say('o', '!subathon start', 3 * HOUR, 'owner');
  late.engine.setLive(false, 3 * HOUR + MIN, true);
  assert.equal(late.engine.subathon.left(4 * HOUR), HOUR);
});
test('uusi striimi tyhjentää kärkilistat, lyhyt katko ja subathon eivät', () => {
  const run = (gap: number, subathon = false) => {
    const { engine, event, say } = setup();
    event({ type: 'live', on: true }, 0);
    if (subathon) say('o', '!subathon start', 0, 'owner');
    event({ type: 'kicks', name: 'a', amount: 500 }, 1); say('o', '!addgoal Uusi', 1, 'owner');
    event({ type: 'live', on: false }, MIN); event({ type: 'live', on: true }, MIN + gap);
    assert.equal(engine.missions.length, 1);
    return engine.publicState(MIN + gap).summary.kicks.length;
  };
  assert.deepEqual([run(5 * MIN), run(8 * HOUR), run(8 * HOUR, true)], [1, 0, 1]);
});
test('sykkeen piilotus ja rauhallinen tila säilyvät, eikä asetusten vaihto katkaise pollia', () => {
  const { engine, event, say } = setup();
  event({ type: 'health', heartRate: 90 }, 0);
  say('o', '!health hide', 0, 'owner'); say('o', '!calm', 0, 'owner'); say('o', '!poll A? | B | C', 0, 'owner');
  const next = setup({ theme: 'peli' }, JSON.parse(JSON.stringify(engine.save()))).engine;
  assert.deepEqual([next.healthHidden, next.calm, next.poll], [true, true, null]);
  next.takeOver(engine);
  const s = next.publicState(1);
  assert.equal(s.slot?.title, 'A?');
  assert.deepEqual([s.theme, s.health.heartRate], ['peli', null]);
});

test('kartan piilotus vie kompassin, ja sykkeen piilotus vie koko boksin', () => {
  const { engine, say } = setup({ hiddenWidgets: ['missions'], xp: { enabled: false } });
  const hidden = () => engine.publicState(0).hiddenWidgets;
  assert.deepEqual(hidden(), ['missions', 'compass'], 'karttaa ei ole vielä avattu');
  say('o', '!map show', 0, 'owner'); assert.deepEqual(hidden(), ['missions']);
  say('m', '!map hide', 0, 'mod'); say('m', '!health hide', 0, 'mod'); assert.deepEqual(hidden(), ['missions', 'compass', 'player']);
  say('m', '!map show', 0, 'mod'); say('m', '!health show', 0, 'mod'); assert.deepEqual(hidden(), ['missions']);
  assert.equal(engine.publicState(0).xp, null, 'tasot pois');
  assert.deepEqual(engine.config.hiddenWidgets, ['missions'], 'asetus ei muutu');
});

test('kompassin, laatikon ja tasot voi piilottaa kesken striimin, ja valinta säilyy', () => {
  const { engine, say } = setup({ hiddenWidgets: ['player'] });
  say('o', '!map show', 0, 'owner'); say('v', '!compass hide'); say('v', '!levels hide');
  assert.deepEqual(engine.dashboard(0).shown, { compass: true, player: false, xp: true }, 'katsoja ei voi piilottaa');
  say('m', '!compass hide', 0, 'mod'); say('m', '!levels hide', 0, 'mod'); say('m', '!health show', 0, 'mod');
  const next = setup({ hiddenWidgets: ['player'] }, JSON.parse(JSON.stringify(engine.save()))).engine;
  for (const e of [engine, next]) {
    assert.deepEqual(e.publicState(0).hiddenWidgets, ['compass']); assert.equal(e.publicState(0).xp, null);
    assert.deepEqual([e.currentConfig().hiddenWidgets, e.currentConfig().xp.enabled], [['compass'], false], 'asetussivu näyttää saman');
  }
  say('m', '!compass show', 0, 'mod'); say('m', '!levels show', 0, 'mod');
  assert.deepEqual(engine.publicState(0).hiddenWidgets, []); assert.ok(engine.publicState(0).xp);
});
