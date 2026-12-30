import { randomUUID } from 'node:crypto';
import { scan, normalizeSite } from '../motore/scansione.mjs';
import { compare } from '../motore/archivio.mjs';
import { preview } from '../motore/avanzamento.mjs';
import { sampleSite, readSample } from '../motore/campione.mjs';
import { advise } from '../fonti/modello.mjs';
import { verifyChange } from '../fonti/verifica.mjs';
import { prepareChange } from '../fonti/wordpress.mjs';

function settings(request) {
  if (!Array.isArray(request?.sites) || !request.sites.length || request.sites.length > 200) {
    throw new Error('Scegli da 1 a 200 siti.');
  }
  const sites = [...new Set(request.sites.map(normalizeSite))];
  const {limit} = request;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20000) throw new Error('Limite non valido.');
  return {sites,limit,useModel:request.useModel === true,wordpress:request.wordpress !== false};
}

function review(summary) {
  const request = settings(summary);
  const {sites} = request;
  const {site,total,position,done,found,limit,completedIds,saved} = summary;
  if (summary.version !== 1 || !Number.isInteger(position) || site !== sites[position-1] || sites.length !== total ||
      !Number.isInteger(done) || !Number.isInteger(found) || done < 0 || done > found || found > limit ||
      !Number.isSafeInteger(saved) || !Array.isArray(completedIds) || completedIds.length >= position ||
      completedIds.some(id => typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id))) {
    throw new Error('Dati della pausa non validi.');
  }
  return {...request,site,total,position,done,found,completedIds,saved,live:preview(summary.live,done,site)};
}

export class Service {
  constructor(archive, send) {
    this.archive = archive;
    this.send = send;
    this.current = null;
    this.model = null;
    this.verification = null;
    this.pending = [];
    this.progress = null;
    this.closing = false;
  }

  async initial() {
    if (!this.archive.latest().length) {
      const report = await scan(sampleSite, {read:readSample});
      report.advice = {status:'off'};
      this.archive.save(report);
    }
    return {latest:this.archive.latest(), sample:sampleSite, progress:this.progress, paused:this.pauseInfo()};
  }

  presentation(site, id) {
    const revision = this.archive.revision();
    const history = this.archive.history(site);
    const index = id ? history.findIndex(item => item.id === id) : 0;
    const current = history[index];
    const previous = current && history[index + 1];
    const reportText = current ? this.archive.text(current.id) : null;
    let deltaText = null;
    if (reportText && previous) {
      const last = this.lastComparison;
      if (last?.revision === revision && last.site === site && last.id === current.id && last.previous === previous.id) {
        deltaText = last.deltaText;
      } else {
        const delta = compare(JSON.parse(reportText),this.archive.read(previous.id));
        deltaText = delta && JSON.stringify(delta);
        // Conserva al massimo un confronto piccolo. Niente pagine o copie dell'intero archivio.
        this.lastComparison = deltaText && deltaText.length <= 2 * 1024 * 1024 ?
          {revision,site,id:current.id,previous:previous.id,deltaText} : null;
      }
    }
    const stopped = current?.model === 'pending' && !this.pending.includes(current.id) && this.model?.id !== current.id;
    return {reportText,deltaText,history,stopped,checks:reportText ? this.archive.checks(current.id) : []};
  }

  view(site, id) {
    const {reportText,deltaText,history,checks,stopped} = this.presentation(site,id);
    const report = reportText && JSON.parse(reportText);
    if (report && stopped) report.advice = {status:'stopped'};
    return {report,history,checks,delta:deltaText && JSON.parse(deltaText)};
  }

  recordChange(report,input) {
    const change = prepareChange(report,input);
    const entry = {id:randomUUID(),sent:new Date().toISOString(),change,result:null};
    this.archive.recordChange(report.id,entry);
    return entry;
  }

  async verify(reportId,id) {
    if (this.current || this.verification || this.closing || this.pauseInfo()) {
      throw new Error('È già in corso una lettura o una scansione è in pausa.');
    }
    const change = this.archive.changeFor(reportId,id);
    const report = change && this.archive.read(reportId);
    if (!report) throw new Error('Proposta non trovata in questo rapporto.');
    const controller = new AbortController();
    this.verification = {id,controller};
    try {
      const {signal} = controller;
      const result = await verifyChange(report,change,{signal});
      signal.throwIfAborted();
      this.archive.recordResult(reportId,id,result);
      return result;
    } finally {
      this.verification = null;
    }
  }

  cancelVerification(id) {
    if (this.verification?.id === id) this.verification.controller.abort();
  }

  pauseInfo() {
    if (this.current) return null;
    try {
      const summary = this.archive.paused();
      return summary && review(summary);
    } catch {
      return {invalid:true};
    }
  }

  start(request) {
    if (this.current) throw new Error('Una scansione è già in corso.');
    if (this.pauseInfo()) throw new Error('Riprendi o interrompi la scansione in pausa.');
    const config = settings(request);
    return this.begin({...config,index:0,completedIds:[],failures:[]});
  }

  begin(job) {
    if (this.verification || this.closing) throw new Error('Attendi la conclusione della verifica in corso.');
    this.current = new AbortController();
    this.job = job;
    void this.process(job);
    return job.sites;
  }

  pause() {
    if (!this.current || this.current.signal.aborted) return null;
    const {index,sites,limit,useModel,wordpress,completedIds,failures,capture,resume} = this.job;
    if (index >= sites.length) return null;
    const checkpoint = capture ? capture() : resume ?? null;
    const summary = {
      version:1, sites, limit, useModel, wordpress, site:sites[index], total:sites.length,
      position:index+1, completedIds, saved:Date.now(), done:checkpoint?.done ?? 0, found:checkpoint?.queue.length ?? 0,
      live:preview(checkpoint?.live,checkpoint?.done,sites[index])
    };
    this.archive.savePause(summary,{failures,checkpoint});
    this.job.paused = summary;
    this.current.abort();
    return summary;
  }

