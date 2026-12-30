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

test('un rapporto già aperto non trasferisce il corpo o il confronto finché restano validi',async t => {
  const file = join(mkdtempSync(join(tmpdir(),'hseo-confronti-')),'prova.sqlite');
  const db = new Archive(file);
  const writer = new Archive(file);
  t.after(() => { writer.close(); db.close(); });
  const service = new Service(db,()=>{});
  const {sample} = await service.initial();
  const old = db.read(db.latest()[0].id);
  const report = {...old,id:'secondo',finished:'2100-01-01T10:00:00Z',advice:{status:'pending'}};
  db.save(report);
  const first = service.presentation(sample);
  assert.equal(first.ticket.id,report.id);
  assert.equal(first.ticket.against,old.id);
  assert.ok(first.stopped);
  const text = db.text.bind(db);
  let reads = 0;
  db.text = id => { reads++; return text(id); };
  const again = () => service.presentation(sample,report.id,{known:first.ticket});
  assert.equal(again().reuse,true);
  assert.equal(again().reportText,null);
  assert.equal(again().deltaText,null);
  assert.equal(reads,0);
  assert.equal(service.presentation(sample,old.id,{known:first.ticket}).reuse,false);
  assert.equal(service.presentation('https://esterno.test/',report.id,{known:first.ticket}).ticket,null);
  for (const change of [{site:'https://altro.test/'},{revision:'0/0'},{against:null},{id:'altro'}]) {
    const data = service.presentation(sample,report.id,{known:{...first.ticket,...change}});
    assert.equal(data.reuse,false);
    assert.ok(data.reportText && data.deltaText);
  }
  service.pending.push(report.id);
  assert.equal(again().stopped,false);
  assert.ok(again().reportText);
  service.pending.length = 0;
  assert.ok(again().reuse);
  writer.save({...old,issues:[]});
  const changed = again();
  assert.ok(!changed.reuse && JSON.parse(changed.deltaText).added.length);
  const local = () => service.presentation(sample,report.id,{known:changed.ticket});
  assert.equal(local().reuse,true);
  db.recordChange(report.id,{id:'verifica',sent:'ora',change:{field:'title'}});
  assert.equal(local().reuse,false);
  assert.equal(local().checks.length,1);
});

test('scelta del riferimento limitata alle scansioni precedenti dello stesso sito, anche a parità di data',async t => {
  const db = new Archive(':memory:');
  const service = new Service(db,()=>{});
  t.after(() => service.close());
  const {sample} = await service.initial();
  const old = db.read(db.latest()[0].id);
  const title = old.pages[0].title;
  const second = structuredClone(old);
  second.id = 'secondo';
  second.pages[0].title = 'Nuovo titolo';
  second.issues = [];
  db.save(second);
  db.save({...second,id:'terzo'});
  db.save({...old,id:'altro',site:'https://altro.test/'});
  const first = service.presentation(sample,'terzo');
  const chosen = service.presentation(sample,'terzo',{against:old.id,known:first.ticket});
  assert.equal(first.ticket.against,'secondo');
  assert.equal(chosen.ticket.against,old.id);
  assert.equal(chosen.reuse,false);
  const delta = JSON.parse(chosen.deltaText);
  assert.ok(delta.resolved.length + delta.unknown.length > 0);
  assert.equal(delta.variations.length,1);
  assert.equal(delta.variations[0].fields[0].before,title);
  assert.equal(delta.variations[0].fields[0].after,'Nuovo titolo');
  assert.ok(service.presentation(sample,'terzo',{against:old.id,known:chosen.ticket}).reuse);
  const again = service.presentation(sample,'terzo',{known:chosen.ticket});
  assert.deepEqual(JSON.parse(again.deltaText).variations,[]);
  assert.equal(again.reuse,false);
  for (const against of ['secondo','terzo','altro','inventato','',{}]) {
    assert.throws(() => service.presentation(sample,'secondo',{against}),/riferimento/i);
  }
  assert.throws(() => service.presentation(sample,'inventato',{against:old.id}),/riferimento/i);
  const changed = structuredClone(old);
  changed.pages[0].title='Correzione esterna';
  db.save(changed);
  const updated = service.presentation(sample,'terzo',{against:old.id,known:chosen.ticket});
  assert.ok(!updated.reuse);
  assert.equal(JSON.parse(updated.deltaText).variations[0].fields[0].before,'Correzione esterna');
});

test('le variazioni esportate seguono il campo e le righe della coppia confermata',async t => {
  const db = new Archive(':memory:');
  const service = new Service(db,()=>{});
  t.after(() => service.close());
  const {sample} = await service.initial();
  const first = db.read(db.latest()[0].id);
  const recent = structuredClone(first);
  recent.id = 'ultimo';
  recent.finished = '2099-01-02T10:00:00Z';
  recent.pages[0].title = 'Nuova testata';
  recent.pages[0].description = '=1+2';
  recent.pages[1].title = 'Seconda pagina';
  recent.partial = true;
  db.save(recent);
  db.save({...first,site:'https://altro.test/',id:'altro'});
  const data = service.presentation(sample,recent.id);
  const filter = {against:first.id,revision:data.ticket.revision,field:'description',rows:[0]};
  const csv = config => [...service.exportData(recent.id,config).content].join('');
  const text = csv(filter);
  assert.match(text,/Prima.*Ora/);
  assert.ok(text.includes(first.pages[0].description) && text.includes('"\u0027=1+2"'));
  assert.ok(text.includes(first.finished) && text.includes(recent.finished));
  assert.ok(text.includes('Parziale'));
  assert.equal(text.trim().split('\r\n').length,2);
  assert.doesNotMatch(text,/Nuova testata|Seconda pagina/);
  assert.equal(csv({...filter,field:'',rows:[0,1]}).trim().split('\r\n').length,4);
  for (const changes of [{against:'altro'},{against:recent.id},{against:'inesistente'},
    {rows:[]},{rows:[1]},{rows:[0,0]},{rows:[1,0],field:''},{rows:[0.5]},{rows:[-1]},
    {rows:[2]},{rows:['0']},{rows:'0'},{field:'inventato'},{field:null},{revision:'non valida'}]) {
    assert.throws(() => csv({...filter,...changes}));
  }
  db.save({...first,issues:[]});
  assert.throws(() => csv(filter),/confronto/i);
  assert.equal(csv(undefined),asCsv(recent));
});

