/* EL LÁPIZ ACOSTADO, con eventos de lápiz de verdad (presión e inclinación).
   Parado hace una línea; de costado sombrea ancho si se mueve cruzado y fino si
   se mueve a lo largo; lo que se ve dibujando es lo que queda al soltar, y una
   recta conserva lo que la mano hizo en el medio. CDP + mock. */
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
    const pincel = async (id) => { await ev(`dzBrushSelect(LOW.drawing.brushes.get(${JSON.stringify(id)})), 1`); await tecla("b"); };
    const caja = () => ev(`(()=>{ const e = [...document.querySelectorAll("#dzCanvas g[data-low-bitmap]")].pop(); if (!e) return null; const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, n: document.querySelectorAll("#dzCanvas g[data-low-bitmap]").length }; })()`);
    const puntos = () => ev(`JSON.parse([...document.querySelectorAll("#dzCanvas [data-low-brush-points]")].pop().getAttribute("data-low-brush-points"))`);
    // cuánta tinta hay en una franja de la pantalla, de 0 a 1
    const tinta = async (x, y, w, h) => { const r = await send("Page.captureScreenshot", { format: "png", clip: { x, y, width: w, height: h, scale: 1 } });
      return ev(`(async()=>{ const i = new Image(); i.src = "data:image/png;base64,${r.data}"; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const x = c.getContext("2d"); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let s = 0; for (let k = 0; k < d.length; k += 4) s += 255 - (d[k] + d[k+1] + d[k+2]) / 3; return s / (d.length / 4) / 255; })()`); };
    await ev(`DZ.drawColor = "#202020"; 1`);
    await pincel("tilt-pencil-6b"); await ev("DZ.drawW = 16, 1");
    const x0 = hoja.x - 200;
    await raya((u) => [x0 + u * 300, hoja.y - 120, .7, 0, 0]); const parado = await caja();
    await raya((u) => [x0 + u * 300, hoja.y - 40, .7, 0, 65]); const cruzado = await caja();
    await raya((u) => [x0 + u * 300, hoja.y + 60, .7, 65, 0]); const largo = await caja();
    assert.equal(largo.n, 3, "tenían que quedar tres trazos");
    assert.ok(cruzado.h > parado.h * 3, "de costado y cruzado tenía que sombrear ancho: " + JSON.stringify([parado, cruzado]));
    const tp = await puntos(); assert.ok(tp.every((p) => Math.abs(p[3] - 65) < 1), "el trazo tenía que guardar la inclinación");

    // lo que se ve dibujando es lo que queda
    const franja = [x0 + 60, hoja.y + 105, 180, 70];
    await raya((u) => [x0 + u * 300, hoja.y + 140, .7, 0, 65], 40, false); await wait(250);
    assert.ok(await ev(`!!document.querySelector("canvas.dz-pincel-vivo")`), "no se ve el pincel mientras se dibuja");
    const vivo = await tinta(...franja); await foto("vivo");
    await pluma("mouseReleased", [x0 + 300, hoja.y + 140, .7, 0, 65]); await wait(500);
    const final = await tinta(...franja); await foto("lapiz");
    assert.ok(vivo > .05 && Math.abs(vivo - final) < Math.max(.04, final * .2), "dibujando se ve " + vivo.toFixed(3) + " y al soltar queda " + final.toFixed(3));

    // una recta con la presión que sube y baja
    await pincel("clean-ink"); await ev("DZ.drawW = 30, 1");
    await raya((u) => [x0 + u * 300, hoja.y - 170, .15 + .8 * Math.sin(u * Math.PI), 0, 0], 60);
    const pr = (await puntos()).map((p) => p[2]);
    assert.ok(Math.max(...pr) > .7 && pr[0] < .45 && pr[pr.length - 1] < .45, "la recta perdió la presión del medio: " + pr.map((v) => v.toFixed(2)));

    // con el mouse todo sigue como siempre: sin inclinación, sin ensanchar
    await pincel("tilt-pencil-6b"); await ev("DZ.drawW = 16, 1");
    await trazo(Array.from({ length: 30 }, (_, i) => [x0 + i * 10, hoja.y + 190])); const raton = await caja();
    assert.ok(raton.h < parado.h * 1.8, "con el mouse no puede ensanchar: " + JSON.stringify(raton));
    assert.deepEqual(errores, [], "errores en la página");
    console.log("E2E el lápiz acostado OK");
  } finally { ws.close(); await fetch(endpoint + "/json/close/" + tab.id).catch(() => {}); }
}
main().catch((e) => { console.error(e); process.exit(1); });
