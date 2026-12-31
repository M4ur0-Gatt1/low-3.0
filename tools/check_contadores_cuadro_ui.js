/* LOS CONTADORES DE CUADRO Y LOS AVISOS DE LOS ATAJOS. CDP :9223 + mock :8791.

   MEDIDO en LOW 3.72.1, animando una pelota con el teclado: parado en el
   cuadro 6 de 6, la barra de estado decía «cuadro 1/1», la pestaña de la línea
   de tiempo «1 / 1» y al lado de los botones «7 cuadro(s)». Y todo aviso de
   una acción pedida con el teclado se perdía: el atajo escribía encima su
   cartel genérico («no hay un dibujo siguiente» no se leía nunca).
   Y el menú Animación, en 768 px de alto, dejaba opciones fuera de alcance. */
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
    const contadores = () => ev(`({ barra: document.querySelector("#sbFrame").textContent, pestania: document.querySelector("#dzTlPestania .dz-tlp-dato").textContent, info: document.querySelector("#tlInfo").textContent })`);
    await trazo(bola(hoja.x - 150, hoja.y, 25));
    assert.deepEqual(await contadores(), { barra: "cuadro 1/1", pestania: "1 / 1", info: "1 cuadro" }, "con un solo cuadro");
    for (let i = 1; i < 4; i++) { await tecla("n", ALT); await trazo(bola(hoja.x - 150 + i * 70, hoja.y, 25)); }
    assert.equal(await celdas(), "1 2 3 4 0 0 0 0", "no quedaron los cuatro dibujos");
    assert.deepEqual(await contadores(), { barra: "cuadro 4/4", pestania: "4 / 4", info: "4 cuadros" }, "después de dibujar cuatro");
    await tecla(",");
    assert.deepEqual(await contadores(), { barra: "cuadro 3/4", pestania: "3 / 4", info: "4 cuadros" }, "después de «,»");
    await ev("DZ.playback.play()"); await wait(700); await ev("DZ.playback.stop()"); await wait(150);
    const f = await cuadro();
    assert.equal((await contadores()).barra, `cuadro ${f}/4`, "después de reproducir");

    // el aviso de la acción se lee, y dice de qué tecla vino
    await ev("DZ.doc.goTo(4)"); await tecla(".", ALT);
    assert.match(await aviso(), /No hay un dibujo siguiente.*Alt\+\./, "al final de la capa hay que avisar que no hay más dibujos");
    await tecla(".", ALT);
    assert.match(await aviso(), /No hay un dibujo siguiente/, "la segunda vez el aviso tampoco se puede perder");
    // y si la acción no dice nada, sigue diciendo qué tecla la pidió
    await tecla("z");
    assert.match(await aviso(), /la tecla «Z»/, "una tecla sin aviso propio tiene que decir de dónde vino");
    // los menús entran en la ventana (768 de alto) y se llega a la última opción
    const menus = await ev(`[...document.querySelectorAll("#dzMenubar .dz-menu")].map((m) => {
      m.classList.add("open");
      const d = m.querySelector(".dz-dd"), u = [...d.querySelectorAll("span[data-act]")].pop();
      u.scrollIntoView({ block: "nearest" });
      const r = u.getBoundingClientRect(), ok = r.height > 0 && r.bottom <= innerHeight && d.contains(document.elementFromPoint(r.x + 12, r.y + r.height / 2));
      m.classList.remove("open"); return [m.dataset.menu, ok]; }).filter((x) => !x[1])`);
    assert.deepEqual(menus, [], "en estos menús no se llega a la última opción");
    assert.deepEqual(errores, [], "errores de JavaScript: " + errores.join(" | "));
    console.log("E2E contadores de cuadro y avisos de los atajos OK");
  } finally { ws.close(); await fetch(endpoint + "/json/close/" + tab.id).catch(() => {}); }
}
main().catch((e) => { console.error(e.stack || String(e)); process.exit(1); });
