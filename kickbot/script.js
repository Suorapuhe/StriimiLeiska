// StriimiLeiska: välittää Kickin oman pollin ja raidit omaan overlayhisi.
// Lähettää tiedot vain osoitteeseen, jonka kirjoitat asetukseen. Chattia, seuraajia tai muuta ei lähetetä.
const box = document.getElementById('tila');
const preview = kb.env === 'preview';
const PING_MS = 120000, GAP_MS = 1000, TRIES = 3;

let target = null;
let poll = null; // vain uusin pollin tila odottaa lähetystä
let queue = [];
let busy = false;

function tell(text) {
  console.log(text);
  box.hidden = !preview;
  box.textContent = text;
}
function read() {
  const m = /^(https:\/\/[^\s#/]+\/api\/kickbot)#(\d+\.[\w-]{43})$/.exec(String(kb.settings.osoite || '').trim());
  target = m && { url: m[1], key: m[2] };
  if (target) hello(); else tell('Liitä KickBot-osoite widgetin asetukseen. Saat sen StriimiLeiskan asetussivulta.');
}
const stamp = (message) => ({ id: crypto.randomUUID(), at: Date.now(), ...message });

async function send() {
  if (busy || !target) return;
  const message = queue.shift() || poll;
  if (!message) return;
  if (message === poll) poll = null;
  busy = true;
  let ok = false, retry = true;
  try {
    const r = await fetch(target.url, { method: 'POST', headers: { authorization: `Bearer ${target.key}`, 'content-type': 'application/json' }, body: JSON.stringify(message) });
    ok = r.ok;
    retry = r.status >= 500;
    tell(ok ? 'Yhteys StriimiLeiskaan toimii' : `StriimiLeiska vastasi: ${(await r.text()).slice(0, 120)}`);
  } catch {
    tell('StriimiLeiskaan ei saa yhteyttä. Tarkista osoite ja netti.');
  }
  message.tries = (message.tries || 0) + 1;
  // Raidi ja pollin loppu yritetään uudelleen. Pollin äänet tulevat seuraavassa viestissä.
  if (!ok && retry && message.type !== 'hello' && message.type !== 'poll' && message.tries < TRIES) queue.unshift(message);
  setTimeout(() => { busy = false; send(); }, GAP_MS);
}
function push(message) { if (preview) return; queue = [...queue, stamp(message)].slice(-20); send(); }
function hello() { queue.push(stamp({ type: 'hello' })); send(); }

const seconds = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
kb.on('PollUpdateEvent', ({ poll: p }) => {
  if (preview || !p || !Array.isArray(p.options)) return;
  poll = stamp({
    type: 'poll', title: String(p.title || '').slice(0, 200), remaining: seconds(p.remaining), duration: seconds(p.duration), show: seconds(p.result_display_duration),
    options: p.options.slice(0, 8).map((o) => ({ label: String(o.label || '').slice(0, 200), votes: Math.max(0, Math.floor(Number(o.votes) || 0)) })),
  });
  send();
});
kb.on('PollDeleteEvent', () => { poll = null; push({ type: 'pollEnd' }); });
kb.on('raid', (e) => push({ type: 'raid', name: String((e.user && e.user.username) || 'Tuntematon').slice(0, 100), viewers: Math.max(0, Math.floor(Number(e.viewers) || 0)) }));
kb.on('settings', read);
setInterval(() => { if (target && !preview) hello(); }, PING_MS);
read();
