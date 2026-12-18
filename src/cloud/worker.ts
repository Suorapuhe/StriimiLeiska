import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { CSP, OVERLAY_CSP, keyMatches, sensorKey } from '../hub/security';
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
  const state = randomToken(), verifier = randomToken(), chat = c.req.query('chat') === '1';
  setCookie(c, OAUTH, `${state}.${verifier}${chat ? '.chat' : ''}`, { prefix: 'host', httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 600 });
  return c.redirect(await kickFor(c.env).authorizeUrl(callback(c), state, verifier, chat));
});
app.get('/auth/callback', async (c) => {
  const [state = '', verifier = '', chat] = (getCookie(c, OAUTH, 'host') ?? '').split('.');
  deleteCookie(c, OAUTH, { prefix: 'host', secure: true, path: '/' });
  const code = c.req.query('code');
  // state estää sen, että joku toinen saisi sinut kirjautumaan omalla tunnuksellaan.
  if (missing(c.env).length || !code || !state || !keyMatches(c.req.query('state'), state)) return c.redirect('/?virhe=kirjautuminen');
  let user;
  try { user = await kickFor(c.env).identify(code, verifier, callback(c), chat === 'chat'); } catch (e) {
    console.error('Kirjautuminen:', (e as Error).message);
    return c.redirect('/?virhe=kick');
  }
  if (!channelAllowed(c.env, user)) { if (user.chat) await kickFor(c.env).dropChat(user.chat); return c.redirect('/?virhe=kanava'); }
  const stub = channel(c.env, String(user.id));
  const token = await stub.login({ id: user.id, name: user.name }, user.chat);
  setCookie(c, SESSION, `${user.id}.${token}`, { prefix: 'host', httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 30 * 24 * 3600 });
  return c.redirect(chat !== 'chat' ? '/' : user.chat ? '/?ok=chat' : '/?virhe=chat');
});

/* ---- Asetussivu ---- */
const session = (c: C) => split(getCookie(c, SESSION, 'host'));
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
app.get('/ws/:id', (c) => {
  const id = c.req.param('id');
  if (!/^[1-9]\d{0,14}$/.test(id) || c.req.header('upgrade') !== 'websocket' || c.req.header('origin') !== origin(c)) return c.text('Kielletty', 403);
  return channel(c.env, id).fetch(c.req.raw);
});
const PAGES: Record<string, string> = { '/': '/setup.html', '/overlay': '/index.html', '/panel': '/panel.html', '/phone': '/phone.html', '/pulse': '/pulse.html' };
app.get('*', (c) => c.env.ASSETS.fetch(new Request(new URL(PAGES[c.req.path] ?? c.req.path, c.req.url))));

export default app;
