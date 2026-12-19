import type { Config } from './config';

// Yhteinen tapahtumamuoto. Jokainen lähde (Kick, puhelin, kello, demo)
// muuntaa omat viestinsä näihin, joten muu koodi ei tiedä mistä tapahtuma tuli.

export type Source = 'kick' | 'kickbot' | 'demo' | 'panel';
export type Role = 'viewer' | 'mod' | 'owner';

export interface PollOption { name: string; votes: number }

type Payload =
  | { type: 'chat'; user: { id: string; name: string; role: Role }; text: string }
  | { type: 'follow'; name: string }
  | { type: 'sub'; name: string; months: number }
  | { type: 'gift'; name: string; count: number }
  | { type: 'raid'; name: string; viewers: number }
  | { type: 'kicks'; name: string; amount: number }
  /** Kickin oma /poll KickBotin kautta. Ajat sekunteina, `at` on lähetyshetki millisekunteina. */
  | { type: 'kickpoll'; at: number; title: string; options: PollOption[]; remaining: number | null; duration: number | null; show: number | null }
  | { type: 'kickpollend'; at: number }
  | { type: 'location'; lat: number; lon: number; battery?: number; charging?: boolean }
  /** Akku, laturi ja mobiiliyhteys. Tulee myös silloin, kun GPS ei toimi. */
  | { type: 'phone'; battery?: number; charging?: boolean; net?: NetType; signal?: number; gps?: GpsTrouble }
  /** Lähetys alkoi tai päättyi Kickissä */
  | { type: 'live'; on: boolean }
  | { type: 'health'; heartRate?: number; steps?: number; date?: string }
  | { type: 'place'; city: string; country: string; tz: string | null }
  | { type: 'weather'; tempC: number; text: string };

/** `id` on alustan viestitunniste. Sama id käsitellään vain kerran. */
export type StreamEvent = { id: string; source: Source } & Payload;

export type Alert =
  | { kind: 'follow' | 'sub' | 'gift' | 'raid' | 'kicks' | 'goal'; name: string; text: string };

export const NET_TYPES = ['2G', '3G', '4G', '5G', 'Wi-Fi'] as const;
export type NetType = (typeof NET_TYPES)[number];

export type Effect = { type: 'alert'; alert: Alert }
  | { type: 'xp'; amount: number; kind: 'steps' | 'sub' | 'kicks' | 'goal' } | { type: 'level'; level: number }
  /** Palvelimelle: OBS:n lähetys päälle tai pois. Ei mene overlayhin. */
  | { type: 'stream'; on: boolean }
  /** OBS:lle: puhelimen kuvalähde käyntiin uudelleen (!fix) */
  | { type: 'fix' };

export type Scene = 'start' | 'live' | 'brb' | 'end';

export interface Slot {
  title: string; options: { name: string; percent: number; winner: boolean }[]; status: string; endsAt: number | null;
  /** Kickin oma polli: äänestys tapahtuu Kickissä eikä kirjaimilla */
  kick: boolean;
}

/** Viimeisin tuki, uusin ensin */
export interface FeedItem { id: number; kind: Alert['kind']; name: string; text: string; at?: number }

export interface Ranked { name: string; amount: number }

/** Kaikki mitä overlay näkee. Tänne ei saa lisätä salaisuuksia tai viivästämätöntä sijaintia. */
export interface PublicState {
  theme: string;
  scene: Scene;
  sceneEndsAt: number | null;
  calm: boolean;
  /** Kehys toiselle kameralle (!cam) */
  camera: boolean;
  /** Pitääkö mikin olla mykkänä: striimaajan mykistys tai taukoruutu */
  micMuted: boolean;
  sounds: Config['sounds'];
  hiddenWidgets: string[];
  info: {
    weather: string | null; place: string | null; tz: string | null;
    battery: { percent: number; charging: boolean | null; stale: boolean } | null;
    /** Puhelimen yhteys. `bars` 0–4. Operaattorin tai verkon nimeä ei kerrota. */
    net: { type: NetType | null; bars: number | null; stale: boolean } | null;
  };
  /** Kompassin suunta. null = sijainti ei ole käytössä */
  heading: number | null;
  speedKmh: number | null;
  health: { heartRate: number | null; heartRateStale: boolean; steps: number | null };
  goal: { current: number; target: number; label: string } | null;
  xp: { level: number; total: number; current: number; needed: number } | null;
  subathon: { endsAt: number | null; pausedLeftMs: number | null; happy: { factor: number; endsAt: number } | null; /** Live on poikki, joten kello odottaa */ offline: boolean } | null;
  /** XP yhdestä tehtävästä, 0 = ei palkintoa */
  missionXp: number;
  missions: { id: number; text: string; done: boolean }[];
  feed: FeedItem[];
  slot: Slot | null;
  vote: { one: number; two: number; endsAt: number; ended: boolean } | null;
  summary: {
    /** Koko matka: kävely, pyörä ja kyydit yhdessä */
    km: number;
    /** Tämän striimin aikana kerätty XP */
    xp: number | null;
    chatters: Ranked[];
    kicks: Ranked[];
    /** Omat ja lahjoitetut subit yhteensä */
    subs: Ranked[];
    /** Kolme uusinta ja kaikkien uusien määrä */
    followers: string[];
    newFollowers: number;
  };
}

