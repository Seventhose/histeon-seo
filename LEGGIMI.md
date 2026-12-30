# Histeon SEO

Scegli un sito, avvia la scansione e apri il primo intervento. Per ogni problema trovi le pagine coinvolte, il riscontro tecnico, cosa cambiare e come verificarlo. La versione desktop 0.5.0 è una prova locale per Linux x86_64. È compatibile con il plugin WordPress 0.2.0.

## Primo giro senza toccare i siti

1. Apri **Histeon-SEO-0.5.0-prova-x86_64.AppImage**. Tieni il file **histeon-seo-connector.mjs** nella stessa cartella. Il sito di prova `officina.test` è già pronto. Funziona offline.
2. In **Interventi** scegli **Alta**. Apri **Ripara i collegamenti interrotti** per vedere il vecchio link, la pagina di origine e il testo cliccabile.
3. Premi l’indirizzo per vedere i dettagli in **Pagine**. Da qui puoi cercare per percorso o titolo, filtrare per esito e tornare alla prova.
4. Vai in **Scansioni** e premi **Prova il confronto**. Il secondo rapporto mostra la pagina delle iscrizioni di nuovo raggiungibile, un titolo che distingue il corso base e una descrizione per la stampa a mano. Il primo rapporto resta nello storico. **Analizza sito** su `officina.test` rilegge l’esempio originale.
5. In **Interventi** scegli **Suggerisci priorità** per provare il modello. Puoi usare il rapporto e fermare il calcolo mentre lavora.

Il collegamento WordPress è disponibile nei rapporti di siti veri. Il sito di esempio non ha un pannello amministrativo.

### Se aggiorni l’app

Chiudi la versione precedente. L’app riutilizza lo storico locale. Se hai registrato il connettore in un assistente, mantieni il file indicato nella configurazione o aggiorna il percorso. In **Modelli → Prima configurazione** trovi il comando per il client scelto.

## Scegli un modello

- **Sul PC**. Qwen3 8B ordina le priorità in **Interventi**. Per una bozza apri **Modelli → Descrizione SEO**, scegli **Qwen3 8B · locale** e la pagina `/corsi/stampa/`. Inserisci eventuali indicazioni e premi **Genera bozza in locale**.
- **Con l’assistente che usi già**. Apri **Modelli → Piano di intervento**, scegli il profilo e controlla i dati. Premi **Prepara e copia richiesta** e incollala nella conversazione collegata. In T3 Code puoi registrare il server come `histeon-seo`. Il modello si sceglie in chat.
- **Solo chat**. Se l’assistente non vede gli strumenti, puoi usare la richiesta completa e incollare il JSON della risposta nel pannello. Funziona anche con ChatGPT sul web senza configurare un tunnel.

La [guida al connettore](CONNETTORE.md) spiega come usare Claude, ChatGPT, Antigravity, Gemini, MiniMax e altri client. Una richiesta vale 15 minuti. Controlla le proposte prima di accettarle. I modelli non possono applicare cambiamenti a un sito.

## Analizza un sito

- **Ctrl K** porta alla ricerca nel catalogo di MainWP. Seleziona un sito e premi **Analizza sito**. Se c’è un solo risultato, puoi usare Invio. Il catalogo è di sola lettura. Controlla la fonte e la data in basso prima di usare un elenco salvato in precedenza.
- **Ctrl L** seleziona l’indirizzo. Puoi scrivere direttamente un dominio o un URL, preferibilmente la home HTTPS definitiva. Un percorso iniziale limita la scansione a quella sezione.
- Per un gruppo scegli **Seleziona**, spunta i siti e avvia. Il riepilogo mette in evidenza i siti con più gruppi di problemi ad alta priorità. **Interrompi** conserva i rapporti già conclusi.
- **Attività** mostra l’ultimo rapporto di ogni sito. **Scansioni** confronta ciascun rapporto con il precedente dello stesso sito. Puoi cambiare entrambi i riferimenti. **Esporta CSV** salva i riscontri in un file nuovo.
- In **Opzioni** scegli il limite per sito, l’inventario pubblico di WordPress e il modello locale. Il limite iniziale è 5.000 URL, regolabile da 50 a 20.000. Una scansione incompleta lo segnala nel rapporto.

## Sospendi e riprendi

