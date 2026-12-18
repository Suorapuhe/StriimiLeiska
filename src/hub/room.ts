import type { Engine } from '../core/engine';
import { parseHealth } from '../core/health';
import { parseArea, parsePhone, parseStatus, parseMove } from '../core/location';
import { clean } from '../core/text';
import { parseKickbot } from '../kick/kickbot';
import type { Dashboard, Effect, MapState } from '../core/types';
import type { MicReport } from './obs';

export type ClientRole = 'overlay' | 'control' | 'sensor';
export interface Socket { send(text: string): void; close(code: number, reason: string): void }
interface Client { socket: Socket; role: ClientRole; state: string; map: MapJson | null; dash: string; mic: MicReport | null; mapBroken?: boolean; live: string }

/** Kartta osina, jotta pitkällä striimillä ei lähetetä koko kuljettua reittiä joka kerta uudelleen. */
interface MapJson { position: string; route: string; pins: string }
const mapJson = (m: MapState): MapJson => ({ position: JSON.stringify(m.position), route: JSON.stringify(m.route), pins: JSON.stringify(m.pins) });
function mapMessage(old: MapJson | null, m: MapJson) {
  if (old?.position === m.position && old.route === m.route && old.pins === m.pins) return null;
  const full = `{"type":"map","map":{"position":${m.position},"route":${m.route},"pins":${m.pins}}}`;
  if (!old || old.pins !== m.pins || m.position === 'null') return full;
  if (old.route === m.route) return `{"type":"step","step":{"position":${m.position},"add":[]}}`;
  // Viimeinen viiva jatkui: alku on sama ja perässä on vain pisteitä.
  const head = old.route.slice(0, -2), added = m.route.slice(head.length, -2);
  if (!m.route.startsWith(head) || !added.startsWith(',[') || added.includes(']]')) return full;
  return `{"type":"step","step":{"position":${m.position},"add":[${added.slice(1)}]}}`;
}

const AUTH_TIMEOUT_MS = 5000;
const MESSAGES_PER_SECOND = 20;
const APP_FIRST_MS = 2 * 60_000;

export interface RoomOptions {
  /** Funktio, koska pilvessä moottori vaihtuu, kun asetuksia muutetaan. */
  engine: () => Engine;
  role: (key: unknown) => ClientRole | null;
  /** Kickin tila striimaajan näkymään */
  kick?: () => Dashboard['kick'];
  /** Tietokoneen hubin oma OBS-yhteys. Pilvessä tieto tulee overlaylta. */
  mic?: () => MicReport | null;
  /** Viesti Kickin chattiin striimaajan nimellä. null = lupaa ei ole annettu. */
  say?: () => ((text: string) => Promise<string>) | null;
  /** Vain demotilassa: testinapit muuttavat myös lukuja */
  onTest?: (name: string, now: number) => void;
}

/** Yhteydet ja oikeudet. Sama koodi omalla koneella ja pilvessä. */
export class Room {
  private clients = new Set<Client>();
  private botAt: number | null = null;
  private appAt = 0;
  private run = 0;
  constructor(private o: RoomOptions) {}

