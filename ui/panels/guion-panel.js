/* ══════════════════════════════════════════════════════════════════════════
   DEL GUION AL STORYBOARD (la ventana)

   Pedido de Mauro (dic-2026): «que yo le suba un guion y arme un guion técnico
   y un storyboard. No necesariamente las ilustraciones, pero sí las páginas,
   con la descripción de qué va en cada página».

   Storyboard → «Desde un guion…» (o Ventana → Del guion al storyboard…):
     1. se abre el guion (txt, Markdown, Fountain, Word, OpenDocument o PDF) o
        se pega el texto;
     2. «Armar guion técnico»: con la IA configurada en LOW (main.py
        `guion_tecnico`); sin IA, o si la IA no responde, un desglose básico
        (storyboard/guion-tecnico.js) que dice que es un borrador;
     3. la tabla se corrige en el lugar (tipo de plano, ángulo, movimiento,
        acción, diálogo, sonido, duración, transición);
     4. «Crear storyboard»: un panel por plano en el documento, sin dibujo,
        con su descripción, su toma y su duración. Un solo Ctrl+Z los saca;
     5. el guion técnico sale en PDF y en planilla (CSV), y las páginas del
        storyboard en PDF: seis recuadros por hoja con la descripción abajo.

   El guion y la tabla viven en la ventana mientras está abierta; lo que queda
   en el documento es el storyboard.

   @module panels/guion-panel
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const dz = () => (typeof DZ !== "undefined" ? DZ : null);
  const G = () => global.LOW && global.LOW.storyboard && global.LOW.storyboard.guionTecnico;
  const bridge = () => (global.pywebview && global.pywebview.api) || null;
  const el = (tag, cls, texto) => { const n = document.createElement(tag); if (cls) n.className = cls; if (texto != null) n.textContent = texto; return n; };
  const boton = (texto, titulo, fn, cls = "") => { const b = el("button", cls, texto); b.type = "button"; if (titulo) b.title = titulo; b.onclick = fn; return b; };

  const E = { panel: null, texto: "", nombre: "", guion: null, aviso: "", detalle: "normal", usarIA: true, ocupado: false, vista: "texto" };

  /* ── librerías de PDF (las mismas que el editor PDF, cargadas al usarlas) ── */
  let libs = null;
  async function librerias() {
    if (libs) return libs;
    const base = new URL("vendor/pdf/", document.baseURI).href;
    if (!global.PDFLib) await new Promise((ok, mal) => {
      const s = document.createElement("script"); s.src = base + "pdf-lib.min.js"; s.onload = ok; s.onerror = () => mal(new Error("no cargó pdf-lib"));
      document.head.appendChild(s);
    });
    libs = { PDFLib: global.PDFLib, base, pdfjs: null };
    return libs;
  }
  async function pdfjs() {
    const L = await librerias();
    if (!L.pdfjs) {
      L.pdfjs = await import(L.base + "pdf.min.mjs.js");
      L.pdfjs.GlobalWorkerOptions.workerSrc = L.base + "pdf.worker.min.mjs.js";
    }
    return L.pdfjs;
  }
  /** El texto de un PDF, con los renglones y los espacios entre bloques que
   *  necesita el desglose (un guion en PDF separa los bloques con aire). */
  async function textoDePdf(bytes) {
    const lib = await pdfjs();
    const doc = await lib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    const paginas = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const tc = await (await doc.getPage(n)).getTextContent();
      let out = "", y = null, alto = 12;
      for (const it of tc.items) {
        if (!("str" in it)) continue;
        const yy = it.transform[5], h = Math.abs(it.transform[3]) || alto;
        if (it.str && y != null && Math.abs(yy - y) > 0.5) {          // otro renglón
          if (!out.endsWith("\n")) out += "\n";
          if (Math.abs(yy - y) > h * 1.6 && !out.endsWith("\n\n")) out += "\n";   // con aire: otro bloque
        }
        out += it.str;
        if (it.hasEOL && !out.endsWith("\n")) out += "\n";
        if (it.str) { y = yy; alto = h; }
      }
      paginas.push(out.replace(/[ \t]+\n/g, "\n"));
    }
    return paginas.join("\n\n");
  }
  const b64aBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const bytesAb64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const nombreBase = () => (E.guion && E.guion.titulo) || E.nombre.replace(/\.[^.]+$/, "") || "guion";

  function avisar(t) {
    E.aviso = t;
    const n = E.panel && E.panel.querySelector(".gt-aviso");
    if (n) n.textContent = t; else if (typeof global.dzSetStatus === "function") global.dzSetStatus(" " + t);   // desde el storyboard, sin la ventana
  }

  /* ── acciones ─────────────────────────────────────────────────────────── */

  async function abrirArchivo() {
    const api = bridge();
    if (!api || typeof api.abrir_guion !== "function") return avisar("Abrir un archivo necesita la app de escritorio: pegá el texto acá.");
    let r;
    try { r = await api.abrir_guion(); } catch (e) { return avisar("No pude abrir el archivo: " + (e.message || e)); }
    if (!r || r.cancel) return;
    if (r.error) return avisar(r.error);
    let texto = r.texto || "";
    if (r.pdf_b64) {
      avisar("Leyendo el PDF…");
      try { texto = await textoDePdf(b64aBytes(r.pdf_b64)); }
      catch (e) { return avisar("No pude leer el texto del PDF (" + (e.message || e) + "). Si es un escaneo, no tiene texto: copiá y pegá el guion."); }
    }
    if (!texto.trim()) return avisar("«" + r.name + "» no tiene texto que se pueda leer.");
    E.texto = texto; E.nombre = r.name || ""; E.guion = null; E.vista = "texto";
    pintar();
    avisar("«" + E.nombre + "»: " + texto.trim().split(/\s+/).length + " palabras. Elegí el detalle y armá el guion técnico.");
  }

  async function armar() {
    const g = G(); if (!g || E.ocupado) return;
    const texto = E.texto.trim();
    if (!texto) return avisar("Abrí o pegá el guion primero.");
    const doc = dz() && dz().doc, fps = (doc && doc.scene.fps) || 24;
    E.ocupado = true; pintar();
    let guion = null, aviso = "";
    try {
      const api = bridge();
      if (E.usarIA && api && typeof api.guion_tecnico === "function") {
        avisar("Armando el guion técnico con la IA… puede tardar un minuto.");
        let r;
        try { r = await api.guion_tecnico(texto, { detalle: E.detalle, fps, titulo: g.tituloDe(texto) }); }
        catch (e) { r = { error: String(e && e.message || e) }; }
        if (r && r.guion) {
          guion = g.normalizar(r.guion, { origen: "ia", titulo: g.tituloDe(texto) });
          if (!guion.escenas.length) { guion = null; aviso = "La IA devolvió un guion técnico vacío"; }
        } else aviso = (r && r.error) || "La IA no respondió";
      }
      if (!guion) {
        guion = g.desglosar(texto, { detalle: E.detalle });
        aviso = (aviso ? aviso + ". " : "") + "Es un desglose básico, sin IA: revisá los planos antes de crear el storyboard.";
      }
    } finally { E.ocupado = false; }
    if (!guion.escenas.length) { pintar(); return avisar("No encontré escenas ni acciones en el texto."); }
    E.guion = guion; E.vista = "tabla";
    pintar();
    const r = g.resumen(guion);
    avisar((guion.origen === "ia" ? "Guion técnico armado con la IA: " : "") + r.escenas + " escena(s), " + r.planos + " plano(s), " + g.reloj(r.segundos) + " min."
      + (aviso ? " " + aviso : ""));
  }

  function crearStoryboard() {
    const g = G(), D = dz(), doc = D && D.doc;
    if (!E.guion) return;
    if (!doc || typeof doc.addStoryboardBoards !== "function") return avisar("Abrí o creá un documento de animación: el storyboard se guarda adentro del .low.");
    const shots = global.LOW.storyboard.shots;
    const aspecto = doc.scene.width && doc.scene.height ? doc.scene.width / doc.scene.height : 16 / 9;
    const paneles = g.aPaneles(E.guion, { fps: doc.scene.fps }).map((b) => {
      if (!shots) return b;
      // la misma toma que arma «+ Panel»: así el escenario y el generador de tomas la entienden
      const subject = shots.DEFAULT_SUBJECT;
      const camera = shots.frameShot(b.shot.type, subject, {}, { aspect: aspecto, angle: b.shot.angle });
      return Object.assign(b, { shot: { type: b.shot.type, angle: b.shot.angle, camera, subject,
        cast: [{ id: "fig_1", x: 0, z: 0, height: subject.height, pose: "de-pie" }], focus: "fig_1" } });
    });
    const ids = doc.addStoryboardBoards(paneles, "Storyboard desde el guion");
    if (!ids.length) return avisar("No se pudo agregar al storyboard.");
    if (typeof global.dzMarkDirty === "function") global.dzMarkDirty();
    if (typeof global.dzMenuAction === "function" && document.querySelector("#dzStoryboard")?.hidden) global.dzMenuAction("storyboard");
    if (D.sbView) { D.sbView.selectedId = ids[0]; D.sbView.render(); }
    avisar(ids.length + " panel(es) nuevos en el storyboard, sin dibujo. Un Ctrl+Z los saca a todos.");
  }

  async function guardarPdf(bytes, nombre) {
    const api = bridge();
    if (!api || typeof api.save_binary !== "function") {
      const a = el("a"); a.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })); a.download = nombre; a.click();
      return avisar("Descargado: " + nombre);
    }
    const r = await api.save_binary(bytesAb64(bytes), nombre);
    if (r && r.path) avisar("Guardado: " + r.path); else if (r && r.error) avisar("No se pudo guardar: " + r.error);
  }
  async function exportarTecnico() {
    if (!E.guion) return;
    try { const { PDFLib } = await librerias(); await guardarPdf(await G().pdfGuionTecnico(PDFLib, E.guion), nombreBase() + " - guion tecnico.pdf"); }
    catch (e) { avisar("No se pudo armar el PDF: " + (e.message || e)); }
  }
  async function exportarCsv() {
    if (!E.guion) return;
    const api = bridge(), nombre = nombreBase() + " - guion tecnico.csv";
    if (!api || typeof api.save_file !== "function") return avisar("Guardar necesita la app de escritorio.");
    const r = await api.save_file("", G().csv(E.guion), nombre);
    if (r && r.path) avisar("Guardado: " + r.path); else if (r && r.error) avisar("No se pudo guardar: " + r.error);
  }
  /** Las páginas: las del guion de la tabla o, desde el storyboard, las de
   *  los paneles del documento (con el dibujo si el plano ya lo tiene). */
  async function exportarPaginas(paneles, titulo) {
    try {
      const { PDFLib } = await librerias();
      const lista = paneles || G().panelesDelGuion(E.guion);
      if (!lista.length) return avisar("No hay planos para poner en páginas.");
      const bytes = await G().pdfStoryboard(PDFLib, lista, { titulo: titulo || nombreBase() });
      await guardarPdf(bytes, (titulo || nombreBase()) + " - storyboard.pdf");
    } catch (e) { avisar("No se pudo armar el PDF: " + (e.message || e)); }
  }
  /* ── la ventana ───────────────────────────────────────────────────────── */

  function abrir() {
    if (!E.panel) {
      E.panel = el("section", "gt-panel");
      E.panel.id = "dzGuionTecnico";
      E.panel.setAttribute("role", "dialog");
      E.panel.setAttribute("aria-label", "Del guion al storyboard");
      const cab = el("header", "gt-head");
      cab.append(el("strong", "", "Del guion al storyboard"), el("span", "gt-flex"),
        boton("×", "Cerrar (el storyboard que creaste queda en el documento)", cerrar, "gt-cerrar"));
      E.panel.append(cab, el("div", "gt-cuerpo"), el("div", "gt-aviso"));
      document.body.appendChild(E.panel);
      arrastrable(E.panel, cab);
    }
    pintar();
    return E.panel;
  }
  function cerrar() { if (E.panel) E.panel.remove(); E.panel = null; }

  function pintar() {
    if (!E.panel) return;
    const cuerpo = E.panel.querySelector(".gt-cuerpo");
    cuerpo.replaceChildren(E.vista === "tabla" && E.guion ? pintarTabla() : pintarTexto());
    E.panel.querySelector(".gt-aviso").textContent = E.aviso;
  }

  function pintarTexto() {
    const caja = el("div", "gt-texto");
    const barra = el("div", "gt-barra");
    barra.append(boton("Abrir archivo…", "Texto, Markdown, Fountain, Word (.docx), OpenDocument (.odt) o PDF", abrirArchivo),
      el("span", "gt-nombre", E.nombre ? "«" + E.nombre + "»" : ""));
    const area = el("textarea", "gt-area");
    area.placeholder = "Pegá el guion acá, o abrí un archivo.\n\nINT. CINE - NOCHE\n\nRosa enciende el proyector.\n\nROSA\n¿Quién está ahí?";
    area.value = E.texto; area.spellcheck = false;
    area.oninput = () => { E.texto = area.value; };
    const opciones = el("div", "gt-opciones");
    const detalle = el("select", "gt-detalle");
    detalle.title = "Cuántos planos por escena";
    for (const [v, t] of [["menos", "Pocos planos"], ["normal", "Puesta clásica"], ["mas", "Cobertura amplia"]]) {
      const o = el("option", "", t); o.value = v; o.selected = E.detalle === v; detalle.append(o);
    }
    detalle.onchange = () => { E.detalle = detalle.value; };
    const ia = el("label", "gt-ia"), tilde = el("input");
    tilde.type = "checkbox"; tilde.checked = E.usarIA; tilde.onchange = () => { E.usarIA = tilde.checked; };
    ia.title = "Usa el proveedor de IA configurado en LOW. Sin IA, o si no responde, sale un desglose básico para corregir";
    ia.append(tilde, document.createTextNode(" Con IA"));
    const armarB = boton(E.ocupado ? "Armando…" : "Armar guion técnico", "Arma la lista de planos de cada escena", armar, "gt-primario");
    armarB.disabled = E.ocupado;
    opciones.append(el("span", "gt-lbl", "Detalle"), detalle, ia, el("span", "gt-flex"));
    if (E.guion) opciones.append(boton("Ver la tabla", "Volver al guion técnico que ya armaste", () => { E.vista = "tabla"; pintar(); }));
    opciones.append(armarB);
    caja.append(barra, area, opciones);
    return caja;
  }

  function pintarTabla() {
    const g = G(), caja = el("div", "gt-tabla-caja");
    const r = g.resumen(E.guion);
    const barra = el("div", "gt-barra");
    barra.append(boton("← Guion", "Volver al texto del guion", () => { E.vista = "texto"; pintar(); }),
      el("span", "gt-resumen", r.escenas + " escena(s) · " + r.planos + " plano(s) · " + g.reloj(r.segundos) + " min" + (E.guion.origen === "ia" ? " · con IA" : " · desglose sin IA")),
      el("span", "gt-flex"),
      boton("Guion técnico PDF", "El guion técnico como tabla, en A4 apaisado", exportarTecnico),
      boton("Planilla CSV", "El guion técnico para la planilla de cálculo", exportarCsv),
      boton("Páginas PDF", "Las páginas del storyboard: seis recuadros vacíos por hoja con la descripción de cada plano", () => exportarPaginas(null)),
      boton("Crear storyboard", "Un panel por plano en el storyboard del documento (Ctrl+Z los saca)", crearStoryboard, "gt-primario"));
    const scroll = el("div", "gt-scroll"), tabla = el("table", "gt-tabla");
    const cab = el("tr");
    for (const t of ["Plano", "Tipo", "Ángulo", "Movimiento", "Acción", "Diálogo", "Sonido", "Seg.", "Transición y notas"]) cab.append(el("th", "", t));
    tabla.append(cab);
    const campo = (p, clave, tipo = "area") => {
      const n = el(tipo === "area" ? "textarea" : "input", "gt-campo");
      if (tipo !== "area") n.type = tipo;
      if (tipo === "number") { n.min = "0.5"; n.max = "120"; n.step = "0.5"; }
      n.value = p[clave] == null ? "" : p[clave]; n.rows = 2;
      n.oninput = () => { p[clave] = tipo === "number" ? Math.max(0.5, Math.min(120, parseFloat(n.value) || 0.5)) : n.value; if (tipo === "number") pintarResumen(); };
      return n;
    };
    const lista = (p, clave, opciones) => {
      const s = el("select", "gt-campo");
      for (const [v, t] of opciones) { const o = el("option", "", t); o.value = v; o.selected = p[clave] === v; s.append(o); }
      s.onchange = () => { p[clave] = s.value; };
      return s;
    };
    for (const e of E.guion.escenas) {
      const fila = el("tr", "gt-escena"), celda = el("td");
      celda.colSpan = 9;
      const enc = el("input", "gt-encabezado"); enc.value = e.encabezado; enc.placeholder = "Encabezado de la escena";
      enc.oninput = () => { e.encabezado = enc.value; };
      celda.append(el("b", "", "Escena " + e.numero + " "), enc);
      fila.append(celda); tabla.append(fila);
      for (const p of e.planos) {
        const tr = el("tr", "gt-plano"); tr.dataset.plano = e.numero + "." + p.numero;
        const td = (n) => { const c = el("td"); c.append(n); tr.append(c); };
        td(el("b", "", e.numero + "." + p.numero));
        td(lista(p, "tipo", g.TIPOS.map((t) => [t[0], t[1]])));
        td(lista(p, "angulo", g.ANGULOS));
        td(campo(p, "movimiento", "text"));
        td(campo(p, "accion"));
        const dialogo = el("div", "gt-dialogo"), quien = campo(p, "personaje", "text");
        quien.placeholder = "Personaje"; dialogo.append(quien, campo(p, "dialogo")); td(dialogo);
        td(campo(p, "sonido"));
        td(campo(p, "duracion", "number"));
        const nt = el("div", "gt-dialogo"), tr2 = campo(p, "transicion", "text");
        tr2.placeholder = "Transición"; nt.append(tr2, campo(p, "notas")); td(nt);
        tabla.append(tr);
      }
    }
    scroll.append(tabla);
    caja.append(barra, scroll);
    return caja;
  }
  function pintarResumen() {
    const n = E.panel && E.panel.querySelector(".gt-resumen"), g = G();
    if (!n || !E.guion) return;
    const r = g.resumen(E.guion);
    n.textContent = r.escenas + " escena(s) · " + r.planos + " plano(s) · " + g.reloj(r.segundos) + " min" + (E.guion.origen === "ia" ? " · con IA" : " · desglose sin IA");
  }

  /** Arrastre por el encabezado, como la planilla de producción. */
  function arrastrable(panel, asa) {
    asa.addEventListener("pointerdown", (ev) => {
      if (ev.target.closest("button, input")) return;
      ev.preventDefault();
      const r = panel.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
      const mover = (m) => {
        panel.style.left = Math.max(0, Math.min(innerWidth - 80, m.clientX - dx)) + "px";
        panel.style.top = Math.max(0, Math.min(innerHeight - 40, m.clientY - dy)) + "px";
        panel.style.right = "auto"; panel.style.bottom = "auto"; panel.style.transform = "none";
      };
      const soltar = () => { removeEventListener("pointermove", mover); removeEventListener("pointerup", soltar); };
      addEventListener("pointermove", mover); addEventListener("pointerup", soltar);
    });
  }

  /** Un guion que llega de otra ventana (el editor de guiones de LOW,
   *  guion/editor-guion.js): se carga sin pasar por un archivo y, con
   *  `armar`, se arma el guion técnico enseguida. */
  async function cargar(texto, nombre, opciones) {
    const t = String(texto || "");
    if (!t.trim()) { abrir(); return avisar("El guion está vacío: escribí algo en el editor primero."); }
    E.texto = t; E.nombre = nombre || ""; E.guion = null; E.vista = "texto";
    abrir();
    avisar("«" + (E.nombre || "guion") + "» llegó del editor: " + t.trim().split(/\s+/).length + " palabras.");
    if (opciones && opciones.armar) await armar();
    return E.guion;
  }

  /* ── la entrada de menú, sin tocar app.js (como la planilla de producción) ── */
  for (const tipo of ["mousedown", "click"]) document.addEventListener(tipo, (ev) => {
    const item = ev.target.closest && ev.target.closest('[data-act="guion-tecnico"]');
    if (item) abrir();
  }, true);

  global.LOW = global.LOW || {};
  global.LOW.guionPanel = { abrir, cerrar, armar, cargar, crearStoryboard, exportarPaginas, textoDePdf, librerias, estado: E };
})(typeof window !== "undefined" ? window : globalThis);
