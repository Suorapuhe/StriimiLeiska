import type { Engine } from './engine';
import { Ballot, ChatPoll } from './polls';
import { clean } from './text';
import type { Role } from './types';

// Komennot toimivat vain striimaajalla ja moderaattoreilla, osa vain striimaajalla. Rooli tarkistetaan
// engine.ts:ssä ennen tätä tiedostoa. Vastaus näkyy ohjauspaneelissa.

type Command = (e: Engine, args: string, now: number, role: Role) => string;

const MAX_MISSIONS = 20;
const FIX_COOLDOWN_MS = 30_000;
const words = (s: string) => s.split(' ').filter(Boolean);

const commands: Record<string, Command> = {
  addgoal(e, args, now) {
    const text = clean(args, 60);
    if (!text) return 'Muoto: !addgoal Löydä korvapuusti';
    if (e.missions.length >= MAX_MISSIONS) return `Tehtäviä on jo ${MAX_MISSIONS}. Poista yksi: !goal1remove`;
    // Pienin vapaa numero. Muiden tehtävien numerot eivät koskaan muutu.
    let id = 1;
    while (e.missions.some((m) => m.id === id)) id++;
    e.missions = [...e.missions, { id, text, done: false }].sort((a, b) => a.id - b.id);
    return `Tehtävä ${id} lisätty${e.missionsVisible(now) || e.config.missions === 'off' ? '' : '. Näytä lista: !tasks'}`;
  },
  /** Lista ruudulle hetkeksi. Jäähy koskee moderaattoreita, ei striimaajaa. */
  tasks(e, args, now, role) {
    if (args === 'hide') { e.tasksUntil = null; return 'Tehtävät piilotettu'; }
    if (args) return 'Muoto: !tasks tai !tasks hide';
    if (e.config.missions === 'off') return 'Tehtävälista on pois päältä asetuksissa';
    if (e.config.hiddenWidgets.includes('missions')) return 'Tehtävälista on piilotettu asetuksessa hiddenWidgets';
    if (!e.missions.length) return 'Tehtäviä ei ole, joten ruudulle ei tule mitään. Lisää ensin: !addgoal Löydä korvapuusti';
    if (e.missionsVisible(now)) return 'Tehtävät näkyvät jo';
    const wait = e.tasksAt === null ? 0 : e.tasksAt + e.config.taskCooldownSeconds * 1000 - now;
    if (wait > 0 && role !== 'owner') return `Tehtävät saa näyttää uudelleen ${Math.ceil(wait / 60_000)} min päästä`;
    e.tasksAt = now;
    e.tasksUntil = now + e.config.taskSeconds * 1000;
    return `Tehtävät näkyvät ${e.config.taskSeconds} sekuntia`;
  },

  map(e, args, now, role) {
    if (args !== 'hide' && args !== 'show') return 'Muoto: !map hide tai !map show';
    e.location.setHidden(args === 'hide');
    // Moderaattori ei voi avata karttaa, jota striimaaja ei ole itse avannut kertaakaan.
    if (args === 'show' && !e.location.enabled) { if (role !== 'owner') return 'Striimaajan pitää avata kartta ensin itse'; e.location.open(now); }
    if (args === 'hide') return 'Kartta piilotettu';
    return ['private', 'start'].includes(e.location.status(now)) ? 'Kartta on päällä, mutta tämä paikka on suojattu. Paina striimaajan näkymässä Näytä kartta' : 'Kartta näkyvissä';
  },

  vote(e, args, now) {
    if (args === 'stop') {
      if (!e.vote) return 'Äänestys ei ole käynnissä';
      e.vote.removeAt ??= now + 10_000;
      return 'Äänestys päättyi';
    }
    const s = args ? Number(args) : e.config.voteSeconds;
    if (!Number.isInteger(s) || s < 10 || s > 600) return 'Muoto: !vote tai !vote 60 (10–600 sekuntia)';
    e.vote = { ballot: new Ballot(2), endsAt: now + s * 1000, removeAt: null };
    return `Äänestys alkoi, ${s} sekuntia`;
  },

  poll(e, args, now) {
    if (args === 'stop') {
      if (e.kickPoll && !e.kickPoll.hidden) { e.kickPoll.hidden = true; return 'Kickin polli on pois ruudulta. Lopeta se Kickissä.'; }
      if (!e.poll) return 'Ei lopetettavaa';
      e.poll = null;
      return 'Lopetettu';
    }
    if (e.kickPoll && !e.kickPoll.hidden) return 'Kickin oma polli on ruudulla. Odota tai kirjoita ensin: !poll stop';
    if (e.poll) return 'Polli on jo auki. Lopeta se ensin: !poll stop';
    // Myös helpompi muoto kelpaa: "Minne? Satama, Tori"
    const easy = args.includes('|') ? null : /^([^?]+\?)\s*(.+)$/.exec(args);
    const [title, ...options] = (easy ? [easy[1]!, ...easy[2]!.split(',')] : args.split('|')).map((s) => clean(s, 60)).filter(Boolean);
    const names = options.map((o) => clean(o, 30));
    if (!title || names.length < 2 || names.length > 5) return 'Polli ei alkanut. Muoto: !poll Minne? Satama, Tori (2–5 vaihtoehtoa)';
    e.poll = new ChatPoll(title, names, now + e.config.pollSeconds * 1000);
    return 'Polli alkoi';
  },

  compass(e, args) {
    if (args !== 'hide' && args !== 'show') return 'Muoto: !compass hide tai !compass show';
    e.shown.compass = args === 'show';
    if (args === 'hide') return 'Kompassi piilotettu';
    return e.location.hidden || !e.location.enabled ? 'Kompassi tulee näkyviin, kun kartta on päällä' : 'Kompassi näkyvissä';
  },

  levels(e, args) {
    if (args !== 'hide' && args !== 'show') return 'Muoto: !levels hide tai !levels show';
    e.shown.xp = args === 'show';
    return args === 'hide' ? 'Tasot pois käytöstä. XP:tä ei kerry' : 'Tasot käytössä';
  },

  health(e, args) {
    if (args !== 'hide' && args !== 'show') return 'Muoto: !health hide tai !health show';
    e.shown.player = args === 'show';
    return args === 'hide' ? 'Syke, askeleet ja nopeus piilotettu' : 'Syke, askeleet ja nopeus näkyvissä';
  },

  start(e, args, now) {
    const min = args ? Number(args) : e.config.startSeconds / 60;
    if (!(min > 0) || min > 60) return 'Muoto: !start tai !start 5 (minuuttia)';
    if (e.scene === 'start') return 'Striimi on jo alkamassa';
    e.startStream(now, Math.max(5, Math.round(min * 60)));
    return 'Striimi alkaa. Kuva aukeaa, kun laskuri päättyy, tai heti: !live';
  },
  live(e) {
    const cancelled = e.stopping;
    e.setScene('live');
    return `${cancelled ? 'Lopetus peruttu, kuva on auki' : 'Kuva on auki'}${e.micManual ? '. MIKKI ON YHÄ MYKKÄNÄ, avaa: !unmute' : ''}`;
  },
  brb(e, args, now) {
    const min = Number(args);
    if (args && (!(min > 0) || min > 180)) return 'Muoto: !brb tai !brb 10 (minuuttia)';
    e.setScene('brb', args ? now + min * 60_000 : null);
    return 'Tauko. Takaisin: !live';
  },
  stop(e, _args, now) {
    if (e.stopping) return 'Striimi on jo loppumassa';
    e.stopStream(now);
    return `Lopetusruutu näkyy ${e.config.endSeconds} sekuntia, sitten lähetys sammuu. Peru: !live`;
  },

  mute(e) { e.micManual = true; return 'Mikki mykistetään'; },
  unmute(e) {
    e.micManual = false;
    return e.micMuted ? 'Mikki aukeaa, kun kuva aukeaa: !live' : 'Mikki avataan';
  },
  calm(e) {
    e.calm = !e.calm;
    return e.calm ? 'Rauhallinen tila päällä' : 'Rauhallinen tila pois';
  },

  subs(e, args) {
    const n = Number(args);
    if (!args || !Number.isInteger(n) || n < 0 || n > 1_000_000) return 'Muoto: !subs 68';
    e.subs = n;
    return `Subeja ${n}`;
  },

  xp(e, args) {
    const n = Number(args);
    if (!args || !Number.isInteger(n) || n < 0 || n > 1e12) return 'Muoto: !xp 12000 (asettaa XP:n kokonaismäärän)';
    e.xp.set(n);
    return `XP ${n}, taso ${e.xp.view().level}`;
  },

  subathon(e, args, now) {
    const [sub, n] = words(args);
    const s = e.subathon;
    switch (sub) {
      case 'start':
        s.start(now);
        if (e.live !== false) return 'Subathon alkoi';
        s.offline(now);
        return 'Subathon valmiina. Kello lähtee, kun live alkaa';
      case 'pause': s.pause(now); return 'Subathon tauolla';
      case 'resume':
        if (e.live === false) { s.waitForLive(); return 'Kello jatkuu, kun live alkaa'; }
        s.resume(now);
        return 'Subathon jatkuu';
      case 'off': s.stop(); return 'Subathon pois';
      case 'add': {
        const min = Number(n);
        if (!n || !Number.isFinite(min) || Math.abs(min) > 1440) break;
        if (!s.active) return 'Subathon ei ole käynnissä';
        s.add(min * 60, now, true);
        return `Kelloa korjattu ${min} min`;
      }
    }
    return 'Muoto: !subathon start, pause, resume, off tai add 10';
  },

  /** Tyhjä kehys toiselle kameralle. Kuvan laittaa OBS tai striimisovellus. */
  cam(e, args) {
    if (args && args !== 'show' && args !== 'hide') return 'Muoto: !cam, !cam show tai !cam hide';
    e.camera = args ? args === 'show' : !e.camera;
    return e.camera ? 'Toisen kameran kehys näkyy' : 'Toisen kameran kehys pois';
  },

  /** Ääni jäljessä tai kuva jumissa: OBS avaa puhelimen lähteen uudelleen. Mykistys ei muutu. */
  fix(e, _args, now) {
    if (!e.obsLinked) return 'OBS ei ole kytketty. Käynnistä lähetys puhelimessa uudelleen';
    if (e.fixAt !== null && now - e.fixAt < FIX_COOLDOWN_MS) return 'Korjaus tehtiin juuri. Odota puoli minuuttia';
    e.fixAt = now;
    e.effect({ type: 'fix' });
    return 'Puhelimen kuva ja ääni käynnistetään uudelleen';
  },

  newstream(e, _args, now) {
    e.resetStream(now);
    return 'Reitti, kärkilistat ja tehtävät tyhjennetty';
  },
};

