import type { KickEvent } from './events';

/** Kick voi kertoa lahjasubin saajasta ennen lahjoittajaa, joten uusi subi odottaa hetken. */
const SUB_WAIT_MS = 8000;
/** Saman lahjoittajan perättäiset lahjat ovat yksi ilmoitus. */
const GIFT_WAIT_MS = 3000;
const GIFTEE_MS = 5 * 60_000;

/** Lahjasubeista tulee yksi ilmoitus lahjoittajasta. Saajia ei ilmoiteta eikä lasketa toiseen kertaan. */
export class GiftGate {
  private giftees = new Map<number, number>();
  private subs = new Map<number, { k: KickEvent; at: number }>();
  private gifts = new Map<string, { k: KickEvent; at: number }>();

  /** Palauttaa true, jos tapahtuma jäi odottamaan. Hae se myöhemmin funktiolla `due`. */
  hold(k: KickEvent, now: number): boolean {
    for (const [id, until] of this.giftees) if (until < now) this.giftees.delete(id);
    if (k.event.type === 'gift') {
      for (const g of k.giftees) if (!this.subs.delete(g)) this.giftees.set(g, now + GIFTEE_MS);
      const name = k.event.name.toLowerCase(), old = this.gifts.get(name)?.k.event;
      const count = k.event.count + (old?.type === 'gift' ? old.count : 0);
      this.gifts.set(name, { k: { ...k, event: { ...k.event, count } }, at: now + GIFT_WAIT_MS });
      return true;
    }
    if (k.subscriber === null) return false;
    if (this.giftees.delete(k.subscriber)) return true;
    // Jatkettu subi ei ole lahja, joten se näkyy heti.
    if (k.event.type === 'sub' && k.event.months > 1) return false;
    this.subs.set(k.subscriber, { k, at: now + SUB_WAIT_MS });
    return true;
  }

  /** Tapahtumat, joiden odotus on ohi */
  due(now: number): KickEvent[] {
    const out: KickEvent[] = [];
    for (const waiting of [this.gifts, this.subs] as Map<unknown, { k: KickEvent; at: number }>[]) {
      for (const [key, w] of waiting) if (w.at <= now) { waiting.delete(key); out.push(w.k); }
    }
    return out;
  }
  /** Millisekunteja seuraavaan, null = ei odottavia */
  next(now: number): number | null {
    const all = [...this.gifts.values(), ...this.subs.values()].map((w) => w.at);
    return all.length ? Math.max(0, Math.min(...all) - now) : null;
  }
}
