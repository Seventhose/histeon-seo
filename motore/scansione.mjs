import { randomUUID } from 'node:crypto';
import { accessSite, decoded, redirects, maxPage, failure } from './lettura.mjs';
import { cleanUrl, inScope, normalizeSite, parseRobots, sameHost } from './indirizzi.mjs';
import { sitemapLocs } from './librerie.mjs';
import { readDocument } from './documento.mjs';
import { collectPages } from './ritmo.mjs';
import { track } from './avanzamento.mjs';
import { checkResume } from './ripresa.mjs';
import { evaluate } from './controlli.mjs';

export { normalizeSite, parseRobots };
const maxMap = 12 * 1024 * 1024;

function xmlMap(bytes) {
  const xml = bytes.toString('utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[([\s\S]*?)]]>/g, '$1');
  const index = /<(?:\w+:)?sitemapindex[\s>]/i.test(xml);
  const type = index ? 'sitemapindex' : 'urlset';
  const root = xml.match(new RegExp('<((?:[\\w-]+:)?' + type + ')(?:\\s|>)', 'i'));
  if (!root || !xml.includes('</' + root[1] + '>')) throw new Error('Sitemap XML non leggibile.');
  // Nei file multimediali image:loc e video:loc non sono URL di pagine.
  const prefix = root[1].slice(0, -type.length);
  const prepared = prefix ? xml.replaceAll('<' + prefix + 'loc>', '<loc>').replaceAll('</' + prefix + 'loc>', '</loc>') : xml;
  return {index, urls:sitemapLocs(Buffer.from(prepared), new URL('https://mappa.test/sitemap.xml'))};
}

function totals(pages, issues, coverage) {
  const count = test => pages.filter(test).length;
  return {
    ...coverage,
    noindex:count(p => p.noindex),
    inMap:count(p => p.inMap),
    inWordPress:count(p => p.inWordPress),
    issues:issues.length,
    affected:new Set(issues.flatMap(group => group.items.map(item => item.url))).size,
    high:issues.filter(item => item.priority === 'Alta').length
  };
}

export async function scan(input, options = {}) {
  const site = normalizeSite(input);
  const start = new URL(site);
  const {limit = 5000, delay = options.read ? 0 : 400, parallel = 3, signal, progress = () => {}, wordpress = true} = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20000) throw new Error('Scegli un limite tra 1 e 20.000 URL.');
  if (!Number.isInteger(parallel) || parallel < 1 || parallel > 3) throw new Error('Da una a tre letture contemporanee.');
  if (!Number.isInteger(delay) || delay < 0 || delay > 300000) throw new Error('Intervallo di lettura non valido.');
  const saved = options.resume;
  const recent = saved && checkResume(saved,start,limit,wordpress);
  const began = Date.now();
  let created = began;
  let previousTime = 0;
  let resumed = 0;
  const queue = new Map();
  const entries = [];
  const pages = [];
  const live = track(pages);
  const maps = new Map();
  const notices = new Set();
  let outside = 0;
  let filtered = 0;
  let partial = false;
  let beyondLimit = false;
  let stop = false;
  let inventory = null;
  let wpEndpoint;
  let nextMap = 0;
  let total = 1;
  let phase = 'start';
  const {reader,read,robots,policies,policyFor} = accessSite(start,{
    load:options.read, delay, signal, note, update, limited:() => { stop = true; }, previous:saved
  });

  // Si serializza soltanto su richiesta. Le risposte in volo non hanno
  // ancora modificato la coda e verranno richieste di nuovo alla ripresa.
  options.capture?.(() => {
    if (stop) throw new Error('Il sito ha chiesto di interrompere la scansione.');
    if (phase === 'start') return saved ?? null;
    return {
      version:1, site, limit, wordpress, created, phase, saved:Date.now(),
      elapsed:Date.now()-began+previousTime, interval:reader.interval,
      queue:entries, done:pages.length, live:live(), notices:[...notices], outside, filtered, partial, beyondLimit,
      maps:[...maps.values()], nextMap, inventory, total, endpoint:wpEndpoint?.href,
      policies:[...policies].map(([origin,rules]) => [origin,rules.fingerprint])
    };
  });

  function note(message, incomplete = true) {
    if (incomplete) partial = true;
    if (notices.size < 30) notices.add(message);
  }

  function update(phase, url) {
    signal?.throwIfAborted();
    progress({phase, url, done:pages.length, found:queue.size, limit, resumed, live:live(),
      elapsed:Date.now()-began+previousTime, interval:reader.interval});
    signal?.throwIfAborted();
  }

  function enqueue(url, source, via, label = '') {
    if (!url) { filtered++; return; }
    if (!sameHost(url, start)) { outside++; return; }
    if (!inScope(url, start) && via !== 'start') { filtered++; return; }
    let entry = queue.get(url.href);
    if (!entry) {
      if (queue.size >= limit) { beyondLimit = true; return; }
      entry = {url:url.href, sources:[], inMap:false, fromRedirect:false, via, status:null, kind:'pending'};
      queue.set(url.href, entry);
      entries.push(entry);
    }
    if (via === 'map') {
      entry.inMap = true;
      entry.sitemap ??= source;
    }
    if (via === 'wordpress') entry.inWordPress = true;
    if (via === 'redirect') entry.fromRedirect = true;
    if (via === 'link' && source && source !== url.href) {
      entry.linkCount = (entry.linkCount ?? 0) + 1;
      if (entry.sources.length < 50 && (entry.sourceLength ?? 0) + source.length <= 4500) {
        entry.sources.push(source);
        entry.sourceLength = (entry.sourceLength ?? 0) + source.length;
        if (entry.sources.length <= 6) (entry.labels ??= []).push(label);
      }
      else entry.moreSources = true;
    }
  }

  function addMap(raw, parent, required) {
    const url = cleanUrl(raw, parent);
    if (!url || !sameHost(url, start)) {
      if (required) note('Una sitemap dichiarata è esterna o ha un indirizzo non utilizzabile.');
      return;
    }
    if (!maps.has(url.href)) {
      if (maps.size >= 100) {
        note('Raggiunto il limite di 100 sitemap.');
        return;
      }
      maps.set(url.href, {url:url.href, required, status:null, count:0});
    }
  }

  async function visitMap(map) {
    let url = new URL(map.url);
    for (let hop = 0; hop <= 5; hop++) {
      update('sitemap', url.href);
      try {
        const policy = await policyFor(url.origin);
        if (!policy.allows(url.pathname + url.search)) {
          map.error = 'Esclusa da robots.txt';
          if (map.required) note('Una sitemap dichiarata è esclusa da robots.txt.');
          return;
        }
        const response = await read(url, maxMap);
        map.status = response.status;
        if (redirects.has(map.status)) {
          const next = cleanUrl(response.headers.location, url);
          if (!next || !sameHost(next, start)) throw new Error();
          url = next;
          continue;
        }
        if (map.status === 429) { stop = true; note('Scansione interrotta dal server con HTTP 429. Riprova più tardi.'); return; }
        if (map.status !== 200) {
          if (map.required || map.status >= 500) note('Una sitemap ha risposto con HTTP ' + map.status + '.');
          return;
        }
        const data = xmlMap(decoded(response, maxMap));
        map.count = data.urls.length;
        map.index = data.index;
        map.valid = true;
        for (const raw of data.urls) {
          if (data.index) addMap(raw, url, true);
          else enqueue(cleanUrl(raw, url), url.href, 'map');
        }
        return;
      } catch {
        signal?.throwIfAborted();
        break;
      }
    }
    map.error = 'Sitemap non leggibile';
    if (map.required) note('Una sitemap dichiarata è illeggibile o irraggiungibile.');
  }

  async function readInventory() {
    if (!wordpress || !wpEndpoint || stop || beyondLimit) return;
    const policy = await policyFor(wpEndpoint.origin);
    inventory ??= {pages:0, entries:0, complete:false};
    const max = Math.min(200, Math.ceil(limit / 100) + 1);
    for (let i = inventory.pages+1; i <= total && i <= max && !beyondLimit; i++) {
      const url = new URL(wpEndpoint);
      if (url.search) url.searchParams.set('rest_route','/wp/v2/search');
      else url.pathname += 'wp/v2/search';
      url.searchParams.set('type','post');
      url.searchParams.set('per_page','100');
      url.searchParams.set('_fields','url');
      url.searchParams.set('page',String(i));
      if (!policy.allows(url.pathname + url.search)) {
        inventory.error = 'Escluso da robots.txt';
        break;
      }
      update('wordpress', url.href);
      try {
        const response = await read(url, 1024 * 1024);
        if (response.status === 429) {
          stop = true;
          note('Scansione interrotta dal server con HTTP 429. Riprova più tardi.');
        }
        if (response.status !== 200) {
          inventory.error = 'HTTP ' + response.status;
          break;
        }
        if (!/application\/json/i.test(response.headers['content-type'] ?? '')) throw new Error();
        const results = JSON.parse(decoded(response, 1024 * 1024).toString('utf8'));
        if (!Array.isArray(results) || results.length > 100 || results.some(row => typeof row?.url !== 'string')) throw new Error();
        const count = Number(response.headers['x-wp-totalpages']);
        if (Number.isSafeInteger(count) && count >= 0) total = Math.min(201,Math.max(1,count));
        else if (results.length === 100) total = i+1;
        else total = i;
        inventory.pages++;
        inventory.entries += results.length;
        for (const row of results) enqueue(cleanUrl(row.url,wpEndpoint), null, 'wordpress');
        if (i >= total) inventory.complete = true;
      } catch {
        signal?.throwIfAborted();
        inventory.error = 'Risposta non leggibile';
        break;
      }
    }
    if (!inventory.complete && !stop && !beyondLimit) {
      if (inventory.error) note('Elenco pubblico WordPress non disponibile per intero. ' + inventory.error + '.', inventory.pages > 0);
      else note('Elenco pubblico WordPress più esteso del limite di lettura.');
    }
  }

  async function fetchPage(page) {
    const url = new URL(page.url);
    const policy = await policyFor(url.origin);
    if (stop) return null;
    update('pages',page.url);
    if (!policy.allows(url.pathname + url.search)) return {blocked:true};
    try {
      const response = await read(url,maxPage);
      signal?.throwIfAborted();
      return response && {response};
    } catch (error) {
      signal?.throwIfAborted();
      return {error};
    }
  }

  function accept(page,result) {
    pages.push(page);
    const url = new URL(page.url);
    if (result.blocked) {
      page.kind = 'blocked';
      if (page.url === site) note('La pagina iniziale è esclusa da robots.txt.');
      return;
    }
    try {
      if (result.error) throw result.error;
      const {response} = result;
      const {status, headers, body} = response;
      page.status = status;
      page.bytes = body.length;
      page.type = String(headers['content-type'] ?? '').split(';')[0].trim().toLowerCase().slice(0, 100);
      if (redirects.has(status)) {
        page.kind = 'redirect';
        const destination = cleanUrl(headers.location, url);
        page.location = destination?.href ?? '';
        if (!destination && headers.location) {
          try {
            const target = new URL(headers.location,url);
            page.filteredRedirect = ['https:','http:'].includes(target.protocol) && !target.username && !target.password;
          } catch { /* Il controllo segnala l'intestazione non valida. */ }
          if (page.filteredRedirect) filtered++;
        }
        if (destination) enqueue(destination, page.url, 'redirect');
        if (page.url === site && (!destination || !inScope(destination, start))) note('La pagina iniziale rimanda fuori dal perimetro scelto.');
        return;
      }
      if (status >= 400) {
        page.kind = 'http-error';
        if (status === 429) {
          stop = true;
          note('Il server ha risposto HTTP 429. Riprova più tardi.');
        } else if (status >= 500 || page.url === site) note('Alcune pagine non sono risultate disponibili.');
        return;
      }
      if (!['text/html', 'application/xhtml+xml'].includes(page.type) && (page.type || !/^\s*<(?:!doctype|html)/i.test(body.toString('utf8', 0, 500)))) {
        page.kind = 'resource';
        if (page.home) note('La pagina iniziale non ha restituito un documento HTML.');
        return;
      }
      const {facts, links, base, tooManyLinks, wordpress:isWP, rest} = readDocument(decoded(response, maxPage), url, headers);
      Object.assign(page, facts, {kind:'html'});
      if (page.emptyWithScripts) note('Almeno una pagina include script senza testo o link nell’HTML ricevuto. Verifica il contenuto dopo l’esecuzione di JavaScript.');
      if (page.home && isWP) {
        const root = new URL(start.pathname.endsWith('/') ? start.pathname : './', url);
        // Interroga soltanto l'indice pubblico del sito scelto, mai una rotta arbitraria.
        const endpoint = new URL('wp-json/',root);
        if (rest === root.href + '?rest_route=/') wpEndpoint = new URL(rest);
        else if (!rest || rest === endpoint.href) wpEndpoint = endpoint;
      }
      if (tooManyLinks) note('Almeno una pagina supera il limite di 10.000 link distinti.');
      const seen = new Set();
      for (const [raw,label] of links) {
        const link = cleanUrl(raw, base);
        if (!link || seen.has(link.href)) { if (!link) filtered++; continue; }
        seen.add(link.href);
        enqueue(link, page.url, 'link', label);
      }
      if (page.canonical) enqueue(new URL(page.canonical), page.url, 'canonical');
    } catch (error) {
      signal?.throwIfAborted();
      page.kind = 'error';
      page.error = failure(error);
      note('Alcuni indirizzi non hanno restituito un documento leggibile.');
    }
  }

  await policyFor(start.origin);
  let unchanged = recent;
  if (recent) {
    for (const [origin,hash] of saved.policies) {
      const policy = await policyFor(origin);
      if (hash !== policy.fingerprint) { unchanged = false; break; }
    }
  }
  if (unchanged) {
    for (const page of saved.queue) {
      queue.set(page.url,page);
      entries.push(page);
      if (page.kind !== 'pending') pages.push(page);
    }
    for (const map of saved.maps) maps.set(map.url,map);
    for (const notice of saved.notices) notices.add(notice);
    ({created, outside, filtered, partial, beyondLimit, inventory, phase, nextMap, total} = saved);
    resumed = saved.done;
    previousTime = saved.elapsed;
    if (saved.endpoint) wpEndpoint = new URL(saved.endpoint);
  } else {
    if (saved) {
      note(recent ? 'Le regole di robots.txt sono cambiate. Il sito è stato riesaminato dall’inizio.' :
        'I dati in pausa risalgono a più di 24 ore fa. Il sito è stato riesaminato dall’inizio.',false);
      // Se un’altra origine ha cambiato direttive, non ne usiamo le
      // sitemap fino a quando la nuova scansione non la incontra.
      for (const origin of policies.keys()) if (origin !== start.origin) policies.delete(origin);
    }
    enqueue(start, null, 'start');
    // La home precede le sitemap anche se l’inventario supera il limite scelto.
    let home = queue.get(site);
    for (let i = 0; i <= 10 && home?.kind === 'pending' && !stop; i++) {
      home.home = true;
      const result = await fetchPage(home);
      signal?.throwIfAborted();
      if (!result) break;
      accept(home,result);
      if (home.kind !== 'redirect') break;
      const next = queue.get(home.location);
      if (!next || next.home) break;
      home = next;
    }
    let declared = false;
    for (const [origin,policy] of policies) {
      if (policy.maps.length) declared = true;
      for (const raw of policy.maps) addMap(raw, origin, true);
    }
    if (!declared && !stop) {
      const root = new URL(start.pathname.endsWith('/') ? start.pathname : './', home.url);
      for (const filename of ['sitemap.xml','sitemap_index.xml','wp-sitemap.xml']) {
        addMap(filename, root, false);
      }
    }
    phase = 'sitemap';
  }
  if (phase === 'sitemap') {
    let index = 0;
    for (const map of maps.values()) {
      if (index++ < nextMap) continue;
      if (stop || beyondLimit) break;
      if (map.required || ![...maps.values()].some(m => m.valid && !m.required)) await visitMap(map);
      nextMap = index;
    }
    const declared = [...maps.values()].some(map => map.required);
    if (![...maps.values()].some(map => map.valid)) {
      note('Nessuna sitemap leggibile trovata. Il rapporto copre gli indirizzi individuati dalle altre fonti.', declared);
    }
    phase = 'wordpress';
  }
  if (phase === 'wordpress') {
    await readInventory();
    phase = 'pages';
  }
  await collectPages({
    entries,offset:pages.length,parallel,signal,ready:page => !reader.serial && policies.has(new URL(page.url).origin),
    fetch:fetchPage,accept,stopped:() => stop
  });
  if (beyondLimit) note('Raggiunto il limite di ' + limit.toLocaleString('it-IT') + ' URL. Aumentalo per proseguire la verifica.');
  update('analysis', site);
  const issues = evaluate(pages, site, partial);
  for (const page of pages) {
    delete page.digest;
    delete page.sourceLength;
  }
  return {
    id:randomUUID(), site, finished:new Date().toISOString(), duration:Date.now()-began+previousTime, limit, resumed, started:new Date(created).toISOString(),
    partial, notices:[...notices], robots, maps:[...maps.values()].filter(m => m.required || m.status !== null || m.error),
    inventory, outside, filtered, pages, issues, totals:totals(pages, issues, live().totals), pending:queue.size-pages.length
  };
}
