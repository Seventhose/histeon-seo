import { strict as assert } from 'node:assert';
import { mkdtemp,readFile } from 'node:fs/promises';
import { homedir,tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Archive } from '../motore/archivio.mjs';
import { sample,path,beforeTemplateChange } from './volume-dati.mjs';

const modules = fileURLToPath(new URL('../node_modules',import.meta.url));
const { _electron } = await import(pathToFileURL(join(modules,'playwright/index.mjs')));
const root = await mkdtemp(join(tmpdir(),'hseo-volume-'));
console.log('Cartella di prova',root);
const share = join(root,'locale');
const db = new Archive(join(share,'histeon-seo','scansioni.sqlite'));
const original = sample(true);
db.save(original);
db.save(sample());
db.close();
const env = {HOME:homedir(), PATH:process.env.PATH, LANG:'it_IT.UTF-8', DISPLAY:process.env.DISPLAY, XAUTHORITY:process.env.XAUTHORITY,
  TMPDIR:root,XDG_DATA_HOME:share,XDG_CONFIG_HOME:join(root,'config'),XDG_CACHE_HOME:join(root,'cache')};
const image = process.env.HSEO_APPIMAGE;
const started = performance.now();
const app = await _electron.launch({executablePath:image || join(modules,'electron/dist/electron'),
  args:['--ozone-platform=x11',...image ? [] : [process.cwd()]],env,timeout:30000});
const page = await app.firstWindow({timeout:20000});
page.setDefaultTimeout(11000);
const errors = [];
page.on('pageerror',err => errors.push(err.message));
const target = selector => page.locator(selector);
const group = target('#rilievo-description');
const input = group.locator('input[type="search"]');
async function snapshot(name) {
  if (process.env.FOTO) await page.screenshot({path:join(root,name+'.png')});
}
async function checkSize() {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}
async function checkAccess() {
  const issues = await page.evaluate(async () => (await window.axe.run({
    runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}
  })).violations.map(v => [v.id,v.nodes.slice(0,3).map(n => [n.target,n.failureSummary])]));
  assert.deepEqual(issues,[]);
}
try {
  await group.waitFor();
  assert.equal((await target('#n-pagine').textContent()).replace(/\D/g,''),'20000');
  if (process.env.HSEO_MISURE) {
    const first = Math.round(performance.now()-started);
    const samples = [];
    for (let n=0;n<5;n++) {
      samples.push(await page.evaluate(async () => {
        const old = document.getElementById('rilievo-description');
        const start = performance.now();
        document.querySelector('.catalogo__sito[aria-current="true"]').click();
        while (old.isConnected && performance.now()-start < 12000) {
          await new Promise(done => requestAnimationFrame(done));
        }
        if (old.isConnected || !document.getElementById('rilievo-description')) throw Error('Rapporto non riaperto.');
        return Math.round(performance.now()-start);
      }));
    }
    console.log(JSON.stringify({avvio:first,riaperture:samples,mediana:[...samples].sort((a,b)=>a-b)[2]}));
  }
  // Comprende la prima riapertura e il ritorno dal rapporto precedente.
  const reuse = await page.evaluate(async () => {
    const {report,history} = state.data;
    const index = state.pageByUrl;
    await choose(report.site);
    const same = state.data.report === report && state.pageByUrl === index;
    await choose(report.site,history[1].id);
    const different = state.data.report.id === history[1].id;
    await choose(report.site);
    return {same,different,back:state.data.report === report};
  });
  assert.deepEqual(reuse,{same:true,different:true,back:true});
  await page.evaluate(await readFile(join(modules,'axe-core/axe.min.js'),'utf8'));
  await group.locator('summary').click();
  await input.waitFor();
  assert.equal(await group.locator('.prova').count(),12);
  await group.getByRole('button',{name:'Successivi',exact:true}).click();
  assert.equal(await group.locator('.prova__url').first().textContent(),'/catalogo/13/');
  await group.locator('.prova__url').first().click();
  await target('.pagine__ritorno').click();
  assert.equal(await group.locator('.prova__url').first().textContent(),'/catalogo/13/');
  for (const [query,count] of [['inesistente',0],['tavole',1],['tipografia citta',1]]) {
    await input.fill(query);
    await page.waitForFunction(count => document.querySelectorAll('#rilievo-description .prova').length === count,count);
  }
  assert.equal(await group.locator('.prova__url').first().textContent(),path);
  await snapshot('ricerca');
  await checkAccess();
  await group.locator('.prova__url').first().click();
  await target('.pagine__ritorno').click();
  assert.equal(await input.inputValue(),'tipografia citta');
  assert.equal(await group.locator('.prova').count(),1);
  await target('[data-view="pages"]').click();
  await target('.pagine input').fill('citta tipografia');
  assert.equal(await target('.pagine details').count(),1);
  await target('.pagine summary').click();
  await target('.pagine__intervento').filter({hasText:'descrizione'}).first().click();
  assert.equal(await group.locator('.prova').count(),1);
  assert.equal(await group.locator('.prova__url').first().textContent(),path);
  await target('[data-view="history"]').click();
  const added = target('.storico__gruppo').filter({hasText:'Nuovi · 1'});
  await added.locator('summary').click();
  await added.locator('button').filter({hasText:path}).first().click();
  assert.ok(await target('.pagine details[open]').isVisible());
  await page.getByRole('button',{name:/Torna al confronto/}).click();
  assert.ok(await added.locator('button').first().isVisible());
  await checkAccess();
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(390,760));
  await page.waitForFunction(() => innerWidth === 390);
  await checkSize();
  await target('[data-view="issues"]').click();
  if (!await input.isVisible()) await group.locator('summary').click();
  await input.fill('Tipografia');
  await checkSize();
  await snapshot('ricerca-stretto');

  // Riapertura dello stesso rapporto dopo la modifica del riferimento
  // da una seconda connessione. Cambiano tutte le pagine insieme.
  const writer = new Archive(join(share,'histeon-seo','scansioni.sqlite'));
  writer.save({...beforeTemplateChange(),id:original.id});
  writer.close();
  await page.evaluate(() => choose(state.site,undefined,'history'));
  assert.deepEqual(await page.evaluate(() => {
    const {delta,report} = state.data;
    const groups = delta.addedGroups;
    return [
      groups.reduce((count,group) => count + group.items.length,0),
      groups.every((group,i) => group === report.issues[i]),
      delta.variations.length
    ];
  }),[99999,true,20000]);
  const search = target('#cerca-variazioni');
  const field = target('#campo-variazioni');
  const changes = target('.variazioni__pagina');
  assert.equal(await changes.count(),8);
  await search.fill('edizione marzo');
  await search.fill('edizione marzo tipografia');
  assert.equal(await changes.count(),1);
  assert.match(await changes.first().textContent(),/20000/);
  await field.selectOption('h1');
  assert.equal(await changes.count(),0);
  await field.selectOption('description');
  assert.equal(await changes.count(),1);
  await checkSize();
  await target('[data-view="issues"]').click();
  await target('#filtro-Nuovi').click();
  assert.equal(await target('details.rilievo').count(),5);
  await group.locator('summary').click();
  await input.fill('Tipografia');
  assert.equal(await group.locator('.prova').count(),1);
  assert.deepEqual(errors,[]);
  console.log('20.000 URL, ricerca per provenienza e titolo, andata e ritorno, cronologia, accessibilità e vista stretta verificati.');
} catch (error) {
  await page.screenshot({path:join(root,'errore.png')}).catch(() => {});
  console.error(JSON.stringify(errors).slice(0,500));
  throw error;
} finally { await app.close(); }
