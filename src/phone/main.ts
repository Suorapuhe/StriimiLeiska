import '../panel/style.css';
import { startGps, type GpsStatus } from './gps';

// Avain siirretään pois osoiteriviltä, jotta se ei näy ruutukaappauksessa.
const fromHash = new URLSearchParams(location.hash.slice(1)).get('key');
if (fromHash) {
  sessionStorage.setItem('sensorKey', fromHash);
  history.replaceState(null, '', location.pathname);
}
const TEXT: Record<GpsStatus, string> = {
  connecting: 'Yhdistetään…', waiting: 'Yhteys kunnossa, odotetaan GPS-paikkaa', sending: 'Sijainti lähetetään',
  denied: 'Selain ei saa käyttää sijaintia. Salli se selaimen asetuksista.', noposition: 'GPS ei löydä paikkaa. Mene ulos tai ikkunan viereen.',
  badkey: 'Avain ei kelpaa. Avaa tämä sivu uudelleen asetussivulta.', offline: 'Yhteys katkesi, yritetään uudelleen',
};
const status = document.getElementById('status')!, button = document.getElementById('start') as HTMLButtonElement;
const lock = () => navigator.wakeLock?.request('screen').catch(() => {});
button.addEventListener('click', () => {
  button.disabled = true;
  status.textContent = TEXT.connecting;
  startGps(sessionStorage.getItem('sensorKey') ?? '', (s) => { status.textContent = TEXT[s]; });
  void lock();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void lock(); });
});
