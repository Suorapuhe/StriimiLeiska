import { THEMES, type Config, type SoundChoice } from '../core/config';
import { play, setSoundKey, SOUNDS } from '../overlay/sounds';
import { el } from '../overlay/ui';
import { ingest } from './ingest';
import { MAX_SECONDS, fileToWav } from './wav';
import '../panel/style.css';
import './style.css';

interface Me { state: 'in'; name: string; keys: { overlay: string; sensor: string; bot: string }; config: Config; chat: boolean }
type Reply = Me | { state: 'out' } | { state: 'setup'; missing: string[]; callback: string; webhook: string };

const app = document.getElementById('app')!, message = document.getElementById('message')!;
const say = (t: string) => { message.textContent = t; };
const button = (label: string, run: () => void, kind = '') => {
  const b = el('button', kind, label);
  b.type = 'button';
  b.addEventListener('click', run);
  return b;
};
/** Heti päivityksen jälkeen palvelimen osat vaihtuvat eri aikaan, ja se vastaa hetken virhetekstillä. Silloin odotetaan ja yritetään itse uudelleen. */
async function post<T>(path: string, body: object = {}): Promise<T> {
  for (let left = 8; ; left--) {
    const r = await fetch(`/api/me/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => { throw new Error('Ei yhteyttä. Yritä uudelleen.'); });
    if (r.status === 401) { location.reload(); throw new Error('Kirjaudu uudelleen'); }
    const data = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
    if (data && r.ok) return data;
    if (data?.error) throw new Error(data.error);
    if (r.status < 500 && r.status !== 404) throw new Error(`Palvelin ei hyväksynyt pyyntöä (${r.status}). Lataa sivu uudelleen.`);
    if (left <= 1) throw new Error('Palvelin ei vastaa vielä. Odota pari minuuttia ja yritä uudelleen.');
    say('Palvelin päivittyy. Yritetään itsestään uudelleen, odota hetki.');
    await new Promise((done) => setTimeout(done, 4000));
  }
}
const attempt = (f: () => Promise<void>) => () => { f().catch((e: Error) => say(e.message)); };

const ERRORS: Record<string, string> = {
  kirjautuminen: 'Kirjautuminen keskeytyi. Yritä uudelleen.', kick: 'Kick ei vahvistanut kirjautumista. Tarkista Client ID, Client Secret ja Redirect URL.',
  chat: 'Kick ei antanut lupaa kirjoittaa chattiin. Lisää Kick-sovellukseesi oikeus chat:write ja yritä uudelleen.',
  sovellus: 'Asenna uusin Android-sovellus. Avaa sitten tämä sivu puhelimen selaimessa, kirjaudu, kopioi kohta Android-sovellus ja paina sovelluksessa Vaihda osoite.',
  kanava: 'Tämä Kick-kanava ei ole sallittujen listalla (ALLOWED_CHANNELS).',
};

/** Osoitteessa on avain, joten se näytetään vain pyydettäessä. */
function secret(title: string, help: string, value: string | (() => string), ...extra: HTMLElement[]) {
  const url = () => (typeof value === 'string' ? value : value());
  const shown = el('code', '', '•'.repeat(24));
  let open = false;
  return el('section', 'secret', el('h3', '', title), el('p', '', help), ...extra, shown, el('div', 'line',
    button('Kopioi', () => { void navigator.clipboard.writeText(url()).then(() => say(`Kopioitu: ${title}`), () => say('Kopiointi ei onnistunut. Näytä osoite ja kopioi käsin.')); }),
    button('Näytä', () => { open = !open; shown.textContent = open ? url() : '•'.repeat(24); }, 'quiet')));
}

function field(label: string, input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, help = '') {
  return el('label', 'field', el('span', '', label), input, ...(help ? [el('small', '', help)] : []));
}
function numberInput(value: number, min: number, max: number) {
  const i = el('input');
  i.type = 'number'; i.min = String(min); i.max = String(max); i.step = 'any'; i.required = true; i.value = String(value);
  return i;
}
function select(value: string, options: [string, string][]) {
  const s = el('select');
  for (const [v, t] of options) { const o = el('option', '', t); o.value = v; s.append(o); }
  s.value = value;
  return s;
}

const OLD_SERVER = /Invalid option|Unrecognized key|^sounds\.\w+: Invalid input/;

function settings(c: Config) {
  const theme = select(c.theme, Object.entries(THEMES));
  const tick = (on: boolean) => { const i = el('input'); i.type = 'checkbox'; i.checked = on; return i; };
  const toggle = (label: string, input: HTMLInputElement, help: string) => el('label', 'toggle', input, el('span', '', label), el('small', '', help));
  const showCompass = tick(!c.hiddenWidgets.includes('compass')), showPlayer = tick(!c.hiddenWidgets.includes('player')), showXp = tick(c.xp.enabled);
  const goals = el('textarea');
  goals.rows = 3;
  goals.value = c.goals.map((g) => `${g.target} ${g.label}`).join('\n');
  const missions = select(c.missions, [['command', 'Komennolla !tasks'], ['always', 'Aina'], ['subathon', 'Koko subathonin ajan'], ['off', 'Ei koskaan']]);
  const voteAuto = numberInput(c.voteAutoPeople, 0, 1000), voteTime = numberInput(c.voteSeconds, 10, 600);
  const feedTime = numberInput(c.feedSeconds, 0, 3600);
  const taskTime = numberInput(c.taskSeconds, 5, 600), taskWait = numberInput(c.taskCooldownSeconds / 60, 0, 120);
  const hours = numberInput(c.subathon.startSeconds / 3600, 0, 24), subMin = numberInput(c.subathon.subSeconds / 60, 0, 1440), giftMin = numberInput(c.subathon.giftSeconds / 60, 0, 1440);
  const kicks = numberInput(c.subathon.kicksStep, 1, 1e6), kicksMin = numberInput(c.subathon.kicksStepSeconds / 60, 0, 1440);
  const delay = numberInput(c.map.delaySeconds, 0, 86_400);

  const near: [string, string][] = [['400', 'Kaupunki, 400 m'], ['1000', 'Taajama, 1 km'], ['3000', 'Haja-asutus, 3 km'], ['5000', 'Hyvin harva asutus, 5 km'], ['0', 'Pois päältä']];
  if (!near.some(([v]) => v === String(c.map.startZoneM))) near.push([String(c.map.startZoneM), `Oma, ${c.map.startZoneM} m`]);
  const start = select(String(c.map.startZoneM), near);
  const zones = el('div', 'zones');
  const addZone = (lat = '', lon = '', radius = '500') => {
    const make = (label: string, value: string) => { const i = el('input'); i.type = 'number'; i.step = 'any'; i.required = true; i.value = value; i.setAttribute('aria-label', label); i.placeholder = label; return i; };
    const row = el('div', 'zone', make('Leveysaste', lat), make('Pituusaste', lon), make('Säde metreinä', radius));
    row.append(button('Poista', () => row.remove(), 'quiet'));
    zones.append(row);
  };
  for (const z of c.map.privacyZones) addZone(String(z.lat), String(z.lon), String(z.radiusM));
  const here = button('Piilota tämä paikka', () => {
    say('Haetaan sijaintia…');
    navigator.geolocation.getCurrentPosition((p) => { addZone(p.coords.latitude.toFixed(5), p.coords.longitude.toFixed(5)); say('Alue lisätty. Muista tallentaa.'); },
      () => say('Sijaintia ei saatu. Salli se selaimessa tai kirjoita koordinaatit käsin.'), { enableHighAccuracy: true, timeout: 20_000 });
  }, 'quiet');

  const volume = el('input');
  volume.type = 'range'; volume.min = '0'; volume.max = '100'; volume.value = String(c.sounds.volume);
  const names: [string, string][] = [...Object.entries(SOUNDS).map(([k, v]): [string, string] => [k, v.label]), ['off', 'Ei ääntä']];
  const KINDS = [['follow', 'Uusi seuraaja'], ['sub', 'Tilaaja'], ['gift', 'Lahjatilaus'], ['kicks', 'Kicksit'], ['raid', 'Raidi'], ['goal', 'Tehtävä tai uusi taso']] as const;
  const sounds = KINDS.map(([key, label]) => {
    const saved = c.sounds[key], choice = select(saved, saved.startsWith('oma:') ? [...names, [saved, 'Oma ääni']] : names);
    const listen = () => void play(choice.value as SoundChoice, Number(volume.value));
    const file = el('input'), status = el('small');
    file.type = 'file'; file.accept = 'audio/*'; file.hidden = true; status.setAttribute('role', 'status');
    const pick = button('Oma ääni…', () => file.click(), 'quiet');
    choice.addEventListener('change', () => { status.textContent = ''; listen(); });
    file.addEventListener('change', async () => {
      const chosen = file.files?.[0];
      file.value = ''; // sama tiedosto voidaan valita uudelleen
      if (!chosen) return;
      pick.disabled = true; status.textContent = 'Ladataan ääntä…';
      try {
        const { wav, cut } = await fileToWav(chosen);
        const r = await fetch('/api/sound', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav }).catch(() => { throw new Error('Ei yhteyttä. Yritä uudelleen.'); });
        if (!r.ok) throw new Error(r.status === 401 ? 'Kirjautuminen vanheni. Lataa sivu uudelleen.' : `Palvelin ei ottanut ääntä vastaan (${r.status}). Yritä hetken päästä uudelleen.`);
        const value = `oma:${((await r.json()) as { id: string }).id}`;
        [...choice.options].find((o) => o.value.startsWith('oma:'))?.remove();
        const option = el('option', '', 'Oma ääni');
        option.value = value; choice.append(option); choice.value = value;
        status.textContent = `${cut ? `Ääni on pitkä, joten siitä soi ${MAX_SECONDS} ensimmäistä sekuntia. ` : ''}Ääni on valmis. Paina vielä Tallenna.`;
        listen();
      } catch (e) { status.textContent = (e as Error).message; } finally { pick.disabled = false; }
    });
    return { key, choice, row: el('div', 'sound', field(label, choice), button('Kuuntele', listen, 'quiet'), pick, file, status) };
  });

  const form = el('form', 'settings',
    el('h2', '', 'Ulkoasu'), field('Teema', theme),
    el('h3', '', 'Mitä ruudulla näkyy'), el('p', '', 'Samat napit ovat striimaajan näkymässä, joten voit vaihtaa nämä myös kesken striimin.'),
    toggle('Kompassi', showCompass, 'Ylhäällä. Näkyy vain, kun kartta on päällä. Ilman sitä kello ja sää nousevat ylemmäs.'),
    toggle('Syke, askeleet ja nopeus', showPlayer, 'Oikean reunan laatikko.'),
    toggle('Tasot ja XP', showXp, 'Alareunan palkki. Ilman sitä kartta, äänestys ja syke laskeutuvat alemmas.'),
    el('h2', '', 'Kartta ja yksityisyys'),
    el('p', '', 'Suojatun alueen sisällä karttaa ei näytetä. Suojat ovat vapaaehtoisia, mutta kodin lisäämistä suositellaan: muuten kartta voi näyttää katsojille, missä asut. Ilman suojia kartta avataan striimaajan näkymästä napilla Näytä kartta. Käytä kaupungissa vähintään 300 metrin ja haja-asutusalueella vähintään 3000 metrin sädettä.'),
    zones, el('div', 'line', here, button('Lisää käsin', () => addZone(), 'quiet')),
    field('Piilota striimin lähtöpaikka', start, 'Suojaa hotellin ja muun majoituksen, jota et ole lisännyt. Valitse haja-asutus, jos talosi on ainoita lähimailla. Kartta tulee näkyviin, kun lähdet alueelta tai painat Näytä kartta. Pois päältä = kartta näkyy heti myös lähtöpaikalla. Kaupungin nimi ja sää näkyvät aina.'),
    field('Viive sekunteina', delay, 'Laita 0, jos et halua viivettä. 0 = kartta näyttää paikkasi heti, joten joku voi tulla luoksesi kesken striimin. Esimerkiksi 120 näyttää, missä olit kaksi minuuttia sitten. Kaupunki ja sää tulevat aina heti.'),
    el('h2', '', 'Tavoitteet'),
    field('Subigoalit', goals, 'Yksi riville: määrä ja nimi, esimerkiksi "100 Avantouinti". Tyhjä = ei subigoalia.'),
    field('Uusi tukija näkyy yläkulmassa, sekuntia', feedTime, 'Subit, lahjoitetut subit ja Kicksit. 0 = näkyy, kunnes uudempi tulee tilalle.'),
    field('Tehtävälista näkyy', missions, 'Ruudulla on viisi tehtävää kerrallaan, ja pidempi lista vierii itse.'), field('!tasks näyttää listan, sekuntia', taskTime), field('!tasks-komennon jäähy, minuuttia', taskWait, 'Koskee moderaattoreita. Sinulla ei ole jäähyä.'),
    el('h2', '', '1/2-äänestys'),
    field('Alkaa itsestään, kun näin moni kirjoittaa 1 tai 2', voteAuto, 'Eri katsojia 20 sekunnin sisällä. 0 = vain komennolla !vote. Laita kokeilua varten 1.'),
    field('Äänestys kestää, sekuntia', voteTime, 'Tulos jää näkyviin vielä 10 sekunniksi.'),
    el('h2', '', 'Subathon'),
    field('Aloitusaika tunteina', hours), field('Minuutteja yhdestä subista', subMin), field('Minuutteja yhdestä lahjasubista', giftMin),
    field('Kicksejä yhteen lisäaikaan', kicks, 'Esimerkiksi 500 Kicksiä = 5 minuuttia lisää.'), field('Minuutteja siitä', kicksMin),
    el('h2', '', 'Äänet'), field('Voimakkuus', volume, 'Äänet soivat overlayssa. Jos ne eivät kuulu striimissä, valitse OBS:n selainlähteen asetuksista "Control audio via OBS".'), el('p', '', `Oma ääni: paina Oma ääni ja valitse tiedosto, esimerkiksi MP3. Siitä soi enintään ${MAX_SECONDS} sekuntia. Käytä vain ääniä, joihin sinulla on lupa.`), ...sounds.map((s) => s.row),
    el('div', 'save', el('button', '', 'Tallenna')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const privacyZones = [...zones.children].map((row) => {
      const [lat, lon, radiusM] = [...row.querySelectorAll('input')].map((i) => Number(i.value));
      return { lat, lon, radiusM };
    });
    const lines = goals.value.split('\n').map((l) => l.trim()).filter(Boolean);
    const parsed = lines.map((l) => /^(\d+)\s+(.+)$/.exec(l));
    if (parsed.includes(null)) return say('Subigoalin pitää alkaa numerolla, esimerkiksi "100 Avantouinti".');
    const seconds = (i: HTMLInputElement, unit: number) => Math.round(Number(i.value) * unit);
    attempt(async () => {
      const patch = {
        theme: theme.value, xp: { ...c.xp, enabled: showXp.checked },
        hiddenWidgets: [...c.hiddenWidgets.filter((w) => w !== 'compass' && w !== 'player'), ...(showCompass.checked ? [] : ['compass']), ...(showPlayer.checked ? [] : ['player'])],
         missions: missions.value, voteAutoPeople: Math.round(Number(voteAuto.value)), voteSeconds: seconds(voteTime, 1), feedSeconds: seconds(feedTime, 1), taskSeconds: seconds(taskTime, 1), taskCooldownSeconds: seconds(taskWait, 60),
        goals: parsed.map((m) => ({ target: Number(m![1]), label: m![2] })).sort((a, b) => a.target - b.target),
        sounds: { ...Object.fromEntries(sounds.map((s) => [s.key, s.choice.value])), volume: Number(volume.value) },
        map: { ...c.map, enabled: privacyZones.length > 0, delaySeconds: Number(delay.value), startZoneM: Number(start.value), privacyZones },
        subathon: { ...c.subathon, startSeconds: seconds(hours, 3600), subSeconds: seconds(subMin, 60), giftSeconds: seconds(giftMin, 60), kicksStep: Math.round(Number(kicks.value)), kicksStepSeconds: seconds(kicksMin, 60) },
      };
      let r = await post<{ errors: string[] }>('config', patch);
      // Sivu tarjoaa vain kelvollisia vaihtoehtoja. Jos palvelin ei tunne niitä, se on vielä päivittymässä.
      for (let left = 15; left && r.errors.some((e) => OLD_SERVER.test(e)); left--) {
        say('Palvelin päivittyy vielä. Tallennetaan itsestään uudelleen, pidä sivu auki.');
        await new Promise((done) => setTimeout(done, 8000));
        r = await post<{ errors: string[] }>('config', patch);
      }
      if (r.errors.some((e) => OLD_SERVER.test(e))) return say('Ei tallennettu. Palvelin käyttää vielä vanhaa versiota. Yritä muutaman minuutin päästä uudelleen.');
      say(r.errors.length ? `Ei tallennettu. ${r.errors.join(' ')}` : 'Tallennettu. Muutokset näkyvät striimissä heti.');
    })();
  });
  return form;
}

/**
 * Pelkkä overlay toimii ilman mitään kenttiä. OBS:n ohjaus on erikseen, koska se ei ole asetus vaan osa kopioitavaa osoitetta:
 * salasana menee vain osoitteen #-osaan, jota selain ei lähetä palvelimelle.
 */
function obsOverlay(base: string) {
  const password = el('input'), mics = el('input'), shown = el('code'), done = el('p', 'result');
  password.type = 'password'; password.autocomplete = 'off'; mics.value = 'Puhelin'; shown.hidden = true;
  done.setAttribute('role', 'status');
  const copy = async () => {
    const names = mics.value.split(',').map((s) => s.trim()).filter(Boolean).join(',');
    if (!password.value) { done.textContent = 'Kirjoita ensin OBS:n salasana.'; return password.focus(); }
    if (!names) { done.textContent = 'Kirjoita ensin äänilähteen nimi.'; return mics.focus(); }
    const url = `${base}&obs=${encodeURIComponent(password.value)}&mic=${encodeURIComponent(names)}`;
    try { await navigator.clipboard.writeText(url); shown.hidden = true; done.textContent = 'Kopioitu. Tee vielä kohta 3 OBS:ssä.'; } catch { shown.textContent = url; shown.hidden = false; done.textContent = 'Kopiointi ei onnistunut. Kopioi osoite käsin.'; }
  };
  for (const i of [password, mics]) {
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter') void copy(); });
    i.addEventListener('input', () => { done.textContent = ''; shown.hidden = true; });
  }
  const box = secret('Overlay OBS:ään', 'Sama osoite kuin vaiheessa 2. OBS:ssä: Lähteet, +, Selain. Liitä osoite kohtaan URL ja kirjoita leveydeksi 1920 ja korkeudeksi 1080. Muuta ei tarvita.', base);
  box.append(el('details', '', el('summary', '', 'Ohjaa OBS:ää komennoilla (vapaaehtoinen)'),
    el('p', '', '!start ja !stop ohjaavat lähetystä, !fix korjaa jumiin jääneen kuvan ja mikki mykistyy itsestään tauolla. Näitä ei tallenneta tälle sivulle: ne tulevat vain osoitteeseen, joka liitetään OBS:ään.'),
    field('1. OBS:n salasana', password, 'OBS: Työkalut > WebSocket-palvelimen asetukset. Laita rasti kohtaan Ota WebSocket-palvelin käyttöön. Salasana on kohdassa Näytä yhteyden tiedot.'),
    field('2. Puhelimen äänilähteen nimi', mics, 'Täsmälleen kuten OBS:n äänimikserissä. Useampi pilkulla.'),
    el('div', 'line', button('Kopioi osoite OBS:ään', () => { void copy(); })), done, shown,
    el('p', 'step', '3. Kaksoisnapsauta OBS:ssä overlayn selainlähdettä, poista vanha osoite kohdasta URL, liitä uusi ja paina OK. Kun ohjaus toimii, striimaajan näkymän ruudussa Overlay lukee "OBS-ohjaus toimii".')));
  return box;
}

function kickbot(url: string) {
  const zip = el('a', '', 'Lataa widget (zip)');
  zip.href = '/kickbot-silta.zip'; zip.download = '';
  return secret('KickBot: Kickin pollit ja raidit', 'Tuo Kickin oman /poll-pollin ja raidit overlayhin. Lataa widget, tuo se KickBotiin, liitä tämä osoite sen asetukseen ja lisää widget IRL Prohon tai OBS:ään. Ohje on ohjesivulla Botti ja klipit. Avaimella voi lähettää vain pollin ja raidin.', url, zip);
}

const APK = 'https://github.com/Suorapuhe/StriimiLeiska/releases/latest/download/StriimiLeiska.apk';
const STREAM_KEY = 'https://dashboard.kick.com/channel/stream';
const outside = (label: string, href: string) => { const a = el('a', '', label); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };

/** Kopioi ja kertoo tuloksen napin alla. Salainen osoite näytetään vain, jos kopiointi ei onnistu. */
function copyButton(label: string, value: () => string | null | Promise<string | null>, next: string) {
  const done = el('p', 'result'), shown = el('code');
  done.setAttribute('role', 'status'); shown.hidden = true;
  return [el('div', 'line', button(label, () => {
    void (async () => {
      const text = await value();
      if (!text) return;
      try { await navigator.clipboard.writeText(text); shown.hidden = true; done.textContent = `Kopioitu. ${next}`; } catch { shown.textContent = text; shown.hidden = false; done.textContent = 'Kopiointi ei onnistunut. Paina osoitetta pitkään ja kopioi se.'; }
    })().catch((e: Error) => { done.textContent = e.message; });
  })), done, shown];
}

/** Koko käyttöönotto puhelimella. Tietokonetta ei tarvita missään vaiheessa. */
function phoneSteps(overlay: string) {
  const url = el('input'), key = el('input'), wrong = el('p', 'result');
  url.inputMode = 'url'; url.autocomplete = key.autocomplete = 'off'; key.type = 'password'; url.placeholder = 'rtmps://…'; wrong.setAttribute('role', 'status');
  const step = (title: string, ...parts: (string | Node)[]) => el('li', '', el('h2', '', title), ...parts);
  return el('ol', 'steps',
    step('Asenna Android-sovellus', el('p', '', 'Se lähettää kartan, akun, askeleet ja sykkeen. Lataa, avaa tiedosto ja paina Asenna.'), el('div', 'line', outside('Lataa Android-sovellus', APK)),
      el('p', '', 'Paina sitten tästä Kopioi. Avaa sovellus ja paina Liitä osoite, Yhdistä ja Aloita.'),
      // Osoite tehdään vasta painalluksesta: se kelpaa kerran ja 15 minuuttia, joten vanhasta kuvasta tai viestistä ei ole hyötyä.
      ...copyButton('Kopioi sovellukselle', async () => (await post<{ link: string }>('app')).link, 'Avaa StriimiLeiska-sovellus ja paina Liitä osoite. Osoite toimii 15 minuuttia.'),
      el('p', '', 'Onko sinulla iPhone? Ohita tämä ja katso alta kohta iPhone ja muut laitteet.')),
    step('Lisää overlay IRL Prohon', el('p', '', 'IRL Pro on ilmainen striimisovellus Play Kaupassa. Paina siellä: Settings, Overlays, Web Overlays, New web overlay. Liitä osoite ja venytä se koko ruudun kokoiseksi.'),
      ...copyButton('Kopioi overlay', () => overlay, 'Avaa IRL Pro ja liitä se kohtaan New web overlay.')),
    step('Yhdistä IRL Pro Kickiin', el('p', '', 'Avaa ', outside('Kickin striimiavain', STREAM_KEY), '. Kopioi sieltä kaksi tekstiä näihin. Avainta ei tallenneta eikä lähetetä minnekään.'),
      field('Stream URL', url), field('Stream Key', key),
      ...copyButton('Kopioi IRL Prolle', () => { const v = ingest(url.value, key.value); wrong.textContent = v ? '' : 'Tarkista kentät. Ylempi alkaa rtmps:// ja alempi on pitkä avain.'; if (v) key.value = ''; return v; }, 'Avaa IRL Pro: Settings, Connections, New connection. Liitä se siihen.'), wrong),
    step('Kokeile', el('p', '', 'Avaa striimaajan näkymä. Jos olet kotona, piilota koti napilla Kaupunki 500 m tai Haja-asutus 3 km. Kartta tulee näkyviin, kun lähdet sieltä. Jos et piilota mitään, paina Näytä kartta.'),
      el('div', 'line', button('Avaa striimaajan näkymä', () => { window.open('/panel', '_blank', 'noopener'); }))));
}
const extra = (title: string, ...parts: Node[]) => el('details', 'extra', el('summary', '', title), ...parts);

/** Lupa on vapaaehtoinen: ilman sitä tallessa ei ole mitään avainta Kick-tiliin. */
function chatPermit(me: Me) {
  const box = el('section', 'secret', el('h3', '', 'Kirjoita chattiin'));
  if (me.chat) box.append(el('p', '', 'Päällä. Voit kirjoittaa Kickin chattiin striimaajan näkymästä omalla nimelläsi.'),
    el('div', 'line', button('Poista lupa', attempt(async () => { signedIn(await post<Me>('nochat')); say('Lupa poistettu.'); }), 'quiet')));
  else box.append(el('p', '', 'Tällä kirjoitat Kickin chattiin striimaajan näkymästä puhelimella ja tietokoneella. Laita ensin Kick-sovelluksesi oikeuksiin rasti kohtaan chat:write ja tallenna. Lupa säilyy vain omassa Cloudflaressasi. Vain sinä voit kirjoittaa, koska näkymä vaatii Kick-kirjautumisesi.'),
    el('div', 'line', button('Salli kirjoittaminen', () => { location.href = '/auth/login?chat=1'; })));
  return box;
}

function signedIn(me: Me) {
  const at = (path: string, key: string, extra = '') => `${location.origin}${path}#key=${key}${extra}`;
  setSoundKey(me.keys.overlay);
  say(`Kirjautunut: ${me.name}`);
  const result = el('p', 'result'), setResult = (text: string) => { result.textContent = text; };
  result.setAttribute('role', 'status');
  app.replaceChildren(
    el('p', 'warning', 'Älä näytä tätä sivua striimissä. Osoitteissa on avaimet.'),
    el('h2', '', 'Tee nämä puhelimella'),
    phoneSteps(at('/overlay', me.keys.overlay)),
    el('h2', '', 'Lisät, jos haluat'),
    extra('Kirjoita chattiin ja tuo Kickin pollit', chatPermit(me), kickbot(`${location.origin}/api/kickbot#${me.keys.bot}`)),
    extra('Live, joka ei katkea: oma tietokone ja OBS', el('p', '', 'Puhelin lähettää silloin kuvan omalle koneellesi, ja kone pitää liven päällä, vaikka puhelimen netti katkeaa. Koneen pitää olla päällä koko striimin ajan. Ohje on ohjesivulla Netti ja palvelin.'), obsOverlay(at('/overlay', me.keys.overlay))),
    extra('iPhone ja muut laitteet',
      secret('Overlay ja GPS yhdessä', 'Vain, jos et käytä Android-sovellusta. Toimii, jos striimisovellus antaa overlaylle sijaintiluvan. Älä käytä tietokoneella: kartta näyttäisi tietokoneen paikan.', at('/overlay', me.keys.overlay, `&gps=${me.keys.sensor}`)),
      secret('OwnTracks-salasana', `Sijainti iPhonesta ja vanhasta Androidista. Tila HTTP, osoite ${location.origin}/api/location, käyttäjätunnus kick.`, me.keys.sensor),
      secret('Puhelimen sijaintisivu', 'Avaa puhelimen selaimessa, jos striimaat toisella laitteella.', at('/phone', me.keys.sensor)),
      secret('Kellon askeleet', `Life Dashboard -sovellukseen: osoite ${location.origin}/api/health, otsakkeen nimi Authorization ja arvoksi tämä.`, `Bearer ${me.keys.sensor}`),
      secret('Syke Bluetoothilla', 'Avaa Chromessa tai Edgessä.', at('/pulse', me.keys.sensor))),
    settings(me.config),
    el('h2', '', 'Yhteys Kickiin'),
    el('div', 'line',
      button('Tarkista Kick-yhteys', attempt(async () => {
        setResult('Tarkistetaan…');
        try {
          const r = await post<{ failed: string[]; lastAt: number | null }>('subscribe');
          setResult(r.failed.length ? `Kick ei hyväksynyt näitä: ${r.failed.join(', ')}`
            : r.lastAt ? `Kaikki kunnossa. Kickin viesti tuli viimeksi kello ${new Date(r.lastAt).toLocaleTimeString('fi-FI')}.`
              : 'Tapahtumat on tilattu, mutta Kickiltä ei ole tullut vielä mitään. Kirjoita Kickin chattiin moi ja paina tätä uudelleen. Jos mitään ei tule, tarkista Webhook URL Kickin sivulta.');
        } catch (e) { setResult((e as Error).message); }
      })),
      button('Vaihda kaikki avaimet', attempt(async () => {
        if (!confirm('Kaikki vanhat osoitteet lakkaavat toimimasta. Jatketaanko?')) return;
        signedIn(await post<Me>('rotate'));
        say('Avaimet vaihdettu. Kopioi uudet osoitteet.');
      }), 'quiet'),
      button('Kirjaudu ulos', attempt(async () => { await post('logout'); location.reload(); }), 'quiet')),
    result,
  );
}

async function start() {
  const copy = (label: string, value: string) => el('div', 'line', el('span', '', label), el('code', '', value),
    button('Kopioi', () => { void navigator.clipboard.writeText(value).then(() => say(`Kopioitu: ${label}`), () => say('Kopiointi ei onnistunut. Kopioi käsin.')); }, 'quiet'));
  const link = outside;
  const query = new URLSearchParams(location.search), error = ERRORS[query.get('virhe') ?? ''];
  if (location.search) history.replaceState(null, '', location.pathname);
  const me = (await (await fetch('/api/me')).json()) as Reply;
  if (me.state === 'in') { signedIn(me); if (error) say(error); else if (query.get('ok') === 'chat') say('Valmis. Voit nyt kirjoittaa chattiin striimaajan näkymästä.'); return; }
  if (me.state === 'setup') {
    say('Asennus on kesken. Tee nämä kolme vaihetta.');
    const row = (name: string, text: string) => el('li', me.missing.includes(name) ? '' : 'done', el('code', '', name), ` ${me.missing.includes(name) ? text : 'on asetettu.'}`);
    return app.replaceChildren(el('ol', 'steps',
      el('li', '', el('h2', '', 'Tee Kick-sovellus'), el('p', '', 'Avaa ', link('Kickin kehittäjäasetukset', 'https://kick.com/settings/developer'), ' ja luo uusi sovellus. Kick vaatii kaksivaiheisen tunnistautumisen. Laita webhookit päälle ja kopioi nämä osoitteet:'),
        copy('Redirect URL', me.callback), copy('Webhook URL', me.webhook)),
      el('li', '', el('h2', '', 'Lisää kolme salaisuutta'), el('p', '', 'Avaa ', link('Cloudflare', 'https://dash.cloudflare.com/?to=/:account/workers-and-pages'), ', valitse tämä sovellus ja sitten Settings > Variables and Secrets > Add, tyyppi Secret.'),
        el('ul', '', row('KICK_CLIENT_ID', 'on Kick-sovelluksen Client ID.'), row('KICK_CLIENT_SECRET', 'on Kick-sovelluksen Client Secret. Älä näytä sitä kenellekään.'), row('ALLOWED_CHANNELS', 'on oma Kick-nimesi. Vain listalla olevat voivat kirjautua.'))),
      el('li', '', el('h2', '', 'Lataa tämä sivu uudelleen'), el('p', '', 'Kun kaikki on kunnossa, tähän tulee kirjautumisnappi.'), button('Lataa uudelleen', () => location.reload()))));
  }
  say(error ?? 'Kopioi ensin osoitteet Kickiin. Kirjaudu sitten.');
  app.replaceChildren(el('ol', 'steps',
    el('li', '', el('h2', '', 'Kopioi nämä Kickiin'), el('p', '', 'Avaa ', link('Kickin kehittäjäasetukset', 'https://kick.com/settings/developer'), ', valitse sovelluksesi ja liitä osoitteet. Laita myös webhookit päälle ja tallenna. Tämä tehdään vain kerran.'),
      copy('Redirect URL', `${location.origin}/auth/callback`), copy('Webhook URL', `${location.origin}/webhook`)),
    el('li', '', el('h2', '', 'Kirjaudu'), el('p', '', 'Saat omat osoitteesi overlaylle ja striimaajan näkymälle.'), button('Kirjaudu Kickillä', () => { location.href = '/auth/login'; }))));
}
start().catch(() => say('Palvelin ei vastaa. Lataa sivu uudelleen.'));
