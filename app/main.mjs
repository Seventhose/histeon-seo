import { app, BrowserWindow, clipboard, dialog, ipcMain, protocol, session, safeStorage, shell } from 'electron';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Archive } from '../motore/archivio.mjs';
import { assets } from '../carta/risorse.mjs';
import { catalog } from '../fonti/mainwp.mjs';
import { available, modelName } from '../fonti/modello.mjs';
import { Service } from './servizio.mjs';
import { configuration, models } from './modelli.mjs';
import { administration, deviceFor, exchange, prepareChange, siteFor } from '../fonti/wordpress.mjs';

const folder = fileURLToPath(new URL('.', import.meta.url));
const root = process.env.XDG_DATA_HOME || join(homedir(), '.local/share');
const data = join(root, 'histeon-seo');
const origin = 'histeon://seo/';
let window;
let service;
let connector;
let loadingSites;
const devices = new Map();
const providers = new Map();

app.setName('Histeon SEO');
app.setPath('userData', join(app.getPath('appData'), 'histeon-seo'));
protocol.registerSchemesAsPrivileged([{scheme:'histeon', privileges:{standard:true, secure:true, supportFetchAPI:true}}]);

function registerFiles() {
  const files = new Map([
    ['index.html', ['text/html; charset=utf-8',join(folder, 'index.html')]],
    ['stile.css', ['text/css; charset=utf-8',join(folder, 'stile.css')]],
    ['percorsi.js', ['text/javascript; charset=utf-8',join(folder, 'percorsi.js')]],
    ['percorsi.mjs', ['text/javascript; charset=utf-8',join(folder, '../motore/percorsi.mjs')]],
    ['storico.js', ['text/javascript; charset=utf-8',join(folder, 'storico.js')]],
    ['vista.js', ['text/javascript; charset=utf-8',join(folder, 'vista.js')]],
    ['diretta.js', ['text/javascript; charset=utf-8',join(folder, 'diretta.js')]],
    ['verifiche.js', ['text/javascript; charset=utf-8',join(folder, 'verifiche.js')]],
    ['modelli.js', ['text/javascript; charset=utf-8',join(folder, 'modelli.js')]],
    ['wordpress.js', ['text/javascript; charset=utf-8',join(folder, 'wordpress.js')]]
  ]);
  for (const [name,source] of assets) {
    const type = name.endsWith('.woff2') ? 'font/woff2' : name.endsWith('.svg') ? 'image/svg+xml' :
      name.endsWith('.css') ? 'text/css; charset=utf-8' : null;
    if (type) files.set(name,[type,source]);
  }
  protocol.handle('histeon', async request => {
    const file = request.url.startsWith(origin) && files.get(request.url.slice(origin.length));
    if (!file) return new Response('', {status:404});
    const [type, path] = file;
    try {
      return new Response(await readFile(path), {headers:{'Content-Type':type, 'X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
    } catch { return new Response('', {status:404}); }
  });
}

function send(type, state) {
  if (window && !window.isDestroyed()) window.webContents.send('state', type, state);
}

function handlers() {
  const handle = (name, action) => ipcMain.handle(name, async (event, ...args) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame ||
        event.senderFrame.url !== origin + 'index.html') throw new Error('Finestra non riconosciuta.');
    return action(...args);
  });
  const idOf = id => {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Rapporto non valido.');
    return id;
  };
  handle('initial', async () => ({...await service.initial(), model:await available() ? modelName : null}));
  handle('catalog', async () => {
    if (!loadingSites) loadingSites = catalog(join(root,'mainwp-linux')).finally(() => { loadingSites = null; });
    return loadingSites;
  });
  handle('view', (site, id, known, against) => {
    if (typeof site !== 'string' || site.length > 2050) throw new Error('Sito non valido.');
    if (known != null && (typeof known !== 'object' || Array.isArray(known) || known.site !== site ||
        typeof known.revision !== 'string' || !/^\d{1,20}\/\d{1,20}$/.test(known.revision) ||
        typeof known.stopped !== 'boolean' || !idOf(known.id) || (known.against !== null && !idOf(known.against)))) {
      throw new Error('Riferimento al rapporto non valido.');
    }
    return service.presentation(site, id == null ? undefined : idOf(id),{
      compact:true,known,against:against === undefined ? undefined : idOf(against)
    });
  });
  handle('start', request => {
    try { return {sites:service.start(request)}; }
    catch (error) { return {error:error.message}; }
  });
  handle('pause', () => {
    try { return {paused:service.pause()}; }
    catch { return {error:'Pausa non salvata. Controlla lo spazio disponibile. La scansione prosegue.'}; }
  });
  handle('resume', () => {
    try { return {sites:service.resume()}; }
    catch { return {error:'Ripresa non riuscita. Controlla l’archivio locale o interrompi la scansione.'}; }
  });
  handle('stop', () => {
    try { service.stop(); return {ok:true}; }
    catch { return {error:'Impossibile aggiornare la coda. Controlla l’archivio locale.'}; }
  });
  handle('advice', id => service.requestAdvice(idOf(id)));
  handle('stop-advice', id => service.stopAdvice(idOf(id)));
  handle('models',(action,input) => connector.handle(action,input));
  handle('wordpress', async (id,command,proposal) => {
    try {
      if (!['info','collega','pannello','stato','invia'].includes(command)) return {error:'Operazione sconosciuta.'};
      const report = service.archive.read(idOf(id));
      const site = siteFor(report);
      if (!devices.has(site)) devices.set(site,deviceFor(data,safeStorage,site).catch(() => {
        devices.delete(site);
        throw new Error('Il portachiavi non è accessibile. Sbloccalo e riprova.');
      }));
      const device = await devices.get(site);
      if (command === 'info') return {site,code:device.code,fingerprint:device.fingerprint,temporary:device.temporary,...providers.get(site)};
      if (command === 'collega' || command === 'pannello') {
        const path = administration(site,command === 'collega' ? device.code : '');
        await shell.openExternal(path).catch(() => { throw new Error('Apertura del browser non riuscita.'); });
        return {opened:true};
      }
      const remember = reply => {
        if (Object.hasOwn(reply,'provider')) providers.set(site,{provider:reply.provider,fields:reply.fields});
        else providers.delete(site);
        return reply;
      };
      if (command === 'stato') return remember(await exchange(device,site,'stato'));
      if (service.archive.history(report.site)[0]?.id !== id) return {error:'Apri il rapporto più recente prima di inviare una proposta.'};
      const change = prepareChange(report,proposal);
      const dest = providers.get(site);
      if (dest && change.field !== 'link') {
        if (!dest.fields.includes(change.field) || (change.provider && change.provider !== dest.provider)) {
          return {error:'Il campo o il gestore è cambiato. Verifica di nuovo il collegamento.'};
        }
        change.provider = dest.provider;
      }
      const reply = remember(await exchange(device,site,'proponi',change));
      if (change.field !== 'link' && reply.provider) change.provider = reply.provider;
      try {
        const entry = service.recordChange(report,change);
        send('proposed',{reportId:report.id,entry});
        return {...reply,recorded:true};
      } catch {
        // Il sito ha già ricevuto la proposta, anche se il disco locale è pieno.
        return {...reply,recorded:false};
      }
    } catch (error) {
      return {error:error.message?.slice(0,240) || 'Operazione WordPress non riuscita.'};
    }
  });
  handle('verify', async (reportId,id) => {
    try { return {result:await service.verify(idOf(reportId),idOf(id))}; }
    catch (error) {
      if (error.name === 'AbortError') return {canceled:true};
      return {error:'Verifica non completata. Controlla il rapporto e riprova dopo la scansione.'};
    }
  });
  handle('cancel-verification', id => service.cancelVerification(idOf(id)));
  handle('export', async (id,filter) => {
    let source;
    const comparison = filter !== undefined;
    try {
      if (comparison) idOf(filter?.against);
      source = service.exportData(idOf(id),filter);
    } catch {
      return {error:comparison ? 'Riapri il confronto e controlla i filtri prima di esportare.' : 'Rapporto non disponibile.'};
    }
    const prefix = comparison ? 'histeon-seo-variazioni-' : 'histeon-seo-';
    const name = prefix + new URL(source.site).hostname + '-' + source.finished.slice(0,10) + '.csv';
    const title = comparison ? 'Esporta variazioni' : 'Esporta interventi';
    try {
      const result = await dialog.showSaveDialog(window, {title, defaultPath:name, filters:[{name:'CSV', extensions:['csv']}]});
      if (result.canceled) return {};
      await writeFile(result.filePath, source.content, {mode:0o600, flag:'wx'});
      return {saved:true};
    } catch (error) {
      return {error:error.code === 'EEXIST' ? 'Scegli un nome di file libero.' : 'Salvataggio non completato. Controlla il file e lo spazio disponibile.'};
    }
  });
}

function saveOnExit(event) {
  try { service?.pause(); }
  catch {
    event.preventDefault();
    dialog.showErrorBox('Scansione in corso','Pausa non salvata. Controlla lo spazio disponibile oppure interrompi la scansione prima di uscire.');
  }
}

async function start() {
  await app.whenReady();
  await mkdir(data, {recursive:true, mode:0o700});
  service = new Service(new Archive(join(data, 'scansioni.sqlite')), send);
  connector = models({data,archive:service.archive,config:await configuration(app.isPackaged),
    notify:state => send('models',state),copy:text => clipboard.writeText(text)});
  registerFiles();
  handlers();
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  window = new BrowserWindow({
    title:'Histeon SEO', width:1440, height:930, minWidth:360, minHeight:560,
    icon:join(folder,'icona.png'),
    backgroundColor:'#fbf9f5', show:false, autoHideMenuBar:true,
    webPreferences:{preload:join(folder, 'preload.cjs'), sandbox:true, contextIsolation:true, nodeIntegration:false, webSecurity:true}
  });
  window.removeMenu();
  window.on('close',saveOnExit);
  window.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  await window.loadURL(origin + 'index.html');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit',saveOnExit);
  app.once('will-quit', () => { connector?.close(); service?.close(); });
  start().catch(() => {
    dialog.showErrorBox('Histeon SEO', 'Avvio non riuscito. Controlla i file dell’app e la cartella dei dati locali.');
    app.quit();
  });
}
