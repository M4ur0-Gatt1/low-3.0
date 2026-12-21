/* ══════════════════════════════════════════════════════════════════════════
   EDITOR DE DOCUMENTOS — lo que hacía falta para no abrir más Word

   Pedido de Mauro (dic-2026): «debe soportar otros formatos y servir para
   reemplazar Word por completo», sin usar nunca el paquete Office.

   Una hoja con formato (contenteditable) del tamaño del papel, con sus
   márgenes: estilos (Normal, Título, Subtítulo, Título 1-4, Cita, Código),
   fuente, tamaño, negrita, cursiva, subrayado, tachado, superíndice,
   subíndice, color, resaltado, alineación, listas con viñetas y numeradas,
   sangría, interlineado, tablas (con filas y columnas que se agregan y
   quitan), imágenes, vínculos, saltos de página, buscar y reemplazar,
   deshacer. Abre y guarda .docx, .odt, .rtf, .html, .md y .txt (y abre .doc
   y planillas); la conversión es de documento_archivo.py, en Python puro.
   Imprime y exporta PDF con la impresión de LOW (WebView2), texto real.

   Deshacer es propio (una pila de fotos del documento con la selección): el
   de Chrome no sabe de los cambios que se hacen tocando el DOM (tablas,
   sangrías, estilos de párrafo) y al mezclarlos se desordena. Lo que se
   escribe seguido entra como un solo paso.

   tools/check_editor_documento_ui.js · tools/check_documento_archivo.py
   @module documento/editor
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const BORRADOR = "low.editorDocumento.v1";
  const PAPELES = { A4: [595.3, 841.9], Carta: [612, 792], Oficio: [612, 1008], A5: [419.5, 595.3], A3: [841.9, 1190.6] };
  const MARGENES = { normal: [70.9, 70.9, 70.9, 70.9, "Normales (2,5 cm)"], estrecho: [36, 36, 36, 36, "Estrechos (1,27 cm)"],
    moderado: [72, 54, 72, 54, "Moderados"], ancho: [72, 144, 72, 144, "Anchos"] };
  const FUENTES = ["Calibri", "Arial", "Times New Roman", "Georgia", "Cambria", "Garamond", "Verdana", "Tahoma", "Trebuchet MS",
    "Segoe UI", "Courier New", "Consolas", "Comic Sans MS"];
  const TAMANOS = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];
  const ESTILOS = [["p", "Normal"], ["titulo", "Título"], ["subtitulo", "Subtítulo"], ["h1", "Título 1"], ["h2", "Título 2"],
    ["h3", "Título 3"], ["h4", "Título 4"], ["blockquote", "Cita"], ["pre", "Código"]];
  const FORMATOS = [["docx", "Word (.docx)"], ["odt", "OpenDocument (.odt)"], ["rtf", "RTF (.rtf)"], ["html", "Página web (.html)"],
    ["md", "Markdown (.md)"], ["txt", "Texto (.txt)"]];
  const EXT = { docx: ".docx", odt: ".odt", rtf: ".rtf", html: ".html", md: ".md", txt: ".txt" };
  const BLOQUES = "p,h1,h2,h3,h4,h5,h6,blockquote,pre,li,div,td,th";

  const E = {
    panel: null, html: "", pagina: null, nombre: "", ruta: "", formato: "docx", origen: "", sucio: false,
    confirmadoEncima: false, zoom: 1, avisos: [], buscar: null,
  };
  const bridge = () => (global.pywebview && global.pywebview.api) || null;
  const el = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const caja = () => E.panel && E.panel.querySelector(".ed-texto");
  const hoja = () => E.panel && E.panel.querySelector(".ed-hoja");

  function paginaPorOmision() {
    return { ancho: 595.3, alto: 841.9, arriba: 70.9, abajo: 70.9, izquierda: 70.9, derecha: 70.9, fuente: "Calibri", tamano: 11 };
  }

  /* ── la lista blanca del lado de la ventana (lo que se pega) ─────────── */
  const PERMITIDAS = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "CODE", "BR", "HR", "UL", "OL", "LI",
    "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "INS", "SUP", "SUB",
    "SPAN", "FONT", "A", "IMG", "MARK", "COLGROUP", "COL"]);
  const FUERA = new Set(["SCRIPT", "STYLE", "HEAD", "TITLE", "META", "LINK", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "FORM",
    "INPUT", "BUTTON", "SELECT", "TEXTAREA", "TEMPLATE", "NOSCRIPT", "VIDEO", "AUDIO", "CANVAS", "XML"]);
  const ESTILOS_OK = ["font-weight", "font-style", "text-decoration", "text-decoration-line", "color", "background-color", "font-family",
    "font-size", "vertical-align", "text-align", "margin-left", "text-indent", "line-height", "width", "height"];
  function limpiar(html) {
    const doc = new DOMParser().parseFromString("<body>" + String(html || "") + "</body>", "text/html");
    const salida = document.createElement("div");
    const copiar = (de, a) => {
      for (const n of [...de.childNodes]) {
        if (n.nodeType === 3) { a.appendChild(document.createTextNode(n.nodeValue)); continue; }
        if (n.nodeType !== 1 || FUERA.has(n.tagName)) continue;
        if (!PERMITIDAS.has(n.tagName)) { copiar(n, a); continue; }
        const x = document.createElement(n.tagName.toLowerCase());
        const est = [];
        for (const prop of ESTILOS_OK) {
          const v = n.style && n.style.getPropertyValue(prop);
          if (v && !/url\(|expression|javascript/i.test(v)) est.push(prop + ": " + v);
        }
        if (est.length) x.setAttribute("style", est.join("; "));
        const clases = (n.getAttribute("class") || "").split(/\s+/).filter((c) => /^doc-(salto|titulo|subtitulo|sin-bordes)$/.test(c));
        if (clases.length) x.className = clases.join(" ");
        if (n.tagName === "A" && /^(https?:|mailto:|#)/i.test(n.getAttribute("href") || "")) x.setAttribute("href", n.getAttribute("href"));
        if (n.tagName === "IMG") {
          const src = n.getAttribute("src") || "";
          if (!/^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(src)) continue;
          x.setAttribute("src", src);
          for (const k of ["width", "height", "alt"]) if (n.getAttribute(k)) x.setAttribute(k, n.getAttribute(k));
        }
        if (/^T[DH]$/.test(n.tagName)) for (const k of ["colspan", "rowspan"]) if (/^\d{1,3}$/.test(n.getAttribute(k) || "")) x.setAttribute(k, n.getAttribute(k));
        if (n.tagName === "FONT") for (const k of ["color", "face", "size"]) if (n.getAttribute(k)) x.setAttribute(k, n.getAttribute(k));
        if (n.tagName === "OL") for (const k of ["type", "start"]) if (n.getAttribute(k)) x.setAttribute(k, n.getAttribute(k));
        a.appendChild(x);
        copiar(n, x);
      }
    };
    copiar(doc.body, salida);
    return salida.innerHTML;
  }

  /* ── la hoja: papel, márgenes, zoom ──────────────────────────────────── */
  function aplicarPagina() {
    const p = E.pagina, h = hoja();
    if (!h) return;
    h.style.width = p.ancho + "pt";
    h.style.minHeight = p.alto + "pt";
    h.style.padding = `${p.arriba}pt ${p.derecha}pt ${p.abajo}pt ${p.izquierda}pt`;
    h.style.fontFamily = `"${p.fuente}", Calibri, Carlito, Arial, sans-serif`;
    h.style.fontSize = p.tamano + "pt";
    h.style.setProperty("--ed-alto", p.alto + "pt");
    const sel = (c) => E.panel.querySelector(c);
    const papel = Object.entries(PAPELES).find(([, [w, hh]]) => (Math.abs(w - Math.min(p.ancho, p.alto)) < 2 && Math.abs(hh - Math.max(p.ancho, p.alto)) < 2));
    sel(".ed-papel").value = papel ? papel[0] : "";
    sel(".ed-orient").value = p.ancho > p.alto ? "horizontal" : "vertical";
    const mg = Object.entries(MARGENES).find(([, m]) => Math.abs(m[0] - p.arriba) < 1 && Math.abs(m[1] - p.derecha) < 1 && Math.abs(m[3] - p.izquierda) < 1);
    sel(".ed-margenes").value = mg ? mg[0] : "";
    ajustarZoom();
    contar();
  }
  function ajustarZoom() {
    const s = E.panel && E.panel.querySelector(".ed-scroll"), h = hoja();
    if (!s || !h) return;
    h.style.zoom = E.zoom;
    E.panel.querySelector(".ed-zoom").value = String(E.zoom);
  }
  function zoomAjustado() {
    const s = E.panel.querySelector(".ed-scroll");
    const ancho = E.pagina.ancho / 0.75 + 48;
    const z = Math.min(1, (s.clientWidth || ancho) / ancho);
    E.zoom = Math.max(0.5, Math.round(z * 20) / 20);
    ajustarZoom();
  }

  /* ── selección y bloques ─────────────────────────────────────────────── */
  function rango() {
    const s = getSelection();
    if (!s.rangeCount) return null;
    const r = s.getRangeAt(0);
    return caja() && caja().contains(r.commonAncestorContainer) ? r : null;
  }
  function bloqueDe(n) {
    const c = caja();
    while (n && n !== c) {
      if (n.nodeType === 1 && n.matches(BLOQUES) && !(n.tagName === "DIV" && n.querySelector(BLOQUES))) return n;
      n = n.parentNode;
    }
    return null;
  }
  /** Los bloques que toca la selección (o el del cursor). */
  function bloquesSeleccionados() {
    const r = rango();
    if (!r) return [];
    const ini = bloqueDe(r.startContainer), fin = bloqueDe(r.endContainer);
    if (!ini) return [];
    if (ini === fin) return [ini];
    const todos = [...caja().querySelectorAll(BLOQUES)].filter((b) => !b.querySelector(BLOQUES) || b.tagName === "LI");
    const a = todos.indexOf(ini), b = todos.indexOf(fin);
    return a >= 0 && b >= a ? todos.slice(a, b + 1).filter((x) => r.intersectsNode(x)) : [ini];
  }
  function enfocar() { const c = caja(); if (c && !c.contains(document.activeElement)) c.focus({ preventScroll: true }); }
  function guardarSeleccion() { const r = rango(); E.seleccion = r ? r.cloneRange() : E.seleccion; }
  function volverSeleccion() {
    enfocar();
    if (E.seleccion && caja().contains(E.seleccion.commonAncestorContainer)) { const s = getSelection(); s.removeAllRanges(); s.addRange(E.seleccion); }
  }
  function cmd(nombre, valor) {
    if (nombre === "undo") return deshacer();
    if (nombre === "redo") return rehacer();
    volverSeleccion();
    asentar();
    document.execCommand("styleWithCSS", false, true);
    const ok = document.execCommand(nombre, false, valor == null ? null : valor);
    cambio(true);
    return ok;
  }
  /** Reemplaza nodos hermanos contiguos por otro HTML (el cursor queda al principio de lo nuevo). */
  function reemplazar(nodos, html) {
    if (!nodos.length) return;
    asentar();
    const t = document.createElement("template");
    t.innerHTML = html;
    const nuevos = [...t.content.childNodes];
    const padre = nodos[0].parentNode;
    for (const n of nuevos) padre.insertBefore(n, nodos[0]);
    for (const n of nodos) n.remove();
    if (!caja().firstChild) caja().innerHTML = "<p><br></p>";
    enfocar();
    const destino = nuevos.find((n) => n.isConnected && n.nodeType === 1) || caja().firstChild;
    const r = document.createRange();
    const celda = destino.querySelector && destino.querySelector("td,th");
    r.selectNodeContents(celda || destino); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    cambio(true);
  }
  /** Pone un bloque (tabla, salto) en vez del párrafo vacío del cursor, o después del párrafo. */
  function insertarBloque(html) {
    volverSeleccion();
    const r = rango();
    let b = r && bloqueDe(r.startContainer);
    if (b && b.tagName === "LI") b = b.closest("ul,ol");
    if (!b || /^T[DH]$/.test(b.tagName)) return cmd("insertHTML", html);
    asentar();
    const t = document.createElement("template");
    t.innerHTML = html;
    const nuevos = [...t.content.childNodes];
    const vacio = !b.textContent.trim() && !b.querySelector("img,table");
    for (const n of nuevos) b.parentNode.insertBefore(n, b.nextSibling && !vacio ? b.nextSibling : (vacio ? b : null));
    if (vacio) b.remove();
    // el cursor: en la primera celda o en el último párrafo nuevo
    const els = nuevos.filter((n) => n.nodeType === 1);
    const destino = (els[0] && els[0].querySelector && els[0].querySelector("td,th")) || els.reverse().find((n) => n.tagName === "P") || els[0];
    enfocar();
    if (destino) { const rr = document.createRange(); rr.selectNodeContents(destino); rr.collapse(true); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(rr); }
    cambio(true);
  }
  /** Chrome a veces deja una lista o una tabla adentro de un <p>: se saca afuera. */
  function normalizar() {
    const c = caja();
    if (!c) return;
    for (const p of [...c.querySelectorAll("p")]) {
      if (!p.querySelector(":scope > ul, :scope > ol, :scope > table, :scope > h1, :scope > h2, :scope > h3, :scope > blockquote, :scope > hr")) continue;
      while (p.firstChild) p.parentNode.insertBefore(p.firstChild, p);
      p.remove();
    }
    for (const n of [...c.childNodes]) {
      // texto suelto en la raíz: va en un párrafo
      if (n.nodeType === 3 && n.nodeValue.trim()) { const q = document.createElement("p"); n.replaceWith(q); q.appendChild(n); }
    }
  }
  /** Cambia cada bloque seleccionado en su lugar (la selección no se mueve). */
  function tocarBloques(fn) {
    const bls = bloquesSeleccionados();
    if (!bls.length) return;
    asentar();
    for (const b of bls) fn(b);
    cambio(true);
  }
  /** Cuántos caracteres de texto hay antes de (nodo, desplazamiento). */
  function posicion(nodo, off) {
    const pre = document.createRange();
    pre.selectNodeContents(caja());
    try { pre.setEnd(nodo, off); } catch (e) { return 0; }
    return pre.toString().length;
  }
  function textoAntes(_, r) { return posicion(r.startContainer, r.startOffset); }
  function puntoEn(n) {
    const w = document.createTreeWalker(caja(), NodeFilter.SHOW_TEXT);
    let t, ultimo = null, cuenta = 0;
    while ((t = w.nextNode())) {
      if (cuenta + t.nodeValue.length >= n) return [t, n - cuenta];
      cuenta += t.nodeValue.length; ultimo = t;
    }
    return ultimo ? [ultimo, ultimo.nodeValue.length] : [caja(), 0];
  }
  function ponerRango(a, b) {
    const r = document.createRange();
    const [na, oa] = puntoEn(a), [nb, ob] = puntoEn(b == null ? a : b);
    r.setStart(na, oa); r.setEnd(nb, ob);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  function ponerCursorEn(n) { ponerRango(n, n); }

  /* ── deshacer propio: fotos del documento con la selección ───────────── */
  const H = { pila: [], i: -1, pendiente: false, reloj: 0 };
  function foto() {
    const r = rango();
    return { html: caja().innerHTML, a: r ? posicion(r.startContainer, r.startOffset) : 0, b: r ? posicion(r.endContainer, r.endOffset) : 0 };
  }
  function registrar() {
    clearTimeout(H.reloj); H.pendiente = false;
    if (!caja()) return;
    const f = foto();
    if (H.i >= 0 && H.pila[H.i].html === f.html) { H.pila[H.i].a = f.a; H.pila[H.i].b = f.b; return; }
    H.pila.length = H.i + 1;
    H.pila.push(f);
    if (H.pila.length > 300) H.pila.shift();
    H.i = H.pila.length - 1;
  }
  /** Antes de un cambio: si había algo escrito sin registrar, va como un paso. */
  function asentar() { if (H.pendiente) registrar(); }
  function historialDesdeCero() { H.pila = []; H.i = -1; registrar(); }
  function volverA(k) {
    const f = H.pila[k];
    H.i = k;
    caja().innerHTML = f.html;
    enfocar();
    try { ponerRango(f.a, f.b); } catch (e) { /* sin cursor */ }
    E.sucio = true; pintarCabecera(); contar(); guardarBorrador(); pintarBarra();
  }
  function deshacer() { asentar(); if (H.i > 0) volverA(H.i - 1); }
  function rehacer() { asentar(); if (H.i < H.pila.length - 1) volverA(H.i + 1); }

  /* ── las órdenes de la barra ─────────────────────────────────────────── */
  function ponerEstilo(v) {
    volverSeleccion();
    asentar();
    const tag = v === "titulo" || v === "subtitulo" ? "p" : v;
    document.execCommand("formatBlock", false, "<" + tag + ">");
    for (const b of bloquesSeleccionados()) {
      b.classList.remove("doc-titulo", "doc-subtitulo");
      if (v === "titulo") b.classList.add("doc-titulo");
      if (v === "subtitulo") b.classList.add("doc-subtitulo");
      if (!b.classList.length) b.removeAttribute("class");
    }
    cambio(true);
    pintarBarra();
  }
  function ponerTamano(pt) {
    pt = parseFloat(String(pt).replace(",", "."));
    if (!(pt >= 1 && pt <= 400)) return;
    volverSeleccion();
    asentar();
    document.execCommand("styleWithCSS", false, true);
    document.execCommand("fontSize", false, "7");
    for (const n of caja().querySelectorAll('span[style*="xxx-large"], font[size="7"]')) {
      if (n.tagName === "FONT") { const s = document.createElement("span"); s.style.fontSize = pt + "pt"; while (n.firstChild) s.appendChild(n.firstChild); n.replaceWith(s); }
      else n.style.fontSize = pt + "pt";
    }
    cambio(true);
  }
  function sangria(mas) {
    const r = rango();
    if (r && r.startContainer && (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).closest("li")) return cmd(mas ? "indent" : "outdent");
    tocarBloques((b) => {
      const v = Math.max(0, (parseFloat(b.style.marginLeft) || 0) + (mas ? 36 : -36));
      b.style.marginLeft = v ? v + "pt" : "";
      if (!b.getAttribute("style")) b.removeAttribute("style");
    });
  }
  function interlineado(v) {
    tocarBloques((b) => { b.style.lineHeight = v === "" ? "" : v; if (!b.getAttribute("style")) b.removeAttribute("style"); });
  }
  function insertarTabla(filas, cols) {
    filas = Math.max(1, Math.min(100, filas | 0)); cols = Math.max(1, Math.min(30, cols | 0));
    const fila = "<tr>" + "<td><br></td>".repeat(cols) + "</tr>";
    insertarBloque('<table style="border-collapse: collapse; width: 100%"><tbody>' + fila.repeat(filas) + "</tbody></table><p><br></p>");
  }
  function tablaActual() {
    const r = rango();
    if (!r) return null;
    const n = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const td = n && n.closest("td,th");
    return td && caja().contains(td) ? { td, tr: td.parentElement, tabla: td.closest("table") } : null;
  }
  function editarTabla(accion) {
    const t = tablaActual();
    if (!t) return avisar("Poné el cursor en una celda de la tabla.");
    const filas = [...t.tabla.querySelectorAll("tr")];
    const iCol = [...t.tr.children].indexOf(t.td);
    const quitarTabla = () => reemplazar([t.tabla], "<p><br></p>");
    let foco = t.td;
    asentar();
    if (accion === "fila+" || accion === "fila-arriba") {
      const nueva = document.createElement("tr");
      const n = [...t.tr.children].reduce((a, c) => a + (+c.getAttribute("colspan") || 1), 0);
      nueva.innerHTML = "<td><br></td>".repeat(n);
      t.tr.parentNode.insertBefore(nueva, accion === "fila+" ? t.tr.nextSibling : t.tr);
      foco = nueva.children[Math.min(iCol, n - 1)];
    } else if (accion === "col+") {
      for (const f of filas) {
        const c = f.children[Math.min(iCol, f.children.length - 1)];
        const nueva = document.createElement("td"); nueva.innerHTML = "<br>";
        if (c) c.after(nueva); else f.appendChild(nueva);
        if (f === t.tr) foco = nueva;
      }
    } else if (accion === "fila-") {
      if (filas.length === 1) return quitarTabla();
      const otra = t.tr.nextElementSibling || t.tr.previousElementSibling;
      t.tr.remove();
      foco = otra && otra.children[Math.min(iCol, otra.children.length - 1)];
    } else if (accion === "col-") {
      if (filas.every((f) => f.children.length <= 1)) return quitarTabla();
      for (const f of filas) { const c = f.children[Math.min(iCol, f.children.length - 1)]; if (c && f.children.length > 1) c.remove(); }
      foco = t.tr.children[Math.max(0, iCol - 1)];
    } else if (accion === "quitar") {
      return quitarTabla();
    }
    if (foco) { const r = document.createRange(); r.selectNodeContents(foco); r.collapse(true); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
    cambio(true);
    pintarBarra();
  }
  function insertarImagen() {
    guardarSeleccion();
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "image/png,image/jpeg,image/gif,image/webp,image/bmp";
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      if (f.size > 20 * 1024 * 1024) return avisar("La imagen pesa más de 20 MB.");
      const lector = new FileReader();
      lector.onload = () => ponerImagen(String(lector.result));
      lector.readAsDataURL(f);
    };
    inp.click();
  }
  function ponerImagen(src) {
    const im = new Image();
    im.onload = () => {
      const util = (E.pagina.ancho - E.pagina.izquierda - E.pagina.derecha) / 0.75;
      const w = Math.min(im.naturalWidth || util, util), h = Math.round((im.naturalHeight || w) * (w / (im.naturalWidth || w)));
      cmd("insertHTML", `<img src="${src}" width="${Math.round(w)}" height="${h}">`);
    };
    im.onerror = () => avisar("No se pudo leer la imagen.");
    im.src = src;
  }
  function tamanoImagen(img, porciento) {
    const util = (E.pagina.ancho - E.pagina.izquierda - E.pagina.derecha) / 0.75;
    const prop = (img.naturalHeight || img.height || 1) / (img.naturalWidth || img.width || 1);
    const w = Math.round(util * porciento / 100);
    const c = img.cloneNode();
    c.setAttribute("width", w); c.setAttribute("height", Math.round(w * prop)); c.removeAttribute("style");
    reemplazar([img], c.outerHTML);
  }
  async function vinculo() {
    guardarSeleccion();
    const r = E.seleccion;
    const a = r && (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).closest("a");
    const url = await preguntarTexto("Vínculo", "Dirección (https://… o mailto:…). Vacío lo quita.", a ? a.getAttribute("href") : "https://");
    if (url == null) return;
    if (!url.trim() || url.trim() === "https://") return cmd("unlink");
    if (!/^(https?:|mailto:|#)/i.test(url.trim())) return avisar("El vínculo tiene que empezar con https://, http:// o mailto:.");
    if (r && r.collapsed && !a) return cmd("insertHTML", `<a href="${esc(url.trim())}">${esc(url.trim())}</a>`);
    cmd("createLink", url.trim());
  }

  /* ── buscar y reemplazar ─────────────────────────────────────────────── */
  function textos() {
    const out = [], w = document.createTreeWalker(caja(), NodeFilter.SHOW_TEXT);
    let t; while ((t = w.nextNode())) out.push(t);
    return out;
  }
  function buscar(que, desdeInicio) {
    if (!que) return false;
    const lista = textos();
    const todo = lista.map((t) => t.nodeValue).join("");
    const r0 = rango();
    let desde = 0;
    if (r0 && !desdeInicio) { const pre = document.createRange(); pre.selectNodeContents(caja()); pre.setEnd(r0.endContainer, r0.endOffset); desde = pre.toString().length; }
    let i = todo.toLowerCase().indexOf(que.toLowerCase(), desde);
    if (i < 0) i = todo.toLowerCase().indexOf(que.toLowerCase());
    if (i < 0) { avisar("No aparece «" + que + "»."); return false; }
    const pos = (n) => { let c = 0; for (const t of lista) { if (c + t.nodeValue.length >= n) return [t, n - c]; c += t.nodeValue.length; } return [lista[lista.length - 1], lista[lista.length - 1].nodeValue.length]; };
    const [a, ao] = pos(i), [b, bo] = pos(i + que.length);
    const r = document.createRange(); r.setStart(a, ao); r.setEnd(b, bo);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    (a.parentElement || caja()).scrollIntoView({ block: "center" });
    return true;
  }
  function reemplazarUno(que, por) {
    const r = rango();
    if (r && r.toString().toLowerCase() === que.toLowerCase()) { asentar(); document.execCommand("insertText", false, por); cambio(true); }
    return buscar(que);
  }
  function reemplazarTodo(que, por) {
    if (!que) return;
    let n = 0;
    enfocar();
    asentar();
    if (!buscar(que, true)) return;
    const vistos = new Set();
    while (n < 5000) {
      const r = rango();
      if (!r || r.toString().toLowerCase() !== que.toLowerCase()) break;
      const clave = textoAntes(null, r);
      if (vistos.has(clave)) break;
      vistos.add(clave);
      document.execCommand("insertText", false, por);
      H.pendiente = false;
      n++;
      if (!buscarSilencioso(que)) break;
    }
    cambio(true);
    avisar(n + " reemplazo(s).");
  }
  function buscarSilencioso(que) { const a = avisar; try { global.__edSilencio = true; return buscar(que); } finally { global.__edSilencio = false; void a; } }

  /* ── el estado de la barra ───────────────────────────────────────────── */
  function pintarBarra() {
    if (!E.panel) return;
    const r = rango();
    const q = (c) => { try { return document.queryCommandState(c); } catch (e) { return false; } };
    for (const b of E.panel.querySelectorAll("[data-estado]")) b.classList.toggle("activo", !!r && q(b.dataset.estado));
    if (!r) return;
    const n = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const b = bloqueDe(n);
    const est = !b ? "p" : b.classList.contains("doc-titulo") ? "titulo" : b.classList.contains("doc-subtitulo") ? "subtitulo" :
      /^(H[1-4]|BLOCKQUOTE|PRE)$/.test(b.tagName) ? b.tagName.toLowerCase() : "p";
    E.panel.querySelector(".ed-estilo").value = est;
    const cs = getComputedStyle(n);
    const fuente = cs.fontFamily.split(",")[0].replace(/["']/g, "").trim();
    E.panel.querySelector(".ed-fuente").value = fuente;
    const pt = Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2;
    E.panel.querySelector(".ed-tamano").value = String(pt);
    E.panel.querySelector(".ed-tabla-ops").hidden = !tablaActual();
  }
  function contar() {
    const c = caja(), h = hoja();
    if (!c || !h) return;
    const texto = c.innerText || "";
    const palabras = (texto.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).length;
    const altoPag = E.pagina.alto / 0.75;
    const saltos = c.querySelectorAll("hr.doc-salto").length;
    const pags = Math.max(1, Math.ceil((h.scrollHeight - 1) / altoPag), saltos + 1);
    E.panel.querySelector(".ed-estado-dato").textContent =
      `≈ ${pags} página${pags > 1 ? "s" : ""} · ${palabras} palabra${palabras === 1 ? "" : "s"} · ${texto.replace(/\s/g, "").length} caracteres`;
  }

  /* ── cambios, borrador, aviso ────────────────────────────────────────── */
  let reloj = 0;
  /** Algo cambió: inmediato = un paso de deshacer ya; si no (escribir), se junta. */
  function cambio(inmediato) {
    E.sucio = true;
    pintarCabecera();
    if (inmediato === true) { normalizar(); registrar(); }
    else { H.pendiente = true; clearTimeout(H.reloj); H.reloj = setTimeout(registrar, 700); }
    clearTimeout(reloj);
    reloj = setTimeout(() => { contar(); guardarBorrador(); }, 400);
  }
  function guardarBorrador() {
    if (!E.panel) return;
    try {
      localStorage.setItem(BORRADOR, JSON.stringify({ html: caja().innerHTML, pagina: E.pagina, nombre: E.nombre, ruta: E.ruta,
        formato: E.formato, origen: E.origen, sucio: E.sucio }));
    } catch (e) { /* lleno (imágenes grandes): queda lo de antes */ }
  }
  function cargarBorrador() {
    try {
      const b = JSON.parse(localStorage.getItem(BORRADOR) || "null");
      if (b && typeof b.html === "string") {
        Object.assign(E, { html: limpiar(b.html), pagina: Object.assign(paginaPorOmision(), b.pagina || {}), nombre: b.nombre || "",
          ruta: b.ruta || "", formato: b.formato || "docx", origen: b.origen || "", sucio: !!b.sucio });
        return;
      }
    } catch (e) { /* borrador roto */ }
    Object.assign(E, { html: "<p><br></p>", pagina: paginaPorOmision() });
  }
  function avisar(t) {
    if (global.__edSilencio) return;
    const n = E.panel && E.panel.querySelector(".ed-aviso");
    if (n) n.textContent = t || "";
  }
  function pintarCabecera() {
    if (!E.panel) return;
    E.panel.querySelector(".ed-archivo").textContent = (E.nombre || "Documento sin guardar") + (E.sucio ? " •" : "");
    E.panel.querySelector(".ed-formato").value = E.formato;
  }

  /* ── diálogos dentro del panel ───────────────────────────────────────── */
  function dialogo(titulo, cuerpo, botones) {
    return new Promise((listo) => {
      const fondo = el("div", "ed-dialogo");
      const cuadro = el("form", "ed-dialogo-cuadro");
      cuadro.append(el("strong", "", titulo));
      if (typeof cuerpo === "string") cuadro.append(el("p", "", cuerpo)); else if (cuerpo) cuadro.append(cuerpo);
      const acciones = el("div", "ed-dialogo-acciones");
      const fin = (v) => { E.dialogo = null; fondo.remove(); volverSeleccion(); listo(v); };
      for (const [valor, texto, primario] of botones) {
        const b = el("button", primario ? "ed-primario" : "", texto);
        b.type = primario ? "submit" : "button";
        if (!primario) b.onclick = () => fin(valor);
        acciones.append(b);
      }
      cuadro.onsubmit = (ev) => { ev.preventDefault(); fin(botones.find((b) => b[2])[0]); };
      cuadro.append(acciones);
      fondo.append(cuadro);
      E.dialogo = fin;
      E.panel.append(fondo);
      setTimeout(() => { const i = cuadro.querySelector("input"); (i || cuadro.querySelector(".ed-primario")).focus(); if (i) i.select(); }, 0);
    });
  }
  async function preguntarTexto(titulo, ayuda, valor) {
    const cont = el("div");
    cont.append(el("p", "", ayuda));
    const inp = el("input", "ed-campo"); inp.value = valor || "";
    cont.append(inp);
    const r = await dialogo(titulo, cont, [[null, "Cancelar"], ["ok", "Aceptar", true]]);
    return r === "ok" ? inp.value : null;
  }
  async function preguntarTabla() {
    const cont = el("div", "ed-tabla-pedir");
    const f = el("input", "ed-campo"), c = el("input", "ed-campo");
    f.type = c.type = "number"; f.min = c.min = "1"; f.max = "100"; c.max = "30"; f.value = "3"; c.value = "3";
    const lf = el("label", "", "Filas "), lc = el("label", "", "Columnas ");
    lf.append(f); lc.append(c); cont.append(lf, lc);
    const r = await dialogo("Insertar tabla", cont, [[null, "Cancelar"], ["ok", "Insertar", true]]);
    return r === "ok" ? [+f.value, +c.value] : null;
  }

  /* ── abrir y guardar ─────────────────────────────────────────────────── */
  async function seguirSiHayCambios() {
    if (!E.sucio || !(caja() && caja().innerText.trim())) return true;
    const r = await dialogo("Hay cambios sin guardar", "«" + (E.nombre || "Documento sin guardar") + "» tiene cambios. ¿Qué hago?",
      [[null, "Cancelar"], ["descartar", "Descartar"], ["guardar", "Guardar", true]]);
    if (r === "guardar") return await guardar(false);
    return r === "descartar";
  }
  async function nuevo() {
    if (!(await seguirSiHayCambios())) return;
    cargar({ html: "<p><br></p>", pagina: paginaPorOmision(), name: "", path: "", formato: "docx" }, { nuevo: true });
    avisar("Documento nuevo.");
  }
  async function abrirArchivo() {
    const api = bridge();
    if (!api || typeof api.documento_abrir !== "function") return avisar("Abrir un archivo necesita la app de escritorio.");
    if (!(await seguirSiHayCambios())) return;
    let r;
    try { r = await api.documento_abrir(); } catch (e) { return avisar("No pude abrir el archivo: " + (e.message || e)); }
    if (!r || r.cancel) return;
    cargar(r);
  }
  /** Carga lo que leyó documento_archivo.leer: {html, pagina, name, path, formato, avisos} */
  function cargar(r, opciones) {
    if (r && r.error) { abrir(); return avisar(r.error); }
    abrir();
    const o = opciones || {};
    const ext = ((r.name || "").match(/\.[^.]+$/) || [""])[0].toLowerCase();
    const escribible = { ".docx": "docx", ".odt": "odt", ".rtf": "rtf", ".html": "html", ".htm": "html", ".md": "md", ".txt": "txt" }[ext];
    E.pagina = Object.assign(paginaPorOmision(), r.pagina || {});
    E.nombre = escribible ? (r.name || "") : (r.name ? r.name.replace(/\.[^.]+$/, "") + ".docx" : "");
    E.ruta = escribible ? (r.path || "") : "";
    E.formato = escribible || "docx";
    E.origen = r.formato || "";
    E.confirmadoEncima = !escribible || o.nuevo || ext === ".txt" || ext === ".md" || ext === ".html" || ext === ".htm";
    E.avisos = r.avisos || [];
    caja().innerHTML = limpiar(r.html || "") || "<p><br></p>";
    E.sucio = !escribible && !o.nuevo && !!r.name;
    historialDesdeCero();
    aplicarPagina();
    pintarCabecera();
    guardarBorrador();
    zoomAjustado();
    caja().focus();
    ponerCursorEn(0);
    if (r.name) avisar("«" + r.name + "» abierto." + (E.avisos.length ? " Ojo: " + E.avisos.join("; ") + "." : "") +
      (!escribible ? " Se guarda como " + E.nombre + ", sin tocar el original." : ""));
  }
  function datosPagina() { return Object.assign({}, E.pagina); }
  async function guardar(como) {
    const api = bridge();
    const html = caja().innerHTML;
    const formato = E.formato, ext = EXT[formato];
    let nombre = (E.nombre || "documento").replace(/\.[^.]+$/, "") + ext;
    let ruta = !como && E.ruta && E.ruta.toLowerCase().endsWith(ext) ? E.ruta : "";
    // Sobre un Word o un OpenDocument ajeno: LOW guarda lo que maneja; lo demás se perdería
    if (ruta && !E.confirmadoEncima) {
      const r = await dialogo("¿Guardar encima de «" + E.nombre + "»?",
        "LOW guarda el texto, el formato, las listas, las tablas, las imágenes y la hoja. Si el original tiene encabezados o pies de página, " +
        "comentarios, notas al pie o cuadros de texto, en el archivo nuevo no van a estar." + (E.avisos.length ? " (" + E.avisos.join("; ") + ".)" : ""),
        [[null, "Cancelar"], ["como", "Guardar como…"], ["encima", "Guardar encima", true]]);
      if (!r) return false;
      if (r === "como") ruta = "";
      else E.confirmadoEncima = true;
    }
    if (!api || typeof api.documento_guardar !== "function") {
      // sin la app: se descarga como HTML
      const blob = new Blob(["<!DOCTYPE html><meta charset=utf-8>" + html], { type: "text/html" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombre.replace(/\.[^.]+$/, ".html"); a.click();
      return true;
    }
    let r;
    try { r = await api.documento_guardar(ruta, html, datosPagina(), nombre, formato); } catch (e) { avisar("No se pudo guardar: " + (e.message || e)); return false; }
    if (!r || r.cancel) return false;
    if (r.error) { avisar(r.error); return false; }
    E.ruta = r.path || ""; E.nombre = r.name || nombre; E.sucio = false; E.confirmadoEncima = true;
    pintarCabecera(); guardarBorrador();
    avisar("Guardado: " + (r.path || r.name) + ".");
    return true;
  }

  /* ── imprimir y PDF (la impresión de LOW: texto real) ────────────────── */
  function armarImpresion() {
    document.getElementById("docImprimir")?.remove();
    document.getElementById("docImprimirEstilo")?.remove();
    const p = E.pagina;
    const cont = el("div", "ed-imp");
    cont.id = "docImprimir";
    cont.setAttribute("aria-hidden", "true");
    cont.innerHTML = caja().innerHTML;
    const st = document.createElement("style");
    st.id = "docImprimirEstilo";
    st.textContent = `#docImprimir{display:none}
@page docHoja{size:${p.ancho}pt ${p.alto}pt;margin:${p.arriba}pt ${p.derecha}pt ${p.abajo}pt ${p.izquierda}pt}
@media print{html,body{margin:0!important;padding:0!important;background:#fff!important;overflow:visible!important;height:auto!important}
body>*:not(#docImprimir){display:none!important}
#docImprimir{display:block!important;page:docHoja;font-family:"${p.fuente}",Calibri,Carlito,Arial,sans-serif;font-size:${p.tamano}pt;color:#000}
#docImprimir hr.doc-salto{break-after:page;border:0;margin:0;height:0;visibility:hidden}}`;
    document.head.appendChild(st);
    document.body.appendChild(cont);
    return Promise.all([...cont.querySelectorAll("img")].map((im) => (im.decode ? im.decode().catch(() => {}) : null)));
  }
  function limpiarImpresion() {
    setTimeout(() => { document.getElementById("docImprimir")?.remove(); document.getElementById("docImprimirEstilo")?.remove(); }, 1500);
  }
  function opcionesPapel() {
    const p = E.pagina;
    return { ancho: Math.min(p.ancho, p.alto) / 72, alto: Math.max(p.ancho, p.alto) / 72, apaisada: p.ancho > p.alto };
  }
  async function imprimir() {
    const imp = global.LOW && global.LOW.pdf && global.LOW.pdf.imprimir;
    const api = bridge();
    const n = parseInt((E.panel.querySelector(".ed-estado-dato").textContent.match(/\d+/) || [1])[0], 10);
    const o = imp ? await imp.pedir({ n, actual: 0, w: E.pagina.ancho, h: E.pagina.alto, nombre: (E.nombre || "documento").replace(/\.[^.]+$/, "") }) : { sistema: true };
    if (!o) return;
    if (!o.sistema) Object.assign(o, o.papel === "auto" ? opcionesPapel() : {});
    await armarImpresion();
    const aPdf = imp && o.impresora === imp.PDF;
    avisar(o.sistema ? "" : aPdf ? "Guardando como PDF…" : "Imprimiendo en " + o.impresora + "…");
    let r = null;
    try { r = api && typeof api.pdf_imprimir === "function" ? await api.pdf_imprimir(o.sistema ? null : o) : null; } catch (e) { r = null; }
    if (r && r.ok) avisar(aPdf ? "Guardado: " + (r.name || "el PDF") : o.sistema ? "" : "Enviado a " + o.impresora + ".");
    else if (r && r.cancel) avisar("");
    else if (r && r.error) avisar("No se pudo imprimir: " + r.error);
    else window.print();
    limpiarImpresion();
  }
  async function exportarPdf() {
    const api = bridge();
    if (!api || typeof api.pdf_imprimir !== "function") { await armarImpresion(); window.print(); limpiarImpresion(); return; }
    await armarImpresion();
    const o = Object.assign({ recordar: false, impresora: ":pdf", papel: "auto", orientacion: "auto", copias: 1, color: "color", duplex: "no", paginas: "",
      nombre: (E.nombre || "documento").replace(/\.[^.]+$/, "") }, opcionesPapel());
    avisar("Guardando como PDF…");
    let r = null;
    try { r = await api.pdf_imprimir(o); } catch (e) { r = { error: e.message || String(e) }; }
    avisar(r && r.ok ? "PDF guardado: " + (r.path || r.name) + "." : r && r.cancel ? "" : "No se pudo guardar el PDF" + (r && r.error ? ": " + r.error : "."));
    limpiarImpresion();
  }

  /** Al editor de guion: los párrafos con su estilo (lo convierte formato-guion.js). */
  function alGuion() {
    const G = global.LOW && global.LOW.editorGuion;
    if (!G || !G.cargarLeido) return avisar("El editor de guion no está disponible.");
    const parrafos = [];
    for (const b of caja().querySelectorAll(BLOQUES)) {
      if (b.querySelector(BLOQUES)) continue;
      const al = b.style.textAlign;
      parrafos.push({ texto: (b.innerText || "").replace(/\u2003/g, "\t"), estilo: /^H\d$/.test(b.tagName) ? "Heading " + b.tagName[1] : "",
        alineado: al === "center" ? "centro" : al === "right" ? "der" : null });
    }
    G.cargarLeido({ formato: "documento", name: E.nombre || "documento", parrafos }, { modo: "guion" });
  }

  /* ── el teclado ──────────────────────────────────────────────────────── */
  function tecla(ev) {
    if (E.dialogo) { if (ev.key === "Escape") { ev.preventDefault(); E.dialogo(null); } return; }
    const k = ev.key.toLowerCase(), ctrl = ev.ctrlKey || ev.metaKey;
    const enTexto = caja() && caja().contains(ev.target);
    if (ctrl && !ev.altKey) {
      const accion = {
        s: () => guardar(!!ev.shiftKey), o: abrirArchivo, p: imprimir, n: nuevo,
        f: () => abrirBuscar(false), h: () => abrirBuscar(true),
      }[k];
      if (accion) { ev.preventDefault(); accion(); return; }
      if (k === "z" || k === "y") { ev.preventDefault(); (k === "y" || ev.shiftKey ? rehacer : deshacer)(); return; }
      if (!enTexto) return;
      const formato = { e: "justifyCenter", l: "justifyLeft", r: "justifyRight", j: "justifyFull", b: "bold", i: "italic", u: "underline" }[k];
      if (formato) { ev.preventDefault(); cmd(formato); pintarBarra(); return; }
      if (k === "k") { ev.preventDefault(); vinculo(); return; }
      if (k === "enter") { ev.preventDefault(); insertarBloque('<hr class="doc-salto"><p><br></p>'); return; }
      return;
    }
    if (!enTexto) { if (ev.key === "Escape" && E.buscar) cerrarBuscar(); return; }
    if (ev.key === "Tab") {
      ev.preventDefault();
      const r = rango();
      const enLista = r && (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).closest("li");
      if (enLista) cmd(ev.shiftKey ? "outdent" : "indent");
      else if (!ev.shiftKey) cmd("insertText", "\u2003");
    }
  }
  function captura(ev) {
    if (!E.panel || !E.panel.contains(ev.target)) return;
    if (ev.type === "keydown") tecla(ev);
    ev.stopPropagation();       // que no lleguen a los atajos de la mesa de dibujo
  }
  for (const t of ["keydown", "keyup", "keypress"]) global.addEventListener(t, captura, true);
  document.addEventListener("selectionchange", () => { if (E.panel && rango()) { guardarSeleccion(); pintarBarra(); } });

  function abrirBuscar(conReemplazo) {
    const b = E.panel.querySelector(".ed-buscar");
    b.hidden = false;
    b.querySelector(".ed-reemplazo").hidden = !conReemplazo;
    const r = rango();
    const inp = b.querySelector(".ed-que");
    if (r && !r.collapsed && r.toString().length < 80) inp.value = r.toString();
    E.buscar = true;
    inp.focus(); inp.select();
  }
  function cerrarBuscar() { E.panel.querySelector(".ed-buscar").hidden = true; E.buscar = false; enfocar(); }

  /* ── armar el panel ──────────────────────────────────────────────────── */
  function boton(txt, titulo, fn, cls) {
    const b = el("button", cls || "", txt);
    b.type = "button"; b.title = titulo;
    b.addEventListener("mousedown", (ev) => { if (!b.closest(".ed-head")) { ev.preventDefault(); guardarSeleccion(); } });
    b.addEventListener("click", (ev) => { ev.preventDefault(); fn(ev); });
    return b;
  }
  function selector(cls, titulo, opciones, fn) {
    const s = el("select", cls);
    s.title = titulo;
    for (const [v, t] of opciones) { const o = el("option", "", t); o.value = v; s.append(o); }
    s.addEventListener("mousedown", guardarSeleccion);
    s.addEventListener("change", () => fn(s.value));
    return s;
  }
  function color(titulo, cmdNombre, inicial, letra) {
    const l = el("label", "ed-color");
    l.title = titulo;
    const i = el("input"); i.type = "color"; i.value = inicial;
    l.append(el("span", "", letra), i);
    l.addEventListener("mousedown", guardarSeleccion);
    i.addEventListener("input", () => { l.style.setProperty("--ed-c", i.value); });
    i.addEventListener("change", () => cmd(cmdNombre, i.value));
    l.style.setProperty("--ed-c", inicial);
    return l;
  }
  function armar() {
    const P = el("section", "ed-panel");
    P.id = "dzEditorDoc";
    P.setAttribute("role", "dialog");
    P.setAttribute("aria-label", "Editor de documentos");
    const cab = el("header", "ed-head");
    cab.append(el("strong", "", "Documento"), el("span", "ed-archivo"), el("span", "ed-flex"),
      boton("Nuevo", "Un documento en blanco — Ctrl+N", nuevo),
      boton("Abrir…", "Abrir Word (.docx, .doc), OpenDocument, RTF, HTML, Markdown o texto — Ctrl+O", abrirArchivo),
      boton("Guardar", "Guardar — Ctrl+S", () => guardar(false)),
      boton("Guardar como…", "Guardar con otro nombre o en otro formato — Ctrl+Shift+S", () => guardar(true)),
      selector("ed-formato", "El formato del archivo al guardar", FORMATOS, (v) => { E.formato = v; guardarBorrador(); avisar("Se va a guardar como " + FORMATOS.find((f) => f[0] === v)[1] + "."); }),
      boton("Exportar PDF", "Guardar como PDF, con el texto real (se puede buscar y copiar)", exportarPdf),
      boton("Imprimir", "Imprimir con lo de la última vez — Ctrl+P", imprimir),
      boton("Al editor de guion", "Pasa el texto al editor de guion, que lo convierte a formato de cine", alGuion),
      boton("×", "Cerrar (el borrador queda guardado en este equipo)", cerrar, "ed-cerrar"));

    const barra = el("div", "ed-barra");
    const grupo = (...hijos) => { const g = el("span", "ed-grupo"); g.append(...hijos); return g; };
    const fuente = selector("ed-fuente", "Fuente", FUENTES.map((f) => [f, f]), (v) => cmd("fontName", v));
    for (const o of fuente.options) o.style.fontFamily = o.value;
    const tamano = el("input", "ed-tamano");
    tamano.title = "Tamaño (puntos)"; tamano.setAttribute("list", "edTamanos"); tamano.inputMode = "decimal";
    const lista = el("datalist"); lista.id = "edTamanos";
    for (const t of TAMANOS) { const o = el("option"); o.value = String(t); lista.append(o); }
    tamano.addEventListener("mousedown", guardarSeleccion);
    tamano.addEventListener("change", () => ponerTamano(tamano.value));
    tamano.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); ponerTamano(tamano.value); } });
    const estado = (txt, titulo, c, cls) => { const b = boton(txt, titulo, () => { cmd(c); pintarBarra(); }, cls); b.dataset.estado = c; return b; };
    barra.append(
      grupo(boton("↶", "Deshacer — Ctrl+Z", () => cmd("undo")), boton("↷", "Rehacer — Ctrl+Y", () => cmd("redo"))),
      grupo(selector("ed-estilo", "Estilo del párrafo", ESTILOS, ponerEstilo)),
      grupo(fuente, tamano, lista),
      grupo(estado("N", "Negrita — Ctrl+B", "bold", "ed-b"), estado("K", "Cursiva — Ctrl+I", "italic", "ed-i"),
        estado("S", "Subrayado — Ctrl+U", "underline", "ed-u"), estado("abc", "Tachado", "strikeThrough", "ed-s"),
        estado("x²", "Superíndice", "superscript"), estado("x₂", "Subíndice", "subscript")),
      grupo(color("Color del texto", "foreColor", "#c00000", "A"), color("Resaltado", "hiliteColor", "#ffff00", "▍")),
      grupo(estado("⯇", "Alinear a la izquierda — Ctrl+L", "justifyLeft"), estado("≡", "Centrar — Ctrl+E", "justifyCenter"),
        estado("⯈", "Alinear a la derecha — Ctrl+R", "justifyRight"), estado("☰", "Justificar — Ctrl+J", "justifyFull")),
      grupo(estado("•", "Lista con viñetas", "insertUnorderedList"), estado("1.", "Lista numerada", "insertOrderedList"),
        boton("⇤", "Menos sangría — Shift+Tab en una lista", () => sangria(false)), boton("⇥", "Más sangría — Tab en una lista", () => sangria(true)),
        selector("ed-linea", "Interlineado", [["", "Interlineado"], ["1", "Sencillo"], ["1.15", "1,15"], ["1.5", "1,5"], ["2", "Doble"]], (v) => { interlineado(v); E.panel.querySelector(".ed-linea").value = ""; })),
      grupo(boton("Tabla", "Insertar una tabla", async () => { const t = await preguntarTabla(); if (t) { volverSeleccion(); insertarTabla(t[0], t[1]); } }),
        boton("Imagen", "Insertar una imagen del equipo", insertarImagen),
        boton("Vínculo", "Vínculo — Ctrl+K", vinculo),
        boton("Salto", "Salto de página — Ctrl+Enter", () => insertarBloque('<hr class="doc-salto"><p><br></p>')),
        boton("Limpiar", "Quitar el formato de lo seleccionado", () => { cmd("removeFormat"); cmd("unlink"); })),
      grupo(boton("Buscar", "Buscar — Ctrl+F · Reemplazar — Ctrl+H", () => abrirBuscar(true))));

    const barra2 = el("div", "ed-barra ed-barra2");
    const tablaOps = el("span", "ed-grupo ed-tabla-ops");
    tablaOps.hidden = true;
    tablaOps.append(el("span", "ed-etq", "Tabla:"),
      boton("+ fila", "Agregar una fila abajo", () => editarTabla("fila+")), boton("+ fila arriba", "Agregar una fila arriba", () => editarTabla("fila-arriba")),
      boton("+ columna", "Agregar una columna a la derecha", () => editarTabla("col+")),
      boton("− fila", "Quitar esta fila", () => editarTabla("fila-")), boton("− columna", "Quitar esta columna", () => editarTabla("col-")),
      boton("Quitar tabla", "Quitar la tabla entera", () => editarTabla("quitar")));
    const imgOps = el("span", "ed-grupo ed-img-ops");
    imgOps.hidden = true;
    imgOps.append(el("span", "ed-etq", "Imagen:"), ...[25, 50, 75, 100].map((p) => boton(p + "%", "Ancho: " + p + "% del renglón", () => E.imagen && tamanoImagen(E.imagen, p))),
      boton("Quitar", "Quitar la imagen", () => E.imagen && reemplazar([E.imagen], "")));
    barra2.append(
      grupo(el("span", "ed-etq", "Hoja"),
        selector("ed-papel", "Papel", [["", "Papel…"], ...Object.keys(PAPELES).map((k) => [k, k])], (v) => {
          if (!PAPELES[v]) return; const [w, h] = PAPELES[v]; const ap = E.pagina.ancho > E.pagina.alto;
          E.pagina.ancho = ap ? h : w; E.pagina.alto = ap ? w : h; aplicarPagina(); cambio(); }),
        selector("ed-orient", "Orientación", [["vertical", "Vertical"], ["horizontal", "Horizontal"]], (v) => {
          const { ancho, alto } = E.pagina; if ((v === "horizontal") !== (ancho > alto)) { E.pagina.ancho = alto; E.pagina.alto = ancho; } aplicarPagina(); cambio(); }),
        selector("ed-margenes", "Márgenes", [["", "Márgenes…"], ...Object.entries(MARGENES).map(([k, m]) => [k, m[4]])], (v) => {
          const m = MARGENES[v]; if (!m) return; [E.pagina.arriba, E.pagina.derecha, E.pagina.abajo, E.pagina.izquierda] = m; aplicarPagina(); cambio(); }),
        selector("ed-zoom", "Zoom", [["0.5", "50%"], ["0.75", "75%"], ["0.9", "90%"], ["1", "100%"], ["1.25", "125%"], ["1.5", "150%"], ["2", "200%"]],
          (v) => { E.zoom = +v; ajustarZoom(); })),
      tablaOps, imgOps);

    const buscarBar = el("div", "ed-buscar");
    buscarBar.hidden = true;
    const que = el("input", "ed-campo ed-que"); que.placeholder = "Buscar";
    const por = el("input", "ed-campo ed-por"); por.placeholder = "Reemplazar por";
    que.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); buscar(que.value); } else if (ev.key === "Escape") cerrarBuscar(); });
    por.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); reemplazarUno(que.value, por.value); } else if (ev.key === "Escape") cerrarBuscar(); });
    const reemplazo = el("span", "ed-reemplazo");
    reemplazo.append(por, boton("Reemplazar", "Reemplazar y buscar el siguiente", () => reemplazarUno(que.value, por.value)),
      boton("Reemplazar todo", "Reemplazar todas las veces que aparece", () => reemplazarTodo(que.value, por.value)));
    buscarBar.append(que, boton("Siguiente", "Buscar el siguiente — Enter", () => buscar(que.value)), reemplazo, boton("×", "Cerrar — Escape", cerrarBuscar));

    const scroll = el("div", "ed-scroll");
    const h = el("div", "ed-hoja");
    const texto = el("div", "ed-texto");
    texto.contentEditable = "true";
    texto.spellcheck = true;
    texto.lang = "es";
    texto.setAttribute("role", "textbox");
    texto.setAttribute("aria-multiline", "true");
    texto.setAttribute("aria-label", "El documento");
    texto.addEventListener("input", () => cambio());
    texto.addEventListener("beforeinput", (ev) => {
      if (ev.inputType === "historyUndo" || ev.inputType === "historyRedo") { ev.preventDefault(); (ev.inputType === "historyUndo" ? deshacer : rehacer)(); }
    });
    texto.addEventListener("paste", alPegar);
    texto.addEventListener("drop", alSoltar);
    texto.addEventListener("click", (ev) => {
      const img = ev.target.closest && ev.target.closest("img");
      E.imagen = img || null;
      for (const x of texto.querySelectorAll("img.ed-elegida")) x.classList.remove("ed-elegida");
      if (img) img.classList.add("ed-elegida");
      E.panel.querySelector(".ed-img-ops").hidden = !img;
      const a = ev.target.closest && ev.target.closest("a[href]");
      if (a && !(ev.ctrlKey || ev.metaKey)) avisar("Ctrl+clic abre el vínculo: " + a.href);
      if (a && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); const api = bridge(); if (api && api.documento_vinculo) api.documento_vinculo(a.href); else global.open(a.href, "_blank", "noopener"); }
    });
    h.append(texto);
    scroll.append(h);
    const pie = el("footer", "ed-estado");
    pie.append(el("span", "ed-estado-dato"), el("span", "ed-flex"), el("span", "ed-aviso"));
    P.append(cab, barra, barra2, buscarBar, scroll, pie);
    return P;
  }
  function alPegar(ev) {
    const dt = ev.clipboardData;
    if (!dt) return;
    const img = [...(dt.files || [])].find((f) => /^image\//.test(f.type));
    if (img) { ev.preventDefault(); const l = new FileReader(); l.onload = () => ponerImagen(String(l.result)); l.readAsDataURL(img); return; }
    const html = dt.getData("text/html");
    if (html) { ev.preventDefault(); cmd("insertHTML", limpiar(html.replace(/<!--[\s\S]*?-->/g, ""))); }
  }
  function alSoltar(ev) {
    const f = ev.dataTransfer && [...(ev.dataTransfer.files || [])].find((x) => /^image\//.test(x.type));
    if (!f) return;
    ev.preventDefault();
    const l = new FileReader(); l.onload = () => ponerImagen(String(l.result)); l.readAsDataURL(f);
  }

  function abrir() {
    if (!E.panel) {
      if (E.pagina == null) cargarBorrador();
      E.panel = armar();
      document.body.appendChild(E.panel);
      caja().innerHTML = E.html || "<p><br></p>";
      document.execCommand("defaultParagraphSeparator", false, "p");
      historialDesdeCero();
      aplicarPagina();
      pintarCabecera();
      requestAnimationFrame(zoomAjustado);
    }
    return E.panel;
  }
  function cerrar() {
    if (!E.panel) return;
    if (E.dialogo) E.dialogo(null);
    E.html = caja().innerHTML;
    guardarBorrador();
    E.panel.remove();
    E.panel = null;
  }

  /* ── la entrada de menú y Archivo → Abrir, sin tocar app.js ─────────── */
  for (const t of ["mousedown", "click"]) document.addEventListener(t, (ev) => {
    const item = ev.target.closest && ev.target.closest('[data-act="editor-documento"]');
    if (item) abrir();
  }, true);
  /** Archivo → Abrir documento con un Word (main.py lo manda en `documento`). */
  function abrirSiEsDocumento(r) {
    if (!r || !r.documento) return false;
    cargar(r.documento);
    return true;
  }
  function engancharAbrir() {
    const pdf = (global.LOW = global.LOW || {}).pdf = global.LOW.pdf || {};
    const antes = pdf.abrirSiEsPdf;
    if (antes && antes.__documento) return;
    pdf.abrirSiEsPdf = Object.assign((r) => abrirSiEsDocumento(r) || (typeof antes === "function" ? antes(r) : false), { __documento: true, __guion: antes && antes.__guion });
  }
  engancharAbrir();
  if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", engancharAbrir);

  global.LOW = global.LOW || {};
  global.LOW.editorDocumento = { abrir, cerrar, cargar, guardar, abrirArchivo, exportarPdf, imprimir, nuevo, limpiar, estado: E,
    html: () => (caja() ? caja().innerHTML : E.html), _cmd: cmd, _editarTabla: editarTabla, _insertarTabla: insertarTabla,
    _ponerEstilo: ponerEstilo, _ponerTamano: ponerTamano, _buscar: buscar, _reemplazarTodo: reemplazarTodo, _sangria: sangria,
    _interlineado: interlineado, _armarImpresion: armarImpresion };
})(typeof window !== "undefined" ? window : globalThis);
