// I rapporti registrano le provenienze di ogni pagina. Inverti solo gli
// archi osservati nell’HTML, senza trattare canonical o sitemap come link.
function outgoing(pages,index) {
  const edges = new Array(pages.length);
  for (let target=0;target<pages.length;target++) {
    for (const url of pages[target].sources ?? []) {
      const from = index.get(url);
      if (from !== undefined && pages[from].kind === 'html') (edges[from] ??= []).push(target);
    }
  }
  return edges;
}

function walk(pages,root,index) {
  const edges = outgoing(pages,index);
  const costs = new Int32Array(pages.length).fill(-1);
  const parents = new Int32Array(pages.length).fill(-1);
  const queue = new Int32Array(pages.length);
  let length = 0;
  // Completa i redirect a costo zero prima di esaminare il livello successivo.
  // La prima visita fissa la distanza minima e interrompe eventuali cicli.
  function visit(next,from,depth) {
    while (next !== undefined && costs[next] === -1) {
      costs[next] = depth;
      parents[next] = from;
      queue[length++] = next;
      const page = pages[next];
      if (page.kind !== 'redirect' || !page.location || page.filteredRedirect) break;
      from = next;
      next = index.get(page.location);
    }
  }
  visit(index.get(root),-1,0);
  for (let i=0;i<length;i++) {
    const source = queue[i];
    for (const target of edges[source] ?? []) visit(target,source,costs[source]+1);
  }
  return {costs,parents};
}

export function routes(report) {
  const {pages,site} = report;
  const index = new Map();
  let limited = !!report.partial;
  for (let i=0;i<pages.length;i++) {
    index.set(pages[i].url,i);
    if (pages[i].moreSources) limited = true;
  }
  const {costs,parents} = walk(pages,site,index);
  const counts = [0,0,0,0,0,0];
  for (const cost of costs) counts[cost < 0 ? 5 : Math.min(cost,4)]++;
  function distance(url) {
    const depth = costs[index.get(url)];
    return depth >= 0 ? depth : null;
  }
  function path(url,offset=0,size=pages.length) {
    if (distance(url) === null) return [];
    const result = [];
    for (let i=index.get(url);i !== -1;i=parents[i]) result.push(pages[i].url);
    return result.reverse().slice(offset,offset+size);
  }
  return {counts,limited,distance,path};
}
