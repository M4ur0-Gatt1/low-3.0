/* EL DIBUJO NUEVO RESPETA EL RITMO, Y EL TRAZO NO SE PIERDE. CDP :9223 + mock :8791.

   Con teclado y puntero de verdad:
   1. Dibujar y apretar Alt+N SIN ESPERAR no pierde el trazo (hasta la 3.72.1 se
      perdía si pasaba menos de un cuarto de segundo). Tampoco con «,».
   2. A doses, Alt+N desde la primera mitad de un sostenido no lo parte: el nuevo
      entra cuando el actual termina y dura dos. Un solo Ctrl+Z lo deshace.
   3. Alt+I (copia) también dura dos y es otro dibujo.
   4. El papel cebolla no gasta un lugar en un dibujo todavía vacío.
   5. Después de una pausa larga entra con el ritmo de antes, no con el de la pausa.
   6. insert_frames (la IA) sigue contando cuadros. */
const assert = require("node:assert/strict");
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const url = process.argv[3] || "http://127.0.0.1:8791/ui/index.html?mock=1";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const tab = await (await fetch(endpoint + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl), pending = new Map(), errores = []; let id = 0;
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = ({ data }) => { const m = JSON.parse(data);
    if (m.method === "Runtime.exceptionThrown") errores.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.j(Error(m.error.message)) : p.r(m.result); } };
  const send = (method, params = {}) => new Promise((r, j) => { const n = ++id; pending.set(n, { r, j }); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const VK = { ",": 188, ".": 190, Enter: 13, Escape: 27 }, COD = { ",": "Comma", ".": "Period", Enter: "Enter", Escape: "Escape" };
  const baja = (key, mod = 0) => send("Input.dispatchKeyEvent", { type: mod || key.length > 1 ? "rawKeyDown" : "keyDown", key, modifiers: mod,
    code: COD[key] || (/\d/.test(key) ? "Digit" + key : "Key" + key.toUpperCase()), windowsVirtualKeyCode: VK[key] || key.toUpperCase().charCodeAt(0),
    ...(mod || key.length > 1 ? {} : { text: key }) });
  const sube = (key, mod = 0) => send("Input.dispatchKeyEvent", { type: "keyUp", key, modifiers: mod,
    code: COD[key] || (/\d/.test(key) ? "Digit" + key : "Key" + key.toUpperCase()), windowsVirtualKeyCode: VK[key] || key.toUpperCase().charCodeAt(0) });
  const tecla = async (key, mod = 0) => { await baja(key, mod); await sube(key, mod); await wait(200); };
  const mouse = (type, x, y, modifiers = 0) => send("Input.dispatchMouseEvent", { type, x, y, modifiers, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  const trazo = async (pts, mod = 0) => { await mouse("mousePressed", ...pts[0], mod);
    for (const p of pts.slice(1)) await mouse("mouseMoved", ...p, mod);
    await mouse("mouseReleased", ...pts[pts.length - 1], mod); await wait(300); };
  const bola = (cx, cy, r) => Array.from({ length: 33 }, (_, i) => [cx + r * Math.cos(i / 32 * 6.4), cy + r * Math.sin(i / 32 * 6.4)]);
  const cuadro = () => ev("DZ.doc.frame"), celdas = () => ev("[...Array(8)].map((_, i) => DZ.doc.layer.cellAt(i + 1) ?? 0).join(' ')");
  const aviso = () => ev(`document.querySelector("#sbHint").textContent`);
  const ALT = 1, SHIFT = 8;

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    const lista = async () => { for (let i = 0; i < 200; i++) { if (await ev('!window.__vieja&&document.readyState==="complete"&&typeof dzMenuAction==="function"&&!!(window.LOW&&LOW.atajos)').catch(() => false)) return; await wait(200); } throw Error("LOW no cargó"); };
    await send("Page.navigate", { url }); await lista();
    await ev(`(()=>{ localStorage.clear(); localStorage.setItem("low.workspace.active","animation"); window.__vieja = 1; })()`);
    await send("Page.reload"); await lista();
    await ev(`dzMenuAction("nuevo")`); await wait(2600);
    await ev(`(()=>{ if (typeof closeL3d === "function") closeL3d(); document.activeElement?.blur?.(); })()`);
    const hoja = await ev(`(()=>{ const r = document.querySelector("#dzCanvas > svg").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await tecla("b");
    // ── 1. dibujar rápido: sin una sola espera entre el trazo y la tecla ─────
    const rapido = async (pts) => { await mouse("mousePressed", ...pts[0]); for (const p of pts.slice(1)) await mouse("mouseMoved", ...p); await mouse("mouseReleased", ...pts[pts.length - 1]); };
    const trazos = () => ev(`[1, 2, 3, 4].map((f) => { const d = DZ.doc.scene.drawingAt(DZ.doc.layerId, f); return d && !d.isEmpty() ? 1 : 0; }).join("")`);
    for (let i = 0; i < 4; i++) { if (i) { await baja("n", ALT); await sube("n", ALT); } await rapido(bola(hoja.x - 150 + i * 70, hoja.y, 25)); }
    await baja(","); await sube(","); await wait(500);
    assert.equal(await trazos(), "1111", "dibujar y cambiar de cuadro enseguida perdió trazos");
    await ev(`DZ.doc.applySelectedTiming("step", { fromLayerId: DZ.doc.layerId, toLayerId: DZ.doc.layerId, from: 1, to: 4 }, 2)`);
    assert.equal(await celdas(), "1 1 2 2 3 3 4 4", "la capa tenía que quedar en doses");

    // ── 2. a doses, desde la primera mitad del sostenido ────────────────────
    const deshacer = async () => { await tecla("z", 2); await wait(200); };
    await ev("dzDocGoTo(3), 1"); await tecla("n", ALT);
    assert.equal(await celdas(), "1 1 2 2 5 5 3 3", "Alt+N a doses tenía que entrar después del 2 y durar dos");
    assert.equal(await cuadro(), 5, "Alt+N tenía que dejarme en el dibujo nuevo");
    assert.match(await aviso(), /en el 5 · dura 2 cuadros, a doses/);

    // ── 4. la cebolla saltea el vacío ───────────────────────────────────────
    await ev("dzDocGoTo(7), 1");
    const fantasmas = await ev(`LOW.animation.onion.resolve(DZ.doc.scene, DZ.doc.layerId, 7, { ...LOW.animation.onion.DEFAULTS, before: 1, after: 0 }).map((c) => c.drawing.number).join()`);
    assert.equal(fantasmas, "2", "la cebolla mostró el dibujo vacío en vez del último de verdad");
    await deshacer();
    assert.equal(await celdas(), "1 1 2 2 3 3 4 4", "un solo Ctrl+Z tenía que deshacer la inserción entera");

    // ── 3. la copia ─────────────────────────────────────────────────────────
    await ev("dzDocGoTo(3), 1"); await tecla("i", ALT);
    const copia = (await celdas()).split(" ");
    assert.ok(copia[4] === copia[5] && !["1", "2", "3", "4"].includes(copia[4]), "Alt+I a doses tenía que dar una copia de dos cuadros: " + copia);
    assert.ok(await ev(`(()=>{ const l = DZ.doc.level; return l.byNumber(${copia[4]}).content === l.byNumber(2).content; })()`), "la copia no es igual al original");
    await deshacer();

    // ── 6. la IA cuenta cuadros ─────────────────────────────────────────────
    await ev("(async()=>{ dzDocGoTo(8); await dzFrameInsert(true, true); await dzFrameInsert(true, true); })()");
    assert.equal(await cuadro(), 10, "insert_frames tenía que avanzar de a un cuadro");
    await deshacer(); await deshacer();

    // ── 5. después de una pausa ─────────────────────────────────────────────
    await ev("(()=>{ for (let f = 9; f <= 16; f++) DZ.doc.setCell(f, 4); dzDocGoTo(16); })()"); await tecla("n", ALT);
    const fin = await ev("[16,17,18,19].map((f) => DZ.doc.layer.cellAt(f) ?? 0)");
    assert.ok(fin[0] === 4 && fin[1] > 4 && fin[1] === fin[2] && !fin[3], "tras una pausa de 10 tenía que entrar uno de dos cuadros: " + fin);
    // ── lo que otra herramienta escribe en el documento no se pisa con la hoja vieja
    await ev("dzDocGoTo(1), 1"); await rapido(bola(hoja.x, hoja.y + 90, 20));
    const directo = await ev(`(()=>{ DZ.doc.writeDrawing('<path id="directo" d="M0 0L9 9"/>'); dzMarkDirty(); DZ.doc.goTo(3); return DZ.doc.scene.drawingAt(DZ.doc.layerId, 1).content.includes('directo'); })()`);
    assert.ok(directo, "cambiar de cuadro volcó la hoja vieja encima de lo escrito en el documento");

    assert.deepEqual(errores, [], "errores de JS: " + errores.join(" | "));
    console.log("OK: el dibujo nuevo entra con el ritmo de la capa y el trazo no se pierde al cambiar de cuadro enseguida.");
  } finally { ws.close(); await fetch(endpoint + "/json/close/" + tab.id).catch(() => {}); }
}
main().catch((e) => { console.error(e.stack || String(e)); process.exit(1); });
