/* ABRIR IMÁGENES: LOS BORDES. CDP :9223 + mock :8791.

   Lo que marcó la revisión del 31-dic-2026, con la app andando:
   1. Guardar una solapa y cambiar a otra antes de que el disco conteste: el
      resultado es de la que se guardó, nunca de la que quedó a la vista.
   2. Con un PDF abierto, la pregunta del rescate se ve y se puede contestar.
   3. Una imagen y un .low con rescate, juntos: una pregunta por vez.
   4. Después de un SVG con origen corrido, la imagen se ve (hoja desde 0,0).
   5. En el espacio Animación, la línea de tiempo queda armada.
   6. Reabrir la que ya está abierta la trae a la vista desde otra pantalla.
   7. Una imagen de 8 px da una hoja de 16, no de 1920. */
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
      const M = { "C:/mock/foto uno.jpg": hacer(1600, 900, "image/jpeg", "#c02020"), "C:/mock/alta.PNG": hacer(300, 700, "image/png", "#2040c0"), "C:/mock/otra.png": hacer(640, 480, "image/png", "#a0a"), "C:/mock/resc.png": hacer(320, 200, "image/png", "#0aa"), "C:/mock/mini.png": hacer(8, 8, "image/png", "#0a0") };
      window.__imagenAbrir = (ruta) => M[ruta] ? { path: ruta, name: ruta.split("/").pop(), data: M[ruta] } : { error: "no pude leer " + ruta };
      window.__avisos = []; window.dzNotice = async (t) => { __avisos.push(t); };
      window.__log = []; const lj = api.log_js; api.log_js = (t) => { __log.push(String(t)); return lj?.(t); };
      return true; })()`);
    const fallas = [], ver = (n, ok, d) => { console.log((ok ? "  ok    " : "  FALLA ") + n + (ok ? "" : " :: " + JSON.stringify(d))); if (!ok) fallas.push(n); };
    const caso = async (n, f) => { try { await f(); } catch (e) { ver(n, false, String(e.message || e).slice(0, 300)); } };
    const abierta = (n) => esperar(`DZ.documentTabs.find(t => t.id === DZ.activeDocumentTab)?.name === ${JSON.stringify(n)} && !!document.querySelector("#dzCanvas > svg image")`, 6000);
    const abrir = async (n) => { await ev(`dzSceneOpen("C:/mock/${n}")`); if (!(await abierta(n))) throw Error("no abrió " + n); await w(200); };
    const marcar = () => ev(`(()=>{ const s = document.querySelector("#dzCanvas > svg:not([id])"); const c = document.createElementNS("http://www.w3.org/2000/svg", "circle"); c.setAttribute("class", "marca"); c.setAttribute("r", 40); s.querySelector('[data-low-art="line"]').appendChild(c); dzMarkDirty(); dzDocCommit(); return true; })()`);

    await caso("7 imagen de 8 px", async () => { await abrir("mini.png"); const h = await ev("[DZ.doc.scene.width, DZ.doc.scene.height]"); ver("7 imagen de 8 px", h[0] === 16 && h[1] === 16, h); });

    await caso("1 guardado cruzado", async () => {
      await abrir("foto uno.jpg"); await marcar();
      const r = await ev(`(async()=>{ const o = api.save_file, a = DZ.doc, ta = dzDocumentTabCurrent(); let soltar; api.save_file = () => new Promise(k => { soltar = () => k({ path: "C:/mock/A.low", name: "A.low", bytes: 9 }); });
        const g = dzSceneSave(); await dzSceneOpen("C:/mock/alta.PNG"); for (let i = 0; i < 50 && DZ.doc === a; i++) await new Promise(k => setTimeout(k, 50));
        const b = DZ.doc, tb = dzDocumentTabCurrent(), clave = tb.path; b.dirty = true; DZ.dirty = true; soltar(); await g; api.save_file = o;
        const x = { cambio: a !== b, a: a.path, aSucio: a.dirty, ta: ta.path, taSucio: ta.dirty, b: b.path, bSucio: b.dirty && DZ.dirty, tb: tb.path === clave }; b.dirty = false; DZ.dirty = false; return x; })()`);
      ver("1 guardado cruzado", r.cambio && r.a === "C:/mock/A.low" && !r.aSucio && r.ta === "C:/mock/A.low" && !r.taSucio && r.b == null && r.bSucio && r.tb, r);
    });

    await caso("6 reabrir desde otra pantalla", async () => {
      await abrir("alta.PNG"); await ev(`document.querySelector("#designView").hidden = true`);
      await ev(`dzSceneOpen("C:/mock/alta.PNG")`); await w(400);
      ver("6 reabrir desde otra pantalla", await ev(`!document.querySelector("#designView").hidden`), "sigue oculta");
    });

    await caso("4 origen del SVG anterior", async () => {
      await ev(`(()=>{ document.querySelector("#dzCanvas > svg:not([id])").setAttribute("viewBox", "2000 2000 500 500"); return true; })()`);
      await ev(`dzDocumentTabClose(DZ.documentTabs.find(t => t.name === "mini.png").id)`); await w(300);
      await ev(`document.querySelector("#dzCanvas > svg:not([id])")?.setAttribute("viewBox", "2000 2000 500 500")`);
      await abrir("mini.png"); const v = await ev(`document.querySelector("#dzCanvas > svg:not([id])").getAttribute("viewBox")`);
      ver("4 origen del SVG anterior", v === "0 0 16 16", v);
    });

    await caso("5 línea de tiempo", async () => {
      await ev(`LOW.workspace.workspaces.activate("animation", window.dzWsAplicar)`); await w(700);
      const antes = await ev("!!DZ.tlView"); await abrir("otra.png"); await w(600);
      const r = await ev(`({ vista: !!DZ.tlView, delDoc: DZ.tlView?.doc === DZ.doc })`);
      ver("5 línea de tiempo", antes && r.vista && r.delDoc, { antes, ...r });
    });

    // un rescate de verdad: se dibuja, se guarda el punto y se cierra la solapa
    const dejarRescate = async (n) => { await abrir(n); await marcar();
      await ev(`(async()=>{ dzSceneAutosave(); const id = dzSceneRecoveryIdentity(), reg = JSON.parse(JSON.stringify(LOW.workspace.sceneRecovery.get(id))); const c = window.dzConfirmModal; window.dzConfirmModal = async () => true; await dzDocumentTabClose(DZ.activeDocumentTab); window.dzConfirmModal = c;
        LOW.workspace.sceneRecovery.saveNow(id, reg.content, { path: reg.path, name: reg.name }); return !!LOW.workspace.sceneRecovery.get(id); })()`); };

    await caso("3 dos rescates juntos", async () => {
      await dejarRescate("resc.png");
      const r = await ev(`(async()=>{ const S = LOW.workspace.sceneRecovery, doc = new LOW.animation.LowDoc(), vacio = JSON.stringify(doc.toJSON()); const con = JSON.parse(JSON.stringify(S.get(S.identity({ path: "imagen:C:/mock/resc.png.low" })).content));
        S.saveNow(S.identity({ path: "C:/mock/e.low" }), con, { path: "C:/mock/e.low", name: "e" });
        const oo = api.open_file, oc = window.dzConfirmModal; api.open_file = async (p) => ({ path: p, name: "e.low", content: vacio });
        let a = 0, max = 0, n = 0; window.dzConfirmModal = async () => { a++; n++; max = Math.max(max, a); await new Promise(k => setTimeout(k, 900)); a--; return true; };
        window.__pendientes = ["C:/mock/resc.png", "C:/mock/e.low"]; await lowAbrirPendientes(); for (let i = 0; i < 40 && (n < 2 || a); i++) await new Promise(k => setTimeout(k, 100));
        await new Promise(k => setTimeout(k, 300)); api.open_file = oo; window.dzConfirmModal = oc; return { n, max, tabs: DZ.documentTabs.map(t => t.name) }; })()`);
      ver("3 dos rescates juntos", r.n === 2 && r.max === 1, r);
    });

    await caso("2 la pregunta con un PDF abierto", async () => {
      await dejarRescate("otra.png");
      await ev(`(async()=>{ await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "vendor/pdf/pdf-lib.min.js"; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
        const d = await PDFLib.PDFDocument.create(); d.addPage([400, 300]); let t = ""; for (const x of await d.save()) t += String.fromCharCode(x);
        window.__pdfAbrir = (ruta) => ({ name: String(ruta).split("/").pop(), path: ruta, data: btoa(t) }); await dzSceneOpen("C:/mock/plano.pdf"); return true; })()`);
      if (!(await esperar(`LOW.pdf.editor.estado.pags.length === 1 && !document.getElementById("pdfView").hidden`))) throw Error("el PDF no abrió");
      ev(`dzSceneOpen("C:/mock/otra.png")`).catch(() => {});
      if (!(await esperar(`!!document.querySelector("#dzCfOk")`, 6000))) throw Error("no preguntó");
      await w(300);
      const visible = await ev(`(()=>{ const b = document.querySelector("#dzCfOk"), r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; })()`);
      if (visible) await clic("#dzCfOk"); else await ev(`document.querySelector("#dzCfOk").click()`);
      const abrio = await abierta("otra.png");
      ver("2 la pregunta con un PDF abierto", visible && abrio && await ev(`!!document.querySelector("#dzCanvas .marca") && !document.getElementById("volverPdf").hidden`), { visible, abrio });
    });

    const errB = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    if (errB.length) mal("errores en la página", errB);
    if (fallas.length) mal("bordes de abrir imágenes", fallas);
    console.log("E2E bordes de abrir imágenes OK");
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
