import test from 'node:test';
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { assets } from '../carta/risorse.mjs';

// Impronte dei file della release pubblica di Histeon 0.12.2.
const common = {
  'variabili.css':'92ddd64d9c514baed6e1a7025562e1a4fd1889fd633e3773139949d25d8034fa',
  'telaio.css':'3c20bdb381089c59505ebd602f0da73f832e5ef3689afcce2a0c00ce9bcf5816',
  'caratteri/LICENSE-bricolage-grotesque.txt':'923f4ddf0fd39f9b7794ab0df7332f3d95dc43e8ad7ec2289d6d9e8491177f51',
  'caratteri/LICENSE-inter.txt':'3b0a5fca3d17942cde889069889dedbbbd075e9b599968c82a95f4d944e9b345',
  'caratteri/bricolage-grotesque-latin-ext-wght-normal.woff2':'a64346ad14f795677589223b8f6466545391cd257cb2f054fc87c08eafe01b3b',
  'caratteri/bricolage-grotesque-latin-wght-normal.woff2':'183c5d98c55eca732194a0ed8ffa9c41621d573e6ffc95a0117953c9f981ced4',
  'caratteri/inter-latin-ext-wght-normal.woff2':'8bfb02595f5ea5b0869793008207c2b3cd9f8bebb4760c53f761c23c5d80b110',
  'caratteri/inter-latin-wght-normal.woff2':'7607354f1c7c3affaa83d5efbc70b35528d5f4a9d2976f5537c21a5ffc9caa90'
};

function lightness(hex) {
  const values = hex.slice(1).match(/../g).map(x => parseInt(x,16)/255)
    .map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4);
  return values.reduce((n,x,i) => n+x*[.2126,.7152,.0722][i],0);
}

test('la suite fornisce i componenti, i due caratteri e le licenze',async () => {
  for (const name of ['variabili.css','telaio.css', 'caratteri/LICENSE-bricolage-grotesque.txt','caratteri/LICENSE-inter.txt',
    ...['inter','bricolage-grotesque'].flatMap(face => ['latin','latin-ext'].map(subset => 'caratteri/'+face+'-'+subset+'-wght-normal.woff2'))]) {
    assert.equal(createHash('sha256').update(await readFile(assets.get(name))).digest('hex'),common[name],name);
  }
});

test('cedro è distinto dai colori degli altri moduli e leggibile su carta, pannello e tinta',async () => {
  const css = await readFile(assets.get('seo.css'),'utf8');
  const icon = await readFile(assets.get('segno-seo.svg'),'utf8');
  const base = await readFile(assets.get('variabili.css'),'utf8');
  const token = name => css.match(new RegExp('--xb-filo'+name+':\\s*(#[0-9a-f]{6})'))[1];
  const high = token('');
  const dark = token('-scuro');
  const tint = token('-tinta');
  const ratio = (a,b) => (lightness(a)+.05)/(lightness(b)+.05);
  assert.ok(!base.toLowerCase().includes(high));
  for (const bg of ['#fbf9f5','#ffffff',tint]) assert.ok(ratio(bg,dark)>=4.5);
  assert.ok(ratio(high,'#171a33')>=4.5);
  assert.ok(icon.includes(high) && icon.includes('M16 12V52M48 12V52') && icon.includes('#171a33'));
});
