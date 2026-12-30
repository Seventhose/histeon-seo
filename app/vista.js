'use strict';

const $ = id => document.getElementById(id);
const number = value => value.toLocaleString('it-IT');
const date = value => new Date(value).toLocaleDateString('it-IT', {day:'numeric', month:'short', year:'numeric'});
const time = value => new Date(value).toLocaleTimeString('it-IT', {hour:'2-digit', minute:'2-digit', second:'2-digit'});
const stamp = value => date(value) + ' · ' + time(value);
const paths = {
  chain:'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.6 1.6M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.6-1.6',
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0zm-2 6 6 6',
  close:'m6 6 12 12M6 18 18 6',
  sites:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  activity:'M2 12h5l3-9 4 18 3-9h5',
  models:'M6 3H3v7h7V3H6ZM14 14v7h7v-7zM14 6h3a1 1 0 0 1 1 1v3M6 14v3a1 1 0 0 0 1 1h3M10 10l4 4',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9.1 9a3 3 0 1 1 5 2.2c-1.6 1.1-2.1 1.3-2.1 2.7M12 17.5v.1',
  settings:'M9.3 4.1 10 2h4l.7 2.1 2.1 1.2 2.1-.4 2.1 3.5-1.5 1.8v3.6l1.5 1.8-2.1 3.5-2.1-.4-2.1 1.2L14 22h-4l-.7-2.1-2.1-1.2-2.1.4L3 15.6l1.5-1.8v-3.6L3 8.4l2.1-3.5 2.1.4zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z',
  refresh:'M20 5v6h-6M4 19v-6h6M5 8a8 8 0 0 1 14-1l1 4M4 13l1 4a8 8 0 0 0 14-1',
  globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c5 5 5 15 0 20-5-5-5-15 0-20Z',
  scan:'M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4M3 15v4a2 2 0 0 0 2 2h4m6 0h4a2 2 0 0 0 2-2v-4M2 12h20',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  down:'m6 9 6 6 6-6'
};

function el(tag, cls, text) {
  const item = document.createElement(tag);
  if (cls) item.className = cls;
  if (text !== undefined) item.textContent = text;
  return item;
}

function svg(tag, attributes) {
  const item = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) item.setAttribute(key, value);
  return item;
}

function icon(name, size = 19) {
  const image = svg('svg', {viewBox:'0 0 24 24', width:size, height:size, fill:'none', stroke:'currentColor',
    'stroke-width':1.8, 'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'});
  image.append(svg('path', {d:paths[name]}));
  return image;
}

function button(label, cls, action) {
  const control = el('button', cls, label);
  control.type = 'button';
  control.addEventListener('click', action);
  return control;
}

function address(url) {
  const parsed = new URL(url);
  return parsed.host + (parsed.pathname === '/' ? '' : parsed.pathname);
}

function relative(url) {
  const parsed = new URL(url);
  return parsed.origin === new URL(state.site).origin ? parsed.pathname + parsed.search : parsed.href;
}

function message(text, error = false) {
  $('messaggio').classList.toggle('messaggio--errore', error);
  $('messaggio').textContent = text;
  $('messaggio').hidden = !text;
}

function empty(title, detail) {
  const div = el('div', 'vuoto');
  div.append(el('h2','', title), el('p','testo',detail));
  return div;
}

function nextArrow() {
  const arrow = el('span','rilievo__freccia');
  arrow.append(icon('down',18));
  return arrow;
}

const state = {
  sites:[], latest:[], sample:'', site:'', model:null, data:null, pageByUrl:new Map(), multiple:false,
  selected:new Set(), active:'issues', filter:'Tutti', busy:false, generation:0, queue:[], open:null,
  visible:[], completed:[], paused:null, back:null, groupsAt:null, onlyUrl:null, recent:null
};
const small = matchMedia('(max-width: 64rem)');

function sidebar(show) {
  const open = show && small.matches;
  $('catalogo').classList.toggle('catalogo--aperto', open);
  if (small.matches) $('apri').setAttribute('aria-expanded', String(open));
  else $('apri').removeAttribute('aria-expanded');
  document.querySelector('.area').inert = open;
  document.querySelector('.binario').inert = open;
  if (show) {
    $('cerca-siti').focus();
    $('cerca-siti').select();
  }
}

function activity() {
  const rows = $('attivita-siti');
  rows.replaceChildren();
  if (state.busy || state.paused) rows.append(el('p','attivita__stato',$('fase').textContent + ' · ' + $('avanzamento').textContent));
  for (const run of state.latest) {
    if (run.site === state.sample) continue;
    const item = button('','attivita__riga',() => {
      $('attivita').close();
      void choose(run.site,run.id);
    });
    const info = el('span','attivita__dati');
    info.append(el('strong','',address(run.site)),el('span','',stamp(run.finished) + ' · ' + number(run.totals.discovered) + ' URL'));
    const level = run.partial ? 'parziale' : run.totals.high ? 'alta' : 'completa';
    const label = run.partial ? 'Parziale' : run.totals.high ? 'Priorità alta · ' + number(run.totals.high) : 'Completata';
    item.append(info,el('span','etichetta etichetta--' + level,label));
    rows.append(item);
  }
  if (!rows.childElementCount) rows.append(el('p','attivita__stato','Ancora nessuna scansione dei tuoi siti. L’esempio resta nel catalogo.'));
}

function controls() {
  const count = state.selected.size;
  $('avvio').textContent = state.multiple ? 'Analizza ' + count + (count === 1 ? ' sito' : ' siti') : 'Analizza sito';
  const locked = state.busy || Boolean(state.paused) || wpChecks.busy;
  wpChecks.lock();
  $('analizza').disabled = locked || (state.multiple && !count);
  if ($('prova-confronto')) $('prova-confronto').disabled = locked || state.multiple;
  $('multipla').disabled = locked;
  $('multipla').textContent = state.multiple ? 'Annulla' : 'Seleziona';
  $('conferma').hidden = !state.multiple;
  $('conferma').textContent = $('avvio').textContent;
  $('conferma').disabled = $('analizza').disabled;
  const all = state.visible.length > 0 && state.visible.every(site => state.selected.has(site));
  $('tutti-siti').hidden = !state.multiple || !state.visible.length;
  $('tutti-siti').textContent = (all ? 'Deseleziona i risultati' : 'Seleziona i risultati') + ' · ' + state.visible.length;
  $('multipla').setAttribute('aria-pressed', String(state.multiple));
  $('url').readOnly = state.multiple;
  if (state.multiple) $('url').value = count ? count + (count === 1 ? ' sito selezionato' : ' siti selezionati') : 'Seleziona i siti dall’elenco';
}