/** Vain striimaajalla: kuvan ja äänen avaaminen tai sulkeminen sekä XP:n asettaminen käsin */
const OWNER_ONLY = new Set(['start', 'live', 'brb', 'stop', 'xp', 'mute', 'unmute']);

/** !happyhour2 = kaksinkertainen aika tunnin ajan, !happyhour2 30 = 30 minuuttia, !happyhour off */
function happyHour(e: Engine, factor: string, args: string, now: number) {
  if (!factor && args === 'off') { e.subathon.stopHappy(); return 'Happy hour loppui'; }
  const n = Number(factor || 2);
  const min = args ? Number(args) : e.config.subathon.happyHourSeconds / 60;
  if (n < 2 || n > 5 || !(min >= 1) || min > 1440) return 'Muoto: !happyhour2 (2–5), !happyhour2 30 (minuuttia) tai !happyhour off';
  if (!e.subathon.active) return 'Subathon ei ole käynnissä';
  e.subathon.setHappy(n, min * 60_000, now);
  return `Happy hour x${n}, ${min} min`;
}

/** null = ei meidän komentomme, esimerkiksi KickBotin !clip */
export function commandAllowed(text: string, role: Role): boolean | null {
  const name = text.slice(1).split(' ')[0]!.toLowerCase();
  if (!Object.hasOwn(commands, name) && !/^(goal\d{1,2}(done|undo|remove)|happyhour\d?)$/.test(name)) return null;
  return role === 'owner' || (role === 'mod' && !OWNER_ONLY.has(name));
}

