import { commandAllowed, runCommand } from './commands';
import type { Config } from './config';
import { Board, type BoardSave } from './leaderboard';
import { LocationGate, type LocationSave } from './location';
import { Ballot, KickPoll, percents, type ChatPoll, type Player } from './polls';
import { Subathon, type SubathonSave } from './subathon';
import { clean } from './text';
import { Xp, type XpKind, type XpSave } from './xp';
import type { GpsTrouble, NetType, Alert, ChatLine, Dashboard, Effect, FeedItem, MapState, PublicState, Scene, StreamEvent } from './types';

const BATTERY_STALE_MS = 10 * 60_000;
/** Sovellus lähettää vähintään puolen minuutin välein, joten pidempi tauko tarkoittaa katkosta. */
const NET_STALE_MS = 90_000, NET_HIDE_MS = 10 * 60_000;
const HEART_STALE_MS = 20_000;
const HEART_HIDE_MS = 3 * 60_000;
const STEPS_HIDE_MS = 12 * 3600_000;
const STOP_MAX_LATE_MS = 60_000;
const MAX_SEEN = 5000;
const FEED_SIZE = 3;
const WEATHER_HIDE_MS = 3 * 3600_000;
const CHAT_LINES = 40;
const COLLECTED = new Set<StreamEvent['type']>(['location', 'phone', 'health', 'place', 'weather']);
const READINGS = new Set<StreamEvent['type']>(['location', 'phone', 'health']);
const APP_SILENT_MS = 3 * 60_000;
/** Kellarissa tai hississä voi katketa myös netti. Kartta, kaupunki ja sää jäävät silloin viimeiseen paikkaan. */
const APP_GONE_MS = 30 * 60_000;
const EARLY_VOTE_MS = 20_000, VOTE_REST_MS = 20_000;
/** Kickin rajapinta voi kertoa vanhaa tietoa hetken, joten yksi "ei livenä" -vastaus ei vielä riitä. */
const LIVE_DOUBT_MS = 90_000;
/** Näin pitkän katkon jälkeen kyse on uudesta striimistä eikä pätkineestä yhteydestä. */
const NEW_STREAM_MS = 3600_000;
/** KickBotin widget voi olla auki kahdessa paikassa, joten sama raidi voi tulla kahdesti. */
const RAID_REPEAT_MS = 2 * 60_000;
/** Kello synkronoi noin 15 minuutin välein. Tätä vanhemman lukeman jälkeen osa askelista on ajalta ennen striimiä. */
const STEPS_FRESH_MS = 20 * 60_000;

type BoardName = 'chatters' | 'kicks' | 'subs';
const MAX_FOLLOWERS = 5000;

/** Osat, jotka voi piilottaa kesken striimin */
export type Part = 'compass' | 'player' | 'xp';
type Shown = Partial<Record<Part, boolean>>;

export interface SavedState {
  version: 1;
  subs: number;
  missions: { id: number; text: string; done: boolean }[];
  subathon: SubathonSave;
  location: LocationSave;
  boards: Partial<Record<BoardName, BoardSave>>;
  /** Tämän striimin uudet seuraajat, uusin ensin */
  followers?: string[];
  seen: string[];
  xp?: XpSave;
  feed?: FeedItem[];
  place?: { city: string; country: string; tz: string | null } | null;
  weather?: { text: string; at: number } | null;
  scene?: { name: Scene; endsAt: number | null; stopping: boolean };
  micMuted?: boolean;
  calm?: boolean;
  healthHidden?: boolean;
  shown?: Shown;
  /** Striimaaja lopetti puhelimen ja kellon tietojen keräyksen */
  stopped?: boolean;
  appAt?: number | null;
  camera?: boolean;
  /** Milloin askeleet luettiin viimeksi tämän striimin laskuriin. null = seuraava lukema on lähtötaso */
  stepsAt?: number | null;
  /** Tämän striimin aikana kerätty XP */
  streamXp?: number;
  live?: { on: boolean | null; at: number | null; offAt: number | null };
}

export interface EngineOptions {
  config: Config;
  saved?: SavedState;
  random?: () => number;
  onEffect?: (e: Effect) => void;
}

