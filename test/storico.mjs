import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { mkdtemp,readFile } from 'node:fs/promises';
import { homedir,tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { Archive } from '../motore/archivio.mjs';
import { evaluate } from '../motore/controlli.mjs';

const modules = fileURLToPath(new URL('../node_modules',import.meta.url));
const { _electron } = await import(pathToFileURL(join(modules,'playwright/index.mjs')));
const root = await mkdtemp(join(tmpdir(),'hseo-storico-'));
console.log('Cartella di prova',root);
const share = join(root,'locale');
const db = new Archive(join(share,'histeon-seo','scansioni.sqlite'));
const site = 'https://stamperia.test/';
function sample(day,origin=site) {
  const count = 15;
  const pages = Array.from({length:count},(_,i) => {
    const url = i ? origin+'archivio/'+i+'/' : origin;
    const headline = i === 1 ? (day === 1 ? 'L’arte della legatoria' : 'Legatoria a mano') :
      i === 2 ? 'Carta di cotone' : 'Quaderno '+i;
    return {
      url,status:200,kind:'html',home:!i,via:i ? 'link' : 'start',inMap:false,
      sources:i ? [origin] : [],labels:[],title:day === 1 && i > 2 ? 'Prova '+i : headline,titleCount:1,
      description:i === 1 ? (day === 3 ? 'Come cucire un quaderno a mano.' : 'Corso di rilegatura in città.') :
        i === 2 && day === 1 ? '<b>Le fibre del cotone</b>' : 'Stampe '+i,descriptionCount:1,
      h1:i === 2 && day === 1 ? 'Carta fatta a mano' : headline,h1Count:1,images:1,missingAlt:0,missing:[],
      noindex:i === 2 && day === 3,noindexFrom:['meta robots'],lang:'it',canonical:url,canonicalCount:1
    };
  });
  const partial = day === 2;
  const issues = evaluate(pages,origin,partial);
  const totals = {discovered:count,html:count,redirects:0,errors:0,blocked:0,resources:0,noindex:day === 3 ? 1 : 0,
    inMap:0,inWordPress:0,issues:issues.length,affected:issues.length,high:0};
  const report = {id:randomUUID(),site:origin,finished:'2026-12-0'+day+'T10:00:00Z',
    duration:9000,limit:5000,totals,pages,issues,outside:0,filtered:0,partial,pending:0,
    notices:[],robots:[],maps:[],advice:{status:'off'}};
  db.save(report);
  return report;
}
const foreign = sample(1,'https://altro.test/');
const first = sample(1);
const middle = sample(2);
const last = sample(3);
db.close();
const env = {HOME:homedir(),PATH:process.env.PATH,LANG:'it_IT.UTF-8',DISPLAY:process.env.DISPLAY,XAUTHORITY:process.env.XAUTHORITY,
  TMPDIR:root,XDG_DATA_HOME:share,XDG_CONFIG_HOME:join(root,'config'),XDG_CACHE_HOME:join(root,'cache')};
const image = process.env.HSEO_APPIMAGE;
const app = await _electron.launch({executablePath:image || join(modules,'electron/dist/electron'),
  args:['--ozone-platform=x11',...image ? [] : [process.cwd()]],env,timeout:30000});
const page = await app.firstWindow({timeout:20000});
page.setDefaultTimeout(7500);
const errors = [];
page.on('pageerror',err => errors.push(err.message));
const target = selector => page.locator(selector);
const picker = target('#riferimento');
const search = target('#cerca-variazioni');
const field = target('#campo-variazioni');
const rows = target('.variazioni__pagina');
async function snapshot(name) {
  if (process.env.FOTO) await page.screenshot({path:join(root,name+'.png')});
}
async function inspect(name) {
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const violations = await page.evaluate(async () => (await window.axe.run({
    runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}
  })).violations.map(v => [v.id,v.nodes.slice(0,3).map(n => [n.target,n.failureSummary])]));
  assert.deepEqual(violations,[]);
  await snapshot(name);
}
async function reference(id) {
  await picker.selectOption(id);
  await page.waitForFunction(id => state.data.ticket.against === id,id);
}
try {
  await target('[data-view="history"]').click();
  await picker.waitFor();
  await page.evaluate(await readFile(join(modules,'axe-core/axe.min.js'),'utf8'));
  assert.equal(await picker.inputValue(),middle.id);
  assert.deepEqual(await picker.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value)),[middle.id,first.id]);
  assert.match(await target('.storico').textContent(),/parziale/i);
  assert.equal(await rows.count(),2);
  assert.equal(await target('#filtro-Nuovi').count(),0);
  for (const id of [foreign.id,last.id,'non-valido']) {
    assert.ok(await page.evaluate(async ({site,last,id}) => {
      try { await window.seo.view(site,last,null,id); return false; } catch { return true; }
    },{site,last:last.id,id}));
  }
  await page.evaluate(() => { window.currentIndex = state.pageByUrl; });
  await reference(first.id);
  assert.equal(await page.evaluate(() => window.currentIndex === state.pageByUrl),true);
  assert.match(await rows.first().textContent(),/L’arte della legatoria/);
  assert.match(await rows.first().textContent(),/Legatoria a mano/);
  assert.equal(await rows.count(),8);
  assert.equal(await target('.variazioni__pagina b').count(),0);
  assert.ok((await rows.nth(1).textContent()).includes('<b>Le fibre del cotone</b>'));
  await target('.variazioni').getByRole('button',{name:'Successive',exact:true}).click();
  assert.equal(await rows.count(),6);
  await target('.variazioni').getByRole('button',{name:'Precedenti',exact:true}).click();
  await field.selectOption('robots');
  assert.equal(await rows.count(),1);
  assert.match(await rows.first().textContent(),/noindex/);
  assert.doesNotMatch(await rows.first().textContent(),/fibre del cotone/);
  await field.selectOption('');
  await search.fill('rilegatura citta');
  assert.equal(await rows.count(),1);
  const path = join(root,'variazioni.csv');
  await app.evaluate(({dialog},filePath) => {dialog.showSaveDialog = async () => ({canceled:false,filePath});},path);
  const exportButton = target('#esporta-variazioni');
  await exportButton.click();
  await page.waitForFunction(() => document.getElementById('esito-variazioni').textContent.includes('salvat'));
  const csv = await readFile(path,'utf8');
  assert.equal(csv.trim().split('\r\n').length,4);
  assert.ok(csv.includes('L’arte della legatoria') && csv.includes('Come cucire un quaderno a mano.'));
  assert.ok(!csv.includes('Prova 3') && !csv.includes(site+'archivio/2/'));
  assert.ok(csv.includes(first.finished) && csv.includes(last.finished));
  await search.fill('');
  await field.selectOption('title');
  await exportButton.click();
  await page.waitForFunction(() => document.getElementById('esito-variazioni').textContent.includes('nome di file libero'));
  assert.equal(await readFile(path,'utf8'),csv);
  const titles = join(root,'titoli.csv');
  await app.evaluate(({dialog},filePath) => {dialog.showSaveDialog = async () => ({canceled:false,filePath});},titles);
  await exportButton.click();
  await page.waitForFunction(() => document.getElementById('esito-variazioni').textContent.includes('salvat'));
  const allTitles = await readFile(titles,'utf8');
  assert.equal(allTitles.trim().split('\r\n').length,14);
  assert.ok(allTitles.includes('Prova 14') && !allTitles.includes('Corso di rilegatura'));
  await field.selectOption('');
  await search.fill('rilegatura citta');
  await page.evaluate(() => window.scrollTo(0,0));
  await inspect('confronto-scelto');
  await rows.first().getByRole('button',{name:'/archivio/1/',exact:true}).click();
  assert.ok(await target('.pagine details[open]').isVisible());
  await page.getByRole('button',{name:/Torna al confronto/}).click();
  assert.equal(await picker.inputValue(),first.id);
  assert.equal(await search.inputValue(),'rilegatura citta');
  await rows.first().getByRole('button',{name:'Proponi il titolo precedente'}).click();
  await target('#wp-valore:visible').waitFor();
  assert.equal(await target('#wp-valore').inputValue(),'L’arte della legatoria');
  assert.equal(await target('#wp-prima').textContent(),'Legatoria a mano');
  await target('#wp-chiudi').click();
  await search.fill('inesistente');
  assert.ok(await exportButton.isDisabled());
  assert.equal(await rows.count(),0);
  await search.fill('');
  await field.selectOption('description');
  assert.equal(await rows.count(),2);
  assert.equal(await rows.nth(1).getByRole('button',{name:/Proponi/}).count(),0);
  await target('[data-view="issues"]').click();
  assert.equal(await target('#filtro-Nuovi').count(),1);
  assert.match(await target('#data').textContent(),/Confronto con la scansione 1/);
  await target('#filtro-Nuovi').click();
  assert.ok(await target('#rilievo-noindex').count());
  await target('[data-view="pages"]').click();
  await target('.pagine select').selectOption({label:'Con variazioni'});
  assert.equal(await target('.pagine details').count(),14);
  await target('[data-view="history"]').click();
  assert.equal(await picker.inputValue(),first.id);
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(390,820));
  await page.waitForFunction(() => innerWidth === 390);
  await field.selectOption('title');
  await inspect('variazioni-stretto');
  await page.emulateMedia({colorScheme:'dark'});
  await inspect('variazioni-scuro');
  await target('.storico__scelta').nth(1).click();
  await page.waitForFunction(id => state.data.report.id===id,middle.id);
  assert.equal(await picker.inputValue(),first.id);
  assert.equal(await rows.getByRole('button',{name:/Proponi/}).count(),0);
  await target('.storico__scelta').last().click();
  await page.waitForFunction(id => state.data.report.id===id,first.id);
  assert.equal(await picker.count(),0);
  assert.equal(await rows.count(),0);
  assert.deepEqual(errors,[]);
  console.log('Tre rapporti, riferimento a scelta, dati parziali, paginazione, ricerca, bozza senza invio, 390 px, tema scuro e accessibilità verificati.');
} catch (error) {
  await page.screenshot({path:join(root,'errore.png')}).catch(()=>{});
  console.error(JSON.stringify(errors).slice(0,500));
  throw error;
} finally { await app.close(); }