  resume() {
    if (this.current) throw new Error('Una scansione è già in corso.');
    const saved = this.archive.paused(true);
    if (!saved) throw new Error('Nessuna scansione in pausa.');
    const request = review(saved.summary);
    const {failures,checkpoint} = saved.details;
    if (!Array.isArray(failures) || failures.length + request.completedIds.length !== request.position-1 ||
        failures.some(item => !request.sites.includes(item?.site) || typeof item.message !== 'string' || item.message.length > 512) ||
        (checkpoint?.done ?? 0) !== request.done || (checkpoint?.queue?.length ?? 0) !== request.found) {
      throw new Error('Controlla i dati della scansione in pausa.');
    }
    return this.begin({...request,failures,index:request.position-1,resume:checkpoint,resuming:true});
  }

  stop() {
    if (!this.current || this.job.resuming || this.job.paused) this.archive.clearPause();
    if (this.current) {
      this.job.paused = null;
      this.current.abort();
    }
  }

  async process(job) {
    const {signal} = this.current;
    const {sites,limit,useModel,wordpress,completedIds,failures} = job;
    try {
      while (job.index < sites.length && !signal.aborted) {
        const site = sites[job.index];
        let last = 0;
        const progress = state => {
          if (state.phase === 'pages' && this.progress?.phase === 'pages' && Date.now() - last < 140) return;
          last = Date.now();
          this.progress = {...state, site, position:job.index + 1, total:sites.length};
          this.send('progress', this.progress);
        };
        try {
          const report = await scan(site, {
            limit, signal, progress, wordpress, read:site === sampleSite ? readSample : undefined,
            resume:job.resume, capture:get => { job.capture = get; }
          });
          signal.throwIfAborted();
          report.advice = {status:!report.issues.length ? 'empty' : useModel ? 'pending' : 'off'};
          if (job.resuming) this.archive.finishPause(report);
          else this.archive.save(report);
          completedIds.push(report.id);
          job.resuming = false;
          job.resume = job.capture = null;
          job.index++;
          if (report.advice.status === 'pending') this.pending.push(report.id);
          this.send('report', {site, id:report.id, latest:this.archive.latest()});
          void this.evaluateNext();
        } catch (error) {
          if (signal.aborted) break;
          const expected = /^(Impossibile leggere robots\.txt|Scansione fermata|Dati della scansione in pausa)/.test(error.message);
          failures.push({site, message:expected ? error.message : 'Analisi non riuscita. Controlla l’indirizzo e lo spazio disponibile.'});
          if (job.resuming) break;
          job.index++;
          job.capture = null;
        }
      }
    } finally {
      this.current = null;
      this.progress = null;
      this.job = null;
      if (!this.closing) {
        const paused = job.paused || (!signal.aborted && job.resuming ? this.pauseInfo() : null);
        this.send('finished', {completed:completedIds.length, canceled:signal.aborted && !paused, paused, failures});
      }
    }
  }

  async evaluateNext() {
    if (this.model || this.closing) return;
    const id = this.pending.shift();
    if (!id) return;
    const controller = new AbortController();
    this.model = {controller, id};
    try {
      const report = this.archive.read(id);
      if (!report) return;
      const advice = await advise(report, controller.signal);
      if (this.closing) return;
      // Durante il calcolo può essere stato approvato un piano dal connettore.
      const current = this.archive.read(id);
      if (!current) return;
      current.advice = controller.signal.aborted ? {status:'stopped'} : advice;
      this.archive.save(current);
      this.send('advice', {id:current.id, site:current.site, advice:current.advice});
    } catch {
      if (!this.closing) this.send('advice', {id, advice:{status:'failed'}});
    } finally {
      this.model = null;
      void this.evaluateNext();
    }
  }

  requestAdvice(id) {
    const report = this.archive.read(id);
    if (!report?.issues.length || this.pending.includes(id) || this.model?.id === id) return false;
    report.advice = {status:'pending'};
    this.archive.save(report);
    this.pending.push(report.id);
    void this.evaluateNext();
    return true;
  }

  stopAdvice(id) {
    if (this.model?.id === id) {
      this.model.controller.abort();
      return;
    }
    const index = this.pending.indexOf(id);
    if (index >= 0) {
      this.pending.splice(index, 1);
      const report = this.archive.read(id);
      if (!report) return;
      report.advice = {status:'stopped'};
      this.archive.save(report);
      this.send('advice', {id, site:report.site, advice:report.advice});
    }
  }

  close() {
    if (this.closing) return;
    this.pause();
    this.closing = true;
    this.verification?.controller.abort();
    this.current?.abort();
    this.model?.controller.abort();
    this.archive.close();
  }
}

function csvCell(value) {
  let text = String(value ?? '').replace(/[\r\n\x00]/g, ' ');
  if (/^\s*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function asCsv(report) {
  const rows = [['Sito','Data','Copertura','Priorità','Intervento','URL','Riscontro','Provenienza','Azione','Verifica']];
  const pages = new Map(report.pages.map(page => [page.url,page]));
  for (const group of report.issues) {
    for (const item of group.items) {
      const page = pages.get(item.url);
      rows.push([report.site,report.finished,report.partial ? 'Parziale' : 'Fine coda',group.priority,group.title,
        item.url,item.detail,page?.sources.join(' | '),group.action,group.check]);
    }
  }
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