/**
 * Koko sovelluksen logiikka ilman verkkoa, tiedostoja tai kelloa.
 * Aika annetaan aina parametrina, joten kaiken voi testata.
 */
export class Engine {
  readonly config: Config;
  readonly random: () => number;
  readonly subathon: Subathon;
  readonly location: LocationGate;
  readonly xp: Xp;
  subs: number;
  missions: SavedState['missions'];
  /** !tasks: lista näkyy tähän asti, ja milloin se näytettiin viimeksi */
  tasksUntil: number | null = null;
  tasksAt: number | null = null;
  scene: Scene = 'live';
  sceneEndsAt: number | null = null;
  /** !stop on annettu, ja lähetys sammuu kun lopetusruutu on näytetty */
  stopping = false;
  calm = false;
  /** Striimaajan oma mykistys. Pysyy päällä, vaikka kuva aukeaa. */
  micManual = false;
  poll: ChatPoll | null = null;
  kickPoll: KickPoll | null = null;
  private kickPollAt = 0;
  private raids = new Map<string, number>();
  /** Kehys toiselle kameralle */
  camera = false;
  /** OBS vastaa. Hub päivittää tämän. Ilman OBS:ää !fix ei tee mitään. */
  obsLinked = false;
  /** !fix annettiin viimeksi */
  fixAt: number | null = null;
  private stepsAt: number | null = null;
  vote: { ballot: Ballot; endsAt: number; removeAt: number | null } | null = null;
  /** Kesken striimin napilla tai komennolla tehty valinta. Ohittaa asetuksen, kunnes asetukset tallennetaan. */
  shown: Shown = {};
  /** Näkyykö osa. Kompassi tarvitsee lisäksi sen, että kartta on päällä. */
  shows(part: Part) { return this.shown[part] ?? (part === 'xp' ? this.config.xp.enabled : !this.config.hiddenWidgets.includes(part)); }
  get healthHidden() { return !this.shows('player'); }
  /** Asetukset sellaisina kuin ne nyt ovat voimassa, asetussivua varten */
  currentConfig(): Config { return this.configWith(this.shows('compass')); }
  private configWith(compass: boolean): Config {
    const hidden = [...(compass ? [] : ['compass']), ...(this.shows('player') ? [] : ['player'])];
    return { ...this.config, xp: { ...this.config.xp, enabled: this.shows('xp') }, hiddenWidgets: [...this.config.hiddenWidgets.filter((w) => w !== 'compass' && w !== 'player'), ...hidden] };
  }
  private streamXp = 0;
  /** Onko Kick-live päällä. null = ei vielä tietoa */
  live: boolean | null = null;
  /** Milloin live oli viimeksi varmasti päällä, ja milloin se loppui */
  private liveAt: number | null = null;
  private offAt: number | null = null;
  private feed: FeedItem[];
  private boards: Record<BoardName, Board>;
  private followers: string[];
  private lastChat = new Map<string, number>();
  private ignored: Set<string>;
  private heart: { bpm: number; at: number } | null = null;
  private steps: { count: number; date: string; at: number } | null = null;
  private seen: Set<string>;
  private net: { type: NetType | null; bars: number | null; at: number } | null = null;
  private battery: { percent: number; charging: boolean | null; at: number } | null = null;
  /** Vain muistissa: chattia ei tallenneta levylle. */
  private early = new Map<string, { player: Player; text: string; at: number }>();
  private voteFrom = 0;
  /** false = puhelimen ja kellon viestit hylätään, kunnes striimaaja aloittaa keräyksen uudelleen */
  collecting = true;
  /** Milloin Android-sovelluksesta kuultiin. Se lähettää aina vähintään puolen minuutin välein. null = muu lähde tai ei mitään */
  private appAt: number | null = null;
  private gpsTrouble: GpsTrouble | null = null;
  private chatLines: ChatLine[] = [];
  private chatId = 0;
  private place: { city: string; country: string; tz: string | null } | null = null;
  private weather: { text: string; at: number } | null = null;
  private onEffect: (e: Effect) => void;

