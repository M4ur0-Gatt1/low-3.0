/* E2E: DEL GUION AL STORYBOARD (panels/guion-panel.js) en la página real.

   1. Ventana → «Del guion al storyboard…» con el mouse abre la ventana.
   2. Abrir un PDF de guion: el texto llega al cuadro (pdf.js, con los
      renglones y el aire entre bloques que necesita el desglose).
   3. «Armar guion técnico» con IA pero sin proveedor: sale el desglose
      básico y avisa que es un borrador; la tabla tiene un plano por acción y
      por réplica.
   4. Con la IA respondiendo: el pedido lleva el texto, el detalle y los fps;
      la tabla muestra lo que armó la IA, pasado en limpio.
   5. Se corrige un plano en la tabla y «Crear storyboard» mete un panel por
      plano en el documento, con lo corregido; el storyboard se abre; un solo
      Ctrl+Z los saca.
   6. Las salidas: guion técnico en PDF, planilla CSV y páginas del
      storyboard en PDF, también desde el panel del storyboard.
*/
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const base = process.argv[3] || "http://127.0.0.1:8791/ui/";
const PDFLib = require("../ui/vendor/pdf/pdf-lib.min.js");

async function pdfDeGuion() {
  const pdf = await PDFLib.PDFDocument.create();
  const f = await pdf.embedFont(PDFLib.StandardFonts.Courier);
  const p = pdf.addPage([595, 842]);
  ["INT. COCINA - NOCHE", "", "Ana pone la pava al fuego.", "", "ANA", "Ya es tarde."]
    .forEach((l, i) => p.drawText(l, { x: 72, y: 770 - i * 14, size: 12, font: f }));
  return Buffer.from(await pdf.save()).toString("base64");
}

const GUION = `ESCENA 1. EXT. PLAZA - NOCHE

La plaza vacía. Las luces se apagan.

ROSA camina con un bolso.

ROSA
Treinta años y nadie vino.

TOMÁS
Yo vine.

CORTE A:

INT. CINE - NOCHE

Rosa enciende el proyector.`;

