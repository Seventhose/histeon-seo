import { generateKeyPairSync, createPrivateKey, createPublicKey, createHash, randomUUID, sign } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cleanUrl, normalizeSite } from '../motore/indirizzi.mjs';
import { SafeHttpClient } from '../motore/librerie.mjs';
import { sampleSite } from '../motore/campione.mjs';

export function siteFor(report) {
  if (!report || report.site === sampleSite) throw new Error('Scegli un rapporto di un sito WordPress.');
  const url = new URL(normalizeSite(report.site));
  const home = report.pages.find(page => page.home && page.kind === 'html');
  if (home) {
    const final = new URL(home.url);
    if (final.hostname.replace(/^www\./,'') !== url.hostname.replace(/^www\./,'') || final.port !== url.port) {
      throw new Error('Il sito di arrivo è diverso da quello selezionato.');
    }
    url.protocol = final.protocol;
    url.host = final.host;
  }
  if (url.protocol !== 'https:' && !['127.0.0.1','localhost','[::1]'].includes(url.hostname)) {
    throw new Error('Per collegare WordPress serve la scansione del sito in HTTPS.');
  }
  if (!url.pathname.endsWith('/')) throw new Error('Scansiona il sito dalla pagina iniziale di WordPress.');
  return url.href;
}

function describe(key, temporary) {
  const x = createPublicKey(key).export({format:'jwk'}).x;
  const digest = createHash('sha256').update(Buffer.from(x,'base64url')).digest('hex').slice(0,20);
  return {code:'HSEO1.' + x, fingerprint:digest.toUpperCase().match(/.{4}/g).join(' '), temporary,
    signature:input => sign(null,Buffer.from(input),key).toString('base64url')};
}

// Chiave privata per sito. I sistemi senza portachiavi usano solo la memoria del processo.
export async function deviceFor(folder,storage,site = '') {
  const secure = folder && storage?.isEncryptionAvailable() && storage.getSelectedStorageBackend?.() !== 'basic_text';
  if (!secure) return describe(generateKeyPairSync('ed25519').privateKey,true);
  const name = 'wp-' + createHash('sha256').update(site).digest('hex').slice(0,32) + '.bin';
  const file = join(folder,name);
  try {
    const bytes = await readFile(file);
    const key = createPrivateKey({key:Buffer.from(storage.decryptString(bytes),'base64'),type:'pkcs8',format:'der'});
    if (key.asymmetricKeyType !== 'ed25519') throw new Error();
    return describe(key,false);
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Il portachiavi non ha aperto il collegamento. Sbloccalo e riprova.');
  }
  const {privateKey} = generateKeyPairSync('ed25519');
  const bytes = storage.encryptString(privateKey.export({type:'pkcs8',format:'der'}).toString('base64'));
  await writeFile(file,bytes,{mode:0o600,flag:'wx'});
  return describe(privateKey,false);
}

export function administration(site,code = '') {
  const admin = new URL('wp-admin/tools.php?page=histeon-seo',site);
  if (code) admin.hash = 'collega=' + code;
  return admin.href;
}

const providers = ['Histeon SEO','Slim SEO','Rank Math','Yoast SEO'];

export function providerInfo(data) {
  // Il ponte 0.1 non dichiarava il gestore. Non inferirlo leggendo il sito.
  if (!Object.hasOwn(data,'provider') && !Object.hasOwn(data,'fields')) return {};
  const {provider,fields} = data;
  if ((!providers.includes(provider) && provider !== '') || !Array.isArray(fields) ||
      fields.length > 2 || new Set(fields).size !== fields.length || (!provider && fields.length) ||
      !fields.every(field => field === 'title' || field === 'description')) {
    throw new Error('Il gestore SEO dichiarato da WordPress non è riconosciuto.');
  }
  return {provider,fields};
}

