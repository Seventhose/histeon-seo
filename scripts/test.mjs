import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Il controllo del client Python è separato e si attiva con npm run test:mcp.
const root = fileURLToPath(new URL('../',import.meta.url));
const files = readdirSync(new URL('../test/',import.meta.url))
  .filter(name => /^[a-z0-9-]+\.test\.mjs$/.test(name) && name !== 'client-mcp.test.mjs')
  .sort().map(name => 'test/' + name);
if (!files.length) throw new Error('Nessuna prova trovata.');
const result = spawnSync(process.execPath,['--test',...files],{cwd:root,timeout:180000,stdio:'inherit'});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