const IA = { guion: { titulo: "La última función", escenas: [
  { encabezado: "EXT. PLAZA - NOCHE", planos: [
    { tipo: "gran plano general", angulo: "picado", movimiento: "grúa descendente", accion: "La plaza vacía; las luces se apagan.", duracion: 5 },
    { tipo: "PP", personaje: "ROSA", dialogo: "Treinta años y nadie vino.", duracion: 3 },
    { tipo: "contraplano: PP", personaje: "TOMÁS", dialogo: "Yo vine.", duracion: 2, transicion: "corte" }] },
  { encabezado: "INT. CINE - NOCHE", planos: [{ tipo: "plano detalle", accion: "La mano de Rosa enciende el proyector.", duracion: 2.5 }] }] } };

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
  /** Un clic de verdad (eventos del navegador, no .click()) en el centro del elemento. */
  const clic = async (sel) => {
    const r = await ev(`(()=>{ const n = document.querySelector(${JSON.stringify(sel)}); if (!n) return null; n.scrollIntoView({ block: "center" }); const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (!r) mal("no está en la pantalla: " + sel, {});
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
    await w(250);
  };
  const botonDe = (texto) => `[...document.querySelectorAll("#dzGuionTecnico button")].find(b => b.textContent.trim() === ${JSON.stringify(texto)})`;
  const apretar = async (texto) => {
    const ok = await ev(`(()=>{ const b = ${botonDe(texto)}; if (!b) return false; b.setAttribute("data-prueba", "1"); return true; })()`);
    if (!ok) mal("no está el botón «" + texto + "»", {});
    await clic('#dzGuionTecnico button[data-prueba="1"]');
    await ev(`document.querySelector('#dzGuionTecnico button[data-prueba="1"]')?.removeAttribute("data-prueba")`);
  };
  const esperar = async (expr, que, ms = 20000) => {
    for (let t = 0; t < ms; t += 200) { if (await ev(expr).catch(() => false)) return; await w(200); }
    mal("no llegó: " + que, await ev(`(document.querySelector("#dzGuionTecnico .gt-aviso")||{}).textContent`).catch(() => ""));
  };
  const tabla = () => ev(`(()=>[...document.querySelectorAll("#dzGuionTecnico tr.gt-plano")].map(tr => ({ n: tr.dataset.plano,
    tipo: tr.querySelector("select").value, angulo: tr.querySelectorAll("select")[1].value })))()`);
  const aviso = () => ev(`(document.querySelector("#dzGuionTecnico .gt-aviso")||{}).textContent || ""`);

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: base + "index.html?mock=1" });
    for (let i = 0; i < 90; i++) { if (await ev('document.readyState==="complete"&&typeof dzMenuAction==="function"&&!!api&&!!window.LOW?.guionPanel').catch(() => false)) break; await w(400); }
    await ev(`(async()=>{ try{localStorage.clear()}catch(e){} dzMenuAction("nuevo"); await new Promise(r=>setTimeout(r,2800)); if (typeof closeL3d==="function") closeL3d(); return true; })()`);

    // 1. desde el menú Ventana
    await clic('.dz-menu[data-menu="ventana"]');
    await clic('.dz-menu[data-menu="ventana"] [data-act="guion-tecnico"]');
    await w(300);
    if (!(await ev(`!!document.querySelector("#dzGuionTecnico .gt-area")`))) mal("Ventana → Del guion al storyboard no abrió la ventana", {});

    // 2. abrir un PDF
    await ev(`window.__guionArchivo = { name: "cocina.pdf", pdf_b64: ${JSON.stringify(await pdfDeGuion())} }; true`);
    await apretar("Abrir archivo…");
    await esperar(`/pava/.test(document.querySelector("#dzGuionTecnico .gt-area")?.value || "")`, "el texto del PDF");
    const delPdf = await ev(`document.querySelector("#dzGuionTecnico .gt-area").value`);
    if (!/INT\. COCINA - NOCHE\s*\n\s*\n\s*Ana pone la pava/.test(delPdf) || !/ANA\s*\nYa es tarde/.test(delPdf))
      mal("el PDF no llegó con sus renglones y el aire entre bloques", delPdf);
    const g0 = await ev(`(()=>{ const g = LOW.storyboard.guionTecnico.desglosar(document.querySelector("#dzGuionTecnico .gt-area").value); return LOW.storyboard.guionTecnico.resumen(g); })()`);
    if (g0.escenas !== 1 || g0.planos !== 2) mal("el texto del PDF no se desglosa en una escena con dos planos", g0);

    // 3. sin proveedor de IA: el desglose, avisando
    await ev(`(()=>{ const a = document.querySelector("#dzGuionTecnico .gt-area"); a.value = ${JSON.stringify(GUION)}; a.dispatchEvent(new Event("input")); return true; })()`);
    await apretar("Armar guion técnico");
    await esperar(`document.querySelectorAll("#dzGuionTecnico tr.gt-plano").length > 0`, "la tabla del desglose");
    let filas = await tabla();
    if (filas.length !== 5) mal("el desglose tiene que dar 5 planos (situación, acción, dos réplicas y la escena 2)", filas);
    if (!/desglose básico/.test(await aviso()) || !/proveedor/.test(await aviso())) mal("no avisa que es un desglose sin IA y por qué", await aviso());
    if (filas[0].n !== "1.1" || filas[0].tipo !== "plano-general" || filas[4].n !== "2.1") mal("la tabla no numera por escena", filas);

    // 4. con la IA respondiendo
    await ev(`window.__guionIA = ${JSON.stringify(IA)}; window.__guionPedidos = []; true`);
    await apretar("← Guion");
    await ev(`(()=>{ const s = document.querySelector("#dzGuionTecnico .gt-detalle"); s.value = "mas"; s.dispatchEvent(new Event("change")); return true; })()`);
    await apretar("Armar guion técnico");
    await esperar(`/con la IA/.test(document.querySelector("#dzGuionTecnico .gt-aviso")?.textContent || "")`, "el guion técnico de la IA");
    const pedido = await ev(`window.__guionPedidos[0]`);
    if (!pedido || !/Treinta años/.test(pedido.texto) || pedido.opciones.detalle !== "mas" || pedido.opciones.fps !== (await ev("DZ.doc.scene.fps")))
      mal("el pedido a la IA no lleva el texto, el detalle y los fps", pedido);
    filas = await tabla();
    const esperado = [["1.1", "gran-plano-general", "picado"], ["1.2", "primer-plano", "nivel"], ["1.3", "primer-plano", "nivel"], ["2.1", "primerisimo-primer-plano", "nivel"]];
    if (JSON.stringify(filas.map((f) => [f.n, f.tipo, f.angulo])) !== JSON.stringify(esperado)) mal("la tabla no muestra lo de la IA pasado en limpio", filas);

    // 5. corregir y crear el storyboard
    await ev(`(()=>{ const s = document.querySelector('#dzGuionTecnico tr.gt-plano[data-plano="1.2"] select'); s.value = "plano-medio"; s.dispatchEvent(new Event("change"));
      const d = document.querySelector('#dzGuionTecnico tr.gt-plano[data-plano="1.2"] input[type="number"]'); d.value = "4"; d.dispatchEvent(new Event("input")); return true; })()`);
    const antes = await ev("DZ.doc.scene.storyboard.boards.length");
    await apretar("Crear storyboard");
    await w(600);
    const sb = await ev(`(()=>{ const b = DZ.doc.scene.storyboard.boards; return { n: b.length, segundo: b[1] && { name: b[1].name, type: b[1].shot.type, dur: b[1].duration, cam: !!b[1].shot.camera, dialogue: b[1].dialogue },
      primero: b[0] && { type: b[0].shot.type, angle: b[0].shot.angle, notes: b[0].notes }, panel: !document.querySelector("#dzStoryboard")?.hidden }; })()`);
    if (sb.n !== antes + 4) mal("no entró un panel por plano", sb);
    if (sb.segundo.type !== "plano-medio" || sb.segundo.dur !== 4 * (await ev("DZ.doc.scene.fps")) || !sb.segundo.cam || sb.segundo.dialogue !== "ROSA: Treinta años y nadie vino.")
      mal("el panel no lleva lo corregido en la tabla, su toma y su diálogo", sb.segundo);
    if (sb.primero.angle !== "picado" || !/Cámara: grúa descendente/.test(sb.primero.notes)) mal("el ángulo y el movimiento no llegaron al panel", sb.primero);
    if (!sb.panel) mal("el storyboard no se abrió para ver los paneles", sb);
    await ev(`(()=>{ DZ.history.undo(); return true; })()`);
    if ((await ev("DZ.doc.scene.storyboard.boards.length")) !== antes) mal("un Ctrl+Z no sacó todos los paneles", {});
    await ev(`(()=>{ DZ.history.redo(); return true; })()`);

    // 6. las salidas
    await ev(`window.__binarios = []; window.__csv = null; pywebview.api.save_file = async (p, c, n) => { window.__csv = { c, n }; return { path: "C:\\\\mock\\\\" + n }; }; true`);
    await apretar("Guion técnico PDF");
    await esperar(`(window.__binarios||[]).length === 1`, "el PDF del guion técnico");
    await apretar("Planilla CSV");
    await esperar(`!!window.__csv`, "la planilla CSV");
    await apretar("Páginas PDF");
    await esperar(`(window.__binarios||[]).length === 2`, "el PDF de las páginas");
    const salidas = await ev(`({ pdf: window.__binarios.map(b => ({ nombre: b.nombre, cabeza: atob(b.b64.slice(0, 12)).slice(0, 5) })), csv: window.__csv.n, filas: window.__csv.c.trim().split("\\r\\n").length })`);
    if (salidas.pdf[0].nombre !== "La última función - guion tecnico.pdf" || salidas.pdf[0].cabeza !== "%PDF-") mal("el guion técnico no salió en PDF", salidas);
    if (salidas.pdf[1].nombre !== "La última función - storyboard.pdf" || salidas.pdf[1].cabeza !== "%PDF-") mal("las páginas no salieron en PDF", salidas);
    if (salidas.csv !== "La última función - guion tecnico.csv" || salidas.filas !== 5) mal("la planilla no tiene un renglón por plano", salidas);
    // desde el panel del storyboard: las páginas de los paneles del documento
    await ev(`LOW.guionPanel.cerrar(); true`);
    await esperar(`!!document.querySelector('#dzStoryboard [data-sb="paginas"]')`, "el botón Páginas PDF del storyboard");
    await clic('#dzStoryboard [data-sb="paginas"]');
    await esperar(`(window.__binarios||[]).length === 3`, "las páginas desde el storyboard");
    if (!(await ev(`!!document.querySelector('#dzStoryboard [data-sb="guion"]')`))) mal("el storyboard no ofrece «Desde un guion…»", {});
    await clic('#dzStoryboard [data-sb="guion"]');
    if (!(await ev(`!!document.querySelector("#dzGuionTecnico")`))) mal("«Desde un guion…» no abrió la ventana", {});

    const errPagina = await ev("(window.__errs||[]).slice(0,3)");
    if (errores.length || (errPagina && errPagina.length)) mal("errores en la página", [...errores, ...(errPagina || [])]);
    console.log("E2E del guion al storyboard OK " + JSON.stringify({ desglose: 5, ia: 4, paneles: sb.n, salidas: salidas.pdf.map((p) => p.nombre).concat(salidas.csv) }));
  } finally {
    ws.close(); try { await fetch(endpoint + "/json/close/" + target.id); } catch (_) { /* nada */ }
  }
}
main().catch((e) => { console.error(e.stack || e); process.exit(1); });
