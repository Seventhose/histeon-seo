import test from 'node:test';
import { strict as assert } from 'node:assert';
import { gzipSync } from 'node:zlib';
import { verifyChange } from '../fonti/verifica.mjs';

const site = 'https://laboratorio.test/';
const url = site+'stampa/';
const old = site+'corso/';
const after = site+'corso-nuovo/';
const page = url => ({url,kind:'html',status:200,title:'Prima',sources:[]});
const report = {site,pages:[{...page(site),home:true},page(url),page(after),{url:old,kind:'http-error',status:404,sources:[url]}]};
const link = {field:'link',url,old,after};
const pageOk = '<html><title>Arrivo</title><h1>Pagina</h1></html>';

async function check(change,html,options = {}) {
  const calls = [];
  const read = async url => {
    calls.push(url.href);
    const robots = url.pathname === '/robots.txt';
    const target = url.href === after;
    const type = robots ? 'text/plain' : target && options.type || 'text/html';
    const content = robots ? 'User-agent: *\nSitemap: /niente.xml\n' + (options.rules || '') : target ? pageOk : html;
    const status = (robots ? options.start : target ? options.end : options.source) ?? 200;
    return {status,body:gzipSync(content),headers:{'content-type':type,'content-encoding':'gzip','set-cookie':'escluso-dal-risultato'}};
  };
  const result = await verifyChange(report,change,{read});
  assert.ok(Number.isFinite(Date.parse(result.checked)));
  assert.doesNotMatch(JSON.stringify(result),/escluso-dal-risultato|<!--|<h1>|niente.xml/);
  assert.ok(result.message?.length > 8);
  return {...result,calls};
}

test('link verificato soltanto quando il precedente è assente, il nuovo presente e la destinazione restituisce HTML 200',async () => {
  const fixed = '<html><base href="/corso-nuovo/"><h1>Stampa</h1><a href="./#programma">Iscrizioni</a></html>';
  const before = '<html><a href="../corso/">Lezioni</a></html>';
  const correct = await check(link,fixed);
  assert.equal(correct.state,'match');
  assert.deepEqual(correct.calls,[site+'robots.txt',url,after]);
  for (const body of [before, before+fixed, pageOk]) {
    const unchanged = await check(link,body);
    assert.equal(unchanged.state,'different');
    assert.deepEqual(unchanged.calls,[site+'robots.txt',url]);
  }
  for (const options of [{type:'application/pdf'},{end:302},{end:404},{end:429},{end:500},{source:403},{source:301}]) {
    assert.notEqual((await check(link,fixed,options)).state,'match');
  }
  const blocked = await check(link,fixed,{rules:'Disallow: /corso-nuovo/'});
  assert.equal(blocked.state,'unknown');
  assert.deepEqual(blocked.calls,[site+'robots.txt',url]);
  const limited = await check(link,fixed,{start:429});
  assert.equal(limited.state,'unknown');
  assert.deepEqual(limited.calls,[site+'robots.txt']);
  const script = await check(link,'<html><body><script src="/avvio.js"></script></body></html>');
  assert.equal(script.state,'unknown');
});

test('controllo puntuale del titolo e della descrizione, nessuna certezza in caso di conflitto',async () => {
  for (const field of ['title','description']) {
    const change = {field,url,after:'Carta & inchiostro'};
    const tag = field === 'title' ? '<title>Carta &amp; inchiostro</title>' :
      '<meta name="description" content="Carta   &amp; inchiostro">';
    const out = await check(change,'<html>'+tag+'</html>');
    assert.equal(out.state,'match');
    assert.deepEqual(out.calls,[site+'robots.txt',url]);
    assert.equal((await check(change,pageOk)).state,'different');
    assert.equal((await check(change,tag+tag)).state,'unknown');
    assert.equal((await check(change,pageOk,{rules:'Disallow: /stampa/'})).state,'unknown');
  }
});

test('una proposta estranea al rapporto non genera richieste',async () => {
  let calls = 0;
  for (const change of [{...link,after:'https://esterno.test/'},{...link,url:site+'wp-admin/'},{...link,old:after},{...link,field:'post_status'}]) {
    await assert.rejects(verifyChange(report,change,{read:() => {calls++;throw new Error();}}));
  }
  assert.equal(calls,0);
});
