/* ABRIR IMÁGENES (PNG, JPG…). CDP :9223 + mock :8791.

   Pedido de Mauro (dic-2026): «quiero que LOW también abra imágenes png, jpg».

   1. Archivo → Abrir: la imagen se ve entera, opaca y a su tamaño real.
   2. Dos juntas por «Abrir con»: una solapa cada una; repetirla no la duplica;
      ir y volver conserva lo dibujado.
   3. Guardar pregunta dónde y nunca escribe sobre la imagen original.
   4. Rota o inexistente: dice por qué y se queda donde estaba.
   5. Lo no guardado se rescata sin apuntar a una ruta que no existe.
   6. Con el editor PDF abierto: la imagen se ve y se puede volver a los PDF. */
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
  const esperar = async (expr, ms = 15000) => { for (let t = 0; t < ms; t += 200) { if (await ev(expr).catch(() => false)) return true; await w(200); } return false; };
  const clic = async (sel) => {
    const r = await ev(`(()=>{ const n = document.querySelector(${JSON.stringify(sel)}); if (!n) return null; n.scrollIntoView({ block: "center" }); const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (!r) mal("no está en la pantalla: " + sel, {});
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
    await w(250);
  };
  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: base + "index.html?mock=1" });
    for (let i = 0; i < 80; i++) { if (await ev('document.readyState==="complete" && typeof dzSceneOpen==="function" && !!window.LOW?.imagen').catch(() => false)) break; await w(250); }
    await ev(`(async()=>{ try{localStorage.clear()}catch(e){} dzPantallaInicial?.();
      const hacer = (w, h, tipo, color) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.fillStyle = color; g.fillRect(0, 0, w, h); return c.toDataURL(tipo); };
      const M = { "C:/mock/foto uno.jpg": hacer(1600, 900, "image/jpeg", "#c02020"), "C:/mock/alta.PNG": hacer(300, 700, "image/png", "#2040c0"), "C:/mock/rota.png": "data:image/png;base64,AAAA" };
      window.__imagenAbrir = (ruta) => M[ruta] ? { path: ruta, name: ruta.split("/").pop(), data: M[ruta] } : { error: "no pude leer " + ruta };
      window.__avisos = []; window.dzNotice = async (t) => { __avisos.push(t); };
      window.__log = []; const lj = api.log_js; api.log_js = (t) => { __log.push(String(t)); return lj?.(t); };
      return true; })()`);
    const estado = () => ev(`(()=>{ const i = document.querySelector("#dzCanvas > svg:not([id]) image"), n = (a) => Number(i?.getAttribute(a)); const b = i?.getBoundingClientRect();
      return { visible: !document.querySelector("#designView").hidden, tabs: DZ.documentTabs.map(t => t.name), activa: DZ.documentTabs.find(t => t.id === DZ.activeDocumentTab)?.name, hoja: DZ.doc && [DZ.doc.scene.width, DZ.doc.scene.height],
        img: i && [n("x"), n("y"), n("width"), n("height")], opaca: i && !i.getAttribute("opacity"), enPantalla: !!b && b.width > 50 && document.elementsFromPoint(b.x + b.width / 2, b.y + b.height / 2).length > 0, doc: DZ.doc?.path, sucio: !!(DZ.dirty || DZ.doc?.dirty), im: document.querySelectorAll("#dzCanvas > svg image").length }; })()`);
    const activa = (n, cuantas) => esperar(`DZ.documentTabs.length === ${cuantas} && DZ.documentTabs.find(t => t.id === DZ.activeDocumentTab)?.name === ${JSON.stringify(n)} && !!document.querySelector("#dzCanvas > svg image")`);

    // 1. Archivo → Abrir
    await ev(`window.__abrirDialogo = () => ({ path: "C:/mock/foto uno.jpg", name: "foto uno.jpg", imagen: true }); dzSceneOpen()`);
    if (!(await activa("foto uno.jpg", 1))) mal("Archivo → Abrir no abrió la imagen", { e: await estado(), avisos: await ev("__avisos") });
    await w(500);
    let e = await estado();
    if (!e.visible || !e.opaca || !e.enPantalla || e.im !== 1 || JSON.stringify(e.hoja) !== "[1600,900]" || JSON.stringify(e.img) !== "[0,0,1600,900]") mal("la imagen no quedó entera a su tamaño", e);
    if (e.doc || e.sucio) mal("recién abierta no puede estar sucia ni apuntar a un archivo", e);

    // 2. dos juntas, una repetida
    await ev(`window.__pendientes = ["C:/mock/alta.PNG", "C:/mock/foto uno.jpg"]; lowAbrirPendientes()`);
    if (!(await activa("foto uno.jpg", 2))) mal("abrir dos no dejó una solapa por imagen", await estado());
    await ev(`(()=>{ const s = document.querySelector("#dzCanvas > svg:not([id])"); const c = document.createElementNS("http://www.w3.org/2000/svg", "circle"); c.id = "marca"; c.setAttribute("r", 40); c.setAttribute("cx", 100); c.setAttribute("cy", 100); s.querySelector('[data-low-art="line"]').appendChild(c); dzMarkDirty(); dzDocCommit(); return true; })()`);
    await ev(`dzDocumentTabActivate(DZ.documentTabs.find(t => t.name === "alta.PNG").id)`); await w(400);
    e = await estado();
    if (JSON.stringify(e.hoja) !== "[300,700]" || JSON.stringify(e.img) !== "[0,0,300,700]" || await ev(`!!document.querySelector("#marca")`)) mal("al cambiar de solapa no se ve la otra imagen", e);
    await ev(`dzDocumentTabActivate(DZ.documentTabs.find(t => t.name === "foto uno.jpg").id)`); await w(400);
    e = await estado();
    if (!(await ev(`!!document.querySelector("#marca")`)) || e.im !== 1 || !e.sucio) mal("al volver se perdió lo dibujado", e);

    // 5. rescate de lo no guardado
    const resc = await ev(`(async()=>{ dzSceneAutosave(); const id = dzSceneRecoveryIdentity(); const reg = LOW.workspace.sceneRecovery.get(id); return { id, path: reg?.path, marca: JSON.stringify(reg?.content || "").includes("marca") }; })()`);
    if (!resc.marca) mal("lo dibujado no quedó en el rescate", resc);
    await ev(`(async()=>{ window.dzConfirmModal = async () => true; const reg = LOW.workspace.sceneRecovery.get(dzSceneRecoveryIdentity()); const leido = { path: reg.path, name: "x", content: reg.content, rescatado: true };
      await dzDocumentTabClose(DZ.activeDocumentTab); return dzSceneOpen(leido.path, leido); })()`); await w(500);
    e = await estado();
    if (e.activa !== "foto uno.jpg" || e.tabs.length !== 2 || e.doc || !e.sucio || !(await ev(`!!document.querySelector("#marca")`))) mal("el rescate no volvió como estaba", e);

    // 3. guardar pregunta dónde
    const g = await ev(`(async()=>{ const o = api.save_file; let pedido; api.save_file = async (ruta, c, n) => { pedido = { ruta, n, conImagen: c.includes("data:image/jpeg") }; return { path: "C:/mock/foto_uno.low", name: "foto_uno.low", bytes: c.length }; };
      try { await dzSceneSave(); } finally { api.save_file = o; } return { pedido, doc: DZ.doc.path, sucio: !!DZ.doc.dirty }; })()`);
    if (g.pedido?.ruta !== "" || !/\.low$/.test(g.pedido.n) || !g.pedido.conImagen || g.doc !== "C:/mock/foto_uno.low" || g.sucio) mal("guardar no preguntó dónde", g);

    // 4. rota e inexistente
    const antes4 = await estado();
    for (const [ruta, dice] of [["C:/mock/rota.png", "dañado"], ["C:/mock/nada.jpg", "no pude leer"]]) {
      await ev(`__avisos.length = 0; dzSceneOpen(${JSON.stringify(ruta)})`);
      if (!(await esperar(`__avisos.some(t => t.includes(${JSON.stringify(dice)}))`))) mal("no dijo por qué no se abrió " + ruta, await ev("__avisos"));
    }
    const des = await estado();
    if (JSON.stringify(des) !== JSON.stringify(antes4)) mal("una imagen rota cambió lo que se estaba viendo", { antes4, des });
    if (!(await ev(`__log.some(t => /imagen: abierta .*uno\.jpg/.test(t)) && __log.some(t => /imagen: no se abrió .*rota/.test(t))`))) mal("falta el resultado en el log", await ev("__log"));

    // 6. con el editor PDF abierto
    await ev(`(async()=>{ await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "vendor/pdf/pdf-lib.min.js"; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
      const d = await PDFLib.PDFDocument.create(); d.addPage([400, 300]); let t = ""; for (const x of await d.save()) t += String.fromCharCode(x);
      window.__pdfAbrir = (ruta) => ({ name: String(ruta).split("/").pop(), path: ruta, data: btoa(t) }); await dzSceneOpen("C:/mock/plano.pdf"); return true; })()`);
    if (!(await esperar(`LOW.pdf.editor.estado.pags.length === 1 && !document.getElementById("pdfView").hidden`))) mal("el PDF no abrió", {});
    await ev(`dzSceneOpen("C:/mock/foto uno.jpg")`);
    if (!(await esperar(`document.getElementById("pdfView").hidden && !document.getElementById("volverPdf")?.hidden && DZ.documentTabs.length === 3`))) mal("la imagen quedó tapada por el editor PDF", await estado());
    await clic("#volverPdf");
    if (!(await ev(`!document.getElementById("pdfView").hidden && LOW.pdf.editor.estado.pags.length === 1 && document.getElementById("volverPdf").hidden`))) mal("no se pudo volver al PDF", {});

    const errB = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    if (errB.length) mal("errores en la página", errB);
    console.log("E2E abrir imágenes OK");
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