export function prepareChange(report,input) {
  const site = siteFor(report);
  const field = input?.field;
  const url = input?.url;
  const source = report.pages.find(p => p.url === url);
  if (!source || !url.startsWith(site) || source.kind !== 'html' || source.status !== 200 || typeof input.after !== 'string') {
    throw new Error('La pagina selezionata non appartiene a questo rapporto o non risponde HTTP 200.');
  }
  const after = input.after.trim();
  if (field === 'link') {
    const old = input.old;
    const broken = report.pages.find(p => p.url === old);
    const target = report.pages.find(p => p.url === after);
    if (!broken?.sources?.includes(url) || !(broken.kind === 'redirect' || [404,410].includes(broken.status)) ||
        !old.startsWith(site) || !after.startsWith(site) || !target || target.kind !== 'html' || target.status !== 200 ||
        cleanUrl(after,site)?.href !== after || old === after) {
      throw new Error('Scegli un link rilevato e una pagina interna con risposta HTTP 200.');
    }
    return {field,url,old,after,observed:''};
  }
  if (!['title','description'].includes(field)) throw new Error('Campo non gestito.');
  if (!after || after === source[field] || /[<>\p{Cc}\p{Cf}]|%[a-z0-9_:-]+%|\[[^\]]+\]|\{\{|\}\}/iu.test(after) ||
      [...after].length > (field === 'title' ? 200 : 500)) {
    throw new Error('Inserisci un nuovo testo semplice, senza codice, variabili o ritorni a capo.');
  }
  const change = {field,url,after,observed:(source[field] || '').slice(0,800),old:''};
  if (Object.hasOwn(input,'provider')) {
    if (!providers.includes(input.provider)) throw new Error('Verifica il gestore SEO in WordPress.');
    change.provider = input.provider;
  }
  return change;
}

export function makePacket(device,site,action,change = null,now = Date.now()) {
  const data = {v:1,site,action,change,id:randomUUID(),time:Math.floor(now/1000)};
  const packet = Buffer.from(JSON.stringify(data)).toString('base64url');
  return {packet,signature:device.signature('HSEO1.' + packet)};
}

const descriptions = {
  hseo_auth:'Computer non collegato. Verifica il codice in WordPress e l’orologio del PC.',
  hseo_page:'WordPress non ha trovato una pagina pubblicata e modificabile a questo indirizzo.',
  hseo_link:'Controlla il menu o il modello. Per un blocco Etch o Histeon modifica il link nel builder.',
  hseo_provider:'Gestore o campo non disponibile, oppure descrizione già pubblicata dal tema. Controlla Gestore SEO in WordPress e verifica di nuovo il collegamento.',
  hseo_save:'WordPress non ha confermato il salvataggio. Verifica le proposte nel pannello del sito.',
  hseo_value:'WordPress non può accettare questo valore. Controlla il testo e l’indirizzo.',
  hseo_busy:'Ci sono troppe proposte in attesa oppure WordPress sta già salvando. Riprova dal pannello.',
  hseo_stale:'Il valore della pagina è già cambiato. Aggiorna la scansione.',
  hseo_same:'Il valore è già presente o in attesa di approvazione.'
};

export async function exchange(device,site,action,change = null) {
  const base = new URL(site);
  const local = ['127.0.0.1','localhost','[::1]'].includes(base.hostname);
  if ((!local && base.protocol !== 'https:') || normalizeSite(site) !== site) throw new Error('Indirizzo WordPress non valido.');
  const client = new SafeHttpClient({origin:base.origin,strictOrigin:true,publicOnly:!local,
    credentials:{basicUser:'',basicPassword:'',cookie:''},timeoutMs:15000,delayMs:0,userAgent:'HisteonSEO/0.1'});
  const api = new URL('?rest_route=/histeon-seo/v1/ponte',site);
  const body = makePacket(device,site,action,change);
  let reply;
  try {
    reply = await client.postJson(api,body,{maxBytes:32768});
  } catch {
    throw new Error('WordPress non ha risposto. Verifica HTTPS e la raggiungibilità del sito.');
  }
  if (reply.status === 404 || reply.status >= 300 && reply.status < 400) {
    throw new Error('Connettore non trovato. Controlla che il plugin sia attivo e che il dominio sia quello definitivo.');
  }
  let data;
  try { data = JSON.parse(reply.body.toString('utf8')); }
  catch { throw new Error('Il sito non ha restituito una risposta WordPress leggibile.'); }
  if (reply.status !== 200) {
    const message = typeof data?.code === 'string' && Object.hasOwn(descriptions,data.code) && descriptions[data.code];
    throw new Error(message || 'WordPress ha rifiutato la richiesta. HTTP ' + reply.status + '.');
  }
  if (!data || data.site !== site || data.connected !== true || data.v !== 1 ||
      !Number.isInteger(data.pending) || data.pending < 0 || !Number.isInteger(data.applied) || data.applied < 0 ||
      (action === 'proponi' && (!/^[a-f0-9-]{36}$/.test(data.id) || data.state !== 'pending'))) {
    throw new Error('La risposta del connettore non corrisponde al sito e all’operazione scelti.');
  }
  return {...providerInfo(data),connected:true,pending:data.pending,applied:data.applied,id:action === 'proponi' ? data.id : '',
    state:action === 'proponi' ? 'pending' : 'connected'};
}
