/* SEGUIR UN RECORRIDO: REBOTE QUE APLASTA AL TOCAR EL PISO. CDP :9223 + mock :8791.

   Pedido de Mauro (19-dic-2026), después del péndulo: rebote con squash. Es la
   carta del rebote clásico: se dibuja el recorrido del CENTRO de la pelota con
   sus botes y la pelota de la capa de adelante lo copia.

   La escena: capa «Referencia» con una pelota que cae desde arriba a la
   izquierda y rebota 3 veces, cada vez más bajo (sin marcas); el piso está en
   y = 800 y la pelota tiene radio 30. Con el ratón de verdad:
   1. Lee los 3 botes del trazo (sus puntos más bajos), no el temblor.
   2. «rebote», 25 cuadros, aplastar 30 % → la ventana dice «3 botes».
   3. «Generar»: exactamente 3 cuadros aplastados, uno por bote, con la pelota
      APOYADA en el piso (su parte de abajo en y = 800, no se hunde) y más
      ancha que alta; el cuadro de antes y el de después, estirados; el resto,
      redonda. El avance horizontal es parejo (espaciado de un tiro).
   4. La referencia no cambió y un Ctrl+Z saca todo. */
const assert = require("node:assert/strict");
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const url = process.argv[3] || "http://127.0.0.1:8791/ui/index.html?mock=1";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// el centro de la pelota: cae desde (200, 300) y bota en x = 500, 900 y 1200; el piso, en y = 800
const PISO = 800, RADIO = 30, Y0 = PISO - RADIO;
const yDe = (x) => x <= 500 ? Y0 - 470 * (1 - ((x - 200) / 300) ** 2)
  : x <= 900 ? Y0 - 300 * (1 - ((x - 700) / 200) ** 2)
  : x <= 1200 ? Y0 - 150 * (1 - ((x - 1050) / 150) ** 2)
  : Y0 - 60 * (1 - ((x - 1350) / 150) ** 2);
// un poco de temblor de mano, que no debe contar como bote
const camino = Array.from({ length: 116 }, (_, i) => { const x = 200 + i * 10; return [x, yDe(x) + (i % 2 ? 1.5 : 0)]; });
const BOTES = [500, 900, 1200];
const REF = '<g data-low-art="colour"></g><g data-low-art="line"><path d="M ' + camino.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L ") +
  '" fill="none" stroke="#999" stroke-width="6"/></g>';
