import { strict as assert } from 'node:assert';
import { mkdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { deviceFor, makePacket } from '../fonti/wordpress.mjs';

const managers = {
  histeon:['Histeon SEO'],
  slim:['Slim SEO','HSEO_SLIMSEO','slim-seo/slim-seo.php'],
  rank:['Rank Math','HSEO_RANKMATH','seo-by-rank-math/rank-math.php'],
  yoast:['Yoast SEO','HSEO_YOAST','wordpress-seo/wp-seo.php']
};
const builders = {etch:['HSEO_ETCH','etch/etch.php'],xb:['HSEO_XB','xb/xb.php']};
const option = key => process.argv.find(arg => arg.startsWith('--'+key+'='))?.split('=')[1];

// Ogni fase avvia di nuovo il core. I plugin vengono caricati come in un nuovo accesso,
// compresi gli aggiornamenti degli indici a fine richiesta e la pagina senza login.
export async function managementTest({run,php,args,root,core,plugin,settings}) {
  const mode = option('gestore');
  const builder = option('builder');
  assert.ok(Object.hasOwn(managers,mode) && (!builder || Object.hasOwn(builders,builder)));
  const [name,envKey,file] = managers[mode];
  const installed = [[plugin,'histeon-seo/histeon-seo.php']];
  for (const [key,path] of [[envKey,file],...(builder ? [builders[builder]] : [])]) {
    if (!key) continue;
    assert.ok(process.env[key], 'Specificare ' + key + ' per la prova del plugin reale.');
    installed.push([resolve(process.env[key]),path]);
  }
  const bind = [php,join(core,'wp-settings.php'),join(core,'wp-includes'),join(core,'wp-admin'),resolve('test/supporto')];
  const sandbox = ['--unshare-all','--die-with-parent','--new-session','--cap-drop','ALL','--dev','/dev',
    '--tmpfs','/tmp','--ro-bind',root,root,'--tmpfs',join(root,'dati'),...bind.flatMap(path => ['--ro-bind',path,path])];
  for (const [folder,path] of installed) {
    assert.ok((await stat(join(folder,path.split('/')[1]))).isFile());
    const mount = join(root,'contenuti/plugins',path.split('/')[0]);
    await mkdir(mount,{recursive:true});
    sandbox.push('--ro-bind',folder,mount);
  }
  if (builder === 'xb' && process.env.HSEO_XB_BLANK) {
    const theme = join(root,'contenuti/themes/xb-blank');
    await mkdir(theme,{recursive:true});
    sandbox.push('--ro-bind',resolve(process.env.HSEO_XB_BLANK),theme);
    settings.env.PROVA_HSEO_TEMA = 'xb-blank';
  }
  sandbox.push('--chdir',root,'--',php,...args);
  const identity = await deviceFor(null,null);
  const site = 'https://rivista.test/';
  const url = site+'manuale/';
  const title = 'Manuale & strumenti';
  const description = 'Le novità del laboratorio e le attività aperte a tutti.';
  const pack = change => makePacket(identity,site,'proponi',{url,observed:'',...change});
  const data = {manager:mode,provider:name,builder,plugins:installed.map(row => row[1]),code:identity.code,
    status:makePacket(identity,site,'stato'),title,description,url,
    packets:[pack({field:'title',after:title,provider:name}),pack({field:'description',after:description,provider:name})],
    wrong:pack({field:'title',after:'Gestore errato',provider:mode === 'rank' ? 'Slim SEO' : 'Rank Math'})};
  async function phase(stage) {
    const env = {...settings.env,PROVA_HSEO_FASE:stage,PROVA_HSEO_DATI:JSON.stringify(data)};
    let stdout,stderr;
    try {
      ({stdout,stderr} = await run('/usr/bin/bwrap',sandbox,{...settings,env}));
    } catch (e) {
      // Non stampare gli argomenti del comando né i percorsi delle copie locali.
      const details = String(e.stderr || e.stdout || e.code);
      throw new Error(stage+' · '+(details.match(/.*(?:Fatal error|Uncaught |RuntimeException).*/i)?.[0] || details.slice(-1000)));
    }
    const result = stdout.split('\n').find(line => line.startsWith('HSEO_RESULT '));
    assert.ok(result,stage+' · '+(stderr+stdout).slice(-1100));
    if (/Fatal error|Uncaught |database error/i.test(stderr)) throw Error(stage+' · '+stderr.slice(-1600));
    return JSON.parse(result.slice(12));
  }
  await phase('prepara');
  const before = await phase('pagina');
  assert.equal(before.title.length,1);
  assert.notEqual(before.title[0],title);
  const applied = await phase('applica');
  const now = await phase('pagina');
  assert.deepEqual(now.title,[title]);
  assert.deepEqual(now.description,[description]);
  assert.equal(now.content,before.content);
  assert.deepEqual(now.builder,before.builder);
  await phase('ripristina');
  const restored = await phase('pagina');
  assert.deepEqual(restored,before);
  await phase('limiti');
  console.log('WordPress '+applied.wp+' · '+name+' '+applied.version+(builder ? ' · '+builder : '')+
    ' · scelta, firma, anteprima, resa pubblica, ripristino e conflitti verificati.');
}
