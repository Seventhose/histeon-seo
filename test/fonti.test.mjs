import test from 'node:test';
import assert from 'node:assert/strict';
import { fromDump, fromCatalog } from '../fonti/mainwp.mjs';
import { validateAdvice } from '../fonti/modello.mjs';
import { DatabaseSync } from 'node:sqlite';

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
