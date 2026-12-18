import { parseStatus } from '../src/core/location';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOME, setup } from './helpers';
import { Room } from '../src/hub/room';

const on = (extra = {}) => ({ map: { enabled: true, delaySeconds: 0, decimals: 5, privacyZones: [HOME], startZoneM: 0, ...extra } });
const north = (m: number) => HOME.lat + m / 111_195;

test('yksityisyysalueen sisältä ei lähde koordinaatteja, satunnaissiirrosta riippumatta', () => {
  for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
    const { engine, event } = setup(on(), undefined, () => r);
    for (let m = -300; m <= 300; m += 20) event({ type: 'location', lat: north(m), lon: HOME.lon });
    engine.tick(0);
    assert.deepEqual(engine.publicMap(0), { position: null, route: [], pins: [] });
  }
});

test('alueelle palatessa kartta katoaa ja reitti katkeaa', () => {
  const { engine, event } = setup(on());
  for (const m of [1000, 1050, 0, 1100, 1150]) { event({ type: 'location', lat: north(m), lon: HOME.lon }); engine.tick(0); if (m === 0) assert.equal(engine.publicMap(0).position, null); }
  assert.deepEqual(engine.publicMap(0).route.map((s) => s.length), [2, 2]);
});

test('viive: uutta sijaintia ei näytetä ennen aikaansa, eikä puhelimen kello ohita viivettä', () => {
  const { engine, event } = setup(on({ delaySeconds: 120 }));
  event({ type: 'location', lat: north(1000), lon: HOME.lon, at: -9e9 }, 0);
  engine.tick(119_000); assert.equal(engine.publicMap(0).position, null);
  engine.tick(120_000); assert.ok(engine.publicMap(0).position);
});

test('!map hide poistaa koordinaatit heti eikä piilossa kuljettua näytetä jälkikäteen', () => {
  const { engine, event, say } = setup(on({ delaySeconds: 60 }));
  event({ type: 'location', lat: north(1000), lon: HOME.lon }, 0); engine.tick(60_000);
  event({ type: 'location', lat: north(1050), lon: HOME.lon }, 61_000);
  say('m', '!map hide', 62_000, 'mod');
  assert.deepEqual(engine.publicMap(0), { position: null, route: [], pins: [] });
  event({ type: 'location', lat: north(1100), lon: HOME.lon }, 63_000);
  say('m', '!map show', 64_000, 'mod'); engine.tick(500_000);
  assert.equal(engine.publicMap(0).route.flat().length, 1);
});

test('kartta pois päältä: sijaintia ei tallenneta lainkaan, akku toimii', () => {
  const { engine, event } = setup();
  event({ type: 'location', lat: 60, lon: 24, battery: 55 }); engine.tick(999_999);
  assert.equal(engine.save().location.route.length, 0);
  assert.equal(engine.publicState(0).info.battery!.percent, 55);
});

test('suunta lasketaan liikkeestä, tuki jättää pisteen ja reitti vanhenee', () => {
  const { engine, event } = setup(on());
  event({ type: 'location', lat: north(1000), lon: HOME.lon }, 1); event({ type: 'location', lat: north(1050), lon: HOME.lon }, 1);
  engine.tick(1);
  assert.equal(engine.publicMap(0).position!.heading, 0);
  event({ type: 'sub', name: 'a', months: 1 }, 1);
  assert.equal(engine.publicMap(0).pins.length, 1);
  engine.tick(13 * 3600_000);
  assert.deepEqual(engine.publicMap(0), { position: null, route: [], pins: [] });
});

test('nopeus: kävely, paikallaan olo ja vanheneminen', () => {
  const { engine, event } = setup(on());
  const speed = (t: number) => { engine.tick(t); return engine.publicState(t).speedKmh; };
  assert.equal(speed(0), null);
  for (let s = 0; s <= 40; s++) event({ type: 'location', lat: north(1000 + s * 1.5), lon: HOME.lon }, s * 1000);
  assert.equal(speed(40_000), 5.4);
  for (let s = 41; s <= 80; s++) event({ type: 'location', lat: north(1060 + (s % 2)), lon: HOME.lon }, s * 1000);
  assert.equal(speed(80_000), 0);
  // Auto, ja harva päivitys 30 sekunnin välein
  for (let i = 0; i < 4; i++) event({ type: 'location', lat: north(2000 + i * 833.3), lon: HOME.lon }, 200_000 + i * 30_000);
  assert.equal(speed(290_000), 100);
  assert.equal(speed(290_000 + 61_000), 0);
  assert.equal(speed(290_000 + 601_000), null);
});

test('nopeutta ei näytetä yksityisyysalueella, piilotettuna, ennen viivettä eikä GPS-hypystä', () => {
  const { engine, event, say } = setup(on({ delaySeconds: 60 }));
  const speed = (t: number) => { engine.tick(t); return engine.publicState(t).speedKmh; };
  for (let s = 0; s <= 10; s++) event({ type: 'location', lat: north(1000 + s * 2), lon: HOME.lon }, s * 1000);
  assert.equal(speed(59_000), null);
  assert.equal(speed(70_000), 7.2);
  event({ type: 'location', lat: north(60_000), lon: HOME.lon }, 71_000);
  assert.equal(speed(131_000), 7.2);
  say('m', '!map hide', 131_000, 'mod'); assert.equal(speed(131_000), null);
  say('m', '!map show', 132_000, 'mod'); assert.equal(speed(132_000), null);
  event({ type: 'location', lat: north(1000), lon: HOME.lon }, 133_000); event({ type: 'location', lat: north(1010), lon: HOME.lon }, 135_000);
  event({ type: 'location', lat: north(0), lon: HOME.lon }, 136_000);
  assert.equal(speed(195_000), 18);
  assert.equal(speed(196_000), null);
});

const hotel = { map: { enabled: true, delaySeconds: 0, decimals: 5, privacyZones: [{ lat: 10, lon: 10, radiusM: 100 }] } };

