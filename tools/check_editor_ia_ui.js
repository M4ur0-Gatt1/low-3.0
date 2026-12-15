/* LA IA ADENTRO DEL EDITOR DE CÓDIGO (v3.67). CDP :9223 + mock :8791.

   1. Ctrl+I con el teclado de verdad abre el panel sobre la selección.
   2. El pedido viaja con la selección y su posición; vuelve un diff.
   3. Ctrl+Enter acepta y UN Ctrl+Z lo deshace entero.
   4. Si el código cambió mientras el modelo pensaba, no se pisa.
   5. Esc descarta sin tocar nada.
   6. Clic derecho ofrece editar y explicar; explicar muestra el texto.
   7. Ejecutar con error → «Arreglar con IA» en la terminal; el arreglo llega
      como diff con la causa. Una ejecución que sale bien no lo ofrece. */
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const base = process.argv[3] || "http://127.0.0.1:8791/ui/";

async function main() {
  const target = await (await fetch(endpoint + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0; const pending = new Map(), errores = [];
  ws.onmessage = (event) => { const m = JSON.parse(event.data);
    if (m.method === "Runtime.exceptionThrown") errores.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (!m.id || !pending.has(m.id)) return; const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result); };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); reject(Error("CDP sin respuesta: " + method)); }, 60000);
    pending.set(n, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const mal = (m, d) => { throw Error("REGRESIÓN: " + m + " :: " + JSON.stringify(d)); };
  const clic = async (sel) => {
    const r = await ev(`(()=>{ const n = document.querySelector(${JSON.stringify(sel)}); if (!n) return null; n.scrollIntoView({ block: "center" }); const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (!r) mal("no está en la pantalla: " + sel, {});
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
    await w(250);
  };

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 800, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: base + "index.html?mock=1" });
    for (let i = 0; i < 90; i++) { if (await ev('document.readyState==="complete"&&!!window.LOW?.editorIa&&typeof cm!=="undefined"&&!!cm').catch(() => false)) break; await w(400); }
    await ev(`(async()=>{ try{localStorage.clear()}catch(e){} const b=[...document.querySelectorAll("button,[role=button],a")].find(x=>/ir a IA/i.test(x.textContent)); b&&b.click(); await new Promise(r=>setTimeout(r,600));
      cm.setValue("def suma(a, b):\\n    total = a + b\\n    return total\\n\\nprint(suma(2, 3))\\n"); cm.setSelection({line:1,ch:0},{line:2,ch:16}); cm.focus(); return true; })()`);

    // 1. Ctrl+I de verdad (teclado del navegador) abre el panel sobre la selección
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "i", code: "KeyI", windowsVirtualKeyCode: 73, modifiers: 2 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "i", code: "KeyI", windowsVirtualKeyCode: 73, modifiers: 2 });
    await w(300);
    if (!(await ev(`!!document.querySelector("#editorIa textarea") && document.activeElement === document.querySelector("#editorIa textarea")`))) mal("Ctrl+I no abrió el panel con el foco en el pedido", {});
    if (!(await ev(`!!document.querySelector("#cmwrap .eia-marcado")`))) mal("no se marcó lo que se va a cambiar", {});

    // 2. escribir el pedido y Enter: diff con lo que sale y lo que entra
    await send("Input.insertText", { text: "pasalo a mayúsculas" });
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await w(500);
    const d = await ev(`({ menos: [...document.querySelectorAll("#editorIa .eia-menos")].map(n => n.textContent), mas: [...document.querySelectorAll("#editorIa .eia-mas")].map(n => n.textContent),
      pedido: (window.__editorIa || []).at(-1) })`);
    if (d.menos.join("|") !== "-    total = a + b|-    return total" || d.mas.join("|") !== "+    TOTAL = A + B|+    RETURN TOTAL") mal("el diff no muestra el cambio", d);
    if (!d.pedido || d.pedido.modo !== "editar" || d.pedido.d.instruccion !== "pasalo a mayúsculas" || d.pedido.d.inicio !== 16) mal("el pedido no llevó selección, posición e instrucción", d.pedido);

    // 3. Ctrl+Enter acepta; UN Ctrl+Z lo deshace entero
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 });
    await w(300);
    let v = await ev(`({ txt: cm.getValue(), panel: !!document.getElementById("editorIa"), mod: curTab().modified })`);
    if (v.panel || !/TOTAL = A \+ B\n    RETURN TOTAL/.test(v.txt) || !v.mod) mal("aceptar no aplicó el cambio", v);
    await ev(`cm.undo(); true`);
    if (!/total = a \+ b\n    return total/.test(await ev("cm.getValue()"))) mal("un Ctrl+Z no deshizo el cambio entero", await ev("cm.getValue()"));

    // 4. si el código cambia mientras piensa, no se pisa
    const guard = await ev(`(async()=>{ let soltar; window.__editorIaRespuesta = () => new Promise(r => soltar = () => r({ ok:true, modelo:"m", codigo:"X" }));
      cm.setSelection({line:0,ch:0},{line:0,ch:15}); LOW.editorIa.abrir("editar"); const p = document.getElementById("editorIa");
      p.querySelector("textarea").value = "x"; p.querySelector('[data-eia="pedir"]').click(); await new Promise(r=>setTimeout(r,100));
      cm.replaceRange("Z", {line:0,ch:4}); soltar(); await new Promise(r=>setTimeout(r,200));
      p.querySelector('[data-eia="aceptar"]').click(); await new Promise(r=>setTimeout(r,100));
      const out = { estado: p.querySelector(".eia-estado").textContent, linea: cm.getLine(0) }; LOW.editorIa.cerrar(); delete window.__editorIaRespuesta; return out; })()`);
    if (!/cambió mientras/.test(guard.estado) || guard.linea !== "def Zsuma(a, b):") mal("se pisó código escrito mientras el modelo pensaba", guard);

    // 5. Esc descarta sin tocar nada
    await ev(`cm.setValue("x = 1\\n"); cm.setCursor({line:0,ch:0}); LOW.editorIa.abrir("editar"); true`);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await w(200);
    if (await ev(`!!document.getElementById("editorIa") || cm.getValue() !== "x = 1\\n"`)) mal("Esc no cerró el panel o tocó el código", {});

    // 6. clic derecho: el menú ofrece editar y explicar; explicar muestra el texto
    const r = await ev(`(()=>{ const b = cm.getWrapperElement().getBoundingClientRect(); return { x: b.left + 120, y: b.top + 20 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "right", clickCount: 1 });
    await w(300);
    const menu = await ev(`[...document.querySelectorAll(".ctx-menu button, .ctxmenu button, [class*=ctx] button")].map(b => b.textContent.trim())`);
    if (!menu.some((t) => /Editar esta línea con IA/.test(t)) || !menu.some((t) => /Explicar el archivo/.test(t))) mal("el menú del editor no ofrece la IA", menu);
    await ev(`[...document.querySelectorAll("[class*=ctx] button")].find(b => /Explicar/.test(b.textContent)).click(); true`);
    await w(400);
    if ((await ev(`(document.querySelector("#editorIa .eia-texto") || {}).textContent`)) !== "Suma dos números y devuelve el resultado.") mal("explicar no mostró la explicación", {});
    await ev(`LOW.editorIa.cerrar(); true`);

    // 7. Ejecutar falla → la terminal ofrece arreglar; el arreglo llega como diff con la causa
    await ev(`cm.setValue("prin(1)\\n"); termLine("➜ run python", "t-ok"); termLine("NameError: name 'prin' is not defined", "t-err"); termLine("── exit 1 · 0.1s ──", "t-err"); true`);
    await w(400);
    if (!(await ev(`!!document.querySelector("#termOut .eia-arreglar")`))) mal("la terminal no ofrece arreglar con IA", {});
    await ev(`document.querySelector("#termOut .eia-arreglar").click(); true`);
    await w(500);
    const arr = await ev(`({ causa: (document.querySelector("#editorIa .eia-causa") || {}).textContent, error: (window.__editorIa.at(-1).d || {}).error })`);
    if (arr.causa !== "faltaba la t de print" || !/NameError/.test(arr.error || "")) mal("arreglar no mandó el error o no mostró la causa", arr);
    await ev(`document.querySelector('#editorIa [data-eia="aceptar"]').click(); true`);
    await w(200);
    if ((await ev("cm.getValue()")) !== "print(1)\n") mal("el arreglo no se aplicó", await ev("cm.getValue()"));
    await ev(`termLine("➜ run python", "t-ok"); termLine("1"); termLine("── exit 0 · 0.1s ──", "t-ok"); true`);
    await w(400);
    if (await ev(`[...document.querySelectorAll("#termOut .eia-arreglar")].some(b => b === document.querySelector("#termOut").lastElementChild)`)) mal("ofrece arreglar una ejecución que salió bien", {});

    const errB = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    if (errB.length) mal("errores en la página", errB);
    console.log("E2E IA del editor OK " + JSON.stringify({ diff: d.mas.length, menu: menu.length }));
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
