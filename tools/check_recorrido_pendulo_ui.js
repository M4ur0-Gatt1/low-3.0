/* SEGUIR UN RECORRIDO, IDA Y VUELTA (PÉNDULO). CDP :9223 + mock :8791.

   Pedido de Mauro (19-dic-2026): «tenemos un sistema automático que funciona
   dibujando los esquemas de timeline de animación en una capa y el elemento de
   adelante copia el movimiento, pero me falta la posibilidad de hacer
   movimiento pendular».

   La escena: capa «Referencia» con el arco de un péndulo (abajo de un clavo)
   y 7 marcas, juntas en las puntas y separadas abajo, como se dibuja la carta
   de espaciado de un vaivén; capa «Pelota» con la pelota sobre la primera.
   1. La cuenta: va y viene por las marcas sin repetir las puntas (un vaivén
      de 7 marcas = 12 cuadros); desde el medio sale hacia el sentido elegido;
      sin marcas, espaciado de péndulo (lento en las puntas); «que se vaya
      apagando» achica cada vaivén y termina quieto en el medio.
   2. Con el ratón de verdad: elegir la pelota, el botón de la línea de
      tiempo, «ida y vuelta (péndulo)», 2 vaivenes → la ventana dice 24
      cuadros; «Generar» → la pelota sobre la marca de cada cuadro, ida y
      vuelta, dos veces.
   3. La referencia no cambió y un Ctrl+Z saca todo.
   4. Con «que gire»: se inclina con el arco, igual a la ida y a la vuelta. */
const assert = require("node:assert/strict");
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const url = process.argv[3] || "http://127.0.0.1:8791/ui/index.html?mock=1";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// el arco del péndulo: un clavo en (960, 200), cuerda de 500, de 130° a 50° (de izquierda a derecha)
const CX = 960, CY = 200, R = 500, rad = (g) => g * Math.PI / 180;
const arco = (g) => [CX + R * Math.cos(rad(g)), CY + R * Math.sin(rad(g))];
const camino = Array.from({ length: 81 }, (_, i) => arco(130 - i));
const GRADOS = [130, 122, 110, 90, 70, 58, 50];     // juntas en las puntas: frena antes de volver
const marcas = GRADOS.map((g) => { const p = arco(g), a = rad(g);   // radiales: cruzan el arco de frente
  return { p, d: "M " + (p[0] - Math.cos(a) * 22).toFixed(1) + " " + (p[1] - Math.sin(a) * 22).toFixed(1) + " L " + (p[0] + Math.cos(a) * 22).toFixed(1) + " " + (p[1] + Math.sin(a) * 22).toFixed(1) }; });
const REF = '<g data-low-art="colour"></g><g data-low-art="line"><path d="M ' + camino.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L ") +
  '" fill="none" stroke="#999" stroke-width="6"/>' + marcas.map((m) => '<path d="' + m.d + '" fill="none" stroke="#999" stroke-width="5"/>').join("") + "</g>";
