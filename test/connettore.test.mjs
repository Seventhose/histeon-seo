import test from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtemp, stat, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { scan } from '../motore/scansione.mjs';
import { readSample, sampleSite } from '../motore/campione.mjs';
import { Sessions, preview } from '../connettore/sessioni.mjs';
import { profiles } from '../connettore/profili.mjs';

const report = await scan(sampleSite,{read:readSample});
const opts = {task:'plan',client:'claude',mode:'mcp'};
const entry = {codice:'http-404',motivo:'Il link non si apre.',azione:'Aggiorna i due riferimenti.',verifica:'Prova di nuovo il link.'};
const script = 'connettore/histeon-seo-connector.mjs';
const request = (id,method,params = {}) => ({jsonrpc:'2.0',id,method,params});
const init = request(1,'initialize',{protocolVersion:'2025-11-25',clientInfo:{name:'prova',version:'1'},capabilities:{}});
const call = (id,name,args) => request(id,'tools/call',{name,arguments:args});

async function session(t) {
  const xdg = await mkdtemp(join(tmpdir(),'hseo-c-'));
  const dir = join(xdg,'histeon-seo');
  const events = [];
  const host = new Sessions(dir,state => events.push(state));
  t.after(() => host.close());
  const run = async (command,...messages) => {
    const child = spawn(process.execPath,[script,command],{env:{XDG_DATA_HOME:xdg,PATH:'/usr/bin:/bin'},timeout:7000});
    const done = once(child,'close');
    let log = '', out = '';
    child.stderr.setEncoding('utf8').on('data',s => log+=s);
    child.stdout.setEncoding('utf8').on('data',s => out+=s);
    child.stdin.end(messages.map(m => typeof m === 'string' ? m : JSON.stringify(m)).join('\n')+'\n');
    const [exit] = await done;
    assert.ok(!log.includes('hseo-c-'));
    const lines = out.trim() ? out.trim().split('\n').map(s => JSON.parse(s)) : [];
    return {exit,log,lines};
  };
  return {host,dir,run,events};
}

test('Istruzioni copiabili per tutti i client, senza installazioni',() => {
  const file = "/un percorso/dell'utente/connettore.mjs";
  const list = profiles(file);
  assert.deepEqual(list.map(i=>i.id),['claude','codex','chatgpt','agy','gemini','minimax','other']);
  for (const p of list) {
    assert.ok(p.config.includes('mcp'));
    assert.ok(!/https?:\/\/|npx|npm install/.test(p.config));
    if (p.config.startsWith('{')) {
      assert.deepEqual(JSON.parse(p.config).mcpServers['histeon-seo'].args,[file,'mcp']);
    } else assert.ok(p.config.includes('percorso/'));
  }
  assert.throws(() => profiles('/tmp/x\nsecondo comando'));
});

test('Il piano espone regole e conteggi, senza dominio, prove, catalogo o identificativi locali',() => {
  const data = preview(report,opts);
  assert.equal(data.interventi.find(g => g.codice === 'http-404').numero,1);
  assert.equal(data.interventi.length,6);
  assert.equal(data.parziale,false);
  assert.ok(!JSON.stringify(data).includes(report.id));
  assert.doesNotMatch(JSON.stringify(data),/officina|iscrizioni|https?:|laboratorio|rilegatura|pressa/i);
  assert.throws(() => preview(report,{...opts,task:'exec'}));
  assert.throws(() => preview(report,{...opts,client:'inesistente'}));
  assert.throws(() => preview(report,{...opts,mode:'remote'}));
  assert.throws(() => preview({...report,issues:[]},opts),/intervent/i);
});

