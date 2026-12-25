/* E2E: EL EDITOR DE GUIONES (guion/editor-guion.js) en la página real.

   1. Ventana → «Editor de guion…» con el mouse abre el editor.
   2. Se escribe un guion con el teclado de verdad: Enter y Tab pasan de un
      elemento al siguiente (Encabezado → Acción → Personaje → Diálogo…), las
      sugerencias completan personajes y encabezados (INT. → lugar → momento),
      y las letras no disparan los atajos de la mesa de dibujo.
   3. Ctrl+Z / Ctrl+Y deshacen y rehacen en el editor (no en el documento).
   4. Paginación en vivo: con un guion largo hay saltos de página marcados, y
      la vista «Páginas» muestra las hojas con (MORE)/(CONT'D) y, al tildar
      «Numerar escenas», los números de escena.
   5. El navegador de escenas: una por encabezado; ↓ y arrastrar reordenan.
   6. Guardar en Fountain y en FDX (lo guardado vuelve a leerse igual); abrir
      un FDX; Ctrl+S guarda en la ruta abierta.
   7. Exportar PDF: tantas hojas como páginas, más la portada.
   8. «Al storyboard»: el guion llega a «Del guion al storyboard» y se arma el
      guion técnico sin volver a cargar nada.
   9. La planilla de producción: el paso Guion abre el editor y el paso
      Guion técnico sigue llevando a «Del guion al storyboard».
*/
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const base = process.argv[3] || "http://127.0.0.1:8791/ui/";
const path = require("path");
const PDFLib = require("../ui/vendor/pdf/pdf-lib.min.js");
global.window = global;
require(path.join(__dirname, "../ui/guion/formato-guion.js"));
const F = global.LOW.guion.formato;

