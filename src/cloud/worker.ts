import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { CSP, OVERLAY_CSP, keyMatches, sensorKey } from '../hub/security';
import { MAX_SOUND, isWav } from '../hub/sound';
import { randomToken } from '../kick/client';
import { parseKick } from '../kick/events';
import { channelAllowed, kickFor, missing, type Env } from './env';

export { Channel } from './channel';

const SESSION = 'leiska', OAUTH = 'leiska-oauth';
type C = Context<{ Bindings: Env }>;
const app = new Hono<{ Bindings: Env }>();

const channel = (env: Env, id: string) => env.CHANNEL.get(env.CHANNEL.idFromName(id));
/** Avain on muotoa "kanava.salaisuus". Kanava ei ole salainen, ja se kertoo vain minne pyyntö ohjataan. */
const split = (v: string | undefined) => /^([1-9]\d{0,14})\.([\w-]{43})$/.exec(v ?? '');
const origin = (c: C) => new URL(c.req.url).origin;
const session = (c: C) => split(getCookie(c, SESSION, 'host'));
const keep = (c: C, value: string) => setCookie(c, SESSION, value, { prefix: 'host', httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 30 * 24 * 3600 });
const callback = (c: C) => `${origin(c)}/auth/callback`;

app.use('*', async (c, next) => {
  await next();
  if (c.res.status === 101) return;
  const r = new Response(c.res.body, c.res);
  r.headers.set('Content-Security-Policy', c.req.path === '/overlay' ? OVERLAY_CSP : CSP);
  r.headers.set('X-Content-Type-Options', 'nosniff');
  r.headers.set('Referrer-Policy', 'no-referrer');
  r.headers.set('Strict-Transport-Security', 'max-age=31536000');
  r.headers.set('Cache-Control', c.req.path.startsWith('/assets/') && r.ok ? 'public, max-age=31536000, immutable' : 'no-store');
  c.res = r;
});
app.onError((e, c) => {
  if (e instanceof HTTPException) return e.getResponse(); // esimerkiksi liian suuri viesti
  console.error(c.req.path, e.message); return c.text('Jokin meni vikaan. Yritä hetken päästä uudelleen.', 500);
});

/* ---- Kirjautuminen Kickillä ---- */
app.get('/auth/login', async (c) => {
  if (missing(c.env).length) return c.redirect('/');
  const state = randomToken(), verifier = randomToken(), mode = c.req.query('chat') === '1' ? 'chat' : c.req.query('to') === 'panel' ? 'panel' : '';
  setCookie(c, OAUTH, `${state}.${verifier}${mode && `.${mode}`}`, { prefix: 'host', httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 600 });
  return c.redirect(await kickFor(c.env).authorizeUrl(callback(c), state, verifier, mode === 'chat'));
});
app.get('/auth/callback', async (c) => {
  const [state = '', verifier = '', mode] = (getCookie(c, OAUTH, 'host') ?? '').split('.');
  deleteCookie(c, OAUTH, { prefix: 'host', secure: true, path: '/' });
  const code = c.req.query('code');
  // state estää sen, että joku toinen saisi sinut kirjautumaan omalla tunnuksellaan.
  if (missing(c.env).length || !code || !state || !keyMatches(c.req.query('state'), state)) return c.redirect('/?virhe=kirjautuminen');
  let user;
  try { user = await kickFor(c.env).identify(code, verifier, callback(c), mode === 'chat'); } catch (e) {
    console.error('Kirjautuminen:', (e as Error).message);
    return c.redirect('/?virhe=kick');
  }
  if (!channelAllowed(c.env, user)) { if (user.chat) await kickFor(c.env).dropChat(user.chat); return c.redirect('/?virhe=kanava'); }
  const stub = channel(c.env, String(user.id));
  const token = await stub.login({ id: user.id, name: user.name }, user.chat);
  keep(c, `${user.id}.${token}`);
  return c.redirect(mode === 'panel' ? '/panel' : mode !== 'chat' ? '/' : user.chat ? '/?ok=chat' : '/?virhe=chat');
});

