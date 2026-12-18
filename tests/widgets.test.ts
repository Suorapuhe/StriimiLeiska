import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const dir = 'src/overlay/widgets';

test('widgetit eivät riipu toisistaan, joten minkä tahansa voi poistaa', () => {
  for (const name of readdirSync(dir)) {
    const file = `${dir}/${name}/index.ts`;
    assert.ok(existsSync(file), `${file} puuttuu`);
    for (const [, path] of readFileSync(file, 'utf8').matchAll(/from '([^']+)'/g)) {
      assert.match(path!, /^\.\.\/\.\.\/(\.\.\/core\/|ui$|map-style$)/, `${name} tuo tiedoston ${path}`);
    }
  }
  for (const f of ['main.ts', 'ui.ts', 'map-style.ts']) {
    assert.doesNotMatch(readFileSync(`src/overlay/${f}`, 'utf8'), /from '\.\/widgets\//);
  }
});
