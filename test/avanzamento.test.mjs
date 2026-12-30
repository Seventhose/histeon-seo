import test from 'node:test';
import { strict as assert } from 'node:assert';
import { once, EventEmitter } from 'node:events';
import { scan } from '../motore/scansione.mjs';
import { sampleSite,readSample } from '../motore/campione.mjs';
import { Archive } from '../motore/archivio.mjs';
import { Service } from '../app/servizio.mjs';

test('gli esiti provvisori contano solo pagine già elaborate, senza trattenere le risposte',async () => {
  const events = [];
  const report = await scan(sampleSite,{read:readSample,progress:data => events.push(data)});
  assert.equal(events.at(-1).phase,'analysis');
  for (const {done,live} of events) {
    const {recent,totals} = live;
    assert.equal(totals.discovered,done);
    const pages = report.pages.slice(0,done);
    assert.deepEqual(recent.map(p => p.url),pages.slice(-6).reverse().map(p => p.url));
    assert.equal(totals.html,pages.filter(p => p.kind === 'html').length);
    assert.equal(totals.errors,pages.filter(p => p.status >= 400 || p.kind === 'error').length);
    assert.equal(totals.html+totals.errors+totals.blocked+totals.redirects+totals.resources,done);
    for (const page of recent) {
      assert.deepEqual(Object.keys(page).sort(),['kind','status','url']);
    }
  }
});

test('la pausa ricostruisce gli stessi esiti anche dopo aver riletto la coda',async t => {
  const events = new EventEmitter();
  const service = new Service(new Archive(':memory:'),(...args) => events.emit(...args));
  t.after(() => service.close());
  const {sample} = await service.initial();
  let last;
  events.on('progress',data => {
    if (data.phase !== 'analysis' || last) return;
    last = data;
    service.pause();
  });
  const done = once(events,'finished');
  service.start({sites:[sample],limit:50});
  const [end] = await done;
  assert.ok(last.live);
  assert.deepEqual(end.paused.live,last.live);
  assert.deepEqual((await service.initial()).paused.live,last.live);
  const resumed = once(events,'finished');
  service.resume();
  assert.equal((await resumed)[0].completed,1);
  assert.equal(service.view(sample).history.length,2);
});
