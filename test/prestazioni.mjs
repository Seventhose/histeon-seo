import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { strict as assert } from 'node:assert';
import { mock } from 'node:test';
import { SafeHttpClient } from '../motore/librerie.mjs';
import { scan } from '../motore/scansione.mjs';

function minimum(times) {
  return Math.round(Math.min(...times.slice(1).map((value,i) => value-times[i]))*10)/10;
}

async function run(count,lag,delay,parallel = process.argv.includes('--serie') ? 1 : undefined) {
  let peak = 0, requests = 0, pending = 0;
  const starts = [];
  const times = [];
  const server = createServer(async (req,res) => {
    const origin = 'http://'+req.headers.host;
    requests++;
    if (req.url === '/robots.txt') return res.end('User-agent: *\nSitemap: '+origin+'/m.xml');
    if (req.url === '/m.xml') return res.end('<urlset><url><loc>'+origin+'/</loc></url></urlset>');
    if (req.url !== '/') {
      times.push(performance.now());
      peak = Math.max(peak,++pending);
      await wait(lag);
      pending--;
    }
    res.setHeader('content-type','text/html');
    const links = req.url==='/' ? Array.from({length:count},(_,i)=>'<a href="/p'+i+'">'+i+'</a>').join(''):'';
    res.end('<!doctype html><html lang="it"><title>Documento '+req.url+'</title><h1>Titolo '+req.url+'</h1>'+links+'</html>');
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const original = SafeHttpClient.prototype.get;
    mock.method(SafeHttpClient.prototype,'get',function (...args) {
      starts.push(performance.now());
      return original.apply(this,args);
    });
    const t = performance.now();
    const report = await scan('http://127.0.0.1:'+server.address().port+'/',{delay,parallel});
    const ms = Math.round(performance.now()-t);
    assert.equal(report.pages.length,count+1);
    assert.equal(report.partial,false);
    assert.equal(report.issues.length,1);
    assert.equal(report.issues[0].code,'description');
    assert.equal(report.issues[0].items.length,count+1);
    assert.equal(requests,count+3);
    assert.equal(starts.length,requests);
    assert.ok(minimum(starts) >= delay-1);
    assert.ok(peak <= 3);
    if (parallel === 1) assert.equal(peak,1);
    return {letture:requests,pagine:report.pages.length,latenza:lag,intervallo:delay,insieme:peak,
      minimoAvvio:minimum(starts),minimoArrivo:minimum(times),ms};
  } finally {
    mock.restoreAll();
    server.close();
  }
}
for(const [n,lag,delay] of [[24,150,40],[24,150,40],[24,150,40],[9,900,400]]) console.log(JSON.stringify(await run(n,lag,delay)));
