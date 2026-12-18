import { KICK_EVENTS } from './events';

const ID = 'https://id.kick.com', API = 'https://api.kick.com/public/v1';
const KEY_TTL_MS = 3600_000, KEY_RETRY_MS = 60_000, MAX_AGE_MS = 10 * 60_000;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Kickin virallinen rajapinta: https://docs.kick.com */
export class Kick {
  private key: { value: CryptoKey; at: number } | null = null;
  private triedAt = -Infinity;
  private app: { token: string; until: number } | null = null;

  constructor(private clientId: string, private clientSecret: string, private fetch: Fetch) {}

  async authorizeUrl(redirect: string, state: string, verifier: string) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return `${ID}/oauth/authorize?${new URLSearchParams({
      response_type: 'code', client_id: this.clientId, redirect_uri: redirect, state,
      scope: 'user:read', code_challenge: b64url(new Uint8Array(digest)), code_challenge_method: 'S256',
    })}`;
  }

  private async token(params: Record<string, string>) {
    const r = await this.fetch(`${ID}/oauth/token`, {
      method: 'POST', body: new URLSearchParams({ client_id: this.clientId, client_secret: this.clientSecret, ...params }),
    });
    // Vastausta ei lokiin: siinä voi olla avain.
    if (!r.ok) throw new Error(`Kick ei antanut lupaa (${r.status})`);
    const { access_token, expires_in } = (await r.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof access_token !== 'string' || !access_token) throw new Error('Kick ei antanut avainta');
    return { token: access_token, seconds: Number(expires_in) || 0 };
  }
  /** Sovelluksen oma avain. Riittää tapahtumiin ja julkisiin tietoihin, joten striimaajan avainta ei tarvita. */
  private async appToken(now = Date.now()) {
    if (!this.app || this.app.until < now) {
      const { token, seconds } = await this.token({ grant_type: 'client_credentials' });
      this.app = { token, until: now + Math.max(0, Math.min(seconds - 300, 3600)) * 1000 };
    }
    return this.app.token;
  }

  async stream(broadcaster: number): Promise<{ live: boolean; viewers: number | null; subs: number | null }> {
    const data = (await this.api(`/channels?broadcaster_user_id=${broadcaster}`, await this.appToken())) as { stream?: { is_live?: unknown; viewer_count?: unknown }; active_subscribers_count?: unknown }[] | null;
    // Tyhjä vastaus on virhe eikä tieto siitä, että live olisi poikki.
    if (!data?.[0]) throw new Error('Kick ei kertonut kanavan tietoja');
    const { stream, active_subscribers_count: subs } = data[0], live = stream?.is_live === true;
    return { live, viewers: live && typeof stream?.viewer_count === 'number' ? stream.viewer_count : null, subs: typeof subs === 'number' ? subs : null };
  }

  private async api(path: string, token: string, init: RequestInit = {}) {
    const r = await this.fetch(`${API}${path}`, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`Kick vastasi virheellä (${r.status})`);
    return ((await r.json()) as { data?: unknown }).data;
  }

  /** Kertoo kuka kirjautui. Käyttäjän avain mitätöidään heti, eikä sitä tallenneta minnekään. */
  async identify(code: string, verifier: string, redirect: string): Promise<{ id: number; name: string }> {
    const { token } = await this.token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect });
    try {
      const user = ((await this.api('/users', token)) as { user_id?: unknown; name?: unknown }[] | undefined)?.[0];
      if (!Number.isSafeInteger(user?.user_id) || typeof user?.name !== 'string') throw new Error('Kick ei kertonut käyttäjää');
      return { id: user.user_id as number, name: user.name };
    } finally {
      await this.fetch(`${ID}/oauth/revoke`, {
        method: 'POST', body: new URLSearchParams({ token, token_type_hint: 'access_token' }),
        headers: { authorization: `Basic ${btoa(`${this.clientId}:${this.clientSecret}`)}` },
      }).catch(() => {});
    }
  }

  /** Tilaa puuttuvat tapahtumat. Palauttaa ne, joita Kick ei hyväksynyt. */
  async subscribe(broadcaster: number): Promise<string[]> {
    const token = await this.appToken();
    const now = (await this.api(`/events/subscriptions?broadcaster_user_id=${broadcaster}`, token)) as { event?: string }[] | null;
    const have = new Set((now ?? []).map((s) => s.event));
    const events = KICK_EVENTS.filter((n) => !have.has(n)).map((n) => ({ name: n, version: 1 }));
    if (!events.length) return [];
    const made = (await this.api('/events/subscriptions', token, {
      method: 'POST', body: JSON.stringify({ broadcaster_user_id: broadcaster, method: 'webhook', events }),
    })) as { name: string; error?: string; subscription_id?: string }[] | null;
    return events.map((e) => e.name).filter((n) => !made?.some((m) => m.name === n && m.subscription_id && !m.error));
  }

  private async publicKey(now: number, fresh: boolean) {
    if (this.key && (!fresh || now - this.triedAt < KEY_RETRY_MS) && now - this.key.at < KEY_TTL_MS) return this.key.value;
    if (!this.key && now - this.triedAt < 1000) throw new Error('Kickin julkista avainta ei saatu');
    this.triedAt = now;
    const r = await this.fetch(`${API}/public-key`);
    const pem = ((await r.json()) as { data?: { public_key?: string } }).data?.public_key ?? '';
    const der = bytes(pem.replace(/-----[A-Z ]+-----|\s/g, ''));
    const value = await crypto.subtle.importKey('spki', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    this.key = { value, at: now };
    return value;
  }

  /** Kick allekirjoittaa merkkijonon "id.aika.sisältö". Väärennetty tai vanha viesti hylätään ennen kuin sitä luetaan. */
  async verify(h: { id: string | null; timestamp: string | null; signature: string | null }, body: string, now: number): Promise<boolean> {
    if (!h.id || !h.timestamp || !h.signature || h.id.length > 100) return false;
    const age = Math.abs(now - Date.parse(h.timestamp));
    if (!(age <= MAX_AGE_MS)) return false;
    let signature: Uint8Array<ArrayBuffer>;
    try { signature = bytes(h.signature); } catch { return false; }
    const data = new TextEncoder().encode(`${h.id}.${h.timestamp}.${body}`);
    const check = async (fresh: boolean) => crypto.subtle.verify('RSASSA-PKCS1-v1_5', await this.publicKey(now, fresh), signature, data);
    // Kick voi vaihtaa avaimen milloin vain, joten epäonnistuessa avain haetaan uudelleen enintään kerran minuutissa.
    return (await check(false)) || (await check(true));
  }
}
