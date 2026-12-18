import { Kick } from '../kick/client';
import type { Channel } from './channel';

export interface Env {
  ASSETS: Fetcher;
  CHANNEL: DurableObjectNamespace<Channel>;
  KICK_CLIENT_ID?: string;
  KICK_CLIENT_SECRET?: string;
  /** Kuka saa kirjautua: Kick-nimet pilkuilla erotettuna, tai * = kaikki */
  ALLOWED_CHANNELS?: string;
  USER_AGENT?: string;
  /** Vain testeihin: kaikki ulkoiset pyynnöt omalle koneelle */
  TEST_UPSTREAM?: string;
}

export const missing = (env: Env) => (['KICK_CLIENT_ID', 'KICK_CLIENT_SECRET', 'ALLOWED_CHANNELS'] as const).filter((k) => !env[k]?.trim());

export function channelAllowed(env: Env, user: { id: number; name: string }) {
  const list = (env.ALLOWED_CHANNELS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes('*') || list.includes(user.name.toLowerCase()) || list.includes(String(user.id));
}

export function outbound(env: Env) {
  const test = /^http:\/\/127\.0\.0\.1:\d+$/.test(env.TEST_UPSTREAM ?? '') ? env.TEST_UPSTREAM : null;
  // Uudelleenohjausta ei seurata, jotta avaimet eivät lähde muualle. Workers ei tue arvoa 'error'.
  return (url: string, init?: RequestInit) => fetch(test ? url.replace('https://', `${test}/`) : url, { ...init, redirect: 'manual' } as RequestInit);
}

let kick: Kick | null = null;
export const kickFor = (env: Env) => (kick ??= new Kick(env.KICK_CLIENT_ID!, env.KICK_CLIENT_SECRET!, outbound(env)));
