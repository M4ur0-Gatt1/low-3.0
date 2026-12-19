/* IMPRIMIR RECUERDA LO DE LA ÚLTIMA VEZ (pdf-imprimir.js). CDP :9223 + mock :8791.

   Pedido del 15-dic-2026: «no guarda la configuración, tengo que reconfigurar
   todas las veces». Ctrl+P abre el panel de LOW con la impresora predeterminada
   la primera vez y con lo de la última vez después; Esc cancela; un rango
   inválido no se manda; Preferencias abre las del driver; el diálogo de
   Windows sigue a mano. Un plano A3 apaisado en A4 sale apaisado. */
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
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.clear(); } catch (e) {}
      window.__pdfAbrir = (ruta) => ({ name: String(ruta).split("/").pop(), path: ruta, data: "${PDF}" });` });
    await send("Page.navigate", { url: base + "index.html?mock=1" });
    for (let i = 0; i < 80; i++) { if (await ev('document.readyState==="complete" && !!window.LOW?.pdf?.imprimir && !!window.LOW?.pdf?.editor').catch(() => false)) break; await w(250); }
    await ev(`(async()=>{ await LOW.pdf.editor.abrir("C:/Planos/EVA PERON - hoja 2 de 4.pdf"); return true; })()`);
    for (let i = 0; i < 40 && !(await ev("LOW.pdf.editor.estado.pags.length === 1")); i++) await w(250);
    const panel = () => ev(`(()=>{ const f = document.querySelector(".pdfimp"); if (!f) return null; const v = (n) => f.elements[n].value;
      return { impresora: v("impresora"), papel: v("papel"), orientacion: v("orientacion"), copias: v("copias"), color: v("color"), duplex: v("duplex"),
        paginas: v("paginas"), papelPdf: f.elements.papel.options[0].textContent, nImp: f.elements.impresora.options.length }; })()`);
    const ctrlP = async () => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: "p", code: "KeyP", windowsVirtualKeyCode: 80, modifiers: 2 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "p", code: "KeyP", modifiers: 2 }); await w(500); };
    const enter = async () => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); await w(300); };
    const impresiones = () => ev("window.__impresiones || []");
    const esperarImpresion = async (n) => { for (let i = 0; i < 80; i++) { if ((await impresiones()).length >= n) return true; await w(250); } return false; };

    // 1. la primera vez: la impresora predeterminada, el papel del PDF (A3) y todo de fábrica
    await ctrlP();
    let p = await panel();
    if (!p) { mal("Ctrl+P no abrió el panel de imprimir", {}); return; }
    if (p.impresora !== "RICOH MP C2004ex PCL 6" || p.nImp !== 4) mal("no propone la impresora predeterminada entre las instaladas", p);
    if (!/A3/.test(p.papelPdf) || p.papel !== "auto" || p.copias !== "1" || p.color !== "color" || p.duplex !== "no") mal("la primera vez no arranca de fábrica con el papel del PDF", p);

    // 2. Esc cancela: no imprime nada
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await w(300);
    if ((await panel()) || (await impresiones()).length) mal("Esc no canceló la impresión", {});

    // 3. elegir otra impresora, A4, 2 copias, B/N, doble faz, «ésta»: imprime con eso
    await ctrlP();
    await ev(`(()=>{ const f = document.querySelector(".pdfimp"); const pon = (n, v) => { f.elements[n].value = v; f.elements[n].dispatchEvent(new Event("change")); };
      pon("impresora", "RICOH MP C2594exJ PCL 6"); pon("papel", "A4"); pon("copias", "2"); pon("color", "bn"); pon("duplex", "largo"); pon("paginas", "actual"); return true; })()`);
    await enter();
    if (!(await esperarImpresion(1))) mal("Enter no imprimió", {});
    const o = (await impresiones())[0] || {};
    if (o.impresora !== "RICOH MP C2594exJ PCL 6" || o.papel !== "A4" || o.copias !== 2 || o.color !== "bn" || o.duplex !== "largo" || o.paginas !== "1"
        || Math.abs(o.ancho - 8.27) > 0.01 || Math.abs(o.alto - 11.69) > 0.01 || o.apaisada !== true) mal("no imprimió con lo elegido", o);
    const hoja = await ev(`(()=>{ const d = document.querySelector("#pdfImprimir .pdf-imp-hoja"); return d ? [parseFloat(d.style.width), parseFloat(d.style.height)] : null; })()`);
    if (!hoja || Math.abs(hoja[0] - 11.69 * 72) > 1 || Math.abs(hoja[1] - 8.27 * 72) > 1) mal("la hoja no se armó en A4 apaisado para un plano apaisado", hoja);

    // 4. LO PEDIDO: la próxima vez el panel viene con lo de la última vez
    for (let i = 0; i < 40 && (await ev("!!LOW.pdf.editor.estado.imprimiendo")); i++) await w(250);
    await ctrlP();
    p = await panel();
    if (!p || p.impresora !== "RICOH MP C2594exJ PCL 6" || p.papel !== "A4" || p.copias !== "2" || p.color !== "bn" || p.duplex !== "largo") mal("no recordó la configuración de la última vez", p);
    if (p && p.paginas !== "todas") mal("las páginas de un trabajo no se recuerdan para el siguiente", p);
    if (process.env.LOW_CAPTURA) require("fs").writeFileSync(process.env.LOW_CAPTURA, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));

    // 5. un rango mal escrito no se manda
    await ev(`(()=>{ const f = document.querySelector(".pdfimp"); f.elements.paginas.value = "rango"; f.elements.paginas.dispatchEvent(new Event("change")); f.elements.rango.value = "1-9"; return true; })()`);
    await ev(`document.querySelector(".pdfimp button[type=submit]").click(); true`); await w(300);
    if ((await impresiones()).length !== 1 || !(await ev(`!document.querySelector(".pdfimp-error").hidden`))) mal("mandó un rango de páginas inválido", await impresiones());

    // 6. Preferencias de la impresora: abre las del driver de la elegida
    await ev(`document.querySelector('.pdfimp [data-imp="pref"]').click(); true`); await w(200);
    if (JSON.stringify(await ev("window.__prefsImpresora || []")) !== JSON.stringify(["RICOH MP C2594exJ PCL 6"])) mal("Preferencias no abrió las de la impresora elegida", await ev("window.__prefsImpresora"));

    // 7. Diálogo de Windows sigue a mano (sin opciones: el de siempre)
    await ev(`document.querySelector('.pdfimp [data-imp="sistema"]').click(); true`);
    if (!(await esperarImpresion(2)) || (await impresiones())[1] !== null) mal("«Diálogo de Windows…» no pidió el diálogo del sistema", await impresiones());

    // 8. Guardar como PDF (19-dic-2026): primero en la lista, apaga lo que no va en un archivo
    await ctrlP();
    const pdf0 = await ev(`(()=>{ const f = document.querySelector(".pdfimp"); const o = f.elements.impresora.options[0];
      f.elements.impresora.value = ":pdf"; f.elements.impresora.dispatchEvent(new Event("change"));
      return { primera: o.value + "|" + o.textContent, apagados: ["copias", "color", "duplex"].every((n) => f.elements[n].disabled),
        pref: f.querySelector('[data-imp="pref"]').hidden, boton: f.querySelector("button[type=submit]").textContent }; })()`);
    if (pdf0.primera !== ":pdf|Guardar como PDF" || !pdf0.apagados || !pdf0.pref || pdf0.boton !== "Guardar PDF…") mal("«Guardar como PDF» no está bien en el panel", pdf0);
    await enter();
    if (!(await esperarImpresion(3))) mal("Guardar PDF no mandó nada", {});
    const op = (await impresiones())[2] || {};
    if (op.impresora !== ":pdf" || op.nombre !== "EVA PERON - hoja 2 de 4 (impreso)") mal("no pidió el PDF con el nombre del documento", op);
    for (let i = 0; i < 40 && !/Guardado: EVA PERON/.test(await ev("document.body.innerText")); i++) await w(250);
    if (!/Guardado: EVA PERON - hoja 2 de 4 \(impreso\)\.pdf/.test(await ev("document.body.innerText"))) mal("no avisó dónde quedó el PDF", {});
    for (let i = 0; i < 40 && (await ev("!!LOW.pdf.editor.estado.imprimiendo")); i++) await w(250);
    await ctrlP();
    const pdf1 = await panel();
    if (!pdf1 || pdf1.impresora !== ":pdf") mal("no recordó «Guardar como PDF»", pdf1);
    if (process.env.LOW_CAPTURA_PDF) require("fs").writeFileSync(process.env.LOW_CAPTURA_PDF, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await w(300);

    const errB = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    if (errB.length) mal("errores en la página", errB);
    console.log("E2E IMPRIMIR RECORDADO OK");
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