  constructor(o: EngineOptions) {
    this.config = o.config;
    this.random = o.random ?? Math.random;
    this.onEffect = o.onEffect ?? (() => {});
    this.subs = o.saved?.subs ?? 0;
    this.missions = o.saved?.missions ?? [];
    this.feed = o.saved?.feed ?? [];
    this.place = o.saved?.place ?? null;
    this.weather = o.saved?.weather ?? null;
    const b = o.saved?.boards;
    this.boards = {
      chatters: new Board(b?.chatters),
      kicks: new Board(b?.kicks),
      subs: new Board(b?.subs),
    };
    this.followers = o.saved?.followers ?? [];
    this.ignored = new Set(o.config.chatIgnore.map((n) => n.toLowerCase()));
    this.seen = new Set(o.saved?.seen);
    this.subathon = new Subathon(o.config.subathon, o.saved?.subathon);
    // Tauko jää päälle, jos hub käynnistyy uudelleen. Kuva ja ääni eivät aukea vahingossa.
    if (o.saved?.scene) ({ name: this.scene, endsAt: this.sceneEndsAt, stopping: this.stopping } = o.saved.scene);
    this.micManual = o.saved?.micMuted ?? false;
    this.calm = o.saved?.calm ?? false;
    this.shown = o.saved?.shown ?? (o.saved?.healthHidden ? { player: false } : {});
    this.collecting = !o.saved?.stopped;
    this.appAt = o.saved?.appAt ?? null;
    this.streamXp = o.saved?.streamXp ?? 0;
    this.camera = o.saved?.camera ?? false;
    this.stepsAt = o.saved?.stepsAt ?? null;
    if (o.saved?.live) ({ on: this.live, at: this.liveAt, offAt: this.offAt } = o.saved.live);
    this.xp = new Xp(o.config.xp, o.saved?.xp);
    this.location = new LocationGate(o.config.map, o.saved?.location, this.random);
    this.location.frozen = this.scene === 'end';
  }

  save(): SavedState {
    return {
      version: 1, subs: this.subs, missions: this.missions, subathon: this.subathon.toJSON(),
      location: this.location.toJSON(), boards: {
        chatters: this.boards.chatters.toJSON(),
        kicks: this.boards.kicks.toJSON(),
        subs: this.boards.subs.toJSON(),
      }, followers: this.followers, seen: [...this.seen], xp: this.xp.toJSON(), feed: this.feed, place: this.place, weather: this.weather,
      scene: { name: this.scene, endsAt: this.sceneEndsAt, stopping: this.stopping },
      micMuted: this.micManual, calm: this.calm, shown: this.shown, stopped: !this.collecting, appAt: this.appAt, streamXp: this.streamXp, camera: this.camera, stepsAt: this.stepsAt,
      live: { on: this.live, at: this.liveAt, offAt: this.offAt },
    };
  }
  heardApp(now: number) { this.appAt = now; }
  /** Sovellus pakotettiin kiinni tai puhelin sammui: se ei ehdi kertoa siitä, joten vanhat tiedot poistuvat ruudulta itsestään. */
  private away(now: number, ms = APP_SILENT_MS) { return !this.collecting || (this.appAt !== null && now - this.appAt > ms); }
  /** Lopetus poistaa heti myös viimeisimmät lukemat, joten ruudulle ei jää vanhoja tietoja. */
  collect(on: boolean, now: number) {
    if (this.collecting === on) return;
    this.collecting = on;
    if (on) return;
    this.heart = this.steps = this.battery = this.net = this.gpsTrouble = this.place = this.weather = null;
    this.location.forget(now);
  }
  /** Asetusten vaihto kesken striimin: siirtää myös sen, mitä ei tallenneta levylle. */
  takeOver(old: Engine) {
    for (const k of ['poll', 'kickPoll', 'kickPollAt', 'raids', 'obsLinked', 'fixAt', 'vote', 'early', 'voteFrom', 'tasksUntil', 'tasksAt', 'heart', 'steps', 'battery', 'net', 'gpsTrouble', 'chatLines', 'chatId', 'lastChat', 'appAt'] as const) (this as Record<string, unknown>)[k] = old[k];
    this.location.takeOver(old.location);
  }

