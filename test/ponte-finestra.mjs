import { strict as assert } from 'node:assert';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { deviceFor, makePacket, exchange } from '../fonti/wordpress.mjs';

export async function bridgeTest({php,args,root,env,desktop}) {
  let rpc;
  let site;
  const server = createServer(async (req,res) => {
    const url = new URL(req.url,site);
    const send = (status,type,body) => {
      res.writeHead(status,{'content-type':type});
      res.end(body);
    };
    try {
      if (req.method === 'POST' && url.searchParams.get('rest_route') === '/histeon-seo/v1/ponte') {
        let data = '';
        for await (const chunk of req) data += chunk;
        const result = await rpc({op:'rest',body:JSON.parse(data)});
        return send(result.status,'application/json',JSON.stringify(result.body));
      }
      if (url.pathname === '/robots.txt') return send(200,'text/plain','User-agent: *\nSitemap: ' + site + 'sitemap.xml');
      if (url.pathname === '/sitemap.xml') return send(200,'application/xml','<urlset><url><loc>' + site + 'guida/</loc></url></urlset>');
      if (url.pathname === '/wp-json/wp/v2/search') return send(200,'application/json',JSON.stringify([{url:site + 'guida/'}]));
      if (url.pathname === '/rimosso/') return send(404,'text/plain','Pagina rimossa');
      const page = await rpc({op:'dati'});
      const article = url.pathname === '/guida/';
      const title = article ? page.titoloSEO || 'La guida' : url.pathname;
      const body = article ? page.testo : '<a href="/guida/">La guida</a>';
      send(200,'text/html','<!doctype html><html lang="it"><head><title>' + title + '</title><meta name="generator" content="WordPress">' +
        (article ? page.head : '') + '</head><body><h1>' + title + '</h1>' + body + '</body></html>');
    } catch { send(500,'text/plain','Errore nel banco di prova.'); }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  site = 'http://127.0.0.1:' + server.address().port + '/';
  const wp = spawn(php,args,{env:{...env,PROVA_HSEO_ORIGINE:site.slice(0,-1)},cwd:root,timeout:140000,stdio:['pipe','pipe','inherit']});
  const lines = createInterface({input:wp.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  const exit = once(wp,'close');
  let chain = Promise.resolve();
  rpc = data => {
    chain = chain.then(async () => {
      wp.stdin.write(JSON.stringify(data) + '\n');
      const {value,done} = await lines.next();
      if (done) throw new Error('Il processo WordPress del test è terminato.');
      return JSON.parse(value);
    });
    return chain;
  };
  try {
    const start = await rpc({op:'inizio'});
    assert.equal(start.url,site + 'guida/');
    if (desktop) await windowTest({site,rpc,root,start});
    else await pluginTest({site,rpc,start});
  } finally {
    wp.stdin.end();
    server.close();
    await exit;
  }
}

async function pluginTest({site,rpc,start}) {
  const identity = await deviceFor(null,null);
  const admin = (step,id='',extra={}) => rpc({op:'admin',step,id,code:identity.code,...extra});
  const raw = body => rpc({op:'rest',body});
  const state = () => rpc({op:'dati'});
  const send = async change => {
    const reply = await exchange(identity,site,'proponi',change);
    assert.equal(reply.state,'pending');
    return reply.id;
  };
  const pub = makePacket(identity,site,'stato');
  assert.equal((await raw(pub)).status,403);
  assert.equal((await admin('collega','',{editor:true})).ok,false);
  assert.equal((await admin('collega','',{senza:true})).ok,false);
  assert.equal((await admin('collega','',{confrontato:''})).ok,false);
  assert.equal((await admin('collega')).ok,true);
  const connected = await exchange(identity,site,'stato');
  assert.equal(connected.connected,true);
  assert.equal(connected.provider,'Histeon SEO');
  assert.deepEqual(connected.fields,['title','description']);
  assert.equal((await raw(makePacket(identity,'https://sito-diverso.test/','stato'))).status,403);
  assert.equal((await raw(makePacket(identity,site,'stato',null,Date.now()-400000))).status,403);
  const unknown = await deviceFor(null,null);
  assert.equal((await raw(makePacket(unknown,site,'stato'))).status,403);
  const link = {field:'link',url:start.url,old:site+'rimosso/',after:site+'altro/',observed:''};
  const propose = makePacket(identity,site,'proponi',link);
  const busy = await rpc({op:'occupato',body:propose});
  assert.equal(busy.status,409);
  assert.equal(busy.body.code,'hseo_busy');
  assert.equal((await state()).codici.length,0);
  const first = await raw(propose);
  assert.equal(first.status,200,JSON.stringify(first));
  assert.equal((await raw(propose)).body.id,first.body.id);
  const id = first.body.id;
  assert.equal((await state()).codici.length,1);
  assert.equal((await state()).testo,start.testo);
  const preview = (await rpc({op:'pannello'})).html;
  assert.ok(preview.includes('rimosso/') && preview.includes('altro/') && preview.includes('Applica'));
  assert.equal((await admin('applica',id,{editor:true})).ok,false);
  assert.equal((await admin('applica',id,{senza:true})).ok,false);
  assert.equal((await admin('applica',id)).ok,true);
  assert.equal((await state()).testo,start.testo.replace('href="/rimosso/"','href="'+site+'altro/"'));
  assert.equal((await admin('applica',id)).ok,false);
  assert.equal((await admin('annulla',id)).ok,true);
  assert.equal((await state()).testo,start.testo);
  const interrupted = await send(link);
  for (const [step,current,expected] of [['applica','applying','applied'],['annulla','reverting','reverted']]) {
    assert.equal((await admin(step,interrupted,{interruzione:true})).error,'hseo_save');
    const snapshot = await state();
    assert.equal(snapshot.stati.at(-1),current);
    assert.ok((await rpc({op:'pannello'})).html.includes('Verifica esito'));
    assert.ok((await admin('verifica',interrupted)).ok);
    const checked = await state();
    assert.equal(checked.stati.at(-1),expected);
    assert.equal(checked.testo,snapshot.testo);
  }
  assert.equal((await state()).testo,start.testo);
  for (const change of [{...link,after:'https://esterno.test/'},{...link,url:site+'bozza/'},{...link,after:'javascript:esempio'},
    {...link,field:'post_status'},{field:'title',url:start.url,after:'<span>Testo</span>'}]) {
    const blocked = await raw(makePacket(identity,site,'proponi',change));
    assert.ok(blocked.status >= 400,JSON.stringify(blocked));
  }
  const title = await send({field:'title',url:start.url,after:'La guida aggiornata',observed:'La guida'});
  assert.ok((await admin('applica',title)).ok);
  assert.equal((await state()).titoloSEO,'La guida aggiornata');
  assert.equal((await state()).titolo,'La guida');
  assert.ok((await admin('annulla',title)).ok);
  assert.equal((await state()).meta,'');
  const desc = await send({field:'description',url:start.url,after:'Letture e attività',observed:''});
  assert.ok((await admin('applica',desc)).ok);
  assert.match((await state()).head,/Letture e attività/);
  assert.ok((await admin('annulla',desc)).ok);
  assert.equal((await state()).head,'');
  const old = await send(link);
  await rpc({op:'cambia'});
  assert.equal((await admin('applica',old)).ok,false);
  assert.ok((await admin('scarta',old)).ok);
  const edited = await send(link);
  assert.ok((await admin('applica',edited)).ok);
  await rpc({op:'cambia'});
  assert.equal((await admin('annulla',edited)).ok,false);
  assert.match((await state()).testo,/Altra modifica/);
  if (process.argv.includes('--campi-yoast')) {
    assert.ok((await rpc({op:'campi-yoast'})).ok);
    const heading = await send({field:'title',url:start.url,after:'Titolo nuovo',observed:'Titolo di partenza'});
    const description = await send({field:'description',url:start.url,after:'Descrizione nuova',observed:''});
    for (const id of [heading,description]) assert.ok((await admin('applica',id)).ok);
    assert.deepEqual(await rpc({op:'valori-yoast'}),{titolo:'Titolo nuovo',descrizione:'Descrizione nuova'});
    for (const id of [heading,description]) assert.ok((await admin('annulla',id)).ok);
    assert.deepEqual(await rpc({op:'valori-yoast'}),{titolo:'Titolo di partenza',descrizione:''});
    await rpc({op:'rank'});
    const conflict = await raw(makePacket(identity,site,'proponi',{field:'title',url:start.url,after:'Da bloccare'}));
    assert.equal(conflict.body.code,'hseo_provider');
    console.log('Campi Yoast SEO simulati · titolo, descrizione, annullamento e conflitto tra gestori verificati.');
    return;
  }
  const provider = await rpc({op:'rank'});
  assert.ok(provider.ok);
  const rank = await send({field:'description',url:start.url,after:'Testo in Rank Math',observed:'Descrizione di partenza'});
  assert.ok((await admin('applica',rank)).ok);
  assert.equal((await state()).rank,'Testo in Rank Math');
  if (process.env.HSEO_RANKMATH) {
    assert.notEqual(provider.versione,'prova');
    const head = await send({field:'title',url:start.url,after:'Titolo in Rank Math',observed:'La guida'});
    assert.ok((await admin('applica',head)).ok);
    assert.deepEqual(await rpc({op:'lettura-rank'}),{titolo:'Titolo in Rank Math',descrizione:'Testo in Rank Math'});
    assert.ok((await admin('annulla',head)).ok);
    console.log('Rank Math ' + provider.versione + ' · titolo e descrizione letti dalla classe del plugin nel database isolato.');
  }
  assert.ok((await admin('annulla',rank)).ok);
  assert.equal((await state()).rank,'Descrizione di partenza');
  assert.ok((await admin('scollega')).ok);
  assert.equal((await raw(pub)).status,403);
  console.log('WordPress ' + start.versione + ' · firma, revoca, ruoli, nonce, anteprima, link, titolo, descrizione, campi Rank Math e ripristino verificati.');
}


// Passa dal modulo reale del plugin e dai suoi nonce. Solo il processo di prova
// riceve il POST. Non esiste un server di amministrazione aperto sul computer.
async function adminWindow({app,site,rpc,root,errors,axe}) {
  const opening = app.waitForEvent('window',{timeout:10000});
  await app.evaluate(({BrowserWindow}) => {
    globalThis.panelTest = new BrowserWindow({width:1140,height:910,show:true,autoHideMenuBar:true,
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,partition:'verifica-plugin'}});
    return globalThis.panelTest.loadURL('about:blank');
  });
  const panel = await opening;
  panel.setDefaultTimeout(7500);
  panel.on('pageerror',err => errors.push(err.message));
  const wp = process.env.HSEO_WP_CORE || join(homedir(),'.local/share/mainwp-linux/wordpress');
  const css = (await Promise.all(['wp-admin/css/common.min.css','wp-admin/css/forms.min.css','wp-includes/css/buttons.min.css']
    .map(name => readFile(join(wp,name),'utf8')))).join('\n');
  const plugin = process.env.HSEO_PLUGIN_CARTELLA || 'wordpress/histeon-seo';
  const skin = await readFile(join(plugin,'admin.css'),'utf8');
  const {assets} = await import('../carta/risorse.mjs');
  const shared = name => process.env.HSEO_PLUGIN_CARTELLA ? join(plugin,'assets/telaio',name) : assets.get(name);
  const js = await readFile(join(plugin,'admin.js'),'utf8');
  const path = site+'wp-admin/tools.php?page=histeon-seo';
  let posted = '';
  await panel.route('**/*',async route => {
    const req = route.request();
    const file = req.url().slice(site.length);
    if (req.url().startsWith(site) && assets.has(file)) {
      const contentType = file.endsWith('.woff2') ? 'font/woff2' : file.endsWith('.svg') ? 'image/svg+xml' : 'text/css';
      return route.fulfill({contentType,body:await readFile(shared(file))});
    }
    if (req.url() === site+'wp-admin/admin-post.php' && req.method() === 'POST') {
      const form = Object.fromEntries(new URLSearchParams(req.postData()));
      const result = await rpc({op:'form',form});
      posted = result.ok ? form.step : result.error;
      // Playwright intercetta solo il primo indirizzo di una catena di redirect.
      // Mostra subito il pannello aggiornato senza raggiungere la pagina pubblica.
    } else if (![path,path+'&pagina=prova'].includes(req.url()) || req.method() !== 'GET') return route.abort();
    const html = (await rpc({op:'pannello',pagina:req.url() === path+'&pagina=prova'})).html;
    const body = '<!doctype html><html lang="it"><meta charset="utf-8"><title>Strumenti · Histeon SEO</title>' +
      '<base href="' + site + '"><style>' + css + '\nbody.wp-admin {padding: 20px;}</style>' +
      ['variabili.css','telaio.css','seo.css'].map(name => '<link href="'+name+'" rel="stylesheet">').join('') +
      '<style>' + skin + '</style><body class="wp-admin wp-core-ui"><main>' +
      html + '</main><script>' + js + '</script></body></html>';
    return route.fulfill({contentType:'text/html; charset=utf-8',body});
  });
  async function submit(name,step) {
    posted = '';
    await Promise.all([panel.waitForNavigation({waitUntil:'domcontentloaded'}),panel.getByRole('button',{name,exact:true}).click()]);
    assert.equal(posted,step);
  }
  async function snapshot(name) {
    if (!process.env.FOTO) return;
    await panel.evaluate(() => document.fonts.ready);
    // Applica la copertura al testo per la sola cattura. Il suo rettangolo
    // può cambiare se l'impronta va a capo o la pagina scorre durante lo scatto.
    await panel.screenshot({path:join(root,name+'.png'),fullPage:true,
      style:'.hseo__impronta { color: transparent !important; text-shadow: none !important; background: #e7e3db !important; }'});
  }
  async function inspect(name) {
    assert.ok(await panel.locator('.hseo').evaluate(node => getComputedStyle(node).getPropertyValue('--xb-filo').trim() === '#c0dc50'));
    await panel.evaluate(axe);
    await assess(panel,'Pannello WordPress · ' + name);
    await snapshot(name);
    await panel.setViewportSize({width:390,height:780});
    assert.ok(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await assess(panel,'Pannello WordPress stretto');
    await snapshot(name+'-stretto');
    await panel.setViewportSize({width:1140,height:910});
  }
  return {panel,path,submit,inspect};
}

async function assess(page,name) {
  const issues = await page.evaluate(async () => (await window.axe.run({
    runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}
  })).violations.map(v => [v.id,v.nodes.slice(0,3).map(n => [n.target,n.failureSummary])]));
  assert.deepEqual(issues,[],name + ' · ' + JSON.stringify(issues));
}

async function windowTest({site,rpc,root,start}) {
  const modules = fileURLToPath(new URL('../node_modules',import.meta.url));
  const {_electron} = await import(pathToFileURL(join(modules,'playwright/index.mjs')));
  const image = process.env.HSEO_APPIMAGE;
  const env = {HOME:homedir(), PATH:process.env.PATH, LANG:'it_IT.UTF-8', DISPLAY:process.env.DISPLAY, XAUTHORITY:process.env.XAUTHORITY,
    TMPDIR:root,XDG_DATA_HOME:join(root,'locali'), XDG_CONFIG_HOME:join(root,'config'),XDG_CACHE_HOME:join(root,'cache')};
  const app = await _electron.launch({executablePath:image || join(modules,'electron/dist/electron'),
    args:['--ozone-platform=x11',...image ? [] : [process.cwd()]],env,timeout:30000});
  try {
    const page = await app.firstWindow({timeout:18000});
    page.setDefaultTimeout(12500);
    const errors = [];
    page.on('pageerror',err => errors.push(err.message));
    await app.evaluate(({shell}) => { shell.openExternal = async href => { globalThis.destination = href; }; });
    const target = sel => page.locator(sel);
    const click = sel => target(sel).first().click();
    async function checkPublished(state,total) {
      await click('#verifiche .verifica__controlla');
      await page.waitForFunction(value => document.querySelector('#verifiche [data-esito]')?.dataset.esito === value,state);
      assert.equal(await target('#n-scansioni').textContent(),String(total));
      assert.equal(await target('#verifiche .verifica__controlla').isEnabled(),true);
    }
    await target('#viste').waitFor();
    await click('#impostazioni');
    if (await target('#modello').isEnabled()) await target('#modello').uncheck();
    await click('#applica');
    await target('#url').fill(site);
    await click('#analizza');
    await page.waitForFunction(host => document.getElementById('dominio').textContent === host,new URL(site).host);
    await click('#wordpress-pannello');
    const axe = await readFile(join(modules,'axe-core/axe.min.js'),'utf8');
    await page.evaluate(axe);
    await target('#wp-collega').waitFor();
    await assess(page,'Collegamento');
    await click('#wp-collega');
    const href = await app.evaluate(() => globalThis.destination);
    assert.ok(href.startsWith(site+'wp-admin/tools.php?page=histeon-seo#collega=HSEO1.'));
    const wp = await adminWindow({app,site,rpc,root,errors,axe});
    await wp.panel.goto(href);
    const print = await target('#wp-impronta').textContent();
    await wp.panel.waitForFunction(value => document.querySelector('#hseo-impronta')?.textContent === 'Impronta · '+value,print);
    await wp.panel.evaluate(axe);
    await assess(wp.panel,'Confronto impronta nel pannello');
    assert.equal(new URL(wp.panel.url()).hash,'');
    assert.equal(await wp.panel.locator('#hseo-code').evaluate(input => input.form.checkValidity()),false);
    await wp.panel.getByRole('checkbox').check();
    assert.equal(await wp.panel.locator('#hseo-code').evaluate(input => input.form.checkValidity()),true);
    await wp.submit('Collega','collega');
    assert.ok((await wp.panel.locator('.hseo__testata').textContent()).includes('Computer collegato · '+print));
    await click('#wp-verifica');
    await page.waitForFunction(() => document.getElementById('wp-esito').textContent.includes('Collegato'));
    assert.match(await target('#wp-gestore').textContent(),/Histeon SEO/);
    await wp.panel.getByRole('button',{name:'Gestore SEO',exact:true}).click();
    assert.equal(await wp.panel.locator('#hseo-gestore').inputValue(),'auto');
    assert.match(await wp.panel.locator('#hseo-impostazioni').textContent(),/Slim SEO/);
    await wp.inspect('gestore-seo');
    await wp.panel.getByRole('button',{name:/Correzioni/}).first().click();
    await click('#wp-chiudi');
    await click('#rilievo-http-404 summary');
    await click('#rilievo-http-404 .prova__correggi');
    await target('#wp-valore').fill(site+'altro/');
    await assess(page,'Proposta');
    if (process.env.FOTO) await page.screenshot({path:join(root,'proposta.png')});
    await click('#wp-invia');
    await page.waitForFunction(() => document.getElementById('wp-esito').textContent.includes('Proposta ricevuta'));
    await click('#wp-apri');
    const dest = await app.evaluate(() => globalThis.destination);
    assert.equal(dest,wp.path);
    await wp.panel.goto(dest);
    await click('#wp-chiudi');
    const before = await rpc({op:'dati'});
    assert.equal(before.testo,start.testo);
    assert.equal(before.codici.length,1);
    await checkPublished('different',1);
    assert.equal(await target('#rilievo-http-404').count(),1);
    await wp.inspect('conferma');
    await wp.panel.getByRole('button',{name:'Collegamento',exact:true}).click();
    assert.equal(await wp.panel.locator('#hseo-connessione').isVisible(),true);
    await wp.panel.getByRole('button',{name:/^Correzioni/}).click();
    await wp.panel.locator('[data-filtro="attesa"]').click();
    assert.equal(await wp.panel.locator('[data-gruppo="attesa"]:visible').count(),1);
    assert.deepEqual(await wp.panel.locator('.hseo__differenze dd').allTextContents(),[site+'rimosso/',site+'altro/']);
    await wp.submit('Applica correzione','applica');
    await checkPublished('match',1);
    await assess(page,'Riscontro della correzione in pagina');
    if (process.env.FOTO) await page.screenshot({path:join(root,'link-verificato.png')});
    await click('#analizza');
    await page.waitForFunction(() => document.getElementById('n-scansioni').textContent === '2');
    assert.equal(await target('#verifiche').isVisible(),false);
    assert.equal(await target('#rilievo-http-404').count(),0);
    await click('[data-view="history"]');
    assert.ok((await target('.storico').textContent()).includes('Da riconfermare'));
    assert.ok((await target('.storico').textContent()).includes('Link non più presenti · 1'));
    await wp.submit('Annulla modifica','annulla');
    assert.equal((await rpc({op:'dati'})).testo,start.testo);
    await click('#analizza');
    await page.waitForFunction(() => document.getElementById('n-scansioni').textContent === '3');
    await target('#rilievo-http-404').waitFor();
    await click('[data-view="pages"]');
    const article = target('.pagine details').filter({hasText:'/guida/'});
    await article.locator('summary').first().click();
    await article.getByRole('button',{name:'Proponi descrizione'}).first().click();
    await click('#wp-modello');
    await target('#modelli[open]').waitFor();
    await target('#mod-client').selectOption('minimax');
    await target('#mod-chat').check();
    await click('#mod-prepara');
    await target('#mod-risposta:visible').waitFor();
    const question = await target('#mod-richiesta').inputValue();
    assert.ok(!question.includes(site) && question.includes('bozza'));
    const bozza = 'Guida pratica al recupero di una pagina rimossa.';
    await target('#mod-risposta').fill(JSON.stringify({richiesta:question.match(/[a-f0-9-]{36}/)[0],bozza}));
    await click('#mod-importa');
    await target('#mod-usa:visible').waitFor();
    if (process.env.FOTO) await page.screenshot({path:join(root,'bozza.png')});
    await click('#mod-usa');
    await target('#wp-valore:visible').waitFor();
    assert.equal(await target('#wp-valore').inputValue(),bozza);
    assert.equal((await rpc({op:'dati'})).head,'');
    await target('#wp-valore').fill('Come recuperare un percorso eliminato dalla guida.');
    await click('#wp-invia');
    await page.waitForFunction(() => document.getElementById('wp-esito').textContent.includes('Proposta ricevuta'));
    await click('#wp-chiudi');
    await wp.panel.goto(dest);
    await wp.submit('Applica correzione','applica');
    await checkPublished('match',3);
    assert.match(await target('#verifiche').textContent(),/Come recuperare un percorso eliminato/);
    if (process.env.FOTO) await page.screenshot({path:join(root,'descrizione-verificata.png')});
    await click('#analizza');
    await page.waitForFunction(() => document.getElementById('n-scansioni').textContent === '4');
    await click('[data-view="history"]');
    assert.ok((await target('.storico').textContent()).includes('Risolti · 1'));
    await wp.panel.locator('[data-filtro="applicate"]').click();
    assert.equal(await wp.panel.locator('.hseo__proposta:visible').count(),1);
    await wp.submit('Annulla modifica','annulla');
    assert.equal((await rpc({op:'dati'})).head,'');
    // Il valore precedente torna in pagina solo dopo la conferma nel pannello.
    await click('#analizza');
    await page.waitForFunction(() => document.getElementById('n-scansioni').textContent === '5');
    await click('[data-view="history"]');
    await page.getByRole('button',{name:'Proponi la descrizione precedente',exact:true}).click();
    await target('#wp-valore:visible').waitFor();
    assert.equal(await target('#wp-valore').inputValue(),'Come recuperare un percorso eliminato dalla guida.');
    assert.equal(await target('#wp-prima').textContent(),'Assente');
    assert.equal(await target('#wp-connessione').evaluate(details => details.open),false);
    await assess(page,'Proposta dallo storico');
    if (process.env.FOTO) await page.screenshot({path:join(root,'valore-precedente.png')});
    await click('#wp-invia');
    await page.waitForFunction(() => document.getElementById('wp-esito').textContent.includes('Proposta ricevuta'));
    await click('#wp-chiudi');
    assert.equal((await rpc({op:'dati'})).head,'');
    await wp.panel.goto(dest);
    await wp.submit('Applica correzione','applica');
    await checkPublished('match',5);
    assert.match((await rpc({op:'dati'})).head,/Come recuperare un percorso eliminato/);
    await wp.panel.locator('[data-filtro="applicate"]').click();
    await wp.submit('Annulla modifica','annulla');
    assert.equal((await rpc({op:'dati'})).head,'');
    await wp.submit('Scollega','scollega');
    await wp.panel.goto(wp.path+'&pagina=prova');
    assert.ok(await wp.panel.getByRole('link',{name:'Tutte le correzioni'}).isVisible());
    await wp.panel.locator('#hseo-title').fill('La guida alla stampa');
    await wp.inspect('pagina-autonoma');
    await wp.submit('Prepara confronto','pagina');
    assert.equal((await rpc({op:'dati'})).meta,'');
    await wp.submit('Applica correzione','applica');
    assert.equal((await rpc({op:'dati'})).titoloSEO,'La guida alla stampa');
    await wp.submit('Annulla modifica','annulla');
    assert.equal((await rpc({op:'dati'})).meta,'');
    assert.deepEqual(errors,[]);
    console.log('Finestra e WordPress · invio, conferma amministrativa, scomparsa del 404, annullamento e ricomparsa verificati. Prove in ' + root);
  } finally { await app.close(); }
}
