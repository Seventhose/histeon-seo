// Histeon Publish 1.55.2, packages/core/src/crawler.ts, GPL-3.0-or-later.
// Adattato per Histeon SEO in JavaScript il 30 dicembre 2026. Vedi PROVENIENZA.md.
import { gunzipSync } from "node:zlib";
const MAX_SITEMAP_BYTES = 20 * 1024 * 1024;
function cleanXml(value) {
  return value.replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").trim();
}
export function sitemapLocs(bytes, url) {
  let input = bytes;
  if (url.pathname.endsWith(".gz")) {
    try {
      input = gunzipSync(bytes, { maxOutputLength: MAX_SITEMAP_BYTES });
    } catch {
      return [];
    }
  }
  const xml = input.toString("utf8");
  return [...xml.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc>/giu)].map((match) => cleanXml(match[1] ?? "")).filter(Boolean);
}