  /** Tieto tulee Kickin tapahtumasta tai minuutin välein tehtävästä tarkistuksesta (`polled`). */
  setLive(on: boolean, now: number, polled = false) {
    if (!on) {
      if (this.live === false || (polled && this.liveAt !== null && now - this.liveAt < LIVE_DOUBT_MS)) return;
      const since = (polled ? this.liveAt : null) ?? now;
      this.subathon.offline(now, since);
      this.live = false;
      this.offAt = since;
      return;
    }
    const started = !polled || this.live === false;
    if (started) {
      // Edellisen liven loppumisesta ei ehkä tullut viestiä.
      if (this.live && this.liveAt !== null) this.subathon.offline(now, this.liveAt);
      const last = this.offAt ?? this.liveAt;
      if (last !== null && now - last > NEW_STREAM_MS) { if (this.subathon.active) this.location.reset(); else this.resetDay(now); }
      // Ensimmäinen live: ennen sitä kertynyt XP ei ole tämän striimin XP:tä.
      else if (last === null) this.resetStreamXp(now);
      this.location.hideHere(now, true);
    }
    this.live = true;
    this.liveAt = now;
    this.offAt = null;
    this.subathon.online(now);
  }

  resetStream(now: number) { this.resetDay(now); this.missions = []; }
  private resetStreamXp(now: number) {
    this.streamXp = 0;
    if (this.stepsAt !== null && now - this.stepsAt > STEPS_FRESH_MS) this.stepsAt = null;
  }
  /** Reitti ja kärkilistat. Ennen striimiä lisätyt tehtävät jäävät. */
  private resetDay(now: number) {
    this.feed = [];
    this.resetStreamXp(now);
    this.location.reset();
    for (const b of Object.values(this.boards)) b.clear();
    this.followers = [];
    this.lastChat.clear();
  }

