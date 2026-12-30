// Piccolo sito didattico incluso nella prova. Il motore riceve queste risposte in memoria.
export const sampleSite = 'https://officina.test/';

const pages = [
  ['', 'Officina della carta', 'Laboratorio e corsi di legatoria, stampa e restauro.', '<a href="/corsi/">Corsi</a><a href="/bottega/">Bottega</a><a href="/agenda/">Agenda</a><a href="/info/">Contatti</a>'],
  ['corsi/', 'Corsi di legatoria', 'Attività del laboratorio aperte al pubblico.', '<a href="/corsi/base/">Corso base</a><a href="/corsi/stampa/">Stampa a mano</a><a href="/iscrizioni/">Iscriviti</a>'],
  ['corsi/base/', 'Corsi di legatoria', 'Corso di cucitura e rilegatura per principianti.', '<a href="/iscrizioni/">Modulo di iscrizione</a>'],
  ['corsi/stampa/', 'Stampa a mano', '', '<p>La prima giornata è dedicata alla stampa con caratteri mobili.</p>'],
  ['bottega/', 'La bottega', 'Gli strumenti della bottega artigiana.', '<a href="/bottega/carta/">Carta a mano</a><img src="/immagini/pressa.jpg">'],
  ['bottega/carta/', 'Carta a mano', 'Come si prepara un foglio di carta fatta a mano.', '<img src="/immagini/telaio.jpg">'],
  ['agenda/', 'Agenda dei laboratori', 'Calendario delle aperture del laboratorio.', '<a href="/agenda/inverno/">Laboratori invernali</a>'],
  ['agenda/inverno/', 'Laboratori invernali', 'Le date di apertura durante i mesi invernali.', '<p>Gli incontri si svolgono in bottega.</p>'],
  ['contatti/', 'Contatti e orari', 'Come raggiungere la bottega.', '<a href="/">Torna in bottega</a>'],
  ['archivio/', 'Archivio dei corsi', 'Laboratori delle passate edizioni.', '<p>Archivio ad uso interno.</p>']
];

const revised = pages.map(([path,title,description,body]) => {
  if (path === 'corsi/base/') title = 'Legatoria per principianti';
  if (path === 'corsi/stampa/') description = 'Componi una pagina con caratteri mobili e stampala a mano in laboratorio.';
  return [path,title,description,body];
});
revised.push(['iscrizioni/','Iscrizioni ai corsi','Come prenotare un posto in laboratorio.',
  '<p>Per iscriverti indica il corso e la data che preferisci.</p><a href="/contatti/">Contatti</a>']);

export async function readSample(url) {
  return respond(url,pages);
}

export async function readRevisedSample(url) {
  return respond(url,revised);
}

function respond(url,pages) {
  function response(status, content, type, extra = {}) {
    return {status, body:Buffer.from(content), headers:{'content-type':type, ...extra}};
  }
  if (url.pathname === '/robots.txt') return response(200, 'User-agent: *\nSitemap: ' + sampleSite + 'sitemap.xml', 'text/plain');
  if (url.pathname === '/sitemap.xml') {
    const rows = pages.map(([path]) => '<url><loc>' + sampleSite + path + '</loc></url>');
    return response(200, '<urlset>' + rows.join('') + '</urlset>', 'application/xml');
  }
  if (url.pathname === '/info/') return response(301, '', 'text/html', {location:'/contatti/'});
  const found = pages.find(([path]) => '/' + path === url.pathname);
  if (!found) return response(404, 'Pagina non trovata', 'text/plain');
  const [path, title, description, body] = found;
  const robots = path === 'archivio/' ? '<meta name="robots" content="noindex">' : '';
  return response(200, '<!doctype html><html lang="it"><head><title>' + title + '</title>' +
    '<meta name="description" content="' + description + '">' + robots +
    '<link rel="canonical" href="' + sampleSite + path + '"></head>' +
    '<body><main><h1>' + title + '</h1>' + body + '</main></body></html>', 'text/html');
}