test('MCP legacy e attuale, nessuna lettura senza riferimento e nessuna operazione WordPress', async t => {
  const {run,host,dir,events} = await session(t);
  const state = await host.start(report,opts);
  assert.equal(state.phase,'waiting');
  assert.match(state.text,/hseo_rapporto/);
  const richiesta = state.request;
  const folder = join(dir,'modelli');
  assert.equal((await stat(folder)).mode & 0o777,0o700);
  const file = join(folder,(await readdir(folder))[0]);
  assert.ok((await stat(file)).isSocket());
  assert.equal((await stat(file)).mode & 0o777,0o600);
  const version = 'io.modelcontextprotocol/protocolVersion';
  const result = await run('mcp',init,{jsonrpc:'2.0',method:'notifications/initialized'},
    request(2,'tools/list'),call(3,'hseo_rapporto',{}),call(4,'hseo_rapporto',{richiesta}),
    call(5,'hseo_applica',{richiesta}),call(6,'hseo_consegna',{richiesta,piano:[entry]}),
    call(7,'hseo_rapporto',{richiesta}),request(8,'server/discover',{_meta:{[version]:'2026-07-28'}}),
    request(9,'tools/list',{_meta:{[version]:'2099-01-01'}}));
  assert.equal(result.exit,0);
  assert.equal(result.log,'');
  const [hello,list,missing,read,unknown,reply,again,discovery,unsupported] = result.lines;
  assert.equal(hello.result.protocolVersion,init.params.protocolVersion);
  assert.deepEqual(list.result.tools.map(tool => tool.name),['hseo_rapporto','hseo_consegna']);
  assert.ok(missing.result?.isError || missing.error);
  assert.deepEqual(JSON.parse(read.result.content[0].text).dati,preview(report,opts));
  assert.ok(unknown.error || unknown.result?.isError);
  assert.ok(!reply.result.isError);
  assert.equal(again.result.isError,true);
  assert.ok(discovery.result.supportedVersions.includes('2026-07-28'));
  assert.equal(unsupported.error.code,-32022);
  assert.equal(events.at(-1).phase,'received');
  assert.equal(host.current().phase,'received');
  assert.throws(() => host.take('altro',richiesta));
  assert.deepEqual(host.take(report.id,richiesta).piano,[entry]);
  assert.equal(host.current(),null);
  assert.throws(() => host.take(report.id,richiesta));
});

test('MCP rifiuta input non valido o eccessivo e continua senza stamparlo',async t => {
  const {run} = await session(t);
  const {lines,log} = await run('mcp','{','v'.repeat(100000),init,request(4,'ping'),request(5,'inesistente'));
  assert.equal(log,'');
  assert.ok(lines[0].error && lines[1].error);
  assert.equal(lines[2].id,1);
  assert.equal(lines[3].id,4);
  assert.equal(lines[4].error.code,-32601);
});

test('Da terminale si legge solo la richiesta autorizzata. La prima consegna chiude l’accesso',async t => {
  const {run,host} = await session(t);
  const {request:richiesta} = await host.start(report,opts);
  assert.notEqual((await run('leggi',{richiesta:'../../cartella'})).exit,0);
  assert.notEqual((await run('leggi',{richiesta,altro:true})).exit,0);
  const {lines} = await run('leggi',{richiesta});
  assert.equal(lines[0].richiesta,richiesta);
  assert.notEqual((await run('consegna',{richiesta,piano:[]})).exit,0);
  const results = await Promise.all([0,1].map(() => run('consegna',{richiesta,piano:[entry]})));
  assert.equal(results.filter(i=>i.exit===0).length,1);
  assert.notEqual((await run('leggi',{richiesta})).exit,0);
});

