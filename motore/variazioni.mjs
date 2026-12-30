// I campi confrontabili sono quelli già memorizzati nei rapporti.
// Nessuna lettura della rete e nessuna deduzione sui contenuti non visti.
const names = {
  status:'Risposta',location:'Destinazione',robots:'Direttive',canonical:'Canonical',
  title:'Titolo HTML',description:'Descrizione',h1:'Titolo H1',lang:'Lingua',
  first:'Solo nel rapporto aperto',unseen:'Solo nel riferimento'
};
const kinds = {html:'HTML',resource:'Documento',redirect:'Reindirizzamento',
  'http-error':'Errore HTTP',blocked:'Escluso da robots.txt',error:'Richiesta fallita'};
const metadata = ['canonical','title','description','h1'];

export function simpleText(field,value) {
  return ['title','description'].includes(field) && typeof value === 'string' && value.trim().length > 0 &&
    !/[<>\p{Cc}\p{Cf}]|%[a-z0-9_:-]+%|\[[^\]]+\]|\{\{|\}\}/iu.test(value) &&
    [...value].length <= (field === 'title' ? 200 : 500);
}

function response(page) {
  return (page.status ? 'HTTP ' + page.status + ' · ' : '') + (kinds[page.kind] ?? 'Esito non disponibile');
}

function robots(page) {
  return [page.noindex && 'noindex',page.nofollow && 'nofollow'].filter(Boolean).join(', ') || 'Nessuna esclusione rilevata';
}

function destination(page) {
  return page.location || (page.filteredRedirect ? 'Esclusa dai filtri' : 'Non disponibile');
}

function formatted(page,key,count) {
  const value = page[key] || (count ? 'Vuoto' : 'Assente');
  return count > 1 ? count + ' elementi · primo valore · ' + value : value;
}

function field(key,before,after) {
  return {key,label:names[key],before,after};
}

function differences(page,old) {
  const fields = [];
  if (page.status !== old.status || page.kind !== old.kind) {
    fields.push(field('status',response(old),response(page)));
  }
  if (page.kind === 'redirect' && old.kind === 'redirect' && destination(old) !== destination(page)) {
    fields.push(field('location',destination(old),destination(page)));
  }
  if (page.kind !== 'html' || old.kind !== 'html') return fields;
  if (!!page.noindex !== !!old.noindex || !!page.nofollow !== !!old.nofollow) {
    fields.push(field('robots',robots(old),robots(page)));
  }
  for (const key of metadata) {
    const before = old[key+'Count'] ?? (old[key] ? 1 : 0);
    const after = page[key+'Count'] ?? (page[key] ? 1 : 0);
    if ((page[key] || '') === (old[key] || '') && before === after) continue;
    const item = field(key,formatted(old,key,before),formatted(page,key,after));
    if (!old[key]) item.emptyBefore = true;
    if (!page[key]) item.emptyAfter = true;
    if (page.status === 200 && old.status === 200 && before === 1 && after <= 1 &&
        simpleText(key,old[key]) && old[key].trim() !== page[key]) item.suggest = true;
    fields.push(item);
  }
  if ((old.lang || '') !== (page.lang || '')) fields.push(field('lang',old.lang || 'Assente',page.lang || 'Assente'));
  return fields;
}

export function variations(current,previous) {
  if (!current?.site || current.site !== previous?.site) throw new Error('Scegli due scansioni dello stesso sito.');
  const result = [];
  const remaining = new Map();
  for (const page of previous.pages) remaining.set(page.url,page);
  for (const page of current.pages) {
    const {url} = page;
    const old = remaining.get(url);
    const fields = old ? differences(page,old) : [field('first','Non osservato',response(page))];
    if (fields.length) result.push({url,fields});
    remaining.delete(url);
  }
  for (const [url,old] of remaining) result.push({url,fields:[field('unseen',response(old),'Non osservato')]});
  return result;
}
