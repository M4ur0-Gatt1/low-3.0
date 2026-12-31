/* CALZAR LOS DIBUJOS VECINOS (intercalar a mano). CDP :9223 + mock :8791.

   Con teclado y puntero de verdad: dos pelotas en las puntas y un cuadro vacío
   en el medio. Alt+S las encima en el punto medio; «Posición» las corre;
   arrastrar mueve y Shift+arrastrar gira; «Listo» deja dibujar encima. Los
   dibujos no cambian, el calce no va al archivo y en otro cuadro la cebolla
   está en su lugar. */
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
    await trazo(bola(hoja.x - 200, hoja.y - 60, 30));
    await tecla("n", ALT); await tecla("n", ALT); await trazo(bola(hoja.x + 200, hoja.y + 40, 30));
    await ev("DZ.doc.goTo(2)"); await wait(200);
    assert.equal(await celdas(), "1 0 2 0 0 0 0 0");
    const centros = () => ev(`[...document.querySelectorAll("#dzCanvas > svg > g.dz-onion")].map(g => { const r = g.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }).sort((a, b) => a[0] - b[0])`);
    const cerca = (a, b, tol, que) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol, que + ": " + a + " y " + b);
    const originales = () => ev(`JSON.stringify([1, 2].map(n => DZ.doc.level.byNumber(n).content))`);
    const o0 = await originales(), sueltos = await centros();
    assert.equal(sueltos.length, 2, "la cebolla tenía que mostrar los dos vecinos");
    assert.ok(sueltos[1][0] - sueltos[0][0] > 350, "de entrada están separados");
    const medio = [(sueltos[0][0] + sueltos[1][0]) / 2, (sueltos[0][1] + sueltos[1][1]) / 2];

    // ── encimar ─────────────────────────────────────────────────────────────
    await tecla("s", ALT);
    assert.equal(await ev(`document.querySelector("#dzCalzar").hidden`), false, "Alt+S tenía que abrir el modo");
    let c = await centros();
    cerca(c[0], medio, 1.5, "el anterior no quedó en el medio"); cerca(c[1], medio, 1.5, "el siguiente no quedó en el medio");
    await ev(`(()=>{ const r = document.querySelector("#dzCalzar input"); r.value = 25; r.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    c = await centros();
    cerca(c[0], [sueltos[0][0] + (sueltos[1][0] - sueltos[0][0]) / 4, sueltos[0][1] + (sueltos[1][1] - sueltos[0][1]) / 4], 1.5, "«Posición» al 25 %");
    await ev(`(()=>{ const r = document.querySelector("#dzCalzar input"); r.value = 50; r.dispatchEvent(new Event("input", { bubbles: true })); })()`);

    // ── arrastrar los dos, y uno solo ───────────────────────────────────────
    await trazo([[hoja.x, hoja.y], [hoja.x, hoja.y - 20], [hoja.x, hoja.y - 50]]);
    c = await centros();
    cerca(c[0], [medio[0], medio[1] - 50], 2, "arrastrar tenía que subir los dos"); cerca(c[0], c[1], 2, "siguen encimados");
    const boton = async (sel) => { const b = await ev(`(()=>{ const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); await trazo([b]); };
    await boton('#dzCalzar [data-o="after"]');
    await trazo([[hoja.x, hoja.y], [hoja.x + 60, hoja.y]]);
    c = await centros();
    assert.ok(Math.abs(c[1][0] - c[0][0] - 60) < 2, "sólo se tenía que correr el siguiente: " + JSON.stringify(c));
    await trazo([[hoja.x + 160, hoja.y - 50], [hoja.x + 60, hoja.y + 50]], SHIFT);
    assert.ok(Math.abs(Math.abs(await ev("LOW.animation.calzar.calceActual().after.rot")) - 90) < 12, "Shift+arrastrar tenía que girar un cuarto de vuelta: " + await ev("LOW.animation.calzar.calceActual().after.rot"));
    assert.equal(await ev("LOW.animation.calzar.calceActual().before.rot"), 0, "el anterior no se gira");
    assert.equal(await celdas(), "1 0 2 0 0 0 0 0", "arrastrar en este modo no puede dibujar");

    // ── listo: se dibuja encima, y el calce sigue ───────────────────────────
    await boton('#dzCalzar [data-a="listo"]');
    assert.equal(await ev(`document.querySelector("#dzCalzar").hidden`), true);
    const calzados = await centros();
    await trazo(bola(medio[0], medio[1] - 50, 30));
    assert.equal(await celdas(), "1 3 2 0 0 0 0 0", "el del medio tenía que dibujarse en el cuadro 2");
    const nuevo = await ev(`(()=>{ const r = [...document.querySelectorAll("#dzCanvas > svg path")].filter(p => !p.closest(".dz-onion")).pop().getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    cerca(nuevo, [medio[0], medio[1] - 50], 3, "el trazo se corrió con el calce");
    cerca((await centros())[0], calzados[0], 1, "dibujar soltó el calce");
    assert.equal(await originales(), o0, "calzar no puede cambiar los dibujos vecinos");
    assert.ok(!(await ev("JSON.stringify(DZ.doc.scene.toJSON ? DZ.doc.scene.toJSON() : {})")).includes("calz"), "el calce no va al archivo");

    // ── en otro cuadro la cebolla está en su lugar; al volver, calzada ──────
    await ev("DZ.doc.goTo(3)"); await wait(150);
    assert.equal(await ev(`document.querySelectorAll("#dzCanvas > svg > g.dz-onion[transform]").length`), 0, "el calce se filtró a otro cuadro");
    await ev("DZ.doc.goTo(2)"); await wait(150);
    cerca((await centros())[0], calzados[0], 1, "al volver tenía que seguir calzada");

    // cambiar de cuadro con el panel abierto lo cierra, y no va calzando pares
    await tecla("s", ALT); await tecla(".");
    assert.equal(await ev(`document.querySelector("#dzCalzar").hidden`), true, "cambiar de dibujo cierra el modo");
    assert.equal(await ev(`document.querySelectorAll("#dzCanvas > svg > g.dz-onion[transform]").length`), 0);
    await tecla(",");

    // ── volver a su lugar ───────────────────────────────────────────────────
    await tecla("s", ALT); await boton('#dzCalzar [data-a="soltar"]');
    c = await centros();
    cerca(c[0], sueltos[0], 1.5, "el anterior no volvió"); cerca(c[c.length - 1], sueltos[1], 1.5, "el siguiente no volvió");
    // un puntero cualquiera: el lápiz (7), un dedo (9), la goma (botón 5)
    const puntero = (tipo, x, y, o = {}) => ev(`document.elementFromPoint(${x}, ${y}).dispatchEvent(new PointerEvent("${tipo}", Object.assign({ bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, pointerId: 7, pointerType: "pen", isPrimary: true, button: 0, buttons: 1, pressure: .5 }, ${JSON.stringify(o)})))`);
    // ── la goma del lápiz no borra mientras se calza ─────────────────────────
    const paths = () => ev("(DZ.doc.level.byNumber(3).content.match(/<path/g) || []).length");
    await tecla("e"); await tecla("s", ALT); const p0 = await paths(), gx = Math.round(medio[0] + 30), gy = Math.round(medio[1] - 50);
    await puntero("pointerdown", gx, gy, { button: 5, buttons: 32 });
    for (const d of [-4, 0, 4]) await puntero("pointermove", gx + d, gy, { button: -1, buttons: 32 });
    await puntero("pointerup", gx + 4, gy, { button: 5, buttons: 0 }); await wait(500);
    assert.equal(await paths(), p0, "la goma del lápiz borró el dibujo con Calzar abierto");
    // ── apagar la cebolla cierra el modo y se puede dibujar ─────────────────
    await tecla("o", ALT);
    assert.equal(await ev("DZ.onionOn"), false);
    assert.equal(await ev("LOW.animation.calzar.abierto()"), false, "sin papel cebolla el modo quedó abierto");
    await tecla("b"); await trazo(bola(hoja.x, hoja.y + 120, 15));
    assert.ok(await paths() > p0, "después de apagar la cebolla no dejaba dibujar");
    await tecla("o", ALT);
    // ── un fondo en otra capa no se toma por un vecino ──────────────────────
    await ev(`(()=>{ const mia = DZ.doc.layerId; DZ.doc.addLayer("Fondo"); DZ.doc.goTo(2); dzCanvasSet('<g data-low-art="colour"></g><g data-low-art="line"><circle cx="300" cy="800" r="60" fill="none" stroke="#111" stroke-width="8"/></g>'); dzDocCommit(); DZ.doc.selectLayer(mia); DZ.doc.goTo(1); DZ.doc.goTo(2); dzCapasEnMesa(); })()`); await wait(400);
    assert.ok(await ev(`document.querySelectorAll("#dzCanvas > svg > g.dz-capa").length`) > 0, "la prueba necesita otra capa a la vista");
    await tecla("s", ALT);
    assert.equal(await ev(`document.querySelectorAll("#dzCanvas > svg > g.dz-capa[transform^='translate']").length`), 0, "calzar corrió el fondo de otra capa");
    assert.equal(await ev(`document.querySelectorAll("#dzCanvas > svg > g.dz-onion:not(.dz-capa)[transform^='translate']").length`), 2, "con otra capa a la vista no calzó los dos vecinos");
    await tecla("s", ALT);
    // Esc cierra sin salir del editor
    await tecla("s", ALT); await tecla("Escape");
    assert.equal(await ev(`document.querySelector("#dzCalzar").hidden`), true, "Esc tenía que cerrar el modo");
    assert.equal(await ev(`document.querySelector("#designView").hidden`), false, "Esc cerró el editor");
    assert.deepEqual(errores, [], "errores de JavaScript: " + errores.join(" | "));
    console.log("E2E calzar los dibujos vecinos OK");
  } finally { ws.close(); await fetch(endpoint + "/json/close/" + tab.id).catch(() => {}); }
}
main().catch((e) => { console.error(e.stack || String(e)); process.exit(1); });
