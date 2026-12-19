import { z } from 'zod';

const zone = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  radiusM: z.number().min(50).max(50_000),
});

export const SOUND_NAMES = ['off', 'kilahdus', 'kolikko', 'kassa', 'fanfaari', 'nousu', 'kumu'] as const;
export type SoundName = (typeof SOUND_NAMES)[number];
/** Oma ääni on muotoa "oma:" ja tiedoston tiiviste. Osoitetta tai tiedostonimeä ei hyväksytä. */
const sound = z.union([z.enum(SOUND_NAMES), z.templateLiteral(['oma:', z.string().regex(/^[0-9a-f]{16}$/)])]);
export type SoundChoice = z.infer<typeof sound>;

/** Teemat ja niiden nimet. Värit ovat tiedostossa src/overlay/theme.css. */
export const THEMES = {
  kyltti: 'Liikennekyltti', peli: 'Tumma pelipaneeli',
  ruusukulta: 'Ruusukulta', laventeli: 'Laventeli', auringonlasku: 'Auringonlasku', revontulet: 'Revontulet',
  smaragdi: 'Smaragdi', jaakristalli: 'Jääkristalli', mustakulta: 'Musta ja kulta',
} as const;
const themes = Object.keys(THEMES) as (keyof typeof THEMES)[];

const seconds = z.number().int().min(0).max(86_400);

export const configSchema = z.strictObject({
  port: z.number().int().min(1024).max(65_535).default(4747),
  /** Poistettu teema "yo" vaihtuu lähimpään, jotta vanhat asetukset toimivat */
  theme: z.preprocess((v) => (v === 'yo' ? 'mustakulta' : v), z.enum(themes)).default('kyltti'),
  /** Widgetit, joita ei näytetä: esim. ["missions", "compass"] */
  hiddenWidgets: z.array(z.string()).default([]),
  map: z.strictObject({
    enabled: z.boolean().default(false),
    /** Striimaaja valitsee viiveen itse. 0 = kartta näyttää paikan heti */
    delaySeconds: seconds.default(0),
    /** 4 desimaalia on noin 10 metriä */
    decimals: z.number().int().min(2).max(6).default(4),
    privacyZones: z.array(zone).default([]),
    /** Paikka, jossa striimi alkaa (koti, hotelli), piilotetaan itsestään tältä säteeltä. 0 = pois */
    startZoneM: z.number().int().min(0).max(5000).default(400),
  }).prefault({}),
  goals: z.array(z.strictObject({ target: z.number().int().positive(), label: z.string().max(60) })).default([]),
  subathon: z.strictObject({
    startSeconds: seconds.default(4 * 3600),
    /** Kellossa voi olla jäljellä enintään näin paljon */
    maxSeconds: z.number().int().positive().default(48 * 3600),
    subSeconds: seconds.default(300),
    giftSeconds: seconds.default(300),
    /** Jokaisesta täydestä määrästä Kicksejä tulee kicksStepSeconds lisää aikaa */
    kicksStep: z.number().int().positive().default(500),
    kicksStepSeconds: seconds.default(300),
    /** !happyhour2 kestää tämän verran */
    happyHourSeconds: z.number().int().min(60).max(86_400).default(3600),
  }).prefault({}),
  xp: z.strictObject({
    enabled: z.boolean().default(true),
    perStep: z.number().min(0).max(1000).default(1),
    perSub: z.number().min(0).max(1e6).default(10),
    /** Suoritettu tehtävä (!goal1done) */
    perGoal: z.number().int().min(0).max(1e6).default(250),
    per100Kicks: z.number().min(0).max(1e6).default(2),
    /** Ensimmäisen tason pituus. Seuraavat pitenevät tasaisesti. */
    levelXp: z.number().int().min(10).max(1e7).default(1000),
  }).prefault({}),
  /** Milloin tehtävät näkyvät: komennolla !tasks, aina, koko subathonin ajan tai ei koskaan */
  missions: z.enum(['command', 'always', 'subathon', 'off']).default('command'),
  /** Kuinka kauan !tasks näyttää listan, ja kuinka pian moderaattori saa näyttää sen uudelleen */
  taskSeconds: z.number().int().min(5).max(600).default(30),
  /** Kuinka kauan uusi tukija näkyy vasemmassa yläkulmassa, 0 = kunnes uudempi syrjäyttää */
  feedSeconds: z.number().int().min(0).max(3600).default(60),
  taskCooldownSeconds: z.number().int().min(0).max(7200).default(300),
  /** Ilmoitusten äänet. off = ei ääntä */
  sounds: z.strictObject({
    volume: z.number().int().min(0).max(100).default(60),
    follow: sound.default('kilahdus'),
    sub: sound.default('fanfaari'),
    gift: sound.default('fanfaari'),
    kicks: sound.default('kolikko'),
    raid: sound.default('kumu'),
    /** Tehtävä suoritettu tai taso nousi */
    goal: sound.default('nousu'),
  }).prefault({}),
  /** Botit, joita ei lasketa chattaajiin */
  chatIgnore: z.array(z.string()).default(['Nightbot', 'StreamElements', 'Streamlabs', 'KickBot', 'BotRix', 'Moobot', 'Fossabot']),
  /** Tunnelin osoite, esim. "kone.verkko.ts.net". Sen kautta pääsee vain kellon dataan. */
  publicHost: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/).optional(),
  /** OBS:n ohjaus: !start aloittaa lähetyksen ja !stop lopettaa sen. Salasana: OBS_PASSWORD tiedostossa .env */
  obs: z.strictObject({
    enabled: z.boolean().default(false),
    /** Salaamaton ws:// kelpaa vain samalla koneella. Muualle vaaditaan wss:// */
    url: z.string().regex(/^(ws:\/\/(127\.0\.0\.1|localhost)(:\d+)?|wss:\/\/[^\s/@]+)\/?$/, 'Käytä osoitetta ws://127.0.0.1:4455 tai salattua wss://-osoitetta').default('ws://127.0.0.1:4455'),
    /** Äänilähteet, jotka ovat mykkinä aina kun kuva on piilossa (aloitus, tauko, lopetus) */
    muteInputs: z.array(z.string().min(1)).default([]),
  }).prefault({}),
  /** Aloitusruudun kesto ennen kuin kuva aukeaa */
  startSeconds: z.number().int().min(5).max(3600).default(60),
  endSeconds: z.number().int().min(30).max(1800).default(120),
  voteSeconds: seconds.default(60),
  /** 1/2-äänestys alkaa itsestään, kun näin moni eri katsoja kirjoittaa 1 tai 2. 0 = vain komennolla !vote */
  voteAutoPeople: z.number().int().min(0).max(1000).default(3),
  pollSeconds: seconds.default(120),
}).superRefine((c, ctx) => {
  if (c.map.enabled && c.map.privacyZones.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['map', 'privacyZones'], message: 'Kartta vaatii vähintään yhden yksityisyysalueen, esimerkiksi kotisi.' });
  }
});

export type Config = z.infer<typeof configSchema>;
export const parseConfig = (raw: unknown): Config => configSchema.parse(raw);