const P0 = [200, yDe(200)];
const PELOTA = '<g data-low-art="colour"></g><g data-low-art="line"><circle data-pelota="1" cx="200" cy="' + P0[1].toFixed(1) + '" r="' + RADIO + '" fill="none" stroke="#111" stroke-width="4"/></g>';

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
      const r = c.getBoundingClientRect(), o = s.getBoundingClientRect(), E = (m.a * m.a + m.b * m.b + m.c * m.c + m.d * m.d) / 2, det = Math.abs(m.a * m.d - m.b * m.c);
      const s1 = Math.sqrt(E + Math.sqrt(Math.max(0, E * E - det * det)));
      out = { x: +((r.left + r.right) / 2 - o.left).toFixed(1), abajo: +(r.bottom - o.top).toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1),
        forma: +(s1 / (det / s1)).toFixed(3), n: dw.number }; }
    s.remove(); return out; })()`);
  const abrirVentana = async () => {
    await ev(`(()=>{ DZ.doc.goTo(1); dzCanvasSet(DZ.doc.drawing.content); dzSetTool("select"); return 1; })()`); await wait(500);
    await clicEn(await pantalla(P0[0] + 30, P0[1]));
    assert.ok(await ev(`!!(DZ.sel && DZ.sel.matches && DZ.sel.matches("circle[data-pelota]"))`), "no quedó elegida la pelota");
    await clicEn(await centro(`document.getElementById("tlRecorrido")`));
    for (let i = 0; i < 40 && !(await ev(`(()=>{ const e = document.getElementById("recMovRebote"); return !!(e && e.getBoundingClientRect().width); })()`)); i++) await wait(250);
    assert.ok(await ev(`(()=>{ const e = document.getElementById("recMovRebote"); return !!(e && e.getBoundingClientRect().width); })()`), "la ventana no ofrece «rebote»");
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

    // ── 1. los botes del trazo ──────────────────────────────────────────────
    const botes = await ev(`(()=>{ const R = LOW.animation.recorrido, ref = R.leerReferencia(DZ.doc, DZ.doc.scene.layers.find(l => l.name === "Referencia").id, 1);
      return R.contactos(ref).map((d) => { const q = R.enElCamino(ref, d); return [Math.round(q.x), Math.round(q.y)]; }); })()`);
    assert.equal(botes.length, 3, "no leyó los 3 botes del trazo (o contó el temblor): " + JSON.stringify(botes));
    botes.forEach((b, i) => assert.ok(Math.abs(b[0] - BOTES[i]) < 12 && Math.abs(b[1] - Y0) < 4, "el bote " + (i + 1) + " no está donde toca el piso: " + b));

    // ── 2. la ventana ───────────────────────────────────────────────────────
    await abrirVentana();
    await clicEn(await centro(`document.getElementById("recMovRebote")`));
    await ev(`(()=>{ const n = document.getElementById("recN"); n.value = "25"; n.dispatchEvent(new Event("change")); const a = document.getElementById("recAplastar"); a.value = "30"; a.dispatchEvent(new Event("change")); return 1; })()`);
    await wait(200);
    const desc = await ev(`document.getElementById("recDesc").textContent`);
    assert.ok(/3 botes contra el piso/.test(desc), "la ventana no cuenta los botes: " + JSON.stringify(desc));
    assert.ok(!(await ev(`document.getElementById("recReboteOpc").hidden`)), "no aparece cuánto aplastar");

    // ── 3. generar: aplastada en cada bote, estirada al lado ────────────────
    await ev(`(dzSetStatus(""), 1)`); await clicEn(await centro(`document.getElementById("recGo")`)); await esperarGenerado();
    const cuadros = [];
    for (let f = 1; f <= 40; f++) { const p = await pelotaEn(f); if (!p) break; cuadros.push(p); }
    const n = await ev(`DZ.doc.scene.layers.find(l => l.name === "Pelota").cells.filter(c => c != null).length`);
    assert.ok(n >= 24 && n <= 27, "no salieron unos 25 cuadros: " + n);
    const aplastados = cuadros.map((p, i) => ({ ...p, f: i + 1 })).filter((p) => p.forma > 1.6);
    assert.equal(aplastados.length, 3, "no hay un cuadro aplastado por bote: " + JSON.stringify(cuadros.map((p) => p.forma)));
    aplastados.forEach((p, i) => {
      assert.ok(Math.abs(p.x - BOTES[i]) < 8, "el aplastado " + (i + 1) + " no está en su bote: " + JSON.stringify(p));
      assert.ok(Math.abs(p.abajo - PISO) < 3, "aplastada, la pelota no queda apoyada en el piso (se hunde o flota): " + JSON.stringify(p));
      assert.ok(p.w > p.h * 1.5, "en el bote no está más ancha que alta: " + JSON.stringify(p));
      for (const v of [p.f - 2, p.f]) {          // el cuadro de antes y el de después (índices 0-based)
        const q = cuadros[v];
        if (q) assert.ok(q.forma > 1.15 && q.forma < 1.6, "el cuadro " + (v + 1) + ", al lado de un bote, no está estirado: " + JSON.stringify(q));
      }
    });
    const lejosDeBotes = cuadros.filter((p, i) => aplastados.every((a) => Math.abs(a.f - (i + 1)) > 1));
    assert.ok(lejosDeBotes.length > 10 && lejosDeBotes.every((p) => Math.abs(p.forma - 1) < 0.01), "lejos de los botes la pelota no está redonda");
    const pasos = cuadros.slice(1).map((p, i) => Math.abs(p.x - cuadros[i].x)).filter((_, i) => aplastados.every((a) => Math.abs(a.f - (i + 2)) > 1 && Math.abs(a.f - (i + 1)) > 1));
    assert.ok(Math.max(...pasos) / Math.min(...pasos) < 1.6, "el avance horizontal no es parejo (espaciado de un tiro): " + pasos);

    // ── 4. la referencia intacta; un Ctrl+Z saca todo ───────────────────────
    assert.equal(await ev(`JSON.stringify(DZ.doc.scene.layers.find(l => l.name === "Referencia").cells.slice(0, 32))`), refAntes, "la capa de referencia cambió");
    await deshacer();
    assert.equal(await ev(`DZ.doc.scene.layers.find(l => l.name === "Pelota").cells.filter(c => c != null).length`), 1, "un Ctrl+Z no sacó el rebote");

    const err = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    assert.deepEqual(err, [], "errores en la página");
    console.log("E2E RECORRIDO REBOTE OK");
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