const P0 = marcas[0].p;
const PELOTA = '<g data-low-art="colour"></g><g data-low-art="line"><circle data-pelota="1" cx="' + P0[0].toFixed(1) + '" cy="' + P0[1].toFixed(1) + '" r="30" fill="none" stroke="#111" stroke-width="8"/></g>';
// la marca de cada cuadro en un vaivén: 0 1 2 3 4 5 6 5 4 3 2 1
const VAIVEN = [0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1];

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
  const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", ...extra });
  const clicEn = async (xy) => { await mouse("mouseMoved", xy[0], xy[1]); await mouse("mousePressed", xy[0], xy[1], { buttons: 1, clickCount: 1 }); await mouse("mouseReleased", xy[0], xy[1], { buttons: 0, clickCount: 1 }); await wait(350); };
  const centro = (expr) => ev(`(()=>{ const e = (${expr}); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return r.width ? [r.left + r.width / 2, r.top + r.height / 2] : null; })()`);
  const pantalla = (x, y) => ev(`(()=>{ const q = dzToScreen(${x}, ${y}), r = document.querySelector("#dzCanvas").getBoundingClientRect(); return [q.x + r.left, q.y + r.top]; })()`);
  const pelotaEn = (f) => ev(`(()=>{ const ly = DZ.doc.scene.layers.find(l => l.name === "Pelota"), dw = DZ.doc.scene.drawingAt(ly.id, ${f});
    if (!dw) return null; const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 1920 1080");
    s.setAttribute("width", 1920); s.setAttribute("height", 1080); s.style.cssText = "position:absolute;left:-9000px;top:0"; document.body.appendChild(s);
    s.innerHTML = dw.content; const c = s.querySelector("circle[data-pelota]"); let out = null;
    if (c) { const m = s.getScreenCTM().inverse().multiply(c.getScreenCTM()); const x = +c.getAttribute("cx"), y = +c.getAttribute("cy");
      out = { x: +(m.a * x + m.c * y + m.e).toFixed(1), y: +(m.b * x + m.d * y + m.f).toFixed(1), giro: +(Math.atan2(m.b, m.a) * 180 / Math.PI).toFixed(1), n: dw.number }; }
    s.remove(); return out; })()`);
  const abrirVentana = async () => {
    await ev(`(()=>{ DZ.doc.goTo(1); dzCanvasSet(DZ.doc.drawing.content); dzSetTool("select"); return 1; })()`); await wait(500);
    await clicEn(await pantalla(P0[0] + 30, P0[1]));
    assert.ok(await ev(`!!(DZ.sel && DZ.sel.matches && DZ.sel.matches("circle[data-pelota]"))`), "no quedó elegida la pelota");
    await clicEn(await centro(`document.getElementById("tlRecorrido")`));
    for (let i = 0; i < 40 && !(await ev(`(()=>{ const e = document.getElementById("recMovPend"); return !!(e && e.getBoundingClientRect().width); })()`)); i++) await wait(250);
    assert.ok(await ev(`(()=>{ const e = document.getElementById("recMovPend"); return !!(e && e.getBoundingClientRect().width); })()`), "la ventana no ofrece «ida y vuelta (péndulo)»");
  };
  /* «Generar» trabaja de a 8 cuadros y deja pintar la pantalla: se espera
     su aviso final, no un tiempo fijo (con la máquina cargada no alcanzaba) */
  const esperarGenerado = async () => {
    for (let i = 0; i < 120; i++) {
      if (await ev(`["#dzStatus", "#sbHint"].some((q) => /Ctrl\\+Z lo saca/.test((document.querySelector(q) || {}).textContent || ""))`)) return;
      await wait(250);
    }
    throw Error("«Generar» no terminó en 30 s");
  };
  const deshacer = async () => {
    await ev('(()=>{ const a = document.activeElement; if (a && a.blur) a.blur(); return 1; })()');
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: 2 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: 2 }); await wait(600);
  };

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await send("Page.navigate", { url });
    for (let i = 0; i < 120; i++) { if (await ev('document.readyState==="complete"&&typeof dzMenuAction==="function"').catch(() => false)) break; await wait(300); }
    await ev('(()=>{ try{localStorage.clear(); localStorage.setItem("low.workspace.active","animation");}catch(e){} window.__paginaVieja = 1; return true; })()');
    await send("Page.reload");
    for (let i = 0; i < 120; i++) { if (await ev('!window.__paginaVieja&&document.readyState==="complete"&&typeof dzMenuAction==="function"').catch(() => false)) break; await wait(300); }

    // ── 1. la cuenta ─────────────────────────────────────────────────────────
    const cuenta = await ev(`(()=>{ const R = LOW.animation.recorrido, ms = [0, 10, 30, 60, 90, 110, 120], ref = { marcas: ms, total: 120, cerrado: false };
      const vaiven = R.paradas(ref, 0, { movimiento: "pendulo", vaivenes: 1 });
      const dos = R.paradas(ref, 0, { movimiento: "pendulo", vaivenes: 2 });
      const medio = R.paradas(ref, 60, { movimiento: "pendulo", vaivenes: 1 });
      const medioInv = R.paradas(ref, 60, { movimiento: "pendulo", vaivenes: 1, invertir: true });
      const punta = R.paradas(ref, 120, { movimiento: "pendulo", vaivenes: 1 });
      const sin = R.paradas({ marcas: [], total: 100, cerrado: false }, 0, { movimiento: "pendulo", vaivenes: 1, cuadros: 9 });
      const apaga = R.paradas(ref, 0, { movimiento: "pendulo", vaivenes: 3, apagar: 35 });
      const una = R.paradas(ref, 0, {});
      return { vaiven, dos, medio, medioInv, punta, sin: sin.map((v) => +v.toFixed(2)), apaga: apaga.map((v) => +v.toFixed(2)), una }; })()`);
    assert.deepEqual(cuenta.vaiven, [0, 10, 30, 60, 90, 110, 120, 110, 90, 60, 30, 10], "un vaivén no va y viene por las marcas sin repetir las puntas");
    assert.deepEqual(cuenta.dos, cuenta.vaiven.concat(cuenta.vaiven), "dos vaivenes no son el mismo ciclo dos veces");
    assert.deepEqual(cuenta.medio, [60, 90, 110, 120, 110, 90, 60, 30, 10, 0, 10, 30], "desde el medio no sale hacia adelante");
    assert.deepEqual(cuenta.medioInv, [60, 30, 10, 0, 10, 30, 60, 90, 110, 120, 110, 90], "«invertir» no sale hacia atrás");
    assert.deepEqual(cuenta.punta.slice(0, 3), [120, 110, 90], "desde la otra punta no vuelve");
    assert.equal(cuenta.sin.length, 16, "sin marcas: 9 cuadros por ida no dan un vaivén de 16");
    assert.ok(cuenta.sin[1] - cuenta.sin[0] < 5 && cuenta.sin[5] - cuenta.sin[4] > 15 && cuenta.sin[8] === 100,
      "sin marcas no es espaciado de péndulo (lento en las puntas, rápido abajo): " + cuenta.sin);
    const extremos = [0, 6, 12, 18, 24, 30].map((k) => Math.abs(cuenta.apaga[k] - 60));
    assert.ok(extremos.every((v, i) => !i || v < extremos[i - 1] - 1), "«que se vaya apagando» no achica cada vaivén: " + extremos);
    assert.equal(cuenta.apaga[cuenta.apaga.length - 1], 60, "apagándose no termina quieto en el medio");
    assert.deepEqual(cuenta.una, [0, 10, 30, 60, 90, 110, 120], "«una vez» cambió");

    // ── la escena ───────────────────────────────────────────────────────────
    await ev(`dzMenuAction("nuevo")`); await wait(2600);
    await ev('(()=>{ if (typeof closeL3d === "function") closeL3d(); if (DZ.onionOn) { DZ.onionOn = false; dzOnionRender(); } return 1; })()');
    await ev(`(()=>{ const doc = DZ.doc, ref = doc.scene.layers[0]; ref.name = "Referencia"; doc.goTo(1);
      dzCanvasSet(${JSON.stringify(REF)}); dzDocCommit(); const n = ref.cellAt(1); for (let f = 2; f <= 30; f++) doc.setCell(f, n, ref.id); return 1; })()`);
    await wait(500);
    await ev(`(()=>{ const doc = DZ.doc; doc.addLayer("Pelota"); doc.goTo(1); dzCanvasSet(${JSON.stringify(PELOTA)}); dzDocCommit(); doc.emit("layers"); doc.emit("frame"); return 1; })()`);
    await wait(900);
    await ev(`(()=>{ const ly = DZ.doc.scene.layers.find(l => l.name === "Pelota"); DZ.doc.selectLayer(ly.id); DZ.doc.goTo(1); dzCanvasSet(DZ.doc.drawing.content); DZ.zoom = .55; DZ.panX = 0; DZ.panY = 0; dzApplyZoom(); return 1; })()`);
    await wait(800);
    const refAntes = await ev(`JSON.stringify(DZ.doc.scene.layers.find(l => l.name === "Referencia").cells.slice(0, 32))`);

    // ── 2. con el ratón: péndulo, 2 vaivenes ────────────────────────────────
    await abrirVentana();
    assert.ok(/7 marcas/.test(await ev(`document.getElementById("recDesc").textContent`)), "no encontró las 7 marcas del arco: " + await ev(`document.getElementById("recDesc").textContent`));
    assert.ok(await ev(`document.getElementById("recPendOpc").hidden`), "las opciones del péndulo se ven sin elegirlo");
    await clicEn(await centro(`document.getElementById("recMovPend")`));
    await ev(`(()=>{ const v = document.getElementById("recVaiv"); v.value = "2"; v.dispatchEvent(new Event("change")); return 1; })()`); await wait(200);
    const desc = await ev(`document.getElementById("recDesc").textContent`);
    assert.ok(/ida y vuelta: 24 cuadros/.test(desc), "la ventana no dice cuántos cuadros da el vaivén: " + JSON.stringify(desc));
    await ev(`(dzSetStatus(""), 1)`); await clicEn(await centro(`document.getElementById("recGo")`)); await esperarGenerado();
    const lejos = [], numeros = [];
    for (let f = 1; f <= 24; f++) {
      const p = await pelotaEn(f), m = marcas[VAIVEN[(f - 1) % 12]].p;
      if (!p) { lejos.push("F" + f + ": sin pelota"); continue; }
      numeros.push(p.n);
      if (Math.hypot(p.x - m[0], p.y - m[1]) > 4) lejos.push("F" + f + ": " + JSON.stringify(p) + " vs " + m.map((v) => +v.toFixed(1)));
    }
    assert.deepEqual(lejos, [], "la pelota no fue y vino por las marcas");
    assert.equal(new Set(numeros).size, 24, "los cuadros comparten dibujo: " + numeros);

    // ── 3. la referencia intacta; un Ctrl+Z saca todo ───────────────────────
    assert.equal(await ev(`JSON.stringify(DZ.doc.scene.layers.find(l => l.name === "Referencia").cells.slice(0, 32))`), refAntes, "la capa de referencia cambió");
    await deshacer();
    assert.equal(await ev(`DZ.doc.scene.layers.find(l => l.name === "Pelota").cells.filter(c => c != null).length`), 1, "un Ctrl+Z no sacó el vaivén");

    // ── 4. que gire: se inclina con el arco, igual a la ida y a la vuelta ───
    await abrirVentana();
    await clicEn(await centro(`document.getElementById("recMovPend")`));
    await clicEn(await centro(`document.getElementById("recGirar")`));
    await ev(`(dzSetStatus(""), 1)`); await clicEn(await centro(`document.getElementById("recGo")`)); await esperarGenerado();
    const g = [];
    for (const f of [1, 4, 7, 10]) g.push((await pelotaEn(f)).giro);
    // de 130° a 50°: abajo (90°) giró −40°, en la otra punta −80°, y a la vuelta igual que a la ida
    assert.ok(Math.abs(g[0]) < 1 && Math.abs(g[1] + 40) < 3 && Math.abs(g[2] + 80) < 3 && Math.abs(g[3] - g[1]) < 1,
      "no se inclina como un péndulo (cuadros 1, 4, 7, 10): " + g);

    const err = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    assert.deepEqual(err, [], "errores en la página");
    console.log("E2E RECORRIDO PÉNDULO OK");
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