test('majoitus: striimin lähtöpaikka piilotetaan itsestään, vaikka sitä ei ole lisätty asetuksiin', () => {
  for (const r of [0, 0.5, 0.999]) {
    const { engine, event } = setup(hotel, undefined, () => r);
    for (let m = 0; m <= 400; m += 20) { event({ type: 'location', lat: north(m), lon: HOME.lon }, m * 1000); engine.tick(m * 1000); }
    assert.deepEqual(engine.publicMap(0), { position: null, route: [], pins: [] });
    assert.equal(engine.publicState(400_000).speedKmh, null);
    event({ type: 'location', lat: north(900), lon: HOME.lon }, 900_000); engine.tick(900_000);
    assert.ok(engine.publicMap(0).position, 'kauempana kartta näkyy');
    // Sama hotelli illalla, myös hubin uudelleenkäynnistyksen jälkeen.
    const b = setup(hotel, JSON.parse(JSON.stringify(engine.save())));
    b.event({ type: 'location', lat: north(0), lon: HOME.lon }, 10 * 3600_000); b.engine.tick(10 * 3600_000);
    assert.equal(b.engine.publicMap(0).position, null);
  }
});

test('!start ja lähetyksen alku Kickissä piilottavat paikan, vaikka puhelin olisi lähettänyt koko yön', () => {
  for (const begin of ['start', 'live'] as const) {
    const { engine, event, say } = setup(on({ startZoneM: 400 }));
    event({ type: 'location', lat: north(5000), lon: HOME.lon }, 0);
    for (let h = 1; h <= 9; h++) event({ type: 'location', lat: north(9000), lon: HOME.lon }, h * 3600_000);
    if (begin === 'start') say('o', '!start', 9 * 3600_000, 'owner'); else event({ type: 'live', on: true }, 9 * 3600_000);
    engine.tick(9 * 3600_000);
    assert.equal(engine.publicMap(0).position, null, begin);
    assert.ok(!JSON.stringify(engine.publicMap(0)).includes(String(north(9000)).slice(0, 7)), 'ei jää reittiin');
  }
});

test('Piilota tämä paikka: poistaa myös jo näkyneen reitin, eikä paljasta koordinaatteja striimaajan näkymässä', () => {
  const { engine, event } = setup(on());
  assert.equal(engine.location.hideHere(0, false), false, 'ilman sijaintia ei luvata liikoja');
  for (let m = 1000; m <= 3000; m += 100) { event({ type: 'location', lat: north(m), lon: HOME.lon }, m); engine.tick(m); }
  assert.equal(engine.location.hideHere(3000, false), true);
  const pts = engine.publicMap(0).route.flat();
  assert.ok(pts.length > 5 && pts.every((p) => p[1] < north(2500)));
  assert.equal(engine.publicMap(0).position, null);
  const dash = engine.dashboard(3000);
  assert.equal(dash.location, 'private'); assert.equal(dash.safePlaces, 1);
  assert.ok(!JSON.stringify(dash).includes('60.'));
  engine.location.clearSafePlaces(1_210_000);
  event({ type: 'location', lat: north(3010), lon: HOME.lon }, 4000); engine.tick(4000);
  assert.ok(engine.publicMap(0).position);
});

test('kaupunki ja sää pysyvät kotona, piilotettuna ja uudelleenkäynnistyksen yli, mutta kartta ei näy', () => {
  const { engine, event, say } = setup(on({ delaySeconds: 60 }));
  event({ type: 'location', lat: HOME.lat, lon: HOME.lon }, 0);
  engine.tick(0); assert.ok(engine.location.areaPoint, 'kaupunki ja sää tulevat heti');
  engine.tick(60_000); assert.equal(engine.publicMap(0).position, null);
  event({ type: 'place', city: 'Helsinki', country: 'Suomi', tz: 'Europe/Helsinki' }, 60_000); event({ type: 'weather', tempC: -3, text: 'lumisadetta' }, 60_000);
  say('m', '!map hide', 61_000, 'mod');
  const b = setup(on(), JSON.parse(JSON.stringify(engine.save()))).engine;
  for (const e of [engine, b]) {
    assert.equal(e.publicMap(0).position, null);
    assert.equal(e.publicState(62_000).info.place, 'Helsinki, Suomi');
    assert.equal(e.publicState(62_000).info.weather, '-3 °C, lumisadetta');
    assert.ok(!JSON.stringify([e.publicState(62_000), e.dashboard(62_000)]).includes(String(HOME.lat)));
  }
  assert.equal(b.publicState(4 * 3600_000).info.weather, null, 'vanhaa säätä ei näytetä');
});

test('haja-asutus: kolmen kilometrin alue peittää myös naapuriteiden risteykset', () => {
  for (const [area, hidden] of [['town', 450], ['rural', 2900]] as const) {
    const { engine, event } = setup(on());
    event({ type: 'location', lat: north(20_000), lon: HOME.lon }, 0);
    assert.ok(engine.location.hideHere(0, false, area));
    for (const m of [0, hidden, -hidden]) assert.equal(engine.location.isPrivate([HOME.lon, north(20_000 + m)]), true, `${area} ${m}`);
    assert.equal(engine.location.isPrivate([HOME.lon, north(20_000 + hidden * 2.5)]), false);
  }
});

test('kompassi näkyy aina, mutta ei paljasta käännöksiä piilotetulla alueella', () => {
  const { engine, event, say } = setup(on());
  const go = (m: number, east: number, t: number) => { event({ type: 'location', lat: north(m), lon: HOME.lon + east }, t); engine.tick(t); return engine.publicState(t).heading; };
  go(1000, 0, 0); assert.equal(go(1000, 0.002, 60_000), 90);
  for (const [m, e] of [[100, 0.001], [50, 0], [0, -0.001], [-50, 0.002]] as const) assert.equal(go(m, e, 70_000), 0, 'nollassa kotona');
  go(1000, 0, 100_000); assert.equal(go(1000, 0.002, 160_000), 90);
  say('m', '!map hide', 161_000, 'mod');
  assert.equal(go(1000, 0.004, 200_000), 0, 'nollassa piilotettuna');
  assert.equal(engine.publicState(200_000).speedKmh, null);
  assert.equal(setup().engine.publicState(0).heading, null);
});

