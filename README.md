# Histeon SEO

Applicazione desktop per passare da un indirizzo al problema SEO e alla pagina che lo causa. Lavora con i siti pubblici di qualsiasi CMS. Il plugin WordPress permette di proporre una modifica, controllarla nel pannello del sito e, se serve, annullarla.

Fa parte della suite [Histeon](https://github.com/Seventhose/histeon) con [Histeon Publish](https://github.com/Seventhose/histeon-publish). La versione desktop 0.5.0 è una prova per Linux x86_64. I sorgenti includono sia il desktop sia il connettore MCP e il plugin WordPress. Puoi usare l’app senza installare gli altri prodotti della suite.

![La schermata di Histeon SEO con gli interventi in ordine di priorità e la copertura del sito di esempio](docs/rapporto.png)

## Primo avvio

Servono Git, Node.js 22.13 o successivo, npm e un ambiente grafico Linux compatibile con Electron.

```sh
git clone https://github.com/Seventhose/histeon-seo.git
cd histeon-seo
npm ci
npm test
npm run electron
npm start
```

Il comando `npm run electron` prepara il runtime della versione bloccata. Usa la cache locale se disponibile. Le scansioni e i rapporti funzionano anche senza account, modello o plugin.

1. Apri **Sito di prova**. Il rapporto di `officina.test` è sintetico e funziona offline.
2. Scegli **Ripara i collegamenti interrotti** e individua la pagina che contiene il link.
3. In **Scansioni** premi **Prova il confronto**. Il programma simula tre correzioni e conserva il rapporto originale. Puoi provare i filtri e il CSV senza collegare un sito o un modello.
4. Per analizzare un tuo sito premi **Ctrl L**, incolla la home e scegli **Analizza sito**. Per controllare una sezione parti dal suo URL. Se trovi un indirizzo in **I tuoi siti**, puoi selezionarlo direttamente.

La barra mostra gli URL esaminati tra quelli trovati finora. Il totale può aumentare durante la lettura. Puoi mettere in pausa, chiudere la finestra e riprendere in seguito. I rapporti restano sul PC. Il motore segue link interni, sitemap e inventario pubblico di WordPress, rispetta robots.txt e legge l’HTML restituito dal server. Le pagine create interamente da JavaScript e lo stato di indicizzazione su Google richiedono altre verifiche.

## Da una scansione alla successiva

- In **Pagine**, scegli la distanza in clic dall’URL di partenza. Apri una pagina per risalire al link che la rende raggiungibile. **Senza percorso** indica che i link raccolti non bastano a ricostruire il tragitto.
- In **Scansioni** scegli **Rapporto aperto** e **Confronta con**. Cerca un URL o una parola nei testi prima e dopo, seleziona un campo ed esporta le variazioni. Dall’ultimo rapporto puoi anche recuperare un titolo o una descrizione come proposta per WordPress.
- Se il programma si chiude all’improvviso, al riavvio controlla il punto di recupero disponibile e premi **Riprendi**. [Come funziona il salvataggio](LEGGIMI.md#sospendi-e-riprendi).

![Le variazioni dell’esempio locale con i valori prima e dopo le correzioni](docs/confronto.png)

## Plugin WordPress

Servono PHP CLI, `zip`, `unzip` e `sha256sum` per costruirlo. Se ti interessa solo il plugin, puoi eseguire questo comando dopo il clone con Node.js, anche senza scaricare Electron o installare i pacchetti npm.

```sh
npm run plugin
```

Alla fine il comando stampa il percorso dello ZIP in `dist/`. Carica quello ZIP in una copia di prova di WordPress 6.5 o successivo con PHP 8.1 o successivo, Sodium e HTTPS. Nell’app apri un rapporto del sito, premi **WordPress** e confronta l’impronta con quella in **Strumenti → Histeon SEO**. Le proposte richiedono conferma amministrativa. Il pulsante **Verifica sul sito** controlla l’HTML ricevuto da un visitatore.

In **Strumenti → Histeon SEO → Gestore SEO** puoi lasciare il riconoscimento automatico oppure scegliere **Slim SEO**, **Rank Math**, **Yoast SEO** o **Histeon SEO autonomo**. Con **Pagine → Histeon SEO** puoi confrontare e applicare titolo e descrizione anche senza collegare la suite. I dati dei blocchi Etch e Histeon restano invariati. [Guida alla scelta e al ripristino](LEGGIMI.md#scegli-il-gestore-seo).

## Collegamenti facoltativi

- **Assistenti**. La [guida al connettore](CONNETTORE.md) descrive i percorsi per Claude, ChatGPT, Antigravity, Gemini, MiniMax e altri client. Il server MCP comunica sullo stesso PC tramite stdio. Controlla ogni richiesta prima di condividerla.
- **Qwen3 8B**. Per usare il modello locale indica in `HSEO_QWEN` il percorso assoluto del modello GGUF Q4_K_M e in `HSEO_LLAMA` quello di `llama-completion`. Entrambi sono facoltativi e vanno predisposti separatamente. Usa solo eseguibili attendibili.
- **MainWP**. L’app può leggere il catalogo locale di MainWP Linux sotto `$XDG_DATA_HOME/mainwp-linux`, di norma `~/.local/share/mainwp-linux`. Per il pannello aperto usa il socket locale e `/usr/bin/mariadb`. Se il client è altrove imposta `HSEO_MARIADB` al percorso assoluto del binario `mariadb`. In assenza del pannello cerca una copia locale o il catalogo SQLite e indica la provenienza dei dati.

## Preparare una AppImage

Dopo il primo avvio, imposta `HSEO_APPIMAGE_TOOL` e `HSEO_APPIMAGE_RUNTIME` ai percorsi assoluti di appimagetool e del runtime AppImage per x86_64 già disponibili sul computer. Esegui `npm run pacchetto`. La cartella di uscita contiene l’AppImage di prova, il connettore da tenere accanto all’app e il file SHA-256. Puoi controllarli da quella cartella con `sha256sum -c *.sha256`.

## Prove

- `npm test` controlla il motore e i servizi con dati sintetici. Le prove HTTP usano il computer locale.
- `npm run test:desktop`, `npm run test:diretta`, `npm run test:volume` e `npm run test:storico` richiedono anche Xvfb e xauth. Aprono Electron con archivi isolati. Per provare il pacchetto indica il percorso in `HSEO_APPIMAGE`.
- `npm run test:mcp` richiede Python 3 con l’SDK MCP Python. Per le misure locali usa `node test/prestazioni.mjs` e `node --expose-gc test/confronti.mjs --esteso`. La prova estesa confronta i due formati dello stesso risultato per 20.000 pagine modificate. Con `HSEO_MISURE=1 npm run test:volume` misuri anche apertura e cinque riaperture in Electron.
- `node test/integrazione.mjs --ponte` richiede una copia di WordPress senza dati reali in `HSEO_WP_CORE` e la cartella degli strumenti in `HSEO_RUNTIME_DIR`, con PHP statico `php-<versione>-static` e MariaDB `mariadb-<versione>-x86_64`. Il banco di prova crea un database temporaneo. Per usare uno ZIP estratto imposta `HSEO_PLUGIN_CARTELLA` alla sua sottocartella `histeon-seo`.
- Per controllare una pagina prima e dopo la conferma e il ripristino usa `node test/integrazione.mjs --gestore=histeon` con gli stessi requisiti e Bubblewrap. Per il plugin reale sostituisci `histeon` con `slim`, `rank` o `yoast` e indica la cartella della relativa estensione in `HSEO_SLIMSEO`, `HSEO_RANKMATH` o `HSEO_YOAST`. Per caricare un builder aggiungi `--builder=etch` con `HSEO_ETCH` oppure `--builder=xb` con `HSEO_XB` ed eventualmente `HSEO_XB_BLANK`. Le copie locali vengono montate in sola lettura in uno spazio isolato dalla rete. Usa solo cartelle con il codice del singolo plugin o tema.

Vedi anche la [guida d’uso](LEGGIMI.md), le [indicazioni di sicurezza](SECURITY.md) e la [provenienza dei componenti](PROVENIENZA.md).

## Licenza

Histeon SEO è distribuito con [GNU GPL versione 3 o successiva](LICENSE). I componenti di terzi conservano le proprie licenze.
