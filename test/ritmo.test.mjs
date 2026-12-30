import test from 'node:test';
import { strict as assert } from 'node:assert';
import { setTimeout as wait } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { parseRobots, scan } from '../motore/scansione.mjs';

const site = 'https://bottega.test/';
const html = (path,links = []) => '<html lang="it"><title>' + path + '</title><h1>Laboratorio</h1>' +
  '<p>' + 'Una lavorazione antica. '.repeat(15) + '</p>' + links.map(s => '<a href="/' + s + '">' + s + '</a>').join('') + '</html>';
const reply = (data,status = 200,headers = {}) => ({status,headers:{'content-type':'text/html',...headers},body:Buffer.from(data)});

function fixture({rules = '',lag = {},rate,repeat = 6} = {}) {
  const calls = [], times = [];
  let active = 0, peak = 0;
  async function read(url) {
    const path = url.pathname.slice(1);
    calls.push(path);
    times.push(performance.now());
    if (path === 'robots.txt') return reply('User-agent: *\n' + rules + '\nSitemap: /m.xml\n# note-private');
    if (path === 'm.xml') return reply('<urlset><url><loc>/p0</loc></url></urlset>');
    if (!path) return reply(html('/',Array.from({length:repeat},(_,i) => 'p' + i)) + '<!-- prova-solo-html -->',200,{'set-cookie':'solo-cookie'});
    peak = Math.max(peak,++active);
    await wait(lag[path] || 1);
    active--;
    if (path === rate) return reply('',429);
    if (path === 'p4') return reply('',301,{location:'/comune'});
    return reply(html(path,path.startsWith('p') ? ['comune','a' + path] : []));
  }
  return {calls,times,read,get peak() {return peak;}};
}
const result = ({pages,issues,partial,totals,pending,inventory,maps}) => ({pages,issues,partial,totals,pending,inventory,maps});

test('la rete può rispondere fuori ordine, il limite, le provenienze e i controlli restano identici',async () => {
  const serial = fixture();
  const parallel = fixture({lag:{p0:80,p1:45,p3:21}});
  const a = await scan(site,{read:serial.read,parallel:1,limit:11});
  const b = await scan(site,{read:parallel.read,parallel:3,limit:11});
  assert.equal(serial.peak,1);
  assert.equal(parallel.peak,3);
  assert.deepEqual(result(b),result(a));
  assert.deepEqual(serial.calls,parallel.calls);
  assert.equal(b.pages.at(-1).url,site+'ap2');
  await assert.rejects(scan(site,{read:parallel.read,parallel:4}));
});

test('ritmo unico, direttive per agente e arresto in coda appena arriva HTTP 429',async () => {
  assert.equal(parseRobots('User-agent: *\nCrawl-delay: 5\nUser-agent: HisteonSEO\nCrawl-delay: 0.075').delay,75);
  assert.equal(parseRobots('User-agent: *\nCrawl-delay: -3').delay,0);
  const x = fixture({rules:'Crawl-delay: 0.03',lag:{p0:120},rate:'p1'});
  const report = await scan(site,{read:x.read,delay:5,parallel:3});
  assert.equal(report.partial,true);
  assert.ok(report.notices.some(line => line.includes('429')));
  assert.ok(report.pages.some(page => page.status === 429));
  assert.ok(report.pending > 0);
  assert.deepEqual(x.calls,['robots.txt','','m.xml','p0','p1']);
  assert.equal(x.peak,1);
  for (const [i,time] of x.times.slice(1).entries()) assert.ok(time-x.times[i] >= 28);
});

test('HTTP 429 ricevuto prima di una pagina lenta annulla anche le partenze in attesa',async () => {
  const x = fixture({lag:{p0:160},rate:'p1'});
  const report = await scan(site,{read:x.read,delay:35,parallel:3});
  assert.equal(x.peak,2);
  assert.deepEqual(x.calls,['robots.txt','','m.xml','p0','p1']);
  assert.deepEqual(report.pages.map(page => page.status),[200,200,429]);
  assert.ok(report.pending > 0 && report.partial);
});

async function interrupt(x,where,extra={}) {
  const controller = new AbortController();
  let save, checkpoint;
  await assert.rejects(scan(site,{...extra,read:x.read,signal:controller.signal,parallel:3,
    capture:get => {save = get;}, progress:state => {
      if (!where(state)) return;
      checkpoint = JSON.parse(JSON.stringify(save()));
      controller.abort();
    }}),{name:'AbortError'});
  assert.ok(checkpoint);
  assert.doesNotMatch(JSON.stringify(checkpoint),/note-private|prova-solo-html|solo-cookie/);
  return checkpoint;
}

test('la ripresa ricontrolla le regole ma evita i dati conclusi, inclusi digest e provenienze',async () => {
  const checkpoint = await interrupt(fixture(),s => s.phase === 'pages' && s.done >= 2);
  const copy = fixture();
  const report = await scan(site,{read:copy.read,resume:structuredClone(checkpoint)});
  assert.equal(copy.calls[0],'robots.txt');
  assert.ok(!copy.calls.includes('') && !copy.calls.includes('m.xml') && !copy.calls.includes('p0'));
  assert.ok(report.resumed >= 2);
  assert.deepEqual(result(report),result(await scan(site,{read:fixture().read})));
  const changed = fixture({rules:'Disallow: /p0'});
  const fresh = await scan(site,{read:changed.read,resume:structuredClone(checkpoint)});
  assert.ok(changed.calls.includes('') && !changed.calls.includes('p0'));
  assert.ok(fresh.notices.some(line => line.includes('robots.txt')));
  const expired = fixture();
  const stale = await scan(site,{read:expired.read,resume:{...checkpoint,
    saved:checkpoint.saved-25*3600000,created:checkpoint.created-25*3600000}});
  assert.ok(expired.calls.includes('') && stale.notices.length);
  const tampered = fixture();
  checkpoint.queue.at(-1).url = 'https://fuori.test/privato';
  await assert.rejects(scan(site,{read:tampered.read,resume:checkpoint}));
  assert.deepEqual(tampered.calls,[]);
});

test('si può sospendere anche fra due sitemap e due pagine REST',async () => {
  const x = fixture({repeat:0});
  const read = async url => {
    if (url.pathname === '/robots.txt') return reply('Sitemap: /uno.xml\nSitemap: /due.xml');
    if (url.pathname === '/') return reply('<html><link rel="https://api.w.org/" href="/wp-json/"><title>Home</title></html>');
    if (url.pathname.endsWith('.xml')) return reply('<urlset><url><loc>/scheda</loc></url></urlset>');
    if (url.pathname.startsWith('/wp-json/')) return reply(JSON.stringify([{url:site+'r'+url.searchParams.get('page')}]),200,
      {'content-type':'application/json','x-wp-totalpages':'2'});
    return x.read(url);
  };
  for (const [phase,match] of [['sitemap','due.xml'],['wordpress','page=2']]) {
    const checkpoint = await interrupt({read},s => s.phase === phase && s.url.endsWith(match));
    const calls = [];
    const report = await scan(site,{resume:checkpoint,read:url => {calls.push(url.href);return read(url);}});
    assert.ok(!calls.includes(site) && !calls.includes(site+'uno.xml'));
    if (phase === 'wordpress') {
      assert.ok(!calls.some(s => s.endsWith('.xml')));
      assert.deepEqual(calls.filter(s => s.includes('/wp-json/')).map(s => new URL(s).searchParams.get('page')),['2']);
    }
    assert.equal(report.inventory.complete,true);
    assert.deepEqual(result(report),result(await scan(site,{read})));
  }
});
