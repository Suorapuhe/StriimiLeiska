import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseConfig } from '../src/core/config';
import { Xp } from '../src/core/xp';
import { setup } from './helpers';

const cfg = parseConfig({}).xp;

test('1 askel = 1 XP, 1 subi = 10 XP, 100 Kicksiä = 2 XP', () => {
  const { engine, event } = setup();
  const total = () => engine.publicState(0).xp!.total;
  event({ type: 'health', steps: 500, date: '2026-12-18' }); assert.equal(total(), 500);
  event({ type: 'sub', name: 'a', months: 1 }); assert.equal(total(), 510);
  event({ type: 'gift', name: 'a', count: 5 }); assert.equal(total(), 560);
  event({ type: 'kicks', name: 'a', amount: 700 }); assert.equal(total(), 574);
  event({ type: 'kicks', name: 'a', amount: 500 }); assert.equal(total(), 584);
});

test('samoja askelia ei lasketa kahdesti, ei edes uudelleenkäynnistyksen jälkeen', () => {
  const a = setup();
  a.event({ type: 'health', steps: 9000, date: '2026-12-18' });
  a.event({ type: 'health', steps: 9000, date: '2026-12-18' });
  a.event({ type: 'health', steps: 8000, date: '2026-12-18' });
  a.event({ type: 'health', steps: 9100, date: '2026-12-18' });
  const b = setup({}, JSON.parse(JSON.stringify(a.engine.save())));
  b.event({ type: 'health', steps: 9200, date: '2026-12-18', id: 'b1' });
  b.event({ type: 'health', steps: 30_000, date: '2026-12-17', id: 'b2' });
  assert.equal(b.engine.publicState(0).xp!.total, 9200);
  b.event({ type: 'health', steps: 50, date: '2026-12-19', id: 'b3' });
  assert.equal(b.engine.publicState(0).xp!.total, 9250);
});

test('tasorajat ovat tarkat ja tasot pitenevät', () => {
  for (const [total, level, current, needed] of [[0, 1, 0, 1000], [999, 1, 999, 1000], [1000, 2, 0, 1500], [2499, 2, 1499, 1500], [2500, 3, 0, 2000], [4500, 4, 0, 2500]] as const) {
    const x = new Xp(cfg, { total, day: '', counted: 0 });
    assert.deepEqual(x.view(), { level, total, current, needed }, String(total));
  }
  let last = 1;
  for (let total = 0; total < 2e6; total += 777) {
    const v = new Xp(cfg, { total, day: '', counted: 0 }).view();
    assert.ok(v.level >= last && v.current >= 0 && v.current < v.needed);
    last = v.level;
  }
  assert.ok(new Xp(cfg, { total: 1e12, day: '', counted: 0 }).view().level > 1000);
});

test('murto-XP ei katoa pienissä päivityksissä', () => {
  const x = new Xp({ ...cfg, perStep: 0.5 });
  for (let i = 1; i <= 101; i++) x.add(x.steps(i, '2026-12-18'));
  assert.equal(x.view().total, 50);
});

test('tason nousu ilmoitetaan kerran, ja XP säilyy uuteen striimiin', () => {
  const { engine, event, effects, say } = setup();
  event({ type: 'health', steps: 2600, date: '2026-12-18' });
  assert.deepEqual(effects, [{ type: 'xp', amount: 2600, kind: 'steps' }, { type: 'level', level: 3 }]);
  say('o', '!newstream', 0, 'owner');
  assert.equal(engine.publicState(0).xp!.total, 2600);
  say('v', '!xp 999999'); assert.equal(engine.publicState(0).xp!.total, 2600);
});

test('tehtävät näkyvät asetuksen mukaan: komennolla, aina, subathonissa tai ei koskaan', () => {
  const shown = (config: object, subathon: boolean) => {
    const { engine, say } = setup(config);
    say('o', '!addgoal testi', 0, 'owner');
    if (subathon) say('o', '!subathon start', 0, 'owner');
    return engine.publicState(0).missions.length;
  };
  assert.equal(shown({}, true), 0);
  assert.equal(shown({ missions: 'subathon' }, false), 0);
  assert.equal(shown({ missions: 'subathon' }, true), 1);
  assert.equal(shown({ missions: 'always' }, false), 1);
  assert.equal(shown({ missions: 'off' }, true), 0);
  assert.equal(setup({ xp: { enabled: false } }).engine.publicState(0).xp, null);
});

