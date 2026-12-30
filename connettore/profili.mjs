import { isAbsolute } from 'node:path';

export const clients = new Map([
  ['claude','Claude Code'],['codex','ChatGPT · Codex'],['chatgpt','ChatGPT · web'],
  ['agy','Antigravity · Gemini'],['gemini','Gemini CLI'],['minimax','MiniMax Code'],['other','Altro modello']
]);

// Sono istruzioni da copiare. Histeon non esegue comandi e non tocca i profili dei client.
export function profiles(file) {
  if (!isAbsolute(file) || /[\p{Cc}\p{Cf}]/u.test(file)) throw new Error('Percorso del connettore non valido.');
  const node = '/usr/bin/node';
  const command = node + " '" + file.replaceAll("'","'\\''") + "' mcp";
  const config = JSON.stringify({mcpServers:{'histeon-seo':{command:node,args:[file,'mcp']}}},null,2);
  const items = {
    claude:['Esegui il comando nella cartella in cui usi Claude Code. Poi apri una conversazione in quella cartella.',
      'claude mcp add --transport stdio histeon-seo -- '+command],
    codex:['Usa Codex con il tuo account ChatGPT. Esegui il comando una volta e riapri la sessione di Codex.',
      'codex mcp add histeon-seo -- '+command],
    chatgpt:['Per ChatGPT sul web serve un Secure MCP Tunnel di OpenAI già configurato. Questo è il comando stdio per il tunnel. Se non lo usi, scegli Solo chat oppure Codex.',command],
    agy:['Esegui il comando di Antigravity e seleziona il modello Gemini che preferisci nel client.',
      'agy mcp add histeon-seo '+command],
    gemini:['Se usi Gemini CLI, esegui il comando dalla cartella del progetto. Per Antigravity seleziona il suo profilo.',
      'gemini mcp add histeon-seo '+command],
    minimax:['Aggiungi la voce histeon-seo in mcpServers nel file .mcp.json della cartella di lavoro di MiniMax Code. Conserva le altre voci.',config],
    other:['Nel tuo client MCP imposta un server locale su stdio. Unisci la voce histeon-seo agli altri server. Se la chat non ha strumenti, scegli Solo chat.',config]
  };
  return Array.from(clients,([id,label]) => ({id,label,help:items[id][0],config:items[id][1]}));
}
