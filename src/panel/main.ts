import { COMMANDS } from '../core/commands';
import type { Dashboard, PublicState } from '../core/types';
import { connect } from '../overlay/connection';
import { el, number } from '../overlay/ui';
import './style.css';

// Pilvessä näkymä toimii vain Kick-kirjautumisella, eikä osoitteen avainta lueta. Omalla koneella avain siirretään pois osoiteriviltä.
const cloud = location.pathname === '/panel';
const fromHash = new URLSearchParams(location.hash.slice(1)).get('key');
if (fromHash) {
  if (!cloud) sessionStorage.setItem('controlKey', fromHash);
  history.replaceState(null, '', location.pathname);
}
/** Kirjautuminen on voinut loppua toisella laitteella. Silloin sivu vie kirjautumaan eikä yritä turhaan. */
async function stillSignedIn() {
  try { if (((await (await fetch('/api/me')).json()) as { state: string }).state === 'out') location.reload(); } catch { /* ei verkkoa */ }
}
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let state: PublicState | null = null, dash: Dashboard | null = null, online = false, shownChat = 0;
let waiting: ReturnType<typeof setTimeout> | undefined;
/** Nämä voi lähettää turvallisesti uudelleen: kaksi kertaa on sama kuin kerran. */
const REPEATABLE = ['collect', 'showmap', 'showplaces', 'hidehere'];
let again: { m: { type: string }; until: number } | null = null;
const socket = connect(cloud ? '' : sessionStorage.getItem('controlKey') ?? '', (m) => {
  if (m.type === 'reply') { clearTimeout(waiting); again = null; $('reply').textContent = m.text; }
  if (m.type === 'state') { state = m.state; render(); }
  if (m.type === 'dash') { dash = m.dash; render(); chat(); tasks(); }
  if (m.type === 'hello') {
    if (m.role === 'overlay') $('status').textContent = 'Tämä on overlayn avain. Avaa paneeli paneelin osoitteesta.';
    buttons(m.demo);
    const a = again;
    again = null;
    if (a && Date.now() < a.until) { online = true; send(a.m, true); }
  }
}, (s) => {
  online = s === 'open';
  if (!online) render();
  if (cloud && !online) void stillSignedIn();
  $('status').className = s;
  $('status').textContent = s === 'open' ? 'Yhteydessä' : s === 'denied' ? 'Avain ei kelpaa, kopioi osoite uudelleen' : 'Yhteys poikki';
});

/** Kertoo aina, jos käsky ei mennyt perille. Muuten striimaaja luulisi esimerkiksi kartan olevan piilossa. */
function send(m: { type: string; [k: string]: unknown }, second = false): boolean {
  clearTimeout(waiting);
  const repeat = !second && REPEATABLE.includes(m.type);
  again = repeat ? { m, until: Date.now() + 15_000 } : null;
  if (!online && repeat) { socket.reconnect(); wait(15_000); return true; }
  if (!online) { $('reply').textContent = 'EI MENNYT PERILLE: yhteys on poikki. Yritä hetken päästä uudelleen.'; return false; }
  $('reply').textContent = 'Lähetetään…';
  socket(m);
  if (m.type === 'say') wait(12_000);
  else if (repeat) waiting = setTimeout(() => { socket.reconnect(); wait(12_000); }, 2500);
  else wait(4000);
  return true;
}
function wait(ms: number) {
  $('reply').textContent = 'Lähetetään…';
  waiting = setTimeout(() => { again = null; $('reply').textContent = 'EI VASTAUSTA: tarkista, menikö tämä perille.'; socket.reconnect(); }, ms);
}
const command = (text: string) => send({ type: 'command', text });
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('cmd');
  const text = input.value.trim();
  if (!text) return;
  if (text.startsWith('!') ? command(text) : send({ type: 'say', text })) input.value = '';
});

$('mic').addEventListener('click', () => { if (dash) command(dash.mic.manual ? '!unmute' : '!mute'); });
/** Näkyy vain, kun kuva kulkee OBS:n kautta: muuten ei ole mitään käynnistettävää. */
const fix = button('Korjaa ääni ja kuva', () => command('!fix'));
fix.hidden = true;

