/* PANTALLA DIVIDIDA: LA REFERENCIA AL LADO. CDP :9223 + mock :8791.

   Pedido de Mauro (ene-2027): «dividir una pantalla en dos para poder copiar
   una referencia sin calcarla». Con el menú y el mouse de verdad:
   1. Vista → Pantalla dividida parte la mesa en dos, con la hoja entera a la vista;
   2. la imagen elegida se ve al lado y NO entra al documento;
   3. la rueda y el arrastre mueven la referencia y no la hoja;
   4. se dibuja en la otra mitad, y el trazo cae donde está el puntero;
   5. espejar, grises, cambiar de lado y correr el divisor;
   6. al cerrarla, la mesa y la vista vuelven a como estaban. */
const assert = require("node:assert/strict");
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const url = process.argv[3] || "http://127.0.0.1:8791/ui/index.html?mock=1";
const captura = process.argv[4];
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
  const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", ...extra });
  const arrastrar = async (a, b) => {
    await mouse("mouseMoved", ...a, { button: "none" }); await mouse("mousePressed", ...a, { buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 12; i++) await mouse("mouseMoved", a[0] + (b[0] - a[0]) * i / 12, a[1] + (b[1] - a[1]) * i / 12, { buttons: 1 });
    await mouse("mouseReleased", ...b, { buttons: 0, clickCount: 1 }); await wait(450);
  };
  const caja = (s) => ev(`(()=>{ const n = document.querySelector(${JSON.stringify(s)}); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, d: r.right, b: r.bottom }; })()`);
  const medio = (c) => [c.x + c.w / 2, c.y + c.h / 2];
  const boton = async (k) => { const c = await caja(`#dzReferencia [data-ref="${k}"]`), p = medio(c);
    await mouse("mouseMoved", ...p, { button: "none" }); await mouse("mousePressed", ...p, { buttons: 1, clickCount: 1 }); await mouse("mouseReleased", ...p, { buttons: 0, clickCount: 1 }); await wait(350); };
  const HOJA = "#dzCanvas > svg", IMG = "#dzReferencia .ref-area img", AREA = "#dzReferencia .ref-area";
  const vista = () => ev(`JSON.stringify([DZ.zoom, DZ.panX || 0, DZ.panY || 0, DZ.viewRot || 0])`);

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 850, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url });
    for (let i = 0; i < 120; i++) { if (await ev('document.readyState==="complete"&&typeof dzMenuAction==="function"&&!!api').catch(() => false)) break; await wait(300); }
    await ev('(()=>{ localStorage.clear(); localStorage.setItem("low.workspace.active","animation"); return 1; })()');
    await ev(`dzMenuAction("nuevo")`); await wait(2600);
    await ev(`(()=>{ if (typeof closeL3d === "function") closeL3d();
      const c = document.createElement("canvas"); c.width = 400; c.height = 600; const x = c.getContext("2d");
      x.fillStyle = "#3b82f6"; x.fillRect(0, 0, 400, 600); x.fillStyle = "#facc15"; x.beginPath(); x.arc(130, 180, 90, 0, 7); x.fill();
      api.import_ref_image = async () => ({ data: c.toDataURL(), name: "pose.png" }); dzFitView(); return 1; })()`);
    await wait(300);
    const mesa0 = await caja("#dzCanvas"), vista0 = await vista();

    // 1. el menú parte la mesa en dos
    assert.ok(await ev(`!!document.querySelector('.dz-menu[data-menu="vista"] [data-act="referencia-lado"]')`), "falta en el menú Vista");
    const tocar = async (sel) => { const p = medio(await caja(sel)); await mouse("mouseMoved", ...p, { button: "none" });
      await mouse("mousePressed", ...p, { buttons: 1, clickCount: 1 }); await mouse("mouseReleased", ...p, { buttons: 0, clickCount: 1 }); await wait(150); };
    await ev(`(()=>{ const m = document.querySelector('.dz-menu[data-menu="vista"]').getBoundingClientRect(); window.__mv = [m.x + 12, m.y + m.height / 2]; return 1; })()`);
    const mv = await ev(`window.__mv`); await mouse("mousePressed", ...mv, { buttons: 1, clickCount: 1 }); await mouse("mouseReleased", ...mv, { buttons: 0, clickCount: 1 }); await wait(200);
    await tocar('[data-act="referencia-lado"]'); await wait(400);
    const ref = await caja("#dzReferencia"), mesa = await caja("#dzCanvas"), hoja = await caja(HOJA);
    assert.ok(ref && Math.abs(ref.w - mesa.w) < 12, "no quedaron dos mitades: " + JSON.stringify({ ref, mesa }));
    assert.ok(Math.abs(ref.w + mesa.w - mesa0.w) < 14, "la pantalla dividida desbordó o dejó un hueco");
    assert.ok(hoja.x >= mesa.x && hoja.d <= mesa.d + 1, "la hoja no entra en su mitad: " + JSON.stringify({ hoja, mesa }));

    // 2. la imagen, al lado y fuera del documento
    await boton("cargar");
    const img = await caja(IMG), area = await caja(AREA);
    assert.ok(img.w > 50 && img.x >= area.x - 1 && img.d <= area.d + 1 && img.y >= area.y - 1 && img.b <= area.b + 1, "la referencia no se ve entera: " + JSON.stringify({ img, area }));
    assert.ok(Math.abs(img.w / img.h - 400 / 600) < .01, "la referencia se deformó");
    assert.equal(await ev(`document.querySelectorAll('#dzCanvas > svg image').length`), 0, "la referencia entró al dibujo");

    // 3. rueda y arrastre: se mueve ella y no la hoja
    const quieta = await vista(), centro = medio(area);
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: centro[0], y: centro[1], deltaX: 0, deltaY: -240 }); await wait(250);
    const cerca = await caja(IMG); assert.ok(cerca.w > img.w * 1.2, "la rueda no acercó la referencia");
    await arrastrar(centro, [centro[0] + 60, centro[1] + 40]);
    const corrida = await caja(IMG);
    assert.ok(Math.abs(corrida.x - cerca.x - 60) < 2 && Math.abs(corrida.y - cerca.y - 40) < 2, "arrastrar no movió la referencia");
    assert.equal(await vista(), quieta, "mover la referencia movió la hoja");
    await boton("ajustar"); assert.ok(Math.abs((await caja(IMG)).w - img.w) < 1, "Ajustar no la volvió a mostrar entera");

    // 4. dibujar en la otra mitad: el trazo cae bajo el puntero
    await ev(`dzSetTool("pencil")`);
    const trazos = () => ev(`document.querySelectorAll('#dzCanvas > svg [data-low-art="line"] > *').length`), n0 = await trazos();
    const a = [hoja.x + hoja.w * .3, hoja.y + hoja.h * .4], b = [hoja.x + hoja.w * .7, hoja.y + hoja.h * .6];
    await arrastrar(a, b);
    assert.equal(await trazos(), n0 + 1, "no se pudo dibujar con la pantalla dividida");
    const t = await ev(`(()=>{ const r = [...document.querySelectorAll('#dzCanvas > svg [data-low-art="line"] > *')].at(-1).getBoundingClientRect(); return [r.x, r.y, r.right, r.bottom]; })()`);
    assert.ok(Math.hypot(t[0] - a[0], t[1] - a[1]) < 8 && Math.hypot(t[2] - b[0], t[3] - b[1]) < 8, "el trazo cayó en otro lado: " + t + " / " + a + " " + b);

    // 5. espejar, grises, divisor y cambio de lado
    await boton("espejo"); await boton("grises");
    assert.deepEqual(await ev(`(()=>{ const s = document.querySelector(${JSON.stringify(IMG)}).style; return [/scale\\(-/.test(s.transform), s.filter]; })()`), [true, "grayscale(1)"], "espejar o grises no cambió la referencia");
    if (captura) require("fs").writeFileSync(captura, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    const div = medio(await caja(".dz-ref-divisor")); await arrastrar(div, [div[0] - 120, div[1]]);
    const angosta = await caja("#dzReferencia"); assert.ok(Math.abs(angosta.w - (ref.w - 120)) < 6, "el divisor no corrió: " + ref.w + " → " + angosta.w);
    const ajustada = await caja(IMG), areaA = await caja(AREA); assert.ok(ajustada.d <= areaA.d + 1, "al achicar su mitad la referencia quedó cortada");
    await boton("lado");
    assert.ok((await caja("#dzReferencia")).x > (await caja("#dzCanvas")).x, "no cambió de lado");

    // 6. cerrar deja todo como estaba
    await boton("cerrar"); await wait(200);
    const mesaF = await caja("#dzCanvas");
    assert.ok(Math.abs(mesaF.w - mesa0.w) < 1 && Math.abs(mesaF.x - mesa0.x) < 1, "la mesa no recuperó su lugar");
    assert.equal(await vista(), vista0, "la vista no volvió a como estaba");
    await ev(`dzMenuAction("referencia-lado")`); await wait(400);
    assert.ok(await ev(`!document.querySelector(${JSON.stringify(IMG)}).hidden`), "al reabrirla se perdió la imagen");
    assert.deepEqual(errores, []);
    console.log("E2E referencia al lado OK", JSON.stringify({ mitades: [Math.round(ref.w), Math.round(mesa.w)], divisor: Math.round(angosta.w) }));
  } finally { ws.close(); try { await fetch(endpoint + "/json/close/" + tab.id); } catch (_) { /* ya cerrada */ } }
}
main().catch((e) => { console.error(e.stack || String(e)); process.exit(1); });
