import type { Role, StreamEvent } from '../core/types';

/** Tapahtumat, jotka hub tilaa Kickiltä. Kuvaukset: https://docs.kick.com/events/event-types */
export const KICK_EVENTS = [
  'chat.message.sent', 'channel.followed', 'channel.subscription.new',
  'channel.subscription.renewal', 'channel.subscription.gifts', 'kicks.gifted', 'livestream.status.updated',
] as const;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const int = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null);
const name = (v: unknown) => (typeof obj(v).username === 'string' && obj(v).username ? String(obj(v).username) : 'Anonyymi');

export interface KickEvent {
  broadcaster: number;
  event: StreamEvent;
  /** Lahjasubin saajat. Jos Kick ilmoittaa heistä myös uutena subina, sitä ei lasketa toiseen kertaan. */
  giftees: number[];
  subscriber: number | null;
}

/** Rooli tulee vain Kickin tunnisteesta ja merkistä, ei koskaan nimestä. */
function role(sender: Json, broadcaster: number): Role {
  if (int(sender.user_id) === broadcaster) return 'owner';
  return list(obj(sender.identity).badges).some((b) => obj(b).type === 'moderator') ? 'mod' : 'viewer';
}

/** Muuntaa allekirjoitetun webhookin yhteiseen muotoon. Tuntematon tai rikkinäinen palauttaa null. */
export function parseKick(type: string, id: string, raw: unknown): KickEvent | null {
  const b = obj(raw);
  const broadcaster = int(obj(b.broadcaster).user_id);
  if (!broadcaster || !id) return null;
  const make = (e: object, extra: Partial<KickEvent> = {}): KickEvent =>
    ({ broadcaster, event: { id, source: 'kick', ...e } as StreamEvent, giftees: [], subscriber: null, ...extra });

  switch (type) {
    case 'chat.message.sent': {
      const sender = obj(b.sender), user = int(sender.user_id);
      if (!user || typeof b.content !== 'string') return null;
      const text = b.content.replace(/\[emote:\d+:([^\]]*)\]/g, '$1');
      return make({ type: 'chat', text, user: { id: String(user), name: name(sender), role: role(sender, broadcaster) } });
    }
    case 'livestream.status.updated': return typeof b.is_live === 'boolean' ? make({ type: 'live', on: b.is_live }) : null;
    case 'channel.followed': return make({ type: 'follow', name: name(b.follower) });
    case 'channel.subscription.new':
    case 'channel.subscription.renewal':
      return make({ type: 'sub', name: name(b.subscriber), months: int(b.duration) ?? 1 }, { subscriber: int(obj(b.subscriber).user_id) });
    case 'channel.subscription.gifts': {
      const giftees = list(b.giftees);
      if (!giftees.length) return null;
      return make({ type: 'gift', name: name(b.gifter), count: giftees.length }, { giftees: giftees.map((g) => int(obj(g).user_id)).filter((n) => n !== null) });
    }
    case 'kicks.gifted': {
      const amount = int(obj(b.gift).amount);
      return amount ? make({ type: 'kicks', name: name(b.sender), amount }) : null;
    }
    default: return null;
  }
}
