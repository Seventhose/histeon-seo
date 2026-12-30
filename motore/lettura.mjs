import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import { cleanUrl, localHost, parseRobots, sameHost } from './indirizzi.mjs';
import { SafeHttpClient } from './librerie.mjs';
import { pacedReader } from './ritmo.mjs';

export const redirects = new Set([301, 302, 303, 307, 308]);
export const maxPage = 4 * 1024 * 1024;
const noRules = parseRobots('');

export function decoded(response, limit) {
  const {body, headers} = response;
  const encoding = String(headers['content-encoding'] ?? '').toLowerCase();
  const options = {maxOutputLength:limit};
  if (encoding === 'gzip' || (body[0] === 31 && body[1] === 139)) return gunzipSync(body, options);
  if (encoding === 'br') return brotliDecompressSync(body, options);
  if (encoding === 'deflate') return inflateSync(body, options);
  if (encoding && encoding !== 'identity') throw new Error('Formato di compressione sconosciuto.');
  return body;
}

export function failure(error) {
  switch (error?.code) {
    case 'crawl-timeout': return 'Tempo massimo superato';
    case 'crawl-dns-failed': return 'Nome del sito non risolto';
    case 'crawl-private-network': return 'Destinazione di rete non consentita';
    case 'crawl-response-too-large': return 'Documento oltre il limite di lettura';
    default: return 'Risposta non disponibile o illeggibile';
  }
}

function transport(start, signal, delay) {
  const clients = new Map();
  return async (url, maxBytes) => {
    if (!sameHost(url, start)) throw new Error('Indirizzo fuori sito.');
    if (!clients.has(url.origin)) {
      clients.set(url.origin, new SafeHttpClient({
        origin:url.origin, userAgent:'HisteonSEO/0.3', delayMs:delay, timeoutMs:15000,
        strictOrigin:true, publicOnly:!localHost(start.hostname),
        // Il client di Publish ammette l'accesso autenticato. La scansione SEO è sempre anonima.
        credentials:{basicUser:'',basicPassword:'',cookie:''},
        privateOrigin:start.hostname.endsWith('.local'), signal
      }));
    }
    return clients.get(url.origin).get(url, {maxBytes});
  };
}

export function accessSite(start,{
  load, delay = load ? 0 : 400, signal, limited = () => {}, previous,
  note = () => {}, update = () => {}
} = {}) {
  const policies = new Map();
  const robots = [];
  const reader = pacedReader(load ?? transport(start,signal,delay),{delay, signal, limited, previous});
  const {read} = reader;
  async function policyFor(origin) {
    if (policies.has(origin)) return policies.get(origin);
    let at = new URL('/robots.txt', origin);
    let rules;
    for (let hop = 0; hop <= 5; hop++) {
      update('robots', at.href);
      try {
        const response = await read(at, 512 * 1024);
        const status = response.status;
        robots.push({url:at.href, status});
        if (redirects.has(status)) {
          const next = cleanUrl(response.headers.location, at);
          if (!next || !sameHost(next, start)) break;
          at = next;
          continue;
        }
        if ([404,410].includes(status)) rules = noRules;
        else if (status >= 200 && status < 300) {
          const body = decoded(response, 512 * 1024).toString('utf8');
          if (/^\s*<(?:!doctype|html)/i.test(body)) {
            note('Il server restituisce HTML al posto di robots.txt.', false);
            rules = noRules;
          } else rules = parseRobots(body);
        }
        break;
      } catch (error) {
        signal?.throwIfAborted();
        throw new Error('Impossibile leggere robots.txt. ' + failure(error) + '.');
      }
    }
    if (!rules) throw new Error('Scansione fermata. Controlla l’accesso a robots.txt e gli eventuali reindirizzamenti.');
    reader.setDelay(rules.delay);
    policies.set(origin, rules);
    return rules;
  }

  return {reader,read,robots,policies,policyFor};
}