function renderSites() {
  const query = $('cerca-siti').value.trim().toLowerCase();
  const candidates = new Map(state.sites.map(item => [item.url,item]));
  const list = $('siti');
  state.visible = [];
  list.replaceChildren();
  const latest = new Map(state.latest.map(s => [s.site,s]));
  const groups = [
    ['Recenti',state.latest.filter(r => r.site !== state.sample).map(r => candidates.get(r.site) ?? {url:r.site, name:address(r.site)})],
    ['Esempio',[{name:'Sito di prova',url:state.sample}]],
    ['MainWP',state.sites.filter(item => !latest.has(item.url))]
  ];
  for (const [title, rows] of groups) {
    const matches = rows.filter(item => (item.name + ' ' + item.url).toLowerCase().includes(query));
    if (!matches.length) continue;
    if (title !== 'Esempio') list.append(el('p','catalogo__gruppo',title));
    for (const item of matches) {
      if (item.url !== state.sample) state.visible.push(item.url);
      const row = state.multiple ? el('label','catalogo__sito') : button('', 'catalogo__sito', () => {
        sidebar(false);
        void choose(item.url);
      });
      if (state.multiple) {
        const check = el('input');
        check.type = 'checkbox';
        check.checked = state.selected.has(item.url);
        check.addEventListener('change', () => {
          if (check.checked) state.selected.add(item.url);
          else state.selected.delete(item.url);
          controls();
        });
        row.append(check);
      } else {
        row.setAttribute('aria-current',String(item.url === (liveView.site ?? state.site)));
        const mark = el('span','catalogo__iniziale',item.name.slice(0,1).toUpperCase());
        mark.setAttribute('aria-hidden','true');
        row.append(mark);
      }
      const label = el('span','catalogo__nome',item.name);
      const host = address(item.url);
      if (host !== item.name) label.append(el('span','catalogo__sottotitolo',host));
      const last = latest.get(item.url);
      if (last && item.url !== state.sample) {
        const info = last.partial ? 'Scansione parziale' : last.totals.high ?
          'Priorità alta · ' + number(last.totals.high) : number(last.totals.discovered) + ' URL esaminati';
        label.append(el('span','catalogo__esito' + (last.totals.high ? ' catalogo__esito--alto' : ''),info));
      }
      row.title = item.name + ' · ' + item.url;
      row.append(label);
      list.append(row);
    }
  }
  if (!list.childElementCount) list.append(el('p','catalogo__vuoto','Nessun sito trovato.'));
  controls();
}

async function loadSites() {
  $('ricarica').disabled = true;
  $('origine').textContent = 'Lettura del catalogo…';
  try {
    const result = await window.seo.catalog();
    state.sites = [...new Map(result.sites.map(item => [item.url,item])).values()]
      .sort((a,b) => a.name.localeCompare(b.name, 'it'));
    const count = state.sites.length;
    $('conteggio-siti').textContent = count ? 'MainWP · ' + number(count) + (count === 1 ? ' sito' : ' siti') : 'MainWP';
    $('origine').textContent = {
      live:'Pannello aperto', snapshot:result.date ? 'Copia del ' + date(result.date) : '',
      sqlite:'Catalogo locale', none:'Catalogo non disponibile'
    }[result.source];
    renderSites();
  } catch {
    $('origine').textContent = 'Catalogo non disponibile';
  } finally { $('ricarica').disabled = false; }
}

// Gli intervalli seguono l'ordine del rapporto. Un gruppo interamente nuovo
// non richiede nemmeno una seconda lista dei suoi riscontri.
function readComparison(text,report) {
  if (!text) return null;
  const {addedRanges,...delta} = JSON.parse(text);
  const addedGroups = [];
  let previous;
  for (const [index,start,end] of addedRanges) {
    const group = report.issues[index];
    if (start === 0 && end === group.items.length) addedGroups.push(group);
    else {
      if (previous !== index) addedGroups.push({...group,items:[]});
      const {items} = addedGroups.at(-1);
      for (let i=start;i<end;i++) items.push(group.items[i]);
    }
    previous = index;
  }
  return {...delta,addedGroups};
}

// Il rapporto attraversa il canale di Electron nello stesso formato dell'archivio.
// La finestra ricostruisce gli oggetti una volta sola, se la scelta è ancora attuale.
async function readReport(site,id,generation,against) {
  const known = [state.data,state.recent].find(data => data?.ticket?.site === site &&
    data.ticket.id === (id || data.history[0]?.id));
  const {reportText,deltaText,history,checks,stopped,ticket,reuse,reuseReport} = await window.seo.view(site,id,known?.ticket,against);
  if (generation !== undefined && generation !== state.generation) return null;
  if (reuse) return {...known,history,checks,ticket};
  const report = reuseReport ? known.report : reportText && JSON.parse(reportText);
  const reportSize = reuseReport ? known.reportSize : reportText?.length ?? 0;
  const pageByUrl = reuseReport ? known.pageByUrl : new Map();
  if (report && !reuseReport) {
    if (stopped) report.advice = {status:'stopped'};
    for (const page of report.pages) pageByUrl.set(page.url,page);
  }
  return {report,history,checks,delta:readComparison(deltaText,report),ticket,pageByUrl,
    reportSize,size:reportSize + (deltaText?.length ?? 0)};
}

async function choose(site, id, active = 'issues', keepLive = false, against, focus) {
  const generation = ++state.generation;
  let data;
  try { data = await readReport(site,id,generation,against); }
  catch {
    if (generation === state.generation) message('Rapporto non leggibile. Controlla l’archivio locale.',true);
    return;
  }
  if (!data || generation !== state.generation) return;
  if (!keepLive) liveView.browse();
  // Un solo altro rapporto, già decodificato, per il ritorno dallo storico.
  // Non conservare nodi DOM, riferimenti superati o rapporti oltre il limite.
  const prior = state.data;
  if (prior?.report && prior.report.id !== data.report?.id) {
    state.recent = prior.size <= 16 * 1024 * 1024 && (!data.ticket ||
      prior.ticket.revision === data.ticket.revision) ? prior : null;
  } else if (state.recent?.ticket.revision !== data.ticket?.revision) state.recent = null;
  state.site = site;
  state.data = data;
  state.groupsAt = state.back = state.onlyUrl = null;
  state.active = active;
  state.filter = 'Tutti';
  state.pageByUrl = data.pageByUrl;
  state.open = null;
  if (!state.multiple) $('url').value = liveView.site ?? site;
  renderSites();
  render();
  if (focus && $(focus)) $(focus).focus();
  else window.scrollTo(0,0);
}

const categories = [
  ['html','Pagine HTML','var(--grafico-html)'], ['redirects','Reindirizzamenti','var(--grafico-redirects)'],
  ['errors','Errori','var(--grafico-errors)'], ['blocked','Esclusi da robots.txt','var(--grafico-blocked)'],
  ['resources','Altri documenti','var(--grafico-resources)']
];