  private input(e: object, now: number) {
    return this.o.engine().handle({ id: crypto.randomUUID(), source: 'panel', ...e } as never, now);
  }
  health(body: unknown, now: number) {
    const h = parseHealth(body, now);
    if (h) this.input({ type: 'health', ...h }, now);
  }
  /** `page` = viesti tuli selaimesta. Sovellus tietää akun ja paikan varmemmin, joten selain ei ohita sitä. */
  phone(body: unknown, now: number, page = false) {
    if (page && now - this.appAt < APP_FIRST_MS) return;
    // Sovelluksen Aloita-nappi aloittaa myös keräyksen, jonka striimaaja lopetti näkymästä.
    // Lopeta-nappi lopettaa sen heti. `run` kertoo, mistä käynnistyksestä viesti on: myöhässä tullut lopetus ei pysäytä uutta.
    const { start, stop, run } = (body && typeof body === 'object' ? body : {}) as { start?: unknown; stop?: unknown; run?: unknown };
    if (!page && typeof run === 'number' && Number.isFinite(run)) {
      if (stop === true) {
        if (this.run && run !== this.run) return;
        this.o.engine().collect(false, now);
        return this.broadcast(now);
      }
      this.run = run;
      this.o.engine().heardApp(now);
    }
    if (!page && start === true) this.o.engine().collect(true, now);
    const s = parseStatus(body, now);
    if (s && !page) this.appAt = now;
    if (s) this.input({ type: 'phone', ...s }, now);
    const p = parsePhone(body, now);
    if (p) this.input({ type: 'location', ...p }, now);
    const move = parseMove(body), engine = this.o.engine();
    if (!engine.collecting) return;
    const area = parseArea(body, now);
    if (area) engine.location.nearby(area.lat, area.lon, now, area.acc);
    if (page || typeof run === 'number' || move?.kmh !== undefined) engine.location.measuresSpeed(now);
    if (!move) return;
    engine.location.move(move, now);
    // Suunta ja nopeus lähtevät heti omana pienenä viestinä, ei seuraavan päivityksen mukana.
    for (const c of this.clients) this.sendLive(c, now);
  }

  /** KickBotin widget: vain polli ja raidi. Palauttaa virheen tai null. */
  bot(body: unknown, now: number): string | null {
    const r = parseKickbot(body, now);
    if ('error' in r) return r.error;
    this.botAt = now;
    if (r.event) { this.o.engine().tick(now); this.o.engine().handle(r.event, now); }
    return null;
  }

