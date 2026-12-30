import { inScope } from './indirizzi.mjs';

// Le priorità distinguono errori osservabili, controlli manuali e rifiniture.
const rules = {
  'http-404': ['Alta', 'Ripara i collegamenti interrotti', 'Ripristina la pagina o aggiorna i link nelle pagine di provenienza. Se il contenuto è stato rimosso, correggi anche la sitemap.', 'Apri il link dalla pagina di provenienza e controlla la destinazione finale.'],
  'http-5xx': ['Alta', 'Controlla le pagine con errore del server', 'Ripeti la richiesta e confronta l’orario con il registro degli errori del server.', 'Verifica che la pagina restituisca il contenuto atteso con HTTP 200.'],
  'unreachable': ['Alta', 'Riprova gli indirizzi non raggiungibili', 'Controlla la raggiungibilità della pagina e il certificato del sito. La richiesta non ha permesso di leggere il documento.', 'Ripeti la scansione e verifica che sia disponibile una risposta HTTP.'],
  'redirect-loop': ['Alta', 'Interrompi i cicli di reindirizzamento', 'Controlla le regole del server e i reindirizzamenti del CMS. Punta a un indirizzo definitivo.', 'Segui il percorso e verifica che si concluda con HTTP 200.'],
  'redirect-invalid': ['Alta', 'Controlla le destinazioni dei redirect', 'Verifica l’intestazione Location e sostituisci eventuali destinazioni errate o non più raggiungibili.', 'Controlla la catena fino al documento finale.'],
  'canonical-broken': ['Alta', 'Correggi gli URL canonici non disponibili', 'Indica come canonical la versione principale che risponde correttamente ed è destinata alla ricerca.', 'Nella sorgente HTML verifica la destinazione e la risposta della pagina canonica.'],
  'home-noindex': ['Alta', 'Verifica il noindex sulla pagina iniziale', 'Se il sito deve apparire nei risultati, controlla le impostazioni di lettura, il plugin SEO e le intestazioni del server.', 'Rileggi il meta robots e X-Robots-Tag sulla pagina pubblica.'],
  'http-4xx': ['Verifica', 'Controlla l’accesso agli indirizzi segnalati', 'Verifica se la limitazione di accesso è intenzionale e se il link deve essere pubblico.', 'Controlla la risposta da una sessione anonima.'],
  'redirect-filtered': ['Verifica', 'Verifica i redirect non seguiti', 'La destinazione contiene un percorso o parametri esclusi dai filtri. Controlla se il reindirizzamento è intenzionale.', 'Verifica la destinazione del link e la risposta finale dal browser.'],
  'empty-html': ['Verifica', 'Controlla i contenuti caricati con JavaScript', 'L’HTML contiene script ma nessun testo o link nel contenuto principale. Confronta la sorgente della pagina con il contenuto visibile nel browser.', 'Verifica quali contenuti e link sono disponibili anche prima dell’esecuzione degli script.'],
  'sitemap-noindex': ['Verifica', 'Allinea sitemap e direttive noindex', 'Decidi se la pagina deve essere visibile nei motori. Rimuovi dalla sitemap le pagine escluse intenzionalmente o correggi la direttiva.', 'Confronta la nuova sitemap con il meta robots e le intestazioni della pagina.'],
  'sitemap-blocked': ['Verifica', 'Controlla gli URL della sitemap esclusi da robots.txt', 'Verifica se il percorso deve essere accessibile ai crawler. Controlla la regola e la sitemap che lo elenca.', 'Ripeti la scansione e verifica la coerenza tra regola e sitemap.'],
  'sitemap-redirect': ['Verifica', 'Aggiorna gli indirizzi nella sitemap', 'Sostituisci gli URL che reindirizzano con la destinazione canonica effettiva.', 'Controlla che l’URL nella sitemap risponda direttamente.'],
  'sitemap-only': ['Verifica', 'Cerca un collegamento interno alle pagine isolate', 'Il crawler ha trovato queste pagine nella sitemap senza incontrare link interni. Controlla menu e pagine correlate prima di aggiungere un link.', 'Ripeti la scansione e verifica le pagine di provenienza.'],
  'wordpress-only': ['Verifica', 'Controlla le pagine trovate solo in WordPress', 'L’elenco pubblico di WordPress contiene questi URL. Se le pagine devono essere raggiungibili dal sito, aggiungi un link dalla sezione pertinente e controlla la sitemap.', 'Controlla i link in ingresso nella nuova scansione e verifica se le pagine sono presenti nella sitemap.'],
  'canonical-conflict': ['Verifica', 'Controlla i canonical ambigui', 'Conserva una sola indicazione canonical valida. Verifica le impostazioni del modello e del plugin SEO.', 'Controlla la sorgente HTML pubblicata.'],
  'canonical-redirect': ['Verifica', 'Punta il canonical alla destinazione finale', 'Conferma quale versione è quella principale e usa il suo indirizzo diretto.', 'Verifica che la destinazione non reindirizzi.'],
  'canonical-external': ['Verifica', 'Verifica i canonical fuori dal sito', 'Controlla se la pagina principale è pubblicata intenzionalmente su un altro dominio o percorso.', 'Verifica il dominio e la pagina principale nella sorgente.'],
  'title-missing': ['Verifica', 'Scrivi un titolo per le pagine che ne sono prive', 'Usa il titolo dell’argomento nel campo del titolo SEO. Se l’assenza si ripete, controlla il modello.', 'Verifica che nella testata HTML sia presente un title descrittivo.'],
  'title-many': ['Verifica', 'Elimina i titoli HTML in conflitto', 'Controlla quali componenti generano il title e lascia una sola fonte.', 'Controlla che la testata contenga un solo title.'],
  'title-duplicate': ['Verifica', 'Differenzia i titoli ripetuti', 'Confronta le pagine che condividono lo stesso titolo e specifica il tratto distintivo di ciascuna.', 'Ripeti il controllo dei titoli sulle pagine principali.'],
  'duplicate': ['Verifica', 'Confronta i contenuti identici', 'Controlla se gli indirizzi devono restare distinti. Se rappresentano lo stesso contenuto scegli la versione principale.', 'Controlla il testo principale, i link e i canonical su entrambe le versioni.'],
  'redirect-chain': ['Verifica', 'Accorcia le catene di redirect', 'Aggiorna link e regole per arrivare direttamente alla pagina finale.', 'Verifica il percorso HTTP completo.'],
  'json': ['Verifica', 'Correggi i dati strutturati illeggibili', 'Apri il blocco JSON-LD nella pagina e controllane la sintassi nel modello che lo genera.', 'Ripeti il controllo sintattico dei dati strutturati.'],
  'noindex': ['Verifica', 'Conferma le esclusioni dalla ricerca', 'Controlla se le pagine devono restare escluse. Una direttiva noindex può essere intenzionale.', 'Confronta il meta robots e l’intestazione X-Robots-Tag con la scelta editoriale.'],
  'h1': ['Verifica', 'Controlla il titolo principale', 'Verifica che il titolo visibile descriva la pagina e abbia una gerarchia coerente nel modello.', 'Rileggi il titolo principale e la struttura del documento.'],
  'alt': ['Verifica', 'Rivedi le immagini senza attributo alt', 'Descrivi le immagini informative nel contesto della pagina. Usa alt vuoto per quelle decorative.', 'Controlla le immagini indicate e ripeti la scansione.'],
  'redirect': ['Bassa', 'Aggiorna i link che passano da un redirect', 'Se la destinazione è stabile, sostituisci il link nella pagina di provenienza con l’indirizzo finale.', 'Apri il link e verifica che raggiunga direttamente la pagina corretta.'],
  'description': ['Bassa', 'Valuta una descrizione per le pagine senza sintesi', 'Riassumi il contenuto specifico nel campo della descrizione SEO, dando precedenza alle pagine principali.', 'Controlla il meta description nella sorgente della pagina.'],
  'description-duplicate': ['Bassa', 'Personalizza le descrizioni ripetute', 'Indica in ciascuna sintesi che cosa distingue la pagina dalle altre.', 'Confronta le descrizioni dopo il salvataggio.'],
  'headings': ['Bassa', 'Rivedi i livelli delle intestazioni', 'Controlla se le sezioni sono annidate nel modo giusto e correggi i livelli incoerenti.', 'Verifica la sequenza dei titoli nel documento.'],
  'language': ['Bassa', 'Indica la lingua della pagina', 'Imposta l’attributo lang del documento in base alla lingua del contenuto.', 'Verifica il codice di lingua nella pagina pubblicata.']
};