function cover(report, live = false) {
  const {totals} = report;
  const aside = el('section','copertura');
  aside.append(el('h2','copertura__titolo','Copertura'));
  const figure = el('div','copertura__figura');
  const chart = svg('svg', {class:'copertura__anello',viewBox:'0 0 120 120','aria-hidden':'true'});
  const data = el('dl','copertura__dati');
  let offset = 0;
  for (const [key, name, color] of categories) {
    const value = totals[key];
    if (!value && key === 'resources') continue;
    if (value) {
      const length = value / totals.discovered * 100;
      chart.append(svg('circle', {cx:60, cy:60, r:53, fill:'none', stroke:color, 'stroke-width':10, pathLength:100,
        'stroke-dasharray':Math.max(length * .75,length - .6) + ' 100', 'stroke-dashoffset':-offset}));
      offset += length;
    }
    const row = el('div','copertura__riga');
    const label = el('dt','copertura__voce');
    label.append(el('span','copertura__colore copertura__colore--' + key),name);
    row.append(label,el('dd','copertura__conteggio',number(value)));
    data.append(row);
  }
  const center = el('div','copertura__centro');
  center.append(el('strong','copertura__numero',number(totals.discovered)),el('span','copertura__unita',live ? 'URL esaminati' : 'URL nel rapporto'));
  figure.append(chart,center);
  if (live) {
    aside.append(figure,data);
    return aside;
  }
  const extra = el('details','copertura__extra');
  const head = el('summary','','Dettagli della scansione');
  head.append(icon('down',16));
  extra.append(head,el('p','',number(totals.inMap) + ' URL presenti nelle sitemap · ' + number(totals.noindex) + ' con noindex'),
    el('p','',number(report.outside) + ' riferimenti esterni · ' + number(report.filtered) + ' riferimenti filtrati'),
    el('p','','Limite di ' + number(report.limit) + ' URL · ' + number(report.pending) + ' rimasti in coda'));
  for (const resource of [...report.robots, ...report.maps]) {
    extra.append(el('p','',relative(resource.url) + ' · ' + (resource.status ?? '—') + (resource.error ? ' · ' + resource.error : '')));
  }
  if (report.inventory) {
    const description = report.inventory.complete ? 'letto' : report.inventory.error || 'parziale';
    extra.append(el('p','','Elenco WordPress · ' + description + ' · ' + number(totals.inWordPress) + ' URL nel rapporto'));
  }
  extra.append(el('p','','Analisi dell’HTML ricevuto. L’indicizzazione su Google richiede dati di Search Console.'));
  aside.append(figure,data,extra);
  return aside;
}

function openFinding(code,url = null) {
  state.onlyUrl = url;
  state.back = null;
  state.filter = 'Tutti';
  state.open = code;
  state.active = 'issues';
  renderTab();
  const target = $('rilievo-' + code);
  target?.scrollIntoView({block:'center'});
  target?.querySelector('summary').focus({preventScroll:true});
}

function planItems(report,items,interactive) {
  return items.map((item,index) => {
    const group = report.issues.find(g => g.code === item.codice);
    const title = (index+1)+'. '+(group?.title || item.codice);
    const row = el('div','piano__elemento');
    row.append(interactive ? button(title,'priorita__scelta',()=>openFinding(item.codice)) : el('strong','',title));
    for (const [label,value] of [['',item.motivo],['Azione',item.azione],['Verifica',item.verifica]]) {
      const field = el('p');
      if (label) field.append(el('strong','',label+' · '));
      field.append(value);
      row.append(field);
    }
    return row;
  });
}

function savedPlan(report) {
  const box = el('section','priorita');
  box.id = 'piano-esterno';
  const plan = report.plan;
  box.append(el('h2','priorita__titolo','Piano di intervento'),
    el('p','priorita__nota','Profilo '+plan.label+' · '+(plan.mode === 'chat' ? 'Risposta incollata' : 'Connettore MCP')),
    ...planItems(report,plan.items,true));
  return box;
}

function otherModel(report) {
  const option = button('Usa un altro modello','testuale priorita__altro',() => modelsPanel.open(report));
  option.setAttribute('aria-haspopup','dialog');
  return option;
}

function adviceBox(report) {
  const box = el('section','priorita');
  box.id = 'priorita';
  const advice = report.advice;
  if (!report.issues.length) return box;
  box.append(el('h2','priorita__titolo','Da dove iniziare'));
  if (advice.status === 'ready') {
    const list = el('ol','priorita__lista');
    advice.order.forEach(code => {
      const group = report.issues.find(item => item.code === code);
      if (!group) return;
      const row = el('li');
      row.append(button(group.title,'priorita__scelta',() => openFinding(code)));
      list.append(row);
    });
    box.append(el('p','priorita__nota',advice.name + ' ordina gli interventi di pari priorità sul tuo PC.'),list,otherModel(report));
    return box;
  }
  const states = {
    pending:'Il modello locale sta esaminando i rilievi.',
    stopped:'Valutazione locale interrotta.',
    failed:'Il modello non ha fornito un ordine verificabile.',
    unavailable:'Il modello locale non è disponibile.',
    off:'Il modello locale può suggerire le prime azioni tra gli interventi rilevati.'
  };
  if (!state.model) {
    box.append(el('p','priorita__nota',states.unavailable),otherModel(report));
    return box;
  }
  box.append(el('p','priorita__nota',states[advice.status] ?? states.off));
  if (advice.status === 'pending') {
    box.append(button('Ferma il modello','testuale', () => window.seo.stopAdvice(report.id)));
  } else {
    box.append(button('Suggerisci priorità','testuale', async event => {
      event.currentTarget.disabled = true;
      if (await window.seo.advice(report.id) && state.data.report?.id === report.id) {
        report.advice = {status:'pending'};
        box.replaceWith(adviceBox(report));
      }
    }));
  }
  box.append(otherModel(report));
  return box;
}

function showPage(url) {
  // Conserva una sola vista scollegata, inclusi filtri, pagina e focus.
  if (state.active !== 'pages' || !state.back) {
    state.back = {view:state.active,control:document.activeElement,node:$('contenuto').firstElementChild};
  }
  state.active = 'pages';
  renderTab(url);
  $('contenuto').scrollIntoView({block:'start'});
  $('contenuto').querySelector('summary')?.focus({preventScroll:true});
}

function canPropose() {
  const {report,history} = state.data;
  return report && report.id === history[0]?.id && report.site !== state.sample;
}

function wpButton(page,field,label = 'Correggi in WordPress') {
  const action = button(label,'testuale prova__correggi',() => wpPanel.open(state.data.report,{page,field}));
  action.setAttribute('aria-haspopup','dialog');
  return action;
}

