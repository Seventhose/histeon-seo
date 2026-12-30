import { mkdtemp, mkdir, readdir, stat } from 'node:fs/promises';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as pause } from 'node:timers/promises';
import { strict as assert } from 'node:assert';
import { catalog } from '../fonti/mainwp.mjs';
import { scan } from '../motore/scansione.mjs';

const runtime = resolve(process.env.HSEO_RUNTIME_DIR || '../mainwp-linux/strumenti/runtime');
const folders = await readdir(runtime);
const dbBase = join(runtime,folders.find(n => /^mariadb-.*-x86_64$/.test(n)));
const php = join(runtime,folders.find(n => /^php-[0-9.]+-static$/.test(n)));
const core = process.env.HSEO_WP_CORE || join(homedir(),'.local/share/mainwp-linux/wordpress');
const root = await mkdtemp(join(tmpdir(),'hseo-integrazione-'));
const database = join(root,'dati');
const socket = join(root,'run/mariadb.sock');
await mkdir(join(root,'run'),{mode:0o700});
await mkdir(join(root,'contenuti'),{mode:0o700});
const env = {HOME:root, TMPDIR:root, PATH:'/usr/bin:/bin', LANG:'C.UTF-8'};
const settings = {cwd:root,env,timeout:60000,maxBuffer:1024*1024};
const run = promisify(execFile);

// Tutto il test usa soltanto dati sintetici e una seconda istanza senza rete.
const common = ['--no-defaults','--basedir=' + dbBase,'--datadir=' + database];
await run(join(dbBase,'scripts/mariadb-install-db'),[...common,'--auth-root-authentication-method=socket',
  '--auth-root-socket-user=' + userInfo().username,'--skip-test-db','--skip-name-resolve','--innodb-log-file-size=5M'],settings);
const daemon = spawn(join(dbBase,'bin/mariadbd'),[...common,'--skip-networking','--socket=' + socket,
  '--pid-file=' + join(root,'db.pid'),'--log-error=' + join(root,'db.log'),'--innodb-buffer-pool-size=32M',
  '--innodb-log-file-size=5M','--character-set-server=utf8mb4'],{...settings,stdio:'ignore',timeout:240000});
const close = once(daemon,'close');
try {
  for (let i=0; i<200; i++) {
    if (daemon.exitCode !== null) throw new Error('MariaDB del test non è partito. Vedi ' + join(root,'db.log'));
    if (await stat(socket).then(v => v.isSocket()).catch(() => false)) break;
    await pause(100);
  }
  assert.ok((await stat(socket)).isSocket());
  const client = join(dbBase,'bin/mariadb');
  process.env.HSEO_MARIADB = client;
  const sql = query => run(client,['--no-defaults','--socket=' + socket,'--protocol=SOCKET','--execute',query],settings);
  await sql("CREATE DATABASE mainwp; CREATE TABLE mainwp.wp_prova_mainwp_wp (name text, url text, altra text); " +
    "INSERT INTO mainwp.wp_prova_mainwp_wp VALUES ('Rivista locale','https://rivista.test/','non importare')");
  const data = await catalog(root);
  assert.equal(data.source,'live');
  assert.deepEqual(data.sites,[{name:'Rivista locale',url:'https://rivista.test/'}]);
  console.log('MainWP · lettura tramite socket privato e catalogo MariaDB di prova riuscita.');
  const source = resolve('test/supporto/wordpress.php');
  const plugin = resolve(process.env.HSEO_PLUGIN_CARTELLA || 'wordpress/histeon-seo');
  env.PROVA_HSEO_PLUGIN = plugin;
  const args = ['-n','-d','allow_url_fopen=0','-d','display_errors=stderr','-d',
    'open_basedir=' + [core,root,resolve('test/supporto'),plugin].join(':'),source,core,root,userInfo().username];
  if (process.argv.some(arg => arg.startsWith('--gestore='))) {
    const {managementTest} = await import('./gestori.mjs');
    await managementTest({run,php,args,root,core,plugin,settings});
  } else if (process.argv.includes('--ponte') || process.argv.includes('--finestra')) {
    const {bridgeTest} = await import('./ponte-finestra.mjs');
    const rank = process.env.HSEO_RANKMATH;
    if (rank && process.argv.includes('--ponte') && !process.argv.includes('--campi-yoast')) {
      // Legge il solo plugin, senza rete, configurazioni o tabelle dei siti originali.
      const mount = join(root,'contenuti/plugins/seo-by-rank-math');
      await mkdir(mount,{recursive:true});
      const bind = [php,join(core,'wp-settings.php'),join(core,'wp-includes'),join(core,'wp-admin'),resolve('test/supporto'),plugin];
      const sandbox = ['--unshare-all','--die-with-parent','--new-session','--cap-drop','ALL','--dev','/dev',
        '--tmpfs','/tmp','--ro-bind',root,root,'--tmpfs',join(root,'dati'),
        ...bind.flatMap(path => ['--ro-bind',path,path]),'--ro-bind',resolve(rank),mount,'--chdir',root,'--',php,...args];
      await bridgeTest({php:'/usr/bin/bwrap',args:sandbox,root,env:{...env,PROVA_HSEO_RANK:mount}});
    } else await bridgeTest({php,args,root,env,desktop:process.argv.includes('--finestra')});
  } else {
  const {stdout} = await run(php,args,settings);
  const documents = JSON.parse(stdout);
  assert.ok(documents.home.includes('https://api.w.org/'));
  assert.ok(documents.urls.some(row => row.url.includes('senza-link')));
  assert.ok(!documents.urls.some(row => row.url.includes('bozza')));
  const report = await scan(data.sites[0].url, {read:async url => {
    const reply = (status,type,body,headers = {}) => ({status,headers:{'content-type':type,...headers},body:Buffer.from(body)});
    if (url.pathname === '/robots.txt') return reply(200,'text/plain','User-agent: *\nSitemap: https://rivista.test/mappa.xml');
    if (url.pathname === '/mappa.xml') return reply(200,'application/xml','<urlset><url><loc>https://rivista.test/</loc></url></urlset>');
    if (url.pathname === '/wp-json/wp/v2/search') {
      return reply(200,'application/json',JSON.stringify(documents.urls),{'x-wp-totalpages':documents.total});
    }
    if (url.pathname === '/') return reply(200,'text/html',documents.home);
    if (url.pathname.includes('senza-link')) return reply(200,'text/html',documents.article);
    return reply(404,'text/plain','Assente');
  }});
  assert.ok(report.issues.some(g => g.code === 'wordpress-only'));
  assert.ok(report.issues.some(g => g.code === 'http-404'));
  assert.equal(report.inventory.complete,true);
  assert.equal(report.pages.find(p => p.via === 'wordpress').editor,'WordPress');
  console.log('WordPress · header e ricerca REST del core ' + documents.version + ', pagina isolata rilevata e bozza esclusa.');
  }
} finally {
  if (daemon.exitCode === null) daemon.kill('SIGTERM');
  await close;
}