export function runCommand(e: Engine, text: string, now: number, role: Role): string | null {
  const space = text.indexOf(' ');
  const name = (space < 0 ? text : text.slice(0, space)).slice(1).toLowerCase();
  const args = space < 0 ? '' : text.slice(space + 1).trim();

  const goal = /^goal(\d{1,2})(done|undo|remove)$/.exec(name);
  if (goal) {
    const id = Number(goal[1]);
    if (!e.missions.some((m) => m.id === id)) return `Tehtävää ${id} ei ole`;
    if (goal[2] === 'remove') e.missions = e.missions.filter((m) => m.id !== id);
    else e.completeMission(id, goal[2] === 'done');
    return `Tehtävä ${id} päivitetty`;
  }
  if (OWNER_ONLY.has(name) && role !== 'owner') return null;
  const happy = /^happyhour(\d?)$/.exec(name);
  if (happy) return happyHour(e, happy[1]!, args, now);
  // Object.hasOwn estää esimerkiksi komennon "!constructor".
  return Object.hasOwn(commands, name) ? commands[name]!(e, args, now, role) : null;
}

/** Komentolista striimaajan näkymään ja ohjeisiin. Testi varmistaa, ettei mikään puutu. */
export const COMMANDS: { group: string; items: [command: string, help: string][] }[] = [
  { group: 'Striimi (vain striimaaja)', items: [
    ['!start', 'Aloitusruutu, sitten kuva aukeaa. !start 5 = viisi minuuttia'], ['!live', 'Kuva auki heti. Peruu myös lopetuksen'],
    ['!brb', 'Taukoruutu, kunnes kirjoitat !live'], ['!stop', 'Lopetusruutu ja kärkilistat, sitten lähetys sammuu'], ['!mute', 'Mikki mykäksi heti (vaatii OBS-kytkennän). Takaisin: !unmute'], ['!unmute', 'Mikki auki'], ['!xp 12000', 'Asettaa XP:n'],
  ] },
  { group: 'Ruutu ja yksityisyys', items: [
    ['!map hide', 'Kartta ja kompassi pois heti. Kaupunki, sää ja nopeus jäävät, mutta nopeus on nollassa. Takaisin: !map show'], ['!health hide', 'Syke, askeleet ja nopeus pois. Takaisin: !health show'], ['!compass hide', 'Kompassi pois, kellorivi nousee. Takaisin: !compass show'], ['!levels hide', 'Tasot ja XP pois, kartta ja äänestys laskeutuvat. XP:tä ei kerry. Takaisin: !levels show'], ['!cam', 'Kehys toiselle kameralle oikeaan alakulmaan. Sama uudelleen poistaa'], ['!fix', 'Vain OBS:n kanssa: ääni jäljessä tai kuva jumissa, käynnistä puhelimen lähde uudelleen'], ['!calm', 'Rauhallinen tila: sivut piiloon. Sama uudelleen palauttaa'],
  ] },
  { group: 'Tehtävät', items: [
    ['!addgoal Löydä korvapuusti', 'Lisää tehtävän (enintään 20). Ruudulla näkyy viisi kerrallaan, ja lista vierii'], ['!tasks', 'Näyttää tehtävät 30 sekuntia. Moderaattorilla 5 minuutin jäähy. Ajat ja tapa valitaan asetuksissa. !tasks hide piilottaa'], ['!goal1done', 'Tehtävä 1 tehty, antaa XP:tä'], ['!goal1undo', 'Peruu ja ottaa XP:n pois'], ['!goal1remove', 'Poistaa tehtävän'],
  ] },
  { group: 'Äänestykset', items: [
    ['!vote', 'Kyllä vai ei (1 tai 2). Alkaa myös itsestään, kun kolme katsojaa kirjoittaa 1 tai 2. !vote 30 = 30 sekuntia, !vote stop lopettaa'], ['!poll Minne? Satama, Tori', 'Polli, 2–5 vaihtoehtoa. Chat vastaa A, B, C. Voi olla auki yhtä aikaa kuin !vote. Lopetus: !poll stop. Kickin oma /poll näkyy samassa paikassa, kun KickBot on kytketty'],
  ] },
  { group: 'Subit ja subathon', items: [
    ['!subs 68', 'Asettaa subien määrän'], ['!subathon start', 'Aloittaa kellon. Muut: pause, resume, off. Kello pysähtyy itse, jos live katkeaa, ja jatkuu, kun live palaa'], ['!subathon add 10', 'Lisää 10 minuuttia. -10 vähentää'],
    ['!happyhour2', 'Tuplaa ajan tunniksi. Lopetus: !happyhour off'], ['!newstream', 'Tyhjentää reitin, kärkilistat ja tehtävät'],
  ] },
];
export const commandNames = Object.keys(commands);
