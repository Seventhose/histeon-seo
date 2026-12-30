import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { isPrivateAddress } from './librerie.mjs';

export function localHost(host) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(host) || host.endsWith('.local');
}

const privatePath = /(?:^|\/)(?:wp-admin|wp-login\.php|wp-cron\.php|xmlrpc\.php|wp-json|wp-comments-post\.php|logout|signout|customer-logout|reset-password|lost-password|carrello|cart|checkout|my-account|mio-account|order-pay|order-received|unsubscribe|disiscriviti|cgi-bin|\.git|\.env)(?:\/|$)/i;
const staticFile = /\.(?:png|jpe?g|gif|webp|svg|avif|ico|mp[34]|mov|ogg|wav|webm|m4a|pdf|zip|gz|tar|rar|exe|docx?|xlsx?|pptx?|woff2?|ttf|css|m?js|xml|json|rss|ics|csv|epub)$/i;
const tracking = /^(?:utm_.+|gclid|fbclid|msclkid|mc_cid|mc_eid|_ga|ref_src)$/i;
// Limita i parametri dinamici ai permalink e alla paginazione di lettura.
const numeric = /^(?:p|page_id|cat|paged|page|product-page|attachment_id|author|pagenum)$/i;

function decodedPath(url) {
  const decoded = decodeURIComponent(url.pathname);
  if (/[\\\u0000-\u001f\u007f]/u.test(decoded) || /(?:^|\/)\.\.(?:\/|$)/.test(decoded)) throw new Error('Percorso non valido.');
  return decoded;
}

export function normalizeSite(input) {
  if (typeof input !== 'string' || input.length > 2000 || !input.trim()) throw new Error('Inserisci l’indirizzo del sito.');
  let url;
  try {
    const raw = input.trim();
    url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    if (/^[a-z][\w+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw) && !/^[\w.-]+:\d+(?:\/|$)/.test(raw)) throw new Error();
    if (url.username || url.password || url.search || !url.hostname || privatePath.test(decodedPath(url))) throw new Error();
    if (!localHost(url.hostname)) {
      const ip = url.hostname.replace(/^\[|\]$/g, '');
      if (isIP(ip) ? isPrivateAddress(ip) : !url.hostname.includes('.')) throw new Error();
      if (url.port) throw new Error();
    }
  } catch {
    throw new Error('Inserisci un indirizzo HTTP o HTTPS pubblico senza credenziali o parametri, oppure un sito locale.');
  }
  url.hash = '';
  if (!url.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(url.pathname)) url.pathname += '/';
  return url.href;
}

export function sameHost(url, start) {
  if (localHost(start.hostname)) return url.origin === start.origin;
  const name = host => host.toLowerCase().replace(/^www\./, '');
  return name(url.hostname) === name(start.hostname) && !url.port &&
    (start.protocol !== 'https:' || url.protocol === 'https:');
}

export function cleanUrl(raw, parent) {
  if (typeof raw !== 'string' || raw.length > 2048 || !raw.trim() || raw.trim().startsWith('#')) return null;
  try {
    const url = new URL(raw, parent);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.href.length > 2048) return null;
    url.hash = '';
    if (privatePath.test(decodedPath(url))) return null;
    for (const name of [...url.searchParams.keys()]) {
      if (tracking.test(name)) url.searchParams.delete(name);
      else if (numeric.test(name) && url.searchParams.getAll(name).every(value => /^\d{1,10}$/.test(value))) continue;
      else if (name === 'lang' && url.searchParams.getAll(name).every(value => /^[a-z]{2}(?:[-_][a-z]{2})?$/i.test(value))) continue;
      else return null;
    }
    return url;
  } catch {
    return null;
  }
}

export function inScope(url, start) {
  if (!sameHost(url, start)) return false;
  const base = start.pathname.endsWith('/') ? start.pathname : start.pathname.slice(0, start.pathname.lastIndexOf('/') + 1);
  return url.pathname.startsWith(base) && !staticFile.test(url.pathname) && !/\/(?:feed|trackback)\/?$/i.test(url.pathname);
}

function normalizedPath(value) {
  return value.replace(/%[a-f0-9]{2}/gi, code => {
    const c = String.fromCharCode(parseInt(code.slice(1), 16));
    return /[a-z0-9._~-]/i.test(c) ? c : code.toUpperCase();
  }).replace(/[^\x00-\x7f]/gu, c => encodeURIComponent(c));
}

// L’asterisco è l’unico jolly. Una sequenza di confronti evita espressioni regolari fornite dal sito.
function matches(path, rule) {
  const exact = rule.endsWith('$');
  const chunks = (exact ? rule.slice(0, -1) : rule).split('*');
  if (chunks.length === 1) return exact ? path === chunks[0] : path.startsWith(chunks[0]);
  if (!path.startsWith(chunks[0])) return false;
  let offset = chunks[0].length;
  for (let i = 1; i < chunks.length; i++) {
    const part = chunks[i];
    if (exact && i === chunks.length - 1) return path.endsWith(part) && path.length - part.length >= offset;
    const found = path.indexOf(part, offset);
    if (found < 0) return false;
    offset = found + part.length;
  }
  return true;
}

export function parseRobots(text) {
  const groups = [];
  const maps = [];
  let group;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const value = line.split('#', 1)[0].trim();
    const colon = value.indexOf(':');
    if (colon < 1) continue;
    const key = value.slice(0, colon).trim().toLowerCase();
    const data = value.slice(colon + 1).trim();
    if (key === 'sitemap' && data) maps.push(data);
    if (key === 'user-agent') {
      if (!group || group.hasRules) {
        group = {agents:[], rules:[], hasRules:false, delay:0};
        groups.push(group);
      }
      group.agents.push(data.toLowerCase());
    } else if (group && key === 'crawl-delay' && /^\d+(?:\.\d+)?$/.test(data)) {
      group.hasRules = true;
      group.delay = Math.max(group.delay,Math.ceil(Number(data)*1000));
    } else if (group && ['allow','disallow'].includes(key)) {
      group.hasRules = true;
      if (data) group.rules.push({pattern:normalizedPath(data), allow:key === 'allow'});
    }
  }
  const exact = groups.filter(g => g.agents.includes('histeonseo'));
  const selected = exact.length ? exact : groups.filter(g => g.agents.includes('*'));
  const rules = selected.flatMap(g => g.rules).sort((a,b) => b.pattern.length - a.pattern.length || Number(b.allow) - Number(a.allow));
  const delay = selected.reduce((max,g) => Math.max(max,g.delay),0);
  const fingerprint = createHash('sha256').update(JSON.stringify([rules,maps,delay])).digest('hex');
  return {
    maps, delay, fingerprint,
    allows(raw) {
      const path = normalizedPath(raw);
      return rules.find(rule => matches(path, rule.pattern))?.allow ?? true;
    }
  };
}