/** Mikin saa mykäksi striimisovelluksesta. Tämä näkyy vain, kun OBS on mykistänyt mikin, jotta se ei jää vahingossa kiinni. */
function renderMic(alarms: string[]) {
  fix.hidden = dash!.mic.link !== 'ok';
  const { manual, link, muted } = dash!.mic, want = state!.micMuted;
  $('mic').hidden = link === 'none' || !(manual || want || muted);
  const level = !online || link !== 'ok' || muted === null ? 'unknown' : muted ? 'off' : 'on';
  const now = { unknown: 'Ei vahvistettu', off: 'Mikki mykkä', on: 'Mikki auki' }[level];
  $('mic').className = level;
  $('mic').setAttribute('aria-pressed', String(manual));
  $('mic').replaceChildren(el('b', '', now), el('span', '', manual ? 'Avaa painamalla' : want ? 'Aukeaa, kun kuva aukeaa' : 'Avaa OBS:n mikseristä'));
  // OBS:ssä käsin mykistettyä mikkiä ei avata täältä.
  $<HTMLButtonElement>('mic').disabled = !manual && !want;
  if (want && link === 'none') alarms.push('Mykistä mikki striimisovelluksesta');
  else if (!want && link === 'error') alarms.push('OBS ei vastaa');
  else if (want && level !== 'off') alarms.push('Mikki voi olla auki!');
  else if (!want && level === 'off') alarms.push('Mikki on mykkä OBS:ssä');
}

/** Ruudun vaihto. Korostus tulee palvelimelta, joten se kertoo, mitä katsojat oikeasti näkevät. */
for (const [scene, label, text] of [['start', 'Aloitus', '!start'], ['live', 'Live', '!live'], ['brb', 'Tauko', '!brb'], ['end', 'Lopetus', '!stop']] as const) {
  const b = button(label, () => { if (scene !== 'end' || confirm('Lopetetaanko striimi? Lopetusruutu näkyy ensin kaksi minuuttia.')) command(text); });
  b.dataset.scene = scene;
  $('scenes').append(b);
}

$('collect').addEventListener('click', () => {
  if (dash && (!dash.collecting || confirm('Lopetetaanko kaikki keräys? Jatkat painamalla puhelimen sovelluksessa Aloita.'))) send({ type: 'collect', on: !dash.collecting });
});
for (const area of ['town', 'rural']) $(`hide${area}`).addEventListener('click', () => send({ type: 'hidehere', area }));
$('help').append(
  el('p', '', 'Komennot toimivat tässä ja Kickin chatissa. Chatissa niitä voivat käyttää vain striimaaja ja moderaattorit.'),
  ...COMMANDS.map((g) => el('section', '', el('h3', '', g.group), el('dl', '', ...g.items.flatMap(([c, h]) => [el('dt', '', c), el('dd', '', h)])))));

type Level = 'good' | 'warn' | 'bad' | 'idle';
const PLACE: Record<Dashboard['location'], [string, Level]> = {
  visible: ['Näkyy', 'warn'], private: ['Piilossa', 'good'], start: ['Piilossa', 'warn'], hidden: ['Piilossa', 'good'],
  last: ['Näkyy', 'warn'], nosignal: ['Ei signaalia', 'idle'], soon: ['Tulossa', 'warn'], rough: ['Näkyy', 'warn'], end: ['Pois', 'idle'], off: ['Pois', 'idle'],
};
const ago = (at: number | null) => {
  if (!at) return 'Ei yhteyttä';
  const s = Math.max(0, (Date.now() - at) / 1000);
  return s < 30 ? 'Kunnossa' : s < 3600 ? `${Math.max(1, Math.round(s / 60))} min sitten` : 'Yli tunti';
};
const link = (at: number | null, late: number): Level => (!at ? 'idle' : Date.now() - at > late ? 'bad' : 'good');

const TROUBLE = { off: 'Sijainti on pois päältä puhelimesta', weak: 'Kartta odottaa tarkempaa paikkaa', saver: 'Virransäästö esti GPS:n', none: 'Puhelin ei saa paikkaa. Mene ulos' };
/** Kertoo, mihin paikan haku on jäänyt: puhelimeen, viiveeseen vai palveluun. */
function gpsNote() {
  const at = dash!.gpsAt;
  const t = dash!.gpsTrouble;
  if (!dash!.collecting) return 'Keräys lopetettu';
  if (!at && !dash!.phoneAt) return 'Puhelin ei ole yhteydessä';
  if (t?.why === 'weak' && state!.info.place) return `Kartalle liian epätarkka${t.meters ? `, ${t.meters} m` : ''}`;
  if (!at || Date.now() - at > 3 * 60_000) return t ? TROUBLE[t.why] + (t.why === 'weak' && t.meters ? `, ${t.meters} m` : '') : at ? `GPS katkesi, ${ago(at)}` : 'Puhelin ei saa GPS-paikkaa';
  if (state!.info.weather && state!.info.place) return state!.info.weather;
  return state!.info.place ? 'GPS toimii, sää haetaan' : 'GPS toimii, paikkaa haetaan';
}

