import test from 'node:test';
import { strict as assert } from 'node:assert';
import { once, EventEmitter } from 'node:events';
import { Archive } from '../motore/archivio.mjs';
import { Service, asCsv } from '../app/servizio.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('i rapporti della finestra mantengono cronologia, stato e confronto dopo scritture da altre connessioni',async t => {
  const file = join(mkdtempSync(join(tmpdir(),'hseo-confronti-')),'prova.sqlite');
  const archive = new Archive(file);
  const other = new Archive(file);
  t.after(() => { other.close(); archive.close(); });
  const service = new Service(archive,()=>{});
  const {sample} = await service.initial();
  const old = archive.read(archive.latest()[0].id);
  const current = {...old,id:'secondo',finished:'2100-01-01T10:00:00Z',advice:{status:'pending'}};
  archive.save(current);
  const view = () => {
    const {reportText,deltaText,stopped,checks,history} = service.presentation(sample);
    assert.equal(typeof reportText,'string');
    const report = JSON.parse(reportText);
    if (stopped) report.advice = {status:'stopped'};
    return {report,delta:JSON.parse(deltaText),checks,history};
  };
  const first = view();
  assert.deepEqual(first,service.view(sample));
  assert.equal(first.report.advice.status,'stopped');
  assert.equal(first.delta.added.length,0);
  first.report.pages.length = 0;
  assert.ok(view().report.pages.length > 0);
  service.pending.push(current.id);
  assert.equal(view().report.advice.status,'pending');
  other.save({...old,issues:[]});
  assert.ok(view().delta.added.length > 0);
  archive.save({...current,issues:[],advice:{status:'off'}});
  assert.equal(view().delta.added.length,0);
  assert.equal(view().report.advice.status,'off');
  archive.recordChange(current.id,{id:'prova',sent:'ora',change:{field:'title'}});
  assert.equal(view().checks.length,1);
  assert.equal(service.presentation(sample,old.id).deltaText,null);
  assert.equal(service.presentation('https://diverso.test/',current.id).reportText,null);
});

test('il CSV mantiene righe e virgolette senza trasformare le prove in formule',() => {
  const site = 'https://giornale.test/';
  const output = asCsv({
    site, finished:'2026-12-30', partial:true, pages:[{url:site,sources:[site+'indice/']}],
    issues:[{title:'Riscontro', priority:'Verifica',items:[{url:site,detail:'  =2+2\n"esempio"; altro'}]}]
  });
  assert.equal(output.split('\r\n').length,3);
  assert.ok(output.includes('Parziale'));
  assert.ok(output.includes('indice/'));
  assert.ok(output.includes('"\u0027  =2+2 ""esempio""; altro"'));
});

test('la coda rifiuta input fuori perimetro e conserva soltanto le scansioni concluse',async t => {
  const events = new EventEmitter();
  const service = new Service(new Archive(':memory:'),(...args) => events.emit(...args));
  t.after(() => service.close());
  const {sample} = await service.initial();
  for (const request of [{sites:[],limit:3}, {sites:[sample],limit:20001},{sites:[sample,'file:///tmp/'],limit:20}]) {
    assert.throws(() => service.start(request));
  }
  assert.equal(service.current,null);
  const completed = once(events,'finished');
  service.start({sites:[sample,sample],limit:50,useModel:false});
  assert.throws(() => service.start({sites:[sample],limit:50}));
  const [end] = await completed;
  assert.equal(end.completed,1);
  assert.deepEqual(end.failures,[]);
  assert.equal(service.view(sample).history.length,2);
  assert.equal(service.view(sample).report.advice.status,'off');
  assert.equal(service.view('https://diverso.test/',service.view(sample).report.id).report,null);
  const stopped = once(events,'finished');
  events.once('progress',() => service.current.abort());
  service.start({sites:[sample],limit:50,useModel:true});
  assert.equal((await stopped)[0].canceled,true);
  assert.equal(service.view(sample).history.length,2);
});
