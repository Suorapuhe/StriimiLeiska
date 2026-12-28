// Pieni apuri ohjesivuille. Ei lähetä mitään minnekään: merkinnät jäävät vain tähän selaimeen.
const $ = (s) => document.querySelector(s);
const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });

// 1. Jokaiselle vaiheelle "Tein tämän" -nappi, jotta jatkaminen on helppoa myös huomenna.
const KEY = `tehty2:${location.pathname}`;
let done = new Set();
try { done = new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]')); } catch { /* selain estää tallennuksen */ }
document.querySelectorAll('.steps > li').forEach((li, i) => {
  const b = make('button', 'tick', '');
  b.type = 'button';
  const draw = () => { const on = done.has(i); li.classList.toggle('done', on); b.setAttribute('aria-pressed', on); b.textContent = on ? 'Tehty ✓' : 'Tein tämän'; };
  b.onclick = () => { if (!done.delete(i)) done.add(i); draw(); try { localStorage.setItem(KEY, JSON.stringify([...done])); } catch { /* ei haittaa */ } };
  li.append(b);
  draw();
});

// 2. Kopioi-napit
const copy = async (text, b) => { try { await navigator.clipboard.writeText(text); b.textContent = 'Kopioitu'; } catch { b.textContent = 'Kopioi käsin'; } setTimeout(() => { b.textContent = 'Kopioi'; }, 2000); };
document.querySelectorAll('pre').forEach((pre) => {
  const b = make('button', 'tick copy', 'Kopioi');
  b.type = 'button'; b.onclick = () => copy(pre.textContent.trim(), b);
  pre.after(b);
});

// 3. Repon osoite päätellään GitHub Pagesin osoitteesta, joten se on oikein myös kopioissa.
const owner = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname)?.[1], repo = location.pathname.split('/')[1];
const url = owner && /^[\w.-]+$/.test(repo) ? `https://github.com/${owner}/${repo}` : null;
document.querySelectorAll('[data-repo]').forEach((a) => {
  if (url) a.href = a.dataset.repo === 'deploy' ? `https://deploy.workers.cloudflare.com/?url=${url}` : url + a.dataset.repo;
  else { a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); a.title = 'Toimii, kun sivu on julkaistu GitHub Pagesissa'; }
});

// 4. Puhelimen osoite oman palvelimen ohjeeseen
if ($('#ip')) {
  const ABC = 'abcdefghjkmnpqrstuvwxyz23456789';
  // Tavut 0–247 jakautuvat tasan 31 merkille, joten kaikki merkit ovat yhtä todennäköisiä.
  const secret = () => { let s = ''; while (s.length < 20) for (const n of crypto.getRandomValues(new Uint8Array(32))) if (n < 248 && s.length < 20) s += ABC[n % 31]; return s; };
  const draw = () => {
    const ip = $('#ip').value.trim(), pass = $('#pass').value.trim();
    const ok = /^[a-z0-9.-]+$/i.test(ip) && /^[a-z0-9]{10,79}$/i.test(pass);
    $('#srtla').textContent = ok ? `srtla://${ip}:5000?mode=caller&passphrase=${pass}` : 'Kirjoita osoite ja salasana (vähintään 10 kirjainta tai numeroa)';
    $('#copy').hidden = !ok;
  };
  $('#pass').value = secret();
  $('#ip').oninput = $('#pass').oninput = draw;
  $('#new').onclick = () => { $('#pass').value = secret(); draw(); };
  $('#copy').onclick = () => copy($('#srtla').textContent, $('#copy'));
  draw();
}

// 5. Varavirran laskuri: noin 80 % akun energiasta tulee laitteille asti.
if ($('#mah')) {
  const draw = () => {
    const wh = $('#mah').value * 3.7 / 1000, w = Number($('#watt').value);
    const h = w > 0 ? wh * 0.8 / w : 0, full = Math.floor(h), min = Math.floor((h - full) * 60);
    $('#hours').textContent = h > 0 ? `Riittää noin ${full} h ${min} min` : 'Kirjoita luvut';
    $('#wh').textContent = h > 0 ? `Akku on ${wh.toFixed(0)} Wh. ${wh <= 100 ? 'Alle 100 Wh, joten se kelpaa lennolle käsimatkatavaraan.' : 'Yli 100 Wh: kysy lentoyhtiöltä ennen matkaa.'}` : '';
  };
  $('#mah').oninput = $('#watt').oninput = draw;
  draw();
}

// 6. Teemojen kuvakaruselli. Ilman tätäkin kuvia voi selata sormella tai nuolinäppäimillä.
const strip = $('.themes');
if (strip) {
  const items = [...strip.children], bar = make('div', 'picks', '');
  let at = 0;
  const go = (i) => strip.scrollTo({ left: items[(i + items.length) % items.length].offsetLeft - strip.offsetLeft });
  const add = (text, label, run) => { const b = make('button', 'tick', text); b.type = 'button'; if (label) b.setAttribute('aria-label', label); b.onclick = run; bar.append(b); return b; };
  add('‹', 'Edellinen teema', () => go(at - 1));
  const names = items.map((f, i) => add(f.querySelector('b').textContent, '', () => go(i)));
  add('›', 'Seuraava teema', () => go(at + 1));
  const mark = () => { at = Math.round(strip.scrollLeft / strip.clientWidth); names.forEach((b, i) => b.setAttribute('aria-pressed', i === at)); };
  strip.addEventListener('scroll', mark, { passive: true });
  strip.after(bar);
  mark();
}
