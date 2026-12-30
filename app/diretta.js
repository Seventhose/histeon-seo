'use strict';

const liveView = (() => {
  let latest = null;
  let following = false;
  let drawn = null;

  function item(page,origin) {
    const row = el('li','elenco__voce diretta__pagina');
    const url = new URL(page.url);
    const path = url.origin === origin ? url.pathname + url.search : url.href;
    const failure = page.kind === 'error' || page.kind === 'http-error';
    const name = el('span','diretta__url',path);
    name.title = page.url;
    row.append(el('span',failure ? 'pagine__codice pagine__codice--errore' : 'pagine__codice',page.status ?? '—'),
      name,el('span','diretta__tipo',pageStatus(page)));
    return row;
  }

  function draw() {
    const {site,live,paused,done,found,limit} = latest;
    if (drawn?.site !== site) $('titolo-diretta').textContent = address(site);
    const pending = found - done;
    const queue = pending === 1 ? '1 URL in attesa' : number(pending) + ' URL in attesa';
    const stats = [pending && queue,'Limite di ' + number(limit) + ' URL'];
    if (paused && latest.recovery) stats.push('Riprendi per continuare dal punto salvato sul PC.');
    if (!paused && latest.recovery) {
      stats.push('Salvati sul PC · ' + number(latest.recovery.done) + ' URL alle ' + time(latest.recovery.saved));
    }
    if (!paused && latest.recoveryFailed) stats.push('Salvataggio non riuscito. Controlla lo spazio disponibile.');
    $('dati-diretta').textContent = stats.filter(Boolean).join(' · ');
    $('ultimo-rapporto').hidden = !state.latest.some(entry => entry.site === site);
    const hasItems = Boolean(live?.recent.length);
    $('attesa-diretta').hidden = hasItems;
    $('attesa-diretta').textContent = paused ? 'Riprendi la scansione per vedere i prossimi URL.' : 'In attesa delle prime pagine…';
    $('elenco-diretta').hidden = !hasItems;
    if (drawn?.site === site && drawn.done === done && Boolean(drawn.live) === Boolean(live)) return;
    drawn = latest;
    const origin = new URL(site).origin;
    $('elenco-diretta').replaceChildren(...(live?.recent ?? []).map(page => item(page,origin)));
    $('copertura-diretta').replaceChildren(...(hasItems ? [cover(live,true)] : []));
  }

  function show(view) {
    following = view;
    $('diretta').hidden = !view;
    $('rapporto').hidden = view;
    $('segui').hidden = view || !latest;
    if (view) {
      if (!state.multiple) $('url').value = latest.site;
      draw();
    }
  }

  function update(data,paused) {
    if (data.invalid) return finish();
    const changed = latest?.site !== data.site;
    if (!latest) following = true;
    latest = {...data,paused};
    if (!following) return;
    if (changed) {
      show(true);
      renderSites();
      window.scrollTo(0,0);
    } else draw();
  }

  function finish() {
    if (!latest) return;
    const previous = latest.site;
    latest = drawn = null;
    show(false);
    $('elenco-diretta').replaceChildren();
    $('copertura-diretta').replaceChildren();
    if (previous !== state.site) renderSites();
  }

  function init() {
    $('segui').addEventListener('click',() => {
      if (!latest) return;
      show(true);
      renderSites();
      window.scrollTo(0,0);
      $('titolo-diretta').focus({preventScroll:true});
    });
    $('ultimo-rapporto').addEventListener('click',async () => {
      if (!latest) return;
      await choose(latest.site);
      if (!$('segui').hidden) $('segui').focus({preventScroll:true});
    });
  }

  return {init,update,finish,browse:() => { if (latest) show(false); },
    get site() { return following ? latest?.site : null; }};
})();