// Koti, jota ei ole lisätty asetuksiin, 5 km päässä muista alueista.
const walkHome = (o: { zone?: number; delay?: number; random?: number } = {}) => {
  const s = setup(on({ startZoneM: o.zone ?? 400, delaySeconds: o.delay ?? 0 }), undefined, () => o.random ?? 0.5);
  const home = north(9000);
  for (let m = 5000, t = 1; m <= 9000; m += 50, t++) { s.event({ type: 'location', lat: north(m), lon: HOME.lon }, t * 1000); s.engine.tick(t * 1000); }
  const metres = () => Math.min(...s.engine.publicMap(0).route.flat().map((p) => Math.abs(p[1] - home) * 111_195));
  return { ...s, metres };
};
test('lopetusruutu ei näytä kotia, vaikka sitä ei olisi lisätty asetuksiin', () => {
  for (const random of [0, 0.5, 0.999]) for (const zone of [0, 400]) {
    const { engine, event, say, metres } = walkHome({ zone, random });
    event({ type: 'sub', name: 'a', months: 1 }, 81_000);
    assert.ok(metres() < 1, 'ennen lopetusta reitti ulottuu kotiin');
    say('o', '!stop', 82_000, 'owner');
    assert.equal(engine.publicMap(0).position, null);
    assert.ok(metres() >= 500, `reitti loppuu ${metres()} m päähän`);
    assert.ok(engine.publicMap(0).route.flat().length > 5, 'muu reitti näkyy');
    assert.deepEqual(engine.publicMap(0).pins, []);
    // Myös levyltä ladattuna.
    const b = setup(on(), JSON.parse(JSON.stringify(engine.save())));
    assert.deepEqual(b.engine.publicMap(0), engine.publicMap(0));
  }
});
test('kotimatka lopetuksen jälkeen ja viiveessä olevat pisteet eivät tule kartalle', () => {
  const { engine, event, say } = walkHome({ delay: 60 });
  say('o', '!stop', 82_000, 'owner');
  const before = JSON.stringify(engine.publicMap(0));
  for (let m = 9000, t = 90; m <= 14_000; m += 50, t++) { event({ type: 'location', lat: north(m), lon: HOME.lon }, t * 1000); engine.tick(t * 1000); }
  engine.tick(400_000);
  assert.equal(JSON.stringify(engine.publicMap(0)), before);
  const b = setup(on({ delaySeconds: 60 }), JSON.parse(JSON.stringify(engine.save())));
  b.event({ type: 'location', lat: north(20_000), lon: HOME.lon }, 401_000); b.engine.tick(500_000);
  assert.equal(JSON.stringify(b.engine.publicMap(0)), before, 'myös uudelleenkäynnistyksen jälkeen');
});
test('lähtöpaikka piilotetaan, vaikka puhelin alkaa lähettää vasta liven alettua', () => {
  const { engine, event } = setup(on({ startZoneM: 400 }));
  event({ type: 'location', lat: north(5000), lon: HOME.lon }, 0);
  event({ type: 'live', on: true }, 30 * 60_000);
  event({ type: 'location', lat: north(9000), lon: HOME.lon }, 31 * 60_000); engine.tick(31 * 60_000);
  assert.equal(engine.publicMap(0).position, null);
});
test('automaattiset piilotukset eivät syrjäytä itse lisättyä', () => {
  const { engine, event } = setup(on({ startZoneM: 400 }));
  event({ type: 'location', lat: north(5000), lon: HOME.lon }, 0);
  engine.location.hideHere(0, false);
  for (let i = 1; i <= 40; i++) { event({ type: 'location', lat: north(5000 + i * 2000), lon: HOME.lon }, i * 1000); event({ type: 'live', on: true }, i * 1000); }
  assert.equal(engine.location.safePlaces, 1);
  assert.equal(engine.location.isPrivate([HOME.lon, north(5000)]), true);
});

test('matka on kaikki liikkuminen yhteensä, eikä kyyti lisää askelia', () => {
  const { engine, event } = setup(on());
  event({ type: 'health', steps: 5000 }, 0);
  let m = 2000, t = 0;
  const move = (perSecond: number, seconds: number) => { for (let i = 0; i < seconds; i++) { m += perSecond; t += 1000; event({ type: 'location', lat: north(m), lon: HOME.lon }, t); engine.tick(t); } };
  move(1.4, 720); // kävely 5 km/h, noin 1 km
  move(14, 720); // bussi 50 km/h, noin 10 km
  const { km } = engine.publicState(t).summary;
  assert.ok(Math.abs(km - 11) <= 0.3, `matka ${km}`);
  assert.equal(engine.publicState(t).health.steps, 5000);
});

test('ilman piilotettua kotia kartta on pois, mutta kaupunki ja kompassi tulevat', () => {
  const { engine, event } = setup({});
  assert.equal(engine.publicState(0).heading, null, 'ei puhelinta, ei kompassia');
  event({ type: 'location', lat: 60.2, lon: 24.9 }, 0); event({ type: 'location', lat: 60.2005, lon: 24.9 }, 30_000);
  engine.tick(30_000); assert.deepEqual(engine.location.areaPoint, [24.9, 60.2005]);
  engine.tick(200_000);
  assert.deepEqual(engine.location.areaPoint, [24.9, 60.2005]);
  const s = engine.publicState(200_000);
  assert.deepEqual([s.heading, s.speedKmh, s.summary.km], [0, null, setup({}).engine.publicState(0).summary.km]);
  assert.deepEqual(engine.publicMap(0), { position: null, route: [], pins: [] });
  assert.ok(!JSON.stringify([s, engine.publicMap(0), engine.dashboard(200_000)]).includes('60.2'));
});

test('testikartta näyttää vain keksityn paikan ja loppuu itsestään', () => {
  const { engine, event, say } = setup(on());
  event({ type: 'location', lat: HOME.lat, lon: HOME.lon }, 0); engine.tick(1);
  assert.equal(engine.publicMap(0).position, null);
  assert.match(engine.test('map', 1000), /Senaatintori/);
  engine.tick(8000); event({ type: 'location', lat: HOME.lat, lon: HOME.lon }, 8000); engine.tick(8001);
  const map = engine.publicMap(0);
  assert.ok(map.position && map.route[0]!.length > 1);
  for (const [lon, lat] of [map.position.point, ...map.route.flat()]) assert.ok(Math.abs(lat - 60.1697) < 0.002 && Math.abs(lon - 24.952) < 0.003);
  say('o', '!map hide', 9000, 'owner'); assert.equal(engine.publicMap(0).position, null);
  assert.match(engine.test('map', 9000), /piilotettu/);
  say('o', '!map show', 10_000, 'owner'); engine.test('map', 10_000); engine.tick(60_000);
  assert.deepEqual([engine.publicMap(0).position, engine.save().location?.route], [null, []]);
});

