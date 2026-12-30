import { createHash } from 'node:crypto';
import { cleanUrl } from './indirizzi.mjs';
import { parse } from './librerie.mjs';

function attribute(node, name) {
  return node.attrs?.find(attr => attr.name === name)?.value;
}

function tokens(text) {
  return (text ?? '').toLowerCase().split(/[\s,]+/);
}

function compact(value, limit = 500) {
  return (value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function content(node) {
  const values = [];
  const stack = [node];
  while (stack.length) {
    const current = stack.pop();
    if (['template', 'script', 'style', 'noscript', 'svg'].includes(current.tagName)) continue;
    if (current.nodeName === '#text') values.push(current.value);
    const children = current.childNodes ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return values.join(' ').replace(/\s+/g, ' ').trim();
}

function googleRobots(value) {
  const accepted = [];
  let active = true;
  for (let directive of String(value ?? '').toLowerCase().split(',')) {
    const match = directive.trim().match(/^([a-z0-9_-]+)\s*:\s*(.*)$/);
    if (match && !['max-snippet','max-video-preview','max-image-preview','unavailable_after'].includes(match[1])) {
      active = match[1] === 'googlebot';
      directive = match[2];
    }
    if (active) accepted.push(...tokens(directive));
  }
  return accepted;
}

function decode(bytes, type) {
  const charset = type.match(/charset\s*=\s*['"]?([-\w]+)/i)?.[1] ??
    bytes.toString('latin1', 0, 1024).match(/<meta[^>]+charset\s*=\s*['"]?([-\w]+)/i)?.[1] ?? 'utf-8';
  try { return new TextDecoder(charset).decode(bytes); }
  catch { return bytes.toString('utf8'); }
}

export function readDocument(bytes, url, headers) {
  const root = parse(decode(bytes, String(headers['content-type'] ?? '')));
  const stack = [root];
  const titles = [];
  const descriptions = [];
  const canonicalLinks = [];
  const headings = [];
  const headerRobots = googleRobots(headers['x-robots-tag']);
  const robots = [];
  const links = new Map();
  const missing = [];
  let base;
  let lang = '';
  let body;
  let main;
  let images = 0;
  let missingAlt = 0;
  let invalidJson = 0;
  let scripts = false;
  let wp = false;
  let rest = '';
  let plugin = '';
  let tooManyLinks = false;

  while (stack.length) {
    const node = stack.pop();
    const tag = node.tagName;
    const attr = name => attribute(node, name);
    if (tag === 'html') lang = compact(attr('lang'), 35);
    if (tag === 'body') body = node;
    if (tag === 'main') main ??= node;
    if (tag === 'base' && !base && attr('href')) base = cleanUrl(attr('href'), url);
    if (tag === 'title' && node.namespaceURI === 'http://www.w3.org/1999/xhtml') titles.push(compact(content(node)));
    if (tag === 'meta') {
      const name = attr('name')?.toLowerCase().trim();
      const value = attr('content') ?? '';
      if (name === 'description') descriptions.push(compact(value, 800));
      if (['robots','googlebot'].includes(name)) robots.push(...tokens(value));
      if (name === 'generator' && /wordpress/i.test(value)) wp = true;
    }
    if (tag === 'link' && tokens(attr('rel')).includes('canonical')) canonicalLinks.push(attr('href') ?? '');
    if (tag === 'link' && tokens(attr('rel')).includes('https://api.w.org/')) {
      wp = true;
      try {
        const api = new URL(attr('href'), url);
        if (api.origin === url.origin && !api.username && !api.password && !api.hash &&
            (api.pathname.endsWith('/wp-json/') && !api.search || api.search === '?rest_route=/')) {
          rest = api.href;
        }
      } catch { /* Il collegamento incompleto non si usa come destinazione. */ }
    }
    if (tag === 'a' || tag === 'area') {
      const href = attr('href');
      if (href && href.length <= 2048 && !links.has(href)) {
        if (links.size < 10000) links.set(href,compact(attr('aria-label') || content(node) || attr('alt') || attr('title'),120));
        else tooManyLinks = true;
      }
    }
    if (tag === 'img') {
      images++;
      if (attr('alt') === undefined) {
        missingAlt++;
        const image = cleanUrl(attr('src'), url);
        if (image && missing.length < 4) missing.push(image.pathname.slice(0, 180));
      }
    }
    if (tag === 'script' && (attr('src') || attr('type') === 'module')) scripts = true;
    if (/^h[1-6]$/.test(tag ?? '')) headings.push({level:Number(tag.slice(1)), text:compact(content(node), 220)});
    if (tag === 'script' && attr('type')?.toLowerCase() === 'application/ld+json') {
      try { JSON.parse(node.childNodes?.[0]?.value ?? ''); }
      catch { invalidJson++; }
    }
    if (node.nodeName === '#comment') {
      if (/rank math/i.test(node.data)) plugin = 'Rank Math';
      else if (/yoast seo/i.test(node.data)) plugin = 'Yoast SEO';
    }
    if (/\/wp-(?:content|includes)\//i.test(attr('src') ?? attr('href') ?? '')) wp = true;
    const children = node.childNodes ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }

  const canonicals = canonicalLinks.map(href => cleanUrl(href, base ?? url)?.href ?? '');
  const h1 = headings.filter(item => item.level === 1).map(item => item.text);
  const gap = headings.findIndex((item, index) => index > 0 && item.level > headings[index - 1].level + 1);
  const text = content(main ?? body ?? root).toLowerCase();
  const excludes = list => list.includes('noindex') || list.includes('none');
  const directives = [...headerRobots,...robots];
  const noindexFrom = [excludes(headerRobots) && 'X-Robots-Tag',excludes(robots) && 'meta robots o googlebot'].filter(Boolean);
  const digest = text.length >= 180 ? createHash('sha256').update(text).digest('hex') : '';
  return {
    facts: {
      title:titles[0] ?? '', titleCount:titles.length, description:descriptions[0] ?? '',
      descriptionCount:descriptions.length, canonical:canonicals[0] ?? '', canonicalCount:canonicals.length,
      noindex:noindexFrom.length > 0, noindexFrom,
      nofollow:directives.includes('nofollow') || directives.includes('none'),
      emptyWithScripts:scripts && !text && !links.size,
      h1:h1[0] ?? '', h1Count:h1.length, lang, images, missingAlt, missing, invalidJson, digest,
      headingGap:gap > 0 ? 'H' + headings[gap-1].level + ' → H' + headings[gap].level : '',
      editor:plugin || (wp ? 'WordPress' : '')
    },
    wordpress:wp || Boolean(plugin), rest, base:base ?? url, links, tooManyLinks
  };
}
