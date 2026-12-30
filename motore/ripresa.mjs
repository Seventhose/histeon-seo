import { cleanUrl, inScope, sameHost } from './indirizzi.mjs';

const kinds = new Set(['blocked','error','html','http-error','resource','redirect']);
const count = (value,max) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const day = 86400000;

function validState(data,start,limit,wordpress) {
  if (data.version !== 1 || data.site !== start.href || data.limit !== limit || data.wordpress !== wordpress ||
      !['sitemap','wordpress','pages'].includes(data.phase) ||
      !Array.isArray(data.queue) || !data.queue.length || data.queue.length > limit ||
      !count(data.done,data.queue.length) || !data.done || data.queue[0]?.url !== start.href ||
      !count(data.saved,Date.now()+60000) || !count(data.created,data.saved) ||
      !count(data.elapsed,Number.MAX_SAFE_INTEGER) || !count(data.interval,300000) ||
      !count(data.filtered,Number.MAX_SAFE_INTEGER) || !count(data.outside,Number.MAX_SAFE_INTEGER) ||
      typeof data.partial !== 'boolean' || typeof data.beyondLimit !== 'boolean' ||
      !Array.isArray(data.notices) || data.notices.length > 30 || data.notices.some(s => typeof s !== 'string' || s.length > 2048) ||
      !Array.isArray(data.maps) || !count(data.maps.length,100) || !count(data.nextMap,data.maps.length) ||
      !Array.isArray(data.policies) || !data.policies.length || data.policies.length > 4 || data.policies[0]?.[0] !== start.origin) return false;
  function local(raw) {
    const url = cleanUrl(raw,start);
    return url && url.href === raw && sameHost(url,start) ? url : null;
  }
  for (const [origin,hash] of data.policies) {
    const root = local(origin+'/');
    if (!root || root.origin !== origin || typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) return false;
  }
  const found = new Set();
  for (const [i,page] of data.queue.entries()) {
    const url = local(page.url);
    if (!url || found.has(page.url) || (i && !inScope(url,start)) ||
        (i < data.done ? !kinds.has(page.kind) : page.kind !== 'pending') ||
        !Array.isArray(page.sources) || page.sources.length > 50) return false;
    found.add(page.url);
  }
  if (data.queue.some(page => page.sources.some(raw => !found.has(raw)))) return false;
  if (data.maps.some(map => !local(map.url) || typeof map.required !== 'boolean')) return false;
  if (data.inventory && (!count(data.inventory.pages,200) || !count(data.inventory.entries,20000))) return false;
  if (!count(data.total,201)) return false;
  if (data.endpoint) {
    const last = data.queue.slice(0,data.done).find(page => page.home && page.kind === 'html');
    if (!last) return false;
    const root = new URL(start.pathname.endsWith('/') ? start.pathname : './',last.url);
    if (![root.href+'?rest_route=/',new URL('wp-json/',root).href].includes(data.endpoint)) return false;
  }
  return true;
}

export function checkResume(data,start,limit,wordpress) {
  try {
    if (validState(data,start,limit,wordpress)) {
      return Date.now() - Math.min(data.saved,data.created) < day;
    }
  } catch { /* Non usare informazioni incomplete o alterate nell'archivio. */ }
  throw new Error('Dati della scansione in pausa non validi.');
}
