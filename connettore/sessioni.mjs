import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmod, lstat, mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { preview, message, prompt, validate } from './richieste.mjs';

export { preview };

const limit = 48 * 1024;
const absent = 'Richiesta chiusa o scaduta. Preparane una nuova da Modelli.';

function parse(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > limit) throw new Error('Risposta troppo lunga.');
  const raw = text.trim();
  const fenced = raw.match(/^(\x60{3}|~{3})(?:json)?\s*([\s\S]*?)\s*\1$/i);
  try { return JSON.parse(fenced ? fenced[2] : raw); }
  catch { throw new Error('Incolla la risposta JSON completa del modello.'); }
}

// La cartella è privata. Ogni richiesta usa un socket diverso, senza file indice permanente.
export class Sessions {
  constructor(data,notify,duration = 15*60000) {
    this.dir = join(data,'modelli');
    this.notify = notify;
    this.duration = duration;
    this.active = null;
    this.closed = false;
  }

  current() {
    this.expire();
    const a = this.active;
    if (!a || a.phase === 'opening') return null;
    const {id,site,finished,request,task,client,mode,url,phase,ends,text,answer,read} = a;
    return {id,site,finished,request,task,client,mode,url,phase,ends,text,answer,read};
  }

  expire() {
    const a = this.active;
    if (a?.phase === 'waiting' && a.ends <= Date.now()) {
      this.reset();
      this.notify(null);
    }
  }

  async start(report,opts) {
    this.expire();
    if (this.closed || this.active) throw new Error('Concludi o revoca prima la richiesta in corso.');
    const data = preview(report,opts);
    const {task,client,mode} = opts;
    const request = randomUUID();
    const job = message(request,task,data);
    const a = this.active = {id:report.id,site:report.site,finished:report.finished,request,task,client,mode,
      url:task === 'plan' ? undefined : opts.url,phase:'opening',job,text:mode === 'local' ? '' : prompt(job,mode),read:false};
    try {
      if (mode === 'mcp') await this.listen(a);
      if (this.active !== a || this.closed) throw new Error();
      a.phase = 'waiting';
      a.ends = Date.now()+this.duration;
      a.timer = setTimeout(() => {
        if (this.active === a && a.phase === 'waiting') {
          this.reset();
          this.notify(null);
        }
      },this.duration);
      a.timer.unref();
      return this.current();
    } catch {
      this.disconnect(a);
      if (this.active === a) this.active = null;
      throw new Error('Non riesco ad aprire il canale privato. Verifica la cartella dei dati o usa Solo chat.');
    }
  }

  async listen(a) {
    await mkdir(this.dir,{recursive:true,mode:0o700});
    const info = await lstat(this.dir);
    const path = join(this.dir,'m-'+a.request.slice(0,13)+'.sock');
    if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077) || Buffer.byteLength(path)>106 || this.closed) {
      throw new Error();
    }
    const server = a.server = createServer({allowHalfOpen:true},socket => {
      let size = 0;
      const chunks = [];
      socket.setTimeout(4000,() => socket.destroy());
      socket.on('error',() => socket.destroy());
      socket.on('data',chunk => {
        size+=chunk.length;
        if (size>limit) return socket.destroy();
        chunks.push(chunk);
      });
      socket.on('end',() => {
        if (socket.destroyed) return;
        try {
          const raw = new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
          const value = this.exchange(a,parse(raw));
          socket.end(JSON.stringify({value}));
        } catch (error) {
          socket.end(JSON.stringify({error:error instanceof TypeError ? 'Messaggio non valido.' : error.message}));
        }
      });
    });
    server.maxConnections = 8;
    server.listen(path);
    await once(server,'listening');
    server.on('error',() => {
      if (this.active === a) {
        this.reset();
        this.notify(null);
      }
    });
    await chmod(path,0o600);
  }

  exchange(a,packet) {
    this.expire();
    if (this.active !== a || a.phase !== 'waiting' || packet?.data?.richiesta !== a.request) throw new Error(absent);
    if (packet.op === 'leggi' && Object.keys(packet.data).length === 1) {
      if (!a.read) {
        a.read = true;
        this.notify(this.current());
      }
      return a.job;
    }
    if (packet.op !== 'consegna') throw new Error('Operazione non disponibile.');
    this.receive(a,packet.data);
    this.notify(this.current());
    return {ricevuta:true,messaggio:'La proposta attende la revisione in Histeon SEO. Nessuna modifica applicata.'};
  }

  receive(a,data) {
    a.answer = validate(a.job,a.task,data);
    a.phase = 'received';
    a.text = '';
    this.disconnect(a);
  }

  import(text) {
    this.expire();
    const a = this.active;
    if (a?.phase !== 'waiting' || a.mode !== 'chat') throw new Error(absent);
    this.receive(a,parse(text));
    return this.current();
  }

  localJob(request) {
    this.expire();
    const a = this.active;
    if (a?.phase !== 'waiting' || a.mode !== 'local' || request !== a.request) throw new Error(absent);
    return a.job;
  }

  localResult(request,value) {
    this.localJob(request);
    if (typeof value !== 'object' || value === null || Array.isArray(value) || Object.keys(value).length !== 1 ||
        !Object.hasOwn(value,'bozza')) throw new Error('Il modello deve restituire solo il testo della bozza.');
    this.receive(this.active,{richiesta:request,bozza:value.bozza});
    this.notify(this.current());
  }

  take(id,request) {
    const a = this.active;
    if (a?.phase !== 'received' || a.request !== request || a.id !== id) throw new Error(absent);
    const result = {client:a.client,mode:a.mode,task:a.task,url:a.url,...a.answer};
    this.reset();
    return result;
  }

  revoke(request) {
    if (!this.active || this.active.request !== request) throw new Error(absent);
    this.reset();
  }

  disconnect(a) {
    clearTimeout(a.timer);
    if (a.server?.listening) a.server.close();
  }

  reset() {
    if (this.active) this.disconnect(this.active);
    this.active = null;
  }

  close() {
    this.closed = true;
    this.reset();
  }
}
