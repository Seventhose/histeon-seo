import { chmod, copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, basename, join, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { copyAssets } from '../carta/risorse.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const modules = join(root,'node_modules');
const tool = process.env.HSEO_APPIMAGE_TOOL || '/usr/bin/appimagetool';
const runtimeFile = process.env.HSEO_APPIMAGE_RUNTIME || '';
if (!isAbsolute(tool) || !isAbsolute(runtimeFile)) {
  throw new Error('Indica i percorsi assoluti di HSEO_APPIMAGE_TOOL e HSEO_APPIMAGE_RUNTIME. Vedi README.md.');
}
const run = promisify(execFile);

// Ogni prova ha una cartella nuova. Nessun aggiornamento o invio a servizi esterni.
await mkdir(join(root,'dist'),{recursive:true});
const output = await mkdtemp(join(root,'dist/prova-'));
const version = JSON.parse(await readFile(join(root,'package.json'),'utf8')).version;
const image = join(output,'Histeon-SEO-'+version+'-prova-x86_64.AppImage');
const connector = 'histeon-seo-connector.mjs';
await copyFile(join(root,'connettore',connector),join(output,connector));
const dir = join(output,'Histeon-SEO.AppDir');
const runtime = join(dir,'usr/lib/histeon-seo');
const app = join(runtime,'resources/app');
const licenses = join(runtime,'licenze');
const electron = join(modules,'electron/dist');
await mkdir(runtime,{recursive:true});
await cp(electron,runtime,{recursive:true,filter:path => !['electron','default_app.asar'].includes(basename(path))});
await copyFile(join(electron,'electron'),join(runtime,'histeon-seo'));
await mkdir(app,{recursive:true});
await mkdir(licenses);
await copyFile(join(root,'LICENSE'),join(licenses,'Histeon-SEO-GPL-3.0.txt'));
await copyFile(join(root,'package.json'),join(app,'package.json'));
for (const name of ['app','motore','fonti','connettore']) {
  await cp(join(root,name),join(app,name),{
    recursive:true,filter:path => path === join(root,name) ||
      (/\.(mjs|js|cjs|html|css|png)$/.test(path) && basename(path) !== 'librerie.mjs')
  });
}
await copyAssets(join(app,'carta'));
await copyFile(join(root,'carta/risorse.mjs'),join(app,'carta/risorse.mjs'));
const result = await build({
  absWorkingDir:root, entryPoints:['motore/librerie.mjs'],
  outfile:join(app,'motore/librerie.mjs'), platform:'node', format:'esm', bundle:true,
  target:'node22',metafile:true,legalComments:'inline',treeShaking:true,preserveSymlinks:true
});
const deps = new Set();
for (const out of Object.values(result.metafile.outputs)) {
  for (const [file, info] of Object.entries(out.inputs)) {
    if (!info.bytesInOutput) continue;
    const name = file.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1];
    if (name) deps.add(name);
  }
}
for (const name of deps) {
  if (!['entities','parse5'].includes(name)) throw new Error('Verifica la licenza prima di includere ' + name);
  await copyFile(join(modules,name,'LICENSE'),join(licenses,name + '.txt'));
}
for (const family of ['bricolage-grotesque','inter']) {
  await copyFile(join(app,'carta/assets/telaio/caratteri/LICENSE-'+family+'.txt'),join(licenses,family+'-OFL.txt'));
}
for (const name of ['AppRun','histeon-seo.desktop']) await copyFile(join(root,'scripts',name),join(dir,name));
await chmod(join(dir,'AppRun'),0o755);
await copyFile(join(root,'app/icona.png'),join(dir,'histeon-seo.png'));
await copyFile(join(root,'app/icona.png'),join(dir,'.DirIcon'));
const versions = {
  electron:(await readFile(join(electron,'version'),'utf8')).trim(),
  publish:'1.55.2',histeon:'0.12.2'
};
for (const name of deps) versions[name] = JSON.parse(await readFile(join(modules,name,'package.json'),'utf8')).version;
await writeFile(join(licenses,'versioni.json'),JSON.stringify(versions,null,2) + '\n');
await run(tool,['--no-appstream','--runtime-file',runtimeFile,
  '--comp','zstd','--mksquashfs-opt','-processors','--mksquashfs-opt','4',dir,image], {
  env:{ARCH:'x86_64',APPIMAGE_EXTRACT_AND_RUN:'1',LANG:'C.UTF-8',HOME:homedir(),PATH:'/usr/bin:/bin'},
  cwd:output, timeout:300000,maxBuffer:512*1024
});
await chmod(image,0o755);
const {stdout} = await run('sha256sum',[basename(image),connector],{cwd:output,timeout:60000});
await writeFile(image+'.sha256',stdout,{flag:'wx'});
console.log(image);