/* ---- Asetussivu ---- */
app.post('/api/me/*', async (c, next) => {
  // Muu sivu ei voi lähettää muutoksia kirjautuneen striimaajan nimissä.
  if (c.req.header('origin') !== origin(c) || !c.req.header('content-type')?.startsWith('application/json')) return c.text('Kielletty', 403);
  return next();
}, bodyLimit({ maxSize: 50_000 }));
app.get('/api/me', async (c) => {
  const gaps = missing(c.env);
  if (gaps.length) return c.json({ state: 'setup', missing: gaps, callback: callback(c), webhook: `${origin(c)}/webhook` });
  const s = session(c);
  const info = s && (await channel(c.env, s[1]!).info(s[2]!));
  return c.json(info ? { state: 'in', ...info } : { state: 'out' });
});
app.post('/api/me/config', async (c) => {
  const s = session(c), body: unknown = await c.req.json().catch(() => null);
  if (!s) return c.text('Kirjaudu uudelleen', 401);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return c.text('Sisältö ei kelpaa', 400);
  const r = await channel(c.env, s[1]!).configure(s[2]!, body);
  return r ? c.json(r) : c.text('Kirjaudu uudelleen', 401);
});
app.post('/api/me/rotate', async (c) => {
  const s = session(c), r = s && (await channel(c.env, s[1]!).rotate(s[2]!));
  return r ? c.json({ state: 'in', ...r }) : c.text('Kirjaudu uudelleen', 401);
});
app.post('/api/me/subscribe', async (c) => {
  const s = session(c), stub = s && channel(c.env, s[1]!);
  if (!stub || !(await stub.info(s[2]!))) return c.text('Kirjaudu uudelleen', 401);
  try { return c.json(await stub.kickSubscribe()); } catch (e) { return c.json({ error: (e as Error).message }, 502); }
});
app.post('/api/me/app', async (c) => {
  const s = session(c), path = s && (await channel(c.env, s[1]!).appLink(s[2]!));
  return path ? c.json({ link: origin(c) + path }) : c.text('Kirjaudu uudelleen', 401);
});
/** Sovellus vaihtaa kertakäyttöisen koodin omaan kirjautumiseensa. */
app.post('/api/app/link', async (c) => {
  const s = split(sensorKey(c.req.header('authorization'))), token = s && (await channel(c.env, s[1]!).redeem(s[2]!));
  return token ? c.json({ session: `${s[1]}.${token}` }) : c.text('Osoite on vanhentunut tai jo käytetty', 401);
});
app.post('/api/me/nochat', async (c) => {
  const s = session(c), r = s && (await channel(c.env, s[1]!).forgetChat(s[2]!));
  return r ? c.json({ state: 'in', ...r }) : c.text('Kirjaudu uudelleen', 401);
});
app.post('/api/me/logout', async (c) => {
  const s = session(c);
  if (s) await channel(c.env, s[1]!).logout(s[2]!);
  deleteCookie(c, SESSION, { prefix: 'host', secure: true, path: '/' });
  return c.json({});
});

/* ---- Omat ilmoitusäänet ---- */
// Asetussivu muuntaa tiedoston WAViksi, ja vain se kelpaa. Muuta sisältöä ei tallenneta eikä tarjoilla.
app.post('/api/sound', async (c, next) => {
  if (c.req.header('origin') !== origin(c) || c.req.header('content-type') !== 'audio/wav') return c.text('Kielletty', 403);
  return session(c) ? next() : c.text('Kirjaudu uudelleen', 401);
}, bodyLimit({ maxSize: MAX_SOUND }), async (c) => {
  const s = session(c)!, bytes = new Uint8Array(await c.req.arrayBuffer());
  if (!isWav(bytes)) return c.text('Ääni ei kelpaa', 400);
  const id = await channel(c.env, s[1]!).addSound(s[2]!, bytes);
  return id ? c.json({ id }) : c.text('Kirjaudu uudelleen', 401);
});
app.get('/api/sound/:id{[0-9a-f]{16}}', async (c) => {
  const key = /^Bearer (.+)$/.exec(c.req.header('authorization') ?? '')?.[1], s = split(key);
  if (!s) return c.text('Avain ei kelpaa', 401);
  const bytes = await channel(c.env, s[1]!).sound(key!, c.req.param('id'));
  return bytes ? c.body(new Uint8Array(bytes), 200, { 'content-type': 'audio/wav' }) : c.text('Ei löydy', 404);
});

