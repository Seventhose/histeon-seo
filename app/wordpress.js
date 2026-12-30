'use strict';

const wpPanel = (() => {
  const node = id => document.getElementById('wp-' + id);
  const dialog = node('dialogo');
  let active;
  let generation = 0;
  let busy = false;

  function status(text = '',error = false) {
    node('esito').textContent = text;
    node('esito').hidden = !text;
    node('esito').classList.toggle('ponte__esito--errore',error);
  }

  function enable(enabled) {
    busy = !enabled;
    for (const id of ['invia','collega','verifica','apri','modello']) node(id).disabled = !enabled;
    if (active?.sent || active?.blocked) {
      node('modello').disabled = true;
      node('invia').disabled = true;
    }
  }

  function destination(data,checked) {
    const hint = node('gestore');
    hint.hidden = false;
    const field = active.change?.field;
    active.provider = data.provider;
    active.blocked = false;
    if (!Object.hasOwn(data,'provider')) {
      hint.textContent = checked ? 'Aggiorna il plugin per leggere il gestore SEO dalla suite.' :
        'Verifica il collegamento per sapere chi gestisce titolo e descrizione.';
      return;
    }
    active.blocked = !!field && field !== 'link' && !data.fields.includes(field);
    if (!data.provider) {
      hint.textContent = 'Campi SEO sospesi. Controlla la scheda Gestore SEO in WordPress.';
      return;
    }
    const name = data.provider === 'Histeon SEO' ? 'Histeon SEO autonomo' : data.provider;
    const fields = data.fields.map(key => key === 'title' ? 'titolo' : 'descrizione');
    hint.textContent = (checked ? 'Gestore SEO · ' : 'Ultima verifica · ') + name +
      ' · ' + (fields.join(' e ') || 'campi disattivati') +
      (active.blocked ? '. Abilita il campo in WordPress e verifica di nuovo.' : '');
  }

  function candidates() {
    const list = node('indirizzi');
    const query = node('valore').value.toLowerCase();
    list.replaceChildren();
    for (const page of active.report.pages) {
      if (page.kind !== 'html' || page.status !== 200 || !page.url.startsWith(active.site)) continue;
      if (!(page.url + ' ' + page.title).toLowerCase().includes(query)) continue;
      list.append(new Option(page.title || page.url,page.url));
      if (list.childElementCount >= 60) break;
    }
  }

  function form(change) {
    const {field,page} = change;
    const link = field === 'link';
    const title = field === 'title';
    const sources = link ? page.sources.filter(url => url.startsWith(active.site)) : [page.url];
    node('pagina').replaceChildren(...sources.map(url => new Option(url,url)));
    node('pagina').disabled = sources.length <= 1;
    node('prima').textContent = link ? page.url : (page[field] || 'Assente');
    node('tipo').textContent = link ? 'Link da sostituire' : 'Letto durante la scansione';
    node('titolo').textContent = link ? 'Correggi il link' : title ? 'Proponi un titolo SEO' : 'Proponi una descrizione SEO';
    node('etichetta').textContent = link ? 'Nuova destinazione' : title ? 'Nuovo titolo' : 'Nuova descrizione';
    const input = node('valore');
    input.maxLength = link ? 2048 : title ? 200 : 500;
    input.spellcheck = !link;
    input.value = '';
    input.placeholder = link ? 'Cerca una pagina o incolla l’indirizzo' : title ? 'Scrivi il titolo' : 'Scrivi la descrizione';
    input.removeAttribute('list');
    if (link) {
      const known = active.report.pages.find(p => p.url === page.location && p.status === 200 && p.kind === 'html');
      if (known) input.value = known.url;
      input.setAttribute('list','wp-indirizzi');
      candidates();
    }
    if (title && !page.title && page.h1) input.value = page.h1.slice(0,200);
    node('modello').hidden = link;
    if (!link && change.suggestion) input.value = change.suggestion;
    node('istruzioni').textContent = (link ? 'Scegli una pagina del rapporto con risposta HTTP 200. ' : '') +
      'La pagina cambierà solo dopo la conferma in WordPress.';
    node('invia').textContent = 'Invia proposta a WordPress';
    node('correzione').hidden = false;
  }

  async function open(report,change = null) {
    const current = ++generation;
    active = {report,change,sent:false};
    node('titolo').textContent = 'Collega WordPress';
    node('sito').textContent = report.site;
    for (const id of ['correzione','connessione','comandi','gestore']) node(id).hidden = true;
    enable(false);
    status('Controllo del sito…');
    dialog.showModal();
    try {
      const data = await window.seo.wordpress(report.id,'info');
      if (current !== generation) return;
      if (data.error) return status(data.error,true);
      active.site = data.site;
      destination(data,false);
      node('sito').textContent = data.site;
      node('impronta').textContent = data.fingerprint;
      node('codice').value = data.code;
      node('durata').textContent = data.temporary ?
        'Portachiavi non disponibile. Alla prossima apertura della suite dovrai ricollegare questo computer.' :
        'La chiave privata è protetta dal portachiavi del sistema e rimane sul computer.';
      node('connessione').open = !change;
      node('connessione').hidden = false;
      node('comandi').hidden = false;
      status();
      if (change) form(change);
      enable(true);
      node(change ? 'valore' : 'collega').focus();
    } catch { status('Impossibile preparare il collegamento.',true); }
  }

  async function perform(command) {
    if (busy) return;
    const current = generation;
    const {report,change,site} = active;
    let input;
    if (command === 'invia') {
      let after = node('valore').value.trim();
      if (!after) { node('valore').focus(); return status('Inserisci la correzione da proporre.',true); }
      if (change.field === 'link') {
        try { after = new URL(after,site).href; }
        catch { return status('Controlla l’indirizzo.',true); }
      }
      input = {field:change.field,url:node('pagina').value,old:change.page.url,after};
      if (change.field !== 'link' && active.provider) input.provider = active.provider;
    }
    enable(false);
    status('Operazione in corso…');
    try {
      const data = await window.seo.wordpress(report.id,command,input);
      if (current !== generation) return;
      if (data.error) {
        if (data.error.includes('non collegato')) node('connessione').open = true;
        status(data.error,true);
      } else if (command === 'stato') {
        destination(data,true);
        status('Collegato · In attesa ' + data.pending + ' · Applicate ' + data.applied);
        node('connessione').open = false;
      } else if (command === 'invia') {
        destination(data,true);
        active.sent = true;
        node('invia').textContent = 'Proposta inviata';
        node('pagina').disabled = true;
        node('valore').readOnly = true;
        status(data.recorded ? 'Proposta ricevuta. Apri le correzioni in WordPress per confrontare i valori e confermare.' :
          'Proposta ricevuta. Non inviarla di nuovo. La copia locale non è stata salvata. Controlla la proposta in WordPress.',!data.recorded);
        active.recorded = data.recorded;
        node('connessione').open = false;
      } else {
        status(command === 'collega' ? 'Conferma in WordPress, poi verifica il collegamento.' :
          active.recorded ? 'Dopo la conferma chiudi questo pannello e premi “Verifica sul sito” nel rapporto.' :
            'Dopo la conferma ripeti la scansione per controllare la pagina pubblicata.');
      }
    } catch { status('Operazione non riuscita. Controlla il pannello WordPress.',true); }
    finally { if (current === generation) enable(true); }
  }

  dialog.addEventListener('close',() => {
    if (active?.recorded) {
      const panel = document.getElementById('verifiche');
      panel.scrollIntoView({block:'nearest'});
      panel.querySelector('button')?.focus({preventScroll:true});
    }
    generation++;
    active = null;
    node('valore').readOnly = false;
    node('valore').value = '';
    node('codice').value = '';
    node('indirizzi').replaceChildren();
  });
  node('chiudi').addEventListener('click',() => dialog.close());
  node('modello').addEventListener('click',() => {
    if (modelsPanel.hasRequest()) {
      status('Hai una richiesta in corso. Chiudi questo pannello e apri Modelli per concluderla.',true);
      return;
    }
    if (!active?.sent && !busy) void modelsPanel.open(active.report,active.change);
  });
  node('invia').addEventListener('click',() => perform('invia'));
  node('verifica').addEventListener('click',() => perform('stato'));
  node('apri').addEventListener('click',() => perform('pannello'));
  node('collega').addEventListener('click',() => perform('collega'));
  node('codice').addEventListener('focus',() => node('codice').select());
  node('valore').addEventListener('input',() => { if (active?.change?.field === 'link') candidates(); });
  async function suggest(report,change) {
    if (dialog.open) {
      if (active?.report.id === report.id && active.change?.page.url === change.page.url &&
          active.change?.field === change.field && !active.sent && !busy) {
        node('valore').value = change.suggestion;
        node('valore').focus();
        status('Bozza inserita. Controlla il testo prima di inviarlo.');
        return;
      }
      const closed = new Promise(resolve => dialog.addEventListener('close',resolve,{once:true}));
      dialog.close();
      await closed;
    }
    return open(report,change);
  }
  return {open,suggest};
})();