function proof(item,code) {
  const page = state.pageByUrl.get(item.url);
  const panel = el('div','prova');
  if (page?.title && !item.detail.includes(page.title)) panel.append(el('span','prova__titolo',page.title));
  panel.append(el('span','prova__dato',item.detail),button(relative(item.url),'prova__url',() => showPage(item.url)));
  if (page?.editor) panel.append(el('p','prova__nota','Rilevato nella pagina · ' + page.editor));
  if (page?.sources.length) {
    const label = page.sources.length > 1 ? 'Link presenti in' : 'Link presente in';
    panel.append(el('p','prova__nota',label));
    const list = el('ul','prova__lista');
    for (const [index,source] of page.sources.entries()) {
      const row = el('li');
      if (page.labels?.[index]) row.append(el('span','prova__origine','“' + page.labels[index] + '”'));
      row.append(button(relative(source),'prova__url',() => showPage(source)));
      list.append(row);
    }
    panel.append(list);
    if (page.moreSources) panel.append(el('p','prova__nota','Mostrate ' + page.sources.length + ' provenienze su ' + (page.linkCount ?? 'oltre 50') + '.'));
  }
  if (page?.sitemap) panel.append(el('p','prova__nota','Sitemap · ' + relative(page.sitemap)));
  if (page?.inWordPress) panel.append(el('p','prova__nota','Presente nell’elenco pubblico di WordPress.'));
  if (page && canPropose()) {
    if (page.sources.length && (page.kind === 'redirect' || [404,410].includes(page.status))) {
      panel.append(wpButton(page,'link'));
    } else if (page.kind === 'html' && ['title-missing','title-duplicate','description','description-duplicate'].includes(code)) {
      panel.append(wpButton(page,code.startsWith('title-') ? 'title' : 'description'));
    }
  }
  return panel;
}

// Gli indici deboli si liberano con il rapporto. Una ricerca senza termini
// non prepara stringhe per le ventimila pagine.
const pageText = new WeakMap();
const proofText = new WeakMap();

function fold(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
}

function terms(text) {
  return fold(text.trim()).split(/\s+/).filter(Boolean);
}

function searchable(page) {
  let index = pageText.get(page);
  if (!index) {
    index = fold([page.url,page.title,page.h1,page.description].join(' '));
    pageText.set(page,index);
  }
  return index;
}

function containsProof(item,words) {
  const page = state.pageByUrl.get(item.url);
  if (!page) return false;
  let index = proofText.get(item);
  if (!index) {
    index = fold([item.detail,...(page.labels ?? [])].join(' '));
    proofText.set(item,index);
  }
  return words.every(word => index.includes(word) || searchable(page).includes(word) ||
    page.sources.some(url => url.toLowerCase().includes(word)));
}

function countText(offset,end,total,empty) {
  if (!total) return empty;
  if (total === 1) return '1 URL trovato';
  return !offset && end === total ? number(total) + ' URL trovati' :
    number(offset+1) + '–' + number(end) + ' di ' + number(total) + ' URL';
}

function groupItems(group,target) {
  const section = el('div','riscontri');
  const list = el('div');
  const output = el('p','riscontri__conteggio');
  output.setAttribute('role','status');
  const limit = 12;
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'Cerca titolo, URL o provenienza';
  input.setAttribute('aria-label','Cerca tra i riscontri di questo intervento');
  input.value = target ? relative(target) : '';
  const search = el('label','campo');
  search.append(icon('search'),input);
  const nav = el('div','riscontri__barra');
  let offset = 0;
  let matches = target ? group.items.filter(item => item.url === target) : group.items;
  const previous = button('Precedenti','testuale',() => move(-limit));
  const next = button('Successivi','testuale',() => move(limit));
  nav.append(output,previous,next);
  if (group.items.length > limit || target) section.append(search,nav);
  section.append(list);
  function paint() {
    const end = Math.min(offset+limit,matches.length);
    output.textContent = countText(offset,end,matches.length,'Nessun riscontro. Prova con un altro titolo o indirizzo.');
    previous.disabled = !offset;
    next.disabled = end >= matches.length;
    previous.hidden = next.hidden = matches.length <= limit;
    list.replaceChildren(...matches.slice(offset,end).map(item => proof(item,group.code)));
  }
  function move(amount) {
    offset += amount;
    paint();
    nav.scrollIntoView({block:'nearest'});
    if (document.activeElement?.disabled) input.focus({preventScroll:true});
  }
  input.addEventListener('input',() => {
    const words = terms(input.value);
    matches = words.length ? group.items.filter(item => containsProof(item,words)) : group.items;
    offset = 0;
    paint();
  });
  paint();
  return section;
}

function groupDetails(group) {
  const details = el('details','rilievo');
  details.id = 'rilievo-' + group.code;
  const row = el('summary','rilievo__riga');
  const main = el('span','rilievo__dati');
  const count = group.items.length;
  const label = group.priority === 'Verifica' ? 'Da verificare' : 'Priorità ' + group.priority.toLowerCase();
  main.append(el('span','rilievo__titolo',group.title),el('span','rilievo__ambito',number(count) + ' URL'));
  row.append(main,el('span','etichetta etichetta--' + group.priority.toLowerCase(),label),nextArrow());
  const body = el('div','rilievo__dettaglio');
  function populate() {
    if (body.childElementCount) return;
    body.append(el('p','',group.action));
    const items = groupItems(group,state.open === group.code ? state.onlyUrl : null);
    const check = el('p');
    check.append(el('strong','','Verifica. '),group.check);
    body.append(items,check);
  }
  details.addEventListener('toggle', () => { if (details.open) populate(); });
  details.append(row,body);
  if (state.open === group.code) {
    populate();
    details.open = true;
  }
  return details;
}

function issueView(report) {
  const grid = el('div','prospetto');
  const section = el('section','prospetto__elenco');
  section.setAttribute('aria-label','Interventi per priorità');
  const side = el('aside');
  side.append(cover(report));
  if (report.plan) side.append(savedPlan(report));
  side.append(adviceBox(report));
  grid.append(section,side);
  if (!report.issues.length) {
    section.append(empty('Nessun intervento rilevato',report.partial ?
      'La scansione è parziale. Controlla la copertura prima di trarre conclusioni.' :
      'Nelle pagine esaminate i controlli eseguiti non hanno trovato anomalie.'));
    return grid;
  }
  const toolbar = el('div','filtri');
  const list = el('ul','elenco');
  const delta = state.data.delta;
  const added = delta && !delta.incomplete ? delta.addedGroups : [];
  for (const [value,label] of [['Tutti','Tutti'], ['Alta','Alta'], ['Verifica','Da verificare'], ['Bassa','Bassa'], ['Nuovi','Nuovi']]) {
    const subset = value === 'Nuovi' ? added :
      report.issues.filter(group => value === 'Tutti' || group.priority === value);
    if (!subset.length) continue;
    const filter = button(label,'filtri__voce', () => {
      state.filter = value;
      state.open = null;
      renderTab();
      $('filtro-' + value).focus({preventScroll:true});
    });
    filter.id = 'filtro-' + value;
    filter.setAttribute('aria-pressed',String(state.filter === value));
    filter.append(el('span','filtri__totale',number(subset.length)));
    toolbar.append(filter);
    if (state.filter !== value) continue;
    for (const group of subset) {
      const item = el('li','elenco__voce');
      item.append(groupDetails(group));
      list.append(item);
    }
  }
  section.append(toolbar,list);
  return grid;
}

