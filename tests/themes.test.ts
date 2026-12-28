import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { THEMES, parseConfig } from '../src/core/config';
import { isWav, MAX_SOUND, soundId } from '../src/hub/sound';
import { encodeWav } from '../src/setup/wav';
import { ingest } from '../src/setup/ingest';

const css = readFileSync('src/overlay/theme.css', 'utf8');
const block = (name: string) => css.split(name === 'peli' ? ':root {' : `[data-theme='${name}'] {`)[1]?.split('\n}')[0] ?? '';
const value = (name: string, key: string) => new RegExp(`--${key}: ([^;]+);`).exec(block(name))?.[1] ?? new RegExp(`--${key}: ([^;]+);`).exec(block('peli'))![1]!;
const light = (hex: string) => {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x! + 0.05) / (y! + 0.05); };

// 4,5 on tavallisen tekstin raja. Oletusteeman suuri teksti (yli 24 px) saa käyttää suuren tekstin rajaa 3.
test('jokaisella teemalla on värit, ja teksti erottuu pinnasta', () => {
  assert.equal(Object.keys(THEMES).length, 9);
  for (const name of Object.keys(THEMES)) {
    assert.equal(parseConfig({ theme: name }).theme, name);
    assert.ok(block(name), name);
    const back = [...`${value(name, 'plate')} ${value(name, 'deep')}`.matchAll(/#[0-9a-f]{3,6}/g)].map((m) => m[0]);
    for (const text of ['ink', 'dim', 'hi']) for (const b of back) {
      const c = contrast(value(name, text), b);
      assert.ok(c >= (name === 'kyltti' ? 3 : 4.5), `${name}: ${text} ${c.toFixed(1)} pinnalla ${b}`);
    }
    assert.ok(contrast(value(name, 'on-hi'), value(name, 'hi')) >= 4.5, `${name}: on-hi`);
  }
  assert.throws(() => parseConfig({ theme: 'tuntematon' }));
  assert.equal(parseConfig({ theme: 'yo' }).theme, 'mustakulta', 'poistettu teema ei riko vanhoja asetuksia');
});

test('omaksi ääneksi kelpaa vain oma WAV, ei osoitetta eikä muuta tiedostoa', async () => {
  const wav = encodeWav([new Float32Array(100).fill(0.5), new Float32Array(100)]);
  assert.ok(isWav(wav)); assert.match(await soundId(wav), /^[0-9a-f]{16}$/);
  assert.ok(isWav(encodeWav([new Float32Array(441_000), new Float32Array(441_000)], true)), 'pisin sallittu');
  assert.ok(!isWav(new Uint8Array(MAX_SOUND + 1)));
  assert.ok(!isWav(wav.subarray(0, 60))); assert.ok(!isWav(new TextEncoder().encode(`<html>${'x'.repeat(100)}`)));
  assert.ok(!isWav(new Uint8Array([...wav, 1, 2, 3, 4])), 'perään ei saa liittää mitään');
  assert.equal(parseConfig({ sounds: { sub: 'oma:0123456789abcdef' } }).sounds.sub, 'oma:0123456789abcdef');
  for (const bad of ['oma:../x', 'oma:', 'oma:0123456789abcdef0', 'https://paha.example/a.mp3']) assert.throws(() => parseConfig({ sounds: { sub: bad } }));
});

test('Kickin osoite ja avain yhdistyvät IRL Pron muotoon', () => {
  const key = 'sk_us-west-2_abcDEF123';
  for (const url of ['rtmps://a1.global-contribute.live-video.net', ' rtmps://a1.global-contribute.live-video.net/ ', 'rtmps://a1.global-contribute.live-video.net/app/'])
    assert.equal(ingest(url, ` ${key} `), `rtmps://a1.global-contribute.live-video.net/app/${key}`);
  for (const [url, k] of [['', key], ['https://kick.com', key], ['rtmps://a.net', ''], [key, 'rtmps://a.net']] as const) assert.equal(ingest(url, k), null);
});
