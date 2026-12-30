import { lstat, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { profiles } from '../connettore/profili.mjs';
import { Sessions, preview } from '../connettore/sessioni.mjs';
import { generateDraft } from '../fonti/bozze.mjs';

// L’AppImage monta i propri file in una cartella temporanea. Ai client serve il file stabile accanto all’app.
export async function configuration(packaged) {
  const name = 'histeon-seo-connector.mjs';
  const base = fileURLToPath(new URL('../connettore/',import.meta.url));
  const bundled = join(base,name);
  const external = packaged && process.env.APPIMAGE ? join(dirname(process.env.APPIMAGE),name) : bundled;
  try {
    const stat = await lstat(external);
    if (!stat.isFile() || stat.size > 131072 || packaged && external === bundled ||
        external !== bundled && !(await readFile(bundled)).equals(await readFile(external))) throw new Error();
    return {profiles:profiles(external),enabled:true};
  } catch {
    return {profiles:profiles(bundled).map(({id,label})=>({id,label})),enabled:false};
  }
}

export function models({data,archive,notify,copy,config,generate = generateDraft}) {
  let local;
  const sessions = new Sessions(data,state => {
    if (!state) local?.abort();
    notify(state);
  });
  async function draft(request) {
    const controller = local = new AbortController();
    try {
      const answer = await generate(sessions.localJob(request),controller.signal);
      if (!controller.signal.aborted) sessions.localResult(request,answer);
    } catch {
      if (!controller.signal.aborted && sessions.current()?.request === request) {
        sessions.revoke(request);
        notify({phase:'failed',error:'Il modello locale non ha restituito una bozza valida. Controlla le indicazioni o prova un altro modello.'});
      }
    } finally {
      if (local === controller) local = null;
    }
  }
  const reportFor = id => {
    const report = typeof id === 'string' && id.length === 36 && archive.read(id);
    if (!report) throw new Error('Apri un rapporto prima di proseguire.');
    return report;
  };

  function copyText(text) {
    if (!text || typeof text !== 'string' || text.length>65536) throw new Error('Testo da copiare non disponibile.');
    try { copy(text); return true; } catch { return false; }
  }

  async function handle(action,input = {}) {
    try {
      if (action === 'info') return {...config,state:sessions.current()};
      if (action === 'config') {
        return {copied:copyText(config.profiles.find(p=>p.id === input.client)?.config)};
      }
      if (action === 'preview') return {data:preview(reportFor(input.id),input)};
      if (action === 'start') {
        if (input.mode === 'mcp' && !config.enabled) throw new Error('Connettore non disponibile. Usa Solo chat.');
        const state = await sessions.start(reportFor(input.id),input);
        if (state.mode === 'local') {
          void draft(state.request);
          return {state};
        }
        return {state,copied:copyText(state.text)};
      }
      const state = sessions.current();
      if (!state || input.request !== state.request) throw new Error('Richiesta chiusa o scaduta.');
      if (action === 'copy') return {copied:copyText(state.phase === 'received' ? state.answer.bozza : state.text)};
      if (action === 'import') return {state:sessions.import(input.text)};
      if (action === 'revoke') {
        sessions.revoke(input.request);
        local?.abort();
        return {state:null};
      }
      if (action === 'accept' && state.phase === 'received') {
        const report = reportFor(state.id);
        if (state.task === 'plan') {
          const label = config.profiles.find(p=>p.id === state.client)?.label;
          report.plan = {label,client:state.client,mode:state.mode,items:state.answer.piano,accepted:new Date().toISOString()};
          archive.save(report);
        }
        const value = sessions.take(report.id,state.request);
        return {value,site:report.site,id:report.id};
      }
      throw new Error('Operazione non disponibile.');
    } catch (error) {
      return {error:error.code || error instanceof TypeError ? 'Operazione non riuscita. Riprova dal rapporto.' : error.message.slice(0,240)};
    }
  }
  return {handle,close:() => { local?.abort(); sessions.close(); }};
}
