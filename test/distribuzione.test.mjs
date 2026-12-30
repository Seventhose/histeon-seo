import test from 'node:test';
import { strict as assert } from 'node:assert';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { assets } from '../carta/risorse.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));
const json = async name => JSON.parse(await readFile(join(root,name),'utf8'));
const run = promisify(execFile);

for (const name of ['rapporto','confronto']) test('il manuale collega il PNG di '+name+' senza metadati aggiuntivi',async () => {
  const png = await readFile(join(root,'docs/'+name+'.png'));
  assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),1440);
  assert.equal(png.readUInt32BE(20),1010);
  let end = 8;
  for (;end<png.length;) {
    const type = png.toString('ascii',end+4,end+8);
    assert.ok(['IHDR','IDAT','sRGB','pHYs','IEND'].includes(type),type);
    end += 12+png.readUInt32BE(end);
  }
  assert.equal(end,png.length);
  assert.ok((await readFile(join(root,'README.md'),'utf8')).includes('](docs/'+name+'.png)'));
});

test('nessun modulo o carattere della suite richiede una cartella di lavoro esterna',async () => {
  for (const [,file] of assets) assert.ok((await realpath(file)).startsWith(root));
  const pkg = await json('package.json');
  assert.equal(pkg.license,'GPL-3.0-or-later');
  assert.equal(pkg.private,true);
  assert.ok((await readFile(join(root,'app/index.html'),'utf8')).includes('>'+pkg.version+'<'));
  const lock = await json('package-lock.json');
  assert.equal(pkg.version,lock.version);
  assert.equal(lock.packages[''].version,pkg.version);
  assert.ok(pkg.scripts['test:storico']?.endsWith('node test/storico.mjs'));
  const guide = await readFile(join(root,'LEGGIMI.md'),'utf8');
  assert.ok(guide.includes('Histeon-SEO-'+pkg.version+'-prova-x86_64.AppImage'));
  assert.ok(guide.includes('Prova il confronto') && guide.includes('Esporta variazioni'));
  for (const field of ['dependencies','devDependencies']) {
    assert.deepEqual(lock.packages[''][field],pkg[field]);
    for (const [name,version] of Object.entries(pkg[field])) {
      assert.equal(lock.packages['node_modules/'+name].version,version);
    }
  }
  for (const [name,entry] of Object.entries(lock.packages)) {
    if (!name) continue;
    assert.equal(new URL(entry.resolved).origin,'https://registry.npmjs.org');
    assert.match(entry.integrity,/^sha512-/);
  }
  const {sitemapLocs} = await import('../motore/librerie.mjs');
  assert.deepEqual(sitemapLocs(Buffer.from('<loc>https://esempio.test/?p=1&amp;page=2</loc>'),new URL('https://esempio.test/mappa.xml')),
    ['https://esempio.test/?p=1&page=2']);
});

if (process.argv.includes('--pacchetti')) test('ZIP installabile e licenze comprese nel pacchetto',async () => {
  const zip = (await run(process.execPath,['scripts/plugin.mjs'],{cwd:root,timeout:30000})).stdout.trim();
  const names = (await run('unzip',['-Z1',zip])).stdout.trim().split('\n');
  assert.ok(names.includes('histeon-seo/LICENSE'));
  assert.ok(names.includes('histeon-seo/histeon-seo.php'));
  assert.ok(names.every(n => n.startsWith('histeon-seo/') && !n.includes('..')));
  assert.equal(new Set(names).size,names.length);
  for (const name of assets.keys()) assert.ok(names.includes('histeon-seo/assets/telaio/'+name));
  const text = (await run('unzip',['-p',zip,'histeon-seo/LICENSE'])).stdout;
  assert.equal(text,await readFile(join(root,'LICENSE'),'utf8'));
  const script = await readFile(join(root,'scripts/pacchetto.mjs'),'utf8');
  assert.ok(script.includes('HSEO_APPIMAGE_TOOL') && script.includes('HSEO_APPIMAGE_RUNTIME'));
});