test('modi voi merkitä tehtävän tehdyksi, ja palkinto tulee vain kerran', () => {
  const { engine, say, effects } = setup();
  const total = () => engine.publicState(0).xp!.total;
  say('m', '!addgoal Löydä korvapuusti', 0, 'mod');
  assert.equal(say('v', '!goal1done'), null); assert.equal(total(), 0);
  say('m', '!goal1done', 0, 'mod'); say('m', '!goal1done', 1, 'mod'); say('o', '!goal1done', 2, 'owner');
  assert.equal(total(), 250);
  assert.deepEqual(effects, [
    { type: 'alert', alert: { kind: 'goal', name: 'Tehtävä suoritettu', text: 'Löydä korvapuusti' } },
    { type: 'xp', amount: 250, kind: 'goal' },
  ]);
  say('m', '!goal1undo', 3, 'mod'); say('m', '!goal1undo', 4, 'mod'); assert.equal(total(), 0);
  say('m', '!goal1done', 5, 'mod'); assert.equal(total(), 250);
  say('m', '!goal1remove', 6, 'mod'); assert.equal(total(), 250);
  assert.equal(say('m', '!xp 999999', 7, 'mod'), null); assert.equal(total(), 250);
});

test('tehtävä ilman XP:tä toimii', () => {
  for (const xp of [{ enabled: false }, { perGoal: 0 }]) {
    const { engine, say } = setup({ xp, missions: 'always' });
    say('m', '!addgoal a', 0, 'mod'); say('m', '!goal1done', 0, 'mod'); say('m', '!goal1undo', 0, 'mod'); say('m', '!goal1done', 0, 'mod');
    assert.equal(engine.missions[0]!.done, true);
    assert.equal(engine.publicState(0).missionXp, 0);
  }
});

test('lopetusruutu: tämän striimin XP, joka nollautuu uudessa striimissä mutta ei uudelleenkäynnistyksessä', () => {
  const { engine, event, say } = setup();
  event({ type: 'live', on: true }, 0);
  event({ type: 'sub', name: 'a', months: 1 }, 1); event({ type: 'kicks', name: 'a', amount: 500 }, 2);
  const earned = engine.publicState(3).summary.xp!;
  assert.ok(earned > 0);
  assert.equal(earned, engine.publicState(3).xp!.total);
  say('o', '!addgoal X', 3, 'owner'); say('o', '!goal1done', 3, 'owner'); say('o', '!goal1undo', 3, 'owner');
  const b = setup({}, JSON.parse(JSON.stringify(engine.save())));
  assert.equal(b.engine.publicState(4).summary.xp, earned);
  event({ type: 'live', on: false }, 5); event({ type: 'live', on: true }, 9 * 3600_000);
  assert.equal(engine.publicState(9 * 3600_000).summary.xp, 0);
  assert.equal(engine.publicState(9 * 3600_000).xp!.total, earned, 'kokonais-XP säilyy');
});

test('tehtäviä voi olla 20, ja striimaaja näkee ne aina omassa näkymässään', () => {
  const { engine, say } = setup({ missions: 'subathon' });
  for (let i = 1; i <= 20; i++) assert.match(say('m', `!addgoal t${i}`, 0, 'mod')!, /Näytä lista: !tasks/);
  assert.match(say('m', '!addgoal liikaa', 0, 'mod')!, /jo 20/);
  say('m', '!goal12done', 0, 'mod'); say('m', '!goal20remove', 0, 'mod');
  assert.equal(engine.missions.find((m) => m.id === 12)!.done, true);
  assert.equal(engine.publicState(0).missions.length, 0);
  assert.equal(engine.dashboard(0).missions.length, 19);
});

