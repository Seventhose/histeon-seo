import { fileURLToPath } from 'node:url';
import { dirname, join, basename } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { assets, copyAssets } from '../carta/risorse.mjs';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const base = join(root,'wordpress');
const run = promisify(execFile);
const entries = ['histeon-seo.php','gestori.php','ponte.php','admin.php','correzioni.php','admin.css','admin.js'].map(file => 'histeon-seo/' + file);
for (const item of entries.filter(path => path.endsWith('.php'))) {
  await run('php',['-n','-l',item],{cwd:base,timeout:10000});
}
await mkdir(join(root,'dist'),{recursive:true});
const output = await mkdtemp(join(root,'dist/wordpress-'));
const name = join(output,'histeon-seo-prova.zip');
await copyAssets(join(output,'histeon-seo'));
for (const item of entries) await copyFile(join(base,item),join(output,item));
await copyFile(join(root,'LICENSE'),join(output,'histeon-seo/LICENSE'));
entries.push('histeon-seo/LICENSE');
for (const asset of assets.keys()) entries.push('histeon-seo/assets/telaio/'+asset);
const opts = {cwd:output,timeout:30000,maxBuffer:64000};
await run('zip',['-q','-X',name,...entries],opts);
await run('unzip',['-t',name],opts);
const {stdout:files} = await run('unzip',['-Z1',name],opts);
if (files.trim().split('\n').sort().join('\n') !== entries.sort().join('\n')) throw new Error('Contenuto ZIP inatteso.');
const {stdout} = await run('sha256sum',[basename(name)],{cwd:output,timeout:10000});
await writeFile(name+'.sha256',stdout,{flag:'wx'});
console.log(name);