  /** `allow` rajaa roolit, esimerkiksi tunnelista kelpaa vain anturi. `owner` = kirjautuminen on jo tarkistettu, joten avainta ei tarvita. */
  join(socket: Socket, allow: (role: ClientRole) => boolean = () => true, owner = false) {
    let client: Client | null = null;
    let open = true;
    let second = 0, count = 0;
    const close = (code: number, reason: string) => { if (open) { closed(); socket.close(code, reason); } };
    const timer = setTimeout(() => close(4001, 'auth'), AUTH_TIMEOUT_MS);
    const closed = () => { open = false; clearTimeout(timer); if (client) { this.clients.delete(client); this.checkObs(); } };

    const message = (data: string) => {
      if (!open) return;
      const now = Date.now();
      const s = Math.floor(now / 1000);
      if (s !== second) { second = s; count = 0; }
      if (++count > MESSAGES_PER_SECOND) return close(4008, 'rate');
      let msg: Record<string, unknown>;
      try {
        const parsed: unknown = data.length > 4096 ? null : JSON.parse(data);
        if (!parsed || typeof parsed !== 'object') throw new Error();
        msg = parsed as Record<string, unknown>;
      } catch { return close(4002, 'format'); }

      if (!client) {
        const role = msg.type !== 'auth' ? null : owner ? 'control' : this.o.role(msg.key);
        if (!role || !allow(role)) return close(4001, 'auth');
        clearTimeout(timer);
        client = { socket, role, state: '', map: null, dash: '', mic: null, live: '' };
        socket.send(JSON.stringify({ type: 'hello', role, demo: !!this.o.onTest, pong: true }));
        this.clients.add(client);
        this.push(client, now);
        return;
      }
      if (msg.type === 'ping') return socket.send('{"type":"pong"}');
      if (client.role === 'sensor') {
        if (msg.type === 'health') this.health(msg, now);
        if (msg.type === 'location') this.phone(msg, now, true);
        return;
      }
      // Overlay-avain on vain katseluun: sillä ei voi ohjata mitään. Se saa vain kertoa, mitä OBS vastasi mykistykseen.
      if (client.role === 'overlay' && msg.type === 'mic') {
        client.mic = { ok: msg.ok === true, muted: typeof msg.muted === 'boolean' ? msg.muted : null };
        return this.broadcast(now);
      }
      if (client.role === 'overlay' && msg.type === 'mapbroken') { client.mapBroken = true; return this.broadcast(now); }
      if (client.role !== 'control') return;
      if (msg.type === 'command' && typeof msg.text === 'string') {
        const reply = this.input({ type: 'chat', text: clean(msg.text, 300), user: { id: 'owner', name: 'Paneeli', role: 'owner' } }, now);
        // Tuntematon komento voi olla KickBotin, esimerkiksi !clip. Silloin se kuuluu chattiin.
        if (reply === null && this.o.say?.()) return this.say(msg.text, socket);
        socket.send(JSON.stringify({ type: 'reply', text: reply ?? 'Tuntematon komento' }));
      } else if (msg.type === 'say' && typeof msg.text === 'string') {
        return this.say(msg.text, socket);
      } else if (msg.type === 'hidehere' || msg.type === 'showplaces' || msg.type === 'showmap') {
        // Ei chat-komentona: "olen kotona" ei kuulu julkiseen chattiin.
        const gate = this.o.engine().location;
        const area = msg.area === 'rural' ? 'rural' : 'town';
        const text = msg.type === 'showmap' ? (gate.open(now, true) ? (['visible', 'last', 'rough'].includes(gate.status(now)) ? 'Kartta näkyy' : gate.status(now) === 'end' ? 'Lopetusruutu on päällä. Paina Live, niin kartta tulee näkyviin' : gate.status(now) === 'nosignal' ? 'Kartta on päällä ja tulee näkyviin, kun puhelin lähettää paikan' : `Kartta on päällä ja tulee näkyviin ${gate.waitSeconds(now)} sekunnin päästä`) : 'Kartta on päällä, mutta olet asetussivulla lisätyllä alueella. Poista alue asetussivulta tai lähde alueelta.')
          : msg.type === 'showplaces' ? (gate.clearSafePlaces(now), gate.enabled ? 'Itse piilotetut paikat poistettu' : 'Suojat poistettu. Avaa kartta: Näytä kartta')
          : gate.hideHere(now, false, area) ? `Paikka piilotettu vähintään ${area === 'rural' ? '3 kilometrin' : '500 metrin'} säteellä. Kartta tulee näkyviin, kun lähdet alueelta.`
            : 'Puhelimelta ei ole tullut GPS-paikkaa 10 minuuttiin, joten paikkaa ei voitu piilottaa. Avaa puhelimen sovellus ja paina Aloita. Kartan saa pois: !map hide';
        socket.send(JSON.stringify({ type: 'reply', text }));
      } else if (msg.type === 'collect' && typeof msg.on === 'boolean') {
        this.o.engine().collect(msg.on, now);
        socket.send(JSON.stringify({ type: 'reply', text: msg.on ? 'Keräys on päällä. Paina puhelimen sovelluksessa Aloita.' : 'Keräys lopetettu. Puhelimen ja kellon tietoja ei enää oteta vastaan, ja sovellus lopettaa lähetyksen.' }));
      } else if (msg.type === 'test' && typeof msg.name === 'string') {
        if (this.o.onTest) this.o.onTest(msg.name, now);
        const reply = this.o.onTest ? 'Testi lähetetty' : this.o.engine().test(msg.name, now);
        socket.send(JSON.stringify({ type: 'reply', text: reply }));
      }
      else return;
      this.broadcast(now);
    };
    return { message, closed };
  }

  private say(raw: string, socket: Socket) {
    const reply = (text: string) => { try { socket.send(JSON.stringify({ type: 'reply', text })); } catch { /* yhteys katkesi */ } };
    const text = [...raw.replace(/[\p{Cc}\s]+/gu, ' ').trim()].slice(0, 400).join(''), send = this.o.say?.();
    if (!text) return;
    if (!send) return reply('EI LÄHETETTY: anna ensin lupa asetussivulla kohdassa Kirjoita chattiin');
    send(text).then(reply, () => reply('EI LÄHETETTY: yritä uudelleen'));
  }

