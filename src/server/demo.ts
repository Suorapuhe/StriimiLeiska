import type { Engine } from '../core/engine';
import type { Point, StreamEvent } from '../core/types';

// Keksitty kävely Helsingissä. Demo ei ota yhteyttä Kickiin.
const WALK: Point[] = [
  [24.9507, 60.1788], [24.9501, 60.1801], [24.9496, 60.1815], [24.9493, 60.1830], [24.9492, 60.1842],
  [24.9512, 60.1846], [24.9530, 60.1850], [24.9549, 60.1853], [24.9568, 60.1857], [24.9590, 60.1862],
  [24.9606, 60.1850], [24.9617, 60.1836], [24.9600, 60.1825], [24.9580, 60.1815], [24.9555, 60.1803], [24.9530, 60.1793],
];
const NAMES = ['Aino_IRL', 'Mikko88', 'Lumiukko', 'ReissuRami', 'KickKalle', 'Sannis', 'PubiPete', 'Kaamos', 'Torille', 'VeeraV'];

export class Demo {
  private n = 0;
  private step = 0;
  private battery = 82;
  private steps = 9_930;
  private walked = 0;

  constructor(private engine: Engine, private random = Math.random) {}

  private send(e: Record<string, unknown>, now: number) {
    this.engine.handle({ id: `demo-${process.pid}-${this.n++}`, source: 'demo', ...e } as unknown as StreamEvent, now);
  }
  private name() { return NAMES[Math.floor(this.random() * NAMES.length)]!; }

  start(now: number) {
    const command = (text: string) => this.send({ type: 'chat', text, user: { id: 'demo-owner', name: 'Striimaaja', role: 'owner' } }, now);
    command('!subs 68');
    for (const [name, amount] of [['KickKalle', 2500], ['Kaamos', 1200], ['Torille', 500]] as const) this.send({ type: 'kicks', name, amount }, now);
    command('!addgoal Löydä paras korvapuusti');
    command('!addgoal Kysy kolmelta turistilta vitsi');
    command('!addgoal Kävele 10 km');
    command('!goal1done');
    this.send({ type: 'place', city: 'Helsinki', country: 'Suomi', tz: 'Europe/Helsinki' }, now);
    this.send({ type: 'weather', tempC: -3, text: 'lumisadetta' }, now);
    // Kuljettu alkumatka, jotta reitti näkyy heti.
    for (let ago = 360; ago > 0; ago--) this.walk(now - ago * 1000);
    this.everySecond(now);
  }

  /** Noin 6 km/h */
  private walk(now: number) {
    const t = (this.walked++ / 90) % WALK.length;
    const a = WALK[Math.floor(t)]!, b = WALK[(Math.floor(t) + 1) % WALK.length]!, f = t % 1;
    this.send({ type: 'location', lon: a[0] + (b[0] - a[0]) * f, lat: a[1] + (b[1] - a[1]) * f, battery: this.battery }, now);
    this.send({ type: 'phone', net: '5G', signal: 3 }, now);
  }

  everySecond(now: number) {
    this.step++;
    if (this.step % 60 === 0) this.battery = Math.max(5, this.battery - 1);
    this.walk(now);
    this.steps += 1 + Math.floor(this.random() * 3);
    this.send({ type: 'health', heartRate: Math.round(112 + 16 * Math.sin(this.step / 25) + this.random() * 3), steps: this.steps }, now);
    for (let i = 0; i < 6; i++) this.chatter(now);
  }

  private small(now: number) {
    const name = NAMES[Math.floor(this.random() ** 2 * NAMES.length)]!;
    this.send({ type: 'chat', text: 'moi', user: { id: name, name, role: 'viewer' } }, now);
  }

  /** Feikkikatsojat vastaavat sen mukaan, mitä ruudulla on. */
  private chatter(now: number) {
    const s = this.engine.publicState(now);
    const id = `v${Math.floor(this.random() * 400)}`;
    const say = (text: string) => this.send({ type: 'chat', text, user: { id, name: this.name(), role: 'viewer' } }, now);
    if (s.vote && !s.vote.ended && (!s.slot || this.random() < 0.5)) return say(this.random() < 0.7 ? '1' : '2');
    if (s.slot && !s.slot.kick) return say('ABCDE'[Math.floor(this.random() ** 1.5 * s.slot.options.length)]!);
    if (this.random() < 0.3) this.small(now);
  }

  test(name: string, now: number) {
    const events: Record<string, Record<string, unknown>> = {
      follow: { type: 'follow' }, sub: { type: 'sub', months: 7 }, gift: { type: 'gift', count: 10 },
      raid: { type: 'raid', viewers: 312 }, kicks: { type: 'kicks', amount: 500 },
    };
    if (name === 'kickpoll') return this.send({ type: 'kickpoll', at: now, title: 'Mitä syödään?', remaining: 60, duration: 60, show: 10, options: ['Pizza', 'Lohikeitto', 'Burgeri', 'Sushi'].map((n) => ({ name: n, votes: Math.floor(this.random() * 90) })) }, now);
    if (name === 'map') { this.engine.test(name, now); return; }
    if (Object.hasOwn(events, name)) this.send({ name: this.name(), ...events[name] }, now);
  }
}

export const demoConfig = {
  map: { enabled: true, delaySeconds: 0, decimals: 5, privacyZones: [{ lat: 60.2, lon: 24.9, radiusM: 100 }], startZoneM: 0 },
  goals: [{ target: 100, label: 'Avantouinti' }, { target: 200, label: 'Yö teltassa' }],
};
