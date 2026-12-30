(() => {
  'use strict';
  const root = document.querySelector('.hseo');
  if (!root) return;
  const tabs = root.querySelector('.hseo__schede');
  const connection = document.getElementById('hseo-connessione');
  const connected = connection.dataset.collegato === 'si';
  function show(id) {
    for (const button of tabs.querySelectorAll('button')) {
      const current = button.getAttribute('aria-controls') === id;
      document.getElementById(button.getAttribute('aria-controls')).hidden = !current;
      if (current) button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    }
    const title = id === 'hseo-impostazioni' ? 'Gestore SEO' : 'Correzioni';
    root.querySelector('h1').textContent = id === connection.id ? connected ? 'Collegamento' : 'Collega la suite' : title;
  }
  tabs.hidden = false;
  for (const tab of tabs.querySelectorAll('button')) tab.addEventListener('click',() => show(tab.getAttribute('aria-controls')));
  const filters = root.querySelector('.hseo__filtri');
  if (filters) {
    const more = root.querySelector('.hseo__altre');
    let active = 'tutte';
    let limit = 10;
    function render() {
      let n = 0;
      for (const box of root.querySelectorAll('[data-gruppo]')) {
        box.hidden = (active !== 'tutte' && box.dataset.gruppo !== active) || ++n > limit;
      }
      more.hidden = n <= limit;
      for (const button of filters.querySelectorAll('button')) button.setAttribute('aria-pressed',String(button.dataset.filtro === active));
    }
    filters.hidden = false;
    for (const button of filters.querySelectorAll('button')) {
      button.addEventListener('click',() => { active = button.dataset.filtro; limit = 10; render(); });
    }
    more.addEventListener('click',() => { limit += 10; render(); });
    render();
  }
  const code = document.getElementById('hseo-code');
  const match = location.hash.match(/^#collega=(HSEO1\.[a-zA-Z0-9_-]{43})$/);
  show(match && code ? connection.id : root.dataset.vista || 'hseo-correzioni');
  if (!code) return;
  const output = document.getElementById('hseo-impronta');
  async function fingerprint() {
    code.form.querySelector('[name="confrontato"]').checked = false;
    output.textContent = '';
    const raw = code.value.trim();
    if (!/^HSEO1\.[a-zA-Z0-9_-]{43}$/.test(raw)) return;
    try {
      const pub = atob(raw.slice(6).replaceAll('-','+').replaceAll('_','/')+'=');
      const bytes = Uint8Array.from(pub,c => c.charCodeAt(0));
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      if (code.value.trim() !== raw) return;
      const text = Array.from(digest.slice(0,10),b => b.toString(16).padStart(2,'0')).join('').toUpperCase();
      output.textContent = 'Impronta · ' + text.match(/.{4}/g).join(' ');
    } catch { output.textContent = 'Confronta il codice completo prima di continuare.'; }
  }
  code.addEventListener('input',fingerprint);
  if (match) {
    history.replaceState(null,'',location.pathname + location.search);
    code.value = match[1];
    void fingerprint();
  }
})();
