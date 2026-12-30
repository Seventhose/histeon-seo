import { randomUUID } from 'node:crypto';
import { scan, normalizeSite } from '../motore/scansione.mjs';
import { compare } from '../motore/archivio.mjs';
import { issueCsv,variationCsv } from '../motore/csv.mjs';
export { asCsv,issueCsv } from '../motore/csv.mjs';
import { variations } from '../motore/variazioni.mjs';
import { preview } from '../motore/avanzamento.mjs';
import { sampleSite, readSample, readRevisedSample } from '../motore/campione.mjs';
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
  if (request.simulate === true) {
    if (sites.length !== 1 || sites[0] !== sampleSite) throw new Error('Il confronto di prova è riservato al sito di esempio.');
    return {sites,limit:50,useModel:false,wordpress:false,simulate:true};
  }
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
  return {...request,site,total,position,done,found,completedIds,saved,recovery:summary.recovery === true,live:preview(summary.live,done,site)};
}

function pair(history,id,against) {
  const index = id ? history.findIndex(item => item.id === id) : 0;
  const current = history[index];
  // La posizione nello storico risolve anche scansioni con data identica.
  // Escludi riferimenti più recenti, di altri siti o uguali al rapporto aperto.
  const reference = against === undefined ? index + 1 : history.findIndex(item => item.id === against);
  if (against !== undefined && (!current || reference <= index)) {
    throw new Error('Il riferimento deve essere una scansione precedente di questo sito.');
  }
  const previous = current && history[reference];
  return {current,previous};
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

  presentation(site, id, {known,against,compact = false} = {}) {
    const revision = this.archive.revision();
    const history = this.archive.history(site);
    const {current,previous} = pair(history,id,against);
    const stopped = current?.model === 'pending' && !this.pending.includes(current.id) && this.model?.id !== current.id;
    const ticket = current ? {site,id:current.id,revision,against:previous?.id ?? null,stopped} : null;
    const sameReport = !!(ticket && known && known.revision === revision && known.id === current.id &&
      known.site === site && known.stopped === stopped);
    const reuse = sameReport && known.against === ticket.against;
    const reuseReport = compact && sameReport;
    // Il riferimento non sceglie i record. Convalida soltanto i dati già presenti
    // nella finestra. Cronologia e proposte si rileggono anche in caso di riuso.
    const checks = current ? this.archive.checks(current.id) : [];
    if (reuse) return {ticket,reuse,reportText:null,deltaText:null,history,stopped,checks};
    const reportText = current && !reuseReport ? this.archive.text(current.id) : null;
    let deltaText = null;
    if ((reportText || reuseReport) && previous) {
      const last = this.lastComparison;
      if (last?.revision === revision && last.site === site && last.id === current.id &&
          last.previous === previous.id && last.compact === compact) {
        deltaText = last.deltaText;
      } else {
        const report = reuseReport ? this.archive.read(current.id) : JSON.parse(reportText);
        const before = this.archive.read(previous.id);
        const delta = compare(report,before,{compact});
        if (delta) delta.variations = variations(report,before);
        deltaText = delta && JSON.stringify(delta);
        // Conserva al massimo un confronto piccolo. Niente pagine o copie dell'intero archivio.
        this.lastComparison = deltaText && deltaText.length <= 2 * 1024 * 1024 ?
          {revision,site,id:current.id,previous:previous.id,compact,deltaText} : null;
      }
    }
    return {ticket,reuse,reuseReport,reportText,deltaText,history,stopped,checks};
  }

  view(site, id) {
    const {reportText,deltaText,history,checks,stopped} = this.presentation(site,id);
    const report = reportText && JSON.parse(reportText);
    if (report && stopped) report.advice = {status:'stopped'};
    return {report,history,checks,delta:deltaText && JSON.parse(deltaText)};
  }

  exportData(id,filter) {
    const report = this.archive.read(id);
    if (!report || report.id !== id) throw new Error('Rapporto non disponibile.');
    let content;
    if (filter === undefined) {
      content = issueCsv(report);
    } else {
      if (typeof filter?.against !== 'string' || filter.revision !== this.archive.revision()) {
        throw new Error('Il confronto è cambiato. Riapplica i filtri prima di esportare.');
      }
      const {previous} = pair(this.archive.history(report.site),id,filter.against);
      const before = this.archive.read(previous.id);
      if (filter.revision !== this.archive.revision()) throw new Error('Riapri il confronto.');
      const items = variations(report,before);
      content = variationCsv(report,before,items,filter);
    }
    return {site:report.site,finished:report.finished,content};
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

  savePoint(recovery) {
    const {index,sites,limit,useModel,wordpress,completedIds,failures,capture,resume} = this.job;
    if (index >= sites.length) return null;
    const checkpoint = capture ? capture() : resume ?? null;
    if (recovery && !checkpoint) return null;
    const summary = {
      version:1, sites, limit, useModel, wordpress, simulate:this.job.simulate === true, site:sites[index], total:sites.length,
      position:index+1, completedIds, saved:Date.now(), done:checkpoint?.done ?? 0, found:checkpoint?.queue.length ?? 0,
      live:preview(checkpoint?.live,checkpoint?.done,sites[index]),recovery
    };
    this.archive.savePause(summary,{failures,checkpoint});
    return summary;
  }

  saveProgress(state) {
    const job = this.job;
    if (!job || this.current.signal.aborted || !state.done || ['analysis','robots'].includes(state.phase)) return;
    const last = job.attempt;
    // Un solo punto nello spazio della pausa. Le richieste ancora in volo
    // restano in attesa. Nessun timer e nessuna nuova richiesta al riavvio.
    if (!last && state.phase !== 'pages' && state.elapsed < 120000) return;
    if (last && state.elapsed-last.elapsed < 120000 && state.done-last.done < 500) return;
    job.attempt = {elapsed:state.elapsed,done:state.done};
    try {
      const summary = this.savePoint(true);
      if (summary) {
        job.recoveryPoint = {done:summary.done,saved:summary.saved};
        job.recoveryFailed = false;
      }
    } catch {
      // Un errore non cancella la precedente copia valida né ferma la scansione.
      job.recoveryFailed = true;
    }
  }

  pause() {
    if (!this.current || this.current.signal.aborted) return null;
    const summary = this.savePoint(false);
    if (!summary) return null;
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
    if (!this.current || this.job.resuming || this.job.paused || this.job.recoveryPoint) this.archive.clearPause();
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
        job.attempt = job.recoveryPoint = null;
        job.recoveryFailed = false;
        const progress = state => {
          this.saveProgress(state);
          if (state.phase === 'pages' && this.progress?.phase === 'pages' && Date.now() - last < 140) return;
          last = Date.now();
          this.progress = {...state, site, position:job.index + 1, total:sites.length,
            recovery:job.recoveryPoint,recoveryFailed:job.recoveryFailed};
          this.send('progress', this.progress);
        };
        try {
          const local = job.simulate ? readRevisedSample : readSample;
          const report = await scan(site, {
            limit, signal, progress, wordpress, read:site === sampleSite ? local : undefined,
            resume:job.resume, capture:get => { job.capture = get; }
          });
          signal.throwIfAborted();
          if (job.simulate) report.simulated = true;
          report.advice = {status:!report.issues.length ? 'empty' : useModel ? 'pending' : 'off'};
          if (job.resuming || job.recoveryPoint) this.archive.finishPause(report);
          else this.archive.save(report);
          completedIds.push(report.id);
          job.resuming = false;
          job.recoveryPoint = null;
          job.resume = job.capture = null;
          job.index++;
          if (report.advice.status === 'pending') this.pending.push(report.id);
          this.send('report', {site, id:report.id, latest:this.archive.latest(), simulated:report.simulated});
          void this.evaluateNext();
        } catch (error) {
          if (signal.aborted) break;
          const expected = /^(Impossibile leggere robots\.txt|Scansione fermata|Dati della scansione in pausa)/.test(error.message);
          failures.push({site, message:expected ? error.message : 'Analisi non riuscita. Controlla l’indirizzo e lo spazio disponibile.'});
          if (job.resuming || job.recoveryPoint) break;
          job.index++;
          job.capture = null;
        }
      }
    } finally {
      this.current = null;
      this.progress = null;
      this.job = null;
      if (!this.closing) {
        const paused = job.paused || (!signal.aborted && (job.resuming || job.recoveryPoint) ? this.pauseInfo() : null);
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