test('!tasks: 30 sekuntia, modilla viiden minuutin jäähy, striimaajalla ei jäähyä', () => {
  const { engine, say } = setup();
  const shown = (now: number) => engine.publicState(now).missions.length;
  const S = 1000;
  assert.match(say('m', '!tasks', 0, 'mod')!, /Tehtäviä ei ole/);
  say('m', '!addgoal a', 0, 'mod');
  assert.equal(say('v', '!tasks', 0), null, 'katsoja ei voi');
  assert.match(say('m', '!tasks', 0, 'mod')!, /30 sekuntia/);
  assert.deepEqual([shown(0), shown(29 * S), shown(30 * S)], [1, 1, 0]);
  assert.match(say('m', '!tasks', 60 * S, 'mod')!, /4 min päästä/);
  assert.equal(shown(60 * S), 0);
  say('o', '!tasks', 61 * S, 'owner'); assert.equal(shown(62 * S), 1);
  say('m', '!tasks hide', 63 * S, 'mod'); assert.equal(shown(63 * S), 0);
  assert.match(say('m', '!tasks', 360 * S, 'mod')!, /päästä/, 'jäähy alkaa viimeisestä näytöstä');
  say('m', '!tasks', 361 * S, 'mod'); assert.equal(shown(361 * S), 1);
  const own = setup({ taskSeconds: 60, taskCooldownSeconds: 0 });
  own.say('m', '!addgoal a', 0, 'mod'); own.say('m', '!tasks', 0, 'mod');
  assert.equal(own.engine.publicState(59 * S).missions.length, 1);
  assert.match(own.say('m', '!tasks', 60 * S, 'mod')!, /60 sekuntia/);
  const off = setup({ missions: 'off' }); off.say('m', '!addgoal a', 0, 'mod');
  assert.match(off.say('m', '!tasks', 0, 'mod')!, /pois päältä/);
});

test('lopetusruudun XP ei sisällä ennen striimiä käveltyjä askeleita, mutta taso saa ne', () => {
  const H = 3600_000, day = { date: '2026-12-18' };
  const { engine, event } = setup();
  event({ type: 'live', on: true }, 12 * H);
  event({ type: 'health', steps: 9000, ...day }, 12 * H + 1);
  assert.deepEqual([engine.publicState(12 * H + 2).summary.xp, engine.publicState(12 * H + 2).xp!.total], [0, 9000]);
  event({ type: 'health', steps: 9500, ...day }, 12.2 * H);
  assert.equal(engine.publicState(12.2 * H).summary.xp, 500);
  // Uudelleenkäynnistys ja tunnin katko kesken striimin eivät hukkaa askeleita.
  const b = setup({}, JSON.parse(JSON.stringify(engine.save())));
  b.event({ type: 'health', steps: 9900, ...day }, 14 * H, 'panel');
  assert.equal(b.engine.publicState(14 * H).summary.xp, 900);
  // Seuraava striimi illalla: päivällä kävellyt eivät kuulu siihen.
  b.event({ type: 'live', on: false }, 14 * H, 'panel'); b.event({ type: 'live', on: true }, 20 * H, 'panel');
  b.event({ type: 'health', steps: 15_000, ...day }, 20 * H + 1, 'panel'); b.event({ type: 'health', steps: 15_200, ...day }, 20.3 * H, 'panel');
  assert.deepEqual([b.engine.publicState(20.3 * H).summary.xp, b.engine.publicState(20.3 * H).xp!.total], [200, 15_200]);
});

test('!cam ja !fix: modi saa käyttää, katsoja ei, korjauksella on jäähy, ja kehys säilyy', () => {
  const { engine, effects, say } = setup();
  assert.equal(say('v', '!cam'), null); assert.equal(say('v', '!fix'), null);
  say('m', '!cam', 0, 'mod');
  assert.equal(engine.publicState(0).camera, true);
  assert.equal(setup({}, JSON.parse(JSON.stringify(engine.save()))).engine.camera, true);
  say('m', '!cam hide', 0, 'mod'); assert.equal(engine.publicState(0).camera, false);
  assert.match(say('m', '!fix', 0, 'mod')!, /OBS ei ole kytketty/);
  engine.obsLinked = true;
  say('m', '!fix', 1, 'mod'); assert.match(say('m', '!fix', 20_000, 'mod')!, /juuri/); say('m', '!fix', 31_000, 'mod');
  assert.equal(effects.filter((e) => e.type === 'fix').length, 2);
  assert.equal(engine.micMuted, false);
});
