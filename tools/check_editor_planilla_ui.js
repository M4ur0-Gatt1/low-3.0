/* E2E: EL EDITOR DE PLANILLAS (planilla/editor-planilla.js) en la página real,
   con teclado y mouse de verdad.

   1. Ventana → «Editor de planillas…»; escribir, Enter y Tab; una fórmula en
      castellano, apuntando con el mouse y con las flechas; Ctrl+Z.
   2. Autosuma, negrita, formato pesos, arrastrar el cuadradito, copiar y
      pegar, F4, Ctrl+Enter, la lista de funciones, una fórmula mal escrita.
   3. Insertar filas, ordenar, filtro con su lista, unir, inmovilizar, ancho
      de columna arrastrando, buscar y reemplazar.
   4. Hojas: agregar, fórmula que apunta a otra hoja, cambiar el nombre.
   5. Guardar (lo que llega al puente), Ctrl+S en la ruta, el aviso de que
      cambió en el disco, .csv.
   6. Archivo → Abrir con un Excel; el borrador vuelve al recargar la página.
   7. Desde el editor de guiones, «Abrir en el editor de planillas».
   8. Las letras no disparan los atajos de la mesa; imprimir arma la tabla. */
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const base = process.argv[3] || "http://127.0.0.1:8791/ui/";
const LIBRO = { name: "Costos.xlsx", path: "C:\\mock\\Costos.xlsx", formato: "xlsx", base: "abc", huella: "h0", avisos: ["tiene 1 gráfico(s)"],
  libro: { activa: 1, d1904: false, nombres: [{ n: "IVA", f: "Tasas!$A$1" }], estilos: [{}, { b: true, fondo: "#1F3864", color: "#FFFFFF" }, { nf: 14 }],
    hojas: [{ nombre: "Tasas", parte: "xl/worksheets/sheet1.xml", estado: "visible", celdas: [{ r: 0, c: 0, v: 0.21 }], cols: [], filas: [], uniones: [], congelar: [0, 0], cuad: true, zoom: 100, ancho: 64, alto: 20, filtros: [], tablas: [], cond: [], comentarios: [], ops: [] },
      { nombre: "Costos", parte: "xl/worksheets/sheet2.xml", estado: "visible", celdas: [{ r: 0, c: 0, v: "Material", s: 1, ss: 0 }, { r: 1, c: 0, v: "Cable", ss: 1 }, { r: 1, c: 1, v: 100 }, { r: 1, c: 2, f: "B2*(1+IVA)", v: 121 }, { r: 2, c: 1, v: 46000, s: 2 }],
        cols: [[0, 0, { w: 150 }]], filas: [], uniones: [], congelar: [1, 0], cuad: true, zoom: 100, ancho: 64, alto: 20, filtros: [], tablas: [], cond: [], comentarios: [[1, 0, "ojo"]], ops: [] }] } };