  /** Vastauksen otsake, josta sovellus tietää lopettaa. Muille ohjelmille siitä ei ole haittaa. */
  get stopped() { return !this.o.engine().collecting; }

  /** Anturi ei saa koskaan tilaa eikä sijaintia. */
  private watchers() { return [...this.clients].filter((c) => c.role !== 'sensor'); }
  get empty() { return this.clients.size === 0; }

  private sendLive(c: Client, now: number) {
    if (c.role !== 'overlay') return;
    const live = JSON.stringify(this.o.engine().location.live(now));
    if (live !== c.live) { c.live = live; c.socket.send(`{"type":"live","live":${live}}`); }
  }
  private push(c: Client, now: number, state = JSON.stringify(this.o.engine().publicState(now)), map = mapJson(this.o.engine().publicMap(now))) {
    if (c.role === 'sensor') return;
    if (state !== c.state) { c.state = state; c.socket.send(`{"type":"state","state":${state}}`); }
    // Striimaajan näkymä ei piirrä karttaa, joten sille ei lähetetä reittiä.
    const step = c.role === 'overlay' ? mapMessage(c.map, map) : null;
    if (step) { c.map = map; c.socket.send(step); }
    this.sendLive(c, now);
    if (c.role !== 'control') return;
    const dash = JSON.stringify(this.dashboard(now));
    if (dash !== c.dash) { c.dash = dash; c.socket.send(`{"type":"dash","dash":${dash}}`); }
  }
  /** Vahvistus kelpaa vain, jos kukaan ei ilmoita mikin olevan auki. */
  private mic(): Dashboard['mic'] {
    const manual = this.o.engine().micManual;
    const all = [this.o.mic?.() ?? null, ...[...this.clients].map((c) => c.mic)].filter((m) => m !== null);
    if (!all.length) return { manual, link: 'none', muted: null };
    const good = all.filter((m) => m.ok);
    if (!good.length) return { manual, link: 'error', muted: null };
    return { manual, link: 'ok', muted: good.some((m) => m.muted === false) ? false : good.some((m) => m.muted === null) ? null : true };
  }

  private dashboard(now: number): Dashboard {
    // Aika kymmenen sekunnin tarkkuudella, jotta viesti ei muutu joka hetki.
    const round = (t: number | null) => t && Math.floor(t / 10_000) * 10_000;
    const d = this.o.engine().dashboard(now), kick = this.o.kick?.() ?? null;
    return {
      ...d, mic: this.mic(), phoneAt: round(d.phoneAt), gpsAt: round(d.gpsAt), watchAt: round(d.watchAt), botAt: round(this.botAt), kick: kick && { ...kick, lastAt: round(kick.lastAt) },
      mapBroken: [...this.clients].some((c) => c.mapBroken),
      chatWrite: !!this.o.say?.(),
      overlays: [...this.clients].filter((c) => c.role === 'overlay').length,
    };
  }

  private checkObs() { this.o.engine().obsLinked = this.mic().link === 'ok'; }

  broadcast(now: number) {
    this.checkObs();
    const watchers = this.watchers();
    if (!watchers.length) return;
    const state = JSON.stringify(this.o.engine().publicState(now));
    const map = mapJson(this.o.engine().publicMap(now));
    for (const c of watchers) this.push(c, now, state, map);
  }
  effect(effect: Effect) {
    const s = JSON.stringify({ type: 'effect', effect });
    for (const c of this.watchers()) c.socket.send(s);
  }
  /** Avainten vaihto katkaisee vanhat yhteydet. */
  kick(only?: ClientRole, code = 4001) { for (const c of [...this.clients]) if (!only || c.role === only) { this.clients.delete(c); c.socket.close(code, 'auth'); } }
}
