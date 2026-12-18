import { z } from 'zod';
import type { StreamEvent } from '../core/types';

/**
 * Viestit KickBotin widgetiltä (kansio kickbot/). Kickin virallinen rajapinta ei kerro polleista eikä raideista.
 * Lähettäjän avain on tarkistettu ennen tätä. Sillä avaimella ei saa tehdä mitään muuta.
 */
const count = z.number().int().min(0).max(1e9);
const seconds = z.number().min(0).max(86_400);
const head = { id: z.string().min(1).max(80), at: z.number() };
const message = z.discriminatedUnion('type', [
  z.object({ ...head, type: z.literal('hello') }),
  z.object({ ...head, type: z.literal('raid'), name: z.string().min(1).max(100), viewers: count }),
  z.object({ ...head, type: z.literal('pollEnd') }),
  z.object({
    ...head, type: z.literal('poll'), title: z.string().max(500),
    options: z.array(z.object({ label: z.string().max(500), votes: count })).min(2).max(8),
    remaining: seconds.nullish(), duration: seconds.nullish(), show: seconds.nullish(),
  }),
]);

/** Vanhaa viestiä ei toisteta, vaikka joku saisi sen käsiinsä. */
const MAX_AGE_MS = 5 * 60_000;

export function parseKickbot(body: unknown, now: number): { event: StreamEvent | null } | { error: string } {
  const r = message.safeParse(body);
  if (!r.success) return { error: 'Viesti ei kelpaa' };
  const m = r.data, head = { id: m.id, source: 'kickbot' as const };
  if (Math.abs(now - m.at) > MAX_AGE_MS) return { error: 'Viesti on vanha tai tietokoneen kello on väärässä ajassa' };
  switch (m.type) {
    case 'hello': return { event: null };
    case 'raid': return { event: { ...head, type: 'raid', name: m.name, viewers: m.viewers } };
    case 'pollEnd': return { event: { ...head, type: 'kickpollend', at: m.at } };
    case 'poll': return { event: {
      ...head, type: 'kickpoll', at: m.at, title: m.title, options: m.options.map((o) => ({ name: o.label, votes: o.votes })),
      remaining: m.remaining ?? null, duration: m.duration ?? null, show: m.show ?? null,
    } };
  }
}