export function validCanonical(page,index) {
  if (!page.canonical || page.canonicalCount !== 1) return false;
  const target = index.get(page.canonical);
  return Boolean(target?.kind === 'html' && target.status === 200 && !target.noindex &&
    (!target.canonicalCount && !target.canonical || target.canonicalCount === 1 && target.canonical === target.url));
}

export function evaluate(pages, site, partial) {
  const start = new URL(site);
  const index = new Map(pages.map(page => [page.url, page]));
  const findings = new Map();
  const add = (code, page, detail) => {
    if (!findings.has(code)) findings.set(code, []);
    findings.get(code).push({url:page.url, detail});
  };
  const mainPages = [];
  const titlePages = [];
  for (const page of pages) {
    const {status, kind, url, inMap, noindex, canonical} = page;
    if (kind === 'blocked') {
      if (inMap) add('sitemap-blocked', page, 'Esclusa da robots.txt');
      continue;
    }
    if (kind === 'error') {
      add('unreachable', page, page.error);
      continue;
    }
    if (status >= 400) {
      const code = status >= 500 ? 'http-5xx' : [404, 410].includes(status) ? 'http-404' : 'http-4xx';
      add(code, page, 'HTTP ' + status);
      continue;
    }
    if (kind === 'redirect') {
      const seen = new Set([url]);
      let next = page.location;
      let loop = false;
      while (next && index.get(next)?.kind === 'redirect') {
        if (seen.has(next)) { loop = true; break; }
        seen.add(next);
        if (seen.size > 30) break;
        next = index.get(next).location;
      }
      const last = index.get(next);
      const detail = 'HTTP ' + status + ' → ' + (next || 'destinazione non disponibile');
      if (page.filteredRedirect) add('redirect-filtered',page,'HTTP ' + status + ' · destinazione esclusa dai filtri');
      else if (loop) add('redirect-loop', page, detail);
      else if (!next || last?.status >= 400) add('redirect-invalid', page, detail);
      else if (seen.size > 1) add('redirect-chain', page, seen.size + ' passaggi · ' + detail);
      else if (page.sources.length && last?.status === 200) add('redirect', page, detail);
      if (inMap) add('sitemap-redirect', page, detail);
      continue;
    }
    if (kind !== 'html') continue;
    if (page.emptyWithScripts) add('empty-html',page,'HTML senza testo o link nel contenuto principale');
    if (noindex) {
      const evidence = 'noindex · ' + page.noindexFrom.join(' e ');
      if (url === site || page.home) add('home-noindex', page, evidence);
      if (inMap) add('sitemap-noindex', page, evidence + ' · URL in sitemap');
      if (!inMap && url !== site && !page.home) add('noindex', page, evidence);
    }
    if (page.canonicalCount > 1 || (page.canonicalCount && !canonical)) {
      add('canonical-conflict', page, page.canonicalCount > 1 ? page.canonicalCount + ' canonical' : 'Indirizzo vuoto o non utilizzabile');
    } else if (canonical && canonical !== url) {
      const target = index.get(canonical);
      if (!inScope(new URL(canonical), start)) add('canonical-external', page, canonical);
      else if (target?.status >= 400 || target?.noindex) add('canonical-broken', page, canonical + (target.noindex ? ' · noindex' : ' · HTTP ' + target.status));
      else if (target?.kind === 'redirect') add('canonical-redirect', page, canonical);
    }
    if (page.invalidJson) add('json', page, 'Blocchi JSON-LD con sintassi errata · ' + page.invalidJson);
    if (page.missingAlt) add('alt', page, page.missingAlt + ' su ' + page.images + ' immagini');
    if (!page.lang) add('language', page, 'Attributo lang assente o vuoto');
    if (page.headingGap) add('headings', page, page.headingGap);
    if (noindex) continue;
    // Un canonical non raggiungibile o ambiguo non basta per escludere
    // la pagina dai confronti dei titoli.
    if (canonical && canonical !== url) {
      if (!validCanonical(page,index)) titlePages.push(page);
      continue;
    }
    titlePages.push(page);
    mainPages.push(page);
    if (!partial && inMap && !page.sources.length && url !== site && !page.fromRedirect) add('sitemap-only', page, 'Nessun link interno rilevato');
    if (!partial && page.inWordPress && !inMap && !page.sources.length && url !== site && !page.fromRedirect) {
      add('wordpress-only', page, 'Elenco WordPress · nessun link interno o riferimento nella sitemap rilevato');
    }
    if (!page.title) add('title-missing', page, 'Title assente o vuoto');
    if (page.titleCount > 1) add('title-many', page, page.titleCount + ' titoli HTML');
    if (!page.description) add('description', page, 'Meta description assente o vuoto');
    if (!page.h1 || page.h1Count !== 1) add('h1', page, page.h1Count + ' H1' + (page.h1Count && !page.h1 ? ' · primo H1 vuoto' : ''));
  }

  for (const [field, code] of [['title','title-duplicate'], ['description','description-duplicate'], ['digest','duplicate']]) {
    const groups = new Map();
    for (const page of field === 'title' ? titlePages : mainPages) {
      const key = page[field]?.toLowerCase();
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(page);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      for (const page of group) {
        const sample = field === 'digest' ? group.find(p => p !== page).url : page[field].slice(0, 160);
        add(code, page, group.length + ' pagine · ' + sample);
      }
    }
  }

  return Object.entries(rules).filter(([code]) => findings.has(code)).map(([code, value]) => {
    const [priority, title, action, check] = value;
    return {code, priority, title, action, check, items:findings.get(code)};
  });
}
