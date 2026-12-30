# Provenienza dei componenti

I sorgenti dell’applicazione, del plugin e del connettore sono distribuiti con licenza GPL-3.0-or-later. Il progetto usa le parti comuni della suite elencate qui sotto.

## Componenti inclusi nei sorgenti

- [Histeon 0.12.2](https://github.com/Seventhose/histeon/releases/tag/v0.12.2) fornisce i fogli `variabili.css` e `telaio.css` e i caratteri di `plugin/assets/admin/`, copiati in `suite/carta/`. L’archivio sorgente verificato ha impronta SHA-256 `8f27a368cc3529e69f305bdf9808b1f7d196c4ea23d7614205d980d600088121`.
- [Histeon Publish 1.55.2](https://github.com/Seventhose/histeon-publish/releases/tag/v1.55.2) fornisce il client HTTP, la gestione degli errori e la lettura della sitemap. In `suite/publish/` si trovano gli adattamenti JavaScript del 30 dicembre 2026 dei file `packages/core/src/crawler-http.ts`, `errors.ts` e delle funzioni `cleanXml` e `sitemapLocs` di `crawler.ts`. I tipi sono stati rimossi con esbuild 0.28.2 per Node 22 e l’importazione di errors usa l’estensione mjs. Impronta SHA-256 dell’archivio sorgente `cde7551916d9a08838249b83a99364a684a35138d42ab7564a6e411fde630d5b`.
- I caratteri [Inter](suite/carta/caratteri/LICENSE-inter.txt) e [Bricolage Grotesque](suite/carta/caratteri/LICENSE-bricolage-grotesque.txt) sono distribuiti con SIL Open Font License 1.1. Entrambi i pacchetti conservano i testi delle licenze.

## Dipendenze

Le versioni e le impronte delle dipendenze npm sono in [package-lock.json](package-lock.json). Il desktop include Electron, i suoi avvisi per Chromium e le licenze MIT di parse5 ed entities. Per le prove e la preparazione dei pacchetti si usano anche Playwright, axe-core ed esbuild.

I modelli, llama.cpp, WordPress, i plugin SEO di terzi e i builder dei siti di prova non sono distribuiti in questo repository.
