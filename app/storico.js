'use strict';

const historyPanel = (() => {
  function example() {
    const row = el('div','storico__esempio');
    row.append(el('p','testo','Simula la correzione di un errore 404, di un titolo ripetuto e di una descrizione mancante. Il rapporto originale resta disponibile.'));
    const tryIt = button('Prova il confronto','secondaria',event => start(event,true));
    tryIt.id = 'prova-confronto';
    tryIt.disabled = state.busy || Boolean(state.paused) || wpChecks.busy || state.multiple;
    row.append(tryIt);
    return row;
  }

  function selectors(data) {
    const {report,history,ticket} = data;
    const bar = el('div','riferimenti');
    const index = history.findIndex(run => run.id === report.id);
    function picker(id,label,from,selected) {
      const field = el('label','riferimenti__campo');
      field.append(el('span','testata__sezione',label));
      const select = el('select');
      select.id = id;
      for (let i=from;i<history.length;i++) {
        const run = history[i];
        const stampText = number(history.length-i) + ' · ' + stamp(run.finished);
        const text = stampText + (run.partial ? ' · Parziale' : '');
        select.add(new Option(text,run.id,false,run.id === selected));
      }
      select.addEventListener('change',async () => {
        const current = id === 'riferimento' ? report.id : select.value;
        const against = id === 'riferimento' ? select.value : undefined;
        bar.setAttribute('aria-busy','true');
        await choose(report.site,current,'history',false,against,id);
        if (bar.isConnected) {
          select.value = selected;
          bar.removeAttribute('aria-busy');
        }
      });
      field.append(select);
      bar.append(field);
    }
    picker('rapporto-aperto','Rapporto aperto',0,report.id);
    if (ticket.against) picker('riferimento','Confronta con',index+1,ticket.against);
    return bar;
  }

  function cell(text,label,missing) {
    const value = el('div','variazioni__valore');
    value.append(el('span','testata__sezione',label),el(missing ? 'em' : 'span','',text));
    return value;
  }

  function pageRow(row,key) {
    const page = state.pageByUrl.get(row.url);
    const li = el('li','elenco__voce variazioni__pagina');
    const head = el('div','variazioni__intestazione');
    head.append(page ? button(relative(row.url),'prova__url',() => showPage(row.url)) : el('code','',relative(row.url)));
    if (page?.title) head.append(el('span','variazioni__titolo',page.title));
    li.append(head);
    for (const change of row.fields) {
      if (key && key !== change.key) continue;
      const line = el('div','variazioni__riga');
      const name = el('div','variazioni__campo',change.label);
      const before = cell(change.before,'Prima',change.emptyBefore);
      const after = cell(change.after,'Ora',change.emptyAfter);
      line.append(name,before,after);
      if (change.suggest && page && canPropose()) {
        const title = change.key === 'title' ? 'Proponi il titolo precedente' : 'Proponi la descrizione precedente';
        const restore = button(title,'testuale variazioni__proponi',() => wpPanel.open(state.data.report,{
          page,field:change.key,suggestion:change.before
        }));
        restore.setAttribute('aria-haspopup','dialog');
        before.append(restore);
      }
      li.append(line);
    }
    return li;
  }

  function changes(data) {
    const rows = data.delta.variations;
    const section = el('section','variazioni');
    section.setAttribute('aria-label','Variazioni per pagina');
    const heading = el('div','variazioni__testata');
    const jump = button('Vai ai riscontri','testuale',() => {
      const label = $('esiti-confronto');
      label.focus({preventScroll:true});
      label.scrollIntoView({block:'start'});
    });
    heading.append(el('h2','','Variazioni per pagina'),jump);
    section.append(heading);
    if (data.delta.incomplete) section.append(el('p','avviso','Almeno una scansione è parziale. Un indirizzo non osservato potrebbe essere ancora presente sul sito.'));
    if (!rows.length) {
      section.append(el('p','testo','Nessuna variazione rilevata nei campi confrontati.'));
      return section;
    }
    const toolbar = el('div','pagine__filtri');
    const search = el('label','campo');
    const input = el('input');
    input.type = 'search';
    input.id = 'cerca-variazioni';
    input.placeholder = 'Cerca URL o testo prima e dopo';
    input.setAttribute('aria-label',input.placeholder);
    search.append(icon('search'),input);
    const filter = el('select');
    filter.id = 'campo-variazioni';
    filter.setAttribute('aria-label','Filtra le variazioni per campo');
    filter.add(new Option('Tutte le variazioni',''));
    const options = new Map();
    for (const row of rows) {
      for (const field of row.fields) {
        const info = options.get(field.key);
        if (info) info.count++;
        else options.set(field.key,{label:field.label,count:1});
      }
    }
    for (const [key,info] of options) filter.add(new Option(info.label + ' · ' + number(info.count),key));
    toolbar.append(search,filter);
    const status = el('p','testo');
    status.setAttribute('role','status');
    const list = el('ul','elenco');
    const nav = el('div','pagine__pagina');
    const size = 8;
    let offset = 0;
    let matches = rows;
    const previous = button('Precedenti','secondaria',() => move(-size));
    const next = button('Successive','secondaria',() => move(size));
    nav.append(previous,next);
    const tools = el('div','variazioni__testata');
    const result = el('p','testo');
    result.id = 'esito-variazioni';
    result.setAttribute('role','status');
    result.hidden = true;
    const save = button('Esporta variazioni','testuale testata__esporta',download);
    save.id = 'esporta-variazioni';
    save.prepend(icon('download',17));
    tools.append(status,save);
    section.append(toolbar,tools,result,list,nav);
    async function download() {
      if (save.disabled) return;
      const selection = new Set(matches);
      const indices = [];
      rows.forEach((item,index) => { if (selection.has(item)) indices.push(index); });
      const {id,against,revision} = data.ticket;
      save.disabled = input.disabled = filter.disabled = true;
      result.hidden = false;
      result.textContent = 'Preparazione del CSV…';
      try {
        const response = await window.seo.export(id,{against,revision,field:filter.value,rows:indices});
        result.textContent = response.error || (response.saved ? 'Variazioni salvate in CSV · ' + number(indices.length) + ' URL' : '');
      } catch {
        result.textContent = 'Impossibile esportare le variazioni. Riapri il confronto e riprova.';
      } finally {
        save.disabled = input.disabled = filter.disabled = false;
        result.hidden = !result.textContent;
      }
    }
    function draw() {
      const end = Math.min(matches.length,offset+size);
      list.replaceChildren(...matches.slice(offset,end).map(row => pageRow(row,filter.value)));
      list.hidden = !matches.length;
      save.disabled = !matches.length || filter.disabled;
      status.textContent = countText(offset,end,matches.length,'Nessuna variazione corrisponde ai filtri.');
      previous.disabled = !offset;
      next.disabled = end >= matches.length;
      nav.hidden = matches.length <= size;
    }
    function move(step) {
      offset += step;
      draw();
      list.querySelector('button')?.focus({preventScroll:true});
      toolbar.scrollIntoView({block:'start'});
    }
    // La ricerca prepara un indice solo al primo carattere. Cambiando
    // campo si libera il precedente, insieme ai testi esclusi dal filtro.
    let index = new WeakMap();
    let indexedKey = '';
    function apply() {
      result.hidden = true;
      const words = terms(input.value);
      const key = filter.value;
      if (indexedKey !== key) {
        index = new WeakMap();
        indexedKey = key;
      }
      offset = 0;
      matches = !key && !words.length ? rows : rows.filter(row => {
        if (key && !row.fields.some(field => field.key === key)) return false;
        if (!words.length) return true;
        let text = index.get(row);
        if (!text) {
          const parts = [row.url,state.pageByUrl.get(row.url)?.title];
          for (const change of row.fields) {
            if (!key || key === change.key) parts.push(change.label,change.before,change.after);
          }
          text = fold(parts.join(' '));
          index.set(row,text);
        }
        return words.every(word => text.includes(word));
      });
      draw();
    }
    input.addEventListener('input',apply);
    filter.addEventListener('change',apply);
    draw();
    return section;
  }
  return {selectors,changes,example};
})();
