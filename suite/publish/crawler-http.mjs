// Histeon Publish 1.55.2, packages/core/src/crawler-http.ts, GPL-3.0-or-later.
// Adattato per Histeon SEO in JavaScript il 30 dicembre 2026. Vedi PROVENIENZA.md.
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { HistosPublishError, throwIfAborted } from "./errors.mjs";
const MAX_CACHE_BYTES = 256 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 1e4;
export function sameSiteOrigin(left, right) {
  try {
    const first = new URL(left);
    const second = new URL(right);
    if (!["http:", "https:"].includes(first.protocol) || !["http:", "https:"].includes(second.protocol)) return false;
    const firstHost = first.hostname.toLowerCase().replace(/^www\./u, "");
    const secondHost = second.hostname.toLowerCase().replace(/^www\./u, "");
    if (firstHost !== secondHost) return false;
    if (first.port || second.port) return first.port === second.port;
    return true;
  } catch {
    return false;
  }
}
function ipv4Number(address) {
  return address.split(".").reduce((value, segment) => (value << 8 | Number(segment)) >>> 0, 0);
}
function ipv4In(address, subnet, maskBits) {
  const value = ipv4Number(address);
  const network = ipv4Number(subnet);
  const mask = maskBits === 0 ? 0 : 4294967295 << 32 - maskBits >>> 0;
  return (value & mask) === (network & mask);
}
function isPrivateIpv4(address) {
  return [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4]
  ].some(([network, bits]) => ipv4In(address, String(network), Number(bits)));
}
function normalizeIpLiteral(host) {
  return host.replace(/^\[|\]$/gu, "").toLowerCase();
}
function isLoopbackHost(host) {
  const value = normalizeIpLiteral(host);
  return value === "localhost" || value.endsWith(".localhost") || value === "::1" || isIP(value) === 4 && ipv4In(value, "127.0.0.0", 8);
}
function ipv6Groups(address) {
  let value = address.split("%")[0] ?? address;
  if (isIP(value) !== 6) return null;
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/u.exec(value);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number);
    value = `${value.slice(0, dotted.index)}${(a << 8 | b).toString(16)}:${(c << 8 | d).toString(16)}`;
  }
  const [head = "", tail] = value.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right].map((group) => Number.parseInt(group, 16));
  return groups.length === 8 ? groups : null;
}
function ipv4FromGroups(high, low) {
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}
export function isPrivateAddress(address) {
  const normalized = normalizeIpLiteral(address);
  if (isIP(normalized) === 4) return isPrivateIpv4(normalized);
  const g = ipv6Groups(normalized);
  if (!g) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0 || g5 === 65535)) return true;
  if (g0 === 100 && g1 === 65435 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return isPrivateIpv4(ipv4FromGroups(g6, g7));
  if (g0 === 100 && g1 === 65435 && g2 === 1) return true;
  if (g0 === 8194) return isPrivateIpv4(ipv4FromGroups(g1, g2));
  if (g0 === 8193 && (g1 === 0 || g1 === 3512)) return true;
  if (g0 === 256 && g1 === 0 && g2 === 0 && g3 === 0) return true;
  return (g0 & 65024) === 64512 || (g0 & 65472) === 65152 || (g0 & 65472) === 65216 || (g0 & 65280) === 65280;
}
export function isLocalNetworkAddress(address) {
  const normalized = normalizeIpLiteral(address);
  if (isIP(normalized) === 4) {
    return [["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16]].some(([network, bits]) => ipv4In(normalized, String(network), Number(bits)));
  }
  if (isIP(normalized) === 6) {
    const groups = ipv6Groups(normalized);
    if (!groups) return false;
    const first = groups[0] ?? 0;
    return normalized === "::1" || (first & 65024) === 64512 || (first & 65472) === 65152;
  }
  return false;
}
function isPrivateOriginAddress(address) {
  const normalized = normalizeIpLiteral(address);
  if (isLoopbackHost(normalized)) return true;
  if (isIP(normalized) === 4) {
    return ipv4In(normalized, "10.0.0.0", 8) || ipv4In(normalized, "172.16.0.0", 12) || ipv4In(normalized, "192.168.0.0", 16);
  }
  if (isIP(normalized) === 6) {
    const first = Number.parseInt((normalized.split(":")[0] ?? "0") || "0", 16);
    return (first & 65024) === 64512;
  }
  return false;
}
export function isPrivateOriginHost(hostname) {
  const host = normalizeIpLiteral(hostname).toLowerCase().replace(/\.$/u, "");
  if (isLoopbackHost(host)) return true;
  if (isIP(host) > 0) return isPrivateOriginAddress(host);
  return host.endsWith(".local") || host.endsWith(".localhost");
}
function responseHeader(value) {
  return Array.isArray(value) ? value[0] : value;
}
function cacheKey(value) {
  const normalized = new URL(value);
  const search = normalized.search;
  normalized.hash = "";
  normalized.search = "";
  return `${normalized.href}\0${createHash("sha256").update(search).digest("hex")}`;
}
function safeCacheEntry(value) {
  if (value === null || typeof value !== "object") return false;
  const entry = value;
  return typeof entry.status === "number" && typeof entry.bodyFile === "string" && /^[a-f0-9]{64}\.body$/u.test(entry.bodyFile) && typeof entry.lastFetched === "string";
}
function abortError(signal) {
  return signal?.aborted ? new HistosPublishError("Operazione annullata.", "cancelled", 6) : new HistosPublishError("Richiesta HTTP interrotta.", "crawl-network", 5);
}
export function underExternalAsset(url, allowed) {
  if (url.origin !== allowed.origin) return false;
  if (allowed.pathname === "/") return true;
  const prefix = allowed.pathname.endsWith("/") ? allowed.pathname : `${allowed.pathname}/`;
  return url.pathname === allowed.pathname || url.pathname.startsWith(prefix);
}
export class SafeHttpClient {
  constructor(options) {
    this.options = options;
    this.origin = new URL(options.origin);
    this.allowedExternal = (options.externalAssets ?? []).flatMap((value) => {
      try {
        return [new URL(value)];
      } catch {
        return [];
      }
    });
  }
  options;
  counters = { hit: 0, miss: 0, notModified: 0 };
  origin;
  allowedExternal;
  cache = {};
  lastRequestByHost = /* @__PURE__ */ new Map();
  persistQueue = Promise.resolve();
  initialization;
  externalAllowed(url) {
    return this.allowedExternal.some((allowed) => underExternalAsset(url, allowed));
  }
  isAllowedOrigin(url) {
    return (this.options.strictOrigin ? url.origin === this.origin.origin : sameSiteOrigin(url, this.origin)) || this.externalAllowed(url);
  }
  async resolvePinned(hostname, isOriginRequest) {
    const host = normalizeIpLiteral(hostname);
    const privateOrigin = this.options.privateOrigin === true && isOriginRequest && host === normalizeIpLiteral(this.origin.hostname);
    const loopbackSource = isLoopbackHost(this.origin.hostname);
    if (isIP(host) > 0) {
      if (this.options.publicOnly && isPrivateAddress(host)) {
        throw new HistosPublishError("Il controllo pubblico \xE8 limitato a indirizzi Internet e blocca le reti private.", "crawl-private-network", 2);
      }
      if (privateOrigin && !isPrivateOriginAddress(host)) {
        throw new HistosPublishError("L\u2019origine privata deve risolvere solo a indirizzi privati o loopback.", "crawl-private-network", 2);
      }
      if (isPrivateAddress(host) && !(loopbackSource && isLoopbackHost(host))) {
        if (!privateOrigin) throw new HistosPublishError("La sorgente risolve a un indirizzo di rete privata e viene bloccata.", "crawl-private-network", 2);
      }
      return [{ address: host, family: isIP(host) }];
    }
    let addresses;
    try {
      addresses = await dnsLookup(host, { all: true, verbatim: true });
    } catch {
      throw new HistosPublishError("Il nome host non pu\xF2 essere risolto.", "crawl-dns-failed", 5);
    }
    if (addresses.length === 0) throw new HistosPublishError("Il nome host non restituisce indirizzi.", "crawl-dns-failed", 5);
    if (this.options.publicOnly && addresses.some((item) => isPrivateAddress(item.address))) {
      throw new HistosPublishError("Il controllo pubblico \xE8 limitato a indirizzi Internet e blocca le reti private.", "crawl-private-network", 2);
    }
    if (privateOrigin) {
      if (!addresses.every((item) => isPrivateOriginAddress(item.address))) {
        throw new HistosPublishError("L\u2019origine privata deve risolvere solo a indirizzi privati o loopback.", "crawl-private-network", 2);
      }
      return addresses;
    }
    const allLoopback = addresses.every((item) => isLoopbackHost(item.address));
    if (addresses.some((item) => isPrivateAddress(item.address)) && !(loopbackSource && allLoopback && isLoopbackHost(host))) {
      throw new HistosPublishError("Il nome host risolve a una rete privata; il crawling viene bloccato.", "crawl-private-network", 2);
    }
    return addresses;
  }
  initialize() {
    if (!this.initialization) {
      this.initialization = (async () => {
        const directory = this.options.cacheDirectory;
        if (!directory) return;
        await mkdir(path.join(directory, "objects"), { recursive: true, mode: 448 });
        try {
          const parsed = JSON.parse(await readFile(path.join(directory, "index.json"), "utf8"));
          if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
            for (const [key, value] of Object.entries(parsed)) if (safeCacheEntry(value)) this.cache[key] = value;
          }
        } catch {
        }
      })();
    }
    return this.initialization;
  }
  async waitForHost(hostname) {
    const delay = this.options.delayMs;
    const now = Date.now();
    const scheduled = Math.max(now, this.lastRequestByHost.get(hostname) ?? 0);
    this.lastRequestByHost.set(hostname, scheduled + delay);
    const wait = scheduled - now;
    if (wait > 0) {
      await new Promise((resolve, reject) => {
        let timer;
        const onAbort = () => {
          clearTimeout(timer);
          this.options.signal?.removeEventListener("abort", onAbort);
          reject(abortError(this.options.signal));
        };
        const done = () => {
          this.options.signal?.removeEventListener("abort", onAbort);
          resolve();
        };
        timer = setTimeout(done, wait);
        this.options.signal?.addEventListener("abort", onAbort, { once: true });
        if (this.options.signal?.aborted) onAbort();
      });
    }
    throwIfAborted(this.options.signal);
  }
  async request(url, headers, maxBytes, pinned, method = "GET", body, readBody = true) {
    const transport = url.protocol === "https:" ? https : http;
    const hostname = normalizeIpLiteral(url.hostname);
    const lookup = (_lookupHost, lookupOptions, callback) => {
      if (lookupOptions.all) callback(null, pinned);
      else {
        const address = pinned[0];
        if (!address) callback(Object.assign(new Error("No pinned DNS address"), { code: "ENOTFOUND" }), "", 0);
        else callback(null, address.address, address.family);
      }
    };
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      let settled = false;
      const request = transport.request(url, {
        method,
        headers,
        lookup,
        agent: false,
        servername: isIP(hostname) ? void 0 : hostname
      }, (response) => {
        if (!readBody) {
          response.once("error", () => void 0);
          settled = true;
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.alloc(0) });
          response.destroy();
          return;
        }
        response.on("data", (chunk) => {
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += bytes.byteLength;
          if (size > maxBytes) {
            request.destroy(new HistosPublishError("La risposta supera il limite di dimensione consentito.", "crawl-response-too-large", 2));
            return;
          }
          chunks.push(bytes);
        });
        response.once("end", () => {
          if (settled) return;
          settled = true;
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) });
        });
        response.once("error", (error) => {
          if (settled) return;
          settled = true;
          reject(error);
        });
      });
      const requestTimer = setTimeout(() => request.destroy(new HistosPublishError("La richiesta ha superato il tempo massimo.", "crawl-timeout", 5)), this.options.timeoutMs);
      const onAbort = () => {
        request.destroy(abortError(this.options.signal));
      };
      this.options.signal?.addEventListener("abort", onAbort, { once: true });
      request.setTimeout(this.options.timeoutMs, () => request.destroy(new HistosPublishError("La richiesta ha superato il tempo massimo.", "crawl-timeout", 5)));
      request.once("error", (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      });
      request.once("close", () => {
        clearTimeout(requestTimer);
        this.options.signal?.removeEventListener("abort", onAbort);
      });
      request.end(body);
    });
  }
  async saveCache(key, response) {
    const directory = this.options.cacheDirectory;
    if (!directory || response.status < 200 || response.status >= 300) return;
    const digest = createHash("sha256").update(key).digest("hex");
    const bodyFile = `${digest}.body`;
    const objectPath = path.join(directory, "objects", bodyFile);
    const contentType = responseHeader(response.headers["content-type"]);
    const etag = responseHeader(response.headers.etag);
    const lastModified = responseHeader(response.headers["last-modified"]);
    const entry = {
      status: response.status,
      ...contentType === void 0 ? {} : { contentType },
      ...etag === void 0 ? {} : { etag },
      ...lastModified === void 0 ? {} : { lastModified },
      bodyFile,
      lastFetched: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.persistQueue = this.persistQueue.catch(() => void 0).then(async () => {
      const temporaryBody = `${objectPath}.${process.pid}.${randomUUID()}.tmp`;
      await writeFile(temporaryBody, response.body, { mode: 384 });
      await rename(temporaryBody, objectPath);
      this.cache[key] = entry;
      await this.pruneCache(directory);
      const indexPath = path.join(directory, "index.json");
      const temporaryIndex = `${indexPath}.${process.pid}.${randomUUID()}.tmp`;
      await writeFile(temporaryIndex, `${JSON.stringify(this.cache)}
`, { mode: 384 });
      await rename(temporaryIndex, indexPath);
    });
    await this.persistQueue;
  }
  assertNoForbiddenValue(body) {
    if ((this.options.forbiddenValues ?? []).some((value) => value.length > 0 && body.includes(Buffer.from(value, "utf8")))) {
      throw new HistosPublishError("La risposta contiene un dato riservato dell\u2019agente.", "crawl-sensitive-content", 2);
    }
  }
  async pruneCache(directory) {
    const entries = [];
    let totalBytes = 0;
    for (const [key, entry] of Object.entries(this.cache)) {
      try {
        const info = await stat(path.join(directory, "objects", entry.bodyFile));
        if (!info.isFile()) throw new Error("Cache entry is not a regular file");
        entries.push({ key, bodyFile: entry.bodyFile, size: info.size, fetched: Date.parse(entry.lastFetched) || 0 });
        totalBytes += info.size;
      } catch {
        delete this.cache[key];
      }
    }
    entries.sort((left, right) => left.fetched - right.fetched);
    while (entries.length > MAX_CACHE_ENTRIES || totalBytes > MAX_CACHE_BYTES) {
      const oldest = entries.shift();
      if (!oldest) break;
      delete this.cache[oldest.key];
      totalBytes -= oldest.size;
      await unlink(path.join(directory, "objects", oldest.bodyFile)).catch(() => void 0);
    }
  }
  async get(input, options = {}) {
    await this.initialize();
    throwIfAborted(this.options.signal);
    const url = new URL(input);
    url.hash = "";
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new HistosPublishError("Il crawler accetta solo HTTP e HTTPS.", "crawl-url-invalid", 2);
    if (url.username || url.password) throw new HistosPublishError("Le credenziali non possono essere inserite nell\u2019URL.", "crawl-url-invalid", 2);
    if (!this.isAllowedOrigin(url)) throw new HistosPublishError("La richiesta esce dall\u2019origine o dall\u2019elenco degli asset autorizzati.", "crawl-cross-origin", 2);
    const pinned = await this.resolvePinned(url.hostname, url.origin === this.origin.origin);
    await this.waitForHost(url.hostname);
    const user = url.origin === this.origin.origin ? this.options.credentials?.basicUser ?? process.env.HISTOS_WP_BASIC_USER : void 0;
    const password = url.origin === this.origin.origin ? this.options.credentials?.basicPassword ?? process.env.HISTOS_WP_BASIC_PASSWORD : void 0;
    const cookie = url.origin === this.origin.origin ? this.options.credentials?.cookie ?? process.env.HISTOS_WP_COOKIE : void 0;
    const authParts = [user && password ? `${user}\0${password}` : "", cookie ?? ""].filter(Boolean);
    const authScope = authParts.length === 0 ? "anon" : createHash("sha256").update(authParts.join("\0")).digest("hex");
    const key = `${cacheKey(url)}\0${authScope}`;
    const previous = options.bypassCache ? void 0 : this.cache[key];
    const requestHeaders = {
      "User-Agent": this.options.userAgent,
      Accept: "text/html,application/xhtml+xml,application/xml,text/xml,text/css,application/json,image/avif,image/webp,image/png,image/*,*/*;q=0.5",
      "Accept-Encoding": "identity",
      ...previous?.etag ? { "If-None-Match": previous.etag } : {},
      ...previous?.lastModified ? { "If-Modified-Since": previous.lastModified } : {},
      ...options.bypassCache ? { "Cache-Control": "no-cache", Pragma: "no-cache" } : {},
      ...url.origin === this.origin.origin ? this.options.originHeaders : {},
      ...options.headers
    };
    if (user && password && (url.protocol === "https:" || isLoopbackHost(url.hostname))) {
      requestHeaders.Authorization = `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
    }
    if (cookie && (url.protocol === "https:" || isLoopbackHost(url.hostname))) requestHeaders.Cookie = cookie;
    let response;
    try {
      response = await this.request(url, requestHeaders, options.maxBytes ?? 25 * 1024 * 1024, pinned);
    } catch (error) {
      if (this.options.signal?.aborted) throw abortError(this.options.signal);
      throw error instanceof HistosPublishError ? error : new HistosPublishError("La richiesta al sito non \xE8 riuscita.", "crawl-network", 5);
    }
    if (response.status === 304 && previous && this.options.cacheDirectory) {
      try {
        const body = await readFile(path.join(this.options.cacheDirectory, "objects", previous.bodyFile));
        this.assertNoForbiddenValue(body);
        this.counters.hit += 1;
        this.counters.notModified += 1;
        return {
          url: url.href,
          status: previous.status,
          headers: { ...response.headers, "content-type": previous.contentType, etag: previous.etag, "last-modified": previous.lastModified },
          body,
          fromCache: true,
          notModified: true
        };
      } catch {
      }
    }
    if (response.status === 304) {
      const unconditionalHeaders = { ...requestHeaders };
      delete unconditionalHeaders["If-None-Match"];
      delete unconditionalHeaders["If-Modified-Since"];
      await this.waitForHost(url.hostname);
      response = await this.request(url, unconditionalHeaders, options.maxBytes ?? 25 * 1024 * 1024, pinned);
    }
    this.assertNoForbiddenValue(response.body);
    this.counters.miss += 1;
    if (!options.bypassCache && response.status >= 200 && response.status < 300) await this.saveCache(key, response);
    return { url: url.href, ...response, fromCache: false, notModified: false };
  }
  /** Checks response headers without downloading the response body. DNS is pinned and origin/private-network rules still apply. */
  async probe(input, options = {}) {
    throwIfAborted(this.options.signal);
    const url = new URL(input);
    url.hash = "";
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new HistosPublishError("Il controllo HTTP accetta solo HTTP e HTTPS.", "crawl-url-invalid", 2);
    if (url.username || url.password) throw new HistosPublishError("Le credenziali non possono essere inserite nell\u2019URL.", "crawl-url-invalid", 2);
    if (!this.isAllowedOrigin(url)) throw new HistosPublishError("La richiesta esce dall\u2019origine autorizzata.", "crawl-cross-origin", 2);
    const pinned = await this.resolvePinned(url.hostname, url.origin === this.origin.origin);
    await this.waitForHost(url.hostname);
    const headers = {
      "User-Agent": this.options.userAgent,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Encoding": "identity",
      "Cache-Control": "no-cache",
      ...options.headers
    };
    try {
      const response = await this.request(url, headers, 0, pinned, "GET", void 0, false);
      return { url: url.href, status: response.status, headers: response.headers };
    } catch (error) {
      if (this.options.signal?.aborted) throw abortError(this.options.signal);
      throw error instanceof HistosPublishError ? error : new HistosPublishError("Il controllo HTTP non \xE8 riuscito.", "crawl-network", 5);
    }
  }
  /** Sends a small JSON POST to the already-authorized origin, with the same DNS pinning and private-network protections as the crawler. */
  async postJson(input, payload, options = {}) {
    await this.initialize();
    throwIfAborted(this.options.signal);
    const url = new URL(input);
    url.hash = "";
    if (url.protocol !== "http:" && url.protocol !== "https:" || url.username || url.password) {
      throw new HistosPublishError("Il controllo remoto richiede un indirizzo HTTP o HTTPS senza credenziali.", "crawl-url-invalid", 2);
    }
    if (!this.isAllowedOrigin(url)) throw new HistosPublishError("La richiesta esce dall\u2019origine autorizzata.", "crawl-cross-origin", 2);
    const body = Buffer.from(JSON.stringify(payload), "utf8");
    const pinned = await this.resolvePinned(url.hostname, url.origin === this.origin.origin);
    await this.waitForHost(url.hostname);
    const headers = {
      "User-Agent": this.options.userAgent,
      Accept: "application/json",
      "Accept-Encoding": "identity",
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": String(body.byteLength),
      ...options.headers
    };
    let response;
    try {
      response = await this.request(url, headers, options.maxBytes ?? 8192, pinned, "POST", body);
    } catch (error) {
      if (this.options.signal?.aborted) throw abortError(this.options.signal);
      throw error instanceof HistosPublishError ? error : new HistosPublishError("La richiesta HTTPS al sito non \xE8 riuscita.", "crawl-network", 5);
    }
    this.assertNoForbiddenValue(response.body);
    return { url: url.href, ...response, fromCache: false, notModified: false };
  }
}
export function headerValue(headers, name) {
  return responseHeader(headers[name.toLowerCase()]);
}
export function isLoopbackUrl(value) {
  try {
    return isLoopbackHost(new URL(value).hostname);
  } catch {
    return false;
  }
}
