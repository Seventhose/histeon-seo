import { DatabaseSync } from 'node:sqlite';
import { strict as assert } from 'node:assert';
import { access, mkdtemp, mkdir, readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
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
let fixed = false;
let visits = 0;
const server = createServer((request, res) => {
  visits++;
  res.setHeader('content-type','text/html');
  if (request.url === '/robots.txt') {
    res.setHeader('content-type','text/plain');
    return res.end('User-agent: *\nSitemap: http://' + request.headers.host + '/mappa.xml');
  }
  if (request.url === '/mappa.xml') {
    res.setHeader('content-type','application/xml');
    return res.end('<urlset><url><loc>http://' + request.headers.host + '/archivio</loc></url></urlset>');
  }
  if (request.url === '/articolo' && !fixed) {
    res.statusCode = 404;
    return res.end('Articolo rimosso');
  }
  const title = request.url === '/' ? 'Rivista &lt;script&gt;inert&lt;/script&gt;' : request.url;
  res.end('<!doctype html><html lang="it"><title>' + title + '</title><h1>La rivista</h1><a href="/articolo">Leggi</a></html>');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port + '/';
const db = new DatabaseSync(join(catalog,'catalogo.sqlite'));
db.exec('CREATE TABLE siti (nome TEXT, url_canonico TEXT)');
const add = db.prepare('INSERT INTO siti VALUES (?,?)');
add.run('Rivista di prova',origin);
for (const [i,name] of ['Atelier del vetro','Centro studi botanici','Edizioni Alveo','Laboratorio di ceramica',
  'Libreria di quartiere','Museo della stampa','Orto botanico','Rifugio del lago','Scuola di sartoria'].entries()) {
  add.run(name,'https://sito-' + (i+1) + '.test/');
}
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
  console.log('Cartella di prova', root);
  await launch();
  await size(1440,930);
  await screenshot('interventi');
  assert.equal(await text('#n-interventi'),'6');
  assert.equal(await text('#n-pagine'),'12');
  assert.equal(visits,0);
  await accessibility('Interventi');
  assert.ok(await page.evaluate(() => [...document.fonts].some(font => font.family.includes('Inter') && font.status === 'loaded')));
  assert.equal(await find('.binario').evaluate(node => node.offsetWidth),84);
  assert.equal(await find('#analizza').evaluate(node => node.offsetHeight),44);
  assert.equal(await find('#dominio').evaluate(node => getComputedStyle(node).fontSize),'32px');
  await page.keyboard.press('Control+k');
  assert.equal(await page.evaluate(() => document.activeElement.id),'cerca-siti');
  await click('#apri-guida');
  await find('#guida[open]').waitFor();
  await accessibility('Guida');
  await page.keyboard.press('Escape');
  await page.emulateMedia({colorScheme:'dark'});
  await screenshot('scura');
  await accessibility('Interventi scuri');
  await page.emulateMedia({colorScheme:'light'});
  if (process.env.HSEO_MODELLO === '1') {
    const advice = find('#priorita');
    await advice.getByText('Suggerisci priorità').click();
    await advice.getByText('Ferma il modello').click();
    await expectText('#priorita','interrotta');
    await advice.getByText('Suggerisci priorità').click();
    const began = Date.now();
    await page.waitForFunction(() => !document.getElementById('priorita').innerText.includes('Ferma il modello'),null,{timeout:255000});
    assert.equal(await advice.locator('li').count(),3);
    assert.match(await text('.priorita__scelta'),/collegamenti interrotti/);
    await advice.locator('.priorita__scelta').first().click();
    assert.equal(await find('#rilievo-http-404[open]').count(),1);
    await screenshot('priorita');
    console.log('Primo intervento verificato con il modello locale in ' + Math.round((Date.now()-began)/1000) + ' s.');
    await click('#apri-modelli');
    await find('#mod-compito').selectOption('description');
    await find('#mod-client').selectOption('local');
    await find('#mod-pagina').selectOption('https://officina.test/corsi/stampa/');
    await find('#mod-note').fill('Il corso insegna a comporre e stampare a mano con caratteri mobili. Usa al massimo 145 caratteri.');
    await find('#mod-prepara:enabled').waitFor();
    assert.match(await text('#mod-prepara'),/locale|sul PC/);
    const before = await app.evaluate(({clipboard}) => clipboard.readText());
    await click('#mod-prepara');
    await find('#mod-revoca:visible').waitFor();
    await click('#mod-revoca');
    await find('#mod-prepara:enabled').waitFor();
    await screenshot('bozza-locale');
    await accessibility('Bozza sul PC');
    const beganDraft = Date.now();
    await click('#mod-prepara');
    await page.waitForFunction(()=> !document.getElementById('mod-ricevuta').hidden ||
      document.getElementById('mod-stato').classList.contains('modelli__errore'),null,{timeout:255000});
    assert.equal(await find('#mod-ricevuta').isVisible(),true,await text('#mod-stato'));
    const draft = await text('#mod-proposta p');
    assert.match(draft,/stampa|caratteri mobili/i);
    assert.doesNotMatch(draft,/145 caratteri|<|>|officina\.test/i);
    assert.ok(draft.length > 10 && draft.length <= 200);
    assert.ok(before === await app.evaluate(({clipboard}) => clipboard.readText()));
    await screenshot('bozza-locale-pronta');
    await click('#mod-usa');
    await find('#modelli[open]').waitFor({state:'hidden'});
    assert.ok(draft === await app.evaluate(({clipboard}) => clipboard.readText()));
    console.log('Bozza locale verificata sul sito di prova in '+Math.round((Date.now()-beganDraft)/1000)+' s. '+draft);
  }
  await click('#apri-modelli');
  await find('#modelli[open]').waitFor();
  await find('#mod-client').selectOption('codex');
  assert.equal(await find('#mod-client option').count(),7);
  assert.match(await find('#mod-config').inputValue(),/codex mcp add/);
  assert.doesNotMatch(await find('#mod-config').inputValue(),/\/tmp\/\.mount|\/tmp\/appimage_extracted/);
  await screenshot('modelli');
  await accessibility('Modelli');
  await click('#mod-prepara');
  await find('#mod-richiesta:visible').waitFor();
  const prompt = await find('#mod-richiesta').inputValue();
  const richiesta = prompt.match(/[a-f0-9-]{36}/)?.[0];
  assert.ok(richiesta && !prompt.includes('officina.test'));
  assert.ok((await app.evaluate(({clipboard}) => clipboard.readText())) === prompt);
  await accessibility('Richiesta al client');
  await page.keyboard.press('Escape');
  const script = process.env.HSEO_APPIMAGE
    ? join(dirname(process.env.HSEO_APPIMAGE),'histeon-seo-connector.mjs')
    : join(process.cwd(),'connettore/histeon-seo-connector.mjs');
  const client = spawn('python3',['test/client-mcp.py',process.execPath,script],{
    env:{PATH:process.env.PATH,HOME:homedir(),XDG_DATA_HOME:share},timeout:20000
  });
  const done = once(client,'close');
  let clientError = '';
  client.stderr.on('data',d => clientError+=d);
  client.stdin.end(JSON.stringify({richiesta,modo:'attuale'}));
  assert.equal((await done)[0],0,clientError.replaceAll(richiesta,'[riferimento]').slice(-900));
  await find('#apri-modelli[data-stato="received"]').waitFor();
  assert.equal(await find('#piano-esterno').count(),0);
  await click('#apri-modelli');
  await find('#mod-usa:visible').waitFor();
  await accessibility('Anteprima piano');
  await screenshot('esamina');
  await click('#mod-usa');
  await expectText('#piano-esterno','Una destinazione risponde 404.');
  await click('#piano-esterno button');
  assert.equal(await find('#rilievo-http-404[open]').count(),1);
  await click('#rilievo-http-404 summary');
  await click('#apri-modelli');
  await find('#mod-client').selectOption('chatgpt');
  await find('#mod-chat').check();
  await click('#mod-prepara');
  await find('#mod-risposta:visible').waitFor();
  const manual = await find('#mod-richiesta').inputValue();
  assert.ok(manual.includes('http-404') && !manual.includes('officina.test'));
  await find('#mod-risposta').fill('Risposta senza JSON');
  await click('#mod-importa');
  await expectText('#mod-stato','JSON');
  await find('#mod-risposta').fill(JSON.stringify({richiesta:manual.match(/[a-f0-9-]{36}/)[0],piano:[
    {codice:'http-404',motivo:'Errore nella risposta.',azione:'Controlla il link.',verifica:'Provalo.'}
  ]}));
  await click('#mod-importa');
  await find('#mod-usa:visible').waitFor();
  await click('#mod-revoca');
  await find('#mod-prepara:visible').waitFor();
  await page.keyboard.press('Escape');
  await expectText('#piano-esterno','Una destinazione risponde 404.');
  assert.equal(visits,0);
  console.log('Piano MCP ricevuto e accettato, risposta manuale scartata. Nessun accesso al sito.');
  await click('#filtro-Alta');
  await click('#rilievo-http-404 summary');
  await expectText('#rilievo-http-404','/iscrizioni/');
  await expectText('#rilievo-http-404','Modulo di iscrizione');
  await screenshot('prova');
  assert.equal(await find('#rilievo-http-404 li').count(),2);
  await click('#rilievo-http-404 .prova__url');
  assert.equal(await find('.pagine details[open]').count(),1);
  assert.match(await text('.pagine details[open]'),/404/);
  await click('.pagine__ritorno');
  assert.equal(await find('#rilievo-http-404[open]').count(),1);
  await click('#rilievo-http-404 .prova__url');
  await find('.pagine input').fill('corsi');
  assert.ok(await find('.pagine details').count() >= 3);
  await find('.pagine input').fill('');
  await find('.pagine select').selectOption({label:'Errori'});
  assert.equal(await find('.pagine details').count(),1);
  await accessibility('Pagine');
  await click('[data-view="pages"]');
  const scope = find('.distanze');
  assert.equal(await scope.locator('[aria-pressed="true"]').getAttribute('data-depth'),'all');
  await scope.locator('[data-depth="2"]').click();
  assert.equal(await find('.pagine details').count(),5);
  await find('.pagine input').fill('stampa');
  assert.equal(await find('.pagine details').count(),1);
  await click('.pagine summary');
  await expectText('.percorso','2 clic');
  assert.match(await text('.percorso'),/Stampa a mano/);
  await page.evaluate(()=>window.scrollTo(0,0));
  await screenshot('percorsi');
  await accessibility('Percorso interno');
  await find('.percorso button').filter({hasText:'/corsi/'}).click();
  await expectText('.percorso','1 clic');
  await find('.percorso button').filter({hasText:'/'}).first().click();
  await expectText('.percorso','Pagina iniziale');
  await page.getByRole('button',{name:/Torna all’elenco/}).click();
  assert.equal(await find('.pagine input').inputValue(),'stampa');
  assert.equal(await scope.locator('[aria-pressed="true"]').getAttribute('data-depth'),'2');
  await find('.pagine input').fill('');
  await scope.locator('[data-depth="none"]').click();
  assert.equal(await find('.pagine details').count(),1);
  await click('.pagine summary');
  await expectText('.percorso','Nessun percorso rilevato');
  await scope.locator('[data-depth="1"]').click();
  await find('.pagine input').fill('contatti');
  await find('.pagine details').filter({hasText:'Contatti e orari'}).locator('summary').click();
  await expectText('.percorso','Redirect');
  await expectText('.percorso','1 clic');
  await size(390,805);
  await find('.percorso').scrollIntoViewIfNeeded();
  await screenshot('percorso-stretto');
  await accessibility('Distanza su finestra stretta');
  await size(1440,930);
  await click('[data-view="issues"]');
  await click('#filtro-Tutti');
  await size(1280,760);
  await screenshot('ridotta');
  await size(1024,760);
  await size(375,720);
  await size(390,760);
  await screenshot('stretta');
  await page.emulateMedia({colorScheme:'dark'});
  await accessibility('Finestra scura stretta');
  await click('#apri-modelli');
  await find('#modelli[open]').waitFor();
  await find('#mod-client').selectOption('agy');
  await find('#mod-mcp').check();
  await screenshot('modelli-stretta');
  assert.ok(await find('#modelli').evaluate(n => n.scrollWidth <= n.clientWidth));
  await accessibility('Modelli su finestra stretta');
  await page.keyboard.press('Escape');
  await page.emulateMedia({colorScheme:'light'});
  await click('#apri');
  assert.equal(await page.evaluate(() => document.activeElement.id),'cerca-siti');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id),'apri');
  await accessibility('Finestra stretta');
  await size(1340,850);
  await click('#impostazioni');
  await find('#limite').selectOption('50');
  if (await find('#modello').isEnabled()) await find('#modello').uncheck();
  await accessibility('Opzioni');
  await click('#applica');
  await click('[data-view="history"]');
  await find('#url').fill(origin);
  await find('#prova-confronto').waitFor();
  assert.doesNotMatch(await text('.storico'),/sarà disponibile dalla seconda scansione/);
  const checkInvitation = async () => {
    const current = await find('.storico__scelta').boundingBox();
    const button = await find('#prova-confronto').boundingBox();
    assert.ok(button.y >= current.y + current.height + 12);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  };
  await checkInvitation();
  await size(390,760);
  await checkInvitation();
  await screenshot('prova-confronto-stretto');
  await accessibility('Prova il confronto');
  await size(1340,850);
  await find('#prova-confronto').focus();
  await page.keyboard.press('Enter');
  await expectText('#n-scansioni','2');
  await expectText('#data','Esempio con correzioni');
  assert.equal(await page.evaluate(() => document.activeElement.id),'rapporto-aperto');
  assert.equal(visits,0);
  assert.equal(await find('#prova-confronto').count(),0);
  assert.equal(await find('.variazioni__pagina').count(),3);
  assert.match(await text('.variazioni'),/HTTP 404.*HTTP 200/);
  assert.equal(await find('.variazioni__proponi').count(),0);
  assert.ok(await find('#wordpress-pannello').isHidden());
  await accessibility('Confronto del campione');
  await screenshot('esempio-corretto');
  await find('#cerca-siti').fill('Rivista');
  assert.equal(await find('.catalogo__sito').count(),1);
  await click('.catalogo__sito');
  await expectText('#contenuto','Prima scansione');
  assert.equal(await find('#url').inputValue(),origin);
  await find('#cerca-siti').fill('');
  await click('#analizza');
  await find('#rilievo-http-404').waitFor();
  assert.equal(await text('#n-pagine'),'3');
  assert.equal(await text('#n-scansioni'),'1');
  assert.equal(visits,5);
  await click('[data-view="pages"]');
  assert.equal(await find('.pagine script').count(),0);
  assert.match(await text('.pagine'),/<script>inert<\/script>/);
  fixed = true;
  await click('#analizza');
  await expectText('#n-scansioni','2');
  await click('[data-view="history"]');
  await expectText('.storico','Risolti · 1');
  assert.equal(await find('#prova-confronto').count(),0);
  assert.equal(await find('.storico__barra').count(),2);
  assert.equal(await find('.storico__scelta[aria-current="true"] rect').count(),1);
  assert.equal(await find('.storico__scelta[aria-current="false"] rect').count(),2);
  await accessibility('Scansioni');
  await screenshot('confronto');
  await size(390,760);
  await screenshot('storico-stretto');
  await size(1340,850);
  await find('.storico__scelta').last().click();
  await expectText('#data','Rapporto precedente');
  await click('[data-view="issues"]');
  await find('#rilievo-http-404').waitFor();
  await app.evaluate(({dialog},filePath) => {dialog.showSaveDialog = async () => ({canceled:false,filePath});},join(root,'esportazione.csv'));
  await click('#esporta');
  await expectText('#messaggio','salvati in CSV');
  assert.ok((await readFile(join(root,'esportazione.csv'),'utf8')).includes(origin + 'articolo'));
  await click('#analizza');
  await click('#ferma');
  await expectText('#messaggio','interrotta');
  assert.equal(await text('#n-scansioni'),'2');
  await find('#url').fill('file:///etc/hosts');
  await click('#analizza');
  await expectText('#messaggio','indirizzo');
  await app.close();
  await launch();
  assert.equal(await find('#url').inputValue(),origin);
  assert.equal(await text('#n-scansioni'),'2');
  assert.equal(await find('#limite').inputValue(),'50');
  assert.equal(await find('#modello').isChecked(),false);
  await click('#multipla');
  await click('#tutti-siti');
  assert.equal(await find('.catalogo__sito input:checked').count(),10);
  await click('#tutti-siti');
  assert.equal(await find('.catalogo__sito input:checked').count(),0);
  await find('.catalogo__sito input').nth(0).check();
  await find('.catalogo__sito input').nth(1).check();
  await expectText('#avvio','Analizza 2 siti');
  await click('#analizza');
  await expectText('#messaggio','Scansioni concluse · 2');
  await expectText('#n-scansioni','3');
  assert.equal(await find('.riepilogo__sito').count(),2);
  await accessibility('Riepilogo');
  await click('.riepilogo__sito');
  await expectText('#dominio','officina.test');
  await click('#apri-attivita');
  assert.equal(await find('.attivita__riga').count(),1);
  await accessibility('Attività');
  await click('.attivita__riga');
  await expectText('#n-scansioni','3');
  await page.keyboard.press('Control+l');
  assert.equal(await page.evaluate(() => document.activeElement.id),'url');
  await find('#url').fill(origin);
  await click('#analizza');
  await expectText('#fase','Scansione');
  await click('#pausa');
  await find('#riprendi').waitFor();
  await expectText('#fase','pausa');
  assert.ok(await find('#analizza').isDisabled());
  await accessibility('Scansione in pausa');
  await size(390,760);
  await screenshot('pausa-stretto');
  const pausedVisits = visits;
  await app.close();
  await launch();
  await find('#riprendi').waitFor();
  await size(1340,850);
  await screenshot('pausa');
  assert.equal(visits,pausedVisits);
  assert.equal(await text('#n-scansioni'),'3');
  await click('#riprendi');
  await expectText('#n-scansioni','4');
  assert.ok(await find('#stato').isHidden());
  assert.ok(await find('#analizza').isEnabled());
  assert.deepEqual(errors,[]);
  assert.deepEqual(violations,[]);
  console.log('Finestra, catalogo, scansioni, confronto, esportazione, arresto, riapertura, coda e accessibilità verificati.');
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({path:join(root,'errore.png')}).catch(() => {});
    console.error(await page.locator('body').innerText({timeout:1000}).then(s => s.slice(-420)).catch(() => 'Finestra non leggibile.'));
  }
  console.error(JSON.stringify({errors,violations}).slice(0,2300));
  throw error;
} finally {
  if (app) await app.close().catch(() => {});
  server.close();
}
