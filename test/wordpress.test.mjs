import test from 'node:test';
import assert from 'node:assert/strict';
import { scan } from '../motore/scansione.mjs';

const origin = 'https://giornale.test';
const dir = origin + '/notizie/';
function simulate({restrict = false, status = 200, bad = false, redirect = false} = {}) {
  const calls = [];
  const read = async url => {
    calls.push(url.href);
    const response = (code, data, type, extra = {}) => ({status:code, body:Buffer.from(data), headers:{'content-type':type, ...extra}});
    if (url.pathname === '/robots.txt') return response(200, 'User-Agent: *\nDisallow: /notizie/privata/\n' +
      (restrict ? 'Disallow: /notizie/wp-json/\n' : '') + 'Sitemap: ' + dir + 'mappa.xml', 'text/plain');
    if (url.href === dir + 'mappa.xml') {
      return response(200,'<urlset><url><loc>' + dir + 'prima/</loc></url></urlset>', 'application/xml');
    }
    if (url.pathname === '/notizie/wp-json/wp/v2/search') {
      assert.equal(url.searchParams.get('_fields'),'url');
      assert.equal(url.searchParams.get('type'),'post');
      assert.equal(url.searchParams.get('per_page'),'100');
      const urls = url.searchParams.get('page') === '1' ? [dir + 'prima/',dir + 'privata/'] :
        [dir + 'solo-wordpress/',origin + '/fuori/',dir + 'wp-admin/', 'http://127.0.0.1:8080/'];
      return response(status, bad ? '<html>' : JSON.stringify(urls.map(url => ({url}))), 'application/json',{'x-wp-totalpages':'2'});
    }
    if (redirect && url.href === dir) return response(301, '', 'text/html',{location:dir + 'inizio/'});
    const page = '<html lang="it"><head><title>' + url.pathname + '</title><link rel="https://api.w.org/" href="' +
      dir + 'wp-json/">' + (redirect ? '<meta name="robots" content="noindex">' : '') + '</head>' +
      '<body><h1>Pagina</h1><a href="/notizie/prima/">Leggi <b>la prima</b></a></body></html>';
    return response(200,page,'text/html');
  };
  return {calls,read};
}

test('WordPress aggiunge solo URL pubblici nel perimetro e conserva la prova del link', async () => {
  const {calls, read} = simulate();
  const report = await scan(dir,{read});
  assert.equal(report.inventory.complete,true);
  assert.equal(report.inventory.pages,2);
  assert.equal(report.totals.inWordPress,3);
  assert.equal(report.pages.find(p => p.url === dir + 'prima/').labels[0], 'Leggi la prima');
  assert.equal(report.pages.find(p => p.url === dir + 'privata/').kind,'blocked');
  assert.equal(report.issues.find(g => g.code === 'wordpress-only').items[0].url, dir + 'solo-wordpress/');
  assert.equal(calls.filter(s => s === dir + 'prima/').length,1);
  assert.ok(calls.every(s => s === origin + '/robots.txt' || s.startsWith(dir)));
  assert.ok(!calls.some(s => s.includes('wp-admin') || s.includes('privata')));
});

test('la scansione continua se l’elenco non è leggibile e rispetta la sua esclusione', async () => {
  for (const [options, enabled] of [[{restrict:true},true],[{status:403},true],[{bad:true},true],[{},false]]) {
    const {calls,read} = simulate(options);
    const report = await scan(dir,{read,wordpress:enabled});
    if (options.restrict || !enabled) assert.ok(!calls.some(s => s.includes('wp-json')));
    if (enabled) assert.ok(report.inventory.error);
    else assert.equal(report.inventory,null);
    assert.ok(report.pages.some(p => p.url === dir + 'prima/' && p.kind === 'html'));
  }
});

test('il server può fermare le richieste con HTTP 429', async () => {
  const {calls,read} = simulate({status:429});
  const report = await scan(dir,{read});
  assert.equal(report.partial,true);
  assert.ok(report.pending > 0);
  assert.match(calls.at(-1),/wp-json/);
  assert.ok(report.notices.some(s => s.includes('429')));
});

test('dopo un redirect la nuova home resta una pagina prioritaria', async () => {
  const {read} = simulate({redirect:true});
  const report = await scan(dir,{read});
  assert.equal(report.pages[1].url,dir + 'inizio/');
  assert.equal(report.issues.find(g => g.code === 'home-noindex').items[0].url,dir + 'inizio/');
  assert.ok(report.inventory.complete);
});
