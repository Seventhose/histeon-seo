'use strict';

const modelsPanel = (() => {
  const node = id => document.getElementById('mod-'+id);
  const dialog = document.getElementById('modelli');
  const nav = document.getElementById('apri-modelli');
  let config;
  let active;
  let report;
  let pages = [];
  let generation = 0;
  let generationPreview = 0;
  let busy = false;

  function status(text = '',error = false) {
    node('stato').hidden = !text;
    node('stato').classList.toggle('modelli__errore',error);
    node('stato').textContent = text;
  }

  function badge() {
    const tag = active?.phase;
    if (tag) nav.dataset.stato = tag;
    else delete nav.dataset.stato;
    const label = tag === 'received' ? 'Modelli · Risposta da esaminare' :
      tag ? 'Modelli · Richiesta in corso' : 'Modelli';
    nav.setAttribute('aria-label',label);
    nav.title = label;
  }

  function fields() {
    return {id:report?.id,task:node('compito').value,client:node('client').value,
      mode:node('client').value === 'local' ? 'local' : node('mcp').checked ? 'mcp' : 'chat',
      url:node('pagina').value,brief:node('note').value};
  }

  function selectPages(url) {
    const search = node('filtra').value.trim().toLowerCase();
    const list = node('pagina');
    list.replaceChildren();
    node('filtra').hidden = pages.length<=80;
    const selected = pages.find(p => p.url === url);
    if (selected) list.append(new Option(address(selected.url),selected.url));
    for (const page of pages) {
      if (page === selected || search && !(page.url+' '+page.title).toLowerCase().includes(search)) continue;
      list.append(new Option(address(page.url)+(page.title ? ' · '+page.title : ''),page.url));
      if (list.childElementCount>=80) break;
    }
  }

  function localOption(preferLocal = false) {
    const select = node('client');
    const option = select.querySelector('option[value="local"]');
    if (node('compito').value === 'plan' || !state.model) {
      if (select.value === 'local') select.value = 'codex';
      option?.remove();
    } else {
      if (!option) select.prepend(new Option(state.model+' · locale','local'));
      if (preferLocal) select.value = 'local';
    }
  }

  function profile() {
    const local = node('client').value === 'local';
    node('modo').hidden = node('spiegazione').hidden = local;
    node('locale').hidden = node('compito').value !== 'plan';
    node('consiglio').textContent = local ? 'La bozza viene scritta su questo PC. Puoi controllarla prima di usarla.' :
      'Scegli il modello nella tua conversazione. Qui prepari i dati da condividere.';
    node('prepara').textContent = local ? 'Genera bozza in locale' : 'Prepara e copia richiesta';
    if (local) {
      node('istruzioni').hidden = true;
      return;
    }
    const selected = config.profiles.find(i => i.id === node('client').value);
    const mcp = node('mcp').checked;
    node('istruzioni').hidden = !mcp;
    node('collega').textContent = 'Prima configurazione · '+selected.label;
    node('aiuto').textContent = selected.help || '';
    node('config').value = selected.config || '';
    node('config').rows = selected.config?.startsWith('{') ? 6 : 3;
    node('spiegazione').textContent = !config.enabled ?
      'Per usare MCP tieni il file histeon-seo-connector.mjs originale accanto all’app. Puoi usare Solo chat anche senza quel file.' :
      mcp ? (selected.id === 'chatgpt' ? 'Richiede un Secure MCP Tunnel di OpenAI. Per usarlo senza tunnel scegli Solo chat.' :
        'Incolla la richiesta nel client collegato. La risposta arriva qui, pronta da rivedere.') :
        'Incolla la richiesta nella chat che preferisci. Poi riporta qui la risposta JSON. Non serve configurare nulla.';
  }

  function drawPreview(data,plan) {
    const list = node('dati');
    const line = (name,value) => {
      const row = el('div','modelli__dato');
      row.append(el('strong','',name),el('p','',value || 'Assente'));
      list.append(row);
    };
    list.replaceChildren();
    if (plan) {
      line(data.parziale ? 'Scansione parziale' : 'Scansione terminata',number(data.indirizzi)+' URL · '+number(data.pagineHTML)+' pagine HTML · '+number(data.conRilievi)+' URL con rilievi');
      for (const g of data.interventi) {
        line(g.titolo,g.codice+' · '+g.priorita+' · '+number(g.numero)+' URL · '+number(g.link)+' link · '+
          number(g.mappa)+' in sitemap · '+(g.home ? 'Home inclusa' : 'Home esclusa'));
        list.lastElementChild.append(el('p','',g.azione),el('p','',g.verifica));
      }
    } else {
      line('Titolo',data.titolo);
      line('Intestazione H1',data.h1);
      line('Descrizione',data.descrizione);
    }
  }

  async function showData() {
    const current = ++generationPreview;
    status();
    node('prepara').disabled = true;
    node('dati').textContent = '';
    if (!report) return;
    const input = fields();
    const plan = input.task === 'plan';
    node('campi').hidden = plan;
    node('ambito').hidden = input.mode === 'local';
    node('dati').setAttribute('aria-label',input.mode === 'local' ? 'Dati per il modello locale' : 'Dati da condividere');
    node('ambito').textContent = plan ? 'Condividi solo conteggi e controlli tecnici. Gli indirizzi e i testi del sito restano sul PC.' :
      'Condividi il titolo, l’intestazione H1, la descrizione e le tue note. Controlla che non contengano dati riservati.';
    node('dettagli').open = !plan;
    const result = await window.seo.models('preview',input);
    if (current !== generationPreview || active || !dialog.open) return;
    if (result.error) {
      node('anteprima').textContent = 'Dati non disponibili';
      status(result.error,true);
      return;
    }
    const data = result.data;
    node('anteprima').textContent = plan ? 'Anteprima · '+number(data.interventi.length)+' interventi · '+number(data.indirizzi)+' URL' : 'Dati della pagina';
    drawPreview(data,plan);
    node('prepara').disabled = false;
  }

  function display() {
    const waiting = active?.phase === 'waiting';
    const received = active?.phase === 'received';
    node('scelta').hidden = Boolean(active) || !report;
    node('ricevuta').hidden = !received;
    node('attesa').hidden = !waiting;
    node('revoca').hidden = !active;
    node('revoca').textContent = received ? 'Scarta risposta' : 'Revoca richiesta';
    node('titolo').textContent = received ? 'Esamina la risposta' : waiting ? 'Richiesta al modello' : 'Modelli';
    node('contesto').textContent = report ? address(report.site)+' · '+stamp(report.finished) : 'Seleziona un rapporto o avvia una scansione.';
    node('richiesta').value = waiting ? active.text : '';
    node('proposta').replaceChildren();
    if (!active) {
      profile();
      void showData();
      return;
    }
    const local = active.mode === 'local';
    const label = local ? state.model : config.profiles.find(p=>p.id === active.client).label;
    const manual = active.mode === 'chat';
    if (waiting) {
      node('calcolo').hidden = !local;
      node('richiesta').hidden = node('copia').hidden = local;
      node('manuale').hidden = !manual;
      if (local) {
        node('passo').textContent = 'Bozza in preparazione · '+label;
        node('durata').textContent = 'Puoi chiudere questo pannello. Se il modello sta ordinando le priorità, la bozza parte subito dopo.';
        node('revoca').textContent = 'Interrompi generazione';
        return;
      }
      node('passo').textContent = (active.read ? 'Richiesta letta' : 'Incolla nella chat')+' · '+label;
      node('durata').textContent = (manual ? 'Quando ricevi il JSON, incollalo qui sotto.' : 'Puoi chiudere il pannello mentre attendi la risposta.')+
        ' La richiesta scade alle '+time(active.ends)+'.';
      return;
    }
    node('risposta').value = '';
    const plan = active.task === 'plan';
    const field = active.task === 'title' ? 'Titolo SEO' : 'Descrizione SEO';
    node('esamina').textContent = (plan ? 'Piano di intervento' : field)+(local ? ' · '+label+' in locale' : ' · Profilo '+label);
    const area = node('proposta');
    node('copia-bozza').hidden = plan;
    if (plan) {
      area.append(...planItems(report,active.answer.piano,false));
      node('verifica').textContent = 'Controlla le indicazioni prima di salvarle nel rapporto. Il sito non cambia.';
      node('usa').textContent = report.plan ? 'Sostituisci piano salvato' : 'Salva nel rapporto';
    } else {
      area.append(el('div','testo',active.url),el('p','',active.answer.bozza));
      const canSend = canProposeDraft(active);
      node('copia-bozza').hidden = !canSend;
      node('verifica').textContent = canSend ? 'Puoi modificare la bozza prima di inviarla. La pubblicazione richiede la conferma in WordPress.' :
        report.site === state.sample ? 'Questo è il sito di prova. Puoi copiare la bozza e leggerla nella tua applicazione preferita.' :
        'Per inviare una proposta a WordPress usa l’ultimo rapporto del sito.';
      node('usa').textContent = canSend ? 'Prepara proposta WordPress' : 'Copia e concludi';
    }
    node('esamina').focus();
  }

  async function open(current,change) {
    const token = ++generation;
    report = current;
    if (active && active.id !== current?.id) {
      const data = await window.seo.view(active.site,active.id);
      if (token !== generation) return;
      report = data.report;
    }
    status();
    node('note').value = '';
    node('filtra').value = '';
    node('istruzioni').open = false;
    pages = report?.pages.filter(p => p.kind === 'html' && p.status === 200) || [];
    node('compito').value = change?.field || (report?.issues.length || !pages.length ? 'plan' : 'title');
    localOption(Boolean(change));
    const locked = Boolean(change && !active);
    node('compito').disabled = node('pagina').disabled = locked;
    selectPages(change?.page?.url);
    if (locked) node('filtra').hidden = true;
    dialog.showModal();
    nav.setAttribute('aria-expanded','true');
    display();
    if (!active) node('client').focus();
    dialog.scrollTop = 0;
  }

  function updated(next) {
    const failed = next?.phase === 'failed';
    active = failed ? null : next;
    badge();
    if (dialog.open) {
      display();
      if (failed) status(next.error,true);
      else if (!next) status('La richiesta è scaduta. Puoi prepararne una nuova.',true);
      else if (active.phase === 'received') status();
    } else if (failed) message(next.error,true);
    else if (active?.phase === 'received') {
      message('È arrivata una risposta. Apri Modelli per esaminarla.');
    } else if (!next) message('La richiesta al modello è scaduta.');
  }

  async function perform(action) {
    if (busy) return;
    busy = true;
    const previous = active;
    const ref = {request:previous?.request};
    try {
      status();
      const input = action === 'start' ? fields() : action === 'config' ? {client:node('client').value} :
        action === 'import' ? {...ref,text:node('risposta').value} : ref;
      let copied = false;
      if (action === 'accept' && previous?.answer?.bozza && !canProposeDraft(previous)) {
        const value = await window.seo.models('copy',ref);
        if (!value.copied) return status('Non riesco a copiare il testo. Selezionalo e copialo a mano.',true);
        copied = true;
      }
      const result = await window.seo.models(action,input);
      if (result.error) return status(result.error,true);
      if (action === 'accept') {
        active = null;
        badge();
        dialog.close();
        const {site,id,value} = result;
        if (value.piano) {
          await choose(site,id);
          $('piano-esterno')?.scrollIntoView({block:'nearest'});
          $('piano-esterno')?.querySelector('button')?.focus({preventScroll:true});
          message('Piano salvato nel rapporto.');
        } else if (copied) {
          message('Bozza copiata negli appunti.');
        } else {
          const data = await window.seo.view(site,id);
          const page = data.report?.pages.find(p => p.url === value.url);
          if (!page || data.history[0]?.id !== id) {
            message('Il rapporto è cambiato. Riparti dalla pagina aggiornata.',true);
            return;
          }
          await wpPanel.suggest(data.report,{page,field:value.task,suggestion:value.bozza});
        }
        return;
      }
      if ('state' in result) {
        active = result.state;
        badge();
        node('risposta').value = '';
        if (dialog.open) {
          display();
          if (action === 'start') {
            dialog.scrollTop = 0;
            node(active.mode === 'local' ? 'revoca' : 'copia').focus({preventScroll:true});
          }
          if (action === 'revoke') node('client').focus();
        }
      }
      if ('copied' in result) {
        const name = action === 'config' ? 'Configurazione copiata' : previous?.answer?.bozza ? 'Bozza copiata' : 'Richiesta copiata';
        status(result.copied ? name+' negli appunti.' : 'Seleziona il testo e copialo a mano.',!result.copied);
      }
    } catch { status('Operazione non riuscita. Riapri Modelli e riprova.',true); }
    finally { busy = false; }
  }

  function canProposeDraft(job) {
    return job.site !== state.sample && state.latest.find(row => row.site === job.site)?.id === job.id;
  }

  async function init() {
    config = await window.seo.models('info');
    active = config.state;
    badge();
    for (const p of config.profiles) node('client').append(new Option(p.label,p.id));
    node('client').value = 'codex';
    node('mcp').disabled = !config.enabled;
    if (!config.enabled) node('chat').checked = true;
    node('locale').textContent = state.model ? state.model+' resta disponibile in locale da Interventi.' : 'Il modello locale non è disponibile.';
    nav.addEventListener('click',() => open(state.data?.report));
    node('chiudi').addEventListener('click',() => dialog.close());
    dialog.addEventListener('close',() => {
      generation++;
      generationPreview++;
      nav.removeAttribute('aria-expanded');
      node('note').value = '';
      node('richiesta').value = '';
      node('risposta').value = '';
      node('proposta').replaceChildren();
      node('dati').textContent = '';
      node('pagina').replaceChildren();
      pages = [];
      report = null;
    });
    for (const id of ['client','mcp','chat']) {
      node(id).addEventListener('change',() => {
        if (id === 'client') {
          node('chat').checked = !config.enabled || node('client').value === 'chatgpt';
          if (!node('chat').checked) node('mcp').checked = true;
        }
        profile();
        void showData();
      });
    }
    node('compito').addEventListener('change',() => {
      localOption();
      profile();
      void showData();
    });
    node('pagina').addEventListener('change',showData);
    node('filtra').addEventListener('input',() => { selectPages(); void showData(); });
    for (const [id,action] of Object.entries({prepara:'start','copia-config':'config',copia:'copy',
      'copia-bozza':'copy',importa:'import',usa:'accept',revoca:'revoke'})) {
      node(id).addEventListener('click',() => perform(action));
    }
  }

  return {init,updated,open,hasRequest:() => Boolean(active)};
})();