const frase = "Rosa recorre la sala vacía, toca las butacas rotas y mira la pantalla manchada por la humedad.";
function guionLargo() {
  const l = ["Title: La última función", "Author: Alguien", ""];
  for (let k = 1; k <= 10; k++) {
    l.push("INT. CINE " + k + " - NOCHE", "", frase + " " + frase, "", "ROSA", "(en voz baja)",
      ("Treinta años y nadie vino. " + (k === 3 ? "Ni uno solo, ni los de siempre, ni los que juraban volver. ".repeat(12) : "")).trim(), "", "TOMÁS", "Yo vine.", "", "CORTE A:", "");
  }
  return l.join("\n");
}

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
  const clic = async (sel, donde) => {
    const r = await ev(`(()=>{ const n = document.querySelector(${JSON.stringify(sel)}); if (!n) return null; n.scrollIntoView({ block: "center" }); const b = n.getBoundingClientRect(); return { x: b.left + b.width * ${donde === "fin" ? 0.98 : 0.5}, y: b.top + Math.min(b.height / 2, 9) }; })()`);
    if (!r) mal("no está en la pantalla: " + sel, {});
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
    await w(200);
  };
  const botonDe = (texto) => `[...document.querySelectorAll("#dzEditorGuion button")].find(b => b.textContent.trim() === ${JSON.stringify(texto)})`;
  const apretar = async (texto) => {
    const ok = await ev(`(()=>{ const b = ${botonDe(texto)}; if (!b) return false; b.setAttribute("data-prueba", "1"); return true; })()`);
    if (!ok) mal("no está el botón «" + texto + "»", {});
    await clic('#dzEditorGuion button[data-prueba="1"]');
    await ev(`document.querySelector('#dzEditorGuion button[data-prueba="1"]')?.removeAttribute("data-prueba")`);
  };
  const TECLAS = { Enter: [13, "Enter"], Tab: [9, "Tab"], Backspace: [8, "Backspace"], ArrowDown: [40, "ArrowDown"], Escape: [27, "Escape"] };
  const tecla = async (key, mods = 0) => {
    const [vk, code] = TECLAS[key] || [key.toUpperCase().charCodeAt(0), /^\d$/.test(key) ? "Digit" + key : "Key" + key.toUpperCase()];
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods });
    await w(90);
  };
  const CTRL = 2, SHIFT = 8;
  const escribir = async (t) => { await send("Input.insertText", { text: t }); await w(120); };
  const modelo = () => ev(`LOW.editorGuion.estado.g.elementos.map(e => [e.tipo, e.texto])`);
  const sugerencias = () => ev(`(()=>{ const s = document.querySelector("#dzEditorGuion .eg-sug"); return s && !s.hidden ? [...s.children].map(li => li.textContent) : []; })()`);
  const esperar = async (expr, que, ms = 20000) => {
    for (let t = 0; t < ms; t += 200) { if (await ev(expr).catch(() => false)) return; await w(200); }
    mal("no llegó: " + que, await ev(`(document.querySelector("#dzEditorGuion .eg-aviso")||{}).textContent`).catch(() => ""));
  };

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: base + "index.html?mock=1" });
    for (let i = 0; i < 90; i++) { if (await ev('document.readyState==="complete"&&typeof dzMenuAction==="function"&&!!api&&!!window.LOW?.editorGuion&&!!window.LOW?.guionPanel').catch(() => false)) break; await w(400); }
    await ev(`(async()=>{ try{localStorage.clear()}catch(e){} dzMenuAction("nuevo"); await new Promise(r=>setTimeout(r,2800)); if (typeof closeL3d==="function") closeL3d(); return true; })()`);

    // 1. desde el menú Ventana
    await clic('.dz-menu[data-menu="ventana"]');
    await clic('.dz-menu[data-menu="ventana"] [data-act="editor-guion"]');
    await w(300);
    if (!(await ev(`!!document.querySelector("#dzEditorGuion .eg-texto[contenteditable=true]")`))) mal("Ventana → Editor de guion no abrió el editor", {});

    // 2. escribir con el teclado
    const herramienta = await ev(`DZ.tool || ""`);
    const pasosDoc = await ev(`DZ.history ? DZ.history.undoStack.length : -1`);
    await clic("#dzEditorGuion .eg-el");
    await escribir("int. cocina - noche");
    await tecla("Enter");
    await escribir("Ana pone la pava al fuego. Vuelve la vista hacia la ventana.");
    await tecla("Enter");
    await tecla("Tab");                          // acción vacía → personaje
    await escribir("ana");
    await tecla("Enter");                        // → diálogo
    await escribir("Ya es tarde.");
    await tecla("Enter");                        // → acción
    await tecla("Tab");                          // → personaje
    await escribir("a");
    let sug = await sugerencias();
    if (sug[0] !== "ANA") mal("al escribir «a» en un personaje no sugiere ANA", sug);
    await tecla("Enter");                        // acepta ANA y pasa al diálogo
    await tecla("Tab");                          // diálogo vacío → paréntesis
    await escribir("mira el reloj");
    await tecla("Enter");                        // → diálogo
    await escribir("Muy tarde.");
    await tecla("Enter");                        // → acción
    await tecla("Enter");                        // acción vacía → encabezado
    await escribir("INT. CO");
    sug = await sugerencias();
    if (sug[0] !== "INT. COCINA -") mal("el encabezado no sugiere el lugar ya usado", sug);
    await tecla("Tab");                          // acepta «INT. COCINA - »
    sug = await sugerencias();
    if (!sug.includes("INT. COCINA - NOCHE") || !sug.includes("INT. COCINA - DÍA")) mal("después del lugar no sugiere el momento (NOCHE, DÍA…)", sug);
    await escribir("D");
    sug = await sugerencias();
    if (sug[0] !== "INT. COCINA - DÍA") mal("«D» no sugiere DÍA", sug);
    await tecla("Tab");
    await tecla("Enter");
    await escribir("Amanece.");
    await w(300);
    let m = await modelo();
    const esperado = [["escena", "int. cocina - noche"], ["accion", "Ana pone la pava al fuego. Vuelve la vista hacia la ventana."], ["personaje", "ana"], ["dialogo", "Ya es tarde."],
      ["personaje", "ANA"], ["parentesis", "mira el reloj"], ["dialogo", "Muy tarde."], ["escena", "INT. COCINA - DÍA"], ["accion", "Amanece."]];
    if (JSON.stringify(m) !== JSON.stringify(esperado)) mal("Enter/Tab/sugerencias no armaron los elementos esperados", m);
    const vista = await ev(`(()=>{ const ps = [...document.querySelectorAll("#dzEditorGuion .eg-el")]; const cs = (p) => getComputedStyle(p);
      return { mayus: cs(ps[0]).textTransform, sangriaDialogo: parseFloat(cs(ps[3]).paddingLeft), sangriaPersonaje: parseFloat(cs(ps[2]).paddingLeft), ch: ps[0].getBoundingClientRect().width / 60 / (parseFloat(getComputedStyle(document.querySelector("#dzEditorGuion")).getPropertyValue("--eg-zoom")) || 1),
        fuente: cs(ps[0]).fontFamily, pegado: ps[3].classList.contains("eg-pegado") && !ps[1].classList.contains("eg-pegado") }; })()`);
    if (vista.mayus !== "uppercase" || !/Courier/i.test(vista.fuente) || !vista.pegado) mal("el formato en pantalla no es el de un guion (Courier, mayúsculas, diálogo pegado al personaje)", vista);
    if (Math.abs(vista.sangriaDialogo / vista.sangriaPersonaje - 0.5) > 0.02) mal("las sangrías de diálogo (2,5\") y personaje (3,5\") no guardan proporción", vista);
    if ((await ev(`DZ.tool || ""`)) !== herramienta) mal("escribir en el guion cambió la herramienta de la mesa de dibujo", await ev("DZ.tool"));
    const estado = await ev(`document.querySelector("#dzEditorGuion .eg-estado").textContent`);
    if (!/Página 1 de 1/.test(estado) || !/Escena 2 de 2/.test(estado) || !/Enter: Acción/.test(estado)) mal("la barra de estado no dice página, escena y qué hace Enter", estado);

    // 3. deshacer / rehacer
    await tecla("z", CTRL);
    m = await modelo();
    if (m[m.length - 1][1] !== "") mal("Ctrl+Z no deshizo lo último que se escribió", m.slice(-2));
    await tecla("z", CTRL);
    m = await modelo();
    if (m.length !== esperado.length - 1) mal("el segundo Ctrl+Z no deshizo el Enter", m.slice(-2));
    await tecla("y", CTRL); await tecla("y", CTRL);
    if (JSON.stringify(await modelo()) !== JSON.stringify(esperado)) mal("Ctrl+Y no rehizo", await modelo());
    if ((await ev(`DZ.history ? DZ.history.undoStack.length : -1`)) !== pasosDoc) mal("el Ctrl+Z del editor llegó al historial del documento", {});
    await tecla("4", CTRL);
    m = await modelo();
    if (m[8][0] !== "parentesis") mal("Ctrl+4 no puso el párrafo como Paréntesis", m[8]);
    await tecla("z", CTRL);

    // 4. paginación en vivo
    await ev(`LOW.editorGuion.cargarTexto(${JSON.stringify(guionLargo())}, "larga.fountain"); true`);
    await w(400);
    const P = F.paginar(F.deFountain(guionLargo()), { papel: "carta" });
    const saltos = await ev(`[...document.querySelectorAll("#dzEditorGuion .eg-el[data-salto]")].map(p => p.dataset.salto)`);
    const cruzan = await ev(`[...document.querySelectorAll("#dzEditorGuion .eg-el[data-cruza]")].map(p => p.dataset.cruza)`);
    if (saltos.length + cruzan.length !== P.paginas.length - 1) mal("los saltos de página marcados no son los de la paginación", { saltos, cruzan, paginas: P.paginas.length });
    if (!cruzan.some((c) => /MORE/.test(c))) mal("el diálogo que cruza de página no avisa (MORE)/(CONT'D)", cruzan);
    await apretar("Páginas");
    await w(300);
    const hojas = await ev(`(()=>{ const hs = [...document.querySelectorAll("#dzEditorGuion .eg-pag")]; return { n: hs.length, visibles: getComputedStyle(document.querySelector("#dzEditorGuion .eg-paginas")).display !== "none",
      num2: hs[1] && hs[1].querySelector(".eg-pag-num")?.textContent, more: hs.findIndex(h => [...h.querySelectorAll(".eg-r")].pop()?.textContent === "(MORE)"),
      contd: hs.map(h => h.querySelector(".eg-r")?.textContent) }; })()`);
    if (hojas.n !== P.paginas.length || !hojas.visibles || hojas.num2 !== "2.") mal("la vista Páginas no muestra las hojas con su número", hojas);
    if (hojas.more < 0 || hojas.contd[hojas.more + 1] !== "ROSA (CONT'D)") mal("en la vista Páginas falta (MORE) al pie y ROSA (CONT'D) arriba", hojas);
    await clic("#dzEditorGuion .eg-numerar input");
    await w(300);
    const nums = await ev(`[...document.querySelectorAll("#dzEditorGuion .eg-r-num")].map(r => r.dataset.num)`);
    if (nums.join() !== "1,2,3,4,5,6,7,8,9,10") mal("«Numerar escenas» no numeró las escenas en las páginas", nums);
    await apretar("Escribir");
    if ((await ev(`[...document.querySelectorAll("#dzEditorGuion .eg-el[data-num]")].length`)) !== 10) mal("los números de escena no aparecen en la hoja", {});

    // 5. el navegador de escenas
    let escenas = await ev(`[...document.querySelectorAll("#dzEditorGuion .eg-esc .eg-esc-tit")].map(n => n.textContent)`);
    if (escenas.length !== 10 || escenas[0] !== "INT. CINE 1 - NOCHE") mal("el navegador no tiene una entrada por escena", escenas);
    const datos = await ev(`document.querySelector("#dzEditorGuion .eg-esc .eg-esc-dato").textContent`);
    if (!/pág\. 1 · \d/.test(datos)) mal("la escena no dice en qué página empieza ni cuánto ocupa", datos);
    await clic('#dzEditorGuion .eg-esc:first-child button[title="Bajar la escena"]');
    escenas = await ev(`[...document.querySelectorAll("#dzEditorGuion .eg-esc .eg-esc-tit")].map(n => n.textContent)`);
    m = await modelo();
    if (escenas[0] !== "INT. CINE 2 - NOCHE" || escenas[1] !== "INT. CINE 1 - NOCHE" || m.length !== F.deFountain(guionLargo()).elementos.length) mal("↓ no bajó la primera escena con todo lo suyo", escenas.slice(0, 3));
    // arrastrar la última escena arriba de todo
    await ev(`(()=>{ const items = document.querySelectorAll("#dzEditorGuion .eg-esc"); const dt = new DataTransfer(); const de = items[items.length - 1], a = items[0];
      de.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt })); const b = a.getBoundingClientRect();
      a.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt, clientY: b.top + 2 }));
      a.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientY: b.top + 2 })); de.dispatchEvent(new DragEvent("dragend", { bubbles: true })); return true; })()`);
    await w(200);
    escenas = await ev(`[...document.querySelectorAll("#dzEditorGuion .eg-esc .eg-esc-tit")].map(n => n.textContent)`);
    if (escenas[0] !== "INT. CINE 10 - NOCHE" || escenas.length !== 10) mal("arrastrar no llevó la última escena arriba", escenas.slice(0, 3));
    await clic('#dzEditorGuion .eg-esc:nth-child(3)');
    if (!(await ev(`(()=>{ const s = getSelection(); const p = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentNode).closest(".eg-el"); return !!p && p.dataset.tipo === "escena" && /CINE 1 /.test(p.textContent + " "); })()`)))
      mal("un clic en la escena no llevó el cursor a su encabezado", {});
    await tecla("z", CTRL); await tecla("z", CTRL);
    escenas = await ev(`[...document.querySelectorAll("#dzEditorGuion .eg-esc .eg-esc-tit")].map(n => n.textContent)`);
    if (escenas[0] !== "INT. CINE 1 - NOCHE") mal("Ctrl+Z no deshizo los reordenamientos", escenas.slice(0, 3));

    // 6. guardar y abrir
    await ev(`window.__guionGuardados = []; true`);
    await apretar("Guardar");
    await esperar(`(window.__guionGuardados||[]).length === 1`, "guardar en Fountain");
    let g = await ev(`window.__guionGuardados[0]`);
    if (g.nombre !== "larga.fountain" || g.ruta !== "") mal("Guardar no propuso el nombre en Fountain", g);
    const vuelta = F.deFountain(g.texto);
    m = await modelo();
    if (JSON.stringify(vuelta.elementos.map((e) => [e.tipo, e.texto])) !== JSON.stringify(m.map(([t, x]) => [t, ["escena", "transicion", "toma"].includes(t) ? x.toLocaleUpperCase("es") : x])) || vuelta.titulo !== "La última función")
      mal("el Fountain guardado no se vuelve a leer igual", { vuelta: vuelta.elementos.slice(0, 4), m: m.slice(0, 4) });
    if (await ev(`document.querySelector("#dzEditorGuion .eg-archivo").textContent`) !== "larga.fountain")
      mal("después de guardar sigue marcado como modificado", await ev(`document.querySelector("#dzEditorGuion .eg-archivo").textContent`));
    await ev(`(()=>{ const s = document.querySelector("#dzEditorGuion .eg-formato"); s.value = "fdx"; s.dispatchEvent(new Event("change")); return true; })()`);
    await apretar("Guardar");
    await esperar(`(window.__guionGuardados||[]).length === 2`, "guardar en FDX");
    g = await ev(`window.__guionGuardados[1]`);
    if (g.nombre !== "larga.fdx" || g.ruta !== "" || !/^<\?xml/.test(g.texto) || !/<FinalDraft/.test(g.texto)) mal("Guardar en FDX no pidió ruta nueva o no escribió FDX", { nombre: g.nombre, ruta: g.ruta, ini: g.texto.slice(0, 80) });
    if (JSON.stringify(F.deFdx(g.texto).elementos.map((e) => [e.tipo, e.texto])) !== JSON.stringify(m)) mal("el FDX guardado no se vuelve a leer igual", {});
    const fdx = F.aFdx({ titulo: "El cine", elementos: [{ tipo: "escena", texto: "INT. CINE - NOCHE" }, { tipo: "accion", texto: "Rosa enciende el proyector." },
      { tipo: "personaje", texto: "ROSA" }, { tipo: "dialogo", texto: "¿Quién está ahí?" }] }, { papel: "a4" });
    await ev(`window.__guionEditorArchivo = { name: "cine.fdx", path: "C:\\\\mock\\\\cine.fdx", texto: ${JSON.stringify(fdx)}, formato: "fdx" }; true`);
    await apretar("Abrir…");
    await w(300);
    m = await modelo();
    if (JSON.stringify(m) !== JSON.stringify([["escena", "INT. CINE - NOCHE"], ["accion", "Rosa enciende el proyector."], ["personaje", "ROSA"], ["dialogo", "¿Quién está ahí?"]]))
      mal("abrir un FDX no cargó sus elementos", m);
    if ((await ev(`document.querySelector("#dzEditorGuion .eg-papel").value`)) !== "a4") mal("el papel del FDX (A4) no se respetó", {});
    await clic("#dzEditorGuion .eg-el:last-child", "fin");
    await escribir(" ¿Tomás?");
    await tecla("s", CTRL);
    await esperar(`(window.__guionGuardados||[]).length === 3`, "Ctrl+S");
    g = await ev(`window.__guionGuardados[2]`);
    if (g.ruta !== "C:\\mock\\cine.fdx" || !/¿Quién está ahí\? ¿Tomás\?/.test(g.texto)) mal("Ctrl+S no guardó en la ruta abierta lo que se escribió", { ruta: g.ruta });

    // 6b. Word y Excel (los lee oficina_archivo.py sin Office; acá llega lo leído)
    await ev(`window.__guionEditorArchivo = { name: "desglose.xlsx", path: "C:\\\\mock\\\\desglose.xlsx", formato: "planilla", hojas: [
      { nombre: "Notas", filas: [["para el equipo"]] },
      { nombre: "Guion", filas: [["Esc.", "Int/Ext", "Lugar", "Momento", "Acción", "Personaje", "Diálogo"], ["1", "Ext", "Plaza", "Noche", "Llueve.", "ROSA", "Vamos."]] }] }; true`);
    await apretar("Abrir…");
    await w(300);
    if (!(await ev(`!!document.querySelector("#dzEditorGuion .eg-pregunta")`))) mal("abrir un Excel tiene que preguntar antes de convertirlo a guion", {});
    if ((await modelo()).some((e) => e[1] === "Llueve.")) mal("convirtió el Excel antes de que se eligiera", {});
    await apretar("Convertir a guion");
    await w(200);
    m = await modelo();
    if (JSON.stringify(m) !== JSON.stringify([["escena", "EXT. PLAZA - NOCHE"], ["accion", "Llueve."], ["personaje", "ROSA"], ["dialogo", "Vamos."]]))
      mal("abrir un Excel no armó el guion desde sus columnas", m);
    if (!/hoja «Guion»/.test(await ev(`document.querySelector("#dzEditorGuion .eg-aviso").textContent`))) mal("el aviso no dice de qué hoja salió el guion", {});
    await tecla("s", CTRL);
    await esperar(`(window.__guionGuardados||[]).length === 4`, "Ctrl+S tras abrir un Excel");
    g = await ev(`window.__guionGuardados[3]`);
    if (g.ruta !== "" || g.nombre !== "desglose.fdx") mal("guardar lo abierto de un Excel tiene que pedir dónde (nunca pisar el .xlsx)", { ruta: g.ruta, nombre: g.nombre });
    await ev(`window.__guionEditorArchivo = { name: "viejo.doc", path: "C:\\\\mock\\\\viejo.doc", formato: "documento", parrafos: [
      { texto: "INT. BAR - NOCHE" }, { texto: "" }, { texto: "Humo." }, { texto: "" }, { texto: "MOZO" }, { texto: "Cerramos." }] }; true`);
    await apretar("Abrir…");
    await w(300);
    await tecla("Escape");
    await w(150);
    if (await ev(`!!document.querySelector("#dzEditorGuion .eg-pregunta")`)) mal("Escape tiene que cancelar la pregunta", {});
    if ((await modelo()).some((e) => e[1] === "Humo.")) mal("cancelar igual abrió el Word", {});
    await apretar("Abrir…");
    await w(300);
    await apretar("Abrir sin cambiar el formato");
    await w(200);
    m = await modelo();
    if (JSON.stringify(m) !== JSON.stringify([["general", "INT. BAR - NOCHE"], ["general", "Humo."], ["general", "MOZO"], ["general", "Cerramos."]]))
      mal("«Abrir sin cambiar el formato» tiene que dejar cada párrafo como General, tal cual", m);
    await apretar("Abrir…");
    await w(300);
    await apretar("Convertir a guion");
    await w(200);
    m = await modelo();
    if (JSON.stringify(m) !== JSON.stringify([["escena", "INT. BAR - NOCHE"], ["accion", "Humo."], ["personaje", "MOZO"], ["dialogo", "Cerramos."]]))
      mal("abrir un Word no armó el guion desde sus párrafos", m);
    // 6c. Archivo → Abrir documento con un Word: lo abre el editor (antes: «Unexpected token 'P', "PK…" is not valid JSON»)
    await ev(`LOW.editorGuion.cerrar(); window.__abrirDialogo = () => ({ path: "C:\\\\mock\\\\otro.docx", name: "otro.docx", guion: { name: "otro.docx", path: "C:\\\\mock\\\\otro.docx", formato: "documento",
      parrafos: [{ texto: "EXT. RÍO - DÍA" }, { texto: "" }, { texto: "Agua." }] } }); window.__avisosDoc = []; true`);
    const abrio = await ev(`dzSceneOpen().then((x) => x)`);
    await w(300);
    await apretar("Convertir a guion");
    await w(200);
    m = await modelo();
    if (abrio !== true || JSON.stringify(m) !== JSON.stringify([["escena", "EXT. RÍO - DÍA"], ["accion", "Agua."]]))
      mal("Archivo → Abrir documento con un Word no lo mandó al editor de guiones", { abrio, m });
    if (!(await ev(`!!document.querySelector("#dzEditorGuion") && !document.querySelector("#dzEditorGuion").hidden`))) mal("el editor no quedó abierto tras Abrir documento", {});
    await ev(`window.__abrirDialogo = null; true`);

    // 7. PDF
    await ev(`LOW.editorGuion.cargarTexto(${JSON.stringify(guionLargo())}, "larga.fountain"); window.__binarios = []; true`);
    await apretar("Exportar PDF");
    await esperar(`(window.__binarios||[]).length === 1`, "el PDF");
    const bin = await ev(`window.__binarios[0]`);
    const pdf = await PDFLib.PDFDocument.load(Buffer.from(bin.b64, "base64"));
    const papel = await ev(`document.querySelector("#dzEditorGuion .eg-papel").value`);
    const PP = F.paginar(F.deFountain(guionLargo()), { papel });
    if (bin.nombre !== "larga.pdf" || pdf.getPageCount() !== PP.paginas.length + 1) mal("el PDF no tiene la portada y una hoja por página", { nombre: bin.nombre, hojas: pdf.getPageCount(), paginas: PP.paginas.length });

    // 8. al storyboard
    await apretar("Al storyboard");
    await esperar(`document.querySelectorAll("#dzGuionTecnico tr.gt-plano").length > 0`, "el guion técnico armado desde el editor");
    const gt = await ev(`({ escenas: document.querySelectorAll("#dzGuionTecnico tr.gt-escena").length, texto: LOW.guionPanel.estado.texto, nombre: LOW.guionPanel.estado.nombre })`);
    if (gt.escenas !== 10 || !/INT\. CINE 3 - NOCHE/.test(gt.texto) || gt.nombre !== "larga") mal("el guion técnico no salió de lo que había en el editor", gt);
    await ev(`LOW.guionPanel.cerrar(); LOW.editorGuion.cerrar(); true`);

    // 9. la planilla de producción
    await clic('.dz-menu[data-menu="ventana"]');
    await clic('.dz-menu[data-menu="ventana"] [data-act="produccion"]');
    await w(300);
    await clic("#dzProduccion .prod-primario");
    if (!(await ev(`!!document.querySelector('#dzProduccion [data-paso="guion-tecnico"] .prod-ir')`))) mal("la planilla no tiene el paso Guion técnico", {});
    await clic('#dzProduccion [data-paso="guion"] .prod-ir');
    await w(300);
    if (!(await ev(`!!document.querySelector("#dzEditorGuion")`))) mal("«Ir» del paso Guion no abrió el editor", {});
    if (!(await ev(`document.querySelectorAll("#dzEditorGuion .eg-esc").length === 10`))) mal("al reabrir, el editor no trajo el borrador", {});
    await ev(`LOW.editorGuion.cerrar(); true`);
    await clic('#dzProduccion [data-paso="guion-tecnico"] .prod-ir');
    await w(300);
    if (!(await ev(`!!document.querySelector("#dzGuionTecnico")`))) mal("«Ir» del paso Guion técnico no abrió «Del guion al storyboard»", {});

    const errPagina = await ev("(window.__errs||[]).slice(0,3)");
    if (errores.length || (errPagina && errPagina.length)) mal("errores en la página", [...errores, ...(errPagina || [])]);
    console.log("E2E del editor de guion OK " + JSON.stringify({ elementos: esperado.length, paginas: P.paginas.length, pdf: pdf.getPageCount(), guionTecnico: gt.escenas }));
  } finally {
    ws.close(); try { await fetch(endpoint + "/json/close/" + target.id); } catch (_) { /* nada */ }
  }
}
main().catch((e) => { console.error(e.stack || e); process.exit(1); });
