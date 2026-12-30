import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { validCanonical } from './controlli.mjs';

function destinationAvailable(start,pages,memo) {
  const visited = new Set();
  let page = start;
  while (page?.kind === 'redirect' && !visited.has(page.url) && !memo.has(page.url)) {
    visited.add(page.url);
    page = pages.get(page.location);
  }
  const ok = Boolean(page && (memo.get(page.url) ??
    (['html','resource'].includes(page.kind) && page.status >= 200 && page.status < 300)));
  for (const url of visited) memo.set(url,ok);
  return ok;
}

function confirmed(finding,pages,report,memo) {
  if (report.partial) return false;
  const {code,url} = finding;
  const page = pages.get(url);
  if (!page) return false;
  if (code.startsWith('sitemap-') && !report.maps?.some(map => map.valid)) return false;
  if (code === 'wordpress-only' && !report.inventory?.complete) return false;
  if (code.startsWith('http-') || code === 'unreachable' || code.startsWith('redirect-')) {
    return destinationAvailable(page,pages,memo);
  }
  if (page.kind !== 'html' || !(page.status >= 200 && page.status < 300)) return false;
  if (code === 'noindex' || code === 'home-noindex') return !page.noindex;
  if (['sitemap-only','wordpress-only'].includes(code)) return page.sources.length > 0;
  if (['title-missing','title-duplicate','title-many','description','description-duplicate','h1','duplicate'].includes(code)) {
    if (page.noindex || page.canonicalCount > 1 || (page.canonical && page.canonical !== url)) return false;
    if (code.startsWith('title-') && (!page.title || page.titleCount !== 1)) return false;
    if (code.startsWith('description') && (!page.description || page.descriptionCount !== 1)) return false;
  }
  if (code.startsWith('canonical-')) return validCanonical(page,pages);
  return true;
}

// La vecchia destinazione non è stata richiesta di nuovo. Possiamo confermare
// solo che non compare più in nessuna delle pagine da cui l'avevamo scoperta.
function removedLink(finding,old,seen,delta) {
  if (delta.incomplete || seen.has(finding.url) || !['http-404','redirect','redirect-chain','redirect-invalid'].includes(finding.code)) return false;
  const target = old.get(finding.url);
  if (!target || target.via !== 'link' || !target.sources?.length || target.home ||
      target.inMap || target.inWordPress || target.moreSources || target.fromRedirect) return false;
  return target.sources.every(url => {
    const page = seen.get(url);
    return page?.status === 200 && page.kind === 'html' && !page.emptyWithScripts;
  });
}

// Le scansioni simili hanno di solito lunghe sequenze nello stesso ordine.
// Si crea un insieme di URL solo per la parte che differisce. L’ordine dei
// nuovi riscontri segue il rapporto corrente, quello delle assenze il precedente.
function changes(group,previous,delta,index) {
  const {code,title,items} = group;
  const before = previous?.items ?? [];
  let i = 0;
  while (i < items.length && i < before.length && items[i].url === before[i].url) i++;
  delta.unchanged += i;
  if (i === items.length && i === before.length) return [];
  let a = items.length, b = before.length;
  while (a > i && b > i && items[a-1].url === before[b-1].url) {
    a--;
    b--;
    delta.unchanged++;
  }
  const missing = before.slice(i,b);
  const remaining = new Set(missing.map(item => item.url));
  for (let j=i;j<a;j++) {
    const item = items[j];
    if (remaining.delete(item.url)) delta.unchanged++;
    else if (delta.addedRanges) {
      // [gruppo, primo incluso, fine esclusa] nel rapporto già inviato.
      const last = delta.addedRanges.at(-1);
      if (last?.[0] === index && last[2] === j) last[2]++;
      else delta.addedRanges.push([index,j,j+1]);
    } else delta.added.push({code,title,...item});
  }
  return remaining.size ? missing.filter(item => remaining.has(item.url)) : [];
}

export function compare(current, previous, {compact = false} = {}) {
  if (!previous || current.site !== previous.site) return null;
  const delta = {resolved:[],removedLinks:[],unknown:[],unchanged:0,incomplete:current.partial || previous.partial};
  if (compact) delta.addedRanges = [];
  else delta.added = [];
  const before = new Map(previous.issues.map(group => [group.code,group]));
  const absent = new Map();
  for (const [index,group] of current.issues.entries()) {
    absent.set(group.code,changes(group,before.get(group.code),delta,index));
  }
  const memo = new Map();
  let seen,old;
  for (const {code,title,items} of previous.issues) {
    for (const item of absent.get(code) ?? items) {
      seen ??= new Map(current.pages.map(p => [p.url,p]));
      const finding = {code,title,...item};
      if (confirmed(finding,seen,current,memo)) delta.resolved.push(finding);
      else {
        if (!seen.has(item.url)) old ??= new Map((previous.pages ?? []).map(p => [p.url,p]));
        if (removedLink(finding,old,seen,delta)) delta.removedLinks.push({...finding,sources:old.get(finding.url).sources});
        else delta.unknown.push(finding);
      }
    }
  }
  return delta;
}