- In **Risultati provvisori** vedi il sito in corso, gli ultimi sei indirizzi elaborati e il grafico di copertura. Puoi consultare **Ultimo rapporto** o aprire un altro sito dal catalogo. Con **Vedi scansione** torni alla lettura in corso. Solo i rapporti conclusi alimentano lo storico, il CSV e i modelli.
- **Pausa** salva sul PC le pagine elaborate, le fonti e la posizione nell’elenco dei siti. Anche una chiusura normale della finestra salva la coda.
- Dopo i primi URL elaborati, Histeon crea un punto di recupero locale. Lo aggiorna al primo avanzamento utile dopo due minuti o altri 500 URL. In caso di uscita improvvisa puoi perdere il lavoro successivo all’ultimo salvataggio. Se il programma si interrompe prima del primo salvataggio non c’è ancora un punto da cui ripartire.
- Se il salvataggio automatico fallisce, la lettura prosegue e compare un avviso. Prima di chiudere verifica lo spazio su disco e premi **Pausa**.
- **Riprendi** rilegge le regole del sito. Le pagine in attesa di risposta possono essere richieste di nuovo. Se sono cambiate le regole o sono passate 24 ore dall’inizio, Histeon ricomincia il sito corrente e conserva gli altri rapporti. Riaprire l’app lascia il lavoro in pausa.
- **Interrompi** abbandona la parte ancora in corso. Per iniziare un’altra coda termina o interrompi quella in pausa. Il modello locale ha un comando di arresto separato.
- La barra conta gli indirizzi elaborati rispetto agli URL scoperti finora. Il totale può aumentare. Gli indirizzi esclusi da robots.txt hanno un esito nel grafico e restano fuori dalle richieste HTTP. La durata del rapporto esclude il tempo in pausa.

## Trova un riscontro

- In un intervento con più di 12 URL cerca per indirizzo, titolo, testo del rilievo o provenienza. Per esempio, puoi usare il testo del link rotto. Gli accenti e l’ordine delle parole non contano.
- Apri un indirizzo per esaminare la pagina. **Torna all’intervento** riporta alla stessa posizione della ricerca. Nella scheda della pagina gli interventi portano alla prova specifica.
- **Nuovi** elenca le segnalazioni apparse rispetto al riferimento scelto. Il filtro compare per due rapporti completi e quando esistono nuove segnalazioni. In **Pagine** trovi anche **Con nuovi riscontri**.
- In **Scansioni** puoi aprire gli indirizzi presenti nel rapporto e tornare al confronto. Un nuovo titolo in conflitto con un altro o un noindex ancora presente restano da riconfermare.

### Segui un percorso

In **Pagine** combina la ricerca, il filtro per esito e i pulsanti da **0 clic** a **4 o più clic**. Per esempio, scegli **Errori** e **2 clic**. I contatori seguono la ricerca e il filtro per esito. Apri la scheda per vedere un percorso minimo dall’indirizzo iniziale. Premi una tappa per controllarla e **Torna all’elenco** per riprendere la ricerca.

Il punto di partenza vale zero clic. I reindirizzamenti automatici restano visibili e non aggiungono clic. Contano i collegamenti interni trovati nell’HTML. Un URL può risultare **Senza percorso** anche quando è elencato nella sitemap o in WordPress. In una scansione parziale o con provenienze incomplete potrebbe mancare un collegamento più breve.

## Confronta due scansioni

1. Apri **Scansioni**. Seleziona un **Rapporto aperto** e, in **Confronta con**, una scansione precedente dello stesso sito. I numeri distinguono anche le scansioni eseguite nello stesso secondo. Il riferimento scelto vale anche per **Nuovi** e **Pagine → Con variazioni**.
2. In **Variazioni per pagina** cerca un indirizzo o una parola nei valori **Prima** e **Ora**. Puoi isolare risposta HTTP, destinazione di un reindirizzamento, direttive noindex e nofollow, canonical, titolo HTML, descrizione, H1 o lingua.
3. **Esporta variazioni** crea un CSV con le date dei due rapporti e una riga per ciascun campo selezionato. Include tutti i risultati filtrati, anche nelle pagine successive. Scegli un nome libero. **Esporta CSV** in alto continua a esportare tutti i riscontri del rapporto aperto.
4. **Vai ai riscontri** mostra quali segnalazioni sono nuove, risolte o ancora da verificare. La scomparsa di un indirizzo dal rapporto, da sola, non dimostra che la pagina sia stata eliminata.

