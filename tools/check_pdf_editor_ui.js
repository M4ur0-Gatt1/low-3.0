/* EDITOR PDF EN LA APP (v3.65). CDP :9223 + mock :8791.

   El modelo se prueba aparte (tools/run_pdf_tests.js, sin navegador). Acá, con
   el mouse y el teclado de verdad sobre un PDF armado con pdf-lib en la página
   (un título, un rectángulo azul, un campo de formulario, dos páginas):
   1. Archivo → «Abrir PDF…» abre la pantalla con las dos páginas dibujadas;
   2. arrastrar el rectángulo con Selección lo mueve (y queda elegido);
   3. la herramienta Rectángulo dibuja uno nuevo;
   4. Ctrl+Z saca el rectángulo nuevo, Ctrl+Y lo devuelve;
   5. resaltar: seleccionar texto con la herramienta deja una anotación;
   6. el formulario se llena;
   7. Guardar escribe un PDF que se vuelve a abrir con todo eso;
   8. con la pantalla PDF abierta, las teclas no llegan al estudio 2D. */
const endpoint = "http://127.0.0.1:9223";
const pageUrl = "http://127.0.0.1:8791/ui/index.html?mock=1";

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
  const centro = async (sel) => {
    const r = await ev(`(()=>{ const n = document.querySelector(${JSON.stringify(sel)}); if (!n) return null; n.scrollIntoView({ block: "center" }); const b = n.getBoundingClientRect(); return { x: b.left + Math.min(b.width / 2, 60), y: b.top + b.height / 2 }; })()`);
    if (!r) mal("no está en la pantalla: " + sel, {});
    return r;
  };
  const raton = async (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra });
  const clic = async (sel) => { const r = await centro(sel); await raton("mousePressed", r.x, r.y); await raton("mouseReleased", r.x, r.y); await w(300); };
  const arrastrar = async (a, b) => { await raton("mousePressed", a.x, a.y); for (let k = 1; k <= 6; k++) await raton("mouseMoved", a.x + (b.x - a.x) * k / 6, a.y + (b.y - a.y) * k / 6, { buttons: 1 }); await raton("mouseReleased", b.x, b.y); await w(900); };
  const tecla = async (key, code, mods = 0, text) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, modifiers: mods, text, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0 }); await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers: mods }); await w(700); };
  /** Punto de la pantalla para un punto PDF (x, y) de la página i. */
  const pantalla = (i, x, y) => ev(`(()=>{ const p = LOW.pdf.editor.estado.pags[${i}]; const h = document.querySelector(".pdfv-hojas");
    const q0 = p.vp.convertToViewportPoint(${x}, ${y}), hb = h.getBoundingClientRect(), y0 = p.div.getBoundingClientRect().top + q0[1];
    if (y0 < hb.top + 20 || y0 > hb.bottom - 20) h.scrollTop = p.div.offsetTop + q0[1] - h.clientHeight / 2; const b = p.div.getBoundingClientRect(); const q = p.vp.convertToViewportPoint(${x}, ${y}); return { x: b.left + q[0], y: b.top + q[1] }; })()`);
  const esperar = async (expr, ms = 15000) => { for (let t = 0; t < ms; t += 200) { if (await ev(expr).catch(() => false)) return true; await w(200); } return false; };

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: pageUrl });
    for (let i = 0; i < 80; i++) {
      if (await ev('document.readyState==="complete" && typeof dzDocInit==="function" && !!api && !!window.LOW?.pdf?.editor').catch(() => false)) break;
      await w(250);
    }
    await ev(`(async()=>{ try{localStorage.clear()}catch(e){}
      await openDesign("mock.svg"); await dzDocInit(); await new Promise(r=>setTimeout(r,600));
      await new Promise((ok, mal) => { const s = document.createElement("script"); s.src = "vendor/pdf/pdf-lib.min.js"; s.onload = ok; s.onerror = mal; document.head.appendChild(s); });
      const d = await PDFLib.PDFDocument.create(); const p = d.addPage([400, 300]); const f = await d.embedFont(PDFLib.StandardFonts.Helvetica);
      p.drawText("Titulo de prueba para resaltar", { x: 30, y: 260, size: 16, font: f });
      p.drawRectangle({ x: 40, y: 60, width: 100, height: 60, color: PDFLib.rgb(0.2, 0.4, 0.9) });
      const campo = d.getForm().createTextField("nombre"); campo.addToPage(p, { x: 200, y: 150, width: 150, height: 22 });
      d.addPage([400, 300]).drawText("Pagina dos", { x: 30, y: 260, size: 14, font: f });
      const b = await d.save(); let s = ""; for (const x of b) s += String.fromCharCode(x);
      window.__pdfAbrir = () => ({ name: "prueba.pdf", path: "C:/mock/prueba.pdf", data: btoa(s) });
      return true; })()`);

    // 1. desde el menú Archivo del estudio 2D
    await clic('.dz-menu[data-menu="archivo"]');
    await clic('.dz-menu[data-menu="archivo"] [data-act="pdf-abrir"]');
    if (!(await esperar(`(()=>{ const E = LOW.pdf.editor.estado; return E.pags.length === 2 && !!E.pags[0].vp && !document.getElementById("pdfView").hidden; })()`)))
      mal("no se abrió el PDF desde el menú", await ev(`({ pags: LOW.pdf.editor.estado.pags.length, msg: document.querySelector(".pdfv-msg")?.textContent })`));

    // 2. arrastrar el rectángulo azul (centro 90,90) 60 pt a la derecha
    const k = await ev(`LOW.pdf.editor.estado.pags[0].vp.scale`);
    const a = await pantalla(0, 90, 90);
    await arrastrar(a, { x: a.x + 60 * k, y: a.y });
    const r2 = await ev(`(()=>{ const E = LOW.pdf.editor.estado; const o = E.doc.analizar(0).objetos.find(o => o.tipo === "trazo" && o.relleno && o.relleno[2] > 0.8); return { caja: o && o.caja.map(Math.round), sel: E.sel && E.sel.items.length }; })()`);
    if (!r2.caja || Math.abs(r2.caja[0] - 100) > 2 || Math.abs(r2.caja[1] - 60) > 2) mal("arrastrar no movió el rectángulo 60 pt", r2);
    if (r2.sel !== 1) mal("el rectángulo movido no quedó elegido", r2);

    // 3. rectángulo nuevo
    await tecla("m", "KeyM", 0, "m");
    const n0 = await ev(`LOW.pdf.editor.estado.doc.analizar(0).objetos.length`);
    const b0 = await pantalla(0, 250, 100), b1 = await pantalla(0, 330, 40);
    await arrastrar(b0, b1);
    const n1 = await ev(`LOW.pdf.editor.estado.doc.analizar(0).objetos.length`);
    if (n1 !== n0 + 1) mal("la herramienta Rectángulo no agregó un objeto", { n0, n1 });

    // 4. deshacer / rehacer con el teclado
    await tecla("z", "KeyZ", 2);
    const n2 = await ev(`LOW.pdf.editor.estado.doc.analizar(0).objetos.length`);
    await tecla("y", "KeyY", 2);
    const n3 = await ev(`LOW.pdf.editor.estado.doc.analizar(0).objetos.length`);
    if (n2 !== n0 || n3 !== n1) mal("Ctrl+Z / Ctrl+Y no deshacen y rehacen", { n0, n1, n2, n3 });

    // 5. resaltar el título: seleccionar con el mouse sobre la capa de texto
    await ev(`LOW.pdf.editor.elegirHerramienta("resaltar"), true`);
    await w(300);
    const t0 = await pantalla(0, 32, 265), t1 = await pantalla(0, 200, 265);
    await arrastrar(t0, t1);
    await esperar(`LOW.pdf.editor.estado.doc.anotaciones(0).some(a => a.tipo === "Highlight")`, 4000);
    const anots = await ev(`LOW.pdf.editor.estado.doc.anotaciones(0).map(a => a.tipo)`);
    if (!anots.includes("Highlight")) mal("seleccionar texto con Resaltar no dejó la anotación", anots);

    // 6. el formulario
    await ev(`LOW.pdf.editor.elegirHerramienta("campos"), true`);
    await w(400);
    await clic('.pdfv-pag[data-i="0"] .pdfv-form input[type=text]');
    await send("Input.insertText", { text: "Ana Núñez" });
    await tecla("Enter", "Enter", 0, "\r");
    const campo = await ev(`LOW.pdf.editor.estado.doc.campos()[0].valor`);
    if (campo !== "Ana Núñez") mal("el campo del formulario no se llenó", campo);

    // 7. guardar y volver a abrir lo guardado
    await tecla("s", "KeyS", 2);
    const g = await ev(`(async()=>{ const g = window.__pdfGuardado; if (!g) return null;
      const b = Uint8Array.from(atob(g.data), c => c.charCodeAt(0)); const d = await LOW.pdf.documento.DocPDF.abrir(b);
      return { ruta: g.ruta, pags: d.paginas, anots: d.anotaciones(0).map(a => a.tipo), campo: d.campos()[0].valor, objs: d.analizar(0).objetos.length,
        sucio: LOW.pdf.editor.estado.sucio }; })()`);
    if (!g || g.ruta !== "C:/mock/prueba.pdf" || g.pags !== 2 || !g.anots.includes("Highlight") || g.campo !== "Ana Núñez" || g.objs !== n1 || g.sucio)
      mal("lo guardado no tiene todo", g);

    // 8. las teclas no llegan al 2D de abajo
    const capas0 = await ev(`DZ.doc.scene.layers.length`);
    await ev(`LOW.pdf.editor.elegirHerramienta("sel"), document.activeElement && document.activeElement.blur(), true`);
    await tecla("Delete", "Delete"); await tecla("z", "KeyZ", 2);
    const capas1 = await ev(`DZ.doc.scene.layers.length`);
    if (capas0 !== capas1) mal("una tecla en la pantalla PDF tocó el documento 2D", { capas0, capas1 });

    // 9. imprimir: sale el campo lleno, la página 2 girada cambia de orientación,
    //    una hoja por página a 300 ppp y nada de la interfaz de LOW.
    await tecla("y", "KeyY", 2);                 // el Ctrl+Z del paso 8 vació el campo: rehacer
    const valorImp = await ev(`LOW.pdf.editor.estado.doc.campos()[0].valor`);
    if (valorImp !== "Ana Núñez") mal("Ctrl+Y no rehizo el llenado del campo", valorImp);
    const mini = await ev(`(()=>{ const n = LOW.pdf.editor.estado.pags[1].mini; n.scrollIntoView({ block: "center" }); const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    await raton("mousePressed", mini.x, mini.y); await raton("mouseReleased", mini.x, mini.y); await w(300);
    const antes2 = await ev(`[LOW.pdf.editor.estado.pags[1].w, LOW.pdf.editor.estado.pags[1].h]`);
    await clic('[data-a="rot-der"]');
    if (!(await esperar(`(()=>{ const p = LOW.pdf.editor.estado.pags[1]; return p && p.w === ${antes2[1]} && p.h === ${antes2[0]}; })()`)))
      mal("girar la página 2 no le cambió la orientación", antes2);
    const tamPags = await ev(`LOW.pdf.editor.estado.pags.map(p => [Math.round(p.w), Math.round(p.h)])`);
    await tecla("p", "KeyP", 2);
    // Ctrl+P abre el panel de LOW (pdf-imprimir.js); Enter imprime con lo que muestra
    if (!(await esperar(`!!document.querySelector(".pdfimp")`))) mal("Ctrl+P no abrió el panel de imprimir", {});
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    if (!(await esperar(`window.__pdfImpreso === 1 && document.querySelectorAll("#pdfImprimir img").length === 2`, 30000)))
      mal("Ctrl+P no armó las hojas ni pidió el diálogo de impresión", await ev(`({ impreso: window.__pdfImpreso, hojas: document.querySelectorAll("#pdfImprimir img").length })`));
    const imp = await ev(`(()=>{ const ims = [...document.querySelectorAll("#pdfImprimir img")];
      const cv = document.createElement("canvas"); cv.width = 64; cv.height = 64; const cx = cv.getContext("2d"); cx.drawImage(ims[0], 0, 0, 64, 64);
      const px = cx.getImageData(0, 0, 64, 64).data; let tinta = 0; for (let k = 0; k < px.length; k += 4) if (px[k] < 200) tinta++;
      const k = ims[0].naturalWidth / LOW.pdf.editor.estado.pags[0].w, c2 = document.createElement("canvas");
      c2.width = Math.round(146 * k); c2.height = Math.round(18 * k);
      c2.getContext("2d").drawImage(ims[0], Math.round(202 * k), Math.round((300 - 150 - 20) * k), c2.width, c2.height, 0, 0, c2.width, c2.height);
      const pc = c2.getContext("2d").getImageData(0, 0, c2.width, c2.height).data; let tintaCampo = 0; for (let j = 0; j < pc.length; j += 4) if (pc[j] < 120) tintaCampo++;
      return { px: ims.map(i => [i.naturalWidth, i.naturalHeight]), tinta, tintaCampo, enPantalla: getComputedStyle(document.getElementById("pdfImprimir")).display }; })()`);
    if (imp.enPantalla !== "none") mal("las hojas para imprimir se ven en la pantalla", imp);
    if (imp.tinta < 5) mal("la hoja para imprimir salió en blanco", imp);
    if (imp.tintaCampo < 500) mal("el campo lleno no sale en la hoja impresa", imp);
    imp.px.forEach(([a, b], k) => { const [pw, ph] = tamPags[k];
      if (Math.abs(a - pw * 300 / 72) > 3 || Math.abs(b - ph * 300 / 72) > 3) mal("la hoja no está a 300 ppp con su tamaño", { k, px: imp.px, tamPags }); });
    const pdfImpreso = await send("Page.printToPDF", { preferCSSPageSize: true, printBackground: true });
    const hojasImp = await ev(`(async()=>{ const d = await PDFLib.PDFDocument.load(Uint8Array.from(atob(${JSON.stringify(pdfImpreso.data)}), c => c.charCodeAt(0)));
      return d.getPages().map(p => { const s = p.getSize(); return [Math.round(s.width), Math.round(s.height)]; }); })()`);
    if (JSON.stringify(hojasImp) !== JSON.stringify(tamPags)) mal("lo que sale impreso no son las páginas del PDF con su tamaño", { hojasImp, tamPags });

    const errB = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    if (errB.length) mal("errores en la página", errB);
    console.log("E2E editor PDF OK " + JSON.stringify({ rect: r2.caja, objetos: n1, anots: g.anots, campo: g.campo, impreso: hojasImp }));
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