/** Tiedot päivittyvät myös ilman uutta viestiä, jotta katkennut yhteys näkyy. */
function render() {
  if (!state || !dash) return;
  const b = state.info.battery, k = dash.kick, alarms: string[] = [];
  const rough = dash.gpsTrouble?.why === 'weak' && !!state.info.place;
  const tiles: [string, string, string, Level][] = [
    ['Katsojat', k?.viewers != null ? number(k.viewers) : '–', !k ? 'Kick ei kytketty' : k.live ? 'Live' : 'Ei livenä', k?.live ? 'good' : 'idle'],
    ['Tilaajat', k?.subs != null ? number(k.subs) : '–', state.goal ? `Subigoalissa ${number(state.goal.current)}` : 'Ei subigoalia', 'idle'],
    ['Akku', b ? `${b.percent} %` : '–', !b ? 'Ei tietoa' : b.charging === null ? 'Laturi ei tiedossa' : b.charging ? 'Latautuu' : 'Ei laturissa', !b ? 'idle' : b.percent <= 20 || b.charging === false ? 'bad' : 'good'],
    ['Kartta', PLACE[dash.location][0], dash.location === 'off' ? 'Paina Näytä kartta' : dash.location === 'private' ? 'Suojattu paikka' : dash.location === 'start' ? 'Paina Näytä kartta' : dash.location === 'hidden' ? 'Piilotit itse' : dash.location === 'soon' ? (dash.mapWait > 1 ? `Viive, vielä ${dash.mapWait} s` : 'Hetki vielä') : dash.location === 'end' ? 'Lopetusruutu päällä' : dash.location === 'rough' ? 'Arvio, GPS haussa' : dash.location === 'last' ? 'Viimeisin paikka' : dash.location === 'nosignal' ? 'Puhelin ei lähetä paikkaa' : dash.mapBroken ? 'Overlay ei piirrä karttaa' : dash.safePlaces ? `Omia suojia ${dash.safePlaces}` : 'Katsojille', PLACE[dash.location][1]],
    ['Puhelin', dash.collecting ? ago(dash.phoneAt) : 'Pois', state.info.net ? `${state.info.net.type ?? 'Verkko'}${state.info.net.bars === null ? '' : `, kenttä ${state.info.net.bars}/4`}` : 'GPS ja akku', link(dash.phoneAt, 3 * 60_000)],
    ['Paikka', state.info.place?.split(',')[0] ?? 'Ei vielä', gpsNote(), !dash.collecting ? 'idle' : !dash.gpsAt && !rough ? 'bad' : !rough && link(dash.gpsAt, 3 * 60_000) === 'bad' ? 'bad' : state.info.place && !rough ? 'good' : 'warn'],
    ['Kello', state.health.heartRate ? `${state.health.heartRate} bpm` : ago(dash.watchAt), 'Syke ja askeleet', link(dash.watchAt, 20 * 60_000)],
    ['Kick', k ? (k.ok ? 'Kunnossa' : 'Ei vastaa') : '–', k?.lastAt ? `Tapahtuma ${Date.now() - k.lastAt < 60_000 ? 'äsken' : ago(k.lastAt)}` : 'Ei tapahtumia', !k ? 'idle' : k.ok ? 'good' : 'bad'],
    ['Overlay', dash.overlays ? 'Auki' : 'Ei auki', dash.overlays > 1 ? `${dash.overlays} ikkunaa` : dash.mic.link === 'ok' ? 'OBS-ohjaus toimii' : dash.mic.link === 'error' ? 'OBS-ohjaus ei vastaa' : 'Striimin kuva', dash.overlays ? 'good' : 'bad'],
    ['KickBot', ago(dash.botAt), 'Kick-pollit ja raidit', link(dash.botAt, 6 * 60_000)],
  ];
  const sub = state.subathon;
  if (sub) {
    const min = Math.max(0, Math.ceil((sub.pausedLeftMs ?? (sub.endsAt ?? 0) - Date.now()) / 60_000));
    tiles.push(['Subathon', `${Math.floor(min / 60)} h ${min % 60} min`, sub.offline ? 'Seis, ei livenä' : sub.pausedLeftMs !== null ? 'Tauolla' : 'Käynnissä', sub.offline ? 'bad' : sub.pausedLeftMs !== null ? 'warn' : 'good']);
    if (sub.offline) alarms.push('Ei livenä, subathon seis');
  }
  if (!online) alarms.push('Yhteys poikki, tiedot ovat vanhoja');
  if (b && b.percent <= 20 && b.charging !== true) alarms.push(`Akku ${b.percent} %, kytke laturi`);
  if (dash.phoneAt && Date.now() - dash.phoneAt > 3 * 60_000) alarms.push('Puhelimen yhteys katkesi');
  else if (!rough && dash.gpsAt && Date.now() - dash.gpsAt > 3 * 60_000) alarms.push(dash.gpsTrouble ? TROUBLE[dash.gpsTrouble.why] : 'Puhelimen GPS katkesi');
  if (dash.mapBroken) alarms.push('Overlay ei pysty piirtämään karttaa. Ota OBS:ssä käyttöön selainlähteen laitteistokiihdytys');
  $('collect').textContent = dash.collecting ? 'Lopeta keräys' : 'Aloita keräys';
  $('collect').className = dash.collecting ? 'danger' : '';
  $('collectnote').textContent = dash.collecting ? 'Lopettaa sijainnin, sykkeen, askeleet ja akun. Sammuttaa myös puhelimen lähetyksen.' : 'Keräys on lopetettu. Jatka painamalla puhelimen sovelluksessa Aloita. Jos käytät muuta ohjelmaa, paina tästä.';
  renderMic(alarms);
  for (const x of $('scenes').children as HTMLCollectionOf<HTMLElement>) x.setAttribute('aria-pressed', String(x.dataset.scene === state.scene));
  $('tiles').replaceChildren(...tiles.map(([name, value, note, level]) => el('div', `tile ${level}`, el('span', '', name), el('b', value.length > 10 ? 'long' : '', value), el('small', '', note))));
  parts();
  const text = alarms.join('|');
  if ($('alarms').dataset.text !== text) { $('alarms').dataset.text = text; $('alarms').replaceChildren(...alarms.map((a) => el('p', '', a))); }
}
setInterval(render, 5000);

