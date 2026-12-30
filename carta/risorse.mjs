import { copyFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const packed = join(here,'assets/telaio');
const common = join(here,'../suite/carta');
const names = ['variabili.css','telaio.css','seo.css','segno-seo.svg'];
for (const family of ['inter','bricolage-grotesque']) {
  names.push('caratteri/LICENSE-' + family + '.txt');
  for (const subset of ['latin','latin-ext']) names.push('caratteri/' + family + '-' + subset + '-wght-normal.woff2');
}

export const assets = new Map();
const bundled = existsSync(packed);
for (const name of names) {
  const local = name === 'seo.css' ? join(here,name) :
    name === 'segno-seo.svg' ? join(here,'../scripts/icona.svg') : join(common,name);
  assets.set(name,bundled ? join(packed,name) : local);
}

export async function copyAssets(destination) {
  const target = join(destination,'assets/telaio');
  await mkdir(join(target,'caratteri'),{recursive:true});
  for (const [name,source] of assets) await copyFile(source,join(target,name));
}
