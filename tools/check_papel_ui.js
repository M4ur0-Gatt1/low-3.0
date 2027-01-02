/* TEXTURA DE PAPEL EN EL FONDO: se elige en una ventana, se ve detrás del dibujo
   en todos los cuadros, no entra en el dibujo, se guarda en la escena, sale en la
   exportación y Ctrl+Z la saca. CDP + mock. */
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
    const foto = async (nombre) => { if (!process.env.FOTOS) return; const r = await send("Page.captureScreenshot", { format: "png" }); require("node:fs").writeFileSync(process.env.FOTOS + "/" + nombre + ".png", Buffer.from(r.data, "base64")); };
    // el lápiz de la tableta: presión e inclinación en cada punto
    const pluma = (type, p) => send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "pen", force: p[2], tiltX: p[3] || 0, tiltY: p[4] || 0 });
    const raya = async (f, n = 40, soltar = true) => { const pts = Array.from({ length: n + 1 }, (_, i) => f(i / n)); await pluma("mousePressed", pts[0]); for (const p of pts.slice(1)) await pluma("mouseMoved", p); if (soltar) { await pluma("mouseReleased", pts[n]); await wait(400); } return pts; };
    const pincel = async (id) => { await ev(`dzBrushSelect(${JSON.stringify(id)}), 1`); await tecla("b"); };
    const estado = () => ev(`(()=>{ const s = document.querySelector("#dzCanvas > svg"), k = [...s.children], i = (q) => k.findIndex((n) => n.matches(q)); return { abajo: i("g.dz-papel:not(.dz-papel-sobre)"), arriba: i("g.dz-papel-sobre"), arte: i("g[data-low-art]"), hoja: k.findIndex((n) => dzIsCanvasBackground(n)), papel: DZ.doc.scene.papel }; })()`);
    const elegir = (k) => ev(`document.querySelector('[data-papel="${k}"]').click(), 1`);
    await tecla("b"); await trazo(bola(hoja.x, hoja.y, 80));
    assert.equal((await estado()).abajo, -1, "de fábrica no hay textura");
    const limpio = await ev("dzCuadroSvgTexto(1)");

    await ev(`document.querySelector('[data-act="papel"]').dispatchEvent(new MouseEvent("mousedown", { bubbles: true })), 1`); await wait(500);
    assert.ok(await ev(`document.querySelectorAll("[data-papel]").length`) >= 8, "no abrió la ventana");
    await elegir("acuarela"); await wait(200); await foto("ventana");
    let e = await estado(); assert.ok(e.hoja < e.abajo && e.abajo < e.arte, "tiene que ir sobre la hoja y debajo del dibujo: " + JSON.stringify(e));
    await ev(`document.querySelector("#mCancel").click(), 1`); await wait(200);
    assert.equal((await estado()).papel, null, "Cancelar tenía que dejarlo como estaba");

    await ev(`dzPapelModal(), 1`); await wait(200); await elegir("kraft"); await ev(`document.querySelector("#papelListo").click(), 1`); await wait(400); await foto("kraft");
    e = await estado(); assert.equal(e.papel.tipo, "kraft"); assert.ok(e.abajo > e.hoja && e.abajo < e.arte, JSON.stringify(e));

    // en otro cuadro sigue, y no entra en el dibujo
    await tecla("n", ALT); await trazo(bola(hoja.x + 60, hoja.y, 50)); await wait(400);
    e = await estado(); assert.ok(e.abajo > -1 && e.abajo < e.arte, "se perdió al cambiar de cuadro");
    assert.ok(!await ev(`JSON.stringify(DZ.doc.scene.levels).includes("dz_papel_")`), "la textura se metió en un dibujo");
    assert.equal(await ev(`document.querySelectorAll("#dzCanvas g.dz-papel").length`), 1, "quedó repetida");

    // exportación y cuadro en blanco: una vez, detrás del dibujo
    const sale = await ev("dzCuadroSvgTexto(1)");
    assert.equal((sale.match(/<pattern/g) || []).length, 1); assert.ok(sale.indexOf("<pattern") < sale.indexOf("data-low-art"), "en la exportación tapa el dibujo");
    assert.ok(/<pattern/.test(await ev("dzExportCuadroEnBlanco(DZ.doc.scene)")), "el cuadro en blanco sale sin papel");
    const pixel = await ev(`(async()=>{ const i = new Image(); i.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(dzCuadroSvgTexto(1)); await i.decode(); const c = document.createElement("canvas"); c.width = 400; c.height = 225; const x = c.getContext("2d"); x.drawImage(i, 0, 0, 400, 225); return [...x.getImageData(5, 5, 1, 1).data]; })()`);
    assert.ok(pixel[0] - pixel[2] > 40 && pixel[3] === 255, "el PNG tenía que salir color madera: " + pixel);

    // se guarda y vuelve
    const vuelta = await ev(`(()=>{ const s = LOW.animation.LowDoc.fromJSON(JSON.parse(JSON.stringify(DZ.doc.toJSON()))).scene.papel; return s; })()`);
    assert.deepEqual(vuelta, e.papel, "no se guardó en el archivo");
    // también sobre el dibujo
    await ev(`LOW.drawing.papel.aplicar({ tipo: "lienzo", fuerza: .8, escala: 1, sobre: true }), 1`); await wait(200);
    e = await estado(); assert.ok(e.arriba > e.arte, "la pasada de arriba tiene que tapar el dibujo: " + JSON.stringify(e)); await foto("lienzo");
    assert.equal((await ev("dzCuadroSvgTexto(1)")).match(/<pattern/g).length, 2);
    // una imagen propia, y una que no es imagen
    await ev(`(async()=>{ const c = document.createElement("canvas"); c.width = 80; c.height = 40; c.getContext("2d").fillRect(0, 0, 40, 40); const b = await new Promise((r) => c.toBlob(r)); LOW.drawing.papel.aplicar({ tipo: "propia", fuerza: 1, ...(await LOW.drawing.papel.leerImagen(b)) }); })()`);
    e = await estado(); assert.equal(e.papel.alto, .5); assert.ok(e.abajo > -1);
    assert.equal(await ev(`LOW.animation.papelData({ tipo: "propia", imagen: 'x" onload="alert(1)' })`), null, "aceptó una imagen que no lo es");

    // sacarla deja la exportación igual que antes; Ctrl+Z la devuelve
    await ev(`LOW.drawing.papel.aplicar({ tipo: "kraft" }), dzPapelModal(), 1`); await wait(200); await elegir(""); await ev(`document.querySelector("#papelListo").click(), 1`); await wait(300);
    await ev("DZ.doc.goTo(1), 1"); await wait(300);
    assert.equal((await estado()).abajo, -1); assert.equal(await ev("dzCuadroSvgTexto(1)"), limpio, "sin textura la exportación tiene que ser la de siempre");
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "z", code: "KeyZ", modifiers: 2, windowsVirtualKeyCode: 90 }); await wait(400);
    assert.equal((await estado()).papel?.tipo, "kraft", "Ctrl+Z tenía que devolver la textura");
    assert.deepEqual(errores, [], "errores en la página");
    console.log("E2E textura de papel OK");
  } finally { ws.close(); await fetch(endpoint + "/json/close/" + tab.id).catch(() => {}); }
}
main().catch((e) => { console.error(e); process.exit(1); });
