/* UN PDF CON EL QUE SE ABRE LOW («Abrir con → LOW», doble clic) se ve en el
   editor PDF, no queda tapado por la pantalla inicial. CDP :9223 + mock :8791.

   El puente entrega la ruta en get_state().open_file. Antes, init() lanzaba la
   apertura y enseguida mostraba la pantalla inicial, que quedaba encima.
   Se mide lo que se VE: el punto del medio de la ventana cae en el editor PDF. */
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
  const clic = async (sel) => {
    const r = await ev(`(()=>{ const n = document.querySelector(${JSON.stringify(sel)}); if (!n) return null; n.scrollIntoView({ block: "center" }); const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (!r) mal("no está en la pantalla: " + sel, {});
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
    await w(250);
  };

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 800, deviceScaleFactor: 1, mobile: false });
    const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `
      try { localStorage.clear(); } catch (e) {}
      window.__abrirAlIniciar = "C:/Planos finales/EVA PERON - 4to piso - hoja 1 de 4 (izquierda).pdf";
      window.__pdfAbrir = (ruta) => { (window.__pdfRutas = window.__pdfRutas || []).push(ruta); return { name: String(ruta).split("/").pop(), path: ruta, data: "${PDF}" }; };` });
    await send("Page.navigate", { url: base + "index.html?mock=1" });
    let v = null;
    for (let i = 0; i < 60; i++) {
      await w(500);
      v = await ev(`(()=>{ const E = window.LOW?.pdf?.editor?.estado; const vista = document.getElementById("pdfView");
        const enMedio = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        return { pags: E?.pags?.length || 0, visible: !!vista && !vista.hidden, arriba: !!vista && vista.contains(enMedio),
          tapa: enMedio ? (enMedio.id || enMedio.className || enMedio.tagName) : null, rutas: window.__pdfRutas || [] }; })()`).catch(() => null);
      if (v && v.pags === 1 && v.visible && v.arriba) break;
    }
    if (!v || v.pags !== 1) mal("el PDF con el que se abrió LOW no se cargó", v);
    else if (!v.visible || !v.arriba) mal("el PDF se cargó pero no se ve: lo tapa la pantalla inicial", v);
    if (v && v.rutas[0] !== "C:/Planos finales/EVA PERON - 4to piso - hoja 1 de 4 (izquierda).pdf") mal("no abrió la ruta que dio Windows", v);
    // y queda en pantalla un rato después (nada lo tapa más tarde)
    await w(2500);
    const luego = await ev(`(()=>{ const vista = document.getElementById("pdfView"); return !!vista && !vista.hidden && vista.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)); })()`);
    if (!luego) mal("el PDF se vio y después lo tapó otra cosa", {});
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });

    // UNA VENTANA: las otras 3 hojas llegan de los LOW que Windows arrancó
    // después; cada una suma una pestaña, en orden, sin reemplazar a nadie.
    const hoja = (k) => "C:/Planos finales/EVA PERON - 4to piso - hoja " + k + " de 4.pdf";
    await ev(`window.__pendientes = [${[3, 2, 4].map((k) => JSON.stringify(hoja(k))).join(",")}]; window.lowAbrirPendientes(); true`);
    const pest = () => ev(`(()=>{ const P = LOW.pdf.editor.pestanas; const b = document.querySelector("#pdfView .pdfv-pestanas");
      return { n: P.lista.length, activa: P.activa, nombres: [...b.querySelectorAll(".pdfv-pest span")].map(x => x.textContent), barra: !b.hidden,
        nombre: LOW.pdf.editor.estado.nombre, pags: LOW.pdf.editor.estado.pags.length }; })()`);
    let t = null;
    for (let i = 0; i < 40; i++) { await w(250); t = await pest(); if (t.n === 4 && t.nombres.length === 4 && /hoja 4/.test(t.nombre)) break; }
    if (!t || t.n !== 4 || !t.barra) mal("las 4 hojas no quedaron en 4 pestañas", t);
    else if (![1, 2, 3, 4].every((k, i) => new RegExp("hoja " + k + " de 4").test(t.nombres[i])) || t.activa !== 3) mal("las pestañas no quedaron en orden de hoja (llegaron 1, 3, 2, 4)", t);

    // cambiar de pestaña muestra ESE documento; un cambio sin guardar se conserva
    await ev(`(async()=>{ await LOW.pdf.editor.irAPestana(1); LOW.pdf.editor.estado.sucio = true; await LOW.pdf.editor.irAPestana(0); await LOW.pdf.editor.irAPestana(1); return true; })()`);
    t = await pest();
    if (t.activa !== 1 || !/hoja 2 de 4/.test(t.nombre) || t.pags !== 1) mal("cambiar de pestaña no mostró ese PDF", t);
    if (!(await ev(`LOW.pdf.editor.estado.sucio === true && /● /.test(document.querySelectorAll("#pdfView .pdfv-pest span")[1].textContent)`))) mal("se perdió la marca de cambios sin guardar al cambiar de pestaña", t);
    await ev(`LOW.pdf.editor.estado.sucio = false; true`);

    // abrir uno que ya está abierto va a su pestaña, no lo duplica
    await ev(`window.__pendientes = [${JSON.stringify(hoja(3))}]; window.lowAbrirPendientes(); true`);
    await w(800);
    t = await pest();
    if (t.n !== 4 || t.activa !== 2) mal("reabrir una hoja abierta la duplicó en vez de ir a su pestaña", t);

    // el ✕ de una pestaña cierra sólo ésa
    await ev(`document.querySelectorAll("#pdfView [data-cerrar-pest]")[2].click(); true`);
    await w(800);
    t = await pest();
    if (t.n !== 3 || t.nombres.some((x) => /hoja 3 de 4/.test(x))) mal("cerrar una pestaña no la sacó", t);
    if (!(t.pags === 1 && t.activa >= 0)) mal("al cerrar la pestaña activa no se mostró otra", t);

    // el ✕ de la barra cierra todos y vuelve a LOW
    await ev(`(async()=>{ await LOW.pdf.editor.cerrar(); return true; })()`);
    await w(300);
    const fin = await ev(`({ oculto: document.getElementById("pdfView").hidden, n: LOW.pdf.editor.pestanas.lista.length })`);
    if (!fin.oculto || fin.n !== 0) mal("el ✕ de la barra no cerró todos los PDF", fin);
    const errB = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    if (errB.length) mal("errores en la página", errB);
    console.log("E2E PDF AL INICIAR OK · 4 hojas en pestañas " + JSON.stringify(v));
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