function pageStatus(page) {
  if (page.kind === 'blocked') return 'Esclusa da robots.txt';
  if (page.kind === 'redirect') return 'Redirect';
  if (page.kind === 'error') return 'Richiesta fallita';
  if (page.kind === 'http-error') return 'Errore HTTP';
  if (page.kind === 'resource') return 'Documento';
  if (page.noindex) return 'Noindex';
  if (page.canonical && page.canonical !== page.url) return 'Altro canonical';
  return 'HTML';
}

function pageDetails(page, expand) {
  const details = el('details','rilievo');
  const head = el('summary','pagine__riga');
  const cls = page.kind === 'error' || page.status >= 400 ? 'pagine__codice pagine__codice--errore' : 'pagine__codice';
  const label = el('span');
  label.append(el('span','pagine__titolo',page.title || pageStatus(page)),el('code','pagine__percorso',relative(page.url)));
  head.append(el('span',cls,page.status || '—'),label,el('span','pagine__stato',pageStatus(page)),nextArrow());
  const info = el('dl','pagine__dettaglio');
  function add(name, value) {
    info.append(el('dt','',name),el('dd','',value || '—'));
  }
  function fill() {
    if (info.childElementCount) return;
    add('Indirizzo',page.url);
    info.append(el('dt','','Percorso interno'),pathsPanel.describe(page));
    add('Origine',({start:'Pagina iniziale', link:'Link interno',map:'Sitemap',canonical:'Canonical',redirect:'Reindirizzamento',wordpress:'Elenco WordPress'})[page.via]);
    add('Sitemap',page.sitemap || (page.inMap ? 'Sì' : 'Non rilevata'));
    if (page.inWordPress) add('Elenco WordPress','Presente');
    if (page.error) add('Errore',page.error);
    if (page.location) add('Destinazione',page.location);
    else if (page.filteredRedirect) add('Destinazione','Esclusa dai filtri di scansione');
    if (page.kind === 'html') {
      const reasons = [];
      if (page.noindex) reasons.push('Noindex' + (page.noindexFrom?.length ? ' in ' + page.noindexFrom.join(' e ') : ''));
      if (page.canonical && page.canonical !== page.url) reasons.push('Il canonical indica un altro indirizzo');
      if (page.emptyWithScripts) reasons.push('Contenuto da verificare nel browser');
      add('Indicizzabilità tecnica',reasons.join(' · ') || 'Nessuna esclusione rilevata. Presenza su Google non verificata.');
      add('Titolo HTML',page.title);
      add('Descrizione',page.description);
      add('Titolo H1',page.h1Count > 1 ? page.h1Count + ' H1 · ' + page.h1 : page.h1);
      add('Canonical',page.canonical);
      add('Direttive', [page.noindex && 'noindex',page.nofollow && 'nofollow'].filter(Boolean).join(', ') || 'Nessuna esclusione rilevata');
      add('Lingua',page.lang);
      add('Immagini',number(page.images) + ' · ' + number(page.missingAlt) + ' senza alt');
      if (page.missing.length) add('Esempi senza alt',page.missing.join(' · '));
      if (page.editor) add('CMS o plugin',page.editor);
      if (canPropose()) {
        const actions = el('dd','testata__azioni');
        actions.append(wpButton(page,'title','Proponi titolo'),wpButton(page,'description','Proponi descrizione'));
        info.append(el('dt','','WordPress'),actions);
      }
    }
    if (!state.groupsAt) {
      state.groupsAt = new Map();
      for (const group of state.data.report.issues) {
        for (const item of group.items) {
          if (!state.groupsAt.has(item.url)) state.groupsAt.set(item.url,[]);
          state.groupsAt.get(item.url).push(group);
        }
      }
    }
    const issues = state.groupsAt.get(page.url);
    if (issues?.length) {
      const links = el('dd','pagine__interventi');
      for (const issue of issues) {
        links.append(button(issue.title,'pagine__intervento testuale',() => openFinding(issue.code,page.url)));
      }
      info.append(el('dt','','Interventi'),links);
    }
    if (page.sources.length) add(page.moreSources ? 'Prime ' + page.sources.length + ' sorgenti' : 'Link da',page.sources.map(relative).join(' · '));
  }
  details.append(head,info);
  details.addEventListener('toggle', () => { if (details.open) fill(); });
  if (expand) { fill(); details.open = true; }
  return details;
}

function pagesView(report, focusUrl) {
  const section = el('section','pagine');
  section.setAttribute('aria-label','Indirizzi esaminati');
  const toolbar = el('div','pagine__filtri');
  const search = el('label','campo');
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'Cerca titolo, URL o descrizione';
  input.setAttribute('aria-label',input.placeholder);
  input.value = focusUrl || '';
  search.append(icon('search'),input);
  const select = el('select');
  select.setAttribute('aria-label','Filtra gli indirizzi');
  const filters = [
    ['Tutti gli URL',() => true],['Pagine HTML',p => p.kind === 'html'],
    ['Errori',p => p.status >= 400 || p.kind === 'error'],['Reindirizzamenti',p => p.kind === 'redirect'],
    ['Noindex',p => p.noindex],['Esclusi da robots.txt',p => p.kind === 'blocked'],
    ['In sitemap',p => p.inMap],['Fuori sitemap',p => !p.inMap],
    ['Elenco WordPress',p => p.inWordPress],['Senza link in ingresso',p => !p.home && !p.sources.length]
  ];
  const delta = state.data.delta;
  if (delta && !delta.incomplete && delta.addedGroups.length) {
    const urls = new Set();
    for (const group of delta.addedGroups) for (const {url} of group.items) urls.add(url);
    filters.push(['Con nuovi riscontri',p => urls.has(p.url)]);
  }
  if (delta?.variations.length) {
    const changed = new Set(delta.variations.map(row => row.url));
    filters.push(['Con variazioni',p => changed.has(p.url)]);
  }
  filters.forEach(([name],index) => select.add(new Option(name,String(index))));
  toolbar.append(search,select);
  const distance = pathsPanel.controls(report,change);
  const list = el('ul','elenco');
  const status = el('p','testo');
  status.setAttribute('role','status');
  const nav = el('div','pagine__pagina');
  let offset = 0;
  let matches = report.pages;
  const previous = button('Precedenti','secondaria', () => { offset -= 50; draw(); toolbar.scrollIntoView(); });
  const next = button('Successivi','secondaria', () => { offset += 50; draw(); toolbar.scrollIntoView(); });
  nav.append(previous,next);
  function draw() {
    const end = Math.min(matches.length, offset + 50);
    list.replaceChildren();
    for (const page of matches.slice(offset, end)) {
      const row = el('li','elenco__voce');
      row.append(pageDetails(page, page.url === focusUrl));
      list.append(row);
    }
    list.hidden = !matches.length;
    previous.disabled = !offset;
    next.disabled = end >= matches.length;
    nav.hidden = matches.length <= 50;
    status.textContent = countText(offset,end,matches.length,'Nessun indirizzo corrisponde ai filtri.');
  }
  function change() {
    focusUrl = null;
    offset = 0;
    const words = terms(input.value);
    const filter = filters[select.selectedIndex][1];
    const found = !words.length && !select.selectedIndex ? report.pages :
      report.pages.filter(page => filter(page) && words.every(word => searchable(page).includes(word)));
    matches = distance.select(found);
    draw();
  }
  input.addEventListener('input',change);
  select.addEventListener('change',change);
  matches = distance.select(focusUrl ? [state.pageByUrl.get(focusUrl)].filter(Boolean) : report.pages);
  if (focusUrl && state.back) {
    const back = state.back;
    const label = back.view === 'history' ? '← Torna al confronto' :
      back.view === 'pages' ? '← Torna all’elenco' : '← Torna all’intervento';
    section.append(button(label,'testuale pagine__ritorno', () => {
      state.active = back.view;
      state.back = null;
      activeTab();
      $('contenuto').replaceChildren(back.node);
      back.control?.scrollIntoView({block:'center'});
      back.control?.focus({preventScroll:true});
    }));
  }
  section.append(toolbar,distance.panel,status,list,nav);
  draw();
  return section;
}

