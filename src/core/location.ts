import type { Config } from './config';
import { NET_TYPES, type GpsTrouble, type MapState, type NetType, type Point } from './types';

const EARTH = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(a: Point, b: Point): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearing(a: Point, b: Point): number {
  const dLon = rad(b[0] - a[0]);
  const y = Math.sin(dLon) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export interface LocationSave {
  seeds: [number, number][];
  hidden: boolean;
  route: Point[][];
  pins: { point: Point }[];
  /** Koko matka metreinä kulkutavasta riippumatta */
  distance: number;
  lastAt: number;
  /** Itse lisätyt ja striimin alussa automaattisesti piilotetut paikat */
  safe?: { point: Point; radiusM: number; seed: [number, number]; at: number; auto: boolean }[];
  /** Kartalla näkyvä paikka, jotta kartta ei katoa, jos palvelin käynnistyy uudelleen GPS:n ollessa poikki. Poistuu samalla hetkellä kuin paikka kartalta. */
  here?: { point: Point; heading: number };
  /** Milloin puhelimesta kuultiin viimeksi. Pitkä tauko tarkoittaa uutta lähtöpaikkaa. */
  heardAt?: number;
  /** Striimi alkoi ilman tuoretta sijaintia: seuraava sijainti piilotetaan lähtöpaikkana */
  hideNext?: boolean;
  /** Striimaaja avasi kartan itse, vaikka yhtään paikkaa ei ole suojattu */
  open?: boolean;
  /** Milloin striimaaja avasi kartan napista. Lähtöpaikkaa ei silloin piiloteta itsestään. */
  shownAt?: number;
  /** Kartta avattiin ennen kuin puhelimen paikka oli tullut: suoja poistuu seuraavasta paikasta */
  showNext?: number;
  /** Poistetut suojat ja näytetty lähtöpaikka. Livessä ne saavat näkyä, lopetusruudun reitissä eivät koskaan. */
  past?: { point: Point; radiusM: number; seed: [number, number]; at: number }[];
}

const TURN_MS = 3 * 60_000, SPEED_LIVE_MS = 45_000;
const SAME_PLACE_M = 50;
const MIN_MOVE_M = 6; // pienempi liike on GPS-kohinaa
const MAX_JUMP_M = 500; // isompi hyppy katkaisee reittiviivan
const MAX_POINTS = 2000;
const SPEED_WINDOW_MS = 20_000;
const SPEED_MAX_GAP_MS = 3 * 60_000;
const SPEED_STOPPED_MS = 60_000;
const SPEED_HIDE_MS = 10 * 60_000;
const MAX_KMH = 400; // isompi on GPS-hyppy
const ROUTE_TTL_MS = 12 * 3600_000;
/** Haja-asutusalueella talo voi olla ainoa lähimailla, joten alue on paljon suurempi. */
export const SAFE_RADIUS_M = { town: 500, rural: 3000 };
const SAFE_AUTO_TTL_MS = 36 * 3600_000;
const MAX_SAFE = 30;
const SHOWN_MS = 12 * 3600_000;
const NEW_START_MS = 2 * 3600_000;
const FRESH_MS = 10 * 60_000;
/** Kartalle kelpaava tarkkuus, ja kaupunkiin ja säähän riittävä tarkkuus */
const MAX_ACCURACY_M = 200, MAX_ROUGH_M = 5000;
/** Tätä karkeampi arvio olisi kartalla väärässä kaupunginosassa */
const MAX_GUESS_M = 1000;
/** Testinapin keksitty kävely Senaatintorilla. Ei koskaan striimaajan oma paikka. */
const DEMO_WALK: Point[] = [[24.9507, 60.1693], [24.9511, 60.1697], [24.9515, 60.1701], [24.9523, 60.1702], [24.9531, 60.1702], [24.9537, 60.1698], [24.9536, 60.1693], [24.9528, 60.1691], [24.9520, 60.1690]];
const DEMO_STEP_MS = 3000;
/** Striimi loppuu usein kotiin tai hotelliin, joten lopetuspaikka piilotetaan aina vähintään näin laajalta. */
const END_RADIUS_M = 500;
/** Sisällä GPS heittää tämän verran, joten saman paikan toinen piilotus poistuu samalla painalluksella. */
const JITTER_M = 300;

/**
 * Ainoa paikka, jonka läpi sijainti pääsee overlayhin.
 * Järjestys on tärkeä: piilotus, viive, yksityisyysalue, pyöristys.
 */
export class LocationGate {
  /** `area` = kuljettu kartan ollessa piilossa: ei koskaan kartalle */
  private pending: { point: Point; at: number; area?: boolean }[] = [];
  private current: Point | null = null;
  /** Viimeisin viiveen odottanut paikka, myös yksityisyysalueella. Ei koskaan overlayhin tai paneeliin. */
  private area: Point | null = null;
  /** Milloin `area` saatiin, ja oliko kartta silloin piilossa */
  private areaAt = 0;
  private areaHidden = false;
  /** Arvio paikasta (Wi-Fi, tukiasema), kunnes GPS löytyy. Vain kun viive on 0. Ei reittiin, matkaan eikä talteen. */
  private guess: { point: Point; at: number } | null = null;
  /** Uusin paikka kaupunkia ja säätä varten ilman viivettä. Ei koskaan kartalle. */
  private city: Point | null = null;
  private heading = 0;
  private track: { point: Point; at: number }[] = [];
  private kmh = 0;
  private broken = true;
  private save: LocationSave;
  /** Viivästämätön paikka. Vain piilotusta varten: ei tallenneta eikä näytetä missään. */
  private raw: { point: Point; at: number } | null = null;
  /** Suunta puhelimen kompassista ja nopeus GPS:stä juuri nyt. Ei tallenneta. */
  private now: { deg?: number; kmh?: number; at: number } | null = null;
  /** Milloin kuultiin laitteesta, joka mittaa nopeuden itse. Silloin sitä ei lasketa paikoista, koska paikka heittelee sisällä. */
  private gaugeAt: number | null = null;
  private demo: { from: number; step: number } | null = null;
  /** Lopetusruutu: reitti ei enää kasva, joten kotimatka ei näy. */
  frozen = false;

  constructor(private cfg: Config['map'], saved: LocationSave | undefined, private random: () => number) {
    this.save = saved ?? { seeds: [], hidden: false, route: [], pins: [], distance: 0, lastAt: 0 };
    while (this.save.seeds.length < cfg.privacyZones.length) this.save.seeds.push([random(), random()]);
    const here = this.save.here;
    if (here && this.enabled && !this.save.hidden && !this.isPrivate(here.point)) { this.current = here.point; this.heading = here.heading; } else this.save.here = undefined;
  }

  /** Uudessa asennuksessa kartta on pois, kunnes striimaaja avaa sen itse tai suojaa jonkin paikan. Suoja on vapaaehtoinen. */
  get enabled() { return this.cfg.enabled || this.safePlaces > 0 || !!this.save.open; }
  get hidden() { return this.save.hidden; }
  get distanceM() { return this.save.distance; }
  toJSON() { return this.save; }

  setHidden(hidden: boolean) {
    this.save.showNext = undefined;
    this.save.hidden = hidden;
    // Piilotuksen aikaista liikettä ei näytetä jälkikäteenkään.
    for (const p of this.pending) p.area = true;
    this.cut();
  }

  reset() {
    this.save = { ...this.save, route: [], pins: [], distance: 0 };
    this.pending = [];
    this.cut();
  }

  private cut() { this.current = this.guess = null; this.save.here = undefined; this.broken = true; this.track = []; this.kmh = 0; }

  /** Nopeus pelkkänä lukuna samoista viivästetyistä pisteistä kuin kartta. Piilossa ja yksityisyysalueella null. */
  speedKmh(now: number): number | null {
    const last = this.track.at(-1);
    if (!last || this.save.hidden) return null;
    if (this.gaugeAt !== null && now - this.gaugeAt < SPEED_HIDE_MS) return 0; // oikea nopeus tulee live()-tiedosta
    const age = now - this.cfg.delaySeconds * 1000 - last.at;
    if (age > SPEED_HIDE_MS) return null;
    // Puhelin lähettää harvoin, kun se on paikallaan.
    return age > SPEED_STOPPED_MS ? 0 : this.kmh;
  }

  private measure(point: Point, at: number) {
    this.track = this.track.filter((t, i, all) => at - t.at <= SPEED_WINDOW_MS || (i === all.length - 1 && at - t.at <= SPEED_MAX_GAP_MS));
    const first = this.track[0];
    this.track.push({ point, at });
    const seconds = first ? (at - first.at) / 1000 : 0;
    if (!first || seconds < 1) return;
    const kmh = (distanceM(first.point, point) / seconds) * 3.6;
    if (kmh > MAX_KMH) { this.track = [{ point, at }]; return; }
    // Alle 1 km/h on GPS-kohinaa.
    this.kmh = kmh < 1 ? 0 : kmh < 10 ? Math.round(kmh * 10) / 10 : Math.round(kmh);
  }

  /**
   * Alueen keskipistettä siirretään satunnaisesti ja sädettä kasvatetaan saman verran.
   * Oikea alue peittyy aina kokonaan, mutta reitin katkeamiskohdista ei voi laskea kodin paikkaa.
   */
  isPrivate(p: Point, margin = 0): boolean {
    return this.cfg.privacyZones.some((z, i) => inZone([z.lon, z.lat], z.radiusM, this.save.seeds[i] ?? [0, 0], p, margin))
      || (this.save.safe ?? []).some((z) => inZone(z.point, z.radiusM, z.seed, p, margin));
  }

  get safePlaces() { return (this.save.safe ?? []).filter((z) => !z.auto).length; }
  clearSafePlaces(now: number) { this.drop((z) => !z.auto, now); }
  private drop(which: (z: NonNullable<LocationSave['safe']>[number]) => boolean, now: number) {
    const all = this.save.safe ?? [];
    this.save.safe = all.filter((z) => !which(z));
    this.remember(all.filter(which), now);
  }
  private remember(zones: { point: Point; radiusM: number; seed: [number, number] }[], now: number) {
    this.save.past = [...(this.save.past ?? []), ...zones.map(({ point, radiusM, seed }) => ({ point, radiusM: Math.max(END_RADIUS_M, radiusM), seed, at: now }))].slice(-MAX_SAFE);
  }

  /** Kartta näkyviin. Vain `here` poistaa suojan paikasta, jossa puhelin on nyt. Palauttaa false, jos asetussivun alue estää sen yhä. */
  open(now: number, here = false): boolean {
    this.save.open = true;
    if (this.save.hidden) this.setHidden(false);
    if (!here) return true;
    this.save.shownAt = now; this.save.hideNext = false;
    const p = this.raw && now - this.raw.at <= FRESH_MS ? this.raw.point : undefined;
    this.save.showNext = p ? undefined : now;
    if (!p) return true;
    const places = this.save.safe?.length;
    // Aloitus ja lopetus jättävät päällekkäisiä alueita. Jos vain yksi poistuisi, kartta katoaisi heti, kun GPS heittää viereiselle.
    if (this.isPrivate(p)) this.drop((z) => inZone(z.point, z.radiusM, z.seed, p, z.auto ? JITTER_M : 0) || distanceM(z.point, p) <= JITTER_M, now);
    // Viiveen jo odottanut paikka näkyy heti. Piilossa tai suojassa ollut kelpaa vain, jos puhelin on yhä samassa kohdassa.
    const secret = this.areaHidden || places !== this.save.safe?.length;
    if (!this.current && this.area && (!secret || distanceM(this.area, p) <= SAME_PLACE_M)) this.release(this.area, this.areaAt, now);
    return !this.isPrivate(p);
  }

  /** Piilottaa paikan, jossa puhelin on nyt. Palauttaa false, jos tuoretta sijaintia ei ole. */
  hideHere(now: number, auto: boolean, area: keyof typeof SAFE_RADIUS_M = 'town'): boolean {
    const radiusM = auto ? this.cfg.startZoneM : SAFE_RADIUS_M[area];
    if (auto && this.raw && now - this.raw.at <= FRESH_MS && (!radiusM || now - (this.save.shownAt ?? -Infinity) < SHOWN_MS)) {
      this.remember([{ point: this.raw.point, radiusM, seed: [this.random(), this.random()] }], now);
      return false;
    }
    if (!auto) this.save.shownAt = this.save.showNext = undefined;
    if (!this.raw || now - this.raw.at > FRESH_MS) { if (auto) this.save.hideNext = true; return false; }
    this.hideAt(this.raw.point, radiusM, now, auto);
    return true;
  }

  /** Striimi loppuu: lopetuspaikka pois kartalta, vaikka sitä ei olisi lisätty asetuksiin tai GPS olisi jo hiljaa. */
  finish(now: number) {
    const last = this.raw?.point ?? this.save.route.at(-1)?.at(-1);
    // Jos striimaaja on ottanut automaattisen piilotuksen pois, lopetuspaikka poistuu vain lopetusruudusta, ei seuraavan striimin kartalta.
    if (last && this.cfg.startZoneM) this.hideAt(last, Math.max(END_RADIUS_M, this.cfg.startZoneM), now, true);
    else if (last) this.remember([{ point: last, radiusM: END_RADIUS_M, seed: [this.random(), this.random()] }], now);
    const past = this.save.past ?? [];
    this.prune((p) => past.some((z) => inZone(z.point, z.radiusM, z.seed, p)));
    this.cut();
  }

  private hideAt(point: Point, radiusM: number, now: number, auto: boolean) {
    const zone = { point, radiusM, seed: [this.random(), this.random()] as [number, number], at: now, auto };
    const all = [...(this.save.safe ?? []), zone];
    // Automaattiset piilotukset eivät saa syrjäyttää striimaajan itse lisäämiä.
    this.save.safe = [...all.filter((z) => !z.auto).slice(-MAX_SAFE), ...all.filter((z) => z.auto).slice(-MAX_SAFE)];
    // Myös jo näkynyt reitti poistetaan alueelta.
    this.prune((p) => this.isPrivate(p));
    if (this.current && this.isPrivate(this.current)) this.cut();
    else this.broken = true;
  }
  private prune(gone: (p: Point) => boolean) {
    const route: Point[][] = [];
    for (const line of this.save.route) {
      let part: Point[] = [];
      for (const p of line) if (gone(p)) { if (part.length) route.push(part); part = []; } else part.push(p);
      if (part.length) route.push(part);
    }
    this.save.route = route;
    this.save.pins = this.save.pins.filter((p) => !gone(p.point));
  }

  /** Striimaajalle kerrottava tila. Ei sisällä koordinaatteja. */
  status(now: number): 'off' | 'hidden' | 'nosignal' | 'private' | 'start' | 'soon' | 'visible' | 'last' | 'rough' | 'end' {
    if (!this.enabled) return 'off';
    if (this.save.hidden) return 'hidden';
    if (this.frozen) return 'end';
    if (!this.raw || now - this.raw.at > FRESH_MS) return this.current ? 'last' : this.guess ? 'rough' : 'nosignal';
    const p = this.raw.point;
    if (this.isPrivate(p)) return this.cfg.privacyZones.some((z, i) => inZone([z.lon, z.lat], z.radiusM, this.save.seeds[i] ?? [0, 0], p)) || this.save.safe?.some((z) => !z.auto && inZone(z.point, z.radiusM, z.seed, p)) ? 'private' : 'start';
    return this.current ? 'visible' : 'soon';
  }
  /** Montako sekuntia valittua viivettä on jäljellä, ennen kuin ensimmäinen paikka tulee kartalle */
  waitSeconds(now: number) {
    const next = this.pending.find((p) => !p.area);
    return next ? Math.max(0, Math.ceil((next.at + this.cfg.delaySeconds * 1000 - now) / 1000)) : this.cfg.delaySeconds;
  }
  /** Vain sää- ja paikannimipalvelulle, joka pyöristää tämän noin kilometriin. */
  get areaPoint() { return this.city; }
  /**
   * Kompassi näkyy aina, mutta kun kartta on piilossa, suunta on 0 astetta.
   * Käännöksistä ja ajasta voisi muuten laskea reitin kotiin.
   */
  get publicHeading() {
    if (this.demo) return this.demoMap()!.heading;
    // Ilman karttaa ja puhelinta kompassilla ei ole mitään näytettävää.
    if (!this.enabled && this.save.heardAt === undefined) return null;
    return this.current && !this.save.hidden ? this.heading : 0;
  }
  measuresSpeed(now: number) { this.gaugeAt = now; }
  move({ deg, kmh }: { deg?: number; kmh?: number }, now: number) {
    this.now = { deg: deg === undefined ? undefined : Math.round(deg) % 360, kmh: kmh === undefined ? undefined : kmh < 1 ? 0 : Math.round(kmh * (kmh < 10 ? 10 : 1)) / (kmh < 10 ? 10 : 1), at: now };
  }
  /**
   * Kääntyminen ja nopeus reaaliajassa. Vain kun kartta näkyy eikä puhelin ole juuri nyt suojatussa paikassa:
   * muuten viiveellinen kartta kertoisi etukäteen, milloin käännyt kotiin. null = käytä viivästettyä tietoa.
   */
  live(now: number): { deg: number | null; kmh: number | null } {
    const none = { deg: null, kmh: null }, age = this.now ? now - this.now.at : Infinity;
    if (!this.now || age > TURN_MS || this.demo || !this.enabled || this.save.hidden || this.frozen || !this.current) return none;
    if (!this.raw || now - this.raw.at > FRESH_MS || this.isPrivate(this.raw.point)) return none;
    return { deg: this.now.deg ?? null, kmh: age > SPEED_LIVE_MS ? null : this.now.kmh ?? null };
  }
  /** Keräys loppui: paikka unohtuu heti. Jo näkynyt reitti jää, mutta lopetuspaikka ei näy lopetusruudussa. */
  forget(now: number) {
    if (this.raw) this.remember([{ point: this.raw.point, radiusM: END_RADIUS_M, seed: [this.random(), this.random()] }], now);
    this.raw = this.area = this.city = this.demo = this.now = null;
    this.pending = [];
    this.cut();
  }
  get heardAt() { return this.raw?.at ?? null; }
  /** Näin pitkän tauon jälkeen näkyvä paikka on vanha, ja seuraava paikka on uusi lähtöpaikka. */
  expired(now: number) { return now - (this.save.heardAt ?? now) > NEW_START_MS; }
  /** Asetusten tallennus ei saa pimentää karttaa. Paikka käy uudelleen läpi viiveen ja uudet alueet. */
  takeOver(old: LocationGate) {
    this.raw = old.raw; this.city = old.city; this.now = old.now; this.gaugeAt = old.gaugeAt;
    if (old.raw) this.pending = [{ ...old.raw, ...(this.save.hidden ? { area: true } : {}) }];
  }

  /** Näyttää kartan hetken keksityssä paikassa, jotta sen voi kokeilla myös kotona. */
  startDemo(now: number): boolean {
    if (this.save.hidden || this.publicMap().position) return false;
    this.demo = { from: now, step: 0 };
    return true;
  }
  get demoing() { return !!this.demo; }
  private demoMap() {
    const i = this.demo!.step, a = DEMO_WALK[Math.max(0, i - 1)]!, b = DEMO_WALK[Math.max(1, i)]!;
    return { point: DEMO_WALK[i]!, heading: Math.round(bearing(a, b)) };
  }

  /** Ilman piilotettua kotia kartta on pois, mutta kaupunki ja sää tulevat silti. */
  push(lat: number, lon: number, now: number) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
    this.raw = { point: [lon, lat], at: now };
    this.city = this.raw.point;
    if (this.save.showNext !== undefined && now - this.save.showNext <= FRESH_MS) this.open(now, true);
    this.save.showNext = undefined;
    // Ensimmäinen paikka tauon jälkeen on yleensä koti tai majoitus.
    const newStart = now - (this.save.heardAt ?? -Infinity) > NEW_START_MS && !this.isPrivate(this.raw.point);
    if (newStart || this.save.hideNext) this.hideHere(now, true);
    this.save.hideNext = false;
    this.save.heardAt = now;
    // Viive lasketaan hubin kellosta. Puhelimen väärä kello ei saa ohittaa viivettä.
    this.pending.push({ point: [lon, lat], at: now, ...(this.save.hidden ? { area: true } : {}) });
    if (this.pending.length > 5000) this.pending.shift();
    if (!this.cfg.delaySeconds) this.flush(now);
  }

  /** Epätarkka paikka esimerkiksi sisällä: kaupunkiin ja säähän, ja kartan alkuun arvioksi, kunnes tarkka paikka löytyy. */
  nearby(lat: number, lon: number, now: number, accuracy = Infinity) {
    if (this.raw && now - this.raw.at <= FRESH_MS) return; // tarkka paikka on parempi
    this.city = [lon, lat];
    this.guess = null;
    if (this.cfg.delaySeconds || accuracy > MAX_GUESS_M || this.current || !this.enabled || this.save.hidden || this.frozen) return;
    // Arvio ei saa paljastaa paikkaa, jonka lähtöpaikan piilotus peittäisi heti tarkan paikan löydyttyä.
    const asked = this.save.showNext !== undefined && now - this.save.showNext <= FRESH_MS;
    if (this.cfg.startZoneM && !asked && now - (this.save.shownAt ?? -Infinity) >= SHOWN_MS) return;
    // Oikea paikka voi olla suojatulla alueella, jos alue osuu arvion säteelle.
    if (this.isPrivate(this.city, accuracy)) return;
    this.guess = { point: this.rounded(this.city), at: now };
  }
  private rounded(p: Point): Point {
    const f = 10 ** this.cfg.decimals;
    return [Math.round(p[0] * f) / f, Math.round(p[1] * f) / f];
  }

  tick(now: number) {
    if (this.demo) {
      const step = Math.floor((now - this.demo.from) / DEMO_STEP_MS);
      if (step >= DEMO_WALK.length || this.save.hidden) this.demo = null; else this.demo.step = Math.max(0, step);
    }
    // Näin pitkän tauon jälkeen striimi on yleensä ohi, ja seuraava paikka on uusi lähtöpaikka.
    if (this.current && this.expired(now)) this.cut();
    if (this.guess && now - this.guess.at > FRESH_MS) this.guess = null;
    if (this.save.lastAt && now - this.save.lastAt > ROUTE_TTL_MS && this.save.route.length) this.reset();
    if (this.save.safe?.some((z) => z.auto && now - z.at > SAFE_AUTO_TTL_MS)) this.save.safe = this.save.safe.filter((z) => !z.auto || now - z.at <= SAFE_AUTO_TTL_MS);
    if (this.save.past?.some((z) => now - z.at > SAFE_AUTO_TTL_MS)) this.save.past = this.save.past.filter((z) => now - z.at <= SAFE_AUTO_TTL_MS);
    this.flush(now);
  }

  private flush(now: number) {
    const limit = now - this.cfg.delaySeconds * 1000;
    while (this.pending[0] && this.pending[0].at <= limit) { const p = this.pending.shift()!; if (p.area) { this.area = p.point; this.areaAt = p.at; this.areaHidden = true; } else this.release(p.point, p.at, now); }
  }

  private release(raw: Point, at: number, now: number) {
    this.area = raw; this.areaAt = at; this.areaHidden = false;
    if (!this.enabled || this.frozen || this.isPrivate(raw)) return this.cut();
    this.measure(raw, at);
    const p = this.rounded(raw);
    this.guess = null;
    this.save.lastAt = now;
    if (this.current) {
      const d = distanceM(this.current, p);
      if (d < MIN_MOVE_M) return;
      if (d > MAX_JUMP_M) this.broken = true;
      else {
        this.heading = Math.round(bearing(this.current, p));
        this.save.distance += d;
      }
    }
    if (this.broken) { this.save.route.push([]); this.broken = false; }
    this.save.route.at(-1)!.push(p);
    this.current = p;
    this.save.here = { point: p, heading: this.heading };
    let total = this.save.route.reduce((n, s) => n + s.length, 0);
    // Poistetaan kerralla isompi pätkä: muuten koko reitti lähtisi overlayhin jokaisen uuden pisteen jälkeen.
    if (total > MAX_POINTS) for (; total > MAX_POINTS - 200; total--) {
      this.save.route[0]!.shift();
      if (!this.save.route[0]!.length) this.save.route.shift();
    }
  }

  addPin() {
    if (this.current && !this.save.hidden) {
      this.save.pins.push({ point: this.current });
      if (this.save.pins.length > 500) this.save.pins.shift();
    }
  }

  publicMap(): MapState {
    if (this.demo && !this.save.hidden) return { position: this.demoMap(), route: [DEMO_WALK.slice(0, this.demo.step + 1)], pins: [] };
    if (!this.enabled || this.save.hidden) return { position: null, route: [], pins: [] };
    return {
      position: this.current ? { point: this.current, heading: this.heading } : this.guess && { point: this.guess.point, heading: 0 },
      route: this.save.route,
      pins: this.save.pins,
    };
  }
}

