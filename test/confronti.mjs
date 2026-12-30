import { performance } from 'node:perf_hooks';
import { strict as assert } from 'node:assert';
import { compare } from '../motore/archivio.mjs';
import { sample,beforeTemplateChange } from './volume-dati.mjs';
import { variations } from '../motore/variazioni.mjs';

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

if (process.argv.includes('--esteso')) {
  const before = beforeTemplateChange();
  for (const compact of [false,true]) {
    global.gc?.();
    const start = performance.now();
    const data = compare(current,before,{compact});
    data.variations = variations(current,before);
    const text = JSON.stringify(data);
    const rows = JSON.parse(text);
    const ms = Math.round(performance.now()-start);
    const count = compact ? rows.addedRanges.reduce((n,[,from,to]) => n+to-from,0) : rows.added.length;
    assert.equal(rows.variations.length,20000);
    assert.equal(count,99999);
    if (compact) assert.equal(rows.addedRanges.length,5);
    console.log(JSON.stringify({formato:compact?'finestra':'completo',byte:Buffer.byteLength(text),
      pagine:rows.variations.length,nuovi:count,ms}));
  }
}
