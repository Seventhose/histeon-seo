import test from 'node:test';
import { strict as assert } from 'node:assert';
import { once, EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp,stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Archive } from '../motore/archivio.mjs';
import { Service } from '../app/servizio.mjs';

function open(file = ':memory:') {
  const events = new EventEmitter();
  const service = new Service(new Archive(file),(...args) => events.emit(...args));
  return {service,events};
}

test('la pausa è locale, attraversa una chiusura e mantiene i siti già terminati', {timeout:14000},async t => {
  const file = join(await mkdtemp(join(tmpdir(),'hseo-coda-')),'prova.sqlite');
  const calls = [];
  const server = createServer((req,res) => {
    res.setHeader('content-type','text/html');
    calls.push(req.url);
    if (req.url === '/robots.txt') return res.end('Sitemap: /unica.xml');
    if (req.url === '/unica.xml') return res.end('<urlset><url><loc>/info/</loc></url></urlset>');
    res.end('<html lang="it"><title>Artigianato</title><h1>Laboratorio</h1><a href="/news/">News</a></html>');
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const first = open(file);
  const {sample} = await first.service.initial();
  assert.equal((await stat(file)).mode & 0o777,0o600);
  const pause = once(first.events,'finished');
  first.events.on('progress',data => {
    if (data.site === site && data.phase === 'pages' && data.done >= 1) first.service.pause();
  });
  first.service.start({sites:[sample,site],limit:42,wordpress:false,useModel:false});
  const [end] = await pause;
  assert.equal(end.paused.position,2);
  assert.equal(end.paused.site,site);
  assert.equal(end.canceled,false);
  assert.equal(end.completed,1);
  assert.throws(() => first.service.start({sites:[sample],limit:20}),/pausa/);
  assert.equal(first.service.archive.history(site).length,0);
  const callsBefore = calls.length;
  first.service.close();
  const second = open(file);
  t.after(() => second.service.close());
  const info = await second.service.initial();
  assert.equal(info.paused.total,2);
  assert.equal(info.paused.done,1);
  assert.ok(info.paused.found >= 2);
  assert.equal(info.paused.limit,42);
  assert.equal(info.paused.completedIds.length,1);
  assert.ok(!JSON.stringify(info.paused).includes('Artigianato'));
  assert.equal(calls.length,callsBefore);
  const done = once(second.events,'finished');
  second.service.resume();
  assert.throws(() => second.service.resume());
  const [finished] = await done;
  assert.equal(finished.completed,2);
  assert.deepEqual(finished.failures,[]);
  assert.equal(second.service.archive.history(site).length,1);
  assert.equal(second.service.archive.history(sample).length,2);
  assert.equal(second.service.view(site).report.limit,42);
  assert.equal(second.service.view(site).report.advice.status,'off');
  assert.equal(calls.filter(s => s === '/').length,1);
  assert.equal(calls.filter(s => s === '/unica.xml').length,1);
  assert.equal(calls.filter(s => s === '/robots.txt').length,2);
  assert.equal((await second.service.initial()).paused,null);
});

test('la chiusura salva anche una scansione appena partita, Interrompi lascia lo storico intatto',async () => {
  const file = join(await mkdtemp(join(tmpdir(),'hseo-esci-')),'chiusura.sqlite');
  const {service} = open(file);
  const {sample} = await service.initial();
  service.start({sites:[sample],limit:20});
  service.close();
  const second = open(file);
  assert.equal((await second.service.initial()).paused.site,sample);
  second.service.stop();
  assert.equal((await second.service.initial()).paused,null);
  assert.equal(second.service.archive.history(sample).length,1);
  assert.throws(() => second.service.resume());
  second.service.close();
});

test('se la pausa non si può scrivere il lavoro continua',async () => {
  const {service,events} = open();
  const {sample} = await service.initial();
  const done = once(events,'finished');
  service.archive.savePause = () => { throw new Error('prova disco pieno'); };
  service.start({sites:[sample],limit:10});
  assert.throws(() => service.pause());
  assert.equal(service.current.signal.aborted,false);
  assert.equal((await done)[0].completed,1);
  assert.equal(service.archive.history(sample).length,2);
  service.close();
});