  /** Palauttaa vastauksen komentoon tai null. */
  handle(e: StreamEvent, now: number): string | null {
    if (!this.collecting && COLLECTED.has(e.type)) return null;
    // Toinen lähde, esimerkiksi oma sijaintisivu, jatkaa siitä, mihin hiljennyt sovellus jäi.
    if (READINGS.has(e.type) && this.away(now)) this.appAt = null;
    const id = `${e.source}:${e.id}`;
    if (this.seen.has(id)) return null;
    this.seen.add(id);
    if (this.seen.size > MAX_SEEN) this.seen.delete(this.seen.values().next().value!);

    switch (e.type) {
      case 'chat': return this.chat(e, now);
      case 'follow': {
        // Sama katsoja voi poistua ja seurata uudelleen, mutta hänet lasketaan kerran.
        const name = clean(e.name, 25);
        if (name && !this.followers.includes(name)) this.followers = [name, ...this.followers].slice(0, MAX_FOLLOWERS);
        this.alert('follow', e.name, 'uusi seuraaja');
        break;
      }
      case 'sub':
        this.subs++;
        this.addTo('subs', e.name, 1);
        this.subathon.sub(now);
        this.earn('sub', this.config.xp.perSub);
        this.support(now, 'sub', e.name, e.months > 1 ? `subi, ${e.months} kuukautta` : 'uusi subi');
        break;
      case 'gift': {
        const count = Math.max(1, Math.min(1000, Math.floor(e.count)));
        this.subs += count;
        this.addTo('subs', e.name, count);
        this.subathon.gift(count, now);
        this.earn('sub', this.config.xp.perSub * count);
        this.support(now, 'gift', e.name, count === 1 ? 'lahjoitti subin' : `lahjoitti ${count} subia`);
        break;
      }
      case 'raid': {
        const key = clean(e.name, 25).toLowerCase();
        for (const [k, at] of this.raids) if (now - at > RAID_REPEAT_MS) this.raids.delete(k);
        if (e.source === 'kickbot' && this.raids.has(key)) break;
        this.raids.set(key, now);
        this.alert('raid', e.name, `raidi, ${fmt(e.viewers)} katsojaa`);
        break;
      }
      case 'kickpoll':
        // Vanhempi viesti ei saa palauttaa vanhoja äänimääriä.
        if (e.at < this.kickPollAt) break;
        this.kickPollAt = e.at;
        if (this.kickPoll?.same(e)) this.kickPoll.update(e, now);
        else if ((e.remaining ?? e.duration ?? 1) > 0) { this.kickPoll = new KickPoll(e, now); this.poll = null; }
        break;
      case 'kickpollend':
        if (e.at < this.kickPollAt) break;
        this.kickPollAt = e.at;
        // Päättyneen pollin tulos näkyy loppuun asti. Kesken poistettu lähtee heti.
        if (!this.kickPoll?.ended) this.kickPoll = null;
        break;
      case 'kicks': {
        const amount = Math.floor(e.amount);
        if (!(amount > 0)) break;
        this.addTo('kicks', e.name, amount);
        this.subathon.kicks(amount, now);
        this.earn('kicks', (amount / 100) * this.config.xp.per100Kicks);
        this.support(now, 'kicks', e.name, `${fmt(amount)} Kicksiä`);
        break;
      }
      case 'location':
        this.setBattery(e.battery, e.charging, now);
        this.gpsTrouble = null;
        this.location.push(e.lat, e.lon, now);
        break;
      case 'phone':
        this.setBattery(e.battery, e.charging, now);
        if (e.net || e.signal !== undefined) this.net = { type: e.net ?? null, bars: e.signal ?? null, at: now };
        this.gpsTrouble = e.gps ?? null;
        break;
      case 'live': this.setLive(e.on, now); break;
      case 'health':
        if (e.heartRate !== undefined) this.heart = { bpm: e.heartRate, at: now };
        if (e.steps !== undefined) {
          const date = e.date ?? this.today(now);
          // Myöhässä tullut eilinen summa ei korvaa tämän päivän askelia.
          if (!this.steps || date >= this.steps.date) this.steps = { count: e.steps, date, at: now };
          const gained = this.xp.steps(e.steps, date);
          // Striimin ensimmäinen lukema sisältää koko päivän askeleet: ne kuuluvat tasoon, eivät tämän striimin saaliiseen.
          this.earn('steps', gained, this.stepsAt !== null);
          this.stepsAt = now;
        }
        break;
      case 'place':
        if (e.tz !== null && !validTz(e.tz)) break;
        this.place = { city: clean(e.city, 40), country: clean(e.country, 40), tz: e.tz ?? this.place?.tz ?? null };
        break;
      case 'weather': this.weather = { text: `${Math.round(e.tempC)} °C, ${clean(e.text, 30)}`, at: now }; break;
    }
    return null;
  }

  private chat(e: Extract<StreamEvent, { type: 'chat' }>, now: number): string | null {
    const text = clean(e.text, 300);
    if (e.source !== 'panel') this.chatLines = [...this.chatLines, { id: ++this.chatId, name: clean(e.user.name, 25), text, role: e.user.role }].slice(-CHAT_LINES);
    const player = { key: `${e.source}:${e.user.id}`, name: clean(e.user.name, 25) };
    if (text.startsWith('!')) {
      const allowed = commandAllowed(text, e.user.role);
      const reply = allowed ? runCommand(this, text, now, e.user.role) : null;
      // Komennon vastausta ei kirjoiteta chattiin, joten se näkyy striimaajan näkymässä viestin alla.
      const line = this.chatLines.at(-1), note = allowed === false ? 'Ei lupaa tähän komentoon' : reply;
      if (line && note && e.source !== 'panel') this.chatLines = [...this.chatLines.slice(0, -1), { ...line, reply: note }];
      return reply;
    }
    this.countChat(player, now);
    // Numerot kuuluvat 1/2-äänestykselle ja kirjaimet pollille. Molemmat voivat olla auki yhtä aikaa.
    if (this.vote && this.vote.removeAt === null && now < this.vote.endsAt && this.vote.ballot.cast(player, text)) return null;
    if (this.autoVote(player, text, now)) return null;
    this.poll?.chat(player, text, now);
    return null;
  }