/* ---- Kickin webhook ---- */
app.post('/webhook', bodyLimit({ maxSize: 200_000 }), async (c) => {
  if (missing(c.env).length) return c.text('Ei käytössä', 503);
  const h = (n: string) => c.req.header(`Kick-Event-${n}`) ?? null;
  const id = h('Message-Id'), body = await c.req.text();
  if (!(await kickFor(c.env).verify({ id, timestamp: h('Message-Timestamp'), signature: h('Signature') }, body, Date.now()))) return c.text('Allekirjoitus ei kelpaa', 401);
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { return c.text('Sisältö ei ole JSONia', 400); }
  const event = parseKick(h('Type') ?? '', id!, raw);
  if (event) await channel(c.env, String(event.broadcaster)).kickEvent(event);
  return c.text('ok');
});

/* ---- Puhelin ja kello ---- */
for (const [path, kind] of [['/api/health', 'health'], ['/api/location', 'phone']] as const) {
  app.post(path, async (c, next) => (split(sensorKey(c.req.header('authorization'))) ? next() : c.text('Avain ei kelpaa', 401)), bodyLimit({ maxSize: 1_000_000 }), async (c) => {
    const key = sensorKey(c.req.header('authorization'))!, body: unknown = await c.req.json().catch(() => null);
    if (body === null) return c.text('Sisältö ei ole JSONia', 400);
    const ok = await channel(c.env, split(key)![1]!).sensor(kind, key, body);
    if (ok === 'stop') c.header('X-StriimiLeiska', 'stop');
    return ok ? c.json([]) : c.text('Avain ei kelpaa', 401); // OwnTracks odottaa JSON-listaa
  });
}

/* ---- KickBotin widget: Kickin pollit ja raidit ---- */
// Widget pyörii KickBotin sivulla, joten selain vaatii CORS-luvan. Evästettä ei käytetä: vain otsakkeen avain kelpaa.
app.use('/api/kickbot', async (c, next) => {
  await next();
  c.header('Access-Control-Allow-Origin', '*');
  if (c.req.method !== 'OPTIONS') return;
  c.header('Access-Control-Allow-Methods', 'POST');
  c.header('Access-Control-Allow-Headers', 'authorization, content-type');
  c.header('Access-Control-Max-Age', '86400');
});
app.options('/api/kickbot', (c) => c.body(null, 204));
app.post('/api/kickbot', async (c, next) => (split(/^Bearer (.+)$/.exec(c.req.header('authorization') ?? '')?.[1]) ? next() : c.text('Avain ei kelpaa', 401)), bodyLimit({ maxSize: 10_000 }), async (c) => {
  const key = c.req.header('authorization')!.slice(7), body: unknown = await c.req.json().catch(() => null);
  const r = await channel(c.env, split(key)![1]!).bot(key, body);
  return c.text(r.text, r.status);
});

/* ---- Overlay ja paneeli ---- */
/** Otsake tulee aina täältä: asiakkaan lähettämä poistetaan. */
const connect = (c: C, id: string, token?: string) => {
  const headers = new Headers(c.req.raw.headers);
  headers.delete('x-session');
  if (token) headers.set('x-session', token);
  return channel(c.env, id).fetch(new Request(c.req.raw, { headers }));
};
const socket = (c: C) => c.req.header('upgrade') === 'websocket' && c.req.header('origin') === origin(c);
// Striimaajan näkymä: vain kanavan omistajan kirjautuminen kelpaa, ei mikään avain.
app.get('/ws', (c) => {
  const s = session(c);
  return s && socket(c) ? connect(c, s[1]!, s[2]!) : c.text('Kielletty', 403);
});
app.get('/ws/:id', (c) => {
  const id = c.req.param('id');
  if (!/^[1-9]\d{0,14}$/.test(id) || !socket(c)) return c.text('Kielletty', 403);
  return connect(c, id);
});
const PAGES: Record<string, string> = { '/': '/setup.html', '/overlay': '/index.html', '/phone': '/phone.html', '/pulse': '/pulse.html' };
const panel = async (c: C) => {
  const s = session(c);
  if (missing(c.env).length) return c.redirect('/');
  if (!s || !(await channel(c.env, s[1]!).renew(s[2]!))) return c.redirect(/; wv\)/.test(c.req.header('user-agent') ?? '') ? '/?virhe=sovellus' : '/auth/login?to=panel');
  keep(c, `${s[1]}.${s[2]}`);
  const r = await c.env.ASSETS.fetch(new Request(new URL('/panel.html', c.req.url)));
  return new Response(r.body, r);
};
app.get('/panel', panel);
app.get('/panel.html', panel);
app.get('*', (c) => c.env.ASSETS.fetch(new Request(new URL(PAGES[c.req.path] ?? c.req.path, c.req.url))));

export default app;
