'use strict';

const pathsPanel = (() => {
  const index = new WeakMap();
  let routes;
  async function init() {
    ({routes} = await import('./percorsi.mjs'));
  }
  function paths(report) {
    if (!index.has(report)) index.set(report,routes(report));
    return index.get(report);
  }

  function controls(report,change) {
    const data = paths(report);
    const panel = el('div','distanze');
    const strip = el('div','distanze__filtri');
    strip.setAttribute('role','group');
    strip.setAttribute('aria-label','Distanza dalla pagina iniziale nei link osservati');
    strip.append(el('span','distanze__nome','Dalla pagina iniziale'));
    const controls = [];
    let active = 'all';
    function add(value,label,count) {
      if (!count) return;
      const item = button(label,'distanze__filtro',() => {
        active = value === active ? 'all' : value;
        for (const other of strip.querySelectorAll('button')) other.setAttribute('aria-pressed',String(other.dataset.depth === active));
        change();
      });
      item.dataset.depth = value;
      item.setAttribute('aria-pressed',String(value === active));
      const badge = el('span','distanze__totale');
      controls.push({item,label,value,badge});
      item.append(badge);
      strip.append(item);
    }
    add('all','Tutti',report.pages.length);
    for (const [i,count] of data.counts.entries()) {
      add(i === 5 ? 'none' : String(i),i === 5 ? 'Senza percorso' : i === 4 ? '4 o più clic' : i + ' clic',count);
    }
    panel.append(strip);
    if (data.limited) panel.append(el('p','testo','I percorsi si basano sui link salvati. La scansione o le provenienze sono parziali.'));
    function update(counts,total) {
      for (const {item,label,value,badge} of controls) {
        const n = value === 'all' ? total : counts[value === 'none' ? 5 : Number(value)];
        badge.textContent = number(n);
        item.setAttribute('aria-label',label + ', ' + number(n) + ' URL');
        item.disabled = !n && value !== active && value !== 'all';
      }
    }
    function select(pages) {
      const all = pages === report.pages;
      if (all) update(data.counts,pages.length);
      if (all && active === 'all') return pages;
      const counts = [0,0,0,0,0,0];
      const selected = active === 'none' ? 5 : Number(active);
      const subset = [];
      for (const page of pages) {
        const depth = data.distance(page.url);
        const bucket = depth === null ? 5 : Math.min(depth,4);
        counts[bucket]++;
        if (bucket === selected) subset.push(page);
      }
      if (!all) update(counts,pages.length);
      return active === 'all' ? pages : subset;
    }
    return {panel,select};
  }

  function describe(page) {
    const report = state.data.report;
    const data = paths(report);
    const steps = data.path(page.url);
    const result = el('dd','percorso');
    if (!steps.length) {
      result.append(el('span','','Nessun percorso rilevato nei link interni salvati.'));
      if (page.sources.length) result.append(el('p','testo','Ci sono collegamenti in ingresso. Controlla se si può arrivare alle pagine di provenienza dall’indirizzo iniziale.'));
      else if (page.inMap || page.inWordPress) result.append(el('p','testo','La sitemap o l’elenco WordPress possono includere un indirizzo anche in assenza di link interni.'));
      return result;
    }
    if (steps.length === 1) {
      result.textContent = 'Pagina iniziale · 0 clic';
      return result;
    }
    result.append(el('strong','',number(data.distance(page.url)) + ' clic nel percorso più breve osservato'));
    const list = el('ol','percorso__tappe');
    const nav = el('div','percorso__azioni');
    const size = 6;
    let offset = 0;
    const prev = button('Tappe precedenti','testuale',() => { offset -= size; draw(); });
    const next = button('Tappe successive','testuale',() => { offset += size; draw(); });
    function draw() {
      const stop = Math.min(steps.length,offset+size);
      list.replaceChildren();
      list.start = offset + 1;
      for (let i=offset;i<stop;i++) {
        const url = steps[i];
        const node = state.pageByUrl.get(url);
        const parent = i ? state.pageByUrl.get(steps[i-1]) : null;
        const redirect = parent?.kind === 'redirect';
        const label = parent && !redirect ? node.labels?.[node.sources.indexOf(parent.url)] : null;
        const type = !parent ? 'Inizio' : redirect ? 'Redirect ' + parent.status : label ? '“' + label + '”' : 'Link interno';
        const li = el('li','percorso__passo');
        li.append(el('span','percorso__tipo',type));
        if (url === page.url) li.append(el('code','percorso__attuale',relative(url)));
        else li.append(button(relative(url),'prova__url',() => showPage(url)));
        list.append(li);
      }
      prev.disabled = offset === 0;
      next.disabled = stop === steps.length;
    }
    result.append(list);
    if (steps.length > size) {
      nav.append(prev,next);
      result.append(nav);
    }
    draw();
    return result;
  }

  return {init,controls,describe};
})();
