import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { scan, normalizeSite, parseRobots } from '../motore/scansione.mjs';
import { compare, Archive } from '../motore/archivio.mjs';

function html(title, body = '', head = '') {
  return '<!doctype html><html lang="it"><head><title>' + title + '</title>' + head +
    '</head><body><h1>' + title + '</h1>' + body + '</body></html>';
}

async function fixture(t) {
  const requests = [];
  let fixed = false;
  const server = createServer((req, res) => {
    requests.push(req.url);
    const origin = 'http://' + req.headers.host;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    switch (req.url) {
      case '/robots.txt':
        res.setHeader('content-type', 'text/plain');
        return res.end('User-agent: *\nDisallow: /privata\nSitemap: ' + origin + '/indice.xml');
      case '/indice.xml':
        res.setHeader('content-type', 'application/xml');
        return res.end('<sitemapindex><sitemap><loc>' + origin + '/url.xml.gz</loc></sitemap></sitemapindex>');
      case '/url.xml.gz':
        res.setHeader('content-type', 'application/gzip');
        return res.end(gzipSync('<urlset><url><loc>' + origin + '/solo-mappa</loc><image:image><image:loc>' + origin + '/foto.jpg</image:loc></image:image></url><url><loc>' + origin + '/riservato</loc></url></urlset>'));
      case '/':
        return res.end(html('Indice', '<a href="/libri/">Libri</a><a href="/manca">Guida</a>' +
          '<a href="/libri/#cap">Capitolo</a><a href="/privata">Area</a><a href="/vecchio">Vecchio</a>' +
          '<a href="http://127.0.0.1:8021/">Altro</a><a href="/?add-to-cart=4">Carrello</a>' +
          '<a href="/?token=valore-prova">Escluso</a><a href="/wp-admin/">Admin</a><a href="/ciclo">Ciclo</a>'));
      case '/libri/':
        return res.end(html('Indice', '<img src="/copertina.jpg"><img alt="" src="/decoro.jpg"><a href="../manca">Guida</a>', '<link rel="canonical" href="/manca">'));
      case '/manca':
        if (fixed) return res.end(html('Guida'));
        res.statusCode = 404;
        return res.end('Assente');
      case '/riservato':
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        return res.end(html('Riservato'));
      case '/vecchio':
        res.writeHead(301, {location:'/libri/'});
        return res.end();
      case '/ciclo':
        res.writeHead(302, {location:'/ciclo'});
        return res.end();
      case '/solo-mappa':
        return res.end(html('Archivio'));
      default:
        res.statusCode = 404;
        return res.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return {url:'http://127.0.0.1:' + server.address().port + '/', requests, fix: () => { fixed = true; }};
}

test('link, sitemap compresse, confini, direttive, canonical e prove', async t => {
  const site = await fixture(t);
  const report = await scan(site.url, {delay:0});
  const issue = code => report.issues.find(item => item.code === code);
  const page = path => report.pages.find(item => item.url === site.url + path);
  assert.equal(page('solo-mappa').status, 200);
  assert.equal(page('riservato').noindex, true);
  assert.equal(page('libri/').missingAlt, 1);
  assert.equal(page('privata').kind, 'blocked');
  assert.equal(page('manca').sources.length, 2);
  assert.equal(issue('http-404').items.length, 1);
  for (const code of ['sitemap-noindex','canonical-broken','title-duplicate','alt','redirect-loop','redirect','sitemap-only']) {
    assert.ok(issue(code), code);
  }
  assert.equal(report.pages.filter(p => p.url.endsWith('/libri/')).length, 1);
  assert.equal(site.requests.filter(p => p === '/libri/').length, 1);
  for (const path of ['/privata','/foto.jpg','/wp-admin/','/?add-to-cart=4','/?token=valore-prova']) {
    assert.ok(!site.requests.includes(path), path);
  }
  assert.ok(!JSON.stringify(report).includes('valore-prova'));
  assert.ok(report.pages.every(p => p.url.startsWith(site.url)));
  assert.equal(report.partial, false);
});

test('salvataggio, confronto dopo la correzione, limiti e interruzione', async t => {
  const site = await fixture(t);
  const first = await scan(site.url, {delay:0});
  const db = new Archive(':memory:');
  t.after(() => db.close());
  db.save(first);
  site.fix();
  const second = await scan(site.url, {delay:0});
  db.save(second);
  assert.equal(db.history(site.url).length, 2);
  assert.equal(db.read(first.id).id, first.id);
  assert.ok(compare(second, first).resolved.some(item => item.code === 'http-404'));
  const limited = await scan(site.url, {delay:0, limit:2});
  assert.equal(limited.partial, true);
  assert.equal(limited.pages.length, 2);
  assert.equal(compare(limited, first).resolved.length, 0);
  assert.ok(compare(limited, first).unknown.length > 0);
  const stop = new AbortController();
  await assert.rejects(scan(site.url, {delay:0, signal:stop.signal, progress:() => stop.abort()}));
});

test('rifiuta schemi, dati privati e normalizza l’indirizzo', () => {
  assert.equal(normalizeSite('portale.test/redazione'), 'https://portale.test/redazione/');
  for (const input of ['file:///etc/hosts','https://nome:segreto@esempio.test/','http://192.168.3.15/','http://169.254.169.254/','https://example.test/?password=abc','javascript:alert(1)']) {
    assert.throws(() => normalizeSite(input));
  }
});

test('una pagina persa, una sitemap assente e un titolo nascosto da noindex non sono correzioni', () => {
  const site = 'https://rivista.test/';
  const url = site + 'articolo/';
  const previous = {site, partial:false, issues:['title-missing','sitemap-only','http-404'].map(code =>
    ({code, items:[{url}]}))};
  const current = {site, partial:false, pages:[], issues:[],maps:[]};
  assert.equal(compare(current, previous).unknown.length,3);
  current.pages.push({url,kind:'html',status:200,noindex:true,sources:[]});
  const delta = compare(current,previous);
  assert.deepEqual(delta.resolved.map(item => item.code),['http-404']);
  assert.equal(delta.unknown.length,2);
  current.pages[0] = {url, kind:'redirect',status:301,location:site};
  assert.equal(compare(current,previous).unknown.length,3);
  current.pages.push({url:site,kind:'html',status:200});
  assert.deepEqual(compare(current,previous).resolved.map(item => item.code),['http-404']);
});

test('distingue la scomparsa di un link dalle sorgenti verificate dal ripristino della pagina', () => {
  const site = 'https://giornale.test/';
  const url = site+'cancellata/';
  const source = site+'articolo/';
  const previous = {site,partial:false,pages:[{url,status:404,sources:[source],via:'link'}],
    issues:[{code:'http-404',items:[{url}]}]};
  const page = {url:source,status:200,kind:'html'};
  const now = {site,partial:false,pages:[page],issues:[]};
  const delta = compare(now,previous);
  assert.equal(delta.resolved.length,0);
  assert.equal(delta.unknown.length,0);
  assert.deepEqual(delta.removedLinks.map(row => row.sources),[[source]]);
  for (const options of [{partial:true},{pages:[]},{pages:[{...page,emptyWithScripts:true}]}]) {
    assert.equal(compare({...now,...options},previous).unknown.length,1);
  }
  for (const invalid of [{inMap:true},{inWordPress:true},{moreSources:true},{sources:[]},{via:'canonical'}]) {
    const old = {...previous,pages:[{...previous.pages[0],...invalid}]};
    assert.equal(compare(now,old).unknown.length,1);
  }
});

test('robots applica il gruppo specifico, il percorso più lungo e le eccezioni', () => {
  const policy = parseRobots('User-agent: *\nDisallow: /\nUser-agent: HisteonSEO\nDisallow: /libri/*/bozza$\nAllow: /libri/ok/bozza\n');
  assert.equal(policy.allows('/libri/a/bozza'), false);
  assert.equal(policy.allows('/libri/a/bozza/indice'), true);
  assert.equal(policy.allows('/libri/ok/bozza'), true);
  assert.equal(policy.allows('/'), true);
});

test('distingue un redirect filtrato da uno rotto e segnala le pagine vuote con script', async () => {
  const read = async url => {
    const reply = (status,html,headers = {}) => ({status,body:Buffer.from(html),headers:{'content-type':'text/html',...headers}});
    if (url.pathname === '/') return reply(200,'<a href="/app">Applicazione</a><a href="/login">Accesso</a>');
    if (url.pathname === '/app') return reply(200,'<html><body><main></main><script src="/index.js"></script></body></html>',{'x-robots-tag':'noindex'});
    if (url.pathname === '/login') return reply(302,'',{location:'/?selezione=dato-omesso'});
    return reply(404,'');
  };
  const report = await scan('https://esempio.test/',{read});
  const codes = report.issues.map(i => i.code);
  assert.ok(codes.includes('redirect-filtered'));
  assert.ok(codes.includes('empty-html'));
  assert.ok(!codes.includes('redirect-invalid'));
  assert.ok(!JSON.stringify(report).includes('dato-omesso'));
  assert.deepEqual(report.pages[1].noindexFrom,['X-Robots-Tag']);
  assert.equal(report.partial,true);
});

test('il trasporto di Publish non eredita dati di accesso per le richieste SEO', async t => {
  const keys = ['HISTOS_WP_BASIC_USER','HISTOS_WP_BASIC_PASSWORD','HISTOS_WP_COOKIE'];
  const before = keys.map(k => process.env[k]);
  t.after(() => keys.forEach((key,i) => {
    if (before[i] === undefined) delete process.env[key];
    else process.env[key] = before[i];
  }));
  for (const key of keys) process.env[key] = 'simulazione';
  const auth = [];
  const server = createServer((req,res) => {
    auth.push(Boolean(req.headers.authorization || req.headers.cookie));
    res.statusCode = req.url === '/' ? 200 : 404;
    res.end(html('Pagina'));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  await scan('http://127.0.0.1:' + server.address().port + '/', {delay:0});
  assert.ok(auth.length > 1);
  assert.ok(auth.every(sent => !sent));
});