test('la scrittura a blocchi mantiene righe intere, caratteri e protezione delle formule',async () => {
  const {issueCsv} = await import('../app/servizio.mjs');
  const site = 'https://stampa.test/';
  const items = Array.from({length:4000},(_,i) => ({url:site+i,detail:'é；"'+i+'"\n😃'}));
  const report = {site,pages:[],finished:'2026-12-30',issues:[
    {priority:'Alta',title:'Un titolo',action:'  +1',check:'\t@voce',items}
  ]};
  const blocks = [...issueCsv(report)];
  assert.ok(blocks.length > 3 && blocks.every(chunk => chunk.length <= 70000 && chunk.endsWith('\r\n')));
  const csv = blocks.join('');
  assert.ok(csv.startsWith('\uFEFF"Sito";"Data"'));
  assert.equal(csv.split('\r\n').length,items.length+2);
  assert.ok(csv.includes('"é；""3999"" 😃";"";"\u0027  +1";"\u0027\t@voce"'));
  assert.equal(csv,asCsv(report));
});

test('la finestra riceve solo gli intervalli nuovi e riusa il rapporto al cambio di riferimento',async t => {
  const db = new Archive(':memory:');
  const service = new Service(db,()=>{});
  t.after(() => service.close());
  const {sample} = await service.initial();
  const old = db.read(db.latest()[0].id);
  const items = old.pages.map(({url},i) => ({url,detail:'Riscontro esteso '+i}));
  const group = {code:'title-missing',title:'Titolo mancante',items};
  db.save({...old,id:'altro',issues:[{...group,items:[items[0],items[5],items[2],items.at(-1)]}]});
  db.save({...old,id:'ultimo',issues:[group,{...group,code:'description',title:'Descrizione'}]});
  const plain = service.presentation(sample);
  const full = JSON.parse(plain.deltaText);
  const current = service.presentation(sample,'ultimo',{compact:true});
  const compact = JSON.parse(current.deltaText);
  assert.deepEqual(compact.addedRanges,[[0,1,2],[0,3,5],[0,6,items.length-1],[1,0,items.length]]);
  assert.ok(!current.deltaText.includes('Riscontro esteso'));
  const all = JSON.parse(current.reportText);
  const rows = compact.addedRanges.flatMap(([n,from,to]) => {
    const {title,code,items} = all.issues[n];
    return items.slice(from,to).map(item => ({title,code,...item}));
  });
  assert.deepEqual(rows,full.added);
  assert.deepEqual(service.view(sample).delta,full);
  const pick = {compact:true,known:current.ticket,against:old.id};
  const reference = service.presentation(sample,'ultimo',pick);
  assert.equal(reference.reuse,false);
  assert.equal(reference.reuseReport,true);
  assert.equal(reference.reportText,null);
  assert.ok(reference.deltaText);
  assert.equal(reference.ticket.against,old.id);
  assert.ok(service.presentation(sample,'ultimo',{...pick,known:reference.ticket}).reuse);
  assert.ok(service.presentation(sample,'altro',pick).reportText);
  db.save({...old,issues:[]});
  assert.ok(service.presentation(sample,'ultimo',pick).reportText);
});

test('il confronto di prova simula tre interventi sul solo campione locale',async t => {
  const events = new EventEmitter();
  const service = new Service(new Archive(':memory:'),(...args) => events.emit(...args));
  t.after(() => service.close());
  const {sample} = await service.initial();
  const initial = service.view(sample).report;
  const request = {simulate:true,sites:[sample],limit:1,useModel:true,wordpress:true};
  const foreign = 'https://altro.test/';
  for (const sites of [[foreign],[sample,foreign],[sample+'corsi/']]) {
    assert.throws(() => service.start({...request,sites}),/esempio/);
  }
  async function run(options) {
    const finished = once(events,'finished');
    service.start(options);
    const [result] = await finished;
    assert.equal(result.completed,1);
    assert.deepEqual(result.failures,[]);
    return service.view(sample);
  }
  const {report,delta,history} = await run(request);
  assert.equal(report.advice.status,'off');
  assert.equal(report.partial,false);
  assert.equal(report.simulated,true);
  assert.equal(history.length,2);
  assert.deepEqual(service.view(sample,initial.id).report,initial);
  assert.deepEqual(delta.variations.map(row => row.url).sort(),['corsi/base/','corsi/stampa/','iscrizioni/'].map(path => sample+path));
  assert.equal(delta.added.length,0);
  assert.ok(delta.resolved.some(row => row.code === 'http-404'));
  assert.ok(delta.resolved.some(row => row.code === 'title-duplicate'));
  assert.ok(delta.resolved.some(row => row.code === 'description'));
  const restored = await run({sites:[sample],limit:50});
  assert.deepEqual(restored.report.issues,initial.issues);
  assert.ok(!restored.report.simulated);
});
