/** 10 sekuntia stereona, 44,1 kHz ja 16 bittiä. Mahtuu pilven yhteen tallennuspaikkaan (2 Mt). */
export const RATE = 44_100, MAX_SECONDS = 10, HEADER = 44;
export const MAX_SOUND = HEADER + RATE * MAX_SECONDS * 4;

/** Hyväksyy vain täsmälleen sellaisen WAVin, jonka asetussivu tekee: ei lisätietoja eikä mitään muuta sisältöä. */
export function isWav(b: Uint8Array) {
  if (b.length <= HEADER || b.length > MAX_SOUND) return false;
  const v = new DataView(b.buffer, b.byteOffset, b.length), text = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  const channels = v.getUint16(22, true), size = b.length - HEADER;
  return text(0) === 'RIFF' && v.getUint32(4, true) === b.length - 8 && text(8) === 'WAVE' && text(12) === 'fmt ' && v.getUint32(16, true) === 16
    && v.getUint16(20, true) === 1 && (channels === 1 || channels === 2) && v.getUint32(24, true) === RATE && v.getUint32(28, true) === RATE * channels * 2
    && v.getUint16(32, true) === channels * 2 && v.getUint16(34, true) === 16 && text(36) === 'data' && v.getUint32(40, true) === size && size % (channels * 2) === 0;
}

/** Tiedoston nimi on sen sisällön tiiviste. */
export async function soundId(b: Uint8Array) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(b)));
  return [...hash.subarray(0, 8)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