export interface ChatLine { id: number; name: string; text: string; role: Role; /** Mitä komennosta seurasi, esimerkiksi virheellinen muoto */ reply?: string }
/** Vain striimaajan omaan näkymään (ohjausavain). Ei koskaan overlayhin. */
export interface Dashboard {
  chat: ChatLine[];
  /** Kaikki tehtävät, myös silloin kun lista ei näy katsojille */
  missions: PublicState['missions'];
  /** start = lähtö- tai lopetuspaikka piilotettiin itsestään. rough = arvio, kunnes GPS löytyy. end = lopetusruutu on päällä. soon = puhelin on suojan ulkopuolella, mutta viive ei ole vielä kulunut, joten katsojat eivät näe karttaa */
  location: 'off' | 'hidden' | 'nosignal' | 'private' | 'start' | 'soon' | 'visible' | 'last' | 'rough' | 'end';
  /** Valittua viivettä jäljellä ennen kartan tuloa, sekunteina */
  mapWait: number;
  /** false = striimaaja on lopettanut puhelimen ja kellon tietojen keräyksen */
  collecting: boolean;
  /** Näkyykö osa katsojille (kompassi vain, kun kartta on päällä) */
  shown: Record<'compass' | 'player' | 'xp', boolean>;
  /** Jokin auki oleva overlay ei pysty piirtämään karttaa */
  mapBroken: boolean;
  safePlaces: number;
  phoneAt: number | null;
  /** Viimeisin kelvollinen GPS-paikka */
  gpsAt: number | null;
  /** Puhelimen kertoma syy, jos se ei saa paikkaa */
  gpsTrouble: GpsTrouble | null;
  /** Saako näkymästä kirjoittaa Kickin chattiin */
  chatWrite: boolean;
  watchAt: number | null;
  /** KickBotin widget ilmoittautui viimeksi */
  botAt: number | null;
  overlays: number;
  mic: {
    manual: boolean;
    /** none = OBS:ää ei ole kytketty, error = OBS ei vastaa tai lähteen nimi on väärä */
    link: 'none' | 'error' | 'ok';
    /** OBS:n vahvistama tila, null = ei vahvistettu */
    muted: boolean | null;
  };
  /** null = Kickiä ei ole kytketty tässä asennuksessa */
  kick: { viewers: number | null; live: boolean; subs: number | null; lastAt: number | null; ok: boolean } | null;
}

export type Point = [lon: number, lat: number];
/** Puhelimen suunta ja nopeus reaaliajassa. null = käytä viivästettyä tietoa. */
export interface Live { deg: number | null; kmh: number | null }
/** Vain reitin uudet pisteet. Koko reitti lähetetään, kun yhteys avautuu tai reitti muuttuu muuten kuin lopusta. */
export interface MapStep { position: MapState['position']; add: Point[] }

export interface MapState {
  /** null = kartta on piilotettu tai sijaintia ei saa näyttää */
  position: { point: Point; heading: number } | null;
  route: Point[][];
  pins: { point: Point }[];
}

/** off = sijainti pois päältä, weak = liian epätarkka, saver = virransäästö esti, none = puhelin ei anna paikkaa */
export interface GpsTrouble { why: 'off' | 'weak' | 'saver' | 'none'; meters: number | null }
