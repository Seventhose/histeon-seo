import { createReadStream } from 'node:fs';
import { readdir, stat, access, lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, isAbsolute, basename } from 'node:path';
import { createGunzip } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { normalizeSite } from '../motore/indirizzi.mjs';

const run = promisify(execFile);
const filename = /^(\d{8})-(\d{6})-[a-z0-9]+$/i;
const tableHeader = /^CREATE TABLE \x60([A-Za-z0-9_]*mainwp_wp)\x60\s*\(/;
let lastSnapshot;

function site(name, raw) {
  try {
    const url = normalizeSite(raw);
    const label = typeof name === 'string' ? name.replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,125) : '';
    return {name:label || new URL(url).hostname, url};
  } catch {
    return null;
  }
}

export function fromCatalog(db) {
  return db.prepare('SELECT nome, url_canonico FROM siti ORDER BY nome LIMIT 10000').all()
    .map(row => site(row.nome, row.url_canonico)).filter(Boolean);
}

// Il dump di MariaDB può contenere colonne private. Si leggono solo i campi
// necessari e non si passa mai una riga del dump a un interprete SQL.
function readRow(line, offset, wanted) {
  const values = [];
  let index = 0;
  let text = '';
  let quoted = false;
  for (let i = offset; i < line.length; i++) {
    const c = line[i];
    if (quoted && c === '\\') {
      i++;
      if (wanted.has(index)) text += line[i] ?? '';
    } else if (c === "'") {
      if (quoted && line[i+1] === "'") {
        i++;
        if (wanted.has(index)) text += "'";
      } else quoted = !quoted;
    } else if (!quoted && (c === ',' || c === ')')) {
      if (wanted.has(index)) values[index] = text.trim();
      if (c === ')') return {values, next:i+1};
      text = '';
      index++;
    } else if (wanted.has(index) && text.length <= 2048) text += c;
  }
  throw new Error('Riga del catalogo incompleta.');
}

export async function fromDump(lines) {
  const sites = [];
  let table = '';
  let fields = [];
  let creating = false;
  let inserting = false;
  for await (let line of lines) {
    if (line.startsWith('CREATE TABLE ')) {
      if (sites.length) break;
      const match = line.match(tableHeader);
      if (!match) continue;
      table = match[1];
      fields = [];
      creating = true;
      continue;
    }
    if (creating) {
      if (line.startsWith(')')) creating = false;
      const column = line.match(/^\s+\x60(\w+)\x60/);
      if (column) fields.push(column[1]);
      continue;
    }
    if (!table) continue;
    if (line.startsWith('INSERT INTO ')) {
      const prefix = 'INSERT INTO ' + String.fromCharCode(96) + table + String.fromCharCode(96) + ' VALUES';
      inserting = line.startsWith(prefix);
      if (inserting) line = line.slice(prefix.length);
    }
    if (!inserting) continue;
    const name = fields.indexOf('name');
    const url = fields.indexOf('url');
    if (name < 0 || url < 0) throw new Error('Formato del catalogo sconosciuto.');
    const wanted = new Set([name, url]);
    let offset = 0;
    while ((offset = line.indexOf('(', offset)) >= 0) {
      const row = readRow(line, offset + 1, wanted);
      const entry = site(row.values[name], row.values[url]);
      if (entry) sites.push(entry);
      offset = row.next;
      if (sites.length >= 10000) return sites;
    }
    if (line.trimEnd().endsWith(';')) inserting = false;
  }
  return sites;
}

async function* dumpLines(file) {
  const source = createReadStream(file, {highWaterMark:256 * 1024});
  const inflate = createGunzip({chunkSize:256 * 1024});
  source.on('error', error => inflate.destroy(error));
  source.pipe(inflate);
  let started = false;
  const prefix = Buffer.from('CREATE TABLE ');
  let fragments = [];
  let length = 0;
  let bytes = 0;
  try {
    for await (const chunk of inflate) {
      bytes += chunk.length;
      if (bytes > 768 * 1024 * 1024) throw new Error('Copia troppo grande.');
      // Prima del catalogo interessa solo la dichiarazione della tabella.
      // Salta le altre righe senza decodificare dati estranei, anche su più blocchi.
      for (let offset=0;offset<chunk.length;) {
        const end = chunk.indexOf(10,offset);
        const part = chunk.subarray(offset,end < 0 ? chunk.length : end);
        length += part.length;
        if (length > 16 * 1024 * 1024) throw new Error('Riga troppo grande.');
        if (end < 0) { fragments.push(part); break; }
        const line = fragments.length ? Buffer.concat([...fragments,part],length) : part;
        fragments = [];
        length = 0;
        offset = end + 1;
        if (!started && !line.subarray(0,prefix.length).equals(prefix)) continue;
        const text = line.toString('utf8');
        if (!started) started = tableHeader.test(text);
        if (started) yield text;
      }
    }
    if (started && length) yield Buffer.concat(fragments,length).toString('utf8');
  } finally {
    source.destroy();
    inflate.destroy();
  }
}