export class Archive {
  constructor(file) {
    if (file !== ':memory:') mkdirSync(dirname(file), {recursive:true, mode:0o700});
    this.db = new DatabaseSync(file);
    if (file !== ':memory:') chmodSync(file, 0o600);
    this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA trusted_schema = OFF;');
    this.db.exec('CREATE TABLE IF NOT EXISTS reports (' +
      'id TEXT PRIMARY KEY, site TEXT NOT NULL, finished TEXT NOT NULL, summary TEXT NOT NULL, body TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS paused (slot INTEGER PRIMARY KEY CHECK (slot=1), summary TEXT NOT NULL, details TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS proposals (report TEXT NOT NULL REFERENCES reports(id), id TEXT NOT NULL, ' +
      'sent TEXT NOT NULL, proposal TEXT NOT NULL, result TEXT, PRIMARY KEY(report,id));' +
      'CREATE INDEX IF NOT EXISTS site_history ON reports(site,finished DESC);');
  }

  save(report) {
    const {id, site, finished, partial, totals, duration, advice} = report;
    const summary = JSON.stringify({id, site, finished, partial, totals, duration, model:advice?.status});
    this.db.prepare('INSERT INTO reports VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET ' +
      'summary=excluded.summary, body=excluded.body WHERE reports.site=excluded.site')
      .run(id, site, finished, summary, JSON.stringify(report));
  }

  recordChange(report,{id,sent,change}) {
    this.db.prepare('INSERT INTO proposals (report,id,sent,proposal) VALUES (?,?,?,?)')
      .run(report,id,sent,JSON.stringify(change));
  }

  checks(report) {
    return this.db.prepare('SELECT id,sent,proposal,result FROM proposals WHERE report=? ORDER BY rowid DESC')
      .all(report).map(row => ({
        id:row.id,sent:row.sent,change:JSON.parse(row.proposal),result:row.result ? JSON.parse(row.result) : null
      }));
  }

  changeFor(report,id) {
    const row = this.db.prepare('SELECT proposal FROM proposals WHERE report=? AND id=?').get(report,id);
    return row && JSON.parse(row.proposal);
  }

  recordResult(report,id,result) {
    this.db.prepare('UPDATE proposals SET result=? WHERE report=? AND id=?').run(JSON.stringify(result),report,id);
  }

  savePause(summary,details) {
    this.db.prepare('INSERT INTO paused VALUES (1,?,?) ON CONFLICT(slot) DO UPDATE SET ' +
      'summary=excluded.summary, details=excluded.details').run(JSON.stringify(summary),JSON.stringify(details));
  }

  paused(details = false) {
    const row = this.db.prepare(details ? 'SELECT summary,details FROM paused WHERE slot=1' :
      'SELECT summary FROM paused WHERE slot=1').get();
    if (!row) return null;
    const summary = JSON.parse(row.summary);
    return details ? {summary,details:JSON.parse(row.details)} : summary;
  }

  clearPause() {
    this.db.prepare('DELETE FROM paused WHERE slot=1').run();
  }

  finishPause(report) {
    // Il vecchio punto di ripresa e il rapporto finale cambiano insieme.
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.save(report);
      this.clearPause();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  revision() {
    // total_changes copre questa connessione. data_version segnala gli altri scrittori.
    const row = this.db.prepare('SELECT total_changes() AS local, data_version AS external FROM pragma_data_version').get();
    return row.local + '/' + row.external;
  }

  text(id) {
    return this.db.prepare('SELECT body FROM reports WHERE id=?').get(id)?.body ?? null;
  }

  read(id) {
    const body = this.text(id);
    return body === null ? null : JSON.parse(body);
  }

  history(site) {
    return this.db.prepare('SELECT summary FROM reports WHERE site=? ORDER BY finished DESC, rowid DESC')
      .all(site).map(row => JSON.parse(row.summary));
  }

  latest() {
    return this.db.prepare('SELECT summary FROM reports WHERE rowid IN ' +
      '(SELECT max(rowid) FROM reports GROUP BY site) ORDER BY finished DESC, rowid DESC')
      .all().map(row => JSON.parse(row.summary));
  }

  close() {
    this.db.close();
  }
}
