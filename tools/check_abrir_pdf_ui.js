/* ABRIR UN PDF DESDE «ABRIR DOCUMENTO» (v3.66.1). CDP :9223 + mock :8791.

   Informe de Mauro (dic-2026): Archivo → Abrir documento… (Ctrl+O) con un PDF
   decía «No pude abrir el documento: Unexpected token '%', "%PDF-1.4"… is not
   valid JSON». El diálogo no filtraba y todo iba al lector de .low.

   1. Archivo → Abrir documento… pide el diálogo «documento» (que filtra .low y
      PDF) y un PDF elegido ahí lo abre el EDITOR PDF, sin el error.
   2. «Abrir con → LOW» en un PDF (la ruta llega al arrancar) también.
   3. Un PDF que llega como texto (filtro «Todos los archivos», o sin la marca
      `pdf`) se reconoce por el «%PDF-» del principio.
   4. Un .low sigue abriéndose como documento de animación. */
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
  const avisos = () => ev(`[...document.querySelectorAll("body *")].filter(n => n.children.length === 0 && /No pude abrir el documento|is not valid JSON/.test(n.textContent)).map(n => n.textContent).slice(0, 3)`);
  const pdfAbierto = (ruta) => esperar(`(()=>{ const E = LOW.pdf.editor.estado; return E.pags.length === 1 && !document.getElementById("pdfView").hidden && (window.__pdfRutas || []).at(-1) === ${JSON.stringify(ruta)}; })()`);
  const cerrarPdf = () => ev(`(async()=>{ await LOW.pdf.editor.cerrar(); await new Promise(r => setTimeout(r, 300)); return document.getElementById("pdfView")?.hidden !== false; })()`);

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: base + "index.html?mock=1" });
    for (let i = 0; i < 80; i++) { if (await ev('document.readyState==="complete" && typeof dzSceneOpen==="function" && !!window.LOW?.pdf?.editor').catch(() => false)) break; await w(250); }
    await ev(`(async()=>{ try{localStorage.clear()}catch(e){}
      await openDesign("mock.svg"); await dzDocInit(); await new Promise(r=>setTimeout(r,600));
      await new Promise((ok, mal) => { const s = document.createElement("script"); s.src = "vendor/pdf/pdf-lib.min.js"; s.onload = ok; s.onerror = mal; document.head.appendChild(s); });
      const d = await PDFLib.PDFDocument.create(); const p = d.addPage([400, 300]); const f = await d.embedFont(PDFLib.StandardFonts.Helvetica);
      p.drawText("Un PDF abierto desde Abrir documento", { x: 30, y: 260, size: 14, font: f });
      const b = await d.save(); let s = ""; for (const x of b) s += String.fromCharCode(x);
      window.__pdfTexto = s;
      window.__pdfAbrir = (ruta) => { (window.__pdfRutas = window.__pdfRutas || []).push(ruta); return { name: String(ruta).split("/").pop(), path: ruta, data: btoa(s) }; };
      return true; })()`);

    // 1. Archivo → Abrir documento… con un PDF
    await ev(`window.__abrirDialogo = () => ({ path: "C:/mock/informe.pdf", name: "informe.pdf", pdf: true }); true`);
    await clic('.dz-menu[data-menu="archivo"]');
    await clic('.dz-menu[data-menu="archivo"] [data-act="escena-abrir"]');
    if (!(await pdfAbierto("C:/mock/informe.pdf"))) mal("Abrir documento con un PDF no lo abrió en el editor PDF", { avisos: await avisos(), rutas: await ev("window.__pdfRutas || []") });
    if ((await ev("window.__dialogos.at(-1)")) !== "documento") mal("Abrir documento no pidió el diálogo filtrado", await ev("window.__dialogos"));
    if ((await avisos()).length) mal("quedó el aviso de JSON inválido", await avisos());
    if (!(await cerrarPdf())) mal("el editor PDF no se cerró", {});

    // 2. «Abrir con → LOW»: la ruta llega sola
    const ok2 = await ev(`dzSceneOpen("C:/mock/carta.PDF")`);
    if (!ok2 || !(await pdfAbierto("C:/mock/carta.PDF"))) mal("abrir un .PDF por ruta no fue al editor PDF", { ok2, avisos: await avisos() });
    await cerrarPdf();

    // 3. un PDF que llega como texto, sin marca
    await ev(`window.__abrirDialogo = () => ({ path: "C:/mock/sin-extension", name: "sin-extension", content: window.__pdfTexto }); true`);
    const ok3 = await ev(`dzSceneOpen()`);
    if (!ok3 || !(await pdfAbierto("C:/mock/sin-extension"))) mal("un PDF sin extensión no se reconoció por %PDF-", { ok3, avisos: await avisos() });
    await cerrarPdf();

    // 4. un .low sigue siendo un documento de animación
    const low = await ev(`(async()=>{ const d = new LOW.animation.LowDoc(); d.scene.name = "Corto de prueba";
      window.__abrirDialogo = () => ({ path: "C:/mock/corto.low", name: "corto.low", content: JSON.stringify(d.toJSON()) });
      const ok = await dzSceneOpen(); await new Promise(r => setTimeout(r, 400));
      return { ok, path: DZ.doc && DZ.doc.path, pdfs: (window.__pdfRutas || []).length }; })()`);
    if (!low.ok || low.path !== "C:/mock/corto.low" || low.pdfs !== 3) mal("un .low dejó de abrirse como documento", low);

    const errB = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    if (errB.length) mal("errores en la página", errB);
    console.log("E2E abrir PDF desde Abrir documento OK " + JSON.stringify({ rutas: await ev("window.__pdfRutas"), dialogos: await ev("window.__dialogos") }));
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
