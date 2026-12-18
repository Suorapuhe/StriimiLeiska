import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { ZodError } from 'zod';
import { parseConfig } from '../core/config';
import { Engine } from '../core/engine';
import { createApp } from './app';
import { Demo, demoConfig } from './demo';
import type { MicReport } from '../hub/obs';
import { connectObs } from './obs';
import { Surroundings } from '../services/surroundings';
import { connectPulsoid } from './pulsoid';
import { Store } from './store';

const demoMode = process.argv.includes('--demo');

function loadConfig() {
  if (demoMode) return parseConfig(demoConfig);
  if (!existsSync('config.json')) {
    throw new Error('config.json puuttuu. Kopioi config.example.json nimelle config.json, tai kokeile ensin: npm run demo');
  }
  return parseConfig(JSON.parse(readFileSync('config.json', 'utf8')));
}

function main() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = loadConfig();
  const store = new Store(demoMode ? 'data/demo' : 'data');
  const secrets = store.secrets();
  let app: ReturnType<typeof createApp> | undefined;
  let mic: MicReport | null = null;
  const obs = !demoMode && config.obs.enabled
    ? connectObs({ ...config.obs, password: process.env.OBS_PASSWORD }, undefined, (r) => { mic = r; }) : null;
  const engine = new Engine({
    config, saved: demoMode ? undefined : store.load(), onEffect: (e) => {
      if (e.type === 'fix') return obs?.fix();
      if (e.type !== 'stream') return app?.effect(e);
      obs?.mute(engine.micMuted);
      obs?.stream(e.on);
    },
  });
  const demo = demoMode ? new Demo(engine) : null;
  app = createApp({
    engine, secrets, port: config.port, staticDir: './dist', mic: () => mic, say: demo ? (text) => { engine.handle({ id: randomUUID(), source: 'kick', type: 'chat', text, user: { id: 'owner', name: 'Striimaaja', role: 'owner' } }, Date.now()); return Promise.resolve('Lähetetty chattiin (demo)'); } : undefined, onTest: demo ? (name, now) => demo.test(name, now) : undefined,
  });
  const running = app;

  // Kaupunki ja sää näkyvät myös silloin, kun kartta on piilossa.
  const around = demoMode ? null : new Surroundings(fetch, (e) => engine.handle({ id: randomUUID(), source: 'panel', ...e }, Date.now()), 'StriimiLeiska/0.1');

  demo?.start(Date.now());
  setInterval(() => { const now = Date.now(); engine.tick(now); obs?.mute(engine.micMuted); running.broadcast(now); void around?.tick(engine.location.areaPoint, now); }, 250);
  if (demo) setInterval(() => demo.everySecond(Date.now()), 1000);

  // Valinnainen: PULSOID_TOKEN tiedostossa .env
  const token = process.env.PULSOID_TOKEN;
  if (!demo && token) connectPulsoid(token, (heartRate) => engine.handle({ id: randomUUID(), source: 'panel', type: 'health', heartRate }, Date.now()));

  const save = () => { if (!demoMode) store.save(engine.save()); };
  setInterval(save, 10_000);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { save(); running.close(); process.exit(0); });

  running.server.on('error', (e: NodeJS.ErrnoException) => {
    console.error(e.code === 'EADDRINUSE' ? `Portti ${config.port} on jo käytössä. Onko StriimiLeiska jo päällä?` : e.message);
    process.exit(1);
  });
  // Vain tämä kone pääsee hubiin. Puhelin tarvitsee tunnelin: OHJE-ALYKELLO.md.
  running.server.listen(config.port, '127.0.0.1', () => {
    const base = `http://localhost:${config.port}`;
    console.log(`\nStriimiLeiska on käynnissä${demoMode ? ' (DEMO)' : ''}\n`);
    console.log(`OBS-selainlähde, 1920 x 1080:\n  ${base}/#key=${secrets.overlayKey}\n`);
    if (demoMode) console.log(`Sama taustakuvalla selaimeen:\n  ${base}/#key=${secrets.overlayKey}&bg=1\n`);
    console.log(`Ohjauspaneeli (älä näytä striimissä):\n  ${base}/panel.html#key=${secrets.controlKey}\n`);
    console.log(`Puhelimen sijainti (vaatii tunnelin, katso OHJE-ALYKELLO.md):\n  ${base}/phone.html#key=${secrets.sensorKey}\n`);
    console.log(`Sykevyö tai kello Bluetoothilla (Chrome tai Edge):\n  ${base}/pulse.html#key=${secrets.sensorKey}\n`);
  });
}

try { main(); } catch (e) {
  if (e instanceof ZodError) {
    console.error('Virhe tiedostossa config.json:');
    for (const i of e.issues) console.error(`  ${i.path.join('.') || '(juuri)'}: ${i.message}`);
  } else console.error((e as Error).message);
  process.exit(1);
}
