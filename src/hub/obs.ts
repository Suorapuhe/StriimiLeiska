// OBS:n oma WebSocket-rajapinta (v5). Sama koodi tietokoneen hubissa ja OBS:n selainlähteessä.

/** Vanhentunutta aloitus- tai lopetuspyyntöä ei toteuteta yllättäen tuntien päästä. */
const ACTION_MAX_AGE_MS = 5 * 60_000;

export interface ObsOptions { password?: string; muteInputs: string[] }
/** `muted` on OBS:n itse ilmoittama tila, ei arvaus. null = ei tiedossa. */
export interface MicReport { ok: boolean; muted: boolean | null }

async function sha(s: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return btoa(String.fromCharCode(...d));
}

/** Lähetys päälle ja pois sekä äänilähteiden mykistys. `open` avaa yhteyden, jotta Node ja selain voivat käyttää omaansa. */
export function obsLink(open: () => WebSocket, o: ObsOptions, log: (text: string) => void, onMic: (r: MicReport) => void = () => {}) {
  let ws: WebSocket;
  let ready = false, closed = false, wait = 1000;
  let muted: boolean | null = null;
  let action: { type: 'StartStream' | 'StopStream'; at: number } | null = null;
  const actual = new Map<string, boolean>(), broken = new Set<string>();
  let reported = '';

  const request = (requestType: string, requestData?: object, requestId = requestType) =>
    ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));

  function report() {
    const known = o.muteInputs.map((n) => actual.get(n));
    const ok = ready && o.muteInputs.length > 0 && !broken.size;
    // Yksikin auki oleva mikki tarkoittaa, ettei ääni ole mykkä.
    const r: MicReport = { ok, muted: !ok || known.includes(undefined) ? null : known.every(Boolean) };
    const text = JSON.stringify(r);
    if (text !== reported) { reported = text; onMic(r); }
  }
  function flush() {
    if (!ready) return;
    // Mykistys ensin: ääni on poissa ennen kuin lähetys alkaa.
    if (muted !== null) for (const inputName of o.muteInputs) request('SetInputMute', { inputName, inputMuted: muted }, `mute:${muted}:${inputName}`);
    if (action && Date.now() - action.at < ACTION_MAX_AGE_MS) request(action.type);
    action = null;
  }

  async function message(data: unknown) {
    let m: { op?: number; d?: Record<string, any> };
    try { m = JSON.parse(String(data)); } catch { return; }
    const d = m.d ?? {};
    if (m.op === 0) {
      const a = d.authentication;
      if (a && !o.password) log('OBS vaatii salasanan.');
      const from = ws;
      const authentication = a && (await sha((await sha((o.password ?? '') + a.salt)) + a.challenge));
      // 8 = äänilähteiden tapahtumat, jotta myös OBS:stä käsin tehty muutos näkyy striimaajalle.
      if (from.readyState === 1) from.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, eventSubscriptions: 8, ...(a && { authentication }) } }));
    } else if (m.op === 2) {
      ready = true; wait = 1000; log('OBS yhdistetty');
      flush();
    } else if (m.op === 5 && d.eventType === 'InputMuteStateChanged') {
      if (o.muteInputs.includes(d.eventData?.inputName)) { actual.set(d.eventData.inputName, d.eventData.inputMuted === true); report(); }
    } else if (m.op === 7) {
      const ok = !!d.requestStatus?.result, code = d.requestStatus?.code;
      const mute = /^mute:(true|false):(.*)$/s.exec(String(d.requestId));
      if (mute) {
        if (ok) { actual.set(mute[2]!, mute[1] === 'true'); broken.delete(mute[2]!); } else broken.add(mute[2]!);
        report();
      }
      // 500 ja 501: lähetys on jo päällä tai jo pois.
      if (!ok && ![500, 501].includes(code)) log(`OBS hylkäsi pyynnön ${d.requestType} (${code}). Tarkista lähteen nimi.`);
    }
  }
  function start() {
    const retry = () => { const t = setTimeout(start, wait) as unknown as { unref?(): void }; t.unref?.(); wait = Math.min(wait * 2, 15_000); };
    // Selain voi kieltää yhteyden kokonaan.
    try { ws = open(); } catch (e) { log(`OBS-yhteys ei aukea: ${(e as Error).message}`); report(); return retry(); }
    ws.addEventListener('message', (e) => { void message(e.data); });
    ws.addEventListener('error', () => {});
    ws.addEventListener('close', (e) => {
      if (ready) log('Yhteys OBS:ään katkesi');
      if (e.code === 4009) { log('OBS:n salasana on väärä.'); wait = 60_000; }
      ready = false;
      actual.clear(); broken.clear();
      report();
      if (!closed) retry();
    });
  }
  start();
  return {
    get ready() { return ready; },
    stream(on: boolean) { action = { type: on ? 'StartStream' : 'StopStream', at: Date.now() }; flush(); },
    /** Puhelimen medialähde käyntiin uudelleen. Mikrofonilaitteelle OBS vastaa virheellä, ja se jää ennalleen. */
    fix() { if (ready) for (const inputName of o.muteInputs) request('TriggerMediaInputAction', { inputName, mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART' }); },
    mute(value: boolean) { if (value !== muted) { muted = value; flush(); } },
    close() { closed = true; ws.close(); },
  };
}