test('laturi ja mobiiliyhteys tulevat myös ilman GPS-paikkaa', () => {
  assert.deepEqual(parseStatus({ battery: 80, charging: true, net: '5G', signal: 3 }, 0), { battery: 80, charging: true, net: '5G', signal: 3 });
  assert.deepEqual(parseStatus({ lat: 60, lon: 24, acc: 3000, battery: 80, charging: false }, 0), { battery: 80, charging: false }, 'epätarkka paikka');
  for (const bad of [null, {}, { net: '<b>', signal: 9 }, { net: 'Operaattori Oy' }, { battery: 50, tst: 0, _type: 'location' }]) assert.equal(parseStatus(bad, 1e9), null);
  const { engine, event } = setup(on());
  event({ type: 'phone', battery: 80, charging: false, net: '4G', signal: 2 }, 0);
  event({ type: 'phone', battery: 80, charging: true }, 5000);
  const info = (t: number) => engine.publicState(t).info;
  assert.deepEqual([info(5000).battery!.charging, info(5000).net], [true, { type: '4G', bars: 2, stale: false }]);
  assert.equal(info(100_000).net!.stale, true);
  assert.equal(info(700_000).net, null);
});

test('striimaajan näkymä erottaa puhelimen yhteyden ja GPS:n', () => {
  const { engine, event } = setup(on());
  event({ type: 'phone', battery: 80, charging: true, net: 'Wi-Fi', signal: 4 }, 1000);
  assert.deepEqual([engine.dashboard(1000).phoneAt, engine.dashboard(1000).gpsAt], [1000, null]);
  event({ type: 'location', lat: 60.2, lon: 24.9 }, 2000);
  event({ type: 'phone', battery: 80 }, 200_000); engine.tick(200_000);
  assert.deepEqual([engine.dashboard(200_000).phoneAt, engine.dashboard(200_000).gpsAt], [200_000, 2000]);
});

test('piilotettu kartta ei estä kaupunkia ja säätä, eikä piilossa kuljettua näytetä myöhemmin', () => {
  const { engine, event, say } = setup(on());
  say('o', '!map hide', 0, 'owner');
  for (let t = 0; t <= 300_000; t += 10_000) { event({ type: 'location', lat: 60.5 + t / 1e8, lon: 25.5 }, t); engine.tick(t); }
  assert.ok(engine.location.areaPoint, 'kaupunki ja sää saavat paikan');
  say('o', '!map show', 300_000, 'owner');
  for (let t = 301_000; t <= 320_000; t += 1000) engine.tick(t);
  assert.deepEqual(engine.publicMap(0), { position: null, route: [], pins: [] });
});

test('kodin piilottaminen napista kytkee kartan, ja koti pysyy piilossa', () => {
  const { engine, event } = setup();
  const walk = (lat: number, from: number) => { for (let t = from; t <= from + 400_000; t += 10_000) { event({ type: 'location', lat, lon: 25.5 }, t); engine.tick(t); } };
  walk(60.5, 0);
  assert.equal(engine.dashboard(400_000).location, 'off'); assert.equal(engine.publicMap(0).position, null);
  assert.equal(engine.location.hideHere(400_000, false), true);
  assert.equal(engine.dashboard(400_000).location, 'private');
  walk(60.5, 400_000); assert.deepEqual(engine.publicMap(0), { position: null, route: [], pins: [] });
  walk(60.55, 810_000); assert.equal(engine.dashboard(1_210_000).location, 'visible'); assert.ok(engine.publicMap(0).position);
  engine.location.clearSafePlaces(1_210_000); assert.equal(engine.publicMap(0).position, null, 'ilman piilotettua kotia kartta on taas pois');
});

test('puhelin kertoo, miksi paikkaa ei tule, ja syy poistuu, kun paikka löytyy', () => {
  assert.deepEqual(parseStatus({ battery: 80, gps: 'weak', gpsAcc: 450 }, 0), { battery: 80, gps: { why: 'weak', meters: 450 } });
  assert.deepEqual(parseStatus({ battery: 80, gps: '<b>x' }, 0), { battery: 80 });
  const { engine, event } = setup(on());
  event({ type: 'phone', battery: 80, gps: { why: 'off', meters: null } }, 1000);
  assert.equal(engine.dashboard(1000).gpsTrouble?.why, 'off');
  event({ type: 'location', lat: 60.2, lon: 24.9 }, 2000);
  assert.equal(engine.dashboard(2000).gpsTrouble, null);
});

test('striimaajalle ei luvata karttaa ennen kuin katsojat näkevät sen', () => {
  const { engine, event } = setup(on({ delaySeconds: 120 }));
  const at = (t: number) => { event({ type: 'location', lat: 60.5, lon: 25.5 }, t); engine.tick(t); };
  at(0); event({ type: 'location', lat: 60.6, lon: 25.5 }, 1000); engine.tick(1000);
  assert.equal(engine.dashboard(1000).location, 'soon'); assert.equal(engine.publicMap(0).position, null);
  for (let t = 10_000; t <= 200_000; t += 10_000) { event({ type: 'location', lat: 60.6, lon: 25.5 }, t); engine.tick(t); }
  assert.equal(engine.dashboard(200_000).location, 'visible'); assert.ok(engine.publicMap(0).position);
});

test('kartan saa näkyviin ilman yhtään suojaa, mutta vain striimaajan omasta valinnasta', () => {
  const { engine, event, say } = setup();
  const stay = (lat: number, from: number, to: number) => { for (let t = from; t <= to; t += 10_000) { event({ type: 'location', lat, lon: 25.5 }, t); engine.tick(t); } };
  stay(60.5, 0, 200_000);
  assert.equal(engine.publicMap(0).position, null);
  say('m', '!map show', 200_000, 'mod'); assert.equal(engine.dashboard(200_000).location, 'off', 'moderaattori ei avaa');
  assert.equal(engine.location.open(200_000, true), true);
  stay(60.5, 210_000, 400_000);
  assert.ok(engine.publicMap(0).position, 'näkyy myös lähtöpaikassa'); assert.equal(engine.dashboard(400_000).location, 'visible');
  event({ type: 'live', on: true }, 400_000); stay(60.5, 410_000, 600_000);
  assert.ok(engine.publicMap(0).position, 'liven alku ei piilota sitä uudelleen');
  say('m', '!map hide', 600_000, 'mod'); assert.equal(engine.publicMap(0).position, null);
  // Suojan voi ottaa käyttöön milloin vain, ja se voittaa avauksen.
  engine.location.open(600_000, true); stay(60.5, 610_000, 800_000); assert.ok(engine.publicMap(0).position);
  engine.location.hideHere(800_000, false); assert.deepEqual(engine.publicMap(0), { position: null, route: [], pins: [] });
});