Il confronto usa gli URL esatti dei due rapporti. **Solo nel riferimento** e **Solo nel rapporto aperto** indicano dove è stato osservato l’indirizzo. Prima di trarre conclusioni controlla i limiti e la copertura di entrambe le letture.

Se il rapporto aperto è il più recente e il valore precedente è un testo semplice e univoco, puoi scegliere **Proponi il titolo precedente** oppure **Proponi la descrizione precedente**. Controlla la bozza, modificala se serve e inviala al plugin. L’applicazione e l’eventuale annullamento si confermano in WordPress.

## Collega il plugin WordPress

Usa prima una copia di prova con un backup ripristinabile. I requisiti del plugin sono WordPress 6.5 o superiore, PHP 8.1 o superiore, Sodium, HTTPS e accesso amministrativo. Per le prove in loopback è ammesso HTTP. La coda usa i blocchi di MySQL o MariaDB.

1. Nel pannello del sito apri **Plugin → Aggiungi plugin → Carica plugin**. Scegli **histeon-seo-prova.zip**, installalo e attivalo solo sul sito scelto.
2. Accedi con il tuo account amministrativo nel browser predefinito. Dall’ultimo rapporto scegli **WordPress → Apri WordPress per collegare**.
3. In **Strumenti → Histeon SEO** controlla il dominio e confronta i cinque gruppi dell’impronta con la finestra della suite. Conferma la corrispondenza e premi **Collega**. Se il passaggio dal login ha perso il codice, riapri il collegamento o incolla solo il codice pubblico.
4. Torna nella suite e scegli **Verifica collegamento**. Se il portachiavi del sistema non è disponibile il collegamento vale per questa sessione. Il pannello lo indica.

Sono ammessi un computer per sito e più siti sullo stesso computer. La suite non richiede la password di WordPress. **Scollega** revoca l’accesso e blocca le proposte del vecchio computer. Le modifiche già applicate restano annullabili dal pannello.

## Scegli il gestore SEO

In **Strumenti → Histeon SEO → Gestore SEO** lascia **Automatico** per usare il solo plugin compatibile attivo. Senza gestori rilevati interviene Histeon SEO. Per vincolare il sito a una destinazione selezionala e scegli **Salva scelta**. La scelta fissa sospende le modifiche quando il gestore cambia. La suite mostra la destinazione e i campi disponibili dopo **Verifica collegamento**.

| Gestore | Dove finiscono le correzioni |
| --- | --- |
| Slim SEO | Nei valori di titolo e descrizione della pagina. Il plugin conserva le altre opzioni, comprese le modifiche successive ai campi social. Controlla che i due campi siano attivi. |
| Rank Math | Nel titolo e nella descrizione SEO della pagina. Completa la configurazione iniziale di Rank Math, anche in modalità gratuita senza account. |
| Yoast SEO | Nei campi della pagina che Yoast usa per il proprio indice. Controlla il risultato con una nuova lettura dopo il salvataggio. |
| Histeon SEO autonomo | In due campi dedicati della pagina. Il tema deve usare il titolo di WordPress e richiamare `wp_head()`. Se disattivi Histeon SEO, il tema torna ai propri valori. |

Se più gestori riconosciuti sono attivi, le correzioni ai metadati restano sospese. La scelta non attiva, disattiva o trasferisce dati di altre estensioni. Per annullare una modifica deve essere ancora disponibile il gestore che l’ha ricevuta.

### Lavora direttamente da WordPress

In **Pagine** o **Articoli** usa **Histeon SEO** sotto il titolo di un contenuto pubblicato. Scrivi il titolo SEO, la descrizione o entrambi e premi **Prepara confronto**. Un campo vuoto viene ignorato. Approva o scarta le singole proposte. Servono i permessi di amministrazione e modifica della pagina. Questa funzione è disponibile anche senza un computer collegato.

In questa vista trovi solo le proposte della pagina aperta. Per tornare alla coda del sito scegli **Tutte le correzioni**. Se un altro redattore ha aggiornato i metadati dopo l’apertura del modulo, controlla il nuovo valore prima di ripreparare il confronto.

Il titolo editoriale, il contenuto e i dati di Etch e Histeon restano invariati. Usa testo semplice, senza variabili del plugin. Controlla che il tema non stampi una seconda descrizione. La suite blocca una proposta autonoma se la scansione ne ha già trovata una esterna. Il ripristino di un link nel contenuto standard si ferma se la pagina nel frattempo è passata a un builder riconosciuto.

## Correggi e verifica

