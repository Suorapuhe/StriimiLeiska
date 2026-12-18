import type { Engine } from '../core/engine';
import { parseHealth } from '../core/health';
import { parsePhone, parseStatus } from '../core/location';
import { clean } from '../core/text';
import { parseKickbot } from '../kick/kickbot';
import type { Dashboard, Effect } from '../core/types';
import type { MicReport } from './obs';

export type ClientRole = 'overlay' | 'control' | 'sensor';
export interface Socket { send(text: string): void; close(code: number, reason: string): void }
interface Client { socket: Socket; role: ClientRole; state: string; map: string; dash: string; mic: MicReport | null; mapBroken?: boolean }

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
    if (!page && (body as { start?: unknown } | null)?.start === true) this.o.engine().collect(true, now);
    const s = parseStatus(body, now);
    if (s && !page) this.appAt = now;
    if (s) this.input({ type: 'phone', ...s }, now);
    const p = parsePhone(body, now);
    if (p) this.input({ type: 'location', ...p }, now);
  }

  /** KickBotin widget: vain polli ja raidi. Palauttaa virheen tai null. */
  bot(body: unknown, now: number): string | null {
    const r = parseKickbot(body, now);
    if ('error' in r) return r.error;
    this.botAt = now;
    if (r.event) { this.o.engine().tick(now); this.o.engine().handle(r.event, now); }
    return null;
  }

  /** `allow` rajaa roolit, esimerkiksi tunnelista kelpaa vain anturi. */
  join(socket: Socket, allow: (role: ClientRole) => boolean = () => true) {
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
        const role = msg.type === 'auth' ? this.o.role(msg.key) : null;
        if (!role || !allow(role)) return close(4001, 'auth');
        clearTimeout(timer);
        client = { socket, role, state: '', map: '', dash: '', mic: null };
        socket.send(JSON.stringify({ type: 'hello', role, demo: !!this.o.onTest }));
        this.clients.add(client);
        this.push(client, now);
        return;
      }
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
        const text = msg.type === 'showmap' ? (gate.open(now, true) ? (gate.status(now) === 'visible' ? 'Kartta näkyy' : gate.status(now) === 'nosignal' ? 'Kartta on päällä ja tulee näkyviin, kun puhelin lähettää paikan' : 'Kartta on päällä ja tulee näkyviin viiveen jälkeen') : 'Kartta on päällä, mutta olet asetussivulla lisätyllä alueella. Poista alue asetussivulta tai lähde alueelta.')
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

  private push(c: Client, now: number, state = JSON.stringify(this.o.engine().publicState(now)), map = JSON.stringify(this.o.engine().publicMap())) {
    if (c.role === 'sensor') return;
    if (state !== c.state) { c.state = state; c.socket.send(`{"type":"state","state":${state}}`); }
    if (map !== c.map) { c.map = map; c.socket.send(`{"type":"map","map":${map}}`); }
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
    const map = JSON.stringify(this.o.engine().publicMap());
    for (const c of watchers) this.push(c, now, state, map);
  }
  effect(effect: Effect) {
    const s = JSON.stringify({ type: 'effect', effect });
    for (const c of this.watchers()) c.socket.send(s);
  }
  /** Avainten vaihto katkaisee vanhat yhteydet. */
  kick() { for (const c of [...this.clients]) { this.clients.delete(c); c.socket.close(4001, 'auth'); } }
}