test('lopetusruutu ei näytä kotia, vaikka striimaaja näytti sen kartalla', () => {
  const { engine, event, say } = setup({ map: { delaySeconds: 0, decimals: 5 } });
  event({ type: 'location', lat: 60.5, lon: 25.5 }, 0); engine.tick(0);
  engine.location.open(0, true);
  let t = 10_000;
  for (let m = 0; m <= 5000; m += 50, t += 10_000) { event({ type: 'location', lat: 60.5 + m / 111_195, lon: 25.5 }, t); engine.tick(t); }
  const near = (p: [number, number], lat: number) => Math.abs(p[1] - lat) * 111_195 < 500;
  assert.ok(engine.publicMap(0).route.flat().some((p) => near(p, 60.5)), 'livessä koti näkyi');
  say('o', '!stop', t, 'owner'); engine.tick(t);
  const route = engine.publicMap(0).route.flat();
  assert.ok(route.length > 10); assert.ok(!route.some((p) => near(p, 60.5) || near(p, 60.5 + 5000 / 111_195)));
});

test('keräyksen lopetus unohtaa tiedot heti, eikä uusia oteta vastaan', () => {
  const a = setup(on());
  const feed = (h: ReturnType<typeof setup>, t: number) => {
    h.event({ type: 'location', lat: 60.5, lon: 25.5 }, t); h.event({ type: 'phone', battery: 80, net: '5G' }, t); h.event({ type: 'health', heartRate: 90, steps: 500 }, t);
    h.event({ type: 'place', city: 'Tampere', country: 'Suomi', tz: null }, t); h.engine.tick(t);
  };
  feed(a, 0); assert.ok(a.engine.publicMap(0).position);
  const empty = (h: ReturnType<typeof setup>, t: number) => {
    const s = h.engine.publicState(t), d = h.engine.dashboard(t);
    assert.deepEqual([h.engine.publicMap(0).position, s.info.battery, s.info.net, s.info.place, s.info.weather, s.health.heartRate, s.health.steps, d.phoneAt, d.gpsAt, d.collecting, h.engine.location.areaPoint], [null, null, null, null, null, null, null, null, null, false, null]);
  };
  a.engine.collect(false, 1000); empty(a, 1000); feed(a, 2000); empty(a, 2000);
  const b = setup(on(), structuredClone(a.engine.save())); feed(b, 3000); empty(b, 3000);
  b.engine.collect(true, 4000); feed(b, 5000); assert.ok(b.engine.publicMap(0).position); assert.equal(b.engine.publicState(5000).health.heartRate, 90);
});

test('Näytä kartta näyttää heti paikan, joka on jo odottanut viiveen', () => {
  const off = { map: { delaySeconds: 120 } };
  const walk = (g: ReturnType<typeof setup>['engine']['location'], from: number, to: number, lat: (t: number) => number) => { for (let t = from; t <= to; t += 10_000) { g.push(lat(t), 25.5, t); g.tick(t); } };
  const a = setup(off).engine.location;
  walk(a, 0, 300_000, (t) => 60.5 + (t * 3) / 1e9); assert.equal(a.publicMap().position, null);
  assert.ok(a.open(300_000, true));
  const seen = a.publicMap().position!.point[1];
  assert.ok(Math.abs(seen - (60.5 + (180_000 * 3) / 1e9)) < 1e-4, 'näkyvä paikka on yhä kaksi minuuttia vanha');
  // Alle viiveen vanhaa paikkaa ei näytetä.
  const b = setup(off).engine.location; walk(b, 0, 60_000, () => 60.5); b.open(60_000, true); assert.equal(b.publicMap().position, null);
  // Piilossa käyty paikka ei paljastu, jos puhelin on jo muualla. Samassa kohdassa kartta aukeaa heti.
  const c = setup(off).engine.location; c.open(0, true); c.setHidden(true);
  walk(c, 0, 200_000, () => 60.5); c.push(60.52, 25.5, 210_000); c.tick(210_000); c.open(210_000, true); assert.equal(c.publicMap().position, null);
  const d = setup(off).engine.location; d.setHidden(true); walk(d, 0, 200_000, () => 60.5); d.open(200_000, true); assert.ok(d.publicMap().position);
  // Suojattu koti ei paljastu, jos puhelin on jo siirtynyt alueen sisällä muualle.
  const e = setup(off).engine.location; walk(e, 0, 200_000, () => 60.5); e.hideHere(200_000, false);
  e.push(60.502, 25.5, 205_000); e.tick(205_000); e.open(205_000, true); assert.equal(e.publicMap().position, null);
});

test('Näytä kartta toimii myös, jos sen painaa ennen kuin puhelimen paikka on tullut', () => {
  const saved = () => { const h = setup(on()).engine.location; h.push(60.5, 25.5, 0); h.hideHere(0, false); return structuredClone(h.toJSON()); };
  const run = (act: (g: ReturnType<typeof setup>['engine']['location']) => void, at = 2000) => {
    const h = setup(on()), g = new (h.engine.location.constructor as any)({ ...h.engine.location['cfg' as never] as object, delaySeconds: 0 }, saved(), () => 0.5) as typeof h.engine.location;
    act(g); g.push(60.5, 25.5, at); g.tick(at); return g.status(at);
  };
  assert.equal(run(() => {}), 'private');
  assert.equal(run((g) => g.open(1000, true)), 'visible');
  assert.equal(run((g) => { g.open(1000, true); g.setHidden(true); g.setHidden(false); }), 'private', 'piilotus peruu odottavan avaamisen');
  assert.equal(run((g) => g.open(1000, true), 20 * 60_000), 'private', 'vanha painallus ei avaa mitään');
});

