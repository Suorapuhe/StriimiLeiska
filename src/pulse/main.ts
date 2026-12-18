import { parseHeartRateMeasurement } from '../core/health';
import { connect } from '../overlay/connection';
import '../panel/style.css';
import './style.css';

// Lukee sykkeen suoraan kellosta Bluetoothin vakiopalvelulla. Ei sovellusta eikä tiliä.
interface Characteristic extends EventTarget { value?: DataView; startNotifications(): Promise<Characteristic> }
interface Device extends EventTarget {
  name?: string;
  gatt: { connect(): Promise<{ getPrimaryService(s: string): Promise<{ getCharacteristic(c: string): Promise<Characteristic> }> }> };
}
type Bluetooth = { requestDevice(o: object): Promise<Device> };

const fromHash = new URLSearchParams(location.hash.slice(1)).get('key');
if (fromHash) {
  sessionStorage.setItem('sensorKey', fromHash);
  history.replaceState(null, '', location.pathname);
}
const $ = (id: string) => document.getElementById(id)!;
const status = (t: string) => { $('status').textContent = t; };
const send = connect(sessionStorage.getItem('sensorKey') ?? '', () => {}, (s) =>
  status(s === 'open' ? 'Hub yhdistetty. Valitse kello.' : s === 'denied' ? 'Avain ei kelpaa. Kopioi osoite uudelleen hubin ikkunasta.' : 'Yhteys hubiin katkesi, yritetään uudelleen'));

const bluetooth = (navigator as { bluetooth?: Bluetooth }).bluetooth;
const button = $('connect') as HTMLButtonElement;
if (!bluetooth) {
  button.disabled = true;
  $('bpm').textContent = 'Tämä selain ei tue Bluetoothia. Käytä Chromea tai Edgeä tietokoneella tai Androidilla.';
  $('bpm').className = 'message';
}

async function listen(device: Device) {
  const server = await device.gatt.connect();
  const heart = await (await server.getPrimaryService('heart_rate')).getCharacteristic('heart_rate_measurement');
  heart.addEventListener('characteristicvaluechanged', () => {
    const heartRate = heart.value && parseHeartRateMeasurement(heart.value);
    if (!heartRate) return;
    $('bpm').textContent = String(heartRate);
    send({ type: 'health', heartRate });
  });
  await heart.startNotifications();
  status(`Yhdistetty: ${device.name ?? 'kello'}`);
}

button.addEventListener('click', async () => {
  try {
    const device = await bluetooth!.requestDevice({ filters: [{ services: ['heart_rate'] }] });
    let wait = 1000;
    const retry = async () => {
      status('Kello katosi, yhdistetään uudelleen');
      try { await listen(device); wait = 1000; } catch { setTimeout(retry, (wait = Math.min(wait * 2, 30_000))); }
    };
    device.addEventListener('gattserverdisconnected', retry);
    await listen(device);
    await navigator.wakeLock?.request('screen').catch(() => {});
  } catch (e) {
    if ((e as Error).name !== 'NotFoundError') status(`Yhdistäminen ei onnistunut: ${(e as Error).message}`);
  }
});