function bars(run, maximum) {
  const bar = svg('svg',{class:'storico__barra',viewBox:'0 0 1000 14',preserveAspectRatio:'none','aria-hidden':'true'});
  const detail = [];
  let x = 0;
  for (const [key,label,color] of categories) {
    const value = run.totals[key];
    if (!value) continue;
    const width = value * 1000 / maximum;
    bar.append(svg('rect',{x,y:0,width,height:14,fill:color}));
    detail.push(label + ' ' + number(value));
    x += width;
  }
  const chart = el('span','storico__grafico');
  chart.append(bar, el('span','storico__valori',detail.join(' · ')));
  return chart;
}

function historyView(data) {
  const {history, report, delta} = data;
  const area = el('section','storico');
  area.setAttribute('aria-label','Scansioni salvate sul computer');
  const example = report.site === state.sample && report.id === history[0].id && !report.simulated;
  if (history.length > 1) area.append(historyPanel.selectors(data));
  if (delta) area.append(historyPanel.changes(data));
  const list = el('ul','elenco');
  const maximum = history.reduce((max, run) => Math.max(max,run.totals.discovered), 1);
  if (history.length > 1) {
    const heading = el('div','storico__legenda');
    heading.append(el('h2','','Copertura nel tempo'));
    for (const [key,label] of categories) {
      if (!history.some(run => run.totals[key])) continue;
      const item = el('span','copertura__voce');
      item.append(el('span','copertura__colore copertura__colore--' + key),label);
      heading.append(item);
    }
    area.append(heading);
  }
  let visible = 0;
  const moreRuns = button('Scansioni precedenti','testuale storico__altre',appendRuns);
  function appendRuns() {
    const end = Math.min(history.length,visible+6);
    for (; visible < end; visible++) appendRun(history[visible]);
    moreRuns.hidden = visible >= history.length;
  }
  function appendRun(run) {
    const item = el('li','elenco__voce');
    const select = button('','storico__scelta', () => choose(run.site, run.id, 'history'));
    select.setAttribute('aria-current',String(run.id === report.id));
    const issueCount = number(run.totals.issues) + (run.totals.issues === 1 ? ' intervento' : ' interventi');
    const numbers = [number(run.totals.discovered) + ' URL', issueCount, run.partial ? 'Parziale' : 'Coda esaurita'];
    select.append(el('span','storico__data',stamp(run.finished)),el('span','storico__statistiche',numbers.join(' · ')));
    if (history.length > 1) select.append(bars(run,maximum));
    item.append(select);
    list.append(item);
  }
  appendRuns();
  const selected = history.findIndex(run => run.id === report.id);
  while (visible < history.length && selected >= visible) appendRuns();
  area.append(list,moreRuns);
  const title = el('h2','storico__titolo',example && !delta ? 'Confronta due scansioni' : 'Riscontri a confronto');
  title.id = 'esiti-confronto';
  title.tabIndex = -1;
  area.append(title);
  if (example) area.append(historyPanel.example());
  if (!delta) {
    if (example) return area;
    area.append(el('p','testo','Questo è il primo rapporto per il sito. Il confronto sarà disponibile dalla seconda scansione.'));
    return area;
  }
  area.append(el('p','testo',number(delta.unchanged) + ' riscontri ancora presenti. Il confronto considera ciascuna coppia di controllo e URL.'));
  if (delta.incomplete) area.append(el('p','testo','Confronto parziale. Le assenze senza riscontro restano da verificare.'));
  function* newRows() {
    for (const {title,items} of delta.addedGroups) {
      for (const {url} of items) yield {title,url};
    }
  }
  const total = delta.addedGroups.reduce((count,group) => count + group.items.length,0);
  const groups = [['Nuovi',newRows(),total],['Risolti',delta.resolved]];
  if (delta.removedLinks.length) groups.push(['Link non più presenti',delta.removedLinks]);
  groups.push(['Da riconfermare',delta.unknown]);
  for (const [label,items,count = items.length] of groups) {
    const rows = items[Symbol.iterator]();
    const detail = el('details','storico__gruppo');
    const summary = el('summary','',label + ' · ' + number(count));
    summary.append(icon('down',17));
    detail.append(summary);
    const entries = el('div');
    let position = 0;
    const more = button('Altri riscontri','testuale',append);
    function append() {
      const end = Math.min(position + 30, count);
      for (; position < end; position++) {
        const row = rows.next().value;
        const line = el('div','storico__voce');
        const ref = url => state.pageByUrl.has(url) ? button(relative(url),'prova__url',() => showPage(url)) :
          el('code','',relative(url));
        if (row.sources) {
          line.append(el('p','','Destinazione non più collegata'),ref(row.url),
            el('p','testo','La vecchia destinazione non è stata richiesta di nuovo. Pagine verificate'));
          for (const source of row.sources) line.append(ref(source));
        } else line.append(el('p','',row.title),ref(row.url));
        entries.append(line);
      }
      more.hidden = position >= count;
    }
    if (!count) entries.append(el('p','testo','Nessun riscontro in questo gruppo.'));
    append();
    detail.append(entries,more);
    area.append(detail);
  }
  return area;
}

function activeTab() {
  for (const tab of document.querySelectorAll('[data-view]')) {
    if (tab.dataset.view === state.active) tab.setAttribute('aria-current','page');
    else tab.removeAttribute('aria-current');
  }
}

function renderTab(focusUrl) {
  activeTab();
  const {report} = state.data;
  if (!report) return;
  const content = $('contenuto');
  if (state.active === 'issues') content.replaceChildren(issueView(report));
  if (state.active === 'pages') content.replaceChildren(pagesView(report,focusUrl));
  if (state.active === 'history') content.replaceChildren(historyView(state.data));
}

