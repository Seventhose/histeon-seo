import test from 'node:test';
import { strict as assert } from 'node:assert';
import { once, EventEmitter } from 'node:events';
import { Archive } from '../motore/archivio.mjs';
import { Service, asCsv } from '../app/servizio.mjs';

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
