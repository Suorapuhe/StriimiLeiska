import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-700-italic.css';
import type { MapState, PublicState, Scene } from '../core/types';
import { connect } from './connection';
import { obsLink, type MicReport } from '../hub/obs';
import { startGps } from '../phone/gps';
import { setSoundKey } from './sounds';
import './theme.css';
import type { Widget } from './ui';

const modules = import.meta.glob<{ default: Widget }>('./widgets/*/index.ts', { eager: true });
const stage = document.getElementById('stage')!;
const widgets = Object.entries(modules).map(([path, m]) => {
  const name = path.split('/')[2]!;
  const root = document.createElement('div');
  root.className = `w w-${name}`;
  stage.append(root);
  return { name, root, api: m.default.mount(root) };
});

const params = new URLSearchParams(location.hash.slice(1));
// Omalle OBS-kohtaukselle voi lukita ruudun: #key=...&scene=brb
const fixedScene = params.get('scene') as Scene | null;
stage.classList.toggle('preview', params.has('bg'));
setSoundKey(params.get('key') ?? '');
let state: PublicState | null = null;
let map: MapState = { position: null, route: [], pins: [] };

function render() {
  if (!state) return;
  for (const w of widgets) {
    const hidden = state.hiddenWidgets.includes(w.name);
    if (w.root.hidden !== hidden) w.root.hidden = hidden;
    // Yhden widgetin virhe ei saa kaataa muita kesken striimin.
    try { w.api.state?.(state); } catch (e) { console.error(w.name, e); }
  }
}
function renderMap() {
  stage.classList.toggle('nomap', !map.position || !!state?.hiddenWidgets.includes('map'));
  for (const w of widgets) try { w.api.map?.(map, state); } catch (e) { console.error(w.name, e); }
}

// OBS:n selainlähteessä: #key=...&obs=SALASANA&mic=Puhelin,Mikki. Osoitteen #-osa ei lähde palvelimelle,
// joten OBS:n salasana pysyy tällä koneella. Yhteys menee vain saman koneen OBS:ään.
const mics = (params.get('mic') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
let mic: MicReport = { ok: false, muted: null };
const obs = params.has('obs') ? obsLink(() => new WebSocket('ws://127.0.0.1:4455', 'obswebsocket.json'),
  { password: params.get('obs')!, muteInputs: mics }, (text) => console.info(text), (r) => { mic = r; tellMic(); }) : null;
/** Kertoo striimaajan näkymälle, mitä OBS oikeasti vastasi. */
function tellMic() { if (params.has('obs')) send({ type: 'mic', ...mic }); }

// Striimaaja saa tiedon, jos tämä selain ei osaa piirtää karttaa. Muuten se vain puuttuisi ruudulta.
let mapBroken = false;
const tellMap = () => { if (mapBroken) send({ type: 'mapbroken' }); };
addEventListener('mapbroken', () => { mapBroken = true; tellMap(); });

const send = connect(params.get('key') ?? '', (m) => {
  if (m.type === 'state') {
    obs?.mute(m.state.micMuted);
    state = fixedScene ? { ...m.state, scene: fixedScene } : m.state;
    document.documentElement.dataset.theme = state.theme;
    stage.classList.toggle('calm', state.calm);
    stage.classList.toggle('has-camera', state.camera && !state.hiddenWidgets.includes('camera'));
    stage.classList.toggle('covered', state.scene !== 'live');
    stage.classList.toggle('nocompass', state.heading === null || state.hiddenWidgets.includes('compass'));
    stage.classList.toggle('has-xp', !!state.xp && !state.hiddenWidgets.includes('xp'));
    // Ilman tavoitetta oikea yläkulma on vapaa, joten syke, askeleet ja nopeus nousevat sinne.
    stage.classList.toggle('nogoal', (!state.goal && !state.subathon) || state.hiddenWidgets.includes('goal'));
    // Kun syke, askeleet ja nopeus ovat piilossa, tehtävät ja XP-luvut ottavat niiden paikan.
    stage.classList.toggle('noplayer', state.hiddenWidgets.includes('player'));
    render();
    stage.classList.remove('waiting');
  } else if (m.type === 'map') { map = m.map; renderMap(); }
  else if (m.type === 'step') { map.route.at(-1)?.push(...m.step.add); map = { ...map, position: m.step.position }; renderMap(); }
  else if (m.type === 'live') { for (const w of widgets) w.api.live?.(m.live); }
  else if (m.type === 'effect') {
    if (m.effect.type === 'stream') obsStream(m.effect.on);
    if (m.effect.type === 'fix') obs?.fix();
    for (const w of widgets) w.api.effect?.(m.effect);
  } else if (m.type === 'hello') { tellMic(); tellMap(); }
});

// Puhelimen striimisovelluksessa sama sivu voi lähettää myös sijainnin: #key=...&gps=...
const gps = params.get('gps');
if (gps) startGps(gps, () => {});

/** OBS antaa tämän selainlähteelle, jos sille on annettu täysi pääsy. Tietokoneen selaimessa sitä ei ole. */
function obsStream(on: boolean) {
  if (obs) return obs.stream(on);
  const studio = (window as { obsstudio?: { startStreaming?(): void; stopStreaming?(): void } }).obsstudio;
  if (on) studio?.startStreaming?.(); else studio?.stopStreaming?.();
}
setInterval(render, 1000);

const fit = () => { stage.style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`; };
addEventListener('resize', fit);
fit();
