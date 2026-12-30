import test from 'node:test';
import assert from 'node:assert/strict';
import { fromDump, fromCatalog, catalog } from '../fonti/mainwp.mjs';
import { mkdtemp, mkdir, writeFile, utimes, stat, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { validateAdvice } from '../fonti/modello.mjs';
import { DatabaseSync } from 'node:sqlite';

test('catalogo da copia, cambio file a data uguale, copia nuova, recupero e isolamento tra lettori',async () => {
  const root = await mkdtemp(join(tmpdir(),'hseo-catalogo-'));
  async function snapshot(date) {
    const folder = join(root,'snapshot',date+'-110000-a');
    await mkdir(folder,{recursive:true});
    await writeFile(join(folder,'info.json'),'{}');
    return join(folder,'database.sql.gz');
  }
  const pack = name => gzipSync(['CREATE TABLE `wp_t_mainwp_wp` (','  `name` text,','  `url` text',');',
    "INSERT INTO `wp_t_mainwp_wp` VALUES ('"+name+"','https://test.example/');"].join('\n'));
  const file = await snapshot('20261217');
  await writeFile(file,pack('Uno'));
  await utimes(file,1797590158.861773,1797590158.861773);
  const first = await catalog(root);
  assert.equal(first.sites[0].name,'Uno');
  assert.equal(first.date,(await stat(file)).mtime.toISOString());
  first.sites[0].name = 'Locale';
  assert.equal((await catalog(root)).sites[0].name,'Uno');
  const {mtime} = await stat(file);
  await writeFile(file+'.nuovo',pack('Due'));
  await utimes(file+'.nuovo',mtime,mtime);
  await rename(file+'.nuovo',file);
  assert.equal((await catalog(root)).sites[0].name,'Due');
  const newer = await snapshot('20261218');
  await writeFile(newer,pack('Tre'));
  assert.equal((await catalog(root)).sites[0].name,'Tre');
  await writeFile(newer,'copia illeggibile');
  assert.equal((await catalog(root)).sites[0].name,'Due');
  // La dichiarazione della tabella e una lettera UTF-8 possono attraversare due blocchi gzip.
  const slots = 256*1024;
  const start = 'a'.repeat(slots-8)+'\n';
  const header = ['CREATE TABLE `wp_t_mainwp_wp` (',' `name` text,',' `url` text',');'].join('\n')+'\n';
  const prefix = "INSERT INTO `wp_t_mainwp_wp` VALUES ('";
  const fill = 'b'.repeat(2*slots-start.length-header.length-prefix.length-2)+'\n';
  await writeFile(newer,gzipSync(start+header+fill+prefix+"È ora','https://esempio.test/');"));
  assert.equal((await catalog(root)).sites[0].name,'È ora');
});

test('MainWP dal dump, nomi con apici, URL e nessun dato riservato', async () => {
  const lines = [
    'CREATE TABLE `wp_t_mainwp_wp` (',
    '  `id` int,',
    '  `name` text,',
    '  `url` text,',
    '  `privkey` text',
    ');',
    'INSERT INTO `wp_t_mainwp_wp` VALUES',
    "(1,'L''editore, prova','https://uno.test/','riservato'),",
    "(2,'Sito due','https://due.test/area/','riservato');",
    "INSERT INTO `wp_t_mainwp_wp` VALUES (3,'Terzo','https://tre.test/','riservato');",
    "INSERT INTO `wp_t_mainwp_wp` VALUES (4,'Escluso','javascript:alert(1)','riservato');",
    "INSERT INTO `wp_t_options` VALUES (1,'Quarto','https://quattro.test','dato');"
  ];
  const sites = await fromDump(lines);
  assert.equal(sites.length, 3);
  assert.equal(sites[0].name, "L'editore, prova");
  assert.ok(!JSON.stringify(sites).includes('riservato'));
  assert.ok(sites.some(s => s.url === 'https://due.test/area/'));
});

test('MainWP nel formato SQLite usa i campi del catalogo', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE siti (nome TEXT, url_canonico TEXT); INSERT INTO siti VALUES('Sito', 'https://test.example/');");
  try { assert.deepEqual(fromCatalog(db), [{name:'Sito', url:'https://test.example/'}]); }
  finally { db.close(); }
});

test('il modello può scegliere solo interventi reali e distinti', () => {
  const issues = [{code:'http-404'},{code:'alt'}];
  assert.deepEqual(validateAdvice({ordine:[2,1]}, issues), ['alt','http-404']);
  for (const ordine of [[1,1],[9],[],['2'],[1.2],null]) {
    assert.throws(() => validateAdvice({ordine}, issues));
  }
});

test('il modello non può nascondere un link rotto dietro un suggerimento editoriale', () => {
  const issues = [
    {code:'http-404',priority:'Alta'}, {code:'alt',priority:'Verifica'},
    {code:'title-duplicate',priority:'Verifica'}, {code:'description',priority:'Bassa'}
  ];
  assert.deepEqual(validateAdvice({ordine:[4,3,2]},issues), ['http-404','title-duplicate','alt']);
});