function render() {
  const {report, history} = state.data;
  $('contesto').textContent = state.site === state.sample ? 'Sito di prova' : report ? 'Rapporto SEO' : 'Sito selezionato';
  $('dominio').textContent = address(state.site);
  $('esporta').hidden = !report;
  $('wordpress-pannello').hidden = !report || report.site === state.sample;
  $('viste').hidden = !report;
  $('avvisi').replaceChildren();
  wpChecks.render();
  if (!report) {
    $('data').textContent = state.sites.find(s => s.url === state.site)?.name || 'Sito selezionato';
    const hint = state.paused?.site === state.site ? 'Premi “Riprendi” per continuare la scansione salvata.' :
      state.busy || state.paused ? 'Qui troverai i risultati quando la scansione sarà conclusa.' :
        'Premi “Analizza sito” per controllare i link interni, la sitemap e le pagine accessibili da questo indirizzo.';
    $('contenuto').replaceChildren(empty('Prima scansione',hint));
    return;
  }
  const info = [stamp(report.finished)];
  if (report.duration >= 1000) info.push(duration(report.duration));
  if (report.site === state.sample) info.unshift(report.simulated ? 'Esempio con correzioni' : 'Esempio locale');
  if (report.partial) info.push('Scansione parziale');
  if (report.resumed) info.push('Ripresa dopo ' + number(report.resumed) + ' URL');
  if (report.id !== history[0].id) info.push('Rapporto precedente');
  const reference = history.findIndex(run => run.id === state.data.ticket.against);
  if (reference > 0 && history[reference-1].id !== report.id) {
    info.push('Confronto con la scansione ' + number(history.length-reference) + ' del ' + stamp(history[reference].finished));
  }
  $('data').textContent = info.join(' · ');
  $('n-interventi').textContent = number(report.issues.length);
  $('n-pagine').textContent = number(report.pages.length);
  $('n-scansioni').textContent = number(history.length);
  if (report.notices.length) {
    const notice = el('div','avviso');
    for (const text of report.notices) notice.append(el('p','',text));
    $('avvisi').append(notice);
  }
  renderTab();
}

function duration(ms) {
  const seconds = Math.max(0,Math.round(ms/1000));
  if (seconds < 60) return seconds + ' s';
  if (seconds < 3600) return Math.floor(seconds/60) + ' min ' + seconds%60 + ' s';
  return Math.floor(seconds/3600) + ' h ' + Math.floor(seconds%3600/60) + ' min';
}

function progress(data,paused = false) {
  const names = {robots:'Verifica di robots.txt',sitemap:'Lettura sitemap',wordpress:'Elenco pubblico WordPress',pages:'Scansione',analysis:'Controllo dei risultati'};
  const position = data.total > 1 ? ' · Sito ' + data.position + ' di ' + data.total : '';
  $('stato').hidden = false;
  $('pausa').hidden = paused;
  $('riprendi').hidden = !paused || data.invalid;
  const pausedTitle = data.recovery ? 'Scansione recuperata' : 'Scansione in pausa';
  const title = data.invalid ? 'Pausa non leggibile' : paused ? pausedTitle : names[data.phase];
  if ($('fase').textContent !== title + position) $('fase').textContent = title + position;
  const stats = [];
  if (data.found) stats.push(number(data.done) + ' di ' + number(data.found) + ' URL trovati');
  if (paused && data.saved) stats.push(stamp(data.saved));
  if (data.elapsed >= 1000) stats.push(duration(data.elapsed));
  $('conteggi').textContent = stats.join(' · ');
  const bar = $('progresso');
  bar.hidden = !data.found;
  if (data.found) {
    bar.max = data.found;
    bar.value = data.done;
    bar.setAttribute('aria-valuetext', stats[0]);
  }
  const summary = paused ? data.site :
    data.url + (data.interval > 400 ? ' · Intervallo richiesto dal sito ' + number(data.interval/1000) + ' s' : '');
  $('avanzamento').textContent = data.invalid ? 'Interrompi per avviare un’altra scansione. I rapporti restano salvati.' : summary;
  $('avanzamento').title = $('avanzamento').textContent;
  liveView.update(data,paused);
}

function pausedQueue(data) {
  state.paused = data;
  state.queue = data.sites ?? [];
  const completed = new Set(data.completedIds);
  state.completed = state.latest.filter(run => completed.has(run.id));
  progress(data,true);
}

async function resumeQueue() {
  const paused = state.paused;
  if (!paused || state.busy) return;
  state.busy = true;
  state.paused = null;
  message('');
  $('riepilogo').hidden = true;
  $('riprendi').disabled = true;
  controls();
  const result = await window.seo.resume();
  $('riprendi').disabled = false;
  if (result.error) {
    state.busy = false;
    pausedQueue(paused);
    controls();
    message(result.error,true);
  } else if (state.busy) $('pausa').focus({preventScroll:true});
}

async function stopQueue() {
  const paused = state.paused;
  if (paused && !paused.invalid && !window.confirm('Interrompere il lavoro in pausa? Restano solo i rapporti dei siti già conclusi.')) return;
  $('ferma').disabled = true;
  const result = await window.seo.stop();
  if (result.error) {
    $('ferma').disabled = false;
    message(result.error,true);
  } else if (paused) {
    events('finished',{completed:state.completed.length,canceled:true,failures:[]});
    $('analizza').focus({preventScroll:true});
  }
}

function batchResults() {
  const box = $('riepilogo');
  const list = $('risultati');
  list.replaceChildren();
  for (const run of [...state.completed].sort((a,b) => b.totals.high - a.totals.high || b.totals.errors - a.totals.errors)) {
    const row = button('','riepilogo__sito',async () => {
      box.open = false;
      await choose(run.site, run.id);
      $('dominio').scrollIntoView({block:'nearest'});
    });
    const stats = [number(run.totals.discovered) + ' URL','Priorità alta · ' + number(run.totals.high)];
    if (run.partial) stats.push('Parziale');
    row.append(el('strong','',address(run.site)),el('span','',stats.join('   ·   ')));
    list.append(row);
  }
  box.hidden = !list.childElementCount;
  box.open = !box.hidden;
}

function events(type, data) {
  if (type === 'proposed') return wpChecks.proposed(data);
  if (type === 'models') return modelsPanel.updated(data);
  if (type === 'progress') {
    state.busy = true;
    progress(data);
    controls();
  } else if (type === 'report') {
    state.latest = data.latest;
    const saved = data.latest.find(entry => entry.id === data.id);
    if (saved) state.completed.push(saved);
    if (liveView.site && (state.site === data.site || state.queue.length <= 1)) {
      void choose(data.site,data.id,data.simulated ? 'history' : 'issues',true,undefined,
        data.simulated ? 'rapporto-aperto' : undefined);
    }
    else renderSites();
  } else if (type === 'advice' && state.data?.report?.id === data.id) {
    state.data.report.advice = data.advice;
    ($('priorita') ?? state.back?.node.querySelector('#priorita'))?.replaceWith(adviceBox(state.data.report));
  } else if (type === 'finished') {
    state.busy = false;
    state.paused = null;
    $('stato').hidden = true;
    $('ferma').disabled = $('pausa').disabled = false;
    const notes = [];
    if (data.canceled) notes.push('Scansione interrotta. I rapporti già conclusi sono salvati.');
    if (data.completed > 1 || data.failures.length) notes.push('Scansioni concluse · ' + data.completed + '.');
    for (const fail of data.failures) notes.push(address(fail.site) + ' — ' + fail.message);
    message(notes.join(' '),Boolean(data.failures.length));
    if (state.queue.length > 1 || (!liveView.site && state.completed.length)) batchResults();
    state.queue = [];
    if (data.paused) {
      pausedQueue(data.paused);
      if (!data.paused.invalid) $('riprendi').focus({preventScroll:true});
    } else liveView.finish();
    if (state.data && !state.data.report) render();
    controls();
  }
  if ($('attivita').open && type !== 'progress') activity();
}