test('kääntyminen on reaaliaikainen vain, kun kartta näkyy eikä puhelin ole suojatussa paikassa', () => {
  const g = setup({ map: { delaySeconds: 60 } }).engine.location;
  g.move({ deg: 90, kmh: 5.24 }, 0); assert.equal(g.live(0).deg, null);
  for (let t = 0; t <= 70_000; t += 10_000) { g.push(60.5, 25.5, t); g.tick(t); }
  g.open(70_000, true); g.move({ deg: 120, kmh: 5.24 }, 71_000);
  assert.equal(g.live(71_000).deg, 120, 'ei odota kartan viivettä');
  assert.equal(g.live(71_000 + 4 * 60_000).deg, null, 'vanha suunta ei jää päälle');
  g.setHidden(true); assert.equal(g.live(71_000).deg, null); assert.equal(g.publicHeading, 0); g.setHidden(false);
  g.open(72_000, true); assert.equal(g.live(72_000).deg, 120);
  assert.equal(g.live(72_000).kmh, 5.2); assert.equal(g.live(72_000 + 50_000).kmh, null, 'vanha nopeus ei jää päälle');
  // Puhelin on jo kotona, mutta kartta näyttää vielä matkaa sinne.
  const home = setup({ map: { delaySeconds: 60, enabled: true, startZoneM: 0, privacyZones: [{ lat: 60.6, lon: 25.5, radiusM: 300 }] } }).engine.location;
  home.push(60.5, 25.5, 0); home.tick(61_000); assert.ok(home.publicMap().position);
  home.push(60.6, 25.5, 62_000); home.move({ deg: 200, kmh: 5.24 }, 62_000); assert.deepEqual(home.live(62_000), { deg: null, kmh: null });
});

test('pakotettu sulkeminen: hiljentyneen sovelluksen tiedot poistuvat, ja lyhyt katko ei haittaa', () => {
  const h = setup(on()), e = h.engine, MIN = 60_000;
  const app = (t: number) => { e.heardApp(t); h.event({ type: 'location', lat: 60.5, lon: 25.5, battery: 80 }, t); h.event({ type: 'health', heartRate: 90, steps: 500 }, t); h.event({ type: 'place', city: 'Tampere', country: 'Suomi', tz: null }, t); e.tick(t); };
  const seen = (t: number) => { e.tick(t); const s = e.publicState(t); return [e.publicMap(t).position !== null, s.info.battery !== null, s.info.place !== null, s.health.steps !== null, s.heading !== null]; };
  app(0);
  assert.deepEqual(seen(2 * MIN), [true, true, true, true, true], 'tunneli tai hissi');
  assert.deepEqual(seen(4 * MIN), [true, false, true, false, true], 'kellari ilman nettiä: kartta ja kaupunki jäävät');
  assert.deepEqual(seen(31 * MIN), [false, false, false, false, false]);
  app(35 * MIN); assert.deepEqual(seen(35 * MIN), [true, true, true, true, true], 'palaa heti, kun sovellus palaa');
  // Muun ohjelman harva lähetys ei katoa, vaikka sovellusta on käytetty aiemmin.
  h.event({ type: 'phone', battery: 70 }, 80 * MIN); assert.equal(e.publicState(90 * MIN).info.battery?.percent, 70);
});

test('overlay saa reitistä vain uudet pisteet, ja lopputulos on sama kuin koko reitti', () => {
  const h = setup(on()), e = h.engine;
  const room = new Room({ engine: () => e, role: (k) => k as never });
  let map: any = null, full = 0, steps = 0, biggest = 0;
  const view = room.join({ close() {}, send(t) {
    const m = JSON.parse(t);
    if (m.type === 'map') { map = m.map; full++; }
    if (m.type === 'step') { map.route.at(-1)?.push(...m.step.add); map.position = m.step.position; steps++; biggest = Math.max(biggest, t.length); }
  } });
  view.message('{"type":"auth","key":"overlay"}');
  const panel: string[] = [], p = room.join({ close() {}, send: (t) => { panel.push(JSON.parse(t).type); } }); p.message('{"type":"auth","key":"control"}');
  for (let i = 0; i < 900; i++) {
    const now = i * 10_000;
    h.event({ type: 'location', lat: 60.5 + i * 1e-4, lon: 25.5 }, now);
    if (i === 300) e.location.setHidden(true);
    if (i === 310) e.location.open(now, true);
    if (i === 600) e.location.addPin();
    e.tick(now); room.broadcast(now);
    assert.deepEqual(map, JSON.parse(JSON.stringify(e.publicMap(now))), `kierros ${i}`);
  }
  assert.ok(map.route.flat().length > 300 && steps > 500 && full < 25, `${map.route.flat().length} pistettä, ${steps} osaa, ${full} kokonaista`);
  assert.ok(biggest < 400); assert.ok(!panel.includes('map') && !panel.includes('step'));
  view.closed(); p.closed();
});

test('ravintola: kartta jää viimeiseen paikkaan ilman GPS:ää, myös palvelimen käynnistyttyä uudelleen', () => {
  const MIN = 60_000, h = setup(on()), e = h.engine;
  for (let i = 0; i < 5; i++) { h.event({ type: 'location', lat: 60.5 + i * 1e-3, lon: 25.5 }, i * 10_000); e.tick(i * 10_000); }
  const spot = e.publicMap(MIN).position; assert.ok(spot);
  const inside = (x: typeof e, from: number, to: number) => { for (let t = from; t < to; t += 30_000) { x.heardApp(t); x.handle({ id: `r${t}`, source: 'demo', type: 'phone', battery: 70, gps: { why: 'none', meters: null } } as never, t); x.tick(t); } };
  inside(e, MIN, 90 * MIN);
  assert.deepEqual(e.publicMap(90 * MIN).position, spot); assert.equal(e.dashboard(90 * MIN).location, 'last');
  const saved = () => JSON.parse(JSON.stringify(e.save())), again = (c = on()) => setup(c, saved()).engine;
  const fresh = again(); fresh.heardApp(90 * MIN); fresh.tick(90 * MIN);
  assert.deepEqual(fresh.publicMap(90 * MIN).position, spot, 'uudelleenkäynnistys');
  const zone = { map: { ...on().map, privacyZones: [{ lat: 60.504, lon: 25.5, radiusM: 300 }] } };
  assert.equal(again(zone as never).publicMap(90 * MIN).position, null, 'uusi suojattu alue');
  fresh.tick(130 * MIN); assert.equal(fresh.publicMap(130 * MIN).position, null, 'yli kahden tunnin tauko');
  e.location.setHidden(true); assert.equal(again().publicMap(90 * MIN).position, null, 'piilotettu ei palaa');
  e.location.setHidden(false); assert.equal(again().publicMap(90 * MIN).position, null, 'avaus ei tuo vanhaa paikkaa');
});