function inZone(center: Point, radiusM: number, [a, d]: [number, number], p: Point, margin = 0) {
  const shift = radiusM * (0.2 + 0.3 * d);
  const angle = a * 2 * Math.PI;
  const lat = center[1] + ((shift * Math.cos(angle)) / EARTH) * (180 / Math.PI);
  const lon = center[0] + ((shift * Math.sin(angle)) / (EARTH * Math.cos(rad(center[1])))) * (180 / Math.PI);
  return distanceM([lon, lat], p) <= radiusM + shift + 10 + margin;
}

const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined);

/** Puhelimen viesti: oma sivu { lat, lon, battery } tai OwnTracks { _type: "location", lat, lon, batt, bs, tst } */
export function parsePhone(body: unknown, now: number) {
  const b = fix(body, now);
  // Hyvin epätarkka paikka (esim. mastosta) hyppisi kartalla.
  return b && b.acc <= MAX_ACCURACY_M ? { lat: b.lat, lon: b.lon, ...power(body as Record<string, unknown>) } : null;
}
/** Liian epätarkka kartalle, mutta kertoo oikean kaupungin. */
export function parseArea(body: unknown, now: number) {
  const b = fix(body, now);
  return b && b.acc > MAX_ACCURACY_M && b.acc <= MAX_ROUGH_M ? { lat: b.lat, lon: b.lon, acc: b.acc } : null;
}

