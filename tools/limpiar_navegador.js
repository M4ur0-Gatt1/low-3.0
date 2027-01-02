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
  const nueva = await fetch(endpoint + "/json/new?about:blank", { method: "PUT", signal: AbortSignal.timeout(10000) });
  if (!nueva.ok) throw Error("no se pudo abrir la pestaña: HTTP " + nueva.status);
  const tab = await nueva.json();
  let ws, limite;
  try {
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      limite = setTimeout(() => reject(Error("sin respuesta de CDP en 10 s")), 10000);
      ws.onerror = () => reject(Error("falló la conexión con el navegador"));
      ws.onclose = () => reject(Error("conexión cerrada sin confirmar la limpieza"));
      ws.onmessage = ({ data }) => {
        try {
          const m = JSON.parse(data);
          if (m.id !== 1) return;
          if (m.error) reject(Error(m.error.message));
          else if (!m.result) reject(Error("respuesta de limpieza inválida"));
          else resolve();
        } catch (e) { reject(e); }
      };
      ws.onopen = () => ws.send(JSON.stringify({
        id: 1, method: "Storage.clearDataForOrigin", params: { origin, storageTypes: "all" },
      }));
    });
  } finally {
    clearTimeout(limite);
    ws?.close();
    // Conservar el error original aunque también se haya caído el servidor CDP.
    await fetch(endpoint + "/json/close/" + tab.id, { signal: AbortSignal.timeout(5000) })
      .catch((e) => console.warn("no se pudo cerrar la pestaña:", e.message));
  }
}
main().catch((e) => { console.error(e.stack || String(e)); process.exit(1); });
