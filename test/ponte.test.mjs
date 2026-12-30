import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createPublicKey, verify } from 'node:crypto';
import { deviceFor, makePacket, prepareChange, siteFor, administration } from '../fonti/wordpress.mjs';
import * as ponte from '../fonti/wordpress.mjs';

const site = 'https://giornale.test/';
const home = {url:site, home:true, kind:'html',status:200, title:'Il giornale'};
const article = {url:site+'guida/', kind:'html', status:200, description:'Prima', title:'Guida'};
const broken = {url:site+'vecchia/',kind:'http-error',status:404,sources:[article.url]};
const report = {site,pages:[home,article,broken],issues:[{code:'http-404',items:[{url:broken.url}]}]};

test('il gestore verificato è vincolato alla proposta e le risposte vecchie restano valide',() => {
  assert.deepEqual(ponte.providerInfo({}),{});
  assert.deepEqual(ponte.providerInfo({provider:'',fields:[]}),{provider:'',fields:[]});
  for (const provider of ['Slim SEO','Rank Math','Yoast SEO','Histeon SEO']) {
    const known = {provider,fields:['description']};
    assert.deepEqual(ponte.providerInfo(known),known);
    const input = {field:'description',url:article.url,after:'Testo più chiaro',provider};
    assert.equal(prepareChange(report,input).provider,provider);
    for (const bad of ['',null,'altro',[],true]) assert.throws(() => prepareChange(report,{...input,provider:bad}));
    for (const after of ['{{ post.title }}','[titolo]','%%title%%','%sitename%']) {
      assert.throws(() => prepareChange(report,{...input,after}));
    }
  }
  for (const info of [{provider:'<script>'},{provider:'',fields:['title']},{provider:'Yoast SEO',fields:['post_content']},
    {provider:'Rank Math',fields:['title','title']},{provider:'Slim SEO',fields:'title'}]) {
    assert.throws(() => ponte.providerInfo(info));
  }
});

test('identità temporanea, firma e destinazione vincolata al sito',async () => {
  const identity = await deviceFor(null,null);
  assert.equal(identity.temporary,true);
  const bytes = Buffer.from(identity.code.slice(6),'base64url');
  assert.equal(bytes.length,32);
  const key = createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:bytes.toString('base64url')},format:'jwk'});
  const data = makePacket(identity,site,'stato');
  assert.ok(verify(null,Buffer.from('HSEO1.' + data.packet),key,Buffer.from(data.signature,'base64url')));
  assert.equal(JSON.parse(Buffer.from(data.packet,'base64url')).site,site);
  assert.equal(administration(site, identity.code),site+'wp-admin/tools.php?page=histeon-seo#collega='+identity.code);
  assert.throws(() => siteFor({...report,site:'http://giornale.test/',pages:[]}));
  assert.throws(() => siteFor({...report,site:'https://officina.test/'}));
});

test('la modifica proviene da una pagina e da una destinazione del rapporto',() => {
  const link = {field:'link',url:article.url,old:broken.url,after:site};
  assert.equal(prepareChange(report,link).old,broken.url);
  assert.equal(prepareChange(report,{field:'description',url:article.url,after:'Testo più chiaro'}).observed,'Prima');
  for (const change of [{...link,after:'javascript:alert(1)'},{...link,url:site},
    {...link,after:'https://esterno.test/'},{...link,after:site+'assente/'},{...link,field:'post_content'},
    {field:'title',url:site,after:'<script>test</script>'},{field:'title',url:broken.url,after:'Titolo'}]) {
    assert.throws(() => prepareChange(report,change));
  }
});