test('lopetus ja lopetusruutu: paikka ei palaa uudelleenkäynnistyksessä', () => {
  for (const end of ['collect', 'finish'] as const) {
    const h = setup(on()), e = h.engine;
    for (let i = 0; i < 5; i++) { h.event({ type: 'location', lat: 60.5 + i * 1e-3, lon: 25.5 }, i * 10_000); e.tick(i * 10_000); }
    if (end === 'collect') e.collect(false, 60_000); else e.location.finish(60_000);
    const again = setup(on(), JSON.parse(JSON.stringify(e.save()))).engine;
    again.collect(true, 61_000); again.tick(61_000); assert.equal(again.publicMap(61_000).position, null, end);
  }
});

test('viiveen kanssa epätarkka paikka antaa kaupungin ja sään, mutta ei koskaan karttaa', () => {
  const MIN = 60_000, h = setup(on({ delaySeconds: 120 })), e = h.engine;
  const room = new Room({ engine: () => e, role: (k) => k as never });
  const weak = (t: number, acc = 600) => room.phone({ lat: 61.5, lon: 23.76, acc, gps: 'weak', gpsAcc: acc, battery: 70, run: 1 }, t);
  const nowhere = (t: number) => { const m = e.publicMap(t); assert.deepEqual([m.position, m.route.length, m.pins.length], [null, 0, 0]); };
  weak(0); e.tick(0); assert.deepEqual(e.location.areaPoint, [23.76, 61.5], 'heti'); nowhere(0);
  e.tick(2 * MIN); assert.deepEqual(e.location.areaPoint, [23.76, 61.5]); nowhere(2 * MIN);
  e.location.open(2 * MIN, true); weak(3 * MIN); e.location.addPin(); e.tick(6 * MIN); nowhere(6 * MIN);
  assert.equal(e.location.heardAt, null);
  // Vaikka puhelin olisi täsmälleen samassa kohdassa, epätarkka paikka ei avaudu kartalle napista.
  room.phone({ lat: 61.5, lon: 23.76, acc: 10, run: 1 }, 7 * MIN); e.location.open(7 * MIN, true); e.tick(7 * MIN); nowhere(7 * MIN);
  e.tick(9 * MIN); const spot = e.publicMap(9 * MIN).position; assert.deepEqual(spot?.point, [23.76, 61.5]);
  room.phone({ lat: 61.7, lon: 23.9, acc: 3000, run: 1 }, 10 * MIN); e.tick(13 * MIN); assert.deepEqual([e.location.areaPoint, e.publicMap(13 * MIN).position], [[23.76, 61.5], spot]);
  room.phone({ lat: 61.7, lon: 23.9, acc: 600, run: 1 }, 30 * MIN); e.tick(33 * MIN); assert.deepEqual(e.location.areaPoint, [23.9, 61.7]); assert.deepEqual(e.publicMap(33 * MIN).position, spot, 'kartta ei hyppää');
  // Liian epätarkka ja lopetettu keräys
  const g = setup(on()), r2 = new Room({ engine: () => g.engine, role: (k) => k as never });
  r2.phone({ lat: 61.5, lon: 23.76, acc: 9000, battery: 5 }, 0); g.engine.tick(0); assert.equal(g.engine.location.areaPoint, null);
  g.engine.collect(false, 1); r2.phone({ lat: 61.5, lon: 23.76, acc: 600 }, 2); g.engine.tick(2); assert.equal(g.engine.location.areaPoint, null);
});

test('kaupunki tulee heti, mutta kartan viive pysyy, eikä tarkka uusin paikka vuoda mihinkään', () => {
  const { engine, event } = setup(on({ delaySeconds: 120 }));
  const at = (lat: number, t: number) => { event({ type: 'location', lat, lon: 25.5 }, t); engine.tick(t); };
  at(60.5, 0); at(60.5011, 60_000); at(60.5022, 120_000);
  assert.deepEqual(engine.location.areaPoint, [25.5, 60.5022]);
  assert.deepEqual(engine.publicMap(120_000).position?.point, [25.5, 60.5], 'kartta on kaksi minuuttia jäljessä');
  for (const x of [engine.publicMap(120_000), engine.publicState(120_000), engine.dashboard(120_000), engine.location.live(120_000)]) assert.ok(!/60\.5022|60\.5011/.test(JSON.stringify(x)));
});

test('Näytä kartta pysyy näkyvissä, vaikka GPS heittää vanhojen aloitus- ja lopetuspaikkojen alueella', () => {
  const north = (m: number) => 60.5 + m / 111_195, MIN = 60_000;
  // Pahin mahdollinen siirto: alueiden reunat ovat eri kohdissa.
  let i = 0; const seeds = [0, 0, 0.5, 1];
  const g = setup(on({ startZoneM: 400 }), undefined, () => seeds[i++ % seeds.length]!).engine.location;
  g.push(north(0), 25.5, 0); g.tick(0); g.finish(1000);
  g.push(north(540), 25.5, 2000); g.finish(3000);
  assert.equal(g.publicMap().position, null);
  g.push(north(-490), 25.5, MIN); g.tick(MIN); g.open(MIN, true);
  for (let t = MIN, n = 0; n < 60; n++, t += 30_000) {
    g.push(north(-490 + (n % 2 ? 190 : 0)), 25.5, t); g.tick(t);
    assert.ok(g.publicMap().position, `katosi ${n}. paikassa`);
  }
});

test('yli kaksi tuntia vanha paikka ei vilahda kartalla, kun palvelin herää', () => {
  const H = 3600_000, a = setup(on({ startZoneM: 400 }));
  a.engine.location.open(0, true);
  a.event({ type: 'location', lat: 60.5, lon: 25.5 }, 0); a.engine.tick(0);
  assert.ok(a.engine.publicMap(0).position);
  const b = setup(on({ startZoneM: 400 }), JSON.parse(JSON.stringify(a.engine.save())));
  assert.ok(b.engine.publicMap(H).position, 'tuore paikka säilyy');
  assert.equal(b.engine.publicMap(3 * H).position, null);
});

test('oletuksena kartta näyttää paikan heti, ja näkymä kertoo lähtöpaikan piilotuksesta', () => {
  const g = setup({ map: { decimals: 5 } }).engine.location;
  g.open(0); g.push(60.5, 25.5, 0); g.tick(0);
  assert.equal(g.status(0), 'start'); assert.equal(g.publicMap().position, null);
  g.open(1000, true); assert.ok(g.publicMap().position);
  g.hideHere(2000, false); assert.equal(g.status(2000), 'private');
});

