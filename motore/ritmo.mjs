import { setTimeout as wait } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';

// Il limite vale per tutto il sito, comprese le varianti con e senza www.
// Si attende la partenza precedente, senza trattenere le altre risposte.
export function pacedReader(load, {delay,signal,limited,previous}) {
  let gate = Promise.resolve();
  let interval = delay;
  let serial = false;
  const pause = previous ? Math.max(0,Date.now()-previous.saved) : Infinity;
  let last = performance.now()-pause + (previous ? Math.max(previous.interval-delay,0) : 0);
  let stopped = false;
  const cancel = new AbortController();
  const waiting = signal ? AbortSignal.any([signal,cancel.signal]) : cancel.signal;
  function setDelay(ms) {
    if (ms > 300000) throw new Error('Scansione fermata. Il sito chiede un’attesa superiore a cinque minuti fra le richieste.');
    interval = Math.max(interval,ms);
    if (ms > 0) serial = true;
  }
  function read(url, maxBytes) {
    const turn = gate.then(async () => {
      while (!stopped) {
        signal?.throwIfAborted();
        const remaining = last + interval - performance.now();
        if (remaining <= 0) break;
        try { await wait(Math.ceil(remaining),undefined,{signal:waiting}); }
        catch (error) { if (!stopped) throw error; }
      }
      signal?.throwIfAborted();
      if (stopped) return null;
      last = performance.now();
      const response = Promise.resolve(load(url,maxBytes)).then(value => {
        if (value.status === 429 && !stopped) {
          stopped = true;
          cancel.abort();
          limited();
        }
        return value;
      });
      return {response};
    });
    gate = turn.then(() => {},() => {});
    return turn.then(request => request?.response ?? null);
  }
  return {read,setDelay,get interval() { return interval; },get serial() { return serial; }};
}

// Il cursore indicizza un vettore che può crescere mentre si esamina l’HTML.
// Non oltrepassare una nuova origine prima di averne verificato robots.txt.
export async function collectPages({entries,offset,parallel,ready,fetch,accept,stopped,signal}) {
  const active = [];
  let cursor = offset;
  while (active.length || (!stopped() && cursor < entries.length)) {
    while (!stopped() && active.length < parallel && cursor < entries.length) {
      signal?.throwIfAborted();
      const page = entries[cursor];
      if (!ready(page)) {
        if (active.length) break;
        const result = await fetch(page);
        signal?.throwIfAborted();
        if (result) accept(page,result);
        cursor++;
        continue;
      }
      // Un annullamento può lasciare più letture da chiudere. Tutte le
      // promesse hanno il proprio gestore, anche se la prima è ancora aperta.
      active.push(fetch(page).then(result => ({page,result}),error => ({error})));
      cursor++;
    }
    if (!active.length) break;
    const {page,result,error} = await active.shift();
    signal?.throwIfAborted();
    if (error) throw error;
    if (result) accept(page,result);
  }
}