function fix(body: unknown, now: number) {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (b._type !== undefined && b._type !== 'location') return null;
  const lat = num(b.lat, -90, 90), lon = num(b.lon, -180, 180);
  if (lat === undefined || lon === undefined) return null;
  // OwnTracks lähettää katkon jälkeen vanhat paikat kerralla. Ne sotkisivat nopeuden ja reitin.
  const sent = num(b.tst, 0, 1e11);
  if (sent !== undefined && now - sent * 1000 > 2 * 60_000) return null;
  return { lat, lon, acc: num(b.acc, 0, 1e7) ?? 0 };
}

function power(b: Record<string, unknown>) {
  const battery = num(b.battery, 0, 100) ?? num(b.batt, 0, 100);
  // Jos laturia ei tiedetä, sitä ei arvata.
  const charging = typeof b.charging === 'boolean' ? b.charging : b.bs === 1 ? false : b.bs === 2 || b.bs === 3 ? true : undefined;
  return { ...(battery === undefined ? {} : { battery }), ...(charging === undefined ? {} : { charging }) };
}

/** Puhelimen suunta asteina ja GPS:n nopeus: { dir: 0–360, kmh }. OwnTracksissa nopeus on `vel`. */
export function parseMove(body: unknown) {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>, deg = num(b.dir, 0, 360), kmh = num(b.kmh, 0, MAX_KMH) ?? num(b.vel, 0, MAX_KMH);
  return deg === undefined && kmh === undefined ? null : { deg, kmh };
}

/** Akku, laturi ja yhteys samasta viestistä. Kelpaa myös ilman sijaintia tai epätarkan sijainnin kanssa. */
export function parseStatus(body: unknown, now: number): { battery?: number; charging?: boolean; net?: NetType; signal?: number; gps?: GpsTrouble } | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (b._type !== undefined && b._type !== 'location') return null;
  const sent = num(b.tst, 0, 1e11);
  if (sent !== undefined && now - sent * 1000 > 2 * 60_000) return null;
  const net = NET_TYPES.find((n) => n === b.net), signal = num(b.signal, 0, 4);
  const why = (['off', 'weak', 'saver', 'none'] as const).find((w) => w === b.gps);
  const status = { ...power(b), ...(net ? { net } : {}), ...(signal === undefined ? {} : { signal: Math.round(signal) }), ...(why ? { gps: { why, meters: num(b.gpsAcc, 0, 1e6) ?? null } } : {}) };
  return Object.keys(status).length ? status : null;
}