  /** Äänestys alkaa itsestään, kun tarpeeksi moni eri katsoja vastaa numerolla lyhyen ajan sisällä. Aloittaneet äänet lasketaan mukaan. */
  private autoVote(player: Player, text: string, now: number): boolean {
    const need = this.config.voteAutoPeople;
    if (!need || this.vote || now < this.voteFrom || (text !== '1' && text !== '2')) return false;
    for (const [key, v] of this.early) if (now - v.at > EARLY_VOTE_MS) this.early.delete(key);
    this.early.set(player.key, { player, text, at: now });
    if (this.early.size < need) return true;
    const ballot = new Ballot(2);
    for (const v of this.early.values()) ballot.cast(v.player, v.text);
    this.early.clear();
    this.vote = { ballot, endsAt: now + this.config.voteSeconds * 1000, removeAt: null };
    return true;
  }

  /** Enintään yksi viesti sekunnissa lasketaan, joten spämmi ei vie kärkipaikkaa. */
  private countChat(p: Player, now: number) {
    if (this.ignored.has(p.name.toLowerCase()) || now - (this.lastChat.get(p.key) ?? -Infinity) < 1000) return;
    this.lastChat.set(p.key, now);
    if (this.lastChat.size > 20_000) this.lastChat.delete(this.lastChat.keys().next().value!);
    this.boards.chatters.add(p.key, p.name, 1);
  }

  private addTo(board: BoardName, name: string, amount: number) {
    this.boards[board].add(clean(name, 25).toLowerCase(), clean(name, 25) || 'Tuntematon', amount);
  }