test('ilman automaattista piilotusta kartta näkyy heti myös lopetuksen jälkeen, mutta lopetusruutu ei näytä lähtö- tai lopetuspaikkaa', () => {
  const at = (m: number) => 60.5 + m / 111_195, h = setup(on({ startZoneM: 0 })), g = h.engine.location;
  let t = 0;
  const go = (from: number, to: number) => { for (let m = from; m <= to; m += 50) { h.event({ type: 'location', lat: at(m), lon: 25.5 }, t += 10_000); h.engine.tick(t); } };
  go(0, 5000); assert.ok(h.engine.publicMap(t).position);
  h.say('o', '!stop', t, 'owner'); h.engine.tick(t);
  const route = h.engine.publicMap(t).route.flat();
  assert.ok(route.length > 10); assert.equal(h.engine.publicMap(t).position, null);
  assert.ok(!route.some((p) => Math.abs(p[1] - at(0)) * 111_195 < 500 || Math.abs(p[1] - at(5000)) * 111_195 < 500));
  h.say('o', '!start', t += 200_000, 'owner'); h.say('o', '!live', t, 'owner'); go(5000, 5100);
  assert.ok(h.engine.publicMap(t).position, 'uusi striimi samasta paikasta'); assert.equal(g.status(t), 'visible');
});

test('asetusten tallennus ei pimennä karttaa, mutta uusi alue piilottaa heti', () => {
  const save = (patch: object) => {
    const a = setup(on()); a.event({ type: 'location', lat: 60.5, lon: 25.5 }, 0); a.engine.tick(0); assert.ok(a.engine.publicMap(0).position);
    a.engine.location.reset();
    const b = setup(on(patch), a.engine.save()); b.engine.takeOver(a.engine); b.engine.tick(1000);
    return b.engine;
  };
  assert.ok(save({}).publicMap(1000).position);
  assert.equal(save({ privacyZones: [{ lat: 60.5, lon: 25.5, radiusM: 300 }] }).publicMap(1000).position, null);
  const late = save({ delaySeconds: 120 }); assert.equal(late.publicMap(1000).position, null); late.tick(120_000); assert.ok(late.publicMap(120_000).position);
});

test('ilman viivettä kartta alkaa arviosta ja tarkentuu, kun GPS löytyy', () => {
  const make = (map: object) => { const h = setup(on(map)), room = new Room({ engine: () => h.engine, role: (k) => k as never }); return { ...h, room, at: (acc: number, t: number, lat = 61.5) => { room.phone({ lat, lon: 23.76, acc, run: 1 }, t); return h.engine.publicMap(t); } }; };
  const a = make({});
  const first = a.at(600, 0); assert.deepEqual(first.position?.point, [23.76, 61.5], 'heti, ilman kierrosta'); assert.deepEqual(first.route, []);
  assert.equal(a.engine.dashboard(0).location, 'rough');
  a.engine.tick(1000); assert.equal(a.engine.location.distanceM, 0); assert.ok(!JSON.stringify(a.engine.save()).includes('61.5'), 'arviota ei tallenneta');
  const exact = a.at(10, 2000, 61.503); assert.deepEqual(exact.position?.point, [23.76, 61.503]); assert.equal(exact.route.flat().length, 1); assert.equal(a.engine.location.distanceM, 0);
  assert.equal(a.engine.dashboard(2000).location, 'visible');
  assert.deepEqual(a.at(600, 20 * 60_000, 61.52).position?.point, [23.76, 61.503], 'arvio ei siirrä tarkkaa paikkaa');
  // Liian karkea, vanha, piilotettu, viiveellinen ja lopetusruutu
  assert.equal(make({}).at(1500, 0).position, null);
  const old = make({}); old.at(600, 0); old.engine.tick(11 * 60_000); assert.equal(old.engine.publicMap(11 * 60_000).position, null);
  const hid = make({}); hid.at(600, 0); hid.engine.location.setHidden(true); assert.equal(hid.engine.publicMap(1).position, null); assert.equal(hid.at(600, 2).position, null);
  assert.equal(make({ delaySeconds: 60 }).at(600, 0).position, null);
  const end = make({}); end.say('o', '!stop', 0, 'owner'); assert.equal(end.at(600, 1).position, null); assert.equal(end.engine.dashboard(1).location, 'end');
});

test('arvio ei paljasta suojattua paikkaa eikä piilotettua lähtöpaikkaa', () => {
  const near = setup(on({ privacyZones: [{ lat: 61.5, lon: 23.76, radiusM: 300 }] }), undefined, () => 0).engine.location;
  near.nearby(61.5 + 900 / 111_195, 23.76, 0, 600); assert.equal(near.publicMap().position, null, 'alue osuu arvion säteelle');
  near.nearby(61.5 + 2000 / 111_195, 23.76, 0, 600); assert.ok(near.publicMap().position);
  const start = setup(on({ startZoneM: 400 })).engine.location;
  start.nearby(61.5, 23.76, 0, 600); assert.equal(start.publicMap().position, null);
  start.open(1000, true); start.nearby(61.5, 23.76, 2000, 600); assert.ok(start.publicMap().position);
});

test('näkymä kertoo, kauanko valittua viivettä on jäljellä', () => {
  const { engine, event } = setup(on({ delaySeconds: 120 }));
  event({ type: 'location', lat: 61.5, lon: 23.76 }, 0); engine.tick(30_000);
  assert.deepEqual([engine.dashboard(30_000).location, engine.dashboard(30_000).mapWait], ['soon', 90]);
});

test('nopeus tulee GPS:stä: paikan heittely sisällä ei näytä liikettä', () => {
  const { engine } = setup(on()), room = new Room({ engine: () => engine, role: (k) => k as never });
  const at = (m: number, t: number, extra: object) => { room.phone({ lat: 61.5 + m / 111_195, lon: 23.76, acc: 40, ...extra }, t); engine.tick(t); return [engine.publicState(t).speedKmh, engine.location.live(t).kmh]; };
  // Sovellus ilman nopeutta (vanha versio) ja nopeuden kanssa
  for (let i = 0; i < 20; i++) assert.deepEqual(at(i % 2 ? 29 : 0, i * 10_000, { run: 1 }), [0, null]);
  assert.deepEqual(at(0, 200_000, { run: 1, kmh: 0 }), [0, 0]); assert.deepEqual(at(14, 210_000, { run: 1, kmh: 5 }), [0, 5]);
  assert.deepEqual(at(28, 220_000, { _type: 'location', vel: 7 }), [0, 7], 'OwnTracks');
});
