import { execFile } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';

const base = join(homedir(), '.local/share/modelli-locali');
export const weights = isAbsolute(process.env.HSEO_QWEN || '') ? process.env.HSEO_QWEN : join(base, 'Qwen3-8B-Q4_K_M.gguf');
export const binary = isAbsolute(process.env.HSEO_LLAMA || '') ? process.env.HSEO_LLAMA :
  join(base, 'llama.cpp/llama-b12651/llama-b12651/llama-completion');
export const modelName = 'Qwen3 8B';
const run = promisify(execFile);
let tail = Promise.resolve();

// Evita che priorità e bozze carichino due copie del modello contemporaneamente.
export function oneAtATime(signal,work) {
  const task = tail.then(() => {
    signal?.throwIfAborted();
    return work();
  });
  tail = task.then(()=>{},()=>{});
  return task;
}

export async function available() {
  try {
    await access(binary, constants.X_OK);
    await access(weights, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export function validateAdvice(data, issues) {
  const order = data?.ordine;
  const count = Math.min(3, issues.length);
  if (!Array.isArray(order) || order.length !== count || !count || new Set(order).size !== count ||
      order.some(id => !Number.isInteger(id) || id < 1 || id > issues.length)) {
    throw new Error('Selezione del modello non verificabile.');
  }
  // Il modello ordina le azioni entro la stessa priorità tecnica. Non può
  // far sparire un guasto a favore di una rifinitura editoriale.
  const tiers = ['Alta','Verifica','Bassa'];
  const ranked = [...order.map(id => issues[id - 1]), ...issues];
  return [...new Set(ranked)].sort((a,b) => tiers.indexOf(a.priority) - tiers.indexOf(b.priority))
    .slice(0, count).map(issue => issue.code);
}

function signals(report) {
  const pages = new Map((report.pages ?? []).map(page => [page.url,page]));
  return report.issues.map((item, i) => {
    let links = 0;
    let inMap = 0;
    let home = false;
    for (const {url} of item.items) {
      const page = pages.get(url);
      links += page?.linkCount ?? page?.sources?.length ?? 0;
      if (page?.inMap) inMap++;
      if (url === report.site || page?.home) home = true;
    }
    return (i+1) + '. ' + item.priority + ' · ' + item.title + ' · ' + item.items.length +
      ' URL, ' + links + ' link, ' + inMap + ' in sitemap' + (home ? ', include la home' : '');
  });
}

const recent = new Map();
export async function advise(report, signal) {
  const {issues} = report;
  if (!issues.length) return {status:'empty'};
  if (!(await available())) return {status:'unavailable'};
  const count = Math.min(3, issues.length);
  // Il testo del sito non entra nel prompt, solo etichette del programma e conteggi.
  const entries = signals(report);
  const key = entries.join('\n');
  if (signal?.aborted) return {status:'stopped'};
  if (recent.has(key)) return recent.get(key);
  const prompt = '<|im_start|>system\nOrdina gli interventi SEO. Prima Alta, poi Verifica, infine Bassa. ' +
    'A parità di priorità valuta impatto su navigazione e ricerca, home, link e pagine coinvolte. ' +
    'Scegli ' + count + ' ID distinti in ordine di priorità. Solo JSON.<|im_end|>\n<|im_start|>user\n' +
    entries.join('\n') + '\n/no_think<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n';
  const schema = {
    type:'object', properties:{ordine:{type:'array', items:{type:'integer', minimum:1, maximum:issues.length}, minItems:count, maxItems:count}},
    required:['ordine'], additionalProperties:false
  };
  const args = ['-m',weights,'--offline','--device','none','-ngl','0','--no-warmup','-t','5','-tb','5',
    '-c','2048','--temp','0','-n','60','-no-cnv','--no-display-prompt','--color','off','-j',JSON.stringify(schema),'-p',prompt];
  try {
    const {stdout} = await oneAtATime(signal,() => run(binary, args, {signal, timeout:240000, maxBuffer:256*1024, killSignal:'SIGKILL',
      env:{LANG:'C.UTF-8', PATH:'/usr/bin:/bin'}}));
    const parsed = JSON.parse(stdout.replace(/\s*\[end of text\]\s*$/, '').trim());
    const result = {status:'ready', name:modelName, order:validateAdvice(parsed, issues)};
    if (recent.size >= 100) recent.delete(recent.keys().next().value);
    recent.set(key,result);
    return result;
  } catch {
    return {status:signal?.aborted ? 'stopped' : 'failed'};
  }
}