test('Chat semplice, nessun socket, revoca, doppioni, dati contraddittori e selezione delle priorità',async t => {
  const {host,dir} = await session(t);
  const cfg = {...opts,mode:'chat',client:'chatgpt'};
  const {request:richiesta,text} = await host.start(report,cfg);
  assert.ok(text.includes(richiesta) && text.includes('http-404') && text.includes('JSON'));
  assert.ok(!text.includes('officina.test'));
  assert.deepEqual(await readdir(join(dir,'modelli')).catch(()=>[]),[]);
  assert.throws(() => host.import('x'.repeat(65000)));
  assert.throws(() => host.import('[]'));
  assert.throws(() => host.import(JSON.stringify({richiesta:'altra',piano:[entry]})));
  for (const piano of [[],[entry,entry],[{...entry,codice:'falso'}],[{...entry,codice:'alt'}],
    [{...entry,motivo:'<b>Inaffidabile</b>'}],[{...entry,verifica:12}],[{...entry,comando:'scrivi'}]]) {
    assert.throws(() => host.import(JSON.stringify({richiesta,piano})));
  }
  assert.throws(() => host.import(JSON.stringify({richiesta,piano:[entry],applica:true})));
  assert.equal(host.current().phase,'waiting');
  host.import('~~~json\n'+JSON.stringify({richiesta,piano:[entry]})+'\n~~~');
  assert.equal(host.current().phase,'received');
  assert.throws(() => host.import(JSON.stringify({richiesta,piano:[entry]})));
  host.revoke(richiesta);
  assert.equal(host.current(),null);
});

test('Titolo e descrizione di una sola pagina, nessuna destinazione in mano al client',async t => {
  const {host,run} = await session(t);
  const url = sampleSite+'corsi/stampa/';
  const cfg = {...opts,task:'description',url,brief:'Per i corsisti'};
  const data = preview(report,cfg);
  assert.equal(data.titolo,'Stampa a mano');
  assert.doesNotMatch(JSON.stringify(data),/officina|iscrizioni|https?:|laboratorio|rilegatura/i);
  assert.throws(() => preview(report,{...cfg,url:sampleSite+'iscrizioni/'}));
  assert.throws(() => preview(report,{...cfg,url:'https://altro.test/'}));
  const {request:richiesta} = await host.start(report,cfg);
  for (const bozza of ['','<b>scrittura</b>','Troppo '.repeat(100),'Spezza\nil testo',42]) {
    assert.notEqual((await run('consegna',{richiesta,bozza})).exit,0);
  }
  const bozza = 'Scopri la stampa a mano al corso per principianti.';
  assert.notEqual((await run('consegna',{richiesta,bozza,url:sampleSite})).exit,0);
  assert.equal((await run('consegna',{richiesta,bozza})).exit,0);
  const draft = host.take(report.id,richiesta);
  assert.equal(draft.bozza,bozza);
  assert.equal(draft.url,url);
  assert.equal(draft.task,'description');
  const other = await host.start(report,{...cfg,task:'title',mode:'chat'});
  assert.throws(() => host.import(JSON.stringify({richiesta:other.request,bozza:'Stampa a mano'})));
  assert.throws(() => host.import(JSON.stringify({richiesta:other.request,bozza:'a'.repeat(201)})));
});

test('Revoca e scadenza escludono una risposta in ritardo. Nessuna sovrascrittura implicita',async t => {
  const {host,run,dir} = await session(t);
  const {request:richiesta} = await host.start(report,opts);
  await assert.rejects(() => host.start(report,opts));
  host.revoke(richiesta);
  assert.notEqual((await run('leggi',{richiesta})).exit,0);
  const newer = await host.start(report,opts);
  assert.notEqual(newer.request,richiesta);
  assert.throws(() => host.revoke(richiesta));
  host.close();
  assert.notEqual((await run('leggi',{richiesta:newer.request})).exit,0);
  const brief = new Sessions(dir,()=>{},100);
  await brief.start(report,opts);
  await wait(160);
  assert.equal(brief.current(),null);
  brief.close();
  const open = await mkdtemp(join(tmpdir(),'hseo-mode-'));
  await mkdir(join(open,'modelli'),{mode:0o755});
  const unsafe = new Sessions(open,()=>{});
  await assert.rejects(() => unsafe.start(report,opts));
  unsafe.close();
});