async function main() {
  const target = await (await fetch(endpoint + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0; const pending = new Map(), errores = [];
  ws.onmessage = (event) => { const m = JSON.parse(event.data);
    if (m.method === "Runtime.exceptionThrown") errores.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error" && /planilla/.test(JSON.stringify(m.params.stackTrace || ""))) errores.push(m.params.args.map((a) => a.description || a.value).join(" "));
    if (!m.id || !pending.has(m.id)) return; const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result); };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id, timer = setTimeout(() => { pending.delete(n); reject(Error("CDP sin respuesta: " + method)); }, 60000);
    pending.set(n, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } }); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  let n = 0; const es = (a, b, m) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) throw Error("REGRESIÓN: " + m + " :: " + JSON.stringify(a) + " esperaba " + JSON.stringify(b)); };
  const mouse = (type, x, y, o = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !o.buttons ? "none" : "left", clickCount: 1, ...o });
  const clicEn = async (p, o = {}) => { await mouse("mouseMoved", p.x, p.y); await mouse("mousePressed", p.x, p.y, { buttons: 1, ...o }); await mouse("mouseReleased", p.x, p.y, o); await w(70); };
  const arrastrar = async (a, b, o = {}) => { await mouse("mouseMoved", a.x, a.y); await mouse("mousePressed", a.x, a.y, { buttons: 1, ...o }); for (const k of [0.3, 0.7, 1]) await mouse("mouseMoved", a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, { buttons: 1, ...o }); await mouse("mouseReleased", b.x, b.y, o); await w(90); };
  const clic = async (sel) => { const r = await ev(`(()=>{ const n = document.querySelector(${JSON.stringify(sel)}); if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`); if (!r) throw Error("REGRESIÓN: no está en la pantalla " + sel); await clicEn(r); await w(100); };
  const apretar = async (t) => { const r = await ev(`(()=>{ const b = [...document.querySelectorAll("#dzEditorPlanilla button")].filter(b => (b.firstChild && b.firstChild.nodeType === 3 ? b.firstChild.data : b.textContent).trim() === ${JSON.stringify(t)} && b.offsetParent).pop(); if (!b) return null; const q = b.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; })()`); if (!r) throw Error("REGRESIÓN: no está el botón «" + t + "»"); await clicEn(r); await w(120); };
  const CTRL = 2, SHIFT = 8, ALT = 1, T = { Enter: 13, Tab: 9, Escape: 27, F4: 115, F2: 113, Delete: 46, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Home: 36, PageDown: 34 };
  const tecla = async (key, mods = 0) => { const vk = T[key] || key.toUpperCase().charCodeAt(0), code = T[key] ? key : "Key" + key.toUpperCase(); const cmd = mods === CTRL ? { c: "copy", x: "cut", v: "paste" }[key] : null; await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk, modifiers: mods, ...(cmd ? { commands: [cmd] } : {}), ...(!mods && key.length === 1 ? { text: key } : {}) }); await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk, modifiers: mods }); await w(45); };
  const escribir = async (t) => { await send("Input.insertText", { text: t }); await w(45); };
  const poner = async (...ts) => { for (const t of ts) { await escribir(t); await tecla("Enter"); } };
  /** El centro de una celda en la pantalla (o su esquina, con dx y dy). */
  const lugar = (ref, fin) => ev(`(()=>{ const E = LOW.editorPlanilla, c = LOWPlanillaFormulas.leerCelda("${ref}"), r = E._vista().rect({ f1: c.f, c1: c.c, f2: c.f, c2: c.c }), b = document.querySelector(".ep-scroll").getBoundingClientRect(); return ${fin ? "{ x: b.left + r.x + r.w, y: b.top + r.y + r.h }" : "{ x: b.left + r.x + r.w / 2, y: b.top + r.y + r.h / 2 }"}; })()`);
  const ir = async (ref) => clicEn(await lugar(ref));
  const elegir = async (a, b) => arrastrar(await lugar(a), await lugar(b));
  const v = (ref, h) => ev(`(()=>{ const c = LOWPlanillaFormulas.leerCelda("${ref}"), L = LOW.editorPlanilla.estado.L, x = L.valor(c.f, c.c, ${h == null ? "null" : h}); return x && x.err ? x.err : x; })()`);
  const f = (ref) => ev(`(()=>{ const c = LOWPlanillaFormulas.leerCelda("${ref}"); return LOW.editorPlanilla.estado.L.paraEditar(c.f, c.c); })()`), t = (ref) => ev(`(()=>{ const c = LOWPlanillaFormulas.leerCelda("${ref}"); return LOW.editorPlanilla.estado.L.texto(c.f, c.c).t; })()`);
  const est = (ref) => ev(`(()=>{ const c = LOWPlanillaFormulas.leerCelda("${ref}"); return LOW.editorPlanilla.estado.L.estilo(c.f, c.c); })()`), act = () => ev(`document.querySelector(".ep-nombre").value`), aviso = () => ev(`document.querySelector("#dzEditorPlanilla .ed-aviso").textContent`);
  const cargarPagina = async () => { await send("Page.navigate", { url: base + "index.html?mock=1" }); for (let i = 0; i < 90; i++) { if (await ev('document.readyState==="complete"&&typeof dzMenuAction==="function"&&!!window.LOW?.editorPlanilla').catch(() => false)) break; await w(400); } };

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await cargarPagina();
    await ev(`(async()=>{ try{localStorage.clear()}catch(e){} await new Promise(r=>{ const q = indexedDB.deleteDatabase("low-planilla"); q.onsuccess = q.onerror = q.onblocked = r; }); dzMenuAction("nuevo"); await new Promise(r=>setTimeout(r,2800)); if (typeof closeL3d==="function") closeL3d(); return true; })()`);

    // 1. abrir y escribir
    await clic('.dz-menu[data-menu="ventana"]'); await clic('.dz-menu[data-menu="ventana"] [data-act="editor-planilla"]'); await w(400);
    es(await ev(`!!document.querySelector("#dzEditorPlanilla canvas")`), true, "Ventana → Editor de planillas abre la ventana");
    const herramienta = await ev(`DZ.tool || ""`), pasos = await ev(`DZ.history ? DZ.history.undoStack.length : -1`);
    await ir("A1"); await escribir("Material"); await tecla("Tab"); await escribir("Cant"); await tecla("Tab"); await escribir("Precio"); await tecla("Tab"); await escribir("Total"); await tecla("Enter");
    es(await act(), "A2", "Enter después de Tab vuelve a la primera columna");
    for (const r of [["Cable vrelm", "10", "1500,5"], ["Ficha", "4", "200"], ["Caño", "3", "$ 1.000"]]) { for (const x of r) { await escribir(x); await tecla("Tab"); } await tecla("Enter"); }
    es([await v("A2"), await v("C2"), await t("C4")], ["Cable vrelm", 1500.5, "$ 1.000"], "lo escrito");
    es([await ev(`DZ.tool || ""`), await ev(`DZ.history ? DZ.history.undoStack.length : -1`)], [herramienta, pasos], "las letras no llegan a la mesa de dibujo");
    await ir("D2"); await escribir("="); await ir("B2"); await escribir("*"); await tecla("ArrowLeft"); es(await ev(`document.querySelector(".ep-escrito").value`), "=B2*C2", "apuntar con el mouse y con las flechas"); await tecla("Enter");
    es([await v("D2"), await act()], [15005, "D3"], "la fórmula calcula y baja");
    await tecla("z", CTRL); es(await v("D2"), null, "Ctrl+Z"); await tecla("y", CTRL); es(await v("D2"), 15005, "Ctrl+Y");

    // 2. rellenar, autosuma, formato, copiar
    await ir("D2"); await arrastrar(await lugar("D2", true), await lugar("D4")); es([await f("D3"), await v("D4")], ["=B3*C3", 3000], "arrastrar el cuadradito");
    await ir("D5"); await apretar("Σ"); es(await ev(`document.querySelector(".ep-celda").value`), "=SUMA(D2:D4)", "autosuma"); await tecla("Enter"); es(await v("D5"), 18805, "y su resultado");
    await elegir("A1", "D1"); await tecla("b", CTRL); es([(await est("A1")).b, (await est("D1")).b], [true, true], "negrita"); es(/Cuenta: 4/.test(await ev(`document.querySelector(".ep-resumen").textContent`)), true, "el resumen de lo elegido");
    await ir("D5"); await ev(`(()=>{ const s = document.querySelector(".ep-nf"); s.value = '"$"\\\\ #,##0.00'; s.dispatchEvent(new Event("change")); })()`); es(await t("D5"), "$ 18.805,00", "formato pesos"); await apretar(",0−"); es(await t("D5"), "$ 18.805,0", "menos decimales");
    await ir("D5"); await tecla("c", CTRL); await ir("F5"); await tecla("v", CTRL); es([await f("F5"), await t("F5")], ["=SUMA(F2:F4)", "$ 0,0"], "copiar y pegar corre la fórmula y lleva el formato"); await tecla("Delete"); es(await v("F5"), null, "Supr");
    await ir("F1"); await escribir("=B2"); await tecla("F4"); await tecla("Enter"); es(await f("F1"), "=$B$2", "F4 fija la referencia");
    await elegir("F2", "G3"); await escribir("=B2"); await tecla("Enter", CTRL); es([await f("F2"), await f("G3")], ["=B2", "=C3"], "Ctrl+Enter llena lo elegido");
    await ir("H1"); await escribir("=prom"); es(await ev(`document.querySelector(".ep-sug button").firstChild.data`), "PROMEDIO", "la lista de funciones"); await tecla("Tab"); await escribir("B2:B3"); await tecla("Enter"); es([await f("H1"), await v("H1")], ["=PROMEDIO(B2:B3)", 7], "aceptar con Tab y cerrar el paréntesis solo");
    await ir("H2"); await escribir("=1+*2)"); await tecla("Enter"); es([/no está bien escrita/.test(await aviso()), await ev(`!!LOW.editorPlanilla.estado.ed`)], [true, true], "una fórmula mal escrita avisa y deja corregir"); await tecla("Escape"); es(await v("H2"), null, "Escape la descarta");
    await ir("H3"); await escribir("uno"); await tecla("Enter", ALT); await escribir("dos"); await tecla("Enter"); es([await v("H3"), (await est("H3")).aj], ["uno\ndos", true], "Alt+Enter: dos renglones");
    await elegir("F1", "H3"); await tecla("Delete");

    // 3. filas, ordenar, filtrar, unir, inmovilizar, ancho, buscar
    await clicEn(await ev(`(()=>{ const E = LOW.editorPlanilla, b = document.querySelector(".ep-scroll").getBoundingClientRect(), r = E._vista().rect({ f1: 2, f2: 2, c1: 0, c2: 0 }); return { x: b.left + 12, y: b.top + r.y + r.h / 2 }; })()`)); await apretar("Filas ▾"); await apretar("Insertar arriba"); es([await v("A3"), await v("A4"), await f("D6")], [null, "Ficha", "=SUMA(D2:D5)"], "insertar una fila corre las fórmulas"); await tecla("z", CTRL); es(await v("A3"), "Ficha", "y se deshace");
    await ir("A3"); await elegir("A1", "D4"); await ir("B2"); await elegir("A2", "D4"); await apretar("A→Z"); es([await v("A2"), await v("A3"), await v("A4"), await v("D4")], ["Cable vrelm", "Caño", "Ficha", 800], "ordenar mueve las filas enteras");
    await elegir("A1", "D4"); await apretar("Filtro"); const bf = await lugar("A1", true); await clicEn({ x: bf.x - 9, y: bf.y - 9 }); es(await ev(`document.querySelectorAll(".ep-valores label").length`), 4, "la lista del filtro"); await ev(`document.querySelectorAll(".ep-valores input")[1].click()`); await apretar("Aplicar"); es(await ev(`[1,2,3].map(q=>!!(LOW.editorPlanilla.estado.L.hoja.filas.get(q)||{}).o)`), [true, false, false], "filtrar esconde"); await ir("A1"); await apretar("Filtro"); es(await ev(`LOW.editorPlanilla.estado.L.hoja.filas.size`), 0, "sacar el filtro muestra todo");
    await elegir("F1", "G2"); await apretar("Unir"); es(await ev(`LOW.editorPlanilla.estado.L.hoja.uniones.length`), 1, "unir"); await ir("B2"); await apretar("Inmovilizar"); es(await ev(`LOW.editorPlanilla.estado.L.hoja.congelar`), [1, 1], "inmovilizar en B2");
    const cb = await ev(`(()=>{ const b = document.querySelector(".ep-scroll").getBoundingClientRect(), v = LOW.editorPlanilla._vista(); return { x: b.left + v._fin("c", 1), y: b.top + 10 }; })()`); await arrastrar(cb, { x: cb.x + 60, y: cb.y }); es(await ev(`LOW.editorPlanilla.estado.L.hoja.cols.get(1).w`), 124, "cambiar el ancho arrastrando");
    await tecla("h", CTRL); await escribir("Caño"); await ev(`document.querySelector(".ed-por").focus()`); await escribir("Tubo"); await apretar("Reemplazar todo"); es(await v("A3"), "Tubo", "reemplazar todo"); await tecla("Escape");
    await ir("A20"); await ev(`document.querySelector(".ep-scroll").scrollTop = 4000`); await w(80); es(await ev(`LOW.editorPlanilla._vista().Y(0)`), 22, "lo inmovilizado queda a la vista"); await tecla("Home", CTRL); es([await act(), await ev(`document.querySelector(".ep-scroll").scrollTop`)], ["B2", 0], "Ctrl+Inicio");

    // 4. hojas
    await clic(".ep-mas"); es(await ev(`LOW.editorPlanilla.estado.L.hojas.map(h=>h.nombre)`), ["Hoja1", "Hoja2"], "agregar una hoja"); await ir("A1"); await escribir("="); await apretar("Hoja1"); await ir("D5"); await tecla("Enter"); es([await ev(`LOW.editorPlanilla.estado.L.activa`), await f("A1"), await v("A1")], [1, "=Hoja1!D5", 18805], "apuntar a una celda de otra hoja");
    await ev(`document.querySelector(".ep-solapas button").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`); await w(60); await ev(`document.querySelector(".ed-dialogo input").select()`); await escribir("Mis costos"); await tecla("Enter"); es(await f("A1"), "='Mis costos'!D5", "cambiar el nombre actualiza las fórmulas");

    // 5. guardar
    await tecla("s", CTRL); await w(200); let g = await ev(`window.__planillasGuardadas[0]`); es([g.ruta, g.nombre, g.formato, g.libro.hojas.map((h) => h.nombre), g.libro.hojas[1].celdas[0].f], ["", "planilla.xlsx", "xlsx", ["Mis costos", "Hoja2"], "'Mis costos'!D5"], "lo que se guarda");
    es(await ev(`document.querySelector("#dzEditorPlanilla .ed-archivo").textContent`), "planilla.xlsx", "queda sin cambios pendientes"); await ir("B1"); await poner("x"); await tecla("s", CTRL); await w(200); g = await ev(`window.__planillasGuardadas[1]`); es([g.ruta, g.opciones.huella], ["C:\\mock\\planilla.xlsx", "h1"], "Ctrl+S va a la misma ruta");
    await ev(`window.__planillaRespuesta = { cambiado: true }`); await poner("y"); await tecla("s", CTRL); await w(200); es(/cambió en el disco/.test(await ev(`document.querySelector(".ed-dialogo").textContent`)), true, "avisa que cambió en el disco"); await apretar("Guardar encima"); await w(150); es((await ev(`window.__planillasGuardadas[3]`)).opciones.encima, true, "guardar encima");
    await ev(`(()=>{ const s = document.querySelector("#dzEditorPlanilla .ed-formato"); s.value = "csv"; s.dispatchEvent(new Event("change")); })()`); await apretar("Guardar"); await apretar("Guardar .csv"); await w(150); g = await ev(`window.__planillasGuardadas[4]`); es([g.formato, g.libro.filas[0]], ["csv", ["$ 18.805,0", "x"]].map((x) => x), "el .csv lleva lo que se ve");

    // 6. abrir un Excel y recuperar el borrador
    es(await ev(`LOW.pdf.abrirSiEsPdf({ planilla: ${JSON.stringify(LIBRO)} })`), true, "Archivo → Abrir documento con un Excel abre este editor"); await w(400); es([await ev(`LOW.editorPlanilla.estado.L.hoja.nombre`), await v("C2"), await t("B3"), /gráfico/.test(await aviso())], ["Costos", 121, "09/12/2025", true], "abrir");
    await ir("B2"); await poner("200"); es(await v("C2"), 242, "recalcula lo abierto"); await tecla("s", CTRL); await w(200); g = await ev(`window.__planillasGuardadas.at(-1)`); const cs = g.libro.hojas[1]; es([g.ruta, g.opciones.base, cs.parte, cs.celdas.find((c) => c.r === 1 && !c.c), cs.celdas.find((c) => c.c === 2)], [LIBRO.path, "abc", "xl/worksheets/sheet2.xml", { r: 1, c: 0, v: "Cable", ss: 1 }, { r: 1, c: 2, f: "B2*(1+IVA)", v: 242 }], "guardar lo abierto parte del original");
    await ir("B4"); await poner("7"); const a = await ev(`(()=>{ const a = LOW.editorPlanilla._armarImpresion(); const t = document.querySelector("#planImprimir table"); return [a.ap, t.querySelectorAll("tr").length, t.querySelector("thead td").style.fontWeight, t.querySelector("tbody td").textContent]; })()`); es(a, [false, 4, "bold", "Cable"], "imprimir arma la hoja, con lo inmovilizado como encabezado");
    await ev(`LOW.editorPlanilla._guardarBorrador()`); await cargarPagina(); await ev(`(async()=>{ LOW.editorPlanilla.abrir(); await LOW.editorPlanilla.estado.listo; return 1; })()`); await w(200); es([await v("B4"), await ev(`LOW.editorPlanilla.estado.ruta`), await ev(`LOW.editorPlanilla.estado.sucio`), await v("C2")], [7, LIBRO.path, true, 242], "el borrador vuelve al abrir LOW de nuevo");
    // 7. un Excel abierto desde el editor de guiones se puede pasar para acá
    await ev(`LOW.editorPlanilla.estado.sucio = false; LOW.editorPlanilla.cerrar(); window.__planillaArchivo = ${JSON.stringify({ ...LIBRO, name: "Otro.xlsx" })}; void LOW.editorGuion.cargarLeido({ name: "Otro.xlsx", path: "C:\\\\mock\\\\Otro.xlsx", formato: "planilla", hojas: [{ nombre: "x", filas: [["a"]] }] }); 1`); await w(300);
    await ev(`[...document.querySelectorAll(".eg-pregunta button")].find((b) => b.textContent === "Abrir en el editor de planillas").click()`); await w(500); es([await ev(`document.querySelector("#dzEditorPlanilla .ed-archivo").textContent`), await ev(`!!document.querySelector("#dzEditorGuion")`)], ["Otro.xlsx", false], "«Abrir en el editor de planillas» desde el de guiones");
    if (errores.length) throw Error("REGRESIÓN: errores en la página :: " + errores.slice(0, 3).join(" | "));
    console.log("OK editor_planilla_ui (" + n + " pruebas)");
  } catch (e) { if (process.env.FOTO) { const s = await send("Page.captureScreenshot", { format: "png" }); require("fs").writeFileSync(process.env.FOTO, Buffer.from(s.data, "base64")); } console.error(errores.slice(0, 3).join("\n")); throw e; }
  finally { await fetch(endpoint + "/json/close/" + target.id).catch(() => {}); ws.close(); }
}
main().then(() => process.exit(0), (e) => { console.error(e.message || e); process.exit(1); });
