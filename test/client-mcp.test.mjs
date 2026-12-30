import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { Sessions } from '../connettore/sessioni.mjs';
import { readSample, sampleSite } from '../motore/campione.mjs';
import { scan } from '../motore/scansione.mjs';

for (const modo of ['classico','attuale']) {
  test('SDK MCP Python e scambio completo sul protocollo '+modo,async t => {
    const dir = await mkdtemp(join(tmpdir(),'hseo-sdk-'));
    const host = new Sessions(join(dir,'histeon-seo'),()=>{});
    t.after(() => host.close());
    const report = await scan(sampleSite,{read:readSample});
    const {request:richiesta} = await host.start(report,{task:'plan',client:'other',mode:'mcp'});
    const file = 'histeon-seo-connector.mjs';
    const script = process.env.HSEO_APPIMAGE ? join(dirname(process.env.HSEO_APPIMAGE),file) : resolve('connettore',file);
    const child = spawn('python3',['test/client-mcp.py',process.execPath,script],{
      env:{PATH:process.env.PATH,HOME:process.env.HOME,XDG_DATA_HOME:dir},timeout:20000
    });
    let text = '',errors = '';
    child.stderr.on('data',d => errors+=d);
    child.stdout.on('data',d => text+=d);
    const done = once(child,'close');
    child.stdin.end(JSON.stringify({richiesta,modo}));
    const [exit] = await done;
    assert.equal(exit,0,errors.replaceAll(richiesta,'[riferimento]').slice(-1600));
    assert.equal(text.trim(),'ok');
    assert.equal(host.current().phase,'received');
    assert.equal(host.take(report.id,richiesta).piano[0].codice,'http-404');
  });
}
