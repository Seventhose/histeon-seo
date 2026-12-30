import test from 'node:test';
import { strict as assert } from 'node:assert';
import { compare } from '../motore/archivio.mjs';
import { evaluate } from '../motore/controlli.mjs';

const site = 'https://stamperia.test/';
const url = site+'corsi/';
const html = (path,extra = {}) => ({url:path,kind:'html',status:200,sources:[],title:'Corsi',titleCount:1,
  description:'La stampa',descriptionCount:1,lang:'it',h1:'Corsi',h1Count:1,...extra});

function check(code,pages) {
  const previous = {site,pages:[],partial:false,issues:[{code,title:'Prova',items:[{url}]}]};
  const current = {site,pages,partial:false,issues:evaluate(pages,site,false)};
  const delta = compare(current,previous);
  return delta.resolved.length ? 'risolto' : delta.unknown.length ? 'incerto' : 'presente';
}

test('la versione con canonical valido non crea un duplicato, un canonical rotto resta da esaminare',() => {
  const alternative = html(url,{canonical:site,canonicalCount:1});
  const titles = page => evaluate([alternative,page],site,false).some(issue => issue.code === 'title-duplicate');
  assert.equal(titles(html(site)),false);
  assert.equal(titles(html(site,{canonical:'',canonicalCount:2})),true);
  assert.equal(titles(html(site,{canonical:'https://diverso.test/'})),true);
});

test('la scomparsa di un codice non conferma una correzione se i nuovi dati sono ambigui',() => {
  const examples = [
    ['canonical-broken',[html(url,{canonical:site,canonicalCount:2}),html(site)]],
    ['canonical-conflict',[html(url,{canonical:'',canonicalCount:0})]],
    ['title-missing',[html(url,{titleCount:2})]],
    ['description',[html(url,{descriptionCount:2})]],
    ['noindex',[html(url,{noindex:true,noindexFrom:['meta'],inMap:true})]],
    ['redirect',[{url,kind:'redirect',status:301,location:site+'tappa/',sources:[site]},
      {url:site+'tappa/',kind:'redirect',status:301,location:site,sources:[]},html(site)]]
  ];
  for (const [code,pages] of examples) {
    assert.equal(check(code,pages),'incerto',code);
    assert.equal(check(code,[html(url,{canonical:url,canonicalCount:1})]),'risolto',code);
  }
});

test('variazioni per URL, valori mancanti, direttive e cambi di stato senza falsi metadati perduti',async () => {
  const {variations} = await import('../motore/variazioni.mjs');
  const previous = {site,partial:false,pages:[
    html(site,{h1:'Il corso',lang:'it',canonical:site,canonicalCount:1,noindex:false,nofollow:false}),
    html(url),html(site+'prima/'),
    {url:site+'r/',kind:'redirect',status:301,location:site},
    {url:site+'stop/',kind:'blocked',status:null},
    html(site+'stabile/'),html(site+'multiplo/',{titleCount:2})
  ]};
  const current = {site,partial:true,pages:[
    html(url+'nuovo/'),html(site+'stabile/'),
    html(site,{title:'Corso estivo',description:'',descriptionCount:0,lang:'fr',canonical:url,canonicalCount:1,noindex:true,nofollow:true}),
    {url,kind:'http-error',status:404},
    {url:site+'r/',kind:'redirect',status:301,location:url},
    {url:site+'stop/',kind:'error',status:null},
    html(site+'multiplo/')
  ]};
  const list = variations(current,previous);
  assert.deepEqual(list.map(row => row.url),[url+'nuovo/',site,url,site+'r/',site+'stop/',site+'multiplo/',site+'prima/']);
  const lookup = (url,key) => list.find(row => row.url === url).fields.find(f => f.key === key);
  const keys = url => list.find(row => row.url === url).fields.map(f => f.key).sort();
  assert.deepEqual(keys(site),['canonical','description','h1','lang','robots','title']);
  assert.equal(lookup(site,'title').before,'Corsi');
  assert.equal(lookup(site,'title').after,'Corso estivo');
  assert.equal(lookup(site,'description').after,'Assente');
  assert.ok(lookup(site,'title').suggest);
  assert.ok(lookup(site,'description').suggest);
  assert.equal(lookup(site,'robots').after,'noindex, nofollow');
  assert.deepEqual(keys(url),['status']);
  assert.match(lookup(url,'status').after,/404/);
  assert.deepEqual(keys(site+'r/'),['location']);
  assert.equal(lookup(site+'r/','location').before,site);
  assert.deepEqual(keys(site+'stop/'),['status']);
  assert.deepEqual(keys(url+'nuovo/'),['first']);
  assert.deepEqual(keys(site+'prima/'),['unseen']);
  assert.doesNotMatch(JSON.stringify(list),/eliminat|cancellat|rimoss|risolt/i);
  assert.match(lookup(site+'multiplo/','title').before,/2/);
  assert.ok(!lookup(site+'multiplo/','title').suggest);
  assert.throws(() => variations(current,{...previous,site:'https://altro.test/'}),/sito/i);
  assert.deepEqual(variations(current,{...current,pages:[...current.pages].reverse()}),[]);
});

test('una bozza da una scansione precedente richiede un valore semplice, univoco e realmente diverso',async () => {
  const {variations} = await import('../motore/variazioni.mjs');
  function diff(before,after={}) {
    return variations({site,pages:[html(url,after)]},{site,pages:[html(url,before)]})[0]?.fields[0];
  }
  for (const title of ['<i>Nuovo</i>','', '%title%', 'Prova\naltra', '{{autore}}', '[prova]', 'a'.repeat(201)]) {
    assert.ok(!diff({title}).suggest);
  }
  assert.ok(!diff({description:'b'.repeat(501)}).suggest);
  assert.ok(!diff({title:'Prima'},{titleCount:2}).suggest);
  assert.ok(!diff({title:'Prima'},{status:403,kind:'http-error'}).suggest);
  assert.ok(!diff({descriptionCount:2}).suggest);
  assert.ok(diff({title:'Le novità del mese'}).suggest);
  assert.equal(diff({noindex:false,nofollow:false}),undefined);
  assert.equal(diff({canonical:'',canonicalCount:0},{canonical:'',canonicalCount:1}).after,'Vuoto');
  assert.equal(diff({title:'Assente'},{title:'',titleCount:0}).before,'Assente');
});
