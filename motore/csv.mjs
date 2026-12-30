// Formato comune alle due esportazioni. Ogni blocco termina a fine riga.
// La scrittura di un blocco lascia alla finestra il tempo di elaborare gli eventi.
const blockSize = 64 * 1024;

function cell(value) {
  let text = String(value ?? '').replace(/[\r\n\x00]/g, ' ');
  if (/^[\s\p{Cf}]*[=+@-]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function line(...values) {
  return values.map(cell).join(';');
}

function *blocks(header,records) {
  let chunk = '\uFEFF' + header + '\r\n';
  for (const record of records) {
    if (chunk.length + record.length + 2 > blockSize && chunk) {
      yield chunk;
      chunk = '';
    }
    chunk += record + '\r\n';
  }
  if (chunk) yield chunk;
}

function *issues(report) {
  const sources = new Map();
  for (const page of report.pages) sources.set(page.url,page.sources);
  const scope = line(report.site,report.finished,report.partial ? 'Parziale' : 'Fine coda');
  for (const group of report.issues) {
    const prefix = scope + ';' + line(group.priority,group.title) + ';';
    const suffix = ';' + line(group.action,group.check);
    for (const item of group.items) {
      yield prefix + line(item.url,item.detail,sources.get(item.url)?.join(' | ')) + suffix;
    }
  }
}

export function issueCsv(report) {
  return blocks(line('Sito','Data','Copertura','Priorità','Intervento','URL','Riscontro','Provenienza','Azione','Verifica'),issues(report));
}

export function asCsv(report) {
  return [...issueCsv(report)].join('');
}

function *changes(prefix,items,key,indices) {
  for (const index of indices) {
    const {url,fields} = items[index];
    const page = prefix + ';' + cell(url) + ';';
    for (const item of fields) {
      if (!key || key === item.key) yield page + line(item.label,item.before,item.after);
    }
  }
}

// Il chiamante passa soltanto le posizioni nel confronto, mai i testi delle celle.
// Prima di aprire il file si convalidano anche ordine, unicità e filtro di campo.
export function variationCsv(report,before,items,{field,rows}) {
  if (typeof field !== 'string' || field.length > 32 || !Array.isArray(rows) || !rows.length || rows.length > items.length) {
    throw new Error('Selezione del confronto non valida.');
  }
  let previous = -1;
  for (const index of rows) {
    if (!Number.isInteger(index) || index <= previous || index >= items.length ||
        (field && !items[index].fields.some(item => item.key === field))) throw new Error('Controlla i filtri del confronto.');
    previous = index;
  }
  const scope = line(report.site,before.finished,report.finished,report.partial || before.partial ? 'Parziale' : 'Fine coda');
  return blocks(line('Sito','Riferimento','Scansione','Copertura','URL','Campo','Prima','Ora'),
    changes(scope,items,field,rows));
}
