import { randomUUID } from 'node:crypto';
import { evaluate } from '../motore/controlli.mjs';

export const site = 'https://stamperia.test/';
export const path = '/catalogo/20000/';
export function sample(previous = false) {
  const count = 20000;
  const pages = Array.from({length:count},(_,i) => {
    const last = i === count-1;
    const url = i ? site+'catalogo/'+(i+1)+'/' : site;
    return {
      url,status:200,kind:'html',home:!i,via:i ? 'link' : 'start',inMap:false,
      sources:i ? [site] : [],labels:last ? ['Tavole dell’incisore'] : [],
      title:last ? 'Tipografia di città' : 'Catalogo '+(i+1),titleCount:1,
      description:last && previous ? 'Edizione riveduta.' : '',descriptionCount:last && previous ? 1 : 0,
      h1:'',h1Count:0,images:1,missingAlt:1,missing:['/prova.jpg'],noindex:false,
      headingGap:'H2 → H4',lang:last && !previous ? 'it' : '',canonical:'',canonicalCount:0
    };
  });
  const issues = evaluate(pages,site,false);
  const totals = {discovered:count,html:count,redirects:0,errors:0,blocked:0,resources:0,noindex:0,inMap:0,
    inWordPress:0,issues:issues.length,affected:count,high:0};
  return {id:randomUUID(),site,finished:previous ? '2026-12-01T10:00:00Z' : '2026-12-04T10:00:00Z',
    duration:9000000,limit:count,totals,pages,issues,outside:0,filtered:0,partial:false,pending:0,
    notices:[],robots:[],maps:[],advice:{status:'off'}};
}
