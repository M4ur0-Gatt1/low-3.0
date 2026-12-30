/* SUMAR UN PDF CON OTRO YA ABIERTO («Abrir con → LOW» de a uno). CDP :9223 +
   mock :8791. Lo que se estaba haciendo con el que estaba no se pierde ni va a
   parar al nuevo, y cada apertura deja su resultado en low.log. */
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const base = process.argv[3] || "http://127.0.0.1:8791/ui/";
const PDF = "JVBERi0xLjcKJcK1wrYKJSBXcml0dGVuIGJ5IE11UERGIDEuMjguNgoKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFIvSW5mbzw8L1Byb2R1Y2VyKE11UERGIDEuMjguNik+Pj4+CmVuZG9iagoKMiAwIG9iago8PC9UeXBlL1BhZ2VzL0NvdW50IDEvS2lkc1s0IDAgUl0+PgplbmRvYmoKCjMgMCBvYmoKPDwvRm9udDw8L2hlbHYgNSAwIFI+Pj4+CmVuZG9iagoKNCAwIG9iago8PC9UeXBlL1BhZ2UvTWVkaWFCb3hbMCAwIDExOTAgODQyXS9Sb3RhdGUgMC9SZXNvdXJjZXMgMyAwIFIvUGFyZW50IDIgMCBSL0NvbnRlbnRzWzYgMCBSIDcgMCBSXT4+CmVuZG9iagoKNSAwIG9iago8PC9UeXBlL0ZvbnQvU3VidHlwZS9UeXBlMS9CYXNlRm9udC9IZWx2ZXRpY2EvRW5jb2RpbmcvV2luQW5zaUVuY29kaW5nPj4KZW5kb2JqCgo2IDAgb2JqCjw8L0xlbmd0aCA3OT4+CnN0cmVhbQoKcQpCVAoxIDAgMCAxIDEwMCA3NDIgVG0KL2hlbHYgNDAgVGYgWzw1MDRjNDE0ZTRmMjA0NDQ1MjA1MDUyNTU0NTQyNDE+XVRKCkVUClEKCmVuZHN0cmVhbQplbmRvYmoKCjcgMCBvYmoKPDwvTGVuZ3RoIDMxPj4Kc3RyZWFtCgpxCjUwIDUwIDEwOTAgNzQyIHJlCmgKMCBHIFMKUQoKZW5kc3RyZWFtCmVuZG9iagoKeHJlZgowIDgKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDQyIDAwMDAwIG4gCjAwMDAwMDAxMjAgMDAwMDAgbiAKMDAwMDAwMDE3MiAwMDAwMCBuIAowMDAwMDAwMjEzIDAwMDAwIG4gCjAwMDAwMDAzMjcgMDAwMDAgbiAKMDAwMDAwMDQxNiAwMDAwMCBuIAowMDAwMDAwNTQ0IDAwMDAwIG4gCgp0cmFpbGVyCjw8L1NpemUgOC9Sb290IDEgMCBSL0lEWzw0REMzQTNDMjk4QzM5RDMyN0UyQTUwQzJCRDUzNzhDMj48OTFGREEwRTRFQzc5OEE4MjM5RkM4OTA4MzRDRTIxN0Q+XT4+CnN0YXJ0eHJlZgo2MjQKJSVFT0YK";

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

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 800, deviceScaleFactor: 1, mobile: false });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `
      try { localStorage.clear(); } catch (e) {}
      window.__abrirAlIniciar = "C:/x/A.pdf";
      window.__pdfAbrir = (ruta) => /roto/.test(ruta) ? { name: "roto.pdf", path: ruta, data: btoa("%PDF-1.4 esto no es un pdf") }
        : /borrado/.test(ruta) ? { error: "el archivo ya no existe" } : { name: ruta.split("/").pop(), path: ruta, data: "${PDF}" };` });
    await send("Page.navigate", { url: base + "index.html?mock=1" });
    const espera = async (expr, que) => { let v = null;
      for (let i = 0; i < 80; i++) { await w(200); v = await ev(expr).catch(() => null); if (v) return v; }
      mal(que, await ev(ESTADO).catch(String)); };
    const ESTADO = `(()=>{ const D = LOW.pdf.editor; return { tabs: D.pestanas.lista.map(t => t.nombre), activa: D.estado.nombre, msg: document.querySelector("#pdfView .pdfv-msg").textContent }; })()`;
    const llega = (...r) => ev(`window.__pendientes = ${JSON.stringify(r)}; window.lowAbrirPendientes(); true`);
    await espera(`LOW.pdf.editor.estado.nombre === "A.pdf" && LOW.pdf.editor.estado.pags.length === 1`, "no abrió el primero");
    await w(500);
    await ev(`(()=>{ window.__log = []; const v = api.log_js; api.log_js = (m) => { window.__log.push(m); return v(m); }; })()`);

    // 1. A medio escribir en A llega B: el texto queda en A, no en B.
    await ev(`LOW.pdf.editor.elegirHerramienta("t"); true`);
    const c = await ev(`(()=>{ const b = LOW.pdf.editor.estado.pags[0].div.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + 200 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: c.x, y: c.y, button: "left", clickCount: 1 });
    await espera(`!!document.querySelector("#pdfView .pdfv-enlinea")`, "la herramienta Texto no abrió el cuadro para escribir");
    await w(150);
    await send("Input.insertText", { text: "a medio escribir" });
    await llega("C:/x/B.pdf");
    await espera(`LOW.pdf.editor.pestanas.lista.length === 2 && LOW.pdf.editor.estado.nombre === "B.pdf" && LOW.pdf.editor.estado.pags.length === 1 && /1 página/.test(document.querySelector("#pdfView .pdfv-msg").textContent)`, "B no se sumó");
    const s1 = await ev(`LOW.pdf.editor.pestanas.lista.map(t => [t.nombre, !!t.sucio, t.deshacer.length])`);
    if (JSON.stringify(s1) !== '[["A.pdf",true,1],["B.pdf",false,0]]') mal("lo que se estaba escribiendo en A no quedó en A", s1);

    // 2. Con el panel de imprimir de B abierto llega C: se cierra y no se
    //    imprime nada (antes quedaba abierto y «Imprimir» mandaba C).
    await ev(`window.__impresiones = []; void LOW.pdf.editor.imprimir(); true`);
    await espera(`!!document.querySelector(".pdfimp")`, "no abrió el panel de imprimir");
    await llega("C:/x/C.pdf");
    await espera(`LOW.pdf.editor.pestanas.lista.length === 3 && LOW.pdf.editor.estado.nombre === "C.pdf"`, "C no se sumó con el panel de imprimir abierto");
    const s2 = await ev(`({ panel: !!document.querySelector(".pdfimp"), impresiones: (window.__impresiones || []).length })`);
    if (s2.panel || s2.impresiones) mal("el panel de imprimir de B quedó abierto sobre C", s2);
    await ev(`void LOW.pdf.editor.imprimir(); true`);
    await espera(`!!document.querySelector(".pdfimp")`, "después no se pudo volver a imprimir");
    await ev(`LOW.pdf.imprimir.cancelar(); true`);

    // 3. Uno roto y uno que ya no está, con otro detrás: se dice por qué, se
    //    vuelve al que se estaba viendo, y el de atrás se abre igual.
    await ev(`LOW.pdf.editor.irAPestana(1)`); await w(400);
    await llega("C:/x/roto.pdf");
    await espera(`/No pude abrir «roto.pdf»/.test(document.querySelector("#pdfView .pdfv-msg").textContent)`, "no avisó que el PDF roto no se abrió");
    let e = await ev(ESTADO);
    if (e.tabs.length !== 3 || e.activa !== "B.pdf") mal("un PDF roto no volvió al que se estaba viendo", e);
    await llega("C:/x/borrado.pdf", "C:/x/D.pdf");
    await espera(`LOW.pdf.editor.pestanas.lista.length === 4 && LOW.pdf.editor.estado.nombre === "D.pdf"`, "un PDF que ya no existe frenó al siguiente");

    // 4. low.log dice qué pasó con cada uno
    await espera(`window.__log.some(m => /D\\.pdf/.test(m))`, "D no dejó su resultado en el log");
    const reg = await ev(`window.__log.filter(m => /^pdf: /.test(m))`);
    for (const re of [/abierto C:\/x\/B\.pdf · 2 pestañas/, /abierto C:\/x\/C\.pdf · 3 pestañas/, /no se abrió C:\/x\/roto\.pdf/, /no se abrió C:\/x\/borrado\.pdf \(el archivo ya no existe\)/, /abierto C:\/x\/D\.pdf · 4 pestañas/])
      if (!reg.some((m) => re.test(m))) mal("el resultado de una apertura no quedó en el log: " + re, reg);
    const errB = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    if (errB.length) mal("errores en la página", errB);
    console.log("E2E SUMAR PDF OK · texto, impresión, rotos y log");
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