  private today(now: number) {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: this.place?.tz ?? undefined }).format(now);
  }

  /** Palkinto tulee kerran. Peruminen ottaa sen pois, joten edestakaisin merkitsemällä ei saa lisää XP:tä. */
  completeMission(id: number, done: boolean) {
    const m = this.missions.find((x) => x.id === id);
    if (!m || m.done === done) return;
    this.missions = this.missions.map((x) => (x === m ? { ...x, done } : x));
    const reward = this.config.xp.perGoal;
    if (done) {
      this.alert('goal', 'Tehtävä suoritettu', m.text);
      this.earn('goal', reward);
    } else if (this.shows('xp')) { this.xp.remove(reward); this.streamXp = Math.max(0, this.streamXp - reward); }
  }

  private setBattery(percent: number | undefined, charging: boolean | undefined, now: number) {
    if (percent !== undefined && percent >= 0 && percent <= 100) this.battery = { percent: Math.round(percent), charging: charging ?? null, at: now };
  }

  private earn(kind: XpKind, amount: number, inStream = true) {
    const xp = Math.floor(amount + 1e-9);
    if (!this.shows('xp') || !(xp > 0)) return;
    const level = this.xp.add(xp);
    if (inStream) this.streamXp += xp;
    this.onEffect({ type: 'xp', amount: xp, kind });
    if (level) this.onEffect({ type: 'level', level });
  }

  private alert(kind: Alert['kind'], name: string, text: string) {
    this.onEffect({ type: 'alert', alert: { kind, name: clean(name, 25) || 'Tuntematon', text } });
  }
  private support(now: number, kind: Alert['kind'], name: string, text: string) {
    this.location.addPin();
    this.show(now, kind, name, text);
  }
  private show(now: number, kind: Alert['kind'], name: string, text: string) {
    const item = { id: (this.feed[0]?.id ?? 0) + 1, kind, name: clean(name, 25) || 'Tuntematon', text, at: now };
    this.feed = [item, ...this.feed].slice(0, FEED_SIZE);
    this.alert(kind, name, text);
  }

  effect(e: Effect) { this.onEffect(e); }

  /** Striimaajan testinapit: näyttää saman kuin oikea tapahtuma, mutta ei muuta lukuja, XP:tä tai kärkilistoja. */
  test(name: string, now: number): string {
    const who = 'Testi';
    switch (name) {
      case 'follow': this.alert('follow', who, 'uusi seuraaja'); break;
      case 'raid': this.alert('raid', who, 'raidi, 42 katsojaa'); break;
      case 'sub': this.show(now, 'sub', who, 'uusi subi'); break;
      case 'gift': this.show(now, 'gift', who, 'lahjoitti 10 subia'); break;
      case 'kicks': this.show(now, 'kicks', who, '500 Kicksiä'); break;
      case 'kickpoll':
        if (this.kickPoll || this.poll) return 'Polli on jo ruudulla. Odota, että se loppuu.';
        this.kickPoll = new KickPoll({ id: 'testi', source: 'panel', type: 'kickpoll', at: now, title: 'Toimiiko testi?', remaining: 20, duration: 20, show: 5, options: [{ name: 'Kyllä', votes: 3 }, { name: 'Ei', votes: 1 }] }, now);
        break;
      case 'map':
        if (this.location.hidden) return 'Kartta on piilotettu. Kirjoita ensin: !map show';
        if (!this.location.startDemo(now)) return 'Kartta on jo ruudulla.';
        return 'Testikartta näkyy puoli minuuttia. Paikka on Helsingin Senaatintori, ei omasi.';
      default: return 'Tuntematon testi';
    }
    return 'Testi lähetetty. Katso overlayta.';
  }

  get micMuted() { return this.micManual || this.scene !== 'live'; }

  setScene(scene: Scene, endsAt: number | null = null) {
    this.scene = scene;
    this.sceneEndsAt = endsAt;
    this.stopping = false;
    this.location.frozen = scene === 'end';
  }

  startStream(now: number, seconds: number) {
    // Edellinen striimi päättyi lopetusruutuun, joten uusi alkaa tyhjältä.
    if (this.scene === 'end') this.resetDay(now);
    // Lähtöpaikka on usein koti tai hotelli.
    this.location.hideHere(now, true);
    this.setScene('start', now + seconds * 1000);
    this.onEffect({ type: 'stream', on: true });
  }
  stopStream(now: number) {
    this.location.finish(now);
    this.setScene('end', now + this.config.endSeconds * 1000);
    this.stopping = true;
  }

  tick(now: number) {
    this.location.tick(now);
    this.poll?.tick(now);
    if (this.poll?.removeAt && now >= this.poll.removeAt) this.poll = null;
    this.kickPoll?.tick(now);
    if (this.kickPoll?.removeAt && now >= this.kickPoll.removeAt) this.kickPoll = null;
    if (this.vote) {
      if (this.vote.removeAt === null && now >= this.vote.endsAt) this.vote.removeAt = now + 10_000;
      if (this.vote.removeAt !== null && now >= this.vote.removeAt) {
        this.vote = null;
        // Myöhässä tulleet numerot eivät aloita heti uutta äänestystä.
        this.voteFrom = now + VOTE_REST_MS;
        this.early.clear();
      }
    }
    if (this.sceneEndsAt && now >= this.sceneEndsAt) {
      const late = now - this.sceneEndsAt;
      const { scene, stopping } = this;
      this.setScene(scene === 'start' ? 'live' : scene);
      // Jos hub oli pitkään pois päältä, vanha lopetus ei saa katkaista uutta lähetystä.
      if (stopping && late < STOP_MAX_LATE_MS) this.onEffect({ type: 'stream', on: false });
    }
  }

  missionsVisible(now: number) {
    const mode = this.config.missions;
    return mode === 'always' || (mode === 'subathon' && this.subathon.active) || (mode !== 'off' && this.tasksUntil !== null && now < this.tasksUntil);
  }

  publicState(now: number): PublicState {
    const goals = this.config.goals, away = this.away(now), gone = this.away(now, APP_GONE_MS);
    const goal = goals.find((g) => g.target > this.subs) ?? goals.at(-1);
    const missions = this.missionsVisible(now) ? this.missions : [];
    const pc = this.vote ? percents(this.vote.ballot.counts()) : [];
    return {
      theme: this.config.theme, scene: this.scene, sceneEndsAt: this.sceneEndsAt, calm: this.calm, camera: this.camera, micMuted: this.micMuted, sounds: this.config.sounds,
      // Kompassi kulkee kartan mukana, ja !health hide vie koko boksin. Muut osat siirtyvät vapaalle paikalle.
      hiddenWidgets: this.configWith(this.shows('compass') && this.location.enabled && !this.location.hidden).hiddenWidgets,
      info: {
        weather: !gone && this.weather && now - this.weather.at < WEATHER_HIDE_MS ? this.weather.text : null, tz: this.place?.tz ?? null,
        place: !gone && this.place ? `${this.place.city}, ${this.place.country}` : null,
        net: !away && this.net && now - this.net.at < NET_HIDE_MS ? { type: this.net.type, bars: this.net.bars, stale: now - this.net.at > NET_STALE_MS } : null,
        battery: away ? null : this.battery && {
          percent: this.battery.percent, charging: this.battery.charging, stale: now - this.battery.at > BATTERY_STALE_MS,
        },
      },
      heading: gone ? null : this.location.publicHeading,
      speedKmh: gone ? null : this.location.speedKmh(now),
      health: away ? { heartRate: null, heartRateStale: false, steps: null } : this.healthView(now),
      goal: goal ? { current: this.subs, target: goal.target, label: goal.label } : null,
      subathon: this.subathon.view(now),
      missions,
      missionXp: this.shows('xp') ? this.config.xp.perGoal : 0,
      xp: this.shows('xp') ? this.xp.view() : null,
      feed: this.config.feedSeconds ? this.feed.filter((f) => now - (f.at ?? -Infinity) < this.config.feedSeconds * 1000) : this.feed,
      slot: this.kickPoll?.view() ?? this.poll?.view() ?? null,
      vote: this.vote && { one: pc[0]!, two: pc[1]!, endsAt: this.vote.endsAt, ended: this.vote.removeAt !== null },
      summary: {
        km: km(this.location.distanceM),
        xp: this.shows('xp') ? this.streamXp : null,
        ...this.summary(),
      },
    };
  }

  dashboard(now: number): Omit<Dashboard, 'overlays' | 'kick' | 'mic' | 'botAt' | 'chatWrite' | 'mapBroken'> {
    return {
      chat: this.chatLines, missions: this.missions, location: this.away(now, APP_GONE_MS) && ['visible', 'last', 'rough'].includes(this.location.status(now)) ? 'nosignal' : this.location.status(now), safePlaces: this.location.safePlaces, mapWait: this.location.waitSeconds(now),
      phoneAt: Math.max(this.location.heardAt ?? 0, this.battery?.at ?? 0, this.net?.at ?? 0) || null, gpsAt: this.location.heardAt, gpsTrouble: this.gpsTrouble, collecting: this.collecting, shown: { compass: this.shows('compass'), player: this.shows('player'), xp: this.shows('xp') }, watchAt: Math.max(this.heart?.at ?? 0, this.steps?.at ?? 0) || null,
    };
  }

  private healthView(now: number): PublicState['health'] {
    const h = this.heart && !this.healthHidden && now - this.heart.at < HEART_HIDE_MS ? this.heart : null;
    const s = this.steps && !this.healthHidden && now - this.steps.at < STEPS_HIDE_MS ? this.steps : null;
    return { heartRate: h?.bpm ?? null, heartRateStale: !!h && now - h.at > HEART_STALE_MS, steps: s?.count ?? null };
  }

  private summary(): Omit<PublicState['summary'], 'km' | 'xp'> {
    return {
      chatters: this.boards.chatters.top(3),
      kicks: this.boards.kicks.top(3),
      subs: this.boards.subs.top(3),
      followers: this.followers.slice(0, 3),
      newFollowers: this.followers.length,
    };
  }

  publicMap(now: number): MapState {
    const map = this.location.publicMap();
    return (this.away(now, APP_GONE_MS) || this.location.expired(now)) && !this.location.demoing ? { ...map, position: null } : map;
  }
}

const km = (m: number) => Math.round(m / 100) / 10;
const fmt = (n: number) => Math.max(0, Math.floor(n)).toLocaleString('fi-FI');
function validTz(tz: string) {
  try { new Intl.DateTimeFormat('fi', { timeZone: tz }); return true; } catch { return false; }
}
