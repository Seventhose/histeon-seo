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

test('un arresto del processo lascia un punto valido. Al riavvio nessun sito riparte da solo',async t => {
  const {execFile} = await import('node:child_process');
  const {promisify} = await import('node:util');
  const file = join(await mkdtemp(join(tmpdir(),'hseo-coda-')),'prova.sqlite');
  const script = [
    "import {Archive} from './motore/archivio.mjs';",
    "import {Service} from './app/servizio.mjs';",
    "const service = new Service(new Archive(process.argv[1]),(type,data)=>{",
    "  if (type==='progress' && data.recovery?.done>0) process.exit(0);",
    "  if (type==='finished') process.exit(2);",
    "});",
    "const {sample} = await service.initial();",
    "service.start({sites:[sample],limit:50,useModel:false});"
  ].join('\n');
  await promisify(execFile)(process.execPath,['--input-type=module','-e',script,file],{timeout:10000});
  const restart = open(file);
  t.after(() => restart.service.close());
  const info = await restart.service.initial();
  assert.ok(info.paused.recovery);
  assert.ok(info.paused.done >= 1 && info.paused.done < info.paused.found);
  assert.equal(info.latest.length,1);
  assert.equal(restart.service.current,null);
  assert.ok(!JSON.stringify(info.paused).includes('Officina della carta'));
  const finished = once(restart.events,'finished');
  restart.service.resume();
  const [end] = await finished;
  assert.equal(end.completed,1);
  assert.equal(restart.service.archive.paused(),null);
  const resumed = restart.service.view(info.sample);
  assert.equal(resumed.history.length,2);
  assert.equal(resumed.report.resumed,info.paused.done);
  assert.deepEqual(resumed.report.pages,restart.service.archive.read(info.latest[0].id).pages);
});

test('salvataggio periodico senza duplicati, con ritentativo dopo errore e precedenza alla pausa esplicita',async t => {
  const {service,events} = open();
  t.after(() => service.close());
  const {sample} = await service.initial();
  let attempts = 0;
  const save = service.archive.savePause.bind(service.archive);
  service.archive.savePause = (summary,details) => {
    attempts++;
    if (attempts === 1) throw Error('spazio esaurito');
    save(summary,details);
  };
  let warning;
  events.on('progress',data => {
    if (data.recoveryFailed) warning = data;
  });
  const done = once(events,'finished');
  service.start({sites:[sample],limit:50});
  assert.equal((await done)[0].completed,1);
  assert.ok(warning && !warning.recovery);
  assert.equal(attempts,1);
  assert.equal(service.archive.paused(),null);

  const steps = [];
  events.on('progress',data => {
    if (data.phase !== 'pages') return;
    if (!data.done) {
      // La prima richiesta precede qualsiasi risposta della pagina iniziale.
      steps.push(['inizio',attempts,service.archive.paused()]);
      return;
    }
    const saved = service.archive.paused();
    steps.push(['prima pagina',attempts,saved?.recovery,saved?.done,data.done]);
    service.saveProgress({...data,elapsed:data.elapsed+119999});
    steps.push(['in attesa',attempts]);
    service.saveProgress({...data,elapsed:data.elapsed+120000,done:data.done+1});
    steps.push(['due minuti',attempts]);
    service.saveProgress({...data,elapsed:data.elapsed+120001,done:data.done+500});
    steps.push(['499 URL',attempts]);
    service.saveProgress({...data,elapsed:data.elapsed+120002,done:data.done+501});
    steps.push(['500 URL',attempts]);
    const original = service.pause();
    steps.push(['pausa',attempts,original?.recovery]);
  });
  const stop = once(events,'finished');
  service.start({sites:[sample],limit:50});
  assert.ok((await stop)[0].paused);
  assert.deepEqual(steps,[
    ['inizio',1,null],['prima pagina',2,true,1,1],['in attesa',2],['due minuti',3],
    ['499 URL',3],['500 URL',4],['pausa',5,false]
  ]);
  assert.ok(!service.archive.paused().recovery);
  service.stop();
  assert.equal(service.archive.paused(),null);
});

test('interrompere una lettura elimina la copia automatica e conserva il rapporto precedente',async t => {
  const {service,events} = open();
  t.after(() => service.close());
  const {sample} = await service.initial();
  let saved = false;
  events.on('progress',data => {
    if (data.recovery?.done && !saved) {
      saved = Boolean(service.archive.paused()?.recovery);
      service.stop();
    }
  });
  const done = once(events,'finished');
  service.start({sites:[sample],limit:50});
  assert.equal((await done)[0].canceled,true);
  assert.ok(saved);
  assert.equal(service.archive.paused(),null);
  assert.equal(service.archive.history(sample).length,1);
});

test('il mancato salvataggio del rapporto mantiene il recupero utilizzabile',async t => {
  const {service,events} = open();
  t.after(() => service.close());
  const {sample} = await service.initial();
  const store = service.archive.save.bind(service.archive);
  service.archive.save = () => { throw Error('prova spazio'); };
  const failed = once(events,'finished');
  service.start({sites:[sample],limit:50});
  const [end] = await failed;
  assert.equal(end.completed,0);
  assert.equal(end.failures.length,1);
  assert.ok(end.paused?.recovery);
  service.archive.save = store;
  const done = once(events,'finished');
  service.resume();
  assert.equal((await done)[0].completed,1);
  assert.equal(service.archive.paused(),null);
});
