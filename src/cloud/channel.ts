import { DurableObject } from 'cloudflare:workers';
import { soundId } from '../hub/sound';
import { parseConfig, type Config } from '../core/config';
import { Engine, type SavedState } from '../core/engine';
import { Room, type ClientRole } from '../hub/room';
import { keyMatches, newKey } from '../hub/security';
import { GiftGate } from '../kick/gifts';
import { KickError, type ChatPass } from '../kick/client';
import type { KickEvent } from '../kick/events';
import { Surroundings } from '../services/surroundings';
import { channelAllowed, kickFor, outbound, type Env } from './env';

interface Owner { id: number; name: string }
/**
 * `bot` ei ole yhteyden rooli: sillä voi vain lähettää pollin tai raidin.
 * Ohjaukseen ei ole avainta lainkaan: striimaajan näkymä vaatii kanavan omistajan Kick-kirjautumisen.
 */
type KeyName = Exclude<ClientRole, 'control'> | 'bot';
type Keys = Record<KeyName, string>;
/** `app` = Android-sovellus, jonka kirjautunut omistaja on liittänyt */
interface Session { hash: string; until: number; app?: boolean }

const TICK_MS = 500, VIEWERS_MS = 60_000, SAVE_MS = 15_000, SESSION_MS = 30 * 24 * 3600_000, APP_MS = 365 * 24 * 3600_000, LINK_MS = 15 * 60_000, RESUBSCRIBE_MS = 12 * 3600_000;
const newKeys = (): Keys => ({ overlay: newKey(), sensor: newKey(), bot: newKey() });
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Näin monta ladattua mutta käyttämätöntä ääntä säilyy */
const SPARE_SOUNDS = 8;

