import { DatabaseSync } from 'node:sqlite';
import { Archive } from '../motore/archivio.mjs';
import { strict as assert } from 'node:assert';
import { access, mkdtemp, mkdir, readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { once } from 'node:events';

const modules = fileURLToPath(new URL('../node_modules',import.meta.url));
if (!process.env.HSEO_APPIMAGE) await access('app/main.mjs');
const { _electron } = await import(pathToFileURL(join(modules, 'playwright/index.mjs')));
const root = await mkdtemp(join(tmpdir(), 'histeon-seo-finestra-'));
const share = join(root, 'dati');
const catalog = join(share, 'mainwp-linux');
await mkdir(catalog, {recursive:true});
const errors = [];
const violations = [];
let visits = 0;
const pathsSeen = [];
const server = createServer((request, res) => {
  visits++;
  pathsSeen.push(request.url);
  res.setHeader('content-type','text/html');
  if (request.url === '/robots.txt') {
    res.setHeader('content-type','text/plain');
    return res.end('User-agent: *\nDisallow: /edizioni/3/\nSitemap: http://' + request.headers.host + '/mappa.xml');
  }
  if (request.url === '/mappa.xml') {
    res.setHeader('content-type','application/xml');
    return res.end('<urlset><url><loc>http://' + request.headers.host + '/archivio</loc></url></urlset>');
  }
  if (request.url === '/') {
    const links = Array.from({length:18},(_,i) => '<a href="/edizioni/'+i+'/">Edizione '+i+'</a>');
    return res.end('<!doctype html><html lang="it"><title>Rivista di prova</title><h1>Rivista</h1>'+links.join('')+'</html>');
  }
  if (request.url === '/edizioni/1/') {
    res.statusCode = 404;
    return res.end('Pagina non trovata');
  }
  if (request.url === '/edizioni/2/') {
    res.writeHead(301,{location:'/edizioni/0/'});
    return res.end();
  }
  const id = request.url.split('/')[2];
  return setTimeout(() => res.end('<!doctype html><html lang="it"><title>Edizione '+id+'</title><h1>Laboratorio</h1></html>'),700);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port + '/';
const db = new DatabaseSync(join(catalog,'catalogo.sqlite'));
db.exec('CREATE TABLE siti (nome TEXT, url_canonico TEXT)');
const add = db.prepare('INSERT INTO siti VALUES (?,?)');
add.run('Rivista di prova',origin);
db.close();

let app;
let page;
async function launch() {
  const env = {
    HOME:homedir(), PATH:process.env.PATH, LANG:'it_IT.UTF-8', DISPLAY:process.env.DISPLAY,
    XDG_DATA_HOME:share, XDG_CONFIG_HOME:join(root,'config'), XDG_CACHE_HOME:join(root,'cache'),
    TMPDIR:root, XAUTHORITY:process.env.XAUTHORITY
  };
  const image = process.env.HSEO_APPIMAGE;
  app = await _electron.launch({executablePath:image || join(modules,'electron/dist/electron'),
    args:['--ozone-platform=x11',...image ? [] : [process.cwd()]],env,timeout:30000});
  page = await app.firstWindow({timeout:15000});
  page.setDefaultTimeout(7500);
  page.on('pageerror',err => errors.push(String(err)));
  page.on('console',message => { if (message.type() === 'error') errors.push(message.text().slice(0,250)); });
  await page.locator('#viste:visible, #riprendi:visible').first().waitFor();
  await page.getByText('Rivista di prova',{exact:false}).first().waitFor({state:'attached'});
  assert.equal(await page.evaluate(() => typeof window.require),'undefined');
  assert.equal(await page.evaluate(() => typeof window.process),'undefined');
  assert.equal(await page.evaluate(() => document.fonts.ready.then(() =>
    [...document.fonts].some(font => font.family.includes('Bricolage Grotesque') && font.status === 'loaded'))),true);
  assert.equal(await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences().sandbox), true);
  await page.evaluate(await readFile(join(modules,'axe-core/axe.min.js'),'utf8'));
}

async function accessibility(name) {
  const list = await page.evaluate(async () => (await window.axe.run({
    runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}
  })).violations.map(v => [v.id,v.nodes.slice(0,4).map(n => [n.target,n.failureSummary])]));
  if (list.length) violations.push([name,list]);
}
async function size(width,height) {
  await app.evaluate(({BrowserWindow}, [w,h]) => BrowserWindow.getAllWindows()[0].setContentSize(w,h), [width,height]);
  await page.waitForFunction(w => innerWidth === w,width);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Scorrimento orizzontale a ' + width);
}

async function screenshot(name) {
  if (process.env.FOTO) await page.screenshot({path:join(root, name + '.png')});
}
const find = query => page.locator(query);
const click = query => find(query).first().click();
const text = query => find(query).first().textContent();
const expectText = (selector, value) => page.waitForFunction(([s,v]) => document.querySelector(s)?.textContent.includes(v),[selector, value]);

try {
  console.log('Cartella di prova',root);
  await launch();
  await size(1440,930);
  await click('#impostazioni');
  await find('#limite').selectOption('50');
  if (await find('#modello').isEnabled()) await find('#modello').uncheck();
  await click('#applica');
  await find('#url').fill(origin);
  await click('#analizza');
  await page.waitForFunction(()=>document.querySelector('#progresso').value>=6);
  assert.equal(await find('#rapporto').isVisible(),false);
  assert.equal(await find('#diretta').isVisible(),true);
  assert.equal(await text('#titolo-diretta'),new URL(origin).host);
  assert.equal(await find('.diretta__pagina').count(),6);
  await click('.catalogo__sito');
  await expectText('#dominio','officina.test');
  await find('#rapporto').waitFor();
  await click('#segui');
  await find('#diretta').waitFor();
  await expectText('#dati-diretta','Salvati');
  const file = join(share,'histeon-seo','scansioni.sqlite');
  const monitor = new Archive(file);
  const automatic = monitor.paused(true);
  monitor.close();
  assert.ok(automatic.summary.recovery);
  assert.equal(automatic.summary.done,1);
  assert.ok(!JSON.stringify(automatic.summary).includes('Rivista di prova'));
  await screenshot('avanzamento');
  await app.close();
  const prior=visits;
  await launch();
  await find('#riprendi:visible').waitFor();
  assert.equal(prior,visits);
  const done=await find('#progresso').evaluate(p=>p.value);
  assert.ok(done>=6 && done<19);
  assert.equal(await find('.diretta__pagina').count(),6);
  assert.equal(await text('#diretta .copertura__numero'),String(done));
  assert.equal(await find('#esporta').isVisible(),false);
  assert.ok(!pathsSeen.includes('/edizioni/3/'));
  await screenshot('pausa-automatica');
  await size(390,760);
  await screenshot('pausa-automatica-stretto');
  await accessibility('Riapertura con coda');
  assert.deepEqual(violations,[]);
  await size(1440,930);
  await click('#riprendi');
  await page.waitForFunction(()=>document.getElementById('n-pagine').textContent==='20',null,{timeout:21000});
  assert.equal(await text('#n-scansioni'),'1');
  assert.match(await text('#data'),/Ripresa dopo/);
  assert.equal(pathsSeen.filter(p=>p==='/').length,1);
  assert.equal(pathsSeen.filter(p=>p==='/mappa.xml').length,1);
  assert.equal(pathsSeen.filter(p=>p==='/robots.txt').length,2);
  for (let i=0;i<done-1;i++) assert.equal(pathsSeen.filter(p=>p==='/edizioni/'+i+'/').length,i===3 ? 0 : 1);
  assert.equal(await find('#diretta').isVisible(),false);
  assert.equal(await find('#rapporto').isVisible(),true);
  console.log('Ripresa verificata dopo chiusura durante la lettura.',{prior,done,visits});
  await click('#analizza');
  await find('#diretta').waitFor();
  await click('#pausa');
  await find('#riprendi:visible').waitFor();
  await click('#ultimo-rapporto');
  assert.equal(await text('#n-scansioni'),'1');
  await click('#segui');
  await find('#diretta').waitFor();
  page.once('dialog', d=>d.dismiss());
  await click('#ferma');
  assert.ok(await find('#riprendi').isVisible());
  page.once('dialog', d=>d.accept());
  await click('#ferma');
  await find('#analizza:enabled').waitFor();
  assert.equal(await text('#n-scansioni'),'1');
  await app.close();
  const copy = new Archive(file);
  assert.equal(copy.paused(),null);
  copy.savePause(automatic.summary,automatic.details);
  copy.close();
  const priorRestart = visits;
  await launch();
  await find('#riprendi:visible').waitFor();
  await expectText('#fase','Scansione recuperata');
  assert.equal(await find('#progresso').evaluate(p=>p.value),automatic.summary.done);
  assert.equal(visits,priorRestart);
  await size(390,805);
  await screenshot('recupero-stretto');
  await accessibility('Recupero al riavvio');
  assert.deepEqual(violations,[]);
  page.once('dialog',d=>d.accept());
  await click('#ferma');
  await find('#analizza:enabled').waitFor();
  assert.equal(visits,priorRestart);
  assert.deepEqual(errors,[]);
  console.log('Annullamento esplicito della pausa, con richiesta di conferma e conservazione dello storico verificati.');
} finally { if (page && !page.isClosed()) await app.close(); server.close(); }
