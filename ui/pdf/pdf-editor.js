/* ══════════════════════════════════════════════════════════════════════════
   EDITOR PDF DE LOW — LEER Y ANOTAR COMO EN READER, EDITAR COMO EN ILLUSTRATOR

   Pedido de Mauro (dic-2026): «que se puedan abrir y editar PDFs al mejor
   estilo Illustrator y Adobe Reader».

   Una pantalla propia, encima de todo (como el estudio 3D):
   · LEER: páginas dibujadas por pdf.js (el motor de Firefox), miniaturas,
     zoom, buscar, seleccionar y copiar texto, arrastrar con la mano.
   · ANOTAR (Reader): resaltar, subrayar, tachar, nota, cuadro de texto,
     lápiz, rectángulo, elipse, flecha. Son anotaciones de verdad del PDF: se
     ven igual en Acrobat, Chrome o Edge y se pueden seguir editando allá.
   · EDITAR (Illustrator): Selección (V) para tomar cualquier objeto de la
     página —texto, trazo, imagen, anotación—, moverlo, escalarlo con los
     tiradores, recolorearlo, cambiarle el grosor o borrarlo; doble clic en un
     texto lo reescribe. Selección directa (A) mueve los nodos de un trazo.
     Texto (T), rectángulo (M), elipse (L), línea (\) e imagen agregan cosas.
   · PÁGINAS: rotar, duplicar, borrar, insertar en blanco, unir otro PDF,
     ordenar arrastrando la miniatura, extraer.
   · FORMULARIOS: llenar los campos del PDF.
   Todo con Ctrl+Z / Ctrl+Y y Guardar / Guardar como.

   Lo que se edita toca SÓLO ese objeto en el programa de la página
   (pdf-contenido.js); el resto queda byte por byte. Se entra desde Archivo →
   «Abrir PDF…» del estudio 2D o con un clic en un .pdf del árbol del proyecto.

   @module pdf/editor
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const PX_POR_PT = 96 / 72;
  const C = () => global.LOW.pdf.contenido;
  const D = () => global.LOW.pdf.documento;
  const M = () => C().mat;

  /* ── estado ───────────────────────────────────────────────────────────── */
  const E = {
    raiz: null, lib: null, pdf: null, tarea: null, doc: null, bytes: null, ruta: null, nombre: "",
    sucio: false, soloLectura: false, version: 0, zoom: 1, ajuste: "ancho",
    h: "sel", pags: [], actual: 0, pagsSel: new Set(),
    sel: null,            // {pagina, items:[{tipo:"obj"|"grupo"|"anot", ids?, ref?, caja}]}
    deshacer: [], rehacer: [], ocupado: false,
    relleno: [0.88, 0.25, 0.2], trazo: [0.1, 0.1, 0.1], sinRelleno: false, sinTrazo: false, ancho: 1.5,
    tamTexto: 14, colorTexto: [0, 0, 0], colorAnot: [1, 0.85, 0.1], colorTinta: [0.85, 0.1, 0.1],
    buscar: { q: "", hits: [], k: -1 }, anots: new Map(), campos: null,
  };
  const $ = (s, r) => (r || E.raiz).querySelector(s);
  const avisar = (t) => { const n = E.raiz && $(".pdfv-msg"); if (n) n.textContent = t || ""; };
  const hex = (c) => "#" + (c || [0, 0, 0]).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
  const rgb = (h) => [1, 3, 5].map((k) => parseInt(h.substr(k, 2), 16) / 255);
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

  /* ── librerías (se cargan recién al abrir el primer PDF) ──────────────── */
  async function cargarLibs() {
    if (E.lib) return E.lib;
    const base = new URL("vendor/pdf/", document.baseURI).href;
    if (!global.PDFLib) await new Promise((ok, mal) => {
      const s = document.createElement("script"); s.src = base + "pdf-lib.min.js"; s.onload = ok; s.onerror = () => mal(new Error("no cargó pdf-lib"));
      document.head.appendChild(s);
    });
    let pdfjs;
    try { pdfjs = await import(base + "pdf.min.mjs.js"); }
    catch (e) { throw new Error("no cargó pdf.js (" + (location.protocol === "file:" ? "en modo seguro LOW no puede leer PDF" : e.message) + ")"); }
    pdfjs.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs.js";
    E.lib = { pdfjs, base };
    return E.lib;
  }

  /* ── iconos ───────────────────────────────────────────────────────────── */
  const IC = {
    mano: '<path d="M8 11V5.5a1.5 1.5 0 0 1 3 0V10m0-5.5V4a1.5 1.5 0 0 1 3 0v6m0-4.5a1.5 1.5 0 0 1 3 0V12m0-3.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-4.6-2.2L4.2 15.6a1.6 1.6 0 0 1 2.4-2.1L8 15"/>',
    texto: '<path d="M8 4h8M12 4v16M8 20h8"/>',
    sel: '<path d="M5 3l14 8-6 1.6L10 19z" fill="currentColor"/>',
    directa: '<path d="M5 3l14 8-6 1.6L10 19z"/>',
    t: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
    elipse: '<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>',
    linea: '<path d="M5 19L19 5"/>',
    imagen: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><path d="M20 16l-5-5-8 8"/>',
    resaltar: '<path d="M4 20h7M14.5 4.5l5 5L11 18H6v-5z"/>',
    subrayar: '<path d="M7 4v6a5 5 0 0 0 10 0V4M5 20h14"/>',
    tachar: '<path d="M16 6.5A4 3.5 0 0 0 8.5 8c0 4 7.5 3 7.5 8a4 3.5 0 0 1-8 .5M4 12h16"/>',
    nota: '<path d="M5 4h14v12l-4 4H5zM15 20v-4h4M8 9h8M8 12.5h6"/>',
    cuadro: '<rect x="3.5" y="5" width="17" height="14" rx="1"/><path d="M8 9h8M12 9v7"/>',
    lapiz: '<path d="M4 20c2-1 3-4 5-4s1.5 3 4 3 3-6 7-9"/>',
    "anot-rect": '<rect x="4" y="6" width="16" height="12" rx="1" stroke-dasharray="3 2"/>',
    "anot-elipse": '<ellipse cx="12" cy="12" rx="8.5" ry="6.5" stroke-dasharray="3 2"/>',
    flecha: '<path d="M5 19L19 5M10 5h9v9"/>',
    campos: '<rect x="3.5" y="7" width="17" height="10" rx="1.5"/><path d="M7 10v4"/>',
  };
  const HERR = [
    ["Leer"], ["mano", "Mano (H): arrastrar la página"], ["texto", "Seleccionar texto para copiar"],
    ["Anotar"], ["resaltar", "Resaltar texto: seleccionalo"], ["subrayar", "Subrayar texto"], ["tachar", "Tachar texto"],
    ["nota", "Nota: clic donde va"], ["cuadro", "Cuadro de texto: arrastrá"], ["lapiz", "Lápiz: dibujá a mano"],
    ["anot-rect", "Rectángulo (anotación)"], ["anot-elipse", "Elipse (anotación)"], ["flecha", "Flecha (anotación)"],
    ["Editar"], ["sel", "Selección (V): tomar, mover, escalar; doble clic en un texto lo reescribe"], ["directa", "Selección directa (A): nodos de un trazo"],
    ["t", "Texto (T): clic y escribí"], ["rect", "Rectángulo (M)"], ["elipse", "Elipse (L)"], ["linea", "Línea (\\)"], ["imagen", "Colocar imagen (PNG / JPG)"],
    ["Formulario"], ["campos", "Llenar el formulario (F)"],
  ];
  const TECLAS = { h: "mano", v: "sel", a: "directa", t: "t", m: "rect", l: "elipse", "\\": "linea", f: "campos" };
  const DE_EDICION = new Set(["sel", "directa", "t", "rect", "elipse", "linea", "imagen"]);
  const DE_ANOTAR = new Set(["resaltar", "subrayar", "tachar", "nota", "cuadro", "lapiz", "anot-rect", "anot-elipse", "flecha"]);

  /* ── armar la pantalla ────────────────────────────────────────────────── */
  function armar() {
    if (E.raiz) return;
    const r = document.createElement("div");
    r.id = "pdfView"; r.className = "pdfv"; r.hidden = true; r.dataset.h = E.h;
    r.innerHTML = `
      <div class="pdfv-barra">
        <span class="pdfv-marca">PDF</span><span class="pdfv-nombre" title=""></span>
        <button data-a="abrir" title="Abrir un PDF (Ctrl+O)">Abrir…</button>
        <button data-a="guardar" title="Guardar (Ctrl+S)">Guardar</button>
        <button data-a="guardar-como" title="Guardar como (Ctrl+Shift+S)">Guardar como…</button>
        <button data-a="imprimir" title="Imprimir con el diálogo de Windows: elegís la impresora y sus opciones (Ctrl+P)">Imprimir…</button>
        <span class="pdfv-sep"></span>
        <button data-a="deshacer" title="Deshacer (Ctrl+Z)">↶</button><button data-a="rehacer" title="Rehacer (Ctrl+Y)">↷</button>
        <span class="pdfv-sep"></span>
        <button data-a="zoom-" title="Alejar (Ctrl+−)">−</button><span class="pdfv-zoom">100%</span><button data-a="zoom+" title="Acercar (Ctrl++)">+</button>
        <button data-a="ancho" title="Ajustar al ancho">Ancho</button><button data-a="pagina" title="Página entera (Ctrl+0)">Página</button>
        <span class="pdfv-sep"></span>
        <input class="pdfv-buscar" type="search" placeholder="Buscar (Ctrl+F)" spellcheck="false">
        <button data-a="buscar-ant" title="Anterior (Shift+Enter)">‹</button><button data-a="buscar-sig" title="Siguiente (Enter)">›</button>
        <span class="pdfv-cuenta"></span>
        <span class="pdfv-flex"></span>
        <button class="pdfv-cerrar" data-a="cerrar" title="Cerrar el PDF y volver a LOW">✕</button>
      </div>
      <div class="pdfv-pestanas" hidden></div>
      <div class="pdfv-aviso" hidden></div>
      <div class="pdfv-cuerpo">
        <aside class="pdfv-herr"></aside>
        <aside class="pdfv-mini">
          <div class="pdfv-mini-acc">
            <button data-a="rot-izq" title="Rotar a la izquierda las páginas elegidas">↺</button>
            <button data-a="rot-der" title="Rotar a la derecha">↻</button>
            <button data-a="dup" title="Duplicar la página">⧉</button>
            <button data-a="blanco" title="Insertar una página en blanco después">＋</button>
            <button data-a="unir" title="Insertar las páginas de otro PDF después de ésta">Unir…</button>
            <button data-a="extraer" title="Guardar las páginas elegidas como un PDF nuevo">Extraer…</button>
            <button data-a="borrar-pag" class="peligro" title="Borrar las páginas elegidas">Borrar</button>
          </div>
          <div class="pdfv-mini-lista"></div>
        </aside>
        <main class="pdfv-hojas" tabindex="0"><div class="pdfv-hojas-in"></div></main>
        <aside class="pdfv-prop"></aside>
      </div>
      <div class="pdfv-estado"><span class="pdfv-pagnum"></span><span class="pdfv-msg"></span></div>
      <input type="file" class="pdfv-archivo" hidden>`;
    document.body.appendChild(r);
    E.raiz = r;
    const herr = $(".pdfv-herr");
    for (const [k, titulo] of HERR) {
      if (!titulo) { herr.insertAdjacentHTML("beforeend", `<div class="grupo">${k}</div>`); continue; }
      herr.insertAdjacentHTML("beforeend", `<button data-h="${k}" title="${esc(titulo)}"><svg viewBox="0 0 24 24">${IC[k]}</svg></button>`);
    }
    r.addEventListener("click", alClic);
    r.addEventListener("keydown", (e) => e.stopPropagation());
    $(".pdfv-buscar").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); buscar(e.shiftKey ? -1 : 1); } });
    $(".pdfv-buscar").addEventListener("input", () => { E.buscar.q = ""; });
    const hojas = $(".pdfv-hojas");
    hojas.addEventListener("scroll", () => { programarDibujo(); paginaActualPorScroll(); }, { passive: true });
    hojas.addEventListener("pointerdown", manoAbajo);
    hojas.addEventListener("wheel", (e) => { if (e.ctrlKey) { e.preventDefault(); zoomA(E.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
    document.addEventListener("pointerup", alSoltarTexto, true);
    window.addEventListener("keydown", teclas, true);
    window.addEventListener("resize", () => { if (!r.hidden && E.ajuste) ajustar(E.ajuste); });
    // soltar un PDF o una imagen encima
    r.addEventListener("dragover", (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); r.classList.add("soltar"); } });
    r.addEventListener("dragleave", (e) => { if (e.target === r || !r.contains(e.relatedTarget)) r.classList.remove("soltar"); });
    r.addEventListener("drop", soltarArchivo);
    elegirHerramienta(E.h);
    pintarProps();
  }

  /* ── pestañas: varios PDF abiertos a la vez ───────────────────────────────
     Abrir otro PDF ya no reemplaza al que estaba: suma una pestaña. Así, abrir
     las 4 hojas de un plano de una vez (o «Abrir con → LOW» con varios
     archivos, que la otra instancia de LOW le pasa a ésta) deja las 4 a mano.
     Cada pestaña guarda lo propio de su documento; la vista (pdf.js) es una
     sola y se rearma al cambiar. E.bytes siempre es el estado actual del
     documento (cambio() lo actualiza), así que nada se pierde al cambiar. */
  const PROPIOS = ["doc", "bytes", "ruta", "nombre", "sucio", "soloLectura", "deshacer", "rehacer", "actual", "zoom", "ajuste", "pagsSel", "buscar"];
  const P = { lista: [], activa: -1 };
  const foto = () => { const t = {}; for (const k of PROPIOS) t[k] = E[k]; t.scroll = E.raiz ? $(".pdfv-hojas").scrollTop : 0; return t; };
  function guardarActiva() { if (P.activa >= 0 && P.lista[P.activa]) Object.assign(P.lista[P.activa], foto()); }
  function pintarPestanas() {
    const barra = E.raiz && $(".pdfv-pestanas"); if (!barra) return;
    guardarActiva();
    barra.hidden = P.lista.length < 2;
    barra.innerHTML = P.lista.map((t, i) => `<div class="pdfv-pest${i === P.activa ? " activa" : ""}" data-pest="${i}" title="${esc(t.ruta || t.nombre)}">` +
      `<span>${t.sucio ? "● " : ""}${esc(t.nombre)}</span><button data-cerrar-pest="${i}" title="Cerrar este PDF">✕</button></div>`).join("");
  }
  /** Antes de cambiar de documento: se confirma el texto a medio escribir (iba
   *  a parar al PDF NUEVO), se cierra el panel de imprimir (imprimía el nuevo) y
   *  se espera a que termine lo que se esté haciendo con el de ahora. */
  async function dejarListo() {
    global.LOW.pdf.imprimir?.cancelar?.();
    const ae = document.activeElement; if (ae && ae !== document.body && E.raiz?.contains(ae)) ae.blur();
    while (E.ocupado || E.preparando) await new Promise((r) => setTimeout(r, 40));
  }
  async function irAPestana(i) {
    const destino = P.lista[i];
    if (i === P.activa || !destino) return;
    await dejarListo();
    i = P.lista.indexOf(destino); if (i < 0 || i === P.activa) return;
    guardarActiva();
    P.activa = i;
    const t = P.lista[i];
    for (const k of PROPIOS) E[k] = t[k];
    E.sel = null;
    await cargarVista(t.bytes, true);
    zoomA(t.zoom || 1); if (t.ajuste) ajustar(t.ajuste);
    $(".pdfv-hojas").scrollTop = t.scroll || 0;
    actualizarBarra(); pintarProps(); pintarPestanas();
    avisar(E.pags.length + (E.pags.length === 1 ? " página" : " páginas"));
  }
  async function cerrarPestana(i) {
    if (!P.lista[i]) return;
    if (i !== P.activa) {
      const t = P.lista[i];
      if (t.sucio && !confirm("«" + t.nombre + "» tiene cambios sin guardar. ¿Descartarlos?")) return;
      P.lista.splice(i, 1); if (i < P.activa) P.activa--;
      return pintarPestanas();
    }
    if (!(await confirmarDescarte())) return;
    P.lista.splice(i, 1); P.activa = -1;
    if (!P.lista.length) return cerrarVista();
    await irAPestana(Math.min(i, P.lista.length - 1));
  }

  /* ── abrir / cerrar ───────────────────────────────────────────────────── */
  // De a uno: si llegan varios a la vez (las 4 hojas de un plano), cada
  // apertura espera a la anterior en vez de pisarle el estado.
  let cola = Promise.resolve();
  function abrir(ruta) {
    const p = cola.then(() => abrirAhora(ruta)).catch((e) => fallo(ruta, e && e.message || e));
    cola = p; return p;
  }
  // El resultado de cada apertura queda en low.log: sin esto no se sabía si el
  // PDF que llegó de otro LOW se había visto o no.
  const anotar = (t) => { try { api.log_js?.(t); } catch (e) { /* sin puente */ } };
  function fallo(ruta, motivo) {
    mostrar();
    const n = String(ruta || "el PDF").split(/[\\/]/).pop();
    avisar("No pude abrir «" + n + "»: " + motivo);
    anotar("pdf: no se abrió " + (ruta || "") + " (" + motivo + ")");
    return false;
  }
  async function abrirAhora(ruta) {
    if (typeof api === "undefined" || typeof api.pdf_abrir !== "function") return alert("Esta versión de LOW no puede abrir PDF: reiniciá la app");
    const ya = ruta ? P.lista.findIndex((t) => t.ruta && t.ruta.toLowerCase() === String(ruta).toLowerCase()) : -1;
    if (ya >= 0) { mostrar(); await irAPestana(ya); anotar("pdf: ya estaba abierto, a su pestaña: " + ruta); return true; }   // ya abierto: se va a su pestaña
    const r = await api.pdf_abrir(ruta || null);
    if (!r || r.cancel) return;
    if (r.error) return fallo(ruta, r.error);
    const error = await abrirBytes(base64ABytes(r.data), r.name, r.path);
    if (error) return fallo(r.path || r.name, error);
    anotar("pdf: abierto " + (r.path || r.name) + " · " + P.lista.length + (P.lista.length === 1 ? " pestaña" : " pestañas"));
    return true;
  }
  /** Devuelve "" si se abrió, o por qué no. */
  async function abrirBytes(bytes, nombre, ruta) {
    armar(); await dejarListo(); mostrar();
    avisar("Abriendo " + (nombre || "PDF") + "…");
    try { await cargarLibs(); } catch (e) { avisar(e.message); return e.message; }
    await dejarListo();   // mientras cargaba se pudo seguir editando
    guardarActiva();
    const previa = P.lista[P.activa];
    // En orden de nombre («hoja 1 de 4» antes que «hoja 2 de 4», y 10 después
    // de 9): las hojas de un plano llegan en cualquier orden.
    const nom = nombre || "documento.pdf";
    let k = P.lista.findIndex((t) => String(t.nombre || "").localeCompare(nom, "es", { numeric: true, sensitivity: "base" }) > 0);
    if (k < 0) k = P.lista.length;
    P.lista.splice(k, 0, {}); P.activa = k;
    E.ruta = ruta || null; E.nombre = nombre || "documento.pdf";
    E.deshacer = []; E.rehacer = []; E.sel = null; E.sucio = false; E.pagsSel = new Set(); E.actual = 0; E.buscar = { q: "", hits: [], k: -1 };
    E.soloLectura = false;
    try {
      E.doc = await D().DocPDF.abrir(bytes);
      if (E.doc.cifrado) E.soloLectura = "Este PDF está protegido: se puede leer, buscar y copiar, pero no editar ni anotar.";
    } catch (e) {
      E.doc = null; E.soloLectura = "No pude abrir este PDF para editarlo (" + e.message + "): queda para leer.";
    }
    const ok = await cargarVista(bytes, true);
    if (!ok) {   // no se pudo leer: se saca su pestaña y se vuelve a la anterior
      P.lista.splice(P.activa, 1); P.activa = -1;
      const error = E.errorVista || "no se pudo leer";
      if (P.lista.length) await irAPestana(Math.max(0, P.lista.indexOf(previa))); else pintarPestanas();
      avisar("No pude abrir «" + nom + "»: " + error);   // si no, lo tapaba el aviso de la pestaña a la que se vuelve
      return error;
    }
    ajustar("ancho");
    actualizarBarra(); pintarProps(); pintarPestanas();
    avisar(E.pags.length + (E.pags.length === 1 ? " página" : " páginas"));
    return "";
  }
  function mostrar() {
    armar();
    E.raiz.hidden = false;
    const ae = document.activeElement; if (ae && ae.blur && !E.raiz.contains(ae)) ae.blur();
    if (!E.doc && !E.pdf) pantallaVacia();
  }
  function pantallaVacia() {
    $(".pdfv-hojas-in").innerHTML = `<div class="pdfv-vacio"><div style="font-size:18px">Leé, anotá y editá PDF</div>
      <div>Abrí un PDF o soltalo acá encima.</div><button data-a="abrir">Abrir PDF…</button></div>`;
  }
  /** El ✕ de la barra: cierra TODOS los PDF y vuelve a LOW (pregunta por cada
   *  uno con cambios sin guardar). El ✕ de una pestaña cierra sólo ése. */
  async function cerrar() {
    guardarActiva();
    for (const t of P.lista) if (t.sucio && !confirm("«" + t.nombre + "» tiene cambios sin guardar. ¿Descartarlos?")) return;
    if (!P.lista.length && !(await confirmarDescarte())) return;
    P.lista = []; P.activa = -1;
    return cerrarVista();
  }
  async function cerrarVista() {
    pintarPestanas();
    E.raiz.hidden = true;
    if (E.tarea) { try { await E.tarea.destroy(); } catch (e) { /* ya estaba */ } }
    E.tarea = E.pdf = E.doc = E.bytes = null; E.pags = []; E.sel = null; E.sucio = false;
    soltarImpresion();
    $(".pdfv-hojas-in").innerHTML = ""; $(".pdfv-mini-lista").innerHTML = "";
  }
  async function confirmarDescarte() {
    if (!E.sucio) return true;
    return confirm("«" + E.nombre + "» tiene cambios sin guardar. ¿Descartarlos?");
  }
  function base64ABytes(b64) { const s = atob(b64 || ""); const u = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) u[k] = s.charCodeAt(k); return u; }
  function bytesABase64(u8) { let s = ""; for (let k = 0; k < u8.length; k += 32768) s += String.fromCharCode.apply(null, u8.subarray(k, k + 32768)); return btoa(s); }

  /* ── la vista: pdf.js dibuja ──────────────────────────────────────────── */
  async function cargarVista(bytes, nuevo) {
    const { pdfjs, base } = E.lib;
    const viejo = E.tarea;
    E.bytes = bytes;
    const tarea = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, standardFontDataUrl: base + "standard_fonts/",
      cMapUrl: base + "cmaps/", cMapPacked: true, wasmUrl: base + "wasm/", verbosity: 0 });
    tarea.onPassword = (cb, motivo) => {
      const p = prompt(motivo === 2 ? "Contraseña incorrecta. Probá de nuevo:" : "Este PDF pide contraseña:");
      if (p == null) { tarea.destroy(); } else cb(p);
    };
    let pdf;
    try { pdf = await tarea.promise; }
    catch (e) { E.errorVista = String(e && e.message || e); avisar("No pude leer el PDF: " + (e && e.message || e)); if (nuevo) { E.tarea = E.pdf = null; pantallaVacia(); } return false; }
    E.tarea = tarea; E.pdf = pdf; E.version++;
    if (viejo) viejo.destroy().catch(() => {});
    E.anots.clear(); E.campos = null;
    const tam = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const p = await pdf.getPage(i);
      const vp = p.getViewport({ scale: 1 });
      tam.push({ w: vp.width, h: vp.height, page: p });
    }
    const cambioPaginas = nuevo || tam.length !== E.pags.length || tam.some((t, i) => !E.pags[i] || E.pags[i].w !== t.w || E.pags[i].h !== t.h);
    if (cambioPaginas) armarPaginas(tam); else E.pags.forEach((p) => { p.version = -1; p.vMini = -1; });
    E.pags.forEach((p, i) => { p.page = tam[i].page; p._vpZ = null; });
    if (E.actual >= E.pags.length) E.actual = E.pags.length - 1;
    if (cambioPaginas && !nuevo && E.ajuste) ajustar(E.ajuste);
    aviso();
    programarDibujo(true);
    return true;
  }
  function aviso() { const a = $(".pdfv-aviso"); a.hidden = !E.soloLectura; a.textContent = E.soloLectura || ""; actualizarHerramientas(); }

  function armarPaginas(tam) {
    const cont = $(".pdfv-hojas-in"), mini = $(".pdfv-mini-lista");
    cont.innerHTML = ""; mini.innerHTML = "";
    E.pags = tam.map((t, i) => {
      const div = document.createElement("div");
      div.className = "pdfv-pag"; div.dataset.i = i;
      div.innerHTML = `<span class="pdfv-num">${i + 1}</span><canvas class="lienzo"></canvas><div class="textLayer"></div>
        <svg class="pdfv-sobre"></svg><div class="pdfv-form"></div>`;
      div.addEventListener("pointerdown", (e) => apretar(i, e));
      div.addEventListener("dblclick", (e) => dobleClic(i, e));
      cont.appendChild(div);
      const m = document.createElement("div");
      m.className = "pdfv-mini-item"; m.dataset.i = i; m.draggable = true;
      m.innerHTML = `<canvas></canvas><span>${i + 1}</span>`;
      m.addEventListener("click", (e) => clicMini(i, e));
      m.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/low-pdf-pag", String(i)); e.dataTransfer.effectAllowed = "move"; });
      m.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("text/low-pdf-pag")) { e.preventDefault(); m.classList.add("destino"); } });
      m.addEventListener("dragleave", () => m.classList.remove("destino"));
      m.addEventListener("drop", (e) => { m.classList.remove("destino"); const d = e.dataTransfer.getData("text/low-pdf-pag"); if (d !== "") { e.preventDefault(); e.stopPropagation(); moverPagina(+d, i); } });
      mini.appendChild(m);
      return { w: t.w, h: t.h, div, mini: m, version: -1, vMini: -1, vp: null };
    });
    medirPaginas();
  }
  function medirPaginas() {
    const k = E.zoom * PX_POR_PT;
    for (const p of E.pags) { p.div.style.width = Math.round(p.w * k) + "px"; p.div.style.height = Math.round(p.h * k) + "px"; }
    $(".pdfv-zoom").textContent = Math.round(E.zoom * 100) + "%";
  }

  let pendiente = null;
  function programarDibujo(ya) {
    if (pendiente) return;
    pendiente = setTimeout(() => { pendiente = null; dibujarVisibles(); }, ya ? 0 : 60);
  }
  async function dibujarVisibles() {
    if (!E.pdf) return;
    const hojas = $(".pdfv-hojas"), r = hojas.getBoundingClientRect();
    const margen = r.height * 0.8;
    for (let i = 0; i < E.pags.length; i++) {
      const p = E.pags[i], b = p.div.getBoundingClientRect();
      if (b.bottom < r.top - margen || b.top > r.bottom + margen) continue;
      if (p.version !== E.version + ":" + E.zoom) await dibujarPagina(i);
    }
    const lista = $(".pdfv-mini-lista"), rm = lista.getBoundingClientRect();
    for (let i = 0; i < E.pags.length; i++) {
      const p = E.pags[i], b = p.mini.getBoundingClientRect();
      if (b.bottom < rm.top - 300 || b.top > rm.bottom + 300) continue;
      if (p.vMini !== E.version) await dibujarMini(i);
    }
  }
  async function dibujarPagina(i) {
    const p = E.pags[i], ver = E.version, zoom = E.zoom;
    p.version = ver + ":" + zoom;
    const page = await E.pdf.getPage(i + 1);
    if (ver !== E.version) return;
    const vp = page.getViewport({ scale: zoom * PX_POR_PT });
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const cv = document.createElement("canvas");
    cv.className = "lienzo"; cv.width = Math.floor(vp.width * dpr); cv.height = Math.floor(vp.height * dpr);
    try {
      await page.render({ canvas: cv, canvasContext: cv.getContext("2d"), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
        annotationMode: E.lib.pdfjs.AnnotationMode.ENABLE }).promise;
    } catch (e) { if (e && e.name === "RenderingCancelledException") return; throw e; }
    if (ver !== E.version || zoom !== E.zoom) return;
    p.div.querySelector("canvas.lienzo").replaceWith(cv);     // cambiar recién al terminar: sin parpadeo
    p.vp = vp;
    const tl = document.createElement("div");
    tl.className = "textLayer";
    tl.style.setProperty("--total-scale-factor", vp.scale); tl.style.setProperty("--scale-factor", vp.scale);
    p.div.querySelector(".textLayer").replaceWith(tl);
    try { await new E.lib.pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: tl, viewport: vp }).render(); } catch (e) { /* sin texto */ }
    tl.addEventListener("pointerdown", () => tl.classList.add("selecting"));
    document.addEventListener("pointerup", () => tl.classList.remove("selecting"), { once: true });
    pintarSobre(i);
    if (E.h === "campos") pintarCampos(i);
  }
  async function dibujarMini(i) {
    const p = E.pags[i], ver = E.version;
    p.vMini = ver;
    const page = await E.pdf.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const k = Math.min(120 / vp.width, 150 / vp.height);
    const v2 = page.getViewport({ scale: k * 2 });
    const cv = document.createElement("canvas"); cv.width = Math.floor(v2.width); cv.height = Math.floor(v2.height);
    cv.style.width = Math.floor(v2.width / 2) + "px"; cv.style.height = Math.floor(v2.height / 2) + "px";
    try { await page.render({ canvas: cv, canvasContext: cv.getContext("2d"), viewport: v2 }).promise; } catch (e) { return; }
    if (ver !== E.version) return;
    p.mini.querySelector("canvas").replaceWith(cv);
  }

  /* ── zoom y páginas ───────────────────────────────────────────────────── */
  function zoomA(z, sinAjuste) {
    const hojas = $(".pdfv-hojas");
    const cx = hojas.scrollLeft + hojas.clientWidth / 2, cy = hojas.scrollTop + hojas.clientHeight / 2, ant = E.zoom;
    E.zoom = Math.max(0.1, Math.min(8, z));
    if (!sinAjuste) E.ajuste = null;
    medirPaginas();
    hojas.scrollLeft = cx * E.zoom / ant - hojas.clientWidth / 2; hojas.scrollTop = cy * E.zoom / ant - hojas.clientHeight / 2;
    E.pags.forEach((p, i) => { if (p.vp) { pintarSobre(i); if (E.h === "campos") pintarCampos(i); } });
    programarDibujo();
  }
  function ajustar(modo) {
    if (!E.pags.length) return;
    const hojas = $(".pdfv-hojas"), p = E.pags[E.actual] || E.pags[0];
    const W = hojas.clientWidth - 60, H = hojas.clientHeight - 50;
    const zw = W / (Math.max(...E.pags.map((q) => q.w)) * PX_POR_PT), zh = H / (p.h * PX_POR_PT);
    zoomA(modo === "pagina" ? Math.min(zw, zh) : zw, true);
    E.ajuste = modo;
    if (modo === "pagina") irAPagina(E.actual);
  }
  function irAPagina(i) {
    const p = E.pags[i]; if (!p) return;
    E.actual = i;
    $(".pdfv-hojas").scrollTop = p.div.offsetTop - 14;
    actualizarBarra();
  }
  function paginaActualPorScroll() {
    const hojas = $(".pdfv-hojas"), mitad = hojas.scrollTop + hojas.clientHeight / 3;
    let k = 0; for (let i = 0; i < E.pags.length; i++) if (E.pags[i].div.offsetTop <= mitad) k = i;
    if (k !== E.actual) { E.actual = k; actualizarBarra(); }
  }
  function clicMini(i, e) {
    if (e.ctrlKey || e.metaKey) { if (E.pagsSel.has(i)) E.pagsSel.delete(i); else E.pagsSel.add(i); }
    else if (e.shiftKey && E.pagsSel.size) { const a = Math.min(...E.pagsSel, i), b = Math.max(...E.pagsSel, i); for (let k = a; k <= b; k++) E.pagsSel.add(k); }
    else E.pagsSel = new Set([i]);
    irAPagina(i);
  }
  const paginasElegidas = () => (E.pagsSel.size ? [...E.pagsSel].sort((a, b) => a - b) : [E.actual]);

  function actualizarBarra() {
    if (!E.raiz) return;
    const n = $(".pdfv-nombre"); n.textContent = (E.sucio ? "● " : "") + (E.nombre || ""); n.title = E.ruta || E.nombre || "";
    const pest = P.lista[P.activa], pn = pest && $(`.pdfv-pest[data-pest="${P.activa}"] span`);
    if (pest && pn && (pest.sucio !== E.sucio || pest.nombre !== E.nombre)) { pest.sucio = E.sucio; pest.nombre = E.nombre; pn.textContent = (E.sucio ? "● " : "") + E.nombre; }
    $(".pdfv-pagnum").textContent = E.pags.length ? "Página " + (E.actual + 1) + " de " + E.pags.length : "";
    E.pags.forEach((p, i) => { p.mini.classList.toggle("actual", i === E.actual); p.mini.classList.toggle("sel", E.pagsSel.has(i)); });
    const b = (a) => E.raiz.querySelector(`[data-a="${a}"]`);
    b("deshacer").disabled = !E.deshacer.length; b("rehacer").disabled = !E.rehacer.length;
    b("guardar").disabled = !E.doc || !E.sucio; b("guardar-como").disabled = !E.doc; b("imprimir").disabled = !E.pdf || E.imprimiendo;
    for (const a of ["rot-izq", "rot-der", "dup", "blanco", "unir", "extraer", "borrar-pag"]) b(a).disabled = !E.doc || !!E.soloLectura && a !== "extraer";
  }
  function actualizarHerramientas() {
    E.raiz.querySelectorAll(".pdfv-herr [data-h]").forEach((b) => {
      const k = b.dataset.h;
      b.disabled = !!E.soloLectura && (DE_EDICION.has(k) || DE_ANOTAR.has(k) || k === "campos");
      b.classList.toggle("on", k === E.h);
    });
    if (E.soloLectura && (DE_EDICION.has(E.h) || DE_ANOTAR.has(E.h) || E.h === "campos")) elegirHerramienta("texto");
  }
  function elegirHerramienta(h) {
    if (h === "imagen") { pedirImagen(); return; }
    const antes = E.h;
    E.h = h; if (E.raiz) E.raiz.dataset.h = h;
    if (h !== "sel" && h !== "directa" && E.sel && !(E.sel.items || []).every((x) => x.tipo === "anot")) E.sel = null;
    if (antes === "campos" || h === "campos") E.pags.forEach((p, i) => (h === "campos" ? pintarCampos(i) : (p.div.querySelector(".pdfv-form").innerHTML = "")));
    actualizarHerramientas();
    E.pags.forEach((p, i) => p.vp && pintarSobre(i));
    pintarProps();
  }

  /* ── cambios con deshacer ─────────────────────────────────────────────── */
  /** Corre `fn` sobre el documento, guarda los bytes y vuelve a dibujar. */
  async function cambio(nombre, fn) {
    if (!E.doc || E.ocupado) return null;
    if (E.soloLectura) { avisar(E.soloLectura); return null; }
    E.ocupado = true;
    const antes = E.bytes;
    let r;
    try {
      r = await fn();
      if (r === false) { E.ocupado = false; return null; }
      const bytes = await E.doc.guardar();
      E.deshacer.push({ nombre, bytes: antes }); if (E.deshacer.length > 60) E.deshacer.shift();
      E.rehacer = [];
      E.sucio = true;
      await cargarVista(bytes, false);
      avisar(nombre + " · Ctrl+Z lo deshace");
    } catch (e) {
      console.error(e);
      avisar("No se pudo: " + (e && e.message || e));
      try { E.doc = await D().DocPDF.abrir(antes); } catch (e2) { /* queda como estaba */ }
      r = null;
    } finally { E.ocupado = false; }
    actualizarBarra();
    return r;
  }
  async function deshacer(rehacer) {
    const de = rehacer ? E.rehacer : E.deshacer, a = rehacer ? E.deshacer : E.rehacer;
    if (!de.length || E.ocupado) return;
    const paso = de.pop();
    a.push({ nombre: paso.nombre, bytes: E.bytes });
    E.ocupado = true;
    try {
      E.doc = await D().DocPDF.abrir(paso.bytes);
      E.sel = null; E.sucio = true;
      await cargarVista(paso.bytes, false);
      avisar((rehacer ? "Rehecho: " : "Deshecho: ") + paso.nombre);
    } finally { E.ocupado = false; }
    pintarProps(); actualizarBarra();
  }

  /* ── guardar ──────────────────────────────────────────────────────────── */
  async function guardar(como) {
    if (!E.doc) return;
    const bytes = E.bytes;
    let r;
    if (!como && E.ruta) r = await api.pdf_guardar(E.ruta, bytesABase64(bytes));
    else r = await api.pdf_guardar_como(E.nombre.replace(/\.pdf$/i, "") + ".pdf", bytesABase64(bytes));
    if (!r || r.cancel) return;
    if (r.error) { avisar("No se guardó: " + r.error); return; }
    E.ruta = r.path; E.nombre = r.name; E.sucio = false;
    actualizarBarra();
    avisar("Guardado: " + r.name);
  }

  /* ── imprimir ─────────────────────────────────────────────────────────────
     Cada página se dibuja con pdf.js para impresión (con las anotaciones y los
     campos llenos que tienen la marca «imprimir», como Acrobat) a 300 ppp, cada
     una del tamaño y la orientación de su hoja. Después se abre el diálogo de
     impresión de Windows: ahí se elige la impresora (Ricoh o la que sea) y su
     driver da bandejas, doble faz, grapado o impresión retenida. */
  const PPP_IMPRESION = 300, MAX_PX_IMPRESION = 24e6;
  function soltarImpresion() {
    const viejo = document.getElementById("pdfImprimir");
    if (!viejo) return;
    viejo.querySelectorAll("img").forEach((im) => URL.revokeObjectURL(im.src));
    viejo.remove();
    const st = document.getElementById("pdfImprimirEstilo"); if (st) st.remove();
  }
  async function hojasParaImprimir(onPaso) {
    const { pdfjs } = E.lib, pdf = E.pdf, hojas = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      if (onPaso) onPaso(i, pdf.numPages);
      const page = await pdf.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });                  // en puntos, ya rotada
      let escala = PPP_IMPRESION / 72;
      const px = vp1.width * vp1.height * escala * escala;
      if (px > MAX_PX_IMPRESION) escala *= Math.sqrt(MAX_PX_IMPRESION / px);   // hojas enormes (planos)
      const vp = page.getViewport({ scale: escala });
      const cv = document.createElement("canvas");
      cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
      const cx = cv.getContext("2d");
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvas: cv, canvasContext: cx, viewport: vp, intent: "print",
        annotationMode: pdfjs.AnnotationMode.ENABLE_STORAGE }).promise;
      const blob = await new Promise((ok) => cv.toBlob(ok, "image/png"));
      cv.width = cv.height = 0;                                       // soltar la memoria ya
      hojas.push({ w: vp1.width, h: vp1.height, url: URL.createObjectURL(blob) });
    }
    return hojas;
  }
  /** `o`: lo elegido en el panel de imprimir. Con un papel o una orientación
   *  elegidos, cada hoja va de ese tamaño y la página entra entera (contain). */
  function armarImpresion(hojas, o) {
    soltarImpresion();
    const fijo = o && !o.sistema && (o.papel !== "auto" || o.orientacion !== "auto");
    const tamanos = new Map();
    const cont = document.createElement("div");
    cont.id = "pdfImprimir"; cont.setAttribute("aria-hidden", "true");
    for (const h0 of hojas) {
      let h = h0;
      if (fijo) {
        const W = o.ancho * 72, H = o.alto * 72;
        const apaisada = o.orientacion === "horizontal" || (o.orientacion === "auto" && h0.w > h0.h);
        h = { ...h0, w: apaisada ? H : W, h: apaisada ? W : H };
      }
      const clave = h.w.toFixed(2) + "x" + h.h.toFixed(2);
      if (!tamanos.has(clave)) tamanos.set(clave, { nombre: "pdfHoja" + tamanos.size, w: h.w, h: h.h });
      const d = document.createElement("div");
      d.className = "pdf-imp-hoja";
      d.style.page = tamanos.get(clave).nombre;
      d.style.width = h.w + "pt"; d.style.height = h.h + "pt";
      const im = document.createElement("img"); im.src = h.url; im.alt = "";
      d.appendChild(im); cont.appendChild(d);
    }
    let css = "#pdfImprimir{display:none}\n@media print{html,body{margin:0!important;padding:0!important;background:#fff!important;overflow:visible!important;height:auto!important}"
      + "body>*:not(#pdfImprimir){display:none!important}#pdfImprimir{display:block!important}"
      + ".pdf-imp-hoja{break-after:page;overflow:hidden;margin:0;padding:0}.pdf-imp-hoja:last-child{break-after:auto}"
      + ".pdf-imp-hoja img{display:block;width:100%;height:100%" + (fijo ? ";object-fit:contain" : "") + "}}\n";
    for (const t of tamanos.values()) css += `@page ${t.nombre}{size:${t.w}pt ${t.h}pt;margin:0}\n`;
    const st = document.createElement("style"); st.id = "pdfImprimirEstilo"; st.textContent = css;
    document.head.appendChild(st); document.body.appendChild(cont);
    return Promise.all([...cont.querySelectorAll("img")].map((im) => im.decode().catch(() => {})));
  }
  async function imprimir() {
    if (!E.pdf || E.imprimiendo) return;
    // El panel con lo de la última vez (pdf-imprimir.js); sin él, el diálogo de Windows.
    const p0 = E.pags[0] || { w: 595, h: 842 }, pdf0 = E.pdf;
    const o = global.LOW.pdf.imprimir ? await global.LOW.pdf.imprimir.pedir({ n: E.pags.length, actual: E.actual, w: p0.w, h: p0.h, nombre: (E.nombre || "documento").replace(/\.pdf$/i, "") + " (impreso)" }) : { sistema: true };
    if (!o) return;
    if (E.pdf !== pdf0) return avisar("Se abrió otro PDF: no se imprimió nada. Volvé a la pestaña que querías y tocá Imprimir.");
    E.imprimiendo = E.preparando = true; actualizarBarra();
    try {
      const hojas = await hojasParaImprimir((i, n) => avisar("Preparando la impresión: página " + i + " de " + n + "…"));
      await armarImpresion(hojas, o);
      E.preparando = false;   // las hojas ya están armadas: se puede cambiar de pestaña
      const aArchivo = o.impresora === global.LOW.pdf.imprimir?.PDF;
      avisar(o.sistema ? "" : aArchivo ? "Guardando como PDF…" : "Imprimiendo en " + o.impresora + "…");
      let r = null;
      try { r = api && typeof api.pdf_imprimir === "function" ? await api.pdf_imprimir(o.sistema ? null : o) : null; } catch (e) { r = null; }
      if (aArchivo && r && (r.ok || r.cancel)) avisar(r.ok ? "Guardado: " + (r.name || "el PDF") : "");
      else if (aArchivo && r && r.error) avisar("No se pudo guardar el PDF: " + r.error);
      else if (r && r.ok) avisar(o.sistema ? "" : "Enviado a " + o.impresora + (o.copias > 1 ? " · " + o.copias + " copias" : ""));
      else if (r && r.error && !o.sistema) avisar("No se pudo imprimir: " + r.error);
      else window.print();          // sin el puente: el diálogo del navegador (también ofrece el de Windows)
    } catch (e) {
      avisar("No se pudo preparar la impresión: " + (e && e.message || e));
    } finally { E.imprimiendo = E.preparando = false; if (E.raiz) actualizarBarra(); }
  }

  /* ── coordenadas: pantalla (px de la página) ↔ PDF ────────────────────── */
  function vpDe(i) {
    const p = E.pags[i]; if (!p) return null;
    if (p.page && p._vpZ !== E.zoom) { p._vp = p.page.getViewport({ scale: E.zoom * PX_POR_PT }); p._vpZ = E.zoom; }
    return p.page ? p._vp : p.vp;
  }
  const aCss = (i, x, y) => vpDe(i).convertToViewportPoint(x, y);
  const aPdf = (i, x, y) => vpDe(i).convertToPdfPoint(x, y);
  function cajaCss(i, c) {
    const pts = [aCss(i, c[0], c[1]), aCss(i, c[2], c[3]), aCss(i, c[0], c[3]), aCss(i, c[2], c[1])];
    return M().cajaDe(pts);
  }
  function cajaPdf(i, c) {
    const pts = [aPdf(i, c[0], c[1]), aPdf(i, c[2], c[3]), aPdf(i, c[0], c[3]), aPdf(i, c[2], c[1])];
    return M().cajaDe(pts);
  }
  /** Transformación hecha en pantalla → la misma en espacio PDF. */
  function tPdf(i, Tcss) { const V = vpDe(i).transform; return M().mul(M().mul(V, Tcss), M().inv(V)); }
  function puntoEn(i, e) { const b = E.pags[i].div.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }

  /* ── qué hay debajo del puntero ───────────────────────────────────────── */
  function anotsDe(i) {
    if (!E.doc) return [];
    if (!E.anots.has(i)) E.anots.set(i, E.doc.anotaciones(i));
    return E.anots.get(i);
  }
  function candidatos(i) {
    const a = E.doc.analizar(i), out = [];
    for (const g of a.grupos) if (g.texto.trim()) out.push({ tipo: "grupo", ids: g.miembros, caja: g.caja, z: Math.max(...g.miembros), texto: g.texto });
    for (const o of a.objetos) if (o.tipo !== "texto" && o.caja) out.push({ tipo: "obj", ids: [o.id], caja: o.caja, z: o.id });
    return out.sort((x, y) => y.z - x.z);
  }
  function tomar(i, pt) {
    const [x, y] = aPdf(i, pt[0], pt[1]), tol = 3 / (E.zoom * PX_POR_PT);
    const dentro = (c) => c && x >= c[0] - tol && x <= c[2] + tol && y >= c[1] - tol && y <= c[3] + tol;
    const an = anotsDe(i).slice().reverse().find((a) => dentro(a.caja));
    if (an) return { tipo: "anot", ref: an.ref, caja: an.caja, anot: an };
    const p = E.pags[i], area = p.w * p.h;
    const lista = candidatos(i).filter((c) => dentro(c.caja));
    const chico = lista.find((c) => (c.caja[2] - c.caja[0]) * (c.caja[3] - c.caja[1]) < area * 0.85);
    return chico || lista[0] || null;
  }
  const mismoItem = (a, b) => a.tipo === b.tipo && (a.tipo === "anot" ? a.ref === b.ref : String(a.ids) === String(b.ids));

  /* ── dibujar la selección encima de la página ─────────────────────────── */
  function pintarSobre(i, extra) {
    const p = E.pags[i]; if (!p || !p.vp) return;
    const svg = p.div.querySelector(".pdfv-sobre");
    let h = "";
    if (E.buscar.hits.length) E.buscar.hits.forEach((t, k) => {
      if (t.pagina !== i) return;
      const c = cajaCss(i, t.caja);
      h += `<rect class="hit${k === E.buscar.k ? " actual" : ""}" x="${c[0]}" y="${c[1]}" width="${c[2] - c[0]}" height="${c[3] - c[1]}"/>`;
    });
    if (E.sel && E.sel.pagina === i && E.sel.items.length) {
      for (const it of E.sel.items) {
        const c = cajaCss(i, it.caja);
        h += `<rect class="caja${it.tipo === "anot" ? " anot" : ""}" x="${c[0]}" y="${c[1]}" width="${c[2] - c[0]}" height="${c[3] - c[1]}"/>`;
      }
      if (E.h === "directa" && E.sel.items.length === 1 && E.sel.items[0].tipo === "obj") h += nodosSvg(i, E.sel.items[0]);
      else if (!extra) {
        const u = cajaUnion(i);
        h += `<rect class="marco" x="${u[0]}" y="${u[1]}" width="${u[2] - u[0]}" height="${u[3] - u[1]}"/>`;
        for (const [hx, hy] of tiradores(u)) h += `<rect class="tirador" x="${hx - 4}" y="${hy - 4}" width="8" height="8"/>`;
      }
    }
    if (extra) h += extra;
    svg.innerHTML = h;
  }
  function cajaUnion(i) { return E.sel.items.map((it) => cajaCss(i, it.caja)).reduce((a, b) => M().unirCajas(a, b)); }
  function tiradores(u) {
    const [x0, y0, x1, y1] = u, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    return [[x0, y0], [mx, y0], [x1, y0], [x1, my], [x1, y1], [mx, y1], [x0, y1], [x0, my]];
  }
  function elegir(i, items, sumar) {
    const antes = E.sel && E.sel.pagina;
    if (sumar && E.sel && E.sel.pagina === i) {
      const nuevos = E.sel.items.slice();
      for (const it of items) { const k = nuevos.findIndex((x) => mismoItem(x, it)); if (k >= 0) nuevos.splice(k, 1); else nuevos.push(it); }
      E.sel = nuevos.length ? { pagina: i, items: nuevos } : null;
    } else E.sel = items.length ? { pagina: i, items } : null;
    if (antes != null && antes !== i) pintarSobre(antes);
    pintarSobre(i);
    pintarProps();
  }

  /* ── el puntero sobre una página ──────────────────────────────────────── */
  let arr = null;      // el arrastre en curso
  function apretar(i, e) {
    if (e.button !== 0 || !E.pags[i].vp || !vpDe(i)) return;
    if (e.target.closest(".pdfv-form") || e.target.classList.contains("pdfv-enlinea")) return;
    E.actual = i; actualizarBarra();
    const h = E.h, pt = puntoEn(i, e);
    if (h === "mano" || h === "texto" || h === "resaltar" || h === "subrayar" || h === "tachar" || h === "campos") return;
    if (E.soloLectura) return;
    e.preventDefault();
    const div = E.pags[i].div;
    div.setPointerCapture(e.pointerId);
    const mover = (ev) => arrastrar(i, puntoEn(i, ev), ev);
    const soltar = (ev) => { div.removeEventListener("pointermove", mover); div.removeEventListener("pointerup", soltar); div.removeEventListener("pointercancel", soltar); terminar(i, puntoEn(i, ev), ev); };
    div.addEventListener("pointermove", mover); div.addEventListener("pointerup", soltar); div.addEventListener("pointercancel", soltar);

    if (h === "sel") {
      // ¿un tirador de la selección?
      if (E.sel && E.sel.pagina === i) {
        const u = cajaUnion(i), ts = tiradores(u);
        const k = ts.findIndex(([x, y]) => Math.abs(x - pt[0]) <= 6 && Math.abs(y - pt[1]) <= 6);
        if (k >= 0) { arr = { modo: "escalar", i, desde: pt, u, k }; return; }
      }
      const it = tomar(i, pt);
      if (!it) { if (!e.shiftKey) elegir(i, []); arr = { modo: "marco", i, desde: pt, sumar: e.shiftKey }; return; }
      const ya = E.sel && E.sel.pagina === i && E.sel.items.some((x) => mismoItem(x, it));
      if (e.shiftKey) { elegir(i, [it], true); arr = null; return; }
      if (!ya) elegir(i, [it]);
      arr = { modo: "mover", i, desde: pt, u: cajaUnion(i) };
      return;
    }
    if (h === "directa") {
      if (E.sel && E.sel.pagina === i && E.sel.items.length === 1 && E.sel.items[0].tipo === "obj") {
        const n = nodoBajo(i, E.sel.items[0], pt);
        if (n) { arr = { modo: "nodo", i, desde: pt, nodo: n, segs: JSON.parse(JSON.stringify(n.obj.segs)) }; return; }
      }
      const it = tomar(i, pt);
      const obj = it && it.tipo === "obj" && E.doc.analizar(i).objetos[it.ids[0]];
      elegir(i, obj && obj.tipo === "trazo" ? [it] : []);
      if (it && !(obj && obj.tipo === "trazo")) avisar("La selección directa mueve los nodos de los trazos; para textos e imágenes usá Selección (V)");
      arr = null; return;
    }
    if (h === "t") { textoNuevo(i, pt); arr = null; return; }
    if (h === "nota") { notaNueva(i, pt); arr = null; return; }
    // herramientas que dibujan arrastrando
    arr = { modo: "dibujar", i, desde: pt, puntos: [pt], hasta: pt };
  }
  function arrastrar(i, pt, ev) {
    if (!arr || arr.i !== i) return;
    const [x0, y0] = arr.desde;
    let dx = pt[0] - x0, dy = pt[1] - y0;
    if (arr.modo === "mover") {
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      arr.T = [1, 0, 0, 1, dx, dy];
      pintarSobre(i, fantasma(arr.u, arr.T));
    } else if (arr.modo === "escalar") {
      arr.T = escala(arr.u, arr.k, pt, ev.shiftKey);
      pintarSobre(i, fantasma(arr.u, arr.T));
    } else if (arr.modo === "marco") {
      arr.hasta = pt;
      const r = M().cajaDe([arr.desde, pt]);
      pintarSobre(i, `<rect class="rubber" x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}"/>`);
    } else if (arr.modo === "nodo") {
      arr.segs = moverNodo(arr.nodo, arr.segsBase || (arr.segsBase = JSON.parse(JSON.stringify(arr.segs))), i, pt, arr.desde);
      pintarSobre(i, rutaSvg(i, arr.nodo.obj, arr.segs));
    } else if (arr.modo === "dibujar") {
      arr.hasta = pt;
      if (E.h === "lapiz") { const u = arr.puntos[arr.puntos.length - 1]; if (Math.hypot(pt[0] - u[0], pt[1] - u[1]) > 1.5) arr.puntos.push(pt); }
      pintarSobre(i, bocetoSvg(E.h, arr, ev.shiftKey));
    }
  }
  function fantasma(u, T) {
    const a = M().ap(T, u[0], u[1]), b = M().ap(T, u[2], u[3]), r = M().cajaDe([a, b]);
    return `<rect class="fantasma" x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}"/>`;
  }
  /** Escala desde el tirador k, con el opuesto quieto. */
  function escala(u, k, pt, prop) {
    const [x0, y0, x1, y1] = u;
    const ax = [x1, null, x0, x0, x0, null, x1, x1][k], ay = [y1, y1, y1, null, y0, y0, y0, null][k];
    const ox = [x0, null, x1, x1, x1, null, x0, x0][k], oy = [y0, y0, y0, null, y1, y1, y1, null][k];
    let sx = ax == null ? 1 : (pt[0] - ax) / ((ox - ax) || 1), sy = ay == null ? 1 : (pt[1] - ay) / ((oy - ay) || 1);
    if (prop || (ax != null && ay != null && E.sel.items.some((it) => it.tipo === "grupo"))) {
      const s = ax == null ? sy : ay == null ? sx : Math.max(Math.abs(sx), Math.abs(sy)) * Math.sign(sx || 1);
      sx = ax == null ? Math.abs(s) : s; sy = ay == null ? Math.abs(s) : Math.abs(s) * Math.sign(sy || 1);
    }
    if (Math.abs(sx) < 0.02) sx = 0.02 * Math.sign(sx || 1); if (Math.abs(sy) < 0.02) sy = 0.02 * Math.sign(sy || 1);
    const cx = ax == null ? 0 : ax, cy = ay == null ? 0 : ay;
    return [sx, 0, 0, sy, cx - sx * cx, cy - sy * cy];
  }
  async function terminar(i, pt, ev) {
    const a = arr; arr = null;
    if (!a || a.i !== i) return;
    const quieto = Math.hypot(pt[0] - a.desde[0], pt[1] - a.desde[1]) < 3;
    if (a.modo === "mover" || a.modo === "escalar") {
      if (quieto || !a.T) { pintarSobre(i); return; }
      await transformarSeleccion(i, a.T);
    } else if (a.modo === "marco") {
      const r = M().cajaDe([a.desde, a.hasta || pt]);
      if (quieto) { pintarSobre(i); return; }
      const rp = cajaPdf(i, r);
      const cruza = (c) => c && c[0] <= rp[2] && c[2] >= rp[0] && c[1] <= rp[3] && c[3] >= rp[1];
      const its = [...anotsDe(i).filter((x) => cruza(x.caja)).map((x) => ({ tipo: "anot", ref: x.ref, caja: x.caja, anot: x })),
        ...candidatos(i).filter((c) => cruza(c.caja) && (c.caja[2] - c.caja[0]) * (c.caja[3] - c.caja[1]) < E.pags[i].w * E.pags[i].h * 0.85)];
      elegir(i, its, a.sumar);
    } else if (a.modo === "nodo") {
      if (quieto || !a.segsBase) { pintarSobre(i); return; }
      const obj = a.nodo.obj, segs = a.segs;
      await cambio("Mover nodo", () => { E.doc.editar(i, [{ id: obj.id, segs }]); });
      reelegirPorCaja(i, [{ tipo: "obj", ids: [obj.id], caja: obj.caja }]);
    } else if (a.modo === "dibujar") {
      await crearDibujado(i, a, quieto, ev.shiftKey);
    }
  }

  async function transformarSeleccion(i, Tcss) {
    const T = tPdf(i, Tcss), its = E.sel.items;
    const cambios = [];
    for (const it of its) if (it.tipo !== "anot") for (const id of it.ids) cambios.push({ id, transformar: T });
    const esperadas = its.map((it) => ({ ...it, caja: transformarCaja(T, it.caja) }));
    const ok = await cambio(its.length > 1 ? "Mover " + its.length + " objetos" : "Mover", () => {
      if (cambios.length) E.doc.editar(i, cambios);
      for (const it of its) if (it.tipo === "anot") E.doc.transformarAnotacion(i, it.ref, T);
      return true;
    });
    if (ok) reelegirPorCaja(i, esperadas); else pintarSobre(i);
  }
  const transformarCaja = (T, c) => M().cajaDe([M().ap(T, c[0], c[1]), M().ap(T, c[2], c[3]), M().ap(T, c[0], c[3]), M().ap(T, c[2], c[1])]);
  /** Después de un cambio, volver a elegir lo mismo. Editar no cambia el orden
   *  de los objetos de la página (un texto borrado queda como avance vacío), así
   *  que se busca primero por identidad; si no, por la caja esperada. */
  function reelegirPorCaja(i, esperadas) {
    const lista = [...anotsDe(i).map((x) => ({ tipo: "anot", ref: x.ref, caja: x.caja, anot: x })), ...candidatos(i)];
    const porId = esperadas.every((e) => e.tipo === "anot" || (e.ids && e.ids.length));
    if (porId) {
      const its = [];
      for (const esp of esperadas) {
        const x = esp.tipo === "anot" ? lista.find((c) => c.tipo === "anot" && c.ref === esp.ref)
          : lista.find((c) => c.tipo === esp.tipo && c.ids && c.ids.includes(esp.ids[0]));
        if (x && !its.includes(x)) its.push(x);
      }
      if (its.length) return elegir(i, its);
    }
    const iou = (a, b) => {
      const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
      const u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - ix * iy;
      return u > 0 ? ix * iy / u : (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) < 1 ? 1 : 0);
    };
    const its = [];
    for (const esp of esperadas) {
      if (esp.tipo === "anot") { const x = lista.find((c) => c.tipo === "anot" && c.ref === esp.ref); if (x) its.push(x); continue; }
      let mejor = null, m = 0.45;
      for (const c of lista) if (c.tipo !== "anot" && c.caja && !its.includes(c)) { const v = iou(c.caja, esp.caja); if (v > m) { m = v; mejor = c; } }
      if (mejor) its.push(mejor);
    }
    elegir(i, its);
  }

  /* ── selección directa: nodos ─────────────────────────────────────────── */
  function segsEditables(segs) {
    const out = [];
    for (const g of segs) {
      if (g.op === "re") { const [x, y, w, h] = g.p; out.push({ op: "m", p: [x, y] }, { op: "l", p: [x + w, y] }, { op: "l", p: [x + w, y + h] }, { op: "l", p: [x, y + h] }, { op: "h" }); }
      else out.push({ op: g.op, p: g.p ? g.p.slice() : undefined });
    }
    return out;
  }
  function nodosDe(i, obj) {
    const segs = segsEditables(obj.segs), out = [];
    segs.forEach((g, k) => {
      if (!g.p) return;
      const n = g.p.length;
      out.push({ k, j: n - 2, ancla: true });
      if (g.op === "c") { out.push({ k, j: 0, ancla: false }); out.push({ k, j: 2, ancla: false }); }
    });
    return { segs, nodos: out };
  }
  function nodosSvg(i, it) {
    const obj = E.doc.analizar(i).objetos[it.ids[0]];
    if (!obj || obj.tipo !== "trazo") return "";
    return rutaSvg(i, obj, segsEditables(obj.segs), true);
  }
  function aCssLocal(i, obj, x, y) { const p = M().ap(obj.ctm, x, y); return aCss(i, p[0], p[1]); }
  function rutaSvg(i, obj, segs, conNodos) {
    let d = "", h = "", ult = null, ini = null;
    for (const g of segs) {
      if (g.op === "h") { d += "Z "; ult = ini; continue; }
      const P = (k) => aCssLocal(i, obj, g.p[k], g.p[k + 1]).map((v) => v.toFixed(1)).join(" ");
      if (g.op === "m") { d += "M" + P(0) + " "; ini = g.p.slice(0, 2); }
      else if (g.op === "l") d += "L" + P(0) + " ";
      else if (g.op === "c") {
        d += "C" + P(0) + " " + P(2) + " " + P(4) + " ";
        const a = ult ? aCssLocal(i, obj, ult[0], ult[1]) : null, c1 = aCssLocal(i, obj, g.p[0], g.p[1]), c2 = aCssLocal(i, obj, g.p[2], g.p[3]), b = aCssLocal(i, obj, g.p[4], g.p[5]);
        if (a) h += `<line class="brazo" x1="${a[0]}" y1="${a[1]}" x2="${c1[0]}" y2="${c1[1]}"/>`;
        h += `<line class="brazo" x1="${b[0]}" y1="${b[1]}" x2="${c2[0]}" y2="${c2[1]}"/><circle class="nodo cp" cx="${c1[0]}" cy="${c1[1]}" r="3"/><circle class="nodo cp" cx="${c2[0]}" cy="${c2[1]}" r="3"/>`;
      }
      if (g.p) { const n = g.p.length; ult = [g.p[n - 2], g.p[n - 1]]; const q = aCssLocal(i, obj, ult[0], ult[1]); h += `<rect class="nodo" x="${q[0] - 3.5}" y="${q[1] - 3.5}" width="7" height="7"/>`; }
    }
    return `<path class="ruta" d="${d}"/>` + (conNodos !== false ? h : h);
  }
  function nodoBajo(i, it, pt) {
    const obj = E.doc.analizar(i).objetos[it.ids[0]];
    if (!obj || obj.tipo !== "trazo") return null;
    const { segs, nodos } = nodosDe(i, obj);
    let mejor = null, dm = 7;
    for (const n of nodos) {
      const g = segs[n.k], q = aCssLocal(i, obj, g.p[n.j], g.p[n.j + 1]), d = Math.hypot(q[0] - pt[0], q[1] - pt[1]);
      if (d < dm || (d === dm && !n.ancla)) { dm = d; mejor = n; }
    }
    return mejor && { ...mejor, obj: { ...obj, segs } };
  }
  function moverNodo(n, base, i, pt, desde) {
    const segs = JSON.parse(JSON.stringify(base));
    const inv = M().inv(n.obj.ctm);
    const a = aPdf(i, desde[0], desde[1]), b = aPdf(i, pt[0], pt[1]);
    const la = M().ap(inv, a[0], a[1]), lb = M().ap(inv, b[0], b[1]);
    const dx = lb[0] - la[0], dy = lb[1] - la[1];
    const mueve = (g, j) => { g.p[j] += dx; g.p[j + 1] += dy; };
    const g = segs[n.k];
    mueve(g, n.j);
    if (n.ancla) {
      if (g.op === "c") mueve(g, 2);                         // su manija entrante
      const sig = segs[n.k + 1];
      if (sig && sig.op === "c") mueve(sig, 0);              // la manija saliente
      // si es el punto de partida y la figura se cierra, mover el último que coincide
      if (g.op === "m") {
        for (let k = n.k + 1; k < segs.length && segs[k].op !== "m"; k++) {
          const s = segs[k]; if (!s.p) continue; const L = s.p.length;
          const coincide = Math.abs(base[k].p[L - 2] - base[n.k].p[0]) < 1e-6 && Math.abs(base[k].p[L - 1] - base[n.k].p[1]) < 1e-6;
          if (coincide && (k + 1 >= segs.length || segs[k + 1].op === "h" || segs[k + 1].op === "m")) { mueve(s, L - 2); if (s.op === "c") mueve(s, 2); }
        }
      }
    }
    return segs;
  }

  /* ── crear cosas ──────────────────────────────────────────────────────── */
  function bocetoSvg(h, a, shift) {
    let [x0, y0] = a.desde, [x1, y1] = a.hasta;
    if (shift && (h === "rect" || h === "elipse" || h === "anot-rect" || h === "anot-elipse")) { const s = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); x1 = x0 + s * Math.sign(x1 - x0 || 1); y1 = y0 + s * Math.sign(y1 - y0 || 1); }
    const r = M().cajaDe([[x0, y0], [x1, y1]]);
    if (h === "lapiz") return `<polyline class="dibujo" style="stroke:${hex(E.colorTinta)}" points="${a.puntos.map((p) => p.join(",")).join(" ")}"/>`;
    if (h === "linea" || h === "flecha") return `<line class="dibujo" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"/>`;
    if (h === "elipse" || h === "anot-elipse") return `<ellipse class="dibujo" cx="${(r[0] + r[2]) / 2}" cy="${(r[1] + r[3]) / 2}" rx="${(r[2] - r[0]) / 2}" ry="${(r[3] - r[1]) / 2}"/>`;
    return `<rect class="dibujo" x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}"/>`;
  }
  const estiloNuevo = () => ({ relleno: E.sinRelleno ? null : E.relleno, trazo: E.sinTrazo ? null : E.trazo, lw: E.ancho });
  async function crearDibujado(i, a, quieto, shift) {
    const h = E.h;
    let [x0, y0] = a.desde, [x1, y1] = a.hasta;
    if (shift && h !== "lapiz" && h !== "linea" && h !== "flecha") { const s = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); x1 = x0 + s * Math.sign(x1 - x0 || 1); y1 = y0 + s * Math.sign(y1 - y0 || 1); }
    if (quieto && h !== "lapiz") {
      if (h === "cuadro") { x1 = x0 + 180; y1 = y0 + 40; } else { pintarSobre(i); return; }
    }
    const r = cajaPdf(i, M().cajaDe([[x0, y0], [x1, y1]]));
    const p0 = aPdf(i, x0, y0), p1 = aPdf(i, x1, y1);
    if (h === "rect" || h === "elipse" || h === "linea") {
      const st = estiloNuevo();
      if (!st.relleno && !st.trazo) st.trazo = [0, 0, 0];
      const prog = h === "rect" ? C().nuevo.rect(r[0], r[1], r[2] - r[0], r[3] - r[1], st)
        : h === "elipse" ? C().nuevo.elipse((r[0] + r[2]) / 2, (r[1] + r[3]) / 2, (r[2] - r[0]) / 2, (r[3] - r[1]) / 2, st)
          : C().nuevo.linea([p0, p1], { trazo: E.trazo, lw: E.ancho });
      const ok = await cambio(h === "rect" ? "Rectángulo" : h === "elipse" ? "Elipse" : "Línea", () => { E.doc.editar(i, [], prog); });
      if (ok !== null) { const objs = E.doc.analizar(i).objetos; const o = objs[objs.length - 1]; if (o) { elegirHerramienta("sel"); elegir(i, [{ tipo: "obj", ids: [o.id], caja: o.caja }]); } }
      return;
    }
    if (h === "cuadro") {
      pintarSobre(i);
      const c = cajaCss(i, r);
      editorEnLinea(i, c, "", 11 * E.zoom * PX_POR_PT, async (t) => {
        if (!t) return;
        const ref = await cambio("Cuadro de texto", () => E.doc.crearAnotacion(i, { tipo: "FreeText", caja: r, contenido: t, tam: 11, color: E.colorTinta, borde: true }));
        if (ref) { E.anots.delete(i); elegirAnot(i, ref); }
      }, true);
      return;
    }
    let spec;
    if (h === "lapiz") spec = { tipo: "Ink", trazos: [a.puntos.map((q) => aPdf(i, q[0], q[1]))], color: E.colorTinta, ancho: Math.max(0.5, E.ancho) };
    else if (h === "anot-rect") spec = { tipo: "Square", caja: r, color: E.colorTinta, ancho: Math.max(0.5, E.ancho) };
    else if (h === "anot-elipse") spec = { tipo: "Circle", caja: r, color: E.colorTinta, ancho: Math.max(0.5, E.ancho) };
    else if (h === "flecha") spec = { tipo: "Line", linea: [p0[0], p0[1], p1[0], p1[1]], flecha: true, color: E.colorTinta, ancho: Math.max(0.5, E.ancho) };
    if (!spec) { pintarSobre(i); return; }
    const ref = await cambio({ Ink: "Dibujo a mano", Square: "Rectángulo", Circle: "Elipse", Line: "Flecha" }[spec.tipo], () => E.doc.crearAnotacion(i, spec));
    pintarSobre(i);
    if (ref) E.anots.delete(i);
  }
  function elegirAnot(i, ref) { const x = anotsDe(i).find((a) => a.ref === ref); if (x) elegir(i, [{ tipo: "anot", ref, caja: x.caja, anot: x }]); }

  async function notaNueva(i, pt) {
    const p = aPdf(i, pt[0], pt[1] + 20 * E.zoom * PX_POR_PT * 0);
    const ref = await cambio("Nota", () => E.doc.crearAnotacion(i, { tipo: "Text", caja: [p[0], p[1] - 20], contenido: "", color: E.colorAnot }));
    if (ref) { E.anots.delete(i); elegirAnot(i, ref); const t = $(".pdfv-prop textarea"); if (t) t.focus(); }
  }

  /** Un textarea encima de la página para escribir (texto nuevo, reescribir, cuadro). */
  function editorEnLinea(i, cajaPx, valor, tamPx, alTerminar, multilinea) {
    const div = E.pags[i].div;
    const ta = document.createElement("textarea");
    ta.className = "pdfv-enlinea"; ta.value = valor || ""; ta.spellcheck = false;
    ta.style.left = cajaPx[0] + "px"; ta.style.top = cajaPx[1] + "px";
    ta.style.width = Math.max(60, cajaPx[2] - cajaPx[0] + 24) + "px"; ta.style.height = Math.max(tamPx * 1.3, cajaPx[3] - cajaPx[1] + 4) + "px";
    ta.style.fontSize = tamPx + "px";
    div.appendChild(ta);
    let listo = false;
    const fin = (ok) => { if (listo) return; listo = true; const v = ta.value; ta.remove(); alTerminar(ok ? v : null); };
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); fin(false); }
      else if (e.key === "Enter" && (!multilinea ? !e.shiftKey : e.ctrlKey)) { e.preventDefault(); fin(true); }
    });
    ta.addEventListener("blur", () => fin(true));
    ta.addEventListener("input", () => { ta.style.width = Math.max(parseFloat(ta.style.width), ta.scrollWidth + 8) + "px"; ta.style.height = Math.max(parseFloat(ta.style.height), ta.scrollHeight) + "px"; });
    setTimeout(() => { ta.focus(); ta.select(); }, 0);
    return ta;
  }

  function textoNuevo(i, pt) {
    const tamPx = E.tamTexto * E.zoom * PX_POR_PT;
    editorEnLinea(i, [pt[0], pt[1] - tamPx * 0.6, pt[0] + 80, pt[1] + tamPx * 0.7], "", tamPx, async (t) => {
      if (!t || !t.trim()) return;
      const lineas = t.split(/\r?\n/);
      const rot = (vpDe(i).rotation || 0) * Math.PI / 180;
      const ok = await cambio("Texto", () => {
        const f = E.doc.fuenteEstandar(i, "Helvetica");
        const prog = lineas.map((l, k) => {
          const base = aPdf(i, pt[0], pt[1] - tamPx * 0.6 + tamPx * 0.82 + k * tamPx * 1.2);
          return C().nuevo.texto(base[0], base[1], { fuente: f, tam: E.tamTexto, relleno: E.colorTexto, hex: E.doc.codificar("Helvetica", l), rot });
        }).join("\n");
        E.doc.editar(i, [], prog);
      });
      if (ok !== null) {
        const a = E.doc.analizar(i), g = a.grupos[a.grupos.length - 1];
        elegirHerramienta("sel");
        if (g) elegir(i, [{ tipo: "grupo", ids: g.miembros, caja: g.caja, texto: g.texto }]);
      }
    });
  }

  function dobleClic(i, e) {
    if (E.h !== "sel" || E.soloLectura) return;
    const pt = puntoEn(i, e), it = tomar(i, pt);
    if (!it) return;
    if (it.tipo === "anot") { const t = $(".pdfv-prop textarea"); if (t) t.focus(); return; }
    if (it.tipo !== "grupo") return;
    reescribirTexto(i, it);
  }
  function reescribirTexto(i, it) {
    const a = E.doc.analizar(i), objs = it.ids.map((id) => a.objetos[id]), o0 = objs[0];
    const c = cajaCss(i, it.caja);
    const tamPx = Math.max(8, (c[3] - c[1]) * 0.82);
    elegir(i, []);
    editorEnLinea(i, c, it.texto, tamPx, async (t) => {
      if (t == null || t === it.texto) { elegir(i, [it]); return; }
      const ok = await cambio(t ? "Reescribir texto" : "Borrar texto", () => {
        const base = o0.fuenteBase, f = t ? E.doc.fuenteEstandar(i, base) : null;
        const cambios = objs.map((o, k) => (k === 0 && t ? { id: o.id, texto: { fuente: f, hex: E.doc.codificar(base, t), tam: o.fs } } : { id: o.id, borrar: true }));
        E.doc.editar(i, cambios);
      });
      if (ok !== null) reelegirPorCaja(i, [{ tipo: "grupo", ids: [o0.id], caja: it.caja }]);
    });
  }

  /* ── resaltar / subrayar / tachar: con lo seleccionado ────────────────── */
  async function alSoltarTexto() {
    if (!E.raiz || E.raiz.hidden || !["resaltar", "subrayar", "tachar"].includes(E.h)) return;
    await new Promise((r) => setTimeout(r, 0));
    const s = window.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) return;
    const porPag = new Map();
    for (let k = 0; k < s.rangeCount; k++) {
      for (const r of s.getRangeAt(k).getClientRects()) {
        if (r.width < 1 || r.height < 1) continue;
        const pag = E.pags.findIndex((p) => { const b = p.div.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2; return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom; });
        if (pag < 0) continue;
        const b = E.pags[pag].div.getBoundingClientRect();
        const c = cajaPdf(pag, [r.left - b.left, r.top - b.top, r.right - b.left, r.bottom - b.top]);
        if (!porPag.has(pag)) porPag.set(pag, []);
        porPag.get(pag).push(c);
      }
    }
    s.removeAllRanges();
    if (!porPag.size) return;
    const tipo = { resaltar: "Highlight", subrayar: "Underline", tachar: "StrikeOut" }[E.h];
    const color = tipo === "Highlight" ? E.colorAnot : E.colorTinta;
    await cambio({ Highlight: "Resaltar", Underline: "Subrayar", StrikeOut: "Tachar" }[tipo], () => {
      for (const [pag, cajas] of porPag) E.doc.crearAnotacion(pag, { tipo, quads: unirRenglones(cajas), color });
      return true;
    });
  }
  /** Junta las cajas de un mismo renglón (pdf.js corta por palabras). */
  function unirRenglones(cajas) {
    const out = [];
    for (const c of cajas.sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
      const u = out.find((o) => Math.abs((o[1] + o[3]) / 2 - (c[1] + c[3]) / 2) < (c[3] - c[1]) * 0.4 && c[0] <= o[2] + (c[3] - c[1]) && c[2] >= o[0] - (c[3] - c[1]));
      if (u) { u[0] = Math.min(u[0], c[0]); u[1] = Math.min(u[1], c[1]); u[2] = Math.max(u[2], c[2]); u[3] = Math.max(u[3], c[3]); }
      else out.push(c.slice());
    }
    return out;
  }

  /* ── mano: arrastrar la vista ─────────────────────────────────────────── */
  function manoAbajo(e) {
    if (E.h !== "mano" || e.button !== 0) return;
    const hojas = $(".pdfv-hojas"), x = e.clientX, y = e.clientY, sl = hojas.scrollLeft, st = hojas.scrollTop;
    hojas.classList.add("arrastrando"); hojas.setPointerCapture(e.pointerId);
    const mov = (ev) => { hojas.scrollLeft = sl - (ev.clientX - x); hojas.scrollTop = st - (ev.clientY - y); };
    const fin = () => { hojas.classList.remove("arrastrando"); hojas.removeEventListener("pointermove", mov); hojas.removeEventListener("pointerup", fin); };
    hojas.addEventListener("pointermove", mov); hojas.addEventListener("pointerup", fin);
  }

  /* ── formularios ──────────────────────────────────────────────────────── */
  function pintarCampos(i) {
    const p = E.pags[i]; if (!p || !p.vp || !E.doc) return;
    const capa = p.div.querySelector(".pdfv-form");
    if (E.h !== "campos") { capa.innerHTML = ""; return; }
    if (!E.campos) { try { E.campos = E.doc.campos(); } catch (e) { E.campos = []; } }
    capa.innerHTML = "";
    for (const f of E.campos) f.widgets.forEach((w, k) => {
      if (w.pagina !== i) return;
      const c = cajaCss(i, w.caja);
      let el;
      if (f.tipo === "texto") { el = document.createElement("input"); el.type = "text"; el.value = f.valor || ""; el.style.fontSize = Math.max(9, (c[3] - c[1]) * 0.6) + "px"; }
      else if (f.tipo === "casilla") { el = document.createElement("input"); el.type = "checkbox"; el.checked = !!f.valor; }
      else if (f.tipo === "opcion") { el = document.createElement("input"); el.type = "radio"; el.name = "pdfv-" + f.nombre; el.checked = f.valor && f.valor === w.estado; }
      else if (f.tipo === "lista") { el = document.createElement("select"); el.innerHTML = ['<option value=""></option>', ...(f.opciones || []).map((o) => `<option${o === f.valor ? " selected" : ""}>${esc(o)}</option>`)].join(""); }
      if (!el) return;
      Object.assign(el.style, { left: c[0] + "px", top: c[1] + "px", width: (c[2] - c[0]) + "px", height: (c[3] - c[1]) + "px" });
      el.title = f.nombre; el.disabled = f.soloLectura;
      el.addEventListener("change", async () => {
        const v = f.tipo === "casilla" ? el.checked : f.tipo === "opcion" ? (el.checked ? w.estado : "") : el.value;
        const r = await cambio("Llenar «" + f.nombre + "»", () => E.doc.ponerCampo(f.nombre, v));
        if (r !== null) { f.valor = v; E.campos = null; }
      });
      el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" && el.tagName === "INPUT") el.blur(); });
      capa.appendChild(el);
    });
    if (i === E.actual && E.campos && !E.campos.length) avisar("Este PDF no tiene campos de formulario. Para escribir encima usá Texto (T) o Cuadro de texto");
  }

  /* ── buscar ───────────────────────────────────────────────────────────── */
  const normal = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  async function buscar(dir) {
    const q = $(".pdfv-buscar").value.trim();
    if (!q || !E.pdf) { E.buscar = { q: "", hits: [], k: -1 }; $(".pdfv-cuenta").textContent = ""; E.pags.forEach((p, i) => pintarSobre(i)); return; }
    if (q !== E.buscar.q) {
      const hits = [], nq = normal(q);
      for (let i = 0; i < E.pags.length; i++) {
        const tc = await (await E.pdf.getPage(i + 1)).getTextContent();
        for (const it of tc.items) {
          if (!it.str) continue;
          const s = normal(it.str); let k = s.indexOf(nq);
          while (k >= 0) {
            const [a, b, , d, x, y] = it.transform, L = it.str.length || 1, alto = it.height || Math.hypot(b, d);
            const ang = Math.atan2(b, a), w = it.width, x0 = w * k / L, x1 = w * (k + q.length) / L;
            const pts = [[x0, -alto * 0.22], [x1, -alto * 0.22], [x0, alto * 0.95], [x1, alto * 0.95]].map(([u, v]) => [x + u * Math.cos(ang) - v * Math.sin(ang), y + u * Math.sin(ang) + v * Math.cos(ang)]);
            hits.push({ pagina: i, caja: M().cajaDe(pts) });
            k = s.indexOf(nq, k + 1);
          }
        }
      }
      E.buscar = { q, hits, k: -1 };
    }
    const n = E.buscar.hits.length;
    if (!n) { $(".pdfv-cuenta").textContent = "sin resultados"; E.pags.forEach((p, i) => pintarSobre(i)); return; }
    E.buscar.k = E.buscar.k < 0 ? (dir < 0 ? n - 1 : 0) : (E.buscar.k + dir + n) % n;
    const h = E.buscar.hits[E.buscar.k];
    $(".pdfv-cuenta").textContent = (E.buscar.k + 1) + " de " + n;
    const p = E.pags[h.pagina];
    E.actual = h.pagina; actualizarBarra();
    if (!p.vp) { irAPagina(h.pagina); await dibujarPagina(h.pagina); }
    const c = cajaCss(h.pagina, h.caja), hojas = $(".pdfv-hojas");
    hojas.scrollTop = p.div.offsetTop + c[1] - hojas.clientHeight / 3;
    hojas.scrollLeft = Math.max(0, p.div.offsetLeft + c[0] - hojas.clientWidth / 2);
    E.pags.forEach((q, i) => pintarSobre(i));
  }

  /* ── páginas ──────────────────────────────────────────────────────────── */
  async function moverPagina(desde, hasta) {
    if (desde === hasta) return;
    await cambio("Mover página " + (desde + 1), () => { E.doc.mover(desde, hasta); });
    E.pagsSel = new Set([hasta]); E.actual = hasta; E.sel = null; pintarProps(); actualizarBarra();
  }
  function pedirArchivo(accept) {
    return new Promise((ok) => {
      const inp = $(".pdfv-archivo"); inp.value = ""; inp.accept = accept;
      inp.onchange = async () => { const f = inp.files && inp.files[0]; ok(f ? { nombre: f.name, tipo: f.type, bytes: new Uint8Array(await f.arrayBuffer()) } : null); };
      inp.click();
    });
  }
  async function pedirImagen() {
    if (!E.doc || E.soloLectura) return;
    const f = await pedirArchivo("image/png,image/jpeg");
    if (f) await colocarImagen(E.actual, f);
  }
  async function colocarImagen(i, f) {
    const esPng = /png/i.test(f.tipo) || /\.png$/i.test(f.nombre);
    if (!esPng && !/jpe?g/i.test(f.tipo) && !/\.jpe?g$/i.test(f.nombre)) { avisar("Sólo PNG o JPG"); return; }
    const p = E.pags[i];
    let caja;
    const ok = await cambio("Colocar imagen", async () => {
      const im = await E.doc.agregarImagen(i, f.bytes, esPng);
      // centrada en lo que se ve de la página, hasta la mitad de su ancho
      const k = Math.min(1, (p.w * 0.5) / im.ancho, (p.h * 0.5) / im.alto);
      const w = im.ancho * k, h = im.alto * k;
      const hojas = $(".pdfv-hojas"), b = p.div.getBoundingClientRect(), hb = hojas.getBoundingClientRect();
      const cx = Math.min(Math.max(hb.left + hb.width / 2 - b.left, 0), b.width), cy = Math.min(Math.max(hb.top + hb.height / 2 - b.top, 0), b.height);
      const c = p.vp ? aPdf(i, cx, cy) : [p.w / 2, p.h / 2];
      caja = [c[0] - w / 2, c[1] - h / 2, c[0] + w / 2, c[1] + h / 2];
      E.doc.editar(i, [], C().nuevo.imagen(im.nombre, caja[0], caja[1], w, h));
    });
    if (ok !== null) { elegirHerramienta("sel"); reelegirPorCaja(i, [{ tipo: "obj", caja }]); }
  }
  async function soltarArchivo(e) {
    E.raiz.classList.remove("soltar");
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    e.preventDefault();
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (/pdf/i.test(f.type) || /\.pdf$/i.test(f.name)) {
      if (E.doc && !E.soloLectura && confirm("¿Unir «" + f.name + "» después de la página " + (E.actual + 1) + "?\n(Cancelar lo abre aparte)")) {
        await cambio("Unir " + f.name, () => E.doc.insertarPDF(E.actual + 1, bytes));
        return;
      }
      if (!(await confirmarDescarte())) return;
      E.sucio = false;
      await abrirBytes(bytes, f.name, null);
    } else if (/image\/(png|jpeg)/.test(f.type) && E.doc) {
      const pag = E.pags.findIndex((p) => { const b = p.div.getBoundingClientRect(); return e.clientY >= b.top && e.clientY <= b.bottom; });
      await colocarImagen(pag >= 0 ? pag : E.actual, { nombre: f.name, tipo: f.type, bytes });
    }
  }

  /* ── el panel de propiedades ──────────────────────────────────────────── */
  function filaColor(nombre, clave, valor, conNinguno, ninguno) {
    return `<div class="fila"><label>${nombre}</label><input type="color" data-p="${clave}" value="${hex(valor || [0, 0, 0])}"${ninguno ? " disabled" : ""}>` +
      (conNinguno ? `<label style="min-width:0"><input type="checkbox" data-p="${clave}-no"${ninguno ? " checked" : ""}> ninguno</label>` : "") + "</div>";
  }
  function pintarProps() {
    if (!E.raiz) return;
    const pr = $(".pdfv-prop");
    let h = "";
    const sel = E.sel && E.sel.items.length ? E.sel : null;
    if (!E.doc && !E.pdf) { pr.innerHTML = '<p class="nota">Abrí un PDF para empezar.</p>'; return; }
    if (sel) {
      const i = sel.pagina, a = E.doc.analizar(i);
      const objs = sel.items.filter((x) => x.tipo !== "anot").flatMap((x) => x.ids.map((id) => a.objetos[id])).filter(Boolean);
      const anot = sel.items.length === 1 && sel.items[0].tipo === "anot" ? sel.items[0].anot : null;
      if (!vpDe(i)) { pr.innerHTML = ""; return; }
      const u = cajaUnion(i), k = vpDe(i).scale;
      if (anot) {
        h += `<h3>Anotación · ${esc(NOMBRE_ANOT[anot.tipo] || anot.tipo)}</h3>`;
        h += filaColor("Color", "anot-color", anot.color || [1, 1, 0]);
        if (anot.tipo === "FreeText" || anot.tipo === "Text" || anot.tipo === "Highlight" || anot.tipo === "Underline" || anot.tipo === "StrikeOut" || anot.propia)
          h += `<h3>${anot.tipo === "FreeText" ? "Texto" : "Comentario"}</h3><textarea data-p="anot-texto" placeholder="Escribí…">${esc(anot.contenido)}</textarea>`;
        if (anot.autor) h += `<p class="nota">De: ${esc(anot.autor)}</p>`;
        if (!anot.propia) h += '<p class="nota">Hecha en otro programa: se puede mover, borrar y cambiarle el comentario; el color se ve al reabrirla allá.</p>';
      } else {
        const textos = objs.filter((o) => o.tipo === "texto"), trazos = objs.filter((o) => o.tipo === "trazo"), imgs = objs.filter((o) => o.tipo === "imagen" || o.tipo === "grupo");
        const titulo = sel.items.length > 1 ? sel.items.length + " objetos" : textos.length ? "Texto" : trazos.length ? "Trazo" : imgs.length ? (imgs[0].tipo === "imagen" ? "Imagen" : "Grupo") : "Objeto";
        h += `<h3>${titulo}</h3>`;
        h += `<div class="xyz"><label>X</label><input type="number" step="0.5" data-p="x" value="${(u[0] / k).toFixed(1)}"><label>Y</label><input type="number" step="0.5" data-p="y" value="${(u[1] / k).toFixed(1)}">` +
          `<label>An</label><input type="number" step="0.5" min="0.5" data-p="w" value="${((u[2] - u[0]) / k).toFixed(1)}"><label>Al</label><input type="number" step="0.5" min="0.5" data-p="h" value="${((u[3] - u[1]) / k).toFixed(1)}"></div>`;
        h += '<p class="nota">en puntos (pt), desde arriba a la izquierda</p>';
        h += `<div class="fila"><button data-a="rot90">Rotar 90°</button><button data-a="espejo-h">Espejo ↔</button><button data-a="espejo-v">Espejo ↕</button></div>`;
        if (textos.length) {
          h += filaColor("Color", "texto-color", textos[0].relleno);
          if (sel.items.length === 1 && sel.items[0].tipo === "grupo") {
            h += `<h3>Contenido</h3><textarea data-p="texto-contenido">${esc(sel.items[0].texto || textos.map((o) => o.texto).join(""))}</textarea>`;
            h += `<p class="nota">Fuente: ${esc(textos[0].fuenteBase || textos[0].fuente)} · ${(+textos[0].fs * M().escalaDe(M().mul(textos[0].tm, textos[0].ctm))).toFixed(1)} pt. Al reescribir se usa la estándar más parecida; mover o recolorear conserva la original.</p>`;
          }
        }
        if (trazos.length) {
          const t = trazos[0];
          h += filaColor("Relleno", "relleno", t.relleno || [1, 1, 1], true, !t.rellena);
          h += filaColor("Trazo", "trazo", t.trazo || [0, 0, 0], true, !t.traza);
          h += `<div class="fila"><label>Grosor</label><input type="number" step="0.25" min="0" data-p="lw" value="${(t.lw * M().escalaDe(t.ctm)).toFixed(2)}"> pt</div>`;
          if (sel.items.length === 1) h += '<p class="nota">Con Selección directa (A) se mueven sus nodos.</p>';
        }
      }
      h += `<div class="fila" style="margin-top:12px"><button data-a="borrar-sel" class="peligro">Borrar <kbd>Supr</kbd></button></div>`;
    } else if (DE_EDICION.has(E.h)) {
      h += `<h3>Para lo nuevo</h3>`;
      h += filaColor("Relleno", "n-relleno", E.relleno, true, E.sinRelleno) + filaColor("Trazo", "n-trazo", E.trazo, true, E.sinTrazo);
      h += `<div class="fila"><label>Grosor</label><input type="number" step="0.25" min="0" data-p="n-ancho" value="${E.ancho}"> pt</div>`;
      h += `<h3>Texto nuevo</h3>` + filaColor("Color", "n-texto-color", E.colorTexto) + `<div class="fila"><label>Tamaño</label><input type="number" min="4" max="200" data-p="n-tam" value="${E.tamTexto}"> pt</div>`;
      h += `<p class="nota">V selecciona y mueve (Shift suma), los tiradores escalan, doble clic en un texto lo reescribe, las flechas empujan (Shift ×10), Supr borra.</p>`;
    } else if (DE_ANOTAR.has(E.h)) {
      h += `<h3>Anotar</h3>` + filaColor("Resaltador", "n-anot", E.colorAnot) + filaColor("Tinta", "n-tinta", E.colorTinta);
      h += `<div class="fila"><label>Grosor</label><input type="number" step="0.25" min="0.5" data-p="n-ancho" value="${E.ancho}"> pt</div>`;
      h += `<p class="nota">${{ resaltar: "Seleccioná texto: al soltar queda resaltado.", subrayar: "Seleccioná texto: al soltar queda subrayado.", tachar: "Seleccioná texto: al soltar queda tachado.", nota: "Clic donde va la nota; escribí el comentario acá.", cuadro: "Arrastrá el cuadro y escribí (Ctrl+Enter termina).", lapiz: "Dibujá a mano alzada.", flecha: "Arrastrá desde la cola hasta la punta." }[E.h] || "Arrastrá sobre la página."} Las anotaciones se mueven y borran con Selección (V).</p>`;
    } else {
      h += `<h3>Documento</h3><p>${esc(E.nombre)}</p><p class="nota">${E.pags.length} página${E.pags.length === 1 ? "" : "s"}${E.pags[E.actual] ? " · " + Math.round(E.pags[E.actual].w) + " × " + Math.round(E.pags[E.actual].h) + " pt" : ""}</p>`;
      h += `<p class="nota">Mano (H) para recorrer, seleccioná texto para copiarlo, Ctrl+F busca. Las herramientas de la izquierda anotan (como Reader) o editan los objetos de la página (como Illustrator).</p>`;
      if (E.h === "campos") h += `<p class="nota">Los campos del formulario quedan en azul: llenalos y guardá.</p>`;
    }
    pr.innerHTML = h;
    pr.querySelectorAll("[data-p]").forEach((el) => el.addEventListener("change", () => alCambiarProp(el)));
    pr.querySelectorAll("input, textarea").forEach((el) => el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" && el.tagName === "INPUT") el.blur(); }));
  }
  const NOMBRE_ANOT = { Highlight: "resaltado", Underline: "subrayado", StrikeOut: "tachado", Text: "nota", FreeText: "cuadro de texto", Ink: "dibujo a mano", Square: "rectángulo", Circle: "elipse", Line: "línea / flecha", Stamp: "sello", Polygon: "polígono", PolyLine: "polilínea", Caret: "inserción", FileAttachment: "adjunto" };

  async function alCambiarProp(el) {
    const p = el.dataset.p, v = el.type === "checkbox" ? el.checked : el.value;
    // valores para lo nuevo
    const n = { "n-relleno": () => { E.relleno = rgb(v); }, "n-trazo": () => { E.trazo = rgb(v); }, "n-relleno-no": () => { E.sinRelleno = v; }, "n-trazo-no": () => { E.sinTrazo = v; },
      "n-ancho": () => { E.ancho = Math.max(0, +v || 0); }, "n-tam": () => { E.tamTexto = Math.max(4, +v || 12); }, "n-texto-color": () => { E.colorTexto = rgb(v); },
      "n-anot": () => { E.colorAnot = rgb(v); }, "n-tinta": () => { E.colorTinta = rgb(v); } }[p];
    if (n) { n(); pintarProps(); return; }
    if (!E.sel) return;
    const i = E.sel.pagina, its = E.sel.items, a = E.doc.analizar(i);
    const ids = its.filter((x) => x.tipo !== "anot").flatMap((x) => x.ids);
    const cajas = its.map((x) => ({ ...x }));
    if (p === "anot-color" || p === "anot-texto") {
      const it = its[0];
      await cambio(p === "anot-color" ? "Color de la anotación" : "Comentario", () => E.doc.editarAnotacion(i, it.ref, p === "anot-color" ? { color: rgb(v) } : { contenido: v }));
      E.anots.delete(i); reelegirPorCaja(i, cajas); return;
    }
    if (p === "texto-contenido") { const it = its[0]; await aplicarTexto(i, it, v); return; }
    if (["x", "y", "w", "h"].includes(p)) {
      const u = cajaUnion(i), k = vpDe(i).scale;
      const val = Math.max(p === "w" || p === "h" ? 0.5 : -1e6, +v || 0) * k;
      let T;
      if (p === "x") T = [1, 0, 0, 1, val - u[0], 0];
      else if (p === "y") T = [1, 0, 0, 1, 0, val - u[1]];
      else if (p === "w") { const s = val / ((u[2] - u[0]) || 1); T = [s, 0, 0, 1, u[0] - s * u[0], 0]; }
      else { const s = val / ((u[3] - u[1]) || 1); T = [1, 0, 0, s, 0, u[1] - s * u[1]]; }
      await transformarSeleccion(i, T); return;
    }
    const cambios = [];
    for (const id of ids) {
      const o = a.objetos[id]; if (!o) continue;
      if (p === "texto-color" && o.tipo === "texto") cambios.push({ id, relleno: rgb(v), trazo: o.tr === 1 || o.tr === 2 ? rgb(v) : undefined });
      if (o.tipo !== "trazo") continue;
      if (p === "relleno") cambios.push({ id, relleno: rgb(v), conRelleno: true });
      if (p === "trazo") cambios.push({ id, trazo: rgb(v), conTrazo: true });
      if (p === "relleno-no") cambios.push(v ? { id, sinRelleno: true } : { id, conRelleno: true, relleno: o.relleno || [1, 1, 1] });
      if (p === "trazo-no") cambios.push(v ? { id, sinTrazo: true } : { id, conTrazo: true, trazo: o.trazo || [0, 0, 0] });
      if (p === "lw") cambios.push({ id, lw: Math.max(0, +v || 0) / M().escalaDe(o.ctm), conTrazo: true });
    }
    if (!cambios.length) return;
    await cambio({ "texto-color": "Color del texto", relleno: "Relleno", trazo: "Trazo", "relleno-no": "Sin relleno", "trazo-no": "Sin trazo", lw: "Grosor" }[p] || "Cambio", () => { E.doc.editar(i, cambios.map((c) => JSON.parse(JSON.stringify(c)))); });
    reelegirPorCaja(i, cajas);
  }
  async function aplicarTexto(i, it, t) {
    const a = E.doc.analizar(i), objs = it.ids.map((id) => a.objetos[id]), o0 = objs[0];
    if (!o0 || t === it.texto) return;
    await cambio(t ? "Reescribir texto" : "Borrar texto", () => {
      const f = t ? E.doc.fuenteEstandar(i, o0.fuenteBase) : null;
      E.doc.editar(i, objs.map((o, k) => (k === 0 && t ? { id: o.id, texto: { fuente: f, hex: E.doc.codificar(o0.fuenteBase, t), tam: o.fs } } : { id: o.id, borrar: true })));
    });
    reelegirPorCaja(i, [{ tipo: "grupo", ids: [o0.id], caja: it.caja }]);
  }
  async function borrarSeleccion() {
    if (!E.sel || !E.sel.items.length) return;
    const i = E.sel.pagina, its = E.sel.items;
    const cambios = its.filter((x) => x.tipo !== "anot").flatMap((x) => x.ids.map((id) => ({ id, borrar: true })));
    await cambio(its.length > 1 ? "Borrar " + its.length + " objetos" : "Borrar", () => {
      if (cambios.length) E.doc.editar(i, cambios);
      for (const it of its) if (it.tipo === "anot") E.doc.borrarAnotacion(i, it.ref);
      return true;
    });
    E.sel = null; E.anots.delete(i); pintarSobre(i); pintarProps();
  }

  /* ── clics de la barra y los paneles ──────────────────────────────────── */
  async function alClic(e) {
    const hb = e.target.closest("[data-h]");
    if (hb && hb.closest(".pdfv-herr")) { if (!hb.disabled) elegirHerramienta(hb.dataset.h); return; }
    const cp = e.target.closest("[data-cerrar-pest]"); if (cp) return cerrarPestana(+cp.dataset.cerrarPest);
    const pe = e.target.closest("[data-pest]"); if (pe) return irAPestana(+pe.dataset.pest);
    const b = e.target.closest("[data-a]"); if (!b || b.disabled) return;
    const i = E.actual;
    switch (b.dataset.a) {
      case "abrir": return abrir();
      case "guardar": return guardar(false);
      case "guardar-como": return guardar(true);
      case "imprimir": return imprimir();
      case "cerrar": return cerrar();
      case "deshacer": return deshacer(false);
      case "rehacer": return deshacer(true);
      case "zoom+": return zoomA(E.zoom * 1.25);
      case "zoom-": return zoomA(E.zoom / 1.25);
      case "ancho": return ajustar("ancho");
      case "pagina": return ajustar("pagina");
      case "buscar-sig": return buscar(1);
      case "buscar-ant": return buscar(-1);
      case "rot-izq": case "rot-der": { const ps = paginasElegidas(); await cambio("Rotar", () => { E.doc.rotar(ps, b.dataset.a === "rot-der" ? 90 : -90); }); E.sel = null; pintarProps(); return; }
      case "dup": await cambio("Duplicar página " + (i + 1), () => E.doc.duplicar(i)); return;
      case "blanco": { const p = E.pags[i]; await cambio("Página en blanco", () => { E.doc.insertarBlanco(i + 1, p.w, p.h); }); irAPagina(i + 1); return; }
      case "unir": {
        const f = await pedirArchivo("application/pdf,.pdf"); if (!f) return;
        const n = await cambio("Unir " + f.nombre, () => E.doc.insertarPDF(i + 1, f.bytes));
        if (n) avisar(n + " página" + (n === 1 ? "" : "s") + " de «" + f.nombre + "» después de la " + (i + 1) + " · Ctrl+Z lo deshace");
        return;
      }
      case "extraer": {
        const ps = paginasElegidas(); const bytes = await E.doc.extraer(ps);
        const r = await api.pdf_guardar_como(E.nombre.replace(/\.pdf$/i, "") + " (pág. " + ps.map((x) => x + 1).join(",") + ").pdf", bytesABase64(bytes));
        if (r && r.ok) avisar("Extraídas " + ps.length + " página" + (ps.length === 1 ? "" : "s") + " a " + r.name); else if (r && r.error) avisar("No se guardó: " + r.error);
        return;
      }
      case "borrar-pag": {
        const ps = paginasElegidas();
        if (ps.length >= E.pags.length) { avisar("No se pueden borrar todas las páginas"); return; }
        await cambio("Borrar " + (ps.length === 1 ? "página " + (ps[0] + 1) : ps.length + " páginas"), () => { E.doc.borrarPaginas(ps); });
        E.pagsSel = new Set(); E.sel = null; pintarProps(); actualizarBarra(); return;
      }
      case "borrar-sel": return borrarSeleccion();
      case "rot90": case "espejo-h": case "espejo-v": {
        if (!E.sel) return; const u = cajaUnion(E.sel.pagina), cx = (u[0] + u[2]) / 2, cy = (u[1] + u[3]) / 2;
        const B = b.dataset.a === "rot90" ? [0, 1, -1, 0, 0, 0] : b.dataset.a === "espejo-h" ? [-1, 0, 0, 1, 0, 0] : [1, 0, 0, -1, 0, 0];
        const T = M().mul(M().mul([1, 0, 0, 1, -cx, -cy], B), [1, 0, 0, 1, cx, cy]);
        return transformarSeleccion(E.sel.pagina, T);
      }
    }
  }

  /* ── teclado (sólo con la pantalla PDF a la vista) ────────────────────── */
  function teclas(e) {
    if (!E.raiz || E.raiz.hidden) return;
    if (E.raiz.querySelector(".pdfimp")) return;   // el panel de imprimir maneja sus teclas (Enter, Esc)
    const enCampo = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    // los atajos de LOW no corren debajo; un campo de esta pantalla recibe la tecla
    // (sus propios Enter / Escape) y E.raiz la frena al subir (ver armar)
    if (!(enCampo && E.raiz.contains(e.target))) e.stopPropagation();
    const ctrl = e.ctrlKey || e.metaKey, k = (e.key || "").toLowerCase();
    const hecho = () => { e.preventDefault(); e.stopPropagation(); };
    if (ctrl && k === "o") { hecho(); return abrir(); }
    if (ctrl && k === "s") { hecho(); return guardar(e.shiftKey); }
    if (ctrl && k === "p") { hecho(); return imprimir(); }
    if (ctrl && k === "f") { hecho(); const b = $(".pdfv-buscar"); b.focus(); b.select(); return; }
    if (ctrl && (k === "+" || k === "=")) { hecho(); return zoomA(E.zoom * 1.25); }
    if (ctrl && k === "-") { hecho(); return zoomA(E.zoom / 1.25); }
    if (ctrl && k === "0") { hecho(); return ajustar("pagina"); }
    if (enCampo) return;
    if (ctrl && k === "z") { hecho(); return deshacer(e.shiftKey); }
    if (ctrl && k === "y") { hecho(); return deshacer(true); }
    if (ctrl && k === "a" && E.h === "sel" && E.doc) {
      hecho(); const i = E.actual, p = E.pags[i];
      return elegir(i, candidatos(i).filter((c) => (c.caja[2] - c.caja[0]) * (c.caja[3] - c.caja[1]) < p.w * p.h * 0.85));
    }
    if (ctrl) return;
    if ((k === "delete" || k === "backspace") && E.sel) { hecho(); return borrarSeleccion(); }
    if (k === "escape") { hecho(); if (E.sel) { const i = E.sel.pagina; E.sel = null; pintarSobre(i); pintarProps(); } return; }
    if (k.startsWith("arrow") && E.sel) {
      hecho(); const paso = (e.shiftKey ? 10 : 1) * vpDe(E.sel.pagina).scale;
      const T = [1, 0, 0, 1, k === "arrowleft" ? -paso : k === "arrowright" ? paso : 0, k === "arrowup" ? -paso : k === "arrowdown" ? paso : 0];
      return transformarSeleccion(E.sel.pagina, T);
    }
    if (k === "pagedown" || k === "pageup") { hecho(); return irAPagina(Math.max(0, Math.min(E.pags.length - 1, E.actual + (k === "pagedown" ? 1 : -1)))); }
    if (TECLAS[k] && !E.soloLectura) { hecho(); return elegirHerramienta(TECLAS[k]); }
  }

  /* ── entradas: menú Archivo del 2D y clic en un .pdf del árbol ────────── */
  let ultimo = 0;
  for (const tipo of ["mousedown", "click"]) document.addEventListener(tipo, (ev) => {
    if (!(ev.target && ev.target.closest && ev.target.closest('[data-act="pdf-abrir"]')) || Date.now() - ultimo < 600) return;
    ultimo = Date.now();
    abrir();
  }, true);
  function engancharArbol() {
    const orig = global.openFile;
    if (typeof orig !== "function" || orig.__pdf) return;
    const nuevo = function (path) { if (/\.pdf$/i.test(String(path || ""))) return abrir(path); return orig.apply(this, arguments); };
    nuevo.__pdf = true;
    global.openFile = nuevo;
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", engancharArbol); else engancharArbol();
  setTimeout(engancharArbol, 0);

  const raiz = (global.LOW = global.LOW || {});
  /** Archivo → Abrir documento (y «Abrir con → LOW») con un PDF: no es un
   *  .low, lo abre el editor. Antes iba al lector de .low y fallaba con
   *  «Unexpected token '%', "%PDF-1.4"… is not valid JSON». `r` es lo que
   *  devolvió open_dialog("documento") u open_file. */
  function abrirSiEsPdf(r) {
    if (!r || r.error || !(r.pdf || /\.pdf$/i.test(r.path || "") || /^%PDF-/.test(r.content || ""))) return false;
    abrir(r.path || null);
    return true;
  }
  raiz.pdf = raiz.pdf || {};
  raiz.pdf.abrirSiEsPdf = abrirSiEsPdf;
  raiz.pdf.editor = { abrir, abrirBytes, cerrar, estado: E, pestanas: P, irAPestana, cerrarPestana, elegirHerramienta, guardar, imprimir, buscar, deshacer, _transformarSeleccion: transformarSeleccion, _tomar: tomar };
})(typeof window !== "undefined" ? window : globalThis);
