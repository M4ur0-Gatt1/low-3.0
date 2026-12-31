/* HOJEAR Y REPETIR LOS CUADROS ELEGIDOS. CDP :9223 + mock :8791.

   Con teclado y puntero de verdad:
   1. Mantener «1» muestra el dibujo anterior, el actual y el siguiente —los
      sostenidos se saltan— y al soltar vuelve al cuadro donde se estaba.
   2. Apoyar el lápiz mientras se hojea corta y el trazo cae en el cuadro de
      partida, no en un vecino.
   3. No ensucia: ni celdas nuevas ni pasos de Deshacer.
   3b. No pierde ni desvía nada: el trazo recién hecho, el trazado abierto de la
      Pluma, un dedo apoyado junto al lápiz, otra tecla o cambiar de solapa.
   4. Shift+Enter reproduce SÓLO los cuadros elegidos, en bucle aunque el bucle
      esté apagado, y al parar no quedan cambiados In, Out ni el bucle. */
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
  // aprieta «1» y espera a VER un vecino (a los 60 ms, con la máquina cargada, ya había pasado)
  const hojearHastaVecino = async (desde) => { await baja("1"); for (let i = 0; i < 200; i++) { if (await cuadro() !== desde) return; await wait(8); } throw Error("tenía que estar mostrando un vecino"); };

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
    for (let i = 0; i < 4; i++) { if (i) await tecla("n", ALT); await trazo(bola(hoja.x - 150 + i * 70, hoja.y, 25)); }
    await ev(`DZ.doc.applySelectedTiming("step", { fromLayerId: DZ.doc.layerId, toLayerId: DZ.doc.layerId, from: 1, to: 4 }, 2)`);
    assert.equal(await celdas(), "1 1 2 2 3 3 4 4", "la capa tenía que quedar en doses");

    // ── 1. hojear desde la mitad de un sostenido ────────────────────────────
    await ev(`(()=>{ DZ.doc.goTo(4); window.__vistos = []; DZ.doc.subscribe((d, m) => { if (m === "frame") __vistos.push(d.frame); }); })()`);
    const pasos = () => ev("DZ.history.undoStack ? DZ.history.undoStack.length : DZ.history.stack ? DZ.history.stack.length : -1");
    const antes = await pasos();
    await baja("1"); await wait(1000);
    assert.equal(await ev(`document.querySelector("#dzCanvas").classList.contains("dz-reproduciendo")`), true, "hojeando no se tiene que ver el papel cebolla");
    await sube("1"); await wait(100);
    const vistos = await ev("__vistos.slice()");
    assert.deepEqual(vistos.slice(0, 4), [1, 4, 5, 4], "se hojea anterior, actual, siguiente, actual");
    assert.equal(await cuadro(), 4, "al soltar hay que volver al cuadro de partida");
    await wait(500);
    assert.equal(await cuadro(), 4, "después de soltar no puede seguir pasando hojas");
    assert.equal(await ev(`document.querySelector("#dzCanvas").classList.contains("dz-reproduciendo")`), false, "el papel cebolla tiene que volver");
    assert.equal(await pasos(), antes, "hojear no puede dejar pasos de Deshacer");

    // en la punta hay un solo vecino
    await ev("DZ.doc.goTo(1); __vistos.length = 0"); await baja("1"); await wait(450); await sube("1");
    assert.deepEqual((await ev("__vistos.slice()")).slice(0, 2), [3, 1], "en el primer dibujo se hojea sólo con el siguiente");

    // ── 2. el lápiz corta y dibuja en el cuadro de partida ──────────────────
    await ev("DZ.doc.goTo(3)");
    const tinta = () => ev(`[1,2,3,4].map(n => (DZ.doc.level.byNumber(n).content.match(/<path/g) || []).length)`);
    const t0 = await tinta();
    await hojearHastaVecino(3);
    await trazo(bola(hoja.x, hoja.y + 90, 15)); await sube("1"); await wait(200);
    const t1 = await tinta();
    assert.equal(await cuadro(), 3);
    assert.ok(t1[1] > t0[1], "el trazo tenía que caer en el dibujo 2: " + t0 + " → " + t1);
    assert.deepEqual([t1[0], t1[2], t1[3]], [t0[0], t0[2], t0[3]], "el trazo cayó en un vecino");

    // un puntero cualquiera: el lápiz (7), un dedo (9), la goma (botón 5)
    const puntero = (tipo, x, y, o = {}) => ev(`document.elementFromPoint(${x}, ${y}).dispatchEvent(new PointerEvent("${tipo}", Object.assign({ bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, pointerId: 7, pointerType: "pen", isPrimary: true, button: 0, buttons: 1, pressure: .5 }, ${JSON.stringify(o)})))`);
    // ── 3b. lo que perdía dibujo (revisión del PR 16) ───────────────────────
    const linea = (x, y) => Array.from({ length: 12 }, (_, i) => [x + i * 6, y]);
    const seguido = async (pts) => { await mouse("mousePressed", ...pts[0]); for (const p of pts) await mouse("mouseMoved", ...p); await mouse("mouseReleased", ...pts[pts.length - 1]); };
    let a = await tinta();
    await seguido(linea(hoja.x, hoja.y + 60)); await baja("1"); await wait(60); await sube("1"); await wait(500);
    assert.equal((await tinta())[1], a[1] + 1, "dibujar y hojear enseguida perdió el trazo");
    // lo mismo con Shift+Enter
    await ev("DZ.doc.selectCellRange(DZ.doc.layerId, 3, DZ.doc.layerId, 6), 1");
    await seguido(linea(hoja.x, hoja.y + 70)); await baja("Enter", SHIFT); await sube("Enter", SHIFT); await wait(500); await tecla("Enter"); await wait(300);
    assert.equal((await tinta())[1], a[1] + 2, "dibujar y repetir lo elegido enseguida perdió el trazo");
    await ev("DZ.doc.cellSelection = null; DZ.doc.goTo(3)"); await wait(200);
    // un dedo que se levanta no es el lápiz
    a = await tinta(); const y3 = hoja.y + 120;
    await puntero("pointerdown", hoja.x, y3); await puntero("pointermove", hoja.x + 20, y3);
    for (const t of ["pointerdown", "pointerup"]) await ev(`document.body.dispatchEvent(new PointerEvent("${t}", { bubbles: true, pointerId: 9, pointerType: "touch" }))`);
    await baja("1"); await wait(60);
    assert.equal(await cuadro(), 3, "con el lápiz apoyado, un toque de dedo dejó hojear en pleno trazo");
    await sube("1"); await puntero("pointermove", hoja.x + 60, y3); await puntero("pointerup", hoja.x + 60, y3, { buttons: 0 }); await wait(500);
    assert.equal((await tinta())[1], a[1] + 1, "el trazo hecho con un dedo apoyado se perdió");
    // la Pluma a medio trazar
    a = await tinta(); await tecla("p");
    const ancla = async (x) => { await mouse("mousePressed", x, hoja.y + 140); await mouse("mouseReleased", x, hoja.y + 140); await wait(120); };
    await ancla(hoja.x); await ancla(hoja.x + 60); await baja("1"); await wait(80);
    assert.equal(await cuadro(), 3, "hojeó con un trazado de la Pluma abierto");
    await sube("1"); await ancla(hoja.x + 120); await tecla("Enter"); await wait(400);
    assert.ok((await tinta())[1] > a[1], "hojear perdió el trazado de la Pluma");
    await tecla("b");
    // otra tecla: actúa en el cuadro de partida
    await hojearHastaVecino(3);
    await baja("n", ALT); await sube("n", ALT); await wait(60); await sube("1"); await wait(300);
    assert.equal(await celdas(), "1 1 2 2 5 5 3 3", "Alt+N hojeando insertó en el cuadro equivocado"); assert.equal(await cuadro(), 5);
    await tecla("z", 2); await wait(200); assert.equal(await celdas(), "1 1 2 2 3 3 4 4");
    // si el documento deja de ser el activo, igual vuelve a su cuadro
    await ev("DZ.doc.goTo(3)"); await hojearHastaVecino(3);
    assert.equal(await ev(`(()=>{ const d = DZ.doc; DZ.doc = null; LOW.animation.hojear.terminar(); DZ.doc = d; return d.frame; })()`), 3, "cambiar de solapa hojeando dejó al documento en un vecino");
    await sube("1");

    // ── 4. repetir lo elegido ───────────────────────────────────────────────
    await ev("DZ.doc.cellSelection = null"); await tecla("Enter", SHIFT);
    assert.equal(await ev("DZ.playback.playing"), false, "sin cuadros elegidos no hay qué repetir");
    assert.match(await aviso(), /Elegí dos o más cuadros/);
    const rango = await ev("JSON.stringify(DZ.doc.scene.range)");
    await ev(`(()=>{ DZ.playback.setLoop(false); DZ.doc.selectCellRange(DZ.doc.layerId, 3, DZ.doc.layerId, 6); DZ.doc.goTo(8); __vistos.length = 0; })()`);
    await tecla("Enter", SHIFT); await wait(1200);
    assert.equal(await ev("DZ.playback.playing"), true, "tenía que repetir aunque el bucle esté apagado");
    const rep = await ev("__vistos.slice()");
    assert.ok(rep.length > 8 && rep.every((f) => f >= 3 && f <= 6), "se salió del tramo elegido: " + rep);
    assert.deepEqual([...new Set(rep)].sort(), [3, 4, 5, 6], "tenía que pasar por todo el tramo");
    await tecla("Enter"); await wait(100);
    assert.equal(await ev("DZ.playback.playing"), false, "Enter para la repetición");
    assert.equal(await ev("DZ.playback.loop"), false, "el bucle tenía que quedar apagado, como estaba");
    assert.equal(await ev("JSON.stringify(DZ.doc.scene.range)"), rango, "In y Out no se tocan");
    assert.deepEqual(await ev("DZ.playback.range()"), { in: 1, out: 8 }, "Enter tiene que volver a reproducir la escena entera");
    assert.deepEqual(errores, [], "errores de JavaScript: " + errores.join(" | "));
    console.log("E2E hojear y repetir los cuadros elegidos OK");
  } finally { ws.close(); await fetch(endpoint + "/json/close/" + tab.id).catch(() => {}); }
}
main().catch((e) => { console.error(e.stack || String(e)); process.exit(1); });
