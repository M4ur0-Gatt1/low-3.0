/* E2E: EL EDITOR DE DOCUMENTOS (documento/editor-documento.js) en la página real.

   1. Ventana → «Editor de documentos…» con el mouse abre la hoja.
   2. Se escribe con el teclado de verdad; Ctrl+B / Ctrl+I / Ctrl+U dan
      formato; Enter hace párrafos; las letras no disparan los atajos de la
      mesa de dibujo; Ctrl+Z deshace en el editor (no en el documento).
   3. Estilo «Título 1», tamaño 18, fuente Georgia, centrar, lista con
      viñetas, tabla de 2×2 con una fila agregada, salto de página.
   4. Guardar: llega el HTML con todo eso y la hoja (A4, márgenes);
      Ctrl+S guarda en la ruta abierta; cambiar el formato a .odt pide dónde.
   5. Abrir un Word (como lo devuelve documento_archivo.leer): el formato se
      ve (negrita, color, tabla, imagen, hoja apaisada) y no hay scripts.
   6. Guardar encima de un Word ajeno pregunta antes.
   7. Buscar y reemplazar todo.
   8. Archivo → Abrir documento con un Word abre este editor; el editor de
      guiones ofrece «Abrir en el editor de documentos».
   9. Imprimir / PDF: el contenedor de impresión lleva el texto y el @page con
      el tamaño de la hoja.
*/
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const base = process.argv[3] || "http://127.0.0.1:8791/ui/";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGP4z8DwnwEIGP4DACnwBf0VYGx4AAAAAElFTkSuQmCC";
const WORD = {
  name: "Informe.docx", path: "C:\\mock\\Informe.docx", formato: "docx", avisos: [],
  pagina: { ancho: 841.9, alto: 595.3, arriba: 36, abajo: 36, izquierda: 54, derecha: 54, fuente: "Arial", tamano: 12 },
  html: `<h1>Informe de obra</h1><p>Texto <b>negrita</b> y <span style="color: #C00000">rojo</span>.</p>` +
    `<table style="border-collapse: collapse; width: 100%"><tr><td><p>A</p></td><td><p>B</p></td></tr></table>` +
    `<p><img src="${PNG}" width="40" height="20"></p><script>window.__malo=1</script><p onclick="window.__malo=2">fin</p>`,
};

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
  const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const mal = (m, d) => { throw Error("REGRESIÓN: " + m + " :: " + JSON.stringify(d)); };
  const clicEn = async (r) => { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 }); await w(200); };
  const clic = async (sel) => {
    const r = await ev(`(()=>{ const n = document.querySelector(${JSON.stringify(sel)}); if (!n) return null; n.scrollIntoView({ block: "center" }); const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + Math.min(b.height / 2, 9) }; })()`);
    if (!r) mal("no está en la pantalla: " + sel, {});
    await clicEn(r);
  };
  const apretar = async (texto, dentro = "#dzEditorDoc") => {
    const ok = await ev(`(()=>{ const b = [...document.querySelectorAll(${JSON.stringify(dentro + " button")})].find(b => b.textContent.trim() === ${JSON.stringify(texto)} && b.offsetParent); if (!b) return false; b.setAttribute("data-prueba", "1"); return true; })()`);
    if (!ok) mal("no está el botón «" + texto + "»", {});
    await clic('button[data-prueba="1"]');
    await ev(`document.querySelector('button[data-prueba="1"]')?.removeAttribute("data-prueba")`);
  };
  const CTRL = 2, SHIFT = 8;
  const TECLAS = { Enter: [13, "Enter"], Tab: [9, "Tab"], Escape: [27, "Escape"], End: [35, "End"], Home: [36, "Home"] };
  const tecla = async (key, mods = 0) => {
    const [vk, code] = TECLAS[key] || [key.toUpperCase().charCodeAt(0), "Key" + key.toUpperCase()];
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods, ...(type === "keyDown" && !(mods & CTRL) && key === "Enter" ? { text: "\r" } : type === "keyDown" && !mods && key.length === 1 ? { text: key } : {}) });
    await w(90);
  };
  const escribir = async (t) => { await send("Input.insertText", { text: t }); await w(120); };
  const html = () => ev(`LOW.editorDocumento.html()`);
  const traza = async (que) => { if (process.env.TRAZA) console.log("·", que, await html()); };
  const aviso = () => ev(`(document.querySelector("#dzEditorDoc .ed-aviso")||{}).textContent`);
  const elegir = (sel, valor) => ev(`(()=>{ const s = document.querySelector(${JSON.stringify(sel)}); s.dispatchEvent(new MouseEvent("mousedown", {bubbles:true})); s.value = ${JSON.stringify(valor)}; s.dispatchEvent(new Event("change", {bubbles:true})); return s.value; })()`);
  /** El cursor al final del texto de un nodo del documento. */
  const cursorAlFinal = (sel) => ev(`(()=>{ const n = document.querySelector("#dzEditorDoc .ed-texto").querySelector(${JSON.stringify(sel)}); const r = document.createRange(); r.selectNodeContents(n); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.querySelector("#dzEditorDoc .ed-texto").focus(); return true; })()`);
  const seleccionar = (sel) => ev(`(()=>{ const n = document.querySelector("#dzEditorDoc .ed-texto").querySelector(${JSON.stringify(sel)}); const r = document.createRange(); r.selectNodeContents(n); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; })()`);

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: base + "index.html?mock=1" });
    for (let i = 0; i < 90; i++) { if (await ev('document.readyState==="complete"&&typeof dzMenuAction==="function"&&!!api&&!!window.LOW?.editorDocumento&&!!window.LOW?.editorGuion').catch(() => false)) break; await w(400); }
    await ev(`(async()=>{ try{localStorage.clear()}catch(e){} dzMenuAction("nuevo"); await new Promise(r=>setTimeout(r,2800)); if (typeof closeL3d==="function") closeL3d(); return true; })()`);

    // 1. desde el menú Ventana
    await clic('.dz-menu[data-menu="ventana"]');
    await clic('.dz-menu[data-menu="ventana"] [data-act="editor-documento"]');
    await w(300);
    if (!(await ev(`!!document.querySelector("#dzEditorDoc .ed-texto[contenteditable=true]")`))) mal("Ventana → Editor de documentos no abrió la hoja", {});
    const hoja = await ev(`(()=>{ const h = document.querySelector("#dzEditorDoc .ed-hoja"); const cs = getComputedStyle(h); return { w: h.style.width, bg: cs.backgroundColor, pad: h.style.padding }; })()`);
    if (hoja.w !== "595.3pt" || hoja.bg !== "rgb(255, 255, 255)" || !/70\.9pt/.test(hoja.pad)) mal("la hoja no es A4 blanca con márgenes de 2,5 cm", hoja);

    // 2. escribir con formato
    const pasosDoc = await ev(`DZ.history ? DZ.history.undoStack.length : -1`);
    const herramienta = await ev(`DZ.tool || ""`);
    await clic("#dzEditorDoc .ed-texto");
    await escribir("Plan de obra");
    await tecla("Enter");
    await escribir("Hay que ");
    await tecla("b", CTRL);
    await escribir("pasar cables");
    await tecla("b", CTRL);
    await escribir(" y ");
    await tecla("i", CTRL);
    await escribir("medir");
    await tecla("i", CTRL);
    await escribir(" vrelm");                       // letras de atajos de la mesa (v, r, e, l, m)
    await w(300);
    await traza("escrito");
    let h = await html();
    if (!/<b>pasar cables<\/b>|font-weight: bold;?">pasar cables/.test(h) || !/<i>medir<\/i>|font-style: italic;?">medir/.test(h)) mal("Ctrl+B / Ctrl+I no dieron negrita y cursiva", h);
    if (!/vrelm/.test(h) || (await ev(`DZ.tool || ""`)) !== herramienta) mal("las letras dispararon atajos de la mesa", { h, tool: await ev(`DZ.tool`) });
    if ((await ev(`DZ.history ? DZ.history.undoStack.length : -1`)) !== pasosDoc) mal("escribir en el editor tocó el historial del documento", {});
    await tecla("z", CTRL);
    await w(200);
    if (/vrelm/.test(await html())) {
      await tecla("z", CTRL);       // el último tramo
    }
    await traza("deshecho");
    h = await html();
    if (/ vrelm/.test(h) && /medir/.test(h)) mal("Ctrl+Z no deshizo en el editor", h);
    await tecla("y", CTRL);
    await w(200);
    await traza("rehecho");

    // 3. estilos, fuente, tamaño, alineación, lista, tabla, salto
    await cursorAlFinal("p");                        // el primer párrafo: «Plan de obra»
    await elegir("#dzEditorDoc .ed-estilo", "h1");
    if (!/<h1[^>]*>Plan de obra<\/h1>/.test(await html())) mal("el estilo Título 1 no armó un <h1>", await html());
    await seleccionar("h1");
    await elegir("#dzEditorDoc .ed-fuente", "Georgia");
    await ev(`(()=>{ const t = document.querySelector("#dzEditorDoc .ed-tamano"); t.dispatchEvent(new MouseEvent("mousedown",{bubbles:true})); t.value = "18"; t.dispatchEvent(new Event("change",{bubbles:true})); })()`);
    await apretar("≡");                               // centrar
    h = await html();
    if (!/font-family: Georgia/.test(h) || !/font-size: 18pt/.test(h) || !/<h1 style="text-align: center;?">/.test(h)) mal("fuente, tamaño o centrado no se aplicaron", h);
    // la barra refleja dónde está el cursor
    await cursorAlFinal("h1 span span, h1 span");
    await w(250);
    const barra = await ev(`({ estilo: document.querySelector("#dzEditorDoc .ed-estilo").value, fuente: document.querySelector("#dzEditorDoc .ed-fuente").value, tam: document.querySelector("#dzEditorDoc .ed-tamano").value })`);
    if (barra.estilo !== "h1" || barra.fuente !== "Georgia" || barra.tam !== "18") mal("la barra no muestra el estilo, la fuente y el tamaño del cursor", barra);
    await cursorAlFinal("p:last-of-type");
    await tecla("Enter");
    await apretar("•");
    await escribir("Racks");
    await tecla("Enter");
    await escribir("Patch panels");
    await tecla("Enter");
    await tecla("Enter");                             // sale de la lista
    if (!/<ul><li>Racks<\/li><li>Patch panels<\/li><\/ul>/.test(await html())) mal("la lista con viñetas no se armó", await html());
    await apretar("Tabla");
    await w(200);
    if (!(await ev(`!!document.querySelector("#dzEditorDoc .ed-dialogo input")`))) mal("Tabla no pidió filas y columnas", {});
    await ev(`(()=>{ const [f, c] = document.querySelectorAll("#dzEditorDoc .ed-dialogo input"); f.value = "2"; c.value = "2"; })()`);
    await apretar("Insertar");
    await w(200);
    if ((await ev(`document.querySelectorAll("#dzEditorDoc .ed-texto table tr").length`)) !== 2) mal("no se insertó la tabla de 2×2", await html());
    await cursorAlFinal("table td");
    await escribir("Puesto");
    await w(250);
    if (await ev(`document.querySelector("#dzEditorDoc .ed-tabla-ops").hidden`)) mal("en una celda no aparecen las herramientas de tabla", {});
    await apretar("+ fila");
    if ((await ev(`document.querySelectorAll("#dzEditorDoc .ed-texto table tr").length`)) !== 3) mal("+ fila no agregó una fila", await html());
    await tecla("z", CTRL);
    await w(200);
    if ((await ev(`document.querySelectorAll("#dzEditorDoc .ed-texto table tr").length`)) !== 2) mal("Ctrl+Z no deshizo la fila agregada", await html());
    await tecla("y", CTRL);
    await cursorAlFinal("p:last-of-type");
    await tecla("Enter", CTRL);
    await escribir("Segunda hoja");
    if (!/<hr class="doc-salto">/.test(await html())) mal("Ctrl+Enter no puso un salto de página", await html());

    // 4. guardar
    await tecla("s", CTRL);
    await w(400);
    let g = await ev(`window.__documentosGuardados || []`);
    if (g.length !== 1 || g[0].formato !== "docx" || g[0].ruta !== "" || !/\.docx$/.test(g[0].nombre)) mal("Ctrl+S no pidió guardar un .docx nuevo", g);
    for (const x of ["<h1", "Georgia", "<b>pasar cables</b>|font-weight: bold", "<ul><li>Racks", "<table", "Puesto", "doc-salto", "Segunda hoja"])
      if (!new RegExp(x).test(g[0].html)) mal("al guardar se perdió " + x, g[0].html);
    if (Math.round(g[0].pagina.ancho) !== 595 || Math.round(g[0].pagina.izquierda) !== 71) mal("al guardar no va la hoja", g[0].pagina);
    if (/•$/.test(await ev(`document.querySelector("#dzEditorDoc .ed-archivo").textContent`))) mal("después de guardar sigue marcado con cambios", {});
    await escribir(" más");
    await tecla("s", CTRL);
    await w(300);
    g = await ev(`window.__documentosGuardados`);
    if (g.length !== 2 || g[1].ruta !== g[0].path) mal("el segundo Ctrl+S no guardó en la misma ruta", g.map((x) => x.ruta));
    await elegir("#dzEditorDoc .ed-formato", "odt");
    await tecla("s", CTRL);
    await w(300);
    g = await ev(`window.__documentosGuardados`);
    if (g[2].formato !== "odt" || g[2].ruta !== "" || !/\.odt$/.test(g[2].nombre)) mal("con el formato en .odt, Guardar tenía que pedir dónde", g[2]);

    // 5. abrir un Word
    await ev(`window.__documentoArchivo = ${JSON.stringify(WORD)}`);
    await tecla("o", CTRL);
    await w(500);
    h = await html();
    if (!/<b>negrita<\/b>/.test(h) || !/color: (#C00000|rgb\(192, 0, 0\))/i.test(h) || !/<table/.test(h) || !/<img src="data:image\/png/.test(h)) mal("el Word abierto no muestra su formato", h);
    if (/script|onclick/.test(h) || (await ev(`window.__malo || 0`))) mal("se colaron scripts del documento", h);
    const ap = await ev(`document.querySelector("#dzEditorDoc .ed-hoja").style.width + " " + document.querySelector("#dzEditorDoc .ed-orient").value`);
    if (ap !== "841.9pt horizontal") mal("la hoja apaisada del Word no se aplicó", ap);
    if (!/Informe\.docx/.test(await ev(`document.querySelector("#dzEditorDoc .ed-archivo").textContent`))) mal("no muestra el nombre del Word abierto", {});

    // 6. guardar encima de un Word ajeno pregunta
    await cursorAlFinal("h1");
    await escribir(" (rev. 2)");
    await tecla("s", CTRL);
    await w(300);
    if (!(await ev(`!!document.querySelector("#dzEditorDoc .ed-dialogo")`))) mal("guardar encima de un Word ajeno no preguntó", {});
    await apretar("Guardar encima");
    await w(300);
    g = await ev(`window.__documentosGuardados`);
    if (g[g.length - 1].ruta !== WORD.path || g[g.length - 1].formato !== "docx") mal("«Guardar encima» no guardó en el Word abierto", g[g.length - 1]);
    if (Math.round(g[g.length - 1].pagina.ancho) !== 842) mal("se perdió la hoja apaisada al guardar", g[g.length - 1].pagina);

    // 7. buscar y reemplazar
    await tecla("h", CTRL);
    await w(200);
    await ev(`(()=>{ document.querySelector("#dzEditorDoc .ed-que").value = "obra"; document.querySelector("#dzEditorDoc .ed-por").value = "proyecto"; })()`);
    await apretar("Reemplazar todo");
    await w(200);
    h = await html();
    if (/obra/.test(h) || !/Informe de proyecto/.test(h)) mal("Reemplazar todo no reemplazó", { h, aviso: await aviso() });
    await tecla("Escape");

    // 8. Archivo → Abrir documento con un Word, y desde el editor de guiones
    await apretar("×");
    await ev(`window.__abrirDialogo = async () => ({ path: "C:\\\\mock\\\\Carta.docx", name: "Carta.docx", documento: Object.assign({}, ${JSON.stringify(WORD)}, { name: "Carta.docx", path: "C:\\\\mock\\\\Carta.docx", html: "<p>Querida Rosa</p>" }) })`);
    const abrio = await ev(`(async()=>{ const pdf = LOW.pdf; return typeof pdf.abrirSiEsPdf === "function" && pdf.abrirSiEsPdf(await window.__abrirDialogo()); })()`);
    await w(300);
    if (!abrio || !/Querida Rosa/.test(await html())) mal("Archivo → Abrir con un Word no abrió el editor de documentos", { abrio, h: await html().catch(() => "") });
    await apretar("×");
    await ev(`window.__documentoPorRuta = (ruta) => Object.assign({}, ${JSON.stringify(WORD)}, { name: "Guion.docx", path: ruta, html: "<p><b>INT. CASA</b> - DÍA</p>" })`);
    await ev(`void LOW.editorGuion.cargarLeido({ formato: "documento", name: "Guion.docx", path: "C:\\\\mock\\\\Guion.docx", parrafos: [{ texto: "INT. CASA - DÍA" }] })`);
    await w(300);
    await apretar("Abrir en el editor de documentos", "#dzEditorGuion");
    await w(400);
    if (await ev(`!!document.querySelector("#dzEditorGuion")`)) mal("el editor de guiones no se cerró al pasar al de documentos", {});
    if (!/<b>INT\. CASA<\/b>/.test(await html())) mal("«Abrir en el editor de documentos» no abrió el Word con su formato", await html());

    // 9. imprimir: el contenedor y el @page
    const imp = await ev(`(async()=>{ await LOW.editorDocumento._armarImpresion(); const c = document.getElementById("docImprimir"), st = document.getElementById("docImprimirEstilo"); return { texto: c && c.textContent, css: st && st.textContent }; })()`);
    if (!/INT\. CASA/.test(imp.texto || "") || !/size:841\.9pt 595\.3pt/.test(imp.css || "")) mal("la impresión no lleva el texto o el tamaño de hoja", imp);
    if (errores.length) mal("errores en la página", errores);
    console.log("editor de documentos: todo OK (menú, teclado, formato, tablas, guardar, abrir Word, buscar, Archivo → Abrir, guion, impresión)");
  } finally {
    ws.close();
    await fetch(endpoint + "/json/close/" + target.id).catch(() => {});
  }
}
main().catch((e) => { console.error(e.message || e); process.exit(1); });