async function start(event, simulate = false) {
  event.preventDefault();
  if (simulate && (state.multiple || state.site !== state.sample)) return;
  if (state.busy || state.paused || wpChecks.busy || state.multiple && !state.selected.size) return;
  $('ferma').disabled = $('pausa').disabled = false;
  const sites = simulate ? [state.sample] : state.multiple ? [...state.selected] : [$('url').value];
  message('');
  state.queue = sites;
  state.completed = [];
  $('riepilogo').hidden = true;
  state.busy = true;
  controls();
  const result = await window.seo.start({sites,simulate, limit:Number($('limite').value),useModel:$('modello').checked,wordpress:$('wordpress').checked});
  if (result.error) {
    state.busy = false;
    state.queue = [];
    controls();
    message(result.error,true);
    return;
  }
  if (state.multiple) {
    state.multiple = false;
    state.selected.clear();
    controls();
    renderSites();
    $('url').value = liveView.site ?? state.site;
  }
}

function options() {
  $('limite').value = localStorage.getItem('limit') || '5000';
  if (!$('limite').value) $('limite').value = '5000';
  $('modello').disabled = !state.model;
  $('wordpress').checked = localStorage.getItem('wordpress') !== 'off';
  $('modello').checked = Boolean(state.model) && localStorage.getItem('model') !== 'off';
  $('nome-modello').textContent = state.model ?
    state.model + ' in locale. Il modello usa le priorità tecniche e i conteggi di pagine e link. Puoi consultare il rapporto mentre lavora.' :
    'Modello locale non disponibile. Restano attivi i controlli tecnici.';
}

async function init() {
  document.querySelectorAll('[data-icon]').forEach(item => item.append(icon(item.dataset.icon)));
  const [initial] = await Promise.all([window.seo.initial(),pathsPanel.init()]);
  state.latest = initial.latest;
  state.sample = initial.sample;
  state.model = initial.model;
  options();
  window.seo.subscribe(events);
  await modelsPanel.init();
  $('modulo').addEventListener('submit',start);
  $('conferma').addEventListener('click',() => { sidebar(false); $('modulo').requestSubmit(); });
  $('ferma').addEventListener('click',stopQueue);
  $('riprendi').addEventListener('click',resumeQueue);
  $('pausa').addEventListener('click',async () => {
    $('pausa').disabled = true;
    const result = await window.seo.pause();
    if (result.error) {
      $('pausa').disabled = false;
      message(result.error,true);
    }
  });
  $('impostazioni').addEventListener('click',() => { options(); $('opzioni').showModal(); });
  $('applica').addEventListener('click',() => {
    localStorage.setItem('limit',$('limite').value);
    localStorage.setItem('model',$('modello').checked ? 'on' : 'off');
    localStorage.setItem('wordpress',$('wordpress').checked ? 'on' : 'off');
    $('opzioni').close();
  });
  $('chiudi-opzioni').addEventListener('click',() => { options(); $('opzioni').close(); });
  $('opzioni').addEventListener('cancel',options);
  $('apri').addEventListener('click',() => sidebar(true));
  sidebar(false);
  $('apri-guida').addEventListener('click',() => $('guida').showModal());
  $('chiudi-guida').addEventListener('click',() => $('guida').close());
  $('apri-attivita').addEventListener('click',() => { activity(); $('attivita').showModal(); });
  $('chiudi-attivita').addEventListener('click',() => $('attivita').close());
  for (const tab of document.querySelectorAll('.binario__voce[aria-haspopup]')) {
    const dialog = $(({impostazioni:'opzioni','apri-attivita':'attivita','apri-guida':'guida','apri-modelli':'modelli'})[tab.id]);
    dialog.addEventListener('close',() => tab.removeAttribute('aria-expanded'));
    tab.addEventListener('click',() => tab.setAttribute('aria-expanded','true'));
  }
  $('chiudi').addEventListener('click',() => { sidebar(false); $('apri').focus(); });
  small.addEventListener('change',() => sidebar(false));
  document.addEventListener('keydown',event => {
    if (document.querySelector('dialog[open]')) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        sidebar(true);
      }
      if (event.key.toLowerCase() === 'l' && !state.multiple) {
        event.preventDefault();
        sidebar(false);
        $('url').focus();
        $('url').select();
      }
    }
    if (event.key === 'Escape' && $('catalogo').classList.contains('catalogo--aperto')) {
      sidebar(false);
      $('apri').focus();
    }
  });
  $('multipla').addEventListener('click',() => {
    state.multiple = !state.multiple;
    state.selected.clear();
    $('url').value = state.site;
    controls();
    renderSites();
  });
  $('tutti-siti').addEventListener('click',() => {
    const all = state.visible.every(site => state.selected.has(site));
    for (const site of state.visible) {
      if (all) state.selected.delete(site);
      else if (state.selected.size < 200) state.selected.add(site);
    }
    renderSites();
  });
  $('ricarica').addEventListener('click',loadSites);
  $('cerca-siti').addEventListener('input',renderSites);
  $('cerca-siti').addEventListener('keydown',event => {
    if (event.key === 'Enter' && !state.multiple && $('siti').querySelectorAll('button').length === 1) {
      $('siti').querySelector('button').click();
      $('analizza').focus();
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      $('siti').querySelector('button,input')?.focus();
    }
  });
  $('url').addEventListener('focus',() => $('url').select());
  $('wordpress-pannello').addEventListener('click',() => wpPanel.open(state.data.report));
  $('esporta').addEventListener('click',async () => {
    const result = await window.seo.export(state.data.report.id);
    if (result.saved) message('Interventi salvati in CSV.');
    if (result.error) message(result.error,true);
  });
  document.querySelectorAll('[data-view]').forEach(tab => tab.addEventListener('click',() => {
    state.active = tab.dataset.view;
    state.open = state.back = state.onlyUrl = null;
    renderTab();
  }));
  liveView.init();
  if (initial.progress) events('progress',initial.progress);
  else if (initial.paused) pausedQueue(initial.paused);
  await choose(initial.paused?.site ?? state.latest[0]?.site ?? state.sample,undefined,'issues',true);
  controls();
  void loadSites();
}

init().catch(() => message('Impossibile aprire il registro. Controlla la cartella dei dati locali.',true));
