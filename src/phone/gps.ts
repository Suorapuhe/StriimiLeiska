import { connect } from '../overlay/connection';

interface Battery extends EventTarget { level: number; charging: boolean }
export type GpsStatus = 'connecting' | 'waiting' | 'sending' | 'denied' | 'noposition' | 'badkey' | 'offline';

/** Lähettää puhelimen sijainnin ja akun hubiin. Viive ja yksityisyysalueet tehdään hubissa. */
export function startGps(key: string, onStatus: (s: GpsStatus) => void) {
  let battery: Battery | null = null;
  let last = 0;
  void (navigator as { getBattery?: () => Promise<Battery> }).getBattery?.().then((b) => { battery = b; }).catch(() => {});
  const send = connect(key, () => {}, (s) => onStatus(s === 'open' ? 'waiting' : s === 'denied' ? 'badkey' : 'offline'));
  return navigator.geolocation.watchPosition((p) => {
    const now = Date.now();
    if (now - last < 1500) return;
    last = now;
    const { latitude: lat, longitude: lon, accuracy: acc, speed } = p.coords;
    send({ type: 'location', lat, lon, acc, ...(speed === null ? {} : { kmh: speed * 3.6 }), ...(battery ? { battery: Math.round(battery.level * 100), charging: battery.charging } : {}) });
    onStatus('sending');
  }, (e) => onStatus(e.code === e.PERMISSION_DENIED ? 'denied' : 'noposition'), { enableHighAccuracy: true, maximumAge: 5000, timeout: 30_000 });
}
