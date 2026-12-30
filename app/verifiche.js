'use strict';

const wpChecks = (() => {
  let reading = '';
  let shown = 0;
  let visibleReport = '';
  const labels = {link:'Link',title:'Titolo SEO',description:'Descrizione SEO'};

  function lock() {
    for (const control of $('verifiche').querySelectorAll('button[data-proposta]')) {
      const current = reading === control.dataset.proposta;
      control.disabled = Boolean(state.busy || state.paused || reading && !current);
      control.textContent = current ? 'Annulla verifica' : 'Verifica sul sito';
      control.title = state.busy || state.paused ? 'Concludi la scansione prima della verifica' : '';
    }
  }

  async function check(entry,control) {
    if (reading === entry.id) return window.seo.cancelVerification(entry.id);
    if (state.busy || state.paused || reading) return;
    const reportId = state.data.report.id;
    reading = entry.id;
    message('');
    controls();
    const area = control.closest('.verifica').querySelector('.verifica__esito');
    area.removeAttribute('data-esito');
    area.textContent = 'Lettura della pagina pubblica…';
    try {
      const response = await window.seo.verify(reportId,entry.id);
      if (state.data?.report?.id !== reportId) return;
      const item = state.data.checks.find(item => item.id === entry.id);
      if (response.error) message(response.error,true);
      if (item && response.result) item.result = response.result;
    } catch { message('Impossibile completare la verifica. Riprova.',true); }
    finally {
      reading = '';
      if (state.data?.report?.id === reportId) {
        const node = [...$('verifiche').querySelectorAll('button[data-proposta]')].find(btn => btn.dataset.proposta === entry.id);
        const item = state.data.checks.find(item => item.id === entry.id);
        if (node && item) paint(node.closest('.verifica').querySelector('.verifica__esito'),item.result);
      }
      controls();
    }
  }

  function paint(area,result) {
    area.replaceChildren();
    if (!result) {
      area.textContent = 'Conferma la proposta in WordPress, poi verifica il risultato qui.';
      return;
    }
    const names = {match:'Visibile sul sito',different:'Modifica non rilevata',unknown:'Da verificare'};
    area.dataset.esito = result.state;
    area.append(el('strong','',names[result.state]),el('span','verifica__ora',' · ' + stamp(result.checked)),el('p','',result.message));
    if (result.observed && result.state === 'different') area.append(el('p','','Letto sul sito · ' + result.observed));
  }

  function row(entry) {
    const {change} = entry;
    const link = change.field === 'link';
    const panel = el('article','verifica');
    const header = el('div','verifica__riga');
    const heading = el('div','verifica__titolo');
    const control = button('Verifica sul sito','secondaria verifica__controlla',() => check(entry,control));
    control.dataset.proposta = entry.id;
    heading.append(el('h2','verifica__campo',labels[change.field] + ' · ' + relative(change.url)),
      el('span','verifica__ora','Inviata ' + stamp(entry.sent)));
    header.append(heading,control);
    const values = el('dl','verifica__valori');
    values.append(el('dt','','Prima'),el('dd','',link ? relative(change.old) : change.observed || 'Assente'),
      el('dt','','Proposta'),el('dd','',link ? relative(change.after) : change.after));
    const status = el('div','verifica__esito');
    status.setAttribute('role','status');
    paint(status,entry.result);
    panel.append(header,values,status);
    return panel;
  }

  function render(open = false) {
    const box = $('verifiche');
    const {report,checks} = state.data;
    const changed = visibleReport !== report?.id;
    box.replaceChildren();
    box.hidden = !checks?.length;
    visibleReport = report?.id;
    if (box.hidden) return;
    const heading = el('summary','verifiche__titolo','Proposte WordPress · ' + number(checks.length));
    heading.append(icon('down',17));
    const list = el('div');
    const note = el('p','verifiche__nota','La verifica riguarda la singola proposta. Per aggiornare i dati della scansione del ' +
      stamp(report.finished) + ' usa “Analizza sito”.');
    let position = 0;
    const more = button('Altre proposte','testuale verifiche__altre',() => append(position+5));
    function append(count) {
      while (position < Math.min(checks.length,count)) list.append(row(checks[position++]));
      shown = position;
      more.hidden = position >= checks.length;
      lock();
    }
    box.append(heading,list,more,note);
    box.open = open || (!changed && box.open);
    append(changed || open ? 5 : Math.max(shown,5));
  }

  function proposed({reportId,entry}) {
    if (state.data?.report?.id !== reportId) return;
    if (!state.data.checks.some(item => item.id === entry.id)) state.data.checks.unshift(entry);
    render(true);
  }

  return {render,proposed,lock,get busy() {return Boolean(reading);}};
})();
