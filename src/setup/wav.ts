import { HEADER, MAX_SECONDS, RATE } from '../hub/sound';

export { MAX_SECONDS };
const MAX_FILE = 30_000_000, FADE = RATE * 0.3;

/** 16-bittinen WAV. `cut` = ääni on katkaistu, joten loppu häivytetään. */
export function encodeWav(channels: Float32Array[], cut = false) {
  const n = channels.length, frames = channels[0]!.length, size = frames * n * 2;
  const out = new Uint8Array(HEADER + size), v = new DataView(out.buffer);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); v.setUint32(4, HEADER - 8 + size, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, n, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * n * 2, true);
  v.setUint16(32, n * 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, size, true);
  for (let i = 0, at = HEADER; i < frames; i++) {
    const gain = cut ? Math.min(1, (frames - i) / FADE) : 1;
    for (const c of channels) { v.setInt16(at, Math.max(-1, Math.min(1, c[i]! * gain)) * 32_767, true); at += 2; }
  }
  return out;
}

/** Muunnos tehdään selaimessa: alkuperäinen tiedosto, sen nimi ja tiedot eivät lähde koneelta. */
export async function fileToWav(file: File) {
  if (file.size > MAX_FILE) throw new Error('Tiedosto on liian suuri. Enintään 30 Mt.');
  let audio: AudioBuffer;
  try { audio = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await file.arrayBuffer()); } catch { throw new Error('Tätä tiedostoa ei voi soittaa. Valitse esimerkiksi MP3 tai WAV.'); }
  if (!audio.length) throw new Error('Tiedostossa ei ole ääntä.');
  const frames = Math.min(audio.length, RATE * MAX_SECONDS), cut = audio.length > frames;
  const channels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, i) => audio.getChannelData(i).subarray(0, frames));
  return { wav: encodeWav(channels, cut), cut };
}
