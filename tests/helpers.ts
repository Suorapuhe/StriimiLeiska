import { parseConfig } from '../src/core/config';
import { Engine, type SavedState } from '../src/core/engine';
import type { Effect, Role, StreamEvent } from '../src/core/types';

export const HOME = { lat: 60.1842, lon: 24.9492, radiusM: 300 };

export function setup(config: object = {}, saved?: SavedState, random = () => 0.5) {
  const effects: Effect[] = [];
  const engine = new Engine({
    config: parseConfig({ goals: [{ target: 10, label: 'A' }, { target: 20, label: 'B' }], ...config }),
    saved, random, onEffect: (e) => effects.push(e),
  });
  let n = 0;
  return {
    engine, effects,
    event: (e: object, now = 0, source = 'demo') => engine.handle({ id: String(n++), source, ...e } as unknown as StreamEvent, now),
    say: (user: string, text: string, now = 0, role: Role = 'viewer', source = 'kick') =>
      engine.handle({ id: String(n++), source, type: 'chat', text, user: { id: user, name: user, role } } as StreamEvent, now),
  };
}
