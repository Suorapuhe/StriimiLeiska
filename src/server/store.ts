import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { SavedState } from '../core/engine';
import { newKey } from '../hub/security';

/** sensorKey: kello ja puhelin. Sillä voi vain lähettää sykkeen ja askeleet. */
export interface Secrets { overlayKey: string; controlKey: string; sensorKey: string }

function readJson<T>(file: string): T | undefined {
  try { return JSON.parse(readFileSync(file, 'utf8')) as T; }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new Error(`Tiedostoa ${file} ei voi lukea: ${(e as Error).message}`);
  }
}

/** Kirjoittaa ensin väliaikaistiedostoon, jotta sähkökatko ei riko tallennusta. Vain omistaja voi lukea. */
function writeJson(file: string, data: unknown) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.tmp`, JSON.stringify(data), { mode: 0o600 });
  chmodSync(`${file}.tmp`, 0o600);
  renameSync(`${file}.tmp`, file);
}

export class Store {
  constructor(private dir: string) {}
  secrets(): Secrets {
    const file = join(this.dir, 'secrets.json');
    const old = readJson<Partial<Secrets>>(file);
    if (old?.overlayKey && old.controlKey && old.sensorKey) return old as Secrets;
    const fresh = { overlayKey: newKey(), controlKey: newKey(), sensorKey: newKey(), ...old };
    writeJson(file, fresh);
    return fresh;
  }
  load() { return readJson<SavedState>(join(this.dir, 'state.json')); }
  save(s: SavedState) { writeJson(join(this.dir, 'state.json'), s); }
}