/** Yksi kanava: moottori, avaimet, asetukset ja yhteydet. Kanavat eivät näe toistensa tietoja. */
export class Channel extends DurableObject<Env> {
  private owner?: Owner;
  private keys?: Keys;
  private chat?: ChatPass;
  private talking: Promise<unknown> = Promise.resolve();
  private raw: object = {};
  private engine!: Engine;
  private room: Room;
  private around: Surroundings;
  private timer: ReturnType<typeof setInterval> | null = null;
  private savedText = '';
  private savedAt = 0;
  private kick = { viewers: null as number | null, live: false, subs: null as number | null, lastAt: null as number | null, ok: false };
  private viewersAt = 0;
  private gifts = new GiftGate();
  private giftTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.room = new Room({
      engine: () => this.engine, kick: () => this.kick,
      role: (key) => (this.keys && (['sensor', 'overlay'] as const).find((r) => keyMatches(key, `${this.owner!.id}.${this.keys![r]}`))) || null,
      say: () => (this.chat ? (text) => this.say(text) : null),
    });
    this.around = new Surroundings(outbound(env), (e) => this.engine.handle({ id: crypto.randomUUID(), source: 'panel', ...e }, Date.now()), env.USER_AGENT || 'StriimiLeiska/0.1');
    ctx.blockConcurrencyWhile(async () => {
      const s = ctx.storage;
      this.owner = await s.get<Owner>('owner');
      this.keys = await s.get<Keys>('keys');
      this.chat = await s.get<ChatPass>('chat');
      this.raw = (await s.get<object>('config')) ?? {};
      this.build(parseConfig(this.raw), await s.get<SavedState>('state'));
    });
  }

  private build(config: Config, saved?: SavedState) {
    this.engine = new Engine({ config, saved, onEffect: (e) => this.room.effect(e) });
  }
  /** Poistettu sallittujen listalta: avaimet lakkaavat toimimasta heti seuraavan julkaisun jälkeen. */
  private get active() { return !!this.owner && !!this.keys && channelAllowed(this.env, this.owner); }

  private async save(force = false) {
    const now = Date.now();
    if (!this.owner || (!force && now - this.savedAt < SAVE_MS)) return;
    this.savedAt = now;
    const state = this.engine.save(), text = JSON.stringify(state);
    if (text === this.savedText) return;
    this.savedText = text;
    await this.ctx.storage.put('state', state);
  }

  private tick() {
    const now = Date.now();
    this.engine.tick(now);
    this.room.broadcast(now);
    if (now - this.viewersAt > VIEWERS_MS) {
      this.viewersAt = now;
      void kickFor(this.env).stream(this.owner!.id).then((s) => {
        this.kick = { ...this.kick, ...s, ok: true };
        // Varmistus, jos Kickin viesti liven katkeamisesta jäi matkalle.
        const before = this.engine.live;
        this.engine.setLive(s.live, Date.now(), true);
        if (this.engine.live !== before) void this.save(true);
      }, () => { this.kick = { ...this.kick, viewers: null, ok: false }; });
    }
    void this.around.tick(this.engine.location.areaPoint, now);
    if (this.room.empty && this.timer) { clearInterval(this.timer); this.timer = null; void this.save(true); } else void this.save();
  }

  /* ---- Kirjautuminen. Worker on jo varmistanut Kickiltä, kuka käyttäjä on. ---- */
  async login(owner: Owner, chat?: ChatPass): Promise<string> {
    this.owner = owner;
    this.keys ??= newKeys();
    if (chat) { this.chat = chat; await this.ctx.storage.put('chat', chat); }
    const token = newKey(), now = Date.now();
    await this.ctx.storage.put({ owner, keys: this.keys });
    await this.addSession({ hash: await sha(token), until: now + SESSION_MS }, now);
    return token;
  }
  /** Selaimen kirjautumiset eivät saa työntää ulos liitettyä puhelinta. */
  private async addSession(fresh: Session, now: number) {
    const all = ((await this.ctx.storage.get<Session[]>('sessions')) ?? []).filter((s) => s.until > now);
    await this.ctx.storage.put('sessions', [...all.filter((s) => !s.app).slice(fresh.app ? -10 : -9), ...all.filter((s) => s.app).slice(fresh.app ? -4 : -5), fresh]);
  }
  /** Kirjautuminen jatkuu itsestään niin kauan kuin näkymää käytetään. */
  async renew(token: string): Promise<boolean> {
    if (!(await this.signedIn(token))) return false;
    const hash = await sha(token), now = Date.now();
    const sessions = ((await this.ctx.storage.get<Session[]>('sessions')) ?? []).map((s) => (s.hash === hash ? { ...s, until: now + (s.app ? APP_MS : SESSION_MS) } : s));
    await this.ctx.storage.put('sessions', sessions);
    return true;
  }

  /* ---- Android-sovelluksen liittäminen: vain kirjautunut omistaja saa koodin, ja se kelpaa kerran ---- */
  async appLink(token: string): Promise<string | null> {
    if (!(await this.signedIn(token))) return null;
    const code = newKey();
    await this.ctx.storage.put('link', { hash: await sha(code), until: Date.now() + LINK_MS });
    return `/app#key=${this.owner!.id}.${this.keys!.sensor}&control=${this.owner!.id}.${code}`;
  }
  async redeem(code: string): Promise<string | null> {
    if (!this.active) return null;
    const hash = await sha(code), now = Date.now(), link = await this.ctx.storage.get<Session>('link');
    if (!link || link.until < now || link.hash !== hash) return null;
    await this.ctx.storage.delete('link');
    const token = newKey();
    await this.addSession({ hash: await sha(token), until: now + APP_MS, app: true }, now);
    return token;
  }
  private async signedIn(token: string) {
    if (!this.active) return false;
    const hash = await sha(token), now = Date.now();
    return ((await this.ctx.storage.get<Session[]>('sessions')) ?? []).some((s) => s.hash === hash && s.until > now);
  }
  private view() {
    const { id, name } = this.owner!;
    const key = (r: KeyName) => `${id}.${this.keys![r]}`;
    return { name, keys: { overlay: key('overlay'), sensor: key('sensor'), bot: key('bot') }, config: this.engine.currentConfig(), chat: !!this.chat };
  }
  async info(token: string) { return (await this.signedIn(token)) ? this.view() : null; }
  async logout(token: string) {
    const hash = await sha(token);
    const sessions = (await this.ctx.storage.get<Session[]>('sessions')) ?? [];
    await this.ctx.storage.put('sessions', sessions.filter((s) => s.hash !== hash));
    // Avoimet näkymät yhdistävät uudelleen, ja uloskirjautunut jää ulos.
    this.room.kick('control', 4000);
  }
  /** Uudet avaimet ja kaikki muut kirjautumiset ulos. Vanhat osoitteet lakkaavat toimimasta heti. */
  async rotate(token: string) {
    if (!(await this.signedIn(token))) return null;
    this.keys = newKeys();
    const hash = await sha(token);
    const sessions = ((await this.ctx.storage.get<Session[]>('sessions')) ?? []).filter((s) => s.hash === hash);
    await this.ctx.storage.delete('link');
    await this.ctx.storage.put({ keys: this.keys, sessions });
    this.room.kick();
    return this.view();
  }
  async configure(token: string, patch: object): Promise<{ errors: string[] } | null> {
    if (!(await this.signedIn(token))) return null;
    const raw = { ...this.raw, ...patch };
    let config: Config;
    try { config = parseConfig(raw); } catch (e) {
      return { errors: (e as { issues?: { path: PropertyKey[]; message: string }[] }).issues?.map((i) => `${i.path.join('.')}: ${i.message}`) ?? ['Asetukset eivät kelpaa'] };
    }
    // Uuden alueen sisällä jo kuljettu reitti ei saa jäädä näkyviin.
    if (JSON.stringify(config.map) !== JSON.stringify(this.engine.config.map)) this.engine.location.reset();
    this.raw = raw;
    const old = this.engine;
    this.build(config, old.save());
    this.engine.takeOver(old);
    // Tallennettu asetus voittaa kesken striimin painetut napit.
    if ('hiddenWidgets' in patch || 'xp' in patch) this.engine.shown = {};
    await this.ctx.storage.put('config', raw);
    await this.save(true);
    this.room.broadcast(Date.now());
    return { errors: [] };
  }

  /* ---- Kirjoittaminen Kickin chattiin ---- */
  /** Viestit lähtevät yksi kerrallaan, jotta kaksi viestiä ei uusi lupaa yhtä aikaa: vanha lupa kelpaa vain kerran. */
  private say(text: string): Promise<string> {
    const run = this.talking.then(() => this.sayNow(text));
    this.talking = run;
    return run;
  }
  private async sayNow(text: string): Promise<string> {
    const kick = kickFor(this.env);
    const renew = async () => { this.chat = await kick.refreshChat(this.chat!); await this.ctx.storage.put('chat', this.chat); };
    if (!this.chat) return 'Chatin lupa puuttuu. Anna se asetussivulla: Kirjoita chattiin';
    try {
      const fresh = this.chat.until - Date.now() < 60_000;
      if (fresh) await renew();
      try { await kick.sendChat(this.chat, this.owner!.id, text); } catch (e) {
        if (fresh || !(e instanceof KickError) || e.status !== 401) throw e;
        await renew();
        await kick.sendChat(this.chat, this.owner!.id, text);
      }
      return 'Lähetetty chattiin';
    } catch (e) {
      const status = e instanceof KickError ? e.status : 0;
      if (status === 429) return 'EI LÄHETETTY: liian monta viestiä. Odota hetki.';
      if (status === 400 || status === 401 || status === 403) return 'EI LÄHETETTY: Kick ei hyväksynyt. Jos tämä toistuu, anna lupa uudelleen asetussivulla: Kirjoita chattiin';
      return 'EI LÄHETETTY: Kick ei vastannut. Yritä uudelleen.';
    }
  }
  async forgetChat(token: string) {
    if (!(await this.signedIn(token))) return null;
    const old = this.chat;
    this.chat = undefined;
    await this.ctx.storage.delete('chat');
    if (old) await kickFor(this.env).dropChat(old);
    this.room.broadcast(Date.now());
    return this.view();
  }

  /* ---- Kick ---- */
  async kickSubscribe(): Promise<{ failed: string[]; lastAt: number | null }> {
    const failed = await kickFor(this.env).subscribe(this.owner!.id);
    if (!failed.length) await this.ctx.storage.put('subscribedAt', Date.now());
    return { failed, lastAt: this.kick.lastAt };
  }
  /** Worker on tarkistanut allekirjoituksen ennen tätä. */
  async kickEvent(k: KickEvent) {
    if (!this.active || k.broadcaster !== this.owner!.id) return;
    const now = Date.now();
    this.kick = { ...this.kick, lastAt: now, ok: true, ...(k.event.type === 'live' ? { live: k.event.on } : {}) };
    if (this.gifts.hold(k, now)) return this.waitGifts(now);
    this.engine.tick(now);
    this.engine.handle(k.event, now);
    // Subit, Kicksit ja liven tila talteen heti. Chat riittää 15 sekunnin välein.
    await this.save(!this.timer || k.event.type !== 'chat');
  }

  private waitGifts(now: number) {
    if (this.giftTimer) clearTimeout(this.giftTimer);
    const ms = this.gifts.next(now);
    this.giftTimer = ms === null ? null : setTimeout(() => {
      const at = Date.now(), ready = this.gifts.due(at);
      this.engine.tick(at);
      for (const k of ready) this.engine.handle(k.event, at);
      this.room.broadcast(at);
      this.ctx.waitUntil(this.save(true));
      this.waitGifts(at);
    }, ms + 20);
  }

  /* ---- Puhelin ja kello ---- */
  async sensor(kind: 'health' | 'phone', key: string, body: unknown): Promise<'ok' | 'stop' | null> {
    if (!this.active || !keyMatches(key, `${this.owner!.id}.${this.keys!.sensor}`)) return null;
    this.room[kind](body, Date.now());
    await this.save(!this.timer);
    return this.room.stopped ? 'stop' : 'ok';
  }

  /* ---- KickBotin widget ---- */
  /** Striimaajan oma ilmoitusääni. Nimi on sisällön tiiviste, joten sama ääni tallentuu kerran. */
  async addSound(token: string, bytes: Uint8Array): Promise<string | null> {
    const id = await soundId(bytes);
    if (!(await this.signedIn(token))) return null;
    const used = Object.values(this.engine.config.sounds).map(String), s = this.ctx.storage;
    const all = [...((await s.get<string[]>('sounds')) ?? []).filter((x) => x !== id), id];
    // Käytössä olevat säilyvät aina. Muista jäävät uusimmat, jotta tila ei täyty.
    const spare = all.filter((x) => !used.includes(`oma:${x}`)).slice(-SPARE_SOUNDS);
    const keep = all.filter((x) => used.includes(`oma:${x}`) || spare.includes(x));
    await s.put({ [`sound:${id}`]: bytes, sounds: keep });
    const drop = all.filter((x) => !keep.includes(x)).map((x) => `sound:${x}`);
    if (drop.length) await s.delete(drop);
    return id;
  }
  async sound(key: string, id: string): Promise<Uint8Array | null> {
    if (!this.active || !keyMatches(key, `${this.owner!.id}.${this.keys!.overlay}`)) return null;
    return (await this.ctx.storage.get<Uint8Array>(`sound:${id}`)) ?? null;
  }

  async bot(key: string, body: unknown): Promise<{ status: 200 | 400 | 401; text: string }> {
    if (!this.active || !keyMatches(key, `${this.owner!.id}.${this.keys!.bot}`)) return { status: 401, text: 'Avain ei kelpaa. Kopioi KickBot-osoite uudelleen asetussivulta.' };
    const error = this.room.bot(body, Date.now());
    return error ? { status: 400, text: error } : { status: 200, text: 'ok' };
  }

  /** Worker on poistanut asiakkaan oman otsakkeen, joten `x-session` tulee aina kirjautumisevästeestä. */
  override async fetch(request: Request): Promise<Response> {
    if (!this.active) return new Response('Kielletty', { status: 403 });
    const token = request.headers.get('x-session'), owner = token !== null;
    if (owner && !(await this.signedIn(token))) return new Response('Kirjaudu uudelleen', { status: 403 });
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    const c = this.room.join({
      send: (t) => { try { server.send(t); } catch { c.closed(); } },
      close: (code, reason) => { try { server.close(code, reason); } catch { /* jo kiinni */ } },
    }, undefined, owner);
    server.addEventListener('message', (e) => c.message(typeof e.data === 'string' ? e.data : ''));
    server.addEventListener('close', () => { c.closed(); try { server.close(); } catch { /* jo kiinni */ } });
    server.addEventListener('error', () => c.closed());
    if (!this.timer) this.timer = setInterval(() => this.tick(), TICK_MS);
    // Kick poistaa tilauksen, jos hub on ollut vuorokauden pois. Siksi se varmistetaan striimin alussa.
    this.ctx.waitUntil((async () => {
      const at = (await this.ctx.storage.get<number>('subscribedAt')) ?? 0;
      if (Date.now() - at > RESUBSCRIBE_MS) await this.kickSubscribe();
    })().catch((e: Error) => console.error('Kick-tilaus:', e.message)));
    return new Response(null, { status: 101, webSocket: client });
  }
}
