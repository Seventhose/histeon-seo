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