/** Nappi kertoo tilan ja vaihtaa sen. */
const PARTS = [['compass', 'Kompassi', '!compass'], ['player', 'Syke, askeleet ja nopeus', '!health'], ['xp', 'Tasot ja XP', '!levels']] as const;
function partButtons() {
  return PARTS.map(([part, label, cmd]) => {
    const b = el('button', 'part', el('span', '', label), el('small', '', ''));
    b.type = 'button'; b.dataset.part = part;
    b.addEventListener('click', () => { if (dash) command(`${cmd} ${dash.shown[part] ? 'hide' : 'show'}`); });
    return b;
  });
}
function parts() {
  for (const b of document.querySelectorAll<HTMLElement>('[data-part]')) {
    const part = b.dataset.part as (typeof PARTS)[number][0], on = dash!.shown[part];
    b.setAttribute('aria-pressed', String(on));
    const off = dash!.location === 'off' || dash!.location === 'hidden';
    b.lastElementChild!.textContent = !on ? 'Piilossa' : part === 'compass' && off ? 'Näkyy, kun kartta on päällä' : 'Näkyy';
  }
}

/** Striimaaja näkee tehtävät aina, vaikka lista olisi piilossa katsojilta. */
let shownTasks = '';
function tasks() {
  const key = JSON.stringify(dash!.missions);
  if (key === shownTasks) return;
  shownTasks = key;
  $('todo').hidden = !dash!.missions.length;
  $('todo').querySelector('ol')!.replaceChildren(...dash!.missions.map((m) =>
    el('li', m.done ? 'done' : '', el('b', '', String(m.id)), el('span', '', m.text), button(m.done ? 'Peru' : 'Tehty', () => command(`!goal${m.id}${m.done ? 'undo' : 'done'}`)))));
}