async function dashboard(root) {
  const socket = join(root, 'run/mariadb.sock');
  if (!(await stat(socket)).isSocket()) throw new Error('Dashboard chiusa.');
  const binary = process.env.HSEO_MARIADB || '/usr/bin/mariadb';
  if (!isAbsolute(binary) || basename(binary) !== 'mariadb' || !(await stat(binary)).isFile()) {
    throw new Error('Client MariaDB non disponibile.');
  }
  async function select(sql) {
    const args = ['--no-defaults','--protocol=SOCKET','--socket=' + socket,'--default-character-set=utf8mb4',
      '--batch','--skip-column-names','--connect-timeout=3','mainwp','--execute','START TRANSACTION READ ONLY; ' + sql + '; ROLLBACK'];
    const {stdout} = await run(binary, args, {timeout:5000, maxBuffer:4*1024*1024, env:{LANG:'C.UTF-8'}});
    return stdout.trimEnd().split('\n').filter(Boolean);
  }
  const tables = await select("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA='mainwp' AND TABLE_NAME REGEXP '^[a-zA-Z0-9_]*mainwp_wp$'");
  if (tables.length !== 1 || !/^[a-zA-Z0-9_]*mainwp_wp$/.test(tables[0])) throw new Error('Tabella MainWP non riconosciuta.');
  const rows = await select('SELECT name, url FROM ' + tables[0] + ' ORDER BY name LIMIT 10000');
  return rows.map(line => site(...line.split('\t'))).filter(Boolean);
}

async function snapshotKey(file) {
  const info = await lstat(file,{bigint:true});
  if (!info.isFile() || info.size > 200n * 1024n * 1024n) return null;
  // La lettura BigInt tronca i millisecondi, mentre la data di stat li arrotonda.
  const date = new Date(Math.round(Number(info.mtimeNs) / 1e6)).toISOString();
  return {id:[file,info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].join('|'),date};
}

export async function catalog(root = join(homedir(), '.local/share/mainwp-linux')) {
  try {
    const sites = await dashboard(root);
    return {source:'live', sites};
  } catch { /* Il pannello locale può essere chiuso. */ }
  const snapshots = join(root, 'snapshot');
  const entries = await readdir(snapshots, {withFileTypes:true}).catch(() => []);
  const names = entries.filter(d => d.isDirectory() && filename.test(d.name)).map(d => d.name).sort().reverse();
  for (const name of names.slice(0, 3)) {
    try {
      const dir = join(snapshots, name);
      await access(join(dir, 'info.json'));
      const file = join(dir, 'database.sql.gz');
      const key = await snapshotKey(file);
      if (!key) continue;
      if (key.id !== lastSnapshot?.id) {
        const sites = await fromDump(dumpLines(file));
        if (!sites.length || (await snapshotKey(file))?.id !== key.id) continue;
        lastSnapshot = {id:key.id,sites};
      }
      // Una sola copia in memoria, limitata a nomi e URL. Il chiamante può modificare la propria lista.
      return {source:'snapshot',date:key.date,sites:lastSnapshot.sites.map(({name,url})=>({name,url}))};
    } catch { /* Si prova la copia precedente, se leggibile. */ }
  }
  try {
    const db = new DatabaseSync(join(root, 'catalogo.sqlite'), {readOnly:true});
    try {
      db.exec('PRAGMA trusted_schema = OFF; PRAGMA query_only = ON;');
      return {source:'sqlite', sites:fromCatalog(db)};
    } finally { db.close(); }
  } catch {
    return {source:'none', sites:[]};
  }
}
