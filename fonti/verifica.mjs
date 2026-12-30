import { cleanUrl, inScope } from '../motore/indirizzi.mjs';
import { accessSite, decoded, maxPage } from '../motore/lettura.mjs';
import { readDocument } from '../motore/documento.mjs';
import { prepareChange, siteFor } from './wordpress.mjs';

function outcome(state,message,observed = '') {
  return {state, message, observed, checked:new Date().toISOString()};
}

function metadata({field,after},facts) {
  const title = field === 'title';
  const label = title ? 'Il titolo' : 'La descrizione';
  const observed = facts[field];
  if (facts[field+'Count'] > 1) {
    return outcome('unknown',title ? 'La pagina restituisce più titoli HTML.' : 'La pagina restituisce più meta description.');
  }
  if (!observed) return outcome('different',label + ' non compare nell’HTML pubblico.');
  if (observed !== after.replace(/\s+/g,' ')) {
    return outcome('different',label + ' sul sito non coincide con la proposta.',observed);
  }
  return outcome('match',label + ' coincide con la proposta.' + (facts.noindex ? ' La pagina ha una direttiva noindex.' : ''),observed);
}

// Non accettare un indirizzo libero. La coppia di pagine e il campo devono
// essere quelli di una proposta valida per lo stesso rapporto WordPress.
export async function verifyChange(report,input,options = {}) {
  const change = prepareChange(report,input);
  const start = new URL(siteFor(report));
  function approved(raw) {
    const url = cleanUrl(raw,start);
    if (!url || url.href !== raw || url.origin !== start.origin || !inScope(url,start)) {
      throw new Error('La pagina non appartiene al percorso analizzato.');
    }
    return url;
  }
  const source = approved(change.url);
  const link = change.field === 'link';
  const target = link && approved(change.after);
  if (link) approved(change.old);
  const {signal} = options;
  const {read,policyFor} = accessSite(start,{load:options.read,signal});
  let policy;
  try {
    policy = await policyFor(start.origin);
  } catch {
    signal?.throwIfAborted();
    return outcome('unknown','Non è stato possibile verificare le direttive di robots.txt.');
  }

  async function inspect(url,name) {
    signal?.throwIfAborted();
    if (!policy.allows(url.pathname + url.search)) {
      return {issue:outcome('unknown',name + ' è esclusa da robots.txt.')};
    }
    const response = await read(url,maxPage);
    signal?.throwIfAborted();
    if (response.status !== 200) {
      return {issue:outcome('unknown',name + ' risponde con HTTP ' + response.status + '.')};
    }
    const type = String(response.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!['text/html','application/xhtml+xml'].includes(type)) {
      return {issue:outcome('unknown',name + ' non restituisce HTML.')};
    }
    const document = readDocument(decoded(response,maxPage),url,response.headers);
    if (document.facts.emptyWithScripts) {
      return {issue:outcome('unknown',name + ' richiede una verifica nel browser. L’HTML non contiene testo o link.')};
    }
    return {document};
  }

  try {
    const page = await inspect(source,'La pagina');
    if (page.issue) return page.issue;
    const {facts,links,base,tooManyLinks} = page.document;
    if (!link) return metadata(change,facts);
    if (tooManyLinks) return outcome('unknown','Troppi link nella pagina per escludere la presenza del precedente.');
    let found = false;
    for (const raw of links.keys()) {
      const url = cleanUrl(raw,base)?.href;
      if (url === change.old) return outcome('different','Il link precedente è ancora nella pagina.');
      if (url === change.after) found = true;
    }
    if (!found) return outcome('different','La pagina non contiene il nuovo link.');
    const end = target.href === source.href ? page : await inspect(target,'La nuova destinazione');
    if (end.issue) return end.issue;
    return outcome('match','Il link precedente è assente. Il nuovo è presente e porta a una pagina HTML con HTTP 200.' +
      (end.document.facts.noindex ? ' La destinazione ha una direttiva noindex.' : ''));
  } catch {
    signal?.throwIfAborted();
    return outcome('unknown','Impossibile leggere il contenuto pubblico. Riprova più tardi.');
  }
}
