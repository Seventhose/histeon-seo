import { performance } from 'node:perf_hooks';
import { strict as assert } from 'node:assert';
import { compare } from '../motore/archivio.mjs';
import { sample } from './volume-dati.mjs';

const old = sample(true);
const current = sample();
for (let i=0;i<6;i++) {
  global.gc?.();
  const t = performance.now();
  const delta = compare(current,old);
  const ms = Math.round(performance.now()-t);
  assert.equal(delta.unchanged,99998);
  assert.deepEqual(delta.added.map(item => item.code),['description']);
  assert.deepEqual(delta.resolved.map(item => item.code),['language']);
  assert.equal(delta.unknown.length,0);
  if (i) console.log(JSON.stringify({pagine:current.pages.length,riscontri:delta.unchanged+1,ms}));
}
