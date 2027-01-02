/* Deja el navegador de las pruebas como recién abierto: sin nada guardado.

   POR QUE EXISTE. Los recorridos comparten un Chromium, y con él lo que LOW
   guarda en el navegador (el espacio activo, los paneles, las preferencias).
   Dos recorridos pasaban sólo porque el anterior dejaba las cosas a su gusto:
   al repartirlos en grupos cambió cuál corría antes y fallaron (ene-2027).
   correr_recorridos.py lo llama antes de cada uno.

   Uso: node tools/limpiar_navegador.js [endpoint] [origen] */
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const origin = process.argv[3] || "http://127.0.0.1:8791";

async function main() {
  const tab = await (await fetch(endpoint + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(Error("no conectó con el navegador")); });
  await new Promise((r, j) => {
    ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id === 1) m.error ? j(Error(m.error.message)) : r(); };
    ws.send(JSON.stringify({ id: 1, method: "Storage.clearDataForOrigin", params: { origin, storageTypes: "all" } }));
  });
  ws.close();
  await fetch(endpoint + "/json/close/" + tab.id);
}
main().catch((e) => { console.error(e.stack || String(e)); process.exit(1); });
