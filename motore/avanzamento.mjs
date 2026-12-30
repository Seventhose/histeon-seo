import { cleanUrl, inScope } from './indirizzi.mjs';

const fields = new Map([
  ['html','html'], ['http-error','errors'], ['error','errors'],
  ['redirect','redirects'], ['blocked','blocked'], ['resource','resources']
]);
const groups = [...new Set(fields.values())];
const visible = 6;
const reduced = ({url,kind,status}) => ({url,kind,status});

// L’ordine di acquisizione è stabile. Anche con tre letture simultanee si
// considerano soltanto i record completi, già inseriti nella lista.
export function track(pages) {
  const totals = {discovered:0,html:0,redirects:0,errors:0,blocked:0,resources:0};
  return () => {
    while (totals.discovered < pages.length) {
      const field = fields.get(pages[totals.discovered].kind);
      if (!field) throw new Error('Pagina ancora in elaborazione.');
      totals[field]++;
      totals.discovered++;
    }
    return {totals:{...totals},recent:pages.slice(-visible).reverse().map(reduced)};
  };
}

// Una pausa salvata da una versione precedente può non avere l’anteprima.
// Se mancano dati, la ripresa integrale conserva i propri controlli.
export function preview(value,done,site) {
  if (!value) return null;
  const {totals,recent} = value;
  if (totals?.discovered !== done || !Array.isArray(recent) || recent.length !== Math.min(done,visible) ||
      groups.some(k => !Number.isInteger(totals[k]) || totals[k] < 0 || totals[k] > done) ||
      groups.reduce((sum,k) => sum + totals[k],0) !== done) return null;
  const start = new URL(site);
  const items = [];
  for (const page of recent) {
    const url = cleanUrl(page?.url,start);
    if (!url || url.href !== page.url || !(url.href === site || inScope(url,start)) || !fields.has(page.kind) ||
        (page.status !== null && (!Number.isInteger(page.status) || page.status < 100 || page.status > 599))) return null;
    items.push(reduced(page));
  }
  return {totals:{discovered:done,...Object.fromEntries(groups.map(k => [k,totals[k]]))},recent:items};
}