function chat() {
  $('chatnote').hidden = dash!.chatWrite;
  const lines = dash!.chat, last = lines.at(-1)?.id ?? 0;
  if (last === shownChat) return;
  const list = $('chat');
  // Jos luet vanhoja viestejä, lista ei hyppää alas.
  const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  list.replaceChildren(...lines.map((l) => el('li', l.role, el('b', '', l.name), ` ${l.text}`, ...(l.reply ? [el('small', '', l.reply)] : []))));
  shownChat = last;
  if (atEnd) list.scrollTop = list.scrollHeight;
}

const GROUPS: [string, [string, string][]][] = [
  ['Kartta ja ruutu', [['Piilota kartta', '!map hide'], ['Näytä kartta', '!map show'], ['Toinen kamera', '!cam'], ['Rauhallinen tila', '!calm']]],
  ['Tehtävät ruudulla', [['Näytä', '!tasks'], ['Piilota', '!tasks hide']]],
  ['Äänestykset', [['1/2-äänestys', '!vote'], ['Lopeta 1/2', '!vote stop'], ['Lopeta polli', '!poll stop']]],
  ['Subathon', [['Aloita', '!subathon start'], ['Tauko', '!subathon pause'], ['Jatka', '!subathon resume'], ['+10 min', '!subathon add 10'], ['Happy hour x2', '!happyhour2'], ['Happy hour pois', '!happyhour off'], ['Pois', '!subathon off']]],
];
const TESTS: [string, string][] = [['Seuraaja', 'follow'], ['Subi', 'sub'], ['10 lahjasubia', 'gift'], ['Raidi', 'raid'], ['Kicksit', 'kicks'], ['Kick-polli', 'kickpoll'], ['Kartta', 'map']];
const DEMO_COMMANDS: [string, string][] = [['Nollaa XP', '!xp 0'], ['Polli', '!poll Minne seuraavaksi? | Kauppahalli | Satama | Suomenlinna']];

function button(label: string, run: () => void) {
  const b = el('button', '', label);
  b.addEventListener('click', run);
  return b;
}
/** Suoja on vapaaehtoinen, mutta striimaaja saa tietää, jos kartta näyttää juuri nyt kodin tai muun suojatun paikan. */
function showMap() {
  const where = dash?.location;
  const ask = where === 'private' ? 'Olet suojatussa paikassa. Suoja poistetaan tästä, ja katsojat näkevät kartalla, missä olet. Näytetäänkö kartta?'
    : where === 'start' ? 'Lähtö- tai lopetuspaikka on piilotettu itsestään. Jos jatkat, katsojat näkevät kartalla, missä olet, myös jos olet kotona. Näytetäänkö kartta?'
    : where === 'off' ? 'Et ole suojannut yhtään paikkaa. Katsojat näkevät kartalla, missä olet, myös jos olet kotona. Näytetäänkö kartta?' : '';
  if (!ask || confirm(ask)) send({ type: 'showmap' });
}
function buttons(demo: boolean) {
  const group = (title: string, items: [string, () => void][]) => {
    const section = document.createElement('section'), h = document.createElement('h2');
    h.textContent = title;
    section.append(h, ...items.map(([label, run]) => button(label, run)));
    return section;
  };
  const groups = GROUPS.map(([t, items]) => group(t, items.map(([l, c]) => [l, c === '!map show' ? showMap : () => command(c)])));
  groups[0]!.append(fix, button('Poista suojat', () => { if (confirm('Poistetaanko itse piilotetut paikat? Ne voivat sen jälkeen näkyä kartalla.')) send({ type: 'showplaces' }); }));
  const visible = group('Mitä ruudulla näkyy', []);
  visible.append(...partButtons());
  groups.splice(1, 0, visible);
  const tests = group(demo ? 'Demo' : 'Testaa ilmoitukset', [
    ...TESTS.map(([l, name]): [string, () => void] => [l, () => send({ type: 'test', name })]),
    ...(demo ? DEMO_COMMANDS : []).map(([l, c]): [string, () => void] => [l, () => command(c)]),
  ]);
  if (!demo) tests.append(el('p', '', 'Näkyy overlayssa nimellä Testi. Ei muuta subigoalia, XP:tä tai kärkilistoja. Katsojat näkevät testin, jos olet livenä.'));
  groups.push(tests);
  $('groups').replaceChildren(...groups);
  if (dash) parts();
}
