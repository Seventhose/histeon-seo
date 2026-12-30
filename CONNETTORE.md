# Histeon SEO · Modelli

Il connettore è un programma locale per scambiare **una richiesta alla volta**. Il modello si sceglie nella conversazione del proprio assistente. Il nome del profilo in Histeon indica quali istruzioni mostrare e rimane associato al piano. Non certifica chi ha prodotto la risposta.

## Primo giro in T3 Code

1. Apri **Modelli** nell’app e seleziona **Piano di intervento**. Per la prova puoi lasciare `officina.test`.
2. Scegli il profilo che corrisponde al tuo assistente. Lascia **Connettore MCP**. Controlla l’anteprima e premi **Prepara e copia richiesta**.
3. Incolla la richiesta in una conversazione che abbia gli strumenti `hseo_rapporto` e `hseo_consegna`. Autorizza solo la lettura del riepilogo e la consegna della proposta. Se serve, registra in T3 Code il server `histeon-seo` indicato in **Modelli → Prima configurazione**. Se una conversazione già aperta non vede gli strumenti, aprine una nuova con un client compatibile.
4. Torna in **Modelli** e scegli **Salva nel rapporto** o **Scarta risposta**. Il piano si affianca alle priorità del modello locale. Ogni voce apre il relativo intervento e le sue prove. Se salvi un secondo piano per lo stesso rapporto, sostituisce il primo.

Un punto sulla barra laterale indica una richiesta in corso. Il punto pieno indica una risposta pronta. Puoi chiudere il pannello nel frattempo. Uscendo dall’app chiudi la richiesta e perdi le risposte che non hai ancora accettato.

## Titoli e descrizioni

- Dal pannello **Modelli** cambia **Compito** in **Titolo SEO** o **Descrizione SEO**. Scegli la pagina e controlla i dati. È possibile aggiungere indicazioni di tono o contesto. Evita dati riservati.
- Per una bozza offline seleziona **Qwen3 8B · locale** e premi **Genera bozza in locale**. Il testo arriva dal modello presente sul PC. Usa **Interrompi generazione** se vuoi fermarlo. L’operazione non usa gli appunti.
- Per un modello esterno scegli il profilo e incolla la richiesta nel client. La bozza viene confrontata con il valore attuale e viene controllato il formato. Verifica sempre fatti, ripetizioni, pertinenza e lunghezza.
- Puoi anche partire dall’ultima scansione, in **Pagine → Proponi titolo** o **Proponi descrizione → Chiedi una bozza**. Con **Prepara proposta WordPress** torni al campo modificabile. Per pubblicare servono poi **Invia proposta a WordPress** e la conferma in **Strumenti → Histeon SEO** nel pannello del sito.
- Nei rapporti precedenti e sul sito di prova puoi copiare il testo senza inviarlo.

## Collegare un altro client

In **Modelli → Prima configurazione** trovi il comando o la voce JSON con il percorso esatto su questo computer. Se il client riceve già il server da T3 non configurarlo due volte. Il file `histeon-seo-connector.mjs` deve essere accanto alla AppImage e corrispondere alla sua copia interna. Il connettore usa Node 22 o successivo, su Linux. Non richiede pacchetti npm.

| Profilo | Dove collegarlo |
| --- | --- |
| Claude Code | Usa il comando indicato nell’app dalla cartella di lavoro. [MCP in Claude Code](https://code.claude.com/docs/en/mcp) |
| ChatGPT · Codex | Puoi usare la sessione di Codex con il tuo account ChatGPT. [MCP in Codex](https://developers.openai.com/codex/mcp/) |
| ChatGPT · web | Il comando è per un [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) già disponibile. Il tunnel richiede abilitazioni e credenziali proprie. L’app non crea il tunnel. Se non lo usi scegli **Solo chat**. [Collegamento a ChatGPT](https://developers.openai.com/plugins/deploy/connect-chatgpt) |
| Antigravity · Gemini | Usa il comando per Antigravity CLI, poi seleziona il modello nel client. [MCP in Antigravity](https://antigravity.google/docs/mcp/) |
| Gemini CLI | Usa il comando del profilo se lavori con questa interfaccia. [Configurazione di Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) |
| MiniMax Code | Inserisci la voce in `mcpServers` nella cartella di lavoro fidata. [Configurazione del progetto MiniMax Code](https://github.com/MiniMax-AI/minimax-code/blob/main/packages/local-runtime-v2/docs/project-mcp.md) |
| Altro modello | Copia la voce JSON per un client con trasporto [MCP su stdio](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports). Se il client ha un formato diverso, riusa i valori di `command` e `args`. |

**Solo chat** funziona anche senza strumenti. Copia la richiesta preparata dall’app, incollala nel client e riporta il JSON della risposta nel campo **Risposta del modello**. Scegli **Controlla risposta**. Se il formato non è corretto, chiedi alla conversazione di ripetere la risposta nel formato richiesto mantenendo lo stesso riferimento.

## Riservatezza e limiti

- Per un piano escono solo categorie, istruzioni tecniche e conteggi. Per una bozza si condividono titolo, H1, descrizione e note della pagina scelta. Questi testi possono includere nomi e indirizzi. Controllali nell’anteprima.
- Il programma non contiene chiavi di servizi di IA. Se usi una conversazione esterna si applicano le condizioni e le quote del client scelto. La revoca chiude il canale. I dati già copiati o ricevuti dal client possono restare disponibili. Considera anche la cronologia degli appunti.
- La richiesta vale 15 minuti. Una risposta valida blocca ulteriori letture e consegne. Puoi scegliere **Revoca richiesta** in qualsiasi momento prima della consegna. L’accesso è limitato allo stesso utente e alla stessa cartella dati sul PC. Nessuna porta di rete viene aperta dal connettore.
- Il piano propone da uno a cinque interventi già rilevati. Le priorità tecniche prevalgono. Tutti gli altri rilievi restano consultabili nel rapporto. Il connettore non espone strumenti per scrivere su WordPress o eseguire comandi.
- I testi dei siti e dei modelli vanno considerati dati da esaminare. Nessuna scansione o risposta di un modello può approvare una modifica.

## Uso da terminale

Da un programma nello stesso ambiente utente si può eseguire `node histeon-seo-connector.mjs mcp`. Per un’integrazione senza MCP, apri nell’app una richiesta con **Connettore MCP**, usa `node histeon-seo-connector.mjs leggi` con un oggetto JSON sullo standard input contenente il solo campo `richiesta`, poi `node histeon-seo-connector.mjs consegna` con l’oggetto JSON indicato in `formato`. Il riferimento proviene dalla richiesta copiata. Non inserirlo in argomenti, file, cronologie o log.

Con una AppImage spostata insieme al file del connettore aggiorna il percorso nella configurazione dell’assistente. Se usi una cartella XDG personalizzata, app e client devono condividere lo stesso `XDG_DATA_HOME`.
