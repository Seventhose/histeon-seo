import test from 'node:test';
import { strict as assert } from 'node:assert';
import { routes } from '../motore/percorsi.mjs';

const site = 'https://officina.test/it/';
const page = (path,parents=[],extra={}) => ({
  url:site+path,kind:'html',status:200,sources:parents.map(x=>site+x),...extra
});
const redirect = (path,to,parents=[]) => page(path,parents,{kind:'redirect',status:301,location:site+to});

test('la mappa parte dall’indirizzo scelto e tratta i redirect come passaggi senza clic',() => {
  const pages = [redirect('','inizio'),page('inizio',[],{home:true}),page('destinazione',['lungo','ponte']),
    page('lungo',['prima']),page('prima',['inizio']),redirect('vecchia','nuova',['inizio']),
    redirect('nuova','ponte'),page('ponte',[],{fromRedirect:true}),
    page('mappa',[],{inMap:true,canonical:site+'inizio'}),page('non-collegata',['mappa'],{inWordPress:true}),
    page('errore',['inizio'],{kind:'http-error',status:404}),page('da-errore',['errore']),
    page('errore2',[],{kind:'blocked',status:null}),redirect('ciclo','ciclo-2',['ponte']),redirect('ciclo-2','ciclo')];
  const original = JSON.stringify(pages);
  const links = routes({pages,site});
  assert.equal(links.distance(site+'inizio'),0);
  assert.equal(links.distance(site+'ponte'),1);
  assert.equal(links.distance(site+'destinazione'),2);
  assert.equal(links.distance(site+'errore'),1);
  assert.equal(links.distance(site+'ciclo-2'),2);
  for (const key of ['mappa','non-collegata','da-errore','errore2','assente']) {
    assert.equal(links.distance(site+key),null);
    assert.deepEqual(links.path(site+key),[]);
  }
  assert.deepEqual(links.path(site+'destinazione'),['','inizio','vecchia','nuova','ponte','destinazione'].map(x=>site+x));
  assert.equal(links.counts.reduce((sum,n)=>sum+n,0),pages.length);
  assert.deepEqual(links.counts,[2,5,4,0,0,4]);
  assert.equal(links.limited,false);
  assert.equal(JSON.stringify(pages),original);
});

test('link in ritardo, percorsi minimi, pagina iniziale mancante e osservazioni parziali',() => {
  const pages = [page(''),page('uno',['']),page('due',['uno']),page('tre',['due','']),page('x',['y']),page('y',['x'])];
  for (const order of [pages,[...pages].reverse()]) {
    const links = routes({pages:order,site,partial:true});
    assert.equal(links.limited,true);
    assert.equal(links.distance(site+'tre'),1);
    assert.equal(links.distance(site+'x'),null);
    assert.deepEqual(links.counts,[1,2,1,0,0,2]);
  }
  assert.equal(routes({site:site+'altro',pages}).distance(site),null);
  const cut = routes({site,pages:[page(''),page('uno',[''],{moreSources:true})]});
  assert.equal(cut.limited,true);
  assert.equal(cut.distance(site+'uno'),1);
});

test('la profondità di 20.000 URL non dipende dal limite dello stack',() => {
  const pages = Array.from({length:20000},(_,i)=>page(i || '',i ? [i-1 || ''] : []));
  const links = routes({site,pages});
  assert.equal(links.distance(site+'19999'),19999);
  assert.deepEqual(links.counts,[1,1,1,1,19996,0]);
  assert.equal(links.path(site+'19999').length,20000);
  assert.deepEqual(links.path(site+'19999',19996,2),[site+'19996',site+'19997']);
});