1. Dall’ultimo rapporto scegli **Correggi in WordPress** sotto la prova. Per un link scegli la pagina di origine e una destinazione interna con risposta 200. Per i metadati apri anche **Pagine → Proponi titolo** o **Proponi descrizione**.
2. Scrivi la correzione oppure, per titolo e descrizione, premi **Chiedi una bozza** e rivedi il testo. Premi **Invia proposta a WordPress**, poi **Apri correzioni**. Il sito riceve la proposta firmata. Il contenuto rimane invariato fino alla conferma.
3. Controlla **Prima** e **Proposta**. Scegli **Applica correzione** oppure **Scarta**. Servono i permessi di amministrazione e di modifica di quel contenuto.
4. Nel rapporto di partenza apri **Proposte WordPress → Verifica sul sito**. Per un titolo o una descrizione il testo deve coincidere e apparire una sola volta. Per un link Histeon controlla che il vecchio indirizzo sia assente, quello nuovo sia presente e la destinazione restituisca HTML con HTTP 200. La verifica mostra l’ultima lettura anonima. Se non vedi la modifica controlla anche la cache del sito.
5. Ripeti la scansione per aggiornare il rapporto completo. **Link non più presenti** conferma che le sorgenti controllate non contengono più il collegamento. **Risolti** richiede una verifica positiva. I casi incerti restano **Da riconfermare**.
6. Se occorre, usa **Annulla modifica** in WordPress. Il plugin confronta il valore attuale con quello che ha scritto. Una modifica successiva blocca il ripristino. **Verifica esito** controlla i salvataggi interrotti senza riscrivere il contenuto.

Il plugin lavora su pagine, articoli e prodotti pubblicati e senza password. Modifica i collegamenti esatti nel contenuto HTML standard, anche nei blocchi supportati. Per menu, template, shortcode o dati dei builder apri l’editor di origine. Una correzione può interessare più occorrenze dello stesso indirizzo nella pagina, il numero è indicato nel confronto.

## Dati e limiti

- La scansione è anonima. Segue link interni, sitemap e, quando disponibile, l’elenco pubblico di WordPress. Rispetta robots.txt e filtra percorsi amministrativi, azioni, parametri sconosciuti e file statici. Un URL senza alcuna fonte di scoperta può restare fuori dal rapporto.
- Histeon avvia le letture ad almeno 400 ms di distanza per sito e mantiene in corso al massimo tre pagine. Se trova un `Crawl-delay` positivo per il suo agente usa una lettura alla volta e rispetta l’attesa maggiore. Se l’attesa richiesta supera cinque minuti la scansione si ferma. Una risposta HTTP 429 interrompe le nuove letture.
- L’analisi legge l’HTML restituito dal server. Non esegue il JavaScript del sito e non misura l’indicizzazione effettiva o le posizioni di Google. Un avviso di verifica richiede un giudizio sul contenuto.
- Il modello **Qwen3 8B** opzionale ordina fino a tre interventi usando etichette tecniche e conteggi. Per scrivere bozze usa solo i dati della pagina visualizzati in anteprima e le tue indicazioni. Funziona offline. I controlli funzionano anche senza il modello.
- Gli assistenti esterni vedono soltanto i dati che condividi. Il piano contiene istruzioni tecniche e conteggi. Una bozza usa titolo, H1, descrizione e note, che possono includere informazioni identificative. Una volta incollati in chat, i dati sono soggetti alle condizioni del servizio scelto.
- I rapporti con URL e prove sono in `~/.local/share/histeon-seo/scansioni.sqlite`, o nella corrispondente cartella XDG. Nello stesso archivio il punto di recupero, la coda in pausa e le proposte inviate, con il loro ultimo riscontro, restano separati dai rapporti. Non vengono aggiunti ai dati per i modelli o al CSV. La chiave privata, quando salvabile, è protetta dal portachiavi. Il plugin conserva in WordPress le proposte, lo stato e una copia del valore prima della modifica. Conserva con cura anche i CSV.
- La coda accetta fino a 50 proposte in attesa e 500 voci complessive. Le voci annullate o scartate da oltre 30 giorni escono dalla coda al nuovo invio. La copia del singolo campo non sostituisce un backup del sito.

## Sorgenti e prove locali

Per avviare l’app dai sorgenti, generare lo ZIP e indicare i percorsi di MariaDB e Qwen3 segui il [manuale di installazione](README.md). Il [connettore MCP](CONNETTORE.md) funziona anche senza modello locale.
