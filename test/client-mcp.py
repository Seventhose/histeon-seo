"""Client di terze parti già presente sul PC. Usa il solo rapporto di prova."""
import asyncio
import json
import os
import sys
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def prova():
    dati = json.load(sys.stdin)
    server = StdioServerParameters(command=sys.argv[1], args=[sys.argv[2], "mcp"],
                                   env={"XDG_DATA_HOME": os.environ["XDG_DATA_HOME"]})
    async with stdio_client(server) as (lettura, scrittura):
        async with ClientSession(lettura, scrittura) as client:
            if dati["modo"] == "attuale":
                await client.discover()
            else:
                await client.initialize()
            strumenti = await client.list_tools()
            assert [s.name for s in strumenti.tools] == ["hseo_rapporto", "hseo_consegna"]
            risultato = await client.call_tool("hseo_rapporto", {"richiesta": dati["richiesta"]})
            assert not risultato.is_error
            documento = json.loads(risultato.content[0].text)
            assert documento["richiesta"] == dati["richiesta"]
            assert "officina.test" not in risultato.content[0].text
            gruppo = next(g for g in documento["dati"]["interventi"] if g["codice"] == "http-404")
            proposta = {"codice": gruppo["codice"], "motivo": "Una destinazione risponde 404.",
                        "azione": "Aggiorna i link nelle pagine di origine.",
                        "verifica": "Controlla il codice HTTP dopo la correzione."}
            risposta = await client.call_tool("hseo_consegna", {"richiesta": dati["richiesta"], "piano": [proposta]})
            assert not risposta.is_error
    print("ok")


asyncio.run(prova())
