/* ══════════════════════════════════════════════════════════════════════════
   EL EDITOR DE GUIONES DE LOW (la ventana)

   Pedido (dic-2026): escribir el guion adentro de LOW, con el formato
   profesional de cine, y pasarlo al storyboard sin volver a cargar nada.

   Ventana → «Editor de guion…» (o el paso Guion de la planilla de producción):
     · cada párrafo es un elemento del guion (encabezado, acción, personaje,
       paréntesis, diálogo, transición, toma, general) con sus márgenes de
       industria, en Courier 12 sobre una hoja Carta o A4;
     · Enter pasa al elemento que sigue (Personaje → Diálogo → Acción…), Tab
       cambia el tipo o abre un paréntesis, Shift+Enter es un renglón nuevo
       en el mismo párrafo, Ctrl+1…8 elige el tipo;
     · sugerencias mientras se escribe: personajes, INT./EXT., lugares ya
       usados, DÍA/NOCHE y transiciones (↑↓ para elegir, Enter o Tab);
     · paginación en vivo: dónde empieza cada página, y la vista «Páginas»
       con lo que sale impreso: números de página, (MORE)/(CONT'D) y números
       de escena si se piden;
     · las escenas al costado, con su largo en octavos: un clic lleva a la
       escena; arrastrarlas (o ↑↓) las reordena;
     · abre y guarda Fountain (.fountain) y FDX (.fdx); exporta el PDF;
     · «Al storyboard» le pasa el guion a «Del guion al storyboard»
       (panels/guion-panel.js), que arma el guion técnico.

   El formato y la paginación están en guion/formato-guion.js (probados en
   Node). El borrador se guarda solo en este equipo mientras se escribe.

   @module guion/editor-guion
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const F = () => global.LOW.guion.formato;
  const bridge = () => (global.pywebview && global.pywebview.api) || null;
  const el = (tag, cls, texto) => { const n = document.createElement(tag); if (cls) n.className = cls; if (texto != null) n.textContent = texto; return n; };
  const boton = (texto, titulo, fn, cls = "") => { const b = el("button", cls, texto); b.type = "button"; if (titulo) b.title = titulo; b.onclick = fn; return b; };
  const CLAVE = "low.editorGuion.v1";
  const MARCADOR = { escena: "INT. LUGAR - DÍA", accion: "Acción", personaje: "PERSONAJE", parentesis: "acotación", dialogo: "Diálogo",
    transicion: "CORTE A:", toma: "TOMA", general: "Texto general" };

  const E = {
    panel: null, g: null, opciones: { papel: "carta", numerarEscenas: false }, ruta: "", nombre: "", formato: "fountain",
    sucio: false, vista: "escribir", portada: false, deshacer: [], rehacer: [], ultimaTecla: 0, ultimoElem: -1,
    sug: null, pag: null, aviso: "", reloj: 0, guardado: 0,
  };

  /* ── el borrador (en este equipo) ─────────────────────────────────────── */

  function cargarBorrador() {
    try {
      const d = JSON.parse(global.localStorage.getItem(CLAVE) || "null");
      if (d && d.g) {
        E.g = F().normalizar(d.g);
        Object.assign(E.opciones, d.opciones || {});
        E.ruta = d.ruta || ""; E.nombre = d.nombre || ""; E.formato = d.formato === "fdx" ? "fdx" : "fountain"; E.sucio = !!d.sucio;
        return;
      }
    } catch (_) { /* un borrador roto no impide abrir */ }
    E.g = F().nuevo();
  }
  function guardarBorrador() {
    clearTimeout(E.guardado);
    E.guardado = setTimeout(() => {
      try { global.localStorage.setItem(CLAVE, JSON.stringify({ g: E.g, opciones: E.opciones, ruta: E.ruta, nombre: E.nombre, formato: E.formato, sucio: E.sucio })); }
      catch (_) { /* sin lugar: el archivo es lo que vale */ }
    }, 400);
  }

  /* ── el texto y el cursor ─────────────────────────────────────────────── */

  const caja = () => E.panel && E.panel.querySelector(".eg-texto");
  const parrafos = () => [...caja().children];
  /** El párrafo donde está el cursor y el desplazamiento dentro de su texto. */
  function cursor() {
    const sel = global.getSelection();
    const c = caja();
    if (!sel || !sel.rangeCount || !c || !c.contains(sel.anchorNode)) return null;
    let n = sel.anchorNode;
    while (n && n.parentNode !== c) n = n.parentNode;
    if (!n || n.nodeType !== 1) return null;
    const r = document.createRange();
    r.selectNodeContents(n);
    try { r.setEnd(sel.anchorNode, sel.anchorOffset); } catch (_) { return { p: n, i: parrafos().indexOf(n), off: 0 }; }
    // el carácter invisible del renglón nuevo (Shift+Enter) no cuenta
    return { p: n, i: parrafos().indexOf(n), off: r.toString().replace(/\u200b/g, "").length, colapsado: sel.isCollapsed };
  }
  function ponerCursor(i, off) {
    const p = parrafos()[Math.max(0, Math.min(i, parrafos().length - 1))];
    if (!p) return;
    p.normalize();
    const sel = global.getSelection(), r = document.createRange();
    let resto = Math.max(0, off == null ? p.textContent.length : off);
    const textos = [];
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) textos.push(t);
    if (!textos.length) { r.setStart(p, 0); }
    else {
      let puesto = false;
      for (const t of textos) { if (resto <= t.length) { r.setStart(t, resto); puesto = true; break; } resto -= t.length; }
      if (!puesto) r.setStart(textos[textos.length - 1], textos[textos.length - 1].length);
    }
    r.collapse(true);
    sel.removeAllRanges(); sel.addRange(r);
    if (typeof p.scrollIntoView === "function") {
      const b = p.getBoundingClientRect(), s = E.panel.querySelector(".eg-scroll").getBoundingClientRect();
      if (b.top < s.top + 20 || b.bottom > s.bottom - 20) p.scrollIntoView({ block: "center" });
    }
  }

  /** El modelo desde la página (después de que el navegador cambió algo). */
  function leerPagina() {
    const c = caja();
    // lo que el navegador deja suelto (texto al lado de un párrafo, un <div>, un <br>) vuelve a ser párrafo
    for (const n of [...c.childNodes]) {
      if (n.nodeType === 1 && n.classList.contains("eg-el")) continue;
      if (n.nodeType === 3 && !n.textContent.length) { n.remove(); continue; }
      if (n.nodeType === 1 && n.tagName === "BR") { n.remove(); continue; }
      const previo = n.previousSibling && n.previousSibling.dataset ? n.previousSibling.dataset.tipo : "accion";
      const p = parrafo({ tipo: previo || "accion", texto: n.nodeType === 3 ? "" : textoDe(n) });
      c.replaceChild(p, n);
      if (n.nodeType === 3) p.appendChild(n);     // el mismo nodo: el cursor sigue donde estaba
    }
    for (const p of parrafos()) {
      if ([...p.childNodes].some((x) => x.nodeType !== 3)) {
        const texto = textoDe(p);
        p.textContent = texto;
      }
    }
    const antes = E.g.elementos;
    E.g.elementos = parrafos().map((p, i) => {
      const e = { tipo: p.dataset.tipo, texto: p.textContent.replace(/\u00a0/g, " ").replace(/\u200b/g, "") };
      const viejo = antes[i];
      if (e.tipo === "escena" && viejo && viejo.tipo === "escena" && viejo.numero) e.numero = viejo.numero;
      return e;
    });
    if (!E.g.elementos.length) { E.g.elementos = [{ tipo: "escena", texto: "" }]; c.append(parrafo(E.g.elementos[0])); }
  }
  /** El texto de un párrafo con <br>/<div> adentro (lo que pega o arma el navegador). */
  function textoDe(n) {
    let out = "";
    for (const x of n.childNodes) {
      if (x.nodeType === 3) out += x.textContent;
      else if (x.tagName === "BR") out += "\n";
      else { const t = textoDe(x); out += (x.tagName === "DIV" || x.tagName === "P") && out && !out.endsWith("\n") ? "\n" + t : t; }
    }
    return out;
  }
  function parrafo(e) {
    const p = el("p", "eg-el");
    p.dataset.tipo = e.tipo;
    p.dataset.ph = MARCADOR[e.tipo] || "";
    p.textContent = e.texto || "";
    return p;
  }
  /** La página desde el modelo, entera (al abrir, deshacer, reordenar…). */
  function pintarTexto() {
    const c = caja();
    if (!c) return;
    c.replaceChildren(...E.g.elementos.map(parrafo));
    decorar();
  }

  /* ── deshacer (propio: el del navegador no sobrevive a los cambios de tipo) ── */

  const foto = () => { const c = E.panel && cursor(); return { elementos: JSON.parse(JSON.stringify(E.g.elementos)), i: c ? c.i : 0, off: c ? c.off : 0 }; };
  function recordar() {
    E.deshacer.push(foto());
    if (E.deshacer.length > 200) E.deshacer.shift();
    E.rehacer = [];
  }
  function volver(desde, hacia) {
    const f = desde.pop();
    if (!f) return;
    hacia.push(foto());
    E.g.elementos = f.elementos;
    pintarTexto();
    ponerCursor(f.i, f.off);
    cambio(false);
  }

  /* ── los cambios ──────────────────────────────────────────────────────── */

  /** Después de cualquier cambio: sucio, borrador y decoración (con un respiro). */
  function cambio(leer = true) {
    if (leer) leerPagina();
    E.sucio = true;
    guardarBorrador();
    pintarCabecera();
    clearTimeout(E.reloj);
    E.reloj = setTimeout(decorar, 90);
  }
  function cambiarTipo(i, tipo, off) {
    const p = parrafos()[i];
    if (!p || p.dataset.tipo === tipo) return;
    recordar();
    p.dataset.tipo = tipo; p.dataset.ph = MARCADOR[tipo] || "";
    if (tipo === "parentesis") p.textContent = F().elemento({ tipo, texto: p.textContent }).texto;
    leerPagina();
    ponerCursor(i, off == null ? p.textContent.length : Math.min(off, p.textContent.length));
    cambio(false);
    sugerencias();
  }
  /** Un elemento nuevo después del `i`, con `texto`; el cursor al principio. */
  function insertar(i, tipo, texto = "") {
    const p = parrafo({ tipo, texto });
    const ref = parrafos()[i];
    if (ref) ref.after(p); else caja().append(p);
    leerPagina();
    ponerCursor(i + 1, 0);
    cambio(false);
  }

  const textoReal = (p) => p.textContent.replace(/\u200b/g, "");
  function enter(c, shift) {
    const tipo = c.p.dataset.tipo, texto = textoReal(c.p);
    if (shift && (tipo === "accion" || tipo === "dialogo" || tipo === "general")) {
      // otro renglón en el mismo párrafo; al final va un carácter invisible
      // para que el renglón nuevo exista (el modelo no lo guarda)
      recordar();
      const fin = c.off >= texto.length;
      c.p.textContent = texto.slice(0, c.off) + "\n" + texto.slice(c.off) + (fin ? "\u200b" : "");
      leerPagina();
      ponerCursor(c.i, c.off + 1);
      cambio(false);
      return;
    }
    if (!texto.trim()) return cambiarTipo(c.i, F().tipoVacioEnter(tipo), 0);
    recordar();
    if (c.off === 0) {                        // al principio: un elemento vacío del mismo tipo arriba
      const p = parrafo({ tipo, texto: "" });
      c.p.before(p);
      leerPagina(); ponerCursor(c.i, 0); cambio(false);
      return;
    }
    const antes = texto.slice(0, c.off).replace(/\s+$/, ""), despues = texto.slice(c.off).replace(/^\s+/, "");
    c.p.textContent = antes;
    insertar(c.i, despues ? tipo : F().siguienteTipo(tipo), despues);
  }

  function tab(c, shift) {
    const tipo = c.p.dataset.tipo, texto = textoReal(c.p);
    const crea = !shift && texto.trim() && c.off >= texto.length ? (tipo === "parentesis" ? "dialogo" : F().tabCrea(tipo)) : null;
    if (crea) { recordar(); insertar(c.i, crea); return; }
    cambiarTipo(c.i, F().tipoTab(tipo, shift), c.off);
  }
  /** Backspace al principio: junta con el anterior (o borra el vacío). */
  function borrarAtras(c) {
    if (c.i === 0) return false;
    const prev = parrafos()[c.i - 1];
    recordar();
    const largo = prev.textContent.length;
    if (!c.p.textContent.length) { c.p.remove(); leerPagina(); ponerCursor(c.i - 1); cambio(false); return true; }
    prev.textContent = prev.textContent + c.p.textContent;
    c.p.remove();
    leerPagina(); ponerCursor(c.i - 1, largo); cambio(false);
    return true;
  }
  function borrarAdelante(c) {
    const sig = parrafos()[c.i + 1];
    if (!sig) return false;
    recordar();
    const off = c.p.textContent.length;
    c.p.textContent = c.p.textContent + sig.textContent;
    sig.remove();
    leerPagina(); ponerCursor(c.i, off); cambio(false);
    return true;
  }

  /* ── el teclado ───────────────────────────────────────────────────────── */

  const TIPOS_ATAJO = ["escena", "accion", "personaje", "parentesis", "dialogo", "transicion", "toma", "general"];

  function tecla(ev) {
    if (E.pregunta) { if (ev.key === "Escape") { ev.preventDefault(); E.pregunta(null); } return; }   // mientras pregunta, sólo sus botones
    const enTexto = caja() && caja().contains(ev.target);
    const k = ev.key, ctrl = ev.ctrlKey || ev.metaKey;
    if (ctrl && !ev.altKey) {
      const kl = k.toLowerCase();
      if (kl === "s") { ev.preventDefault(); guardar(!!ev.shiftKey); return; }
      if (kl === "o") { ev.preventDefault(); abrirArchivo(); return; }
      if (!enTexto) return;
      if (kl === "z" && !ev.shiftKey) { ev.preventDefault(); volver(E.deshacer, E.rehacer); return; }
      if (kl === "y" || (kl === "z" && ev.shiftKey)) { ev.preventDefault(); volver(E.rehacer, E.deshacer); return; }
      if (/^[1-8]$/.test(k)) { ev.preventDefault(); const c = cursor(); if (c) cambiarTipo(c.i, TIPOS_ATAJO[+k - 1], c.off); return; }
      if (kl === "b" || kl === "i" || kl === "u") { ev.preventDefault(); return; }   // sin negritas sueltas: el formato lo pone el tipo
      return;
    }
    if (!enTexto) { if (k === "Escape") cerrarSugerencias(); return; }
    const S = E.sug;
    if (S && S.lista.length) {
      if (k === "ArrowDown" || k === "ArrowUp") { ev.preventDefault(); S.idx = (S.idx + (k === "ArrowDown" ? 1 : -1) + S.lista.length) % S.lista.length; pintarSugerencias(); return; }
      if (k === "Escape") { ev.preventDefault(); cerrarSugerencias(); return; }
      if ((k === "Enter" || k === "Tab") && !ev.shiftKey && S.idx >= 0) {
        ev.preventDefault();
        const sigue = k === "Enter" && (S.tipo === "personaje" || S.tipo === "transicion");
        aceptar(S.lista[S.idx]);
        if (sigue) { const c = cursor(); if (c) enter(c, false); }
        return;
      }
    }
    const c = cursor();
    if (!c) return;
    if (k === "Enter") { ev.preventDefault(); cerrarSugerencias(); enter(c, ev.shiftKey); return; }
    if (k === "Tab") { ev.preventDefault(); cerrarSugerencias(); tab(c, ev.shiftKey); return; }
    if (k === "Backspace" && c.colapsado && c.off === 0) { if (borrarAtras(c)) ev.preventDefault(); return; }
    if (k === "Delete" && c.colapsado && c.off >= textoReal(c.p).length) { if (borrarAdelante(c)) ev.preventDefault(); return; }
  }
  /** Una tanda de tipeo (o de borrado) es un paso de deshacer. */
  function antesDeEscribir(ev) {
    if (ev.inputType === "historyUndo" || ev.inputType === "historyRedo") {
      ev.preventDefault();
      return volver(ev.inputType === "historyUndo" ? E.deshacer : E.rehacer, ev.inputType === "historyUndo" ? E.rehacer : E.deshacer);
    }
    if (/^format/.test(ev.inputType || "")) { ev.preventDefault(); return; }   // sin negritas sueltas
    const c = cursor();
    const ahora = Date.now();
    if (!c || ahora - E.ultimaTecla > 900 || E.ultimoElem !== c.i || !c.colapsado || /^(insertFromPaste|deleteByCut|insertReplacementText)/.test(ev.inputType || "")) recordar();
    E.ultimaTecla = ahora; E.ultimoElem = c ? c.i : -1;
  }

  function alEscribir() {
    leerPagina();
    const c = cursor();
    if (c) {
      const nuevo = F().tipoPorTexto(c.p.dataset.tipo, c.p.textContent);
      if (nuevo) { c.p.dataset.tipo = nuevo; c.p.dataset.ph = MARCADOR[nuevo]; leerPagina(); ponerCursor(c.i, c.off); }
    }
    cambio(false);
    sugerencias();
  }
  function alPegar(ev) {
    ev.preventDefault();
    const t = (ev.clipboardData && ev.clipboardData.getData("text/plain") || "").replace(/\r\n?/g, "\n");
    if (!t) return;
    const c = cursor();
    if (!c) return;
    recordar();
    const sel = global.getSelection();
    if (sel && !sel.isCollapsed) { sel.deleteFromDocument(); leerPagina(); }
    const c2 = cursor() || c;
    const texto = c2.p.textContent;
    if (!/\n\s*\n/.test(t)) {                  // un pedazo de texto: adentro del párrafo
      const limpio = c2.p.dataset.tipo === "accion" || c2.p.dataset.tipo === "dialogo" || c2.p.dataset.tipo === "general" ? t : t.replace(/\s*\n\s*/g, " ");
      c2.p.textContent = texto.slice(0, c2.off) + limpio + texto.slice(c2.off);
      leerPagina(); ponerCursor(c2.i, c2.off + limpio.length); cambio(false);
      return;
    }
    // un guion: se lee como Fountain y entra como elementos
    const nuevos = F().deFountain(t).elementos;
    const antes = texto.slice(0, c2.off), despues = texto.slice(c2.off);
    const lista = E.g.elementos.slice();
    const actual = { tipo: c2.p.dataset.tipo, texto: antes };
    const resto = despues.trim() ? [{ tipo: c2.p.dataset.tipo, texto: despues }] : [];
    lista.splice(c2.i, 1, ...(antes.trim() ? [actual] : []), ...nuevos, ...resto);
    E.g.elementos = lista;
    pintarTexto();
    ponerCursor(c2.i + (antes.trim() ? 1 : 0) + nuevos.length - 1);
    cambio(false);
  }

  /* ── las sugerencias ──────────────────────────────────────────────────── */

  function sugerencias() {
    const c = cursor();
    if (!c || !c.colapsado || c.off < textoReal(c.p).length) return cerrarSugerencias();
    const tipo = c.p.dataset.tipo;
    if (tipo !== "personaje" && tipo !== "escena" && tipo !== "transicion") return cerrarSugerencias();
    const lista = F().sugerir(E.g, tipo, c.p.textContent, c.i);
    if (!lista.length) return cerrarSugerencias();
    E.sug = { lista, idx: 0, tipo, i: c.i };
    pintarSugerencias();
  }
  function pintarSugerencias() {
    let caja2 = E.panel.querySelector(".eg-sug");
    const S = E.sug;
    if (!S) { if (caja2) caja2.hidden = true; return; }
    if (!caja2) { caja2 = el("ul", "eg-sug"); caja2.setAttribute("role", "listbox"); E.panel.append(caja2); }
    caja2.replaceChildren(...S.lista.map((t, k) => {
      const li = el("li", k === S.idx ? "eg-sug-sel" : "", t.trim());
      li.setAttribute("role", "option");
      li.onmousedown = (ev) => { ev.preventDefault(); aceptar(t); };
      return li;
    }));
    caja2.hidden = false;
    const p = parrafos()[S.i];
    if (!p) return;
    const b = p.getBoundingClientRect(), base = E.panel.getBoundingClientRect();
    const izq = b.left - base.left + parseFloat(getComputedStyle(p).paddingLeft || 0);
    caja2.style.left = Math.max(8, Math.min(base.width - 260, izq)) + "px";
    caja2.style.top = (b.bottom - base.top + 2) + "px";
  }
  function cerrarSugerencias() { E.sug = null; const n = E.panel && E.panel.querySelector(".eg-sug"); if (n) n.hidden = true; }
  function aceptar(t) {
    const S = E.sug;
    if (!S) return;
    const p = parrafos()[S.i];
    cerrarSugerencias();
    if (!p) return;
    recordar();
    p.textContent = t;
    leerPagina();
    ponerCursor(S.i);
    cambio(false);
    if (S.tipo === "escena" && / $/.test(t)) sugerencias();      // «INT. » → los lugares; «… - » → el momento
  }

  /* ── la decoración: saltos de página, escenas, estado ─────────────────── */

  function decorar() {
    if (!E.panel) return;
    E.pag = F().paginar(E.g, E.opciones);
    const P = E.pag, ps = parrafos();
    // los blancos de industria (sin blanco dentro de un bloque de diálogo) y dónde empieza cada página
    const primeros = new Map();              // elemento → página donde empieza, si es el primero de la página
    const cruza = new Map();
    P.paginas.forEach((pg) => {
      const r0 = pg.renglones.find((r) => r.elemento >= 0 && r.tipo !== "contd");
      if (r0 && pg.numero > 1) {
        if (P.paginaDe[r0.elemento] !== pg.numero) cruza.set(r0.elemento, pg.numero);
        else primeros.set(r0.elemento, pg.numero);
      }
    });
    ps.forEach((p, i) => {
      const e = E.g.elementos[i], previo = E.g.elementos[i - 1];
      const pegado = !previo || ((e.tipo === "dialogo" || e.tipo === "parentesis") && previo && (previo.tipo === "personaje" || previo.tipo === "parentesis" || previo.tipo === "dialogo"));
      p.classList.toggle("eg-pegado", !!pegado);
      if (primeros.has(i)) p.dataset.salto = primeros.get(i) + "."; else delete p.dataset.salto;
      if (cruza.has(i)) p.dataset.cruza = "Sigue en la página " + cruza.get(i) + (e.tipo === "personaje" || e.tipo === "dialogo" || e.tipo === "parentesis" ? " — (MORE) / (CONT'D)" : "");
      else delete p.dataset.cruza;
      if (e.tipo === "escena" && P.escenas.find((x) => x.elemento === i && x.numero)) p.dataset.num = P.escenas.find((x) => x.elemento === i).numero;
      else delete p.dataset.num;
    });
    pintarEscenas();
    if (E.vista === "paginas") pintarPaginas();
    pintarEstado();
  }

  function pintarEscenas() {
    const lista = E.panel.querySelector(".eg-lista");
    if (!lista) return;
    const P = E.pag, c = cursor();
    const actual = c ? escenaDe(c.i) : -1;
    lista.replaceChildren(...P.escenas.map((s, k) => {
      const li = el("li", "eg-esc" + (s.elemento === actual ? " eg-esc-actual" : ""));
      li.draggable = true;
      li.dataset.elemento = s.elemento;
      li.dataset.k = k;
      const num = el("span", "eg-esc-num", s.numero || String(k + 1));
      const tit = el("span", "eg-esc-tit", (s.texto || "").trim() ? F().textoVisible({ tipo: "escena", texto: s.texto }) : "(sin encabezado)");
      const dato = el("span", "eg-esc-dato", "pág. " + s.pagina + " · " + F().octavosTexto(s.octavos));
      dato.title = "Empieza en la página " + s.pagina + "; ocupa " + F().octavosTexto(s.octavos) + " de página (octavos)";
      const sube = boton("↑", "Subir la escena", (ev) => { ev.stopPropagation(); mover(s.elemento, k - 1); }, "eg-mini");
      const baja = boton("↓", "Bajar la escena", (ev) => { ev.stopPropagation(); mover(s.elemento, k + 2); }, "eg-mini");
      sube.disabled = k === 0; baja.disabled = k === P.escenas.length - 1;
      li.append(num, el("span", "eg-esc-txt"), sube, baja);
      li.querySelector(".eg-esc-txt").append(tit, dato);
      li.onclick = () => irA(s.elemento);
      li.ondragstart = (ev) => { ev.dataTransfer.setData("text/x-low-escena", String(s.elemento)); ev.dataTransfer.effectAllowed = "move"; li.classList.add("eg-arrastra"); };
      li.ondragend = () => li.classList.remove("eg-arrastra");
      li.ondragover = (ev) => { ev.preventDefault(); const b = li.getBoundingClientRect(); li.classList.toggle("eg-antes", ev.clientY < b.top + b.height / 2); li.classList.toggle("eg-despues", ev.clientY >= b.top + b.height / 2); };
      li.ondragleave = () => li.classList.remove("eg-antes", "eg-despues");
      li.ondrop = (ev) => {
        ev.preventDefault();
        const desde = +ev.dataTransfer.getData("text/x-low-escena");
        const b = li.getBoundingClientRect(), abajo = ev.clientY >= b.top + b.height / 2;
        li.classList.remove("eg-antes", "eg-despues");
        if (Number.isFinite(desde)) mover(desde, k + (abajo ? 1 : 0));
      };
      return li;
    }));
    const vacio = E.panel.querySelector(".eg-sin-escenas");
    if (vacio) vacio.hidden = P.escenas.length > 0;
  }
  function escenaDe(i) {
    for (let k = i; k >= 0; k--) if (E.g.elementos[k] && E.g.elementos[k].tipo === "escena") return k;
    return -1;
  }
  /** Mueve la escena que empieza en el elemento `desde` al lugar `destino`
   *  (0 = primera, cantidad = al final). Un paso de deshacer. */
  function mover(desde, destino) {
    const nuevos = F().moverEscena(E.g.elementos, desde, destino);
    if (JSON.stringify(nuevos) === JSON.stringify(E.g.elementos)) return false;
    recordar();
    const movida = E.g.elementos[desde];
    E.g.elementos = nuevos;
    pintarTexto();
    const i = E.g.elementos.indexOf(movida);
    if (E.vista === "escribir") ponerCursor(i, 0);
    cambio(false);
    avisar("Escena movida: " + (movida.texto || "(sin encabezado)").trim());
    return true;
  }
  function irA(i) {
    if (E.vista !== "escribir") ponerVista("escribir");
    const p = parrafos()[i];
    if (!p) return;
    p.scrollIntoView({ block: "start" });
    caja().focus();
    ponerCursor(i, 0);
    pintarEscenas(); pintarEstado();
  }

  function pintarPaginas() {
    const caja3 = E.panel.querySelector(".eg-paginas");
    if (!caja3 || !E.pag) return;
    const papel = E.opciones.papel === "a4" ? "a4" : "carta";
    caja3.replaceChildren(...E.pag.paginas.map((pg) => {
      const hoja = el("div", "eg-pag eg-papel-" + papel);
      hoja.dataset.pagina = pg.numero;
      if (pg.numero > 1) hoja.append(el("div", "eg-pag-num", pg.numero + "."));
      const cuerpo = el("div", "eg-pag-cuerpo");
      for (const r of pg.renglones) {
        const d = el("div", "eg-r eg-r-" + r.tipo, r.texto || "\u00a0");
        d.style.marginLeft = r.izq + "ch"; d.style.width = r.ancho + "ch";
        if (r.derecha) d.style.textAlign = "right";
        if (r.escena) { d.dataset.num = r.escena; d.classList.add("eg-r-num"); }
        cuerpo.append(d);
      }
      hoja.append(cuerpo);
      return hoja;
    }));
  }
  function pintarEstado() {
    const n = E.panel.querySelector(".eg-estado");
    if (!n || !E.pag) return;
    const c = cursor(), P = E.pag;
    const tipo = c ? c.p.dataset.tipo : null;
    const pagina = c ? P.paginaDe[c.i] || 1 : 1;
    const esc = c ? P.escenas.findIndex((s) => s.elemento === escenaDe(c.i)) : -1;
    const ult = P.paginas[P.paginas.length - 1];
    const minutos = P.paginas.length - 1 + ult.renglones.length / P.renglonesPorPagina;
    const reloj = Math.floor(minutos) + ":" + String(Math.round((minutos % 1) * 60)).padStart(2, "0");
    const partes = ["Página " + pagina + " de " + P.paginas.length, P.escenas.length ? "Escena " + (esc >= 0 ? esc + 1 : "–") + " de " + P.escenas.length : "Sin escenas",
      "≈ " + reloj + " min (una página por minuto)"];
    n.querySelector(".eg-estado-dato").textContent = partes.join(" · ");
    n.querySelector(".eg-estado-ayuda").textContent = tipo
      ? F().nombreTipo(tipo) + " — Enter: " + F().nombreTipo(c.p.textContent.trim() ? F().siguienteTipo(tipo) : F().tipoVacioEnter(tipo))
        + " · Tab: " + (c.p.textContent.trim() && c.off >= c.p.textContent.length && (F().tabCrea(tipo) || tipo === "parentesis") ? (tipo === "parentesis" ? "Diálogo nuevo" : "Paréntesis nuevo") : F().nombreTipo(F().tipoTab(tipo)))
      : "";
    const sel = E.panel.querySelector(".eg-tipo");
    if (sel && tipo && sel.value !== tipo) sel.value = tipo;
  }
  function pintarCabecera() {
    const n = E.panel && E.panel.querySelector(".eg-archivo");
    if (n) n.textContent = (E.nombre || (E.g.titulo || "").trim() || "Guion sin guardar") + (E.sucio ? " •" : "");
  }
  function avisar(t) {
    E.aviso = t;
    const n = E.panel && E.panel.querySelector(".eg-aviso");
    if (n) n.textContent = t;
    else if (typeof global.dzSetStatus === "function") global.dzSetStatus(" " + t);
  }

  /* ── archivos ─────────────────────────────────────────────────────────── */

  const bytesAb64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const nombreBase = () => (E.nombre ? E.nombre.replace(/\.[^.]+$/, "") : "") || (E.g.titulo || "").trim() || "guion";
  const descargar = (contenido, nombre, tipo) => {
    const a = el("a"); a.href = URL.createObjectURL(new Blob([contenido], { type: tipo })); a.download = nombre; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  function cargarGuion(g, datos) {
    recordar();
    E.g = F().normalizar(g);
    if (g.papel) E.opciones.papel = g.papel;
    Object.assign(E, datos);
    pintarTexto();
    pintarOpciones();
    ponerCursor(0, 0);
    cambio(false);
    E.sucio = !!datos.sucio;
    pintarCabecera(); guardarBorrador();
  }
  async function abrirArchivo() {
    const api = bridge();
    if (!api || typeof api.editor_guion_abrir !== "function") return avisar("Abrir un archivo necesita la app de escritorio. Podés pegar un guion en Fountain en la hoja.");
    let r;
    try { r = await api.editor_guion_abrir(); } catch (e) { return avisar("No pude abrir el archivo: " + (e.message || e)); }
    if (!r || r.cancel) return;
    cargarLeido(r);
  }
  /** Lo que leyó guion_archivo.leer_editor (por el Abrir del editor o por
   *  Archivo → Abrir documento) → el guion en la hoja. */
  async function cargarLeido(r, opciones) {
    abrir();
    if (r.error) return avisar(r.error);
    let g, hoja = null;
    const oficina = r.formato === "documento" || r.formato === "planilla";
    // un Word o un Excel puede no ser un guion: se pregunta antes de darle formato
    const modo = (opciones && opciones.modo) || (oficina ? await preguntarFormato(r) : "guion");
    if (!modo) return avisar("No se abrió «" + r.name + "».");
    if (modo === "documento") {
      // con su formato, en el editor de documentos (ui/documento)
      const D = global.LOW && global.LOW.editorDocumento, api = bridge();
      if (!D || !api || typeof api.documento_abrir !== "function") return avisar("El editor de documentos necesita la app de escritorio.");
      let leido;
      try { leido = await api.documento_abrir(r.path); } catch (e) { return avisar("No pude abrir «" + r.name + "»: " + (e.message || e)); }
      if (!leido || leido.cancel) return;
      cerrar();
      D.cargar(leido);
      return;
    }
    if (modo === "planilla") {
      const D = global.LOW && global.LOW.editorPlanilla, api = bridge();
      if (!D || !api || typeof api.planilla_abrir !== "function") return avisar("El editor de planillas necesita la app de escritorio.");
      let leido;
      try { leido = await api.planilla_abrir(r.path); } catch (e) { return avisar("No pude abrir «" + r.name + "»: " + (e.message || e)); }
      if (!leido || leido.cancel) return;
      cerrar();
      D.cargar(leido);
      return;
    }
    try {
      if (r.formato === "planilla") { hoja = F().elegirHoja(r.hojas); g = modo === "guion" ? F().dePlanilla(hoja.filas) : comoEsta(hoja.filas.map((f) => f.filter(Boolean).join("\t"))); }
      else if (r.formato === "documento") g = modo === "guion" ? F().deParrafos(r.parrafos) : comoEsta((r.parrafos || []).map((p) => (p && p.texto) || ""));
      else g = F().deArchivo(r.name, r.texto || "");
    } catch (e) { return avisar("«" + r.name + "» no se pudo leer: " + (e.message || e)); }
    // un Word o un Excel no se pisa: el guion se guarda aparte («Guardar» pide dónde, en Fountain o FDX)
    const base = String(r.name || "guion").replace(/\.[^.]+$/, "");
    cargarGuion(g, oficina ? { ruta: "", nombre: base + (E.formato === "fdx" ? ".fdx" : ".fountain"), formato: E.formato, sucio: true }
      : { ruta: r.path || "", nombre: r.name || "", formato: r.formato === "fdx" || /\.fdx$/i.test(r.name || "") ? "fdx" : "fountain", sucio: false });
    const P = E.pag || F().paginar(E.g, E.opciones);
    const deHoja = hoja && r.hojas && r.hojas.length > 1 ? " (hoja «" + hoja.nombre + "»)" : "";
    avisar("«" + r.name + "»" + deHoja + (modo === "tal" ? ": abierto con el texto tal cual (párrafos Generales; Ctrl+1…8 les da tipo)." :
      ": " + P.escenas.length + " escena(s), " + P.paginas.length + " página(s).") +
      (oficina ? " «Guardar» lo guarda aparte, sin tocar el original." : "") + " Ctrl+Z vuelve a lo que había.");
  }
  /** El texto tal cual, un párrafo General por renglón (sin adivinar nada). */
  function comoEsta(renglones) {
    const g = F().nuevo();
    g.credito = "";
    const els = [];
    for (const t of renglones) { const x = String(t || "").replace(/\s+$/, ""); if (x.trim()) els.push({ tipo: "general", texto: x }); }
    g.elementos = els.length ? els : [{ tipo: "general", texto: "" }];
    return g;
  }
  /** ¿Convertirlo a guion o abrirlo como está? → "guion" | "tal" | "documento" | "planilla" | null (cancelar). */
  function preguntarFormato(r) {
    return new Promise((listo) => {
      const caja = el("div", "eg-pregunta");
      caja.setAttribute("role", "alertdialog");
      caja.setAttribute("aria-label", "Cómo abrir el archivo");
      const que = r.formato === "planilla" ? "planilla" : "documento";
      const cuadro = el("div", "eg-pregunta-cuadro");
      cuadro.append(el("strong", "", "«" + r.name + "»"),
        el("p", "", "Es un " + (que === "planilla" ? "Excel (o una planilla)" : "Word (o un documento)") +
          ". ¿Lo convierto a formato de guion (escenas, personajes, diálogos) o lo abro con el texto tal cual?" +
          (que === "documento" && r.path && global.LOW && global.LOW.editorDocumento ? " Si no es un guion, el editor de documentos lo abre como Word, con su formato." : "") +
          (que === "planilla" && r.path && global.LOW && global.LOW.editorPlanilla ? " Si no es un guion, el editor de planillas lo abre como Excel, con sus fórmulas." : "") +
          " El archivo original no se toca."));
      const fin = (v) => { E.pregunta = null; caja.remove(); listo(v); };
      const acciones = el("div", "eg-pregunta-acciones");
      const convertir = boton("Convertir a guion", "Reconoce encabezados, personajes, diálogos y transiciones", () => fin("guion"), "eg-primario");
      acciones.append(boton("Cancelar", "No abrir nada", () => fin(null)),
        ...(que === "documento" && r.path && global.LOW && global.LOW.editorDocumento
          ? [boton("Abrir en el editor de documentos", "Como en Word: con su formato (fuentes, negritas, listas, tablas, imágenes) para editarlo y guardarlo", () => fin("documento"))] : []),
        ...(que === "planilla" && r.path && global.LOW && global.LOW.editorPlanilla
          ? [boton("Abrir en el editor de planillas", "Como en Excel: con sus fórmulas, hojas y formato, para editarlo y guardarlo", () => fin("planilla"))] : []),
        boton("Abrir sin cambiar el formato", "Cada párrafo queda como General, sin adivinar qué es", () => fin("tal")), convertir);
      cuadro.append(acciones);
      caja.append(cuadro);
      E.pregunta = fin;
      E.panel.append(caja);
      setTimeout(() => convertir.focus(), 0);
    });
  }
  function nuevoGuion() {
    cargarGuion(F().nuevo(), { ruta: "", nombre: "", formato: E.formato, sucio: false });
    avisar("Guion nuevo. Ctrl+Z vuelve al anterior.");
  }
  function textoArchivo(formato) { return formato === "fdx" ? F().aFdx(E.g, E.opciones) : F().aFountain(E.g); }
  async function guardar(como) {
    leerPagina();
    const formato = E.formato, ext = formato === "fdx" ? ".fdx" : ".fountain";
    const nombre = nombreBase() + ext, texto = textoArchivo(formato);
    const api = bridge();
    if (!api || typeof api.editor_guion_guardar !== "function") { descargar(texto, nombre, formato === "fdx" ? "application/xml" : "text/plain"); E.sucio = false; pintarCabecera(); return avisar("Descargado: " + nombre); }
    const mismaRuta = !como && E.ruta && E.ruta.toLowerCase().endsWith(ext);
    let r;
    try { r = await api.editor_guion_guardar(mismaRuta ? E.ruta : "", texto, nombre); } catch (e) { return avisar("No se pudo guardar: " + (e.message || e)); }
    if (!r || r.cancel) return;
    if (r.error) return avisar("No se pudo guardar: " + r.error);
    E.ruta = r.path || ""; E.nombre = r.name || nombre; E.sucio = false;
    pintarCabecera(); guardarBorrador();
    avisar("Guardado en " + (formato === "fdx" ? "FDX" : "Fountain") + ": " + (r.path || E.nombre));
  }
  async function exportarPdf() {
    leerPagina();
    let PDFLib = global.PDFLib;
    try {
      if (!PDFLib && global.LOW.guionPanel && global.LOW.guionPanel.librerias) PDFLib = (await global.LOW.guionPanel.librerias()).PDFLib;
      if (!PDFLib) throw new Error("no está pdf-lib");
      avisar("Armando el PDF…");
      const bytes = await F().aPdf(PDFLib, E.g, E.opciones);
      const nombre = nombreBase() + ".pdf", api = bridge();
      if (!api || typeof api.save_binary !== "function") { descargar(bytes, nombre, "application/pdf"); return avisar("Descargado: " + nombre); }
      const r = await api.save_binary(bytesAb64(bytes), nombre);
      if (r && r.path) avisar("PDF guardado: " + r.path + " (" + E.pag.paginas.length + " página(s)" + ((E.g.titulo || "").trim() ? " y la portada" : "") + ")");
      else if (r && r.error) avisar("No se pudo guardar el PDF: " + r.error);
    } catch (e) { avisar("No se pudo armar el PDF: " + (e.message || e)); }
  }
  async function alStoryboard() {
    leerPagina();
    const gp = global.LOW.guionPanel;
    if (!gp || typeof gp.cargar !== "function") return avisar("Falta «Del guion al storyboard» en esta versión de LOW.");
    if (!E.g.elementos.some((e) => e.texto.trim())) return avisar("El guion está vacío.");
    avisar("El guion pasó a «Del guion al storyboard»: armando el guion técnico…");
    await gp.cargar(F().paraStoryboard(E.g), nombreBase(), { armar: true });
  }

  /* ── la ventana ───────────────────────────────────────────────────────── */

  function ponerVista(v) {
    E.vista = v;
    E.panel.classList.toggle("eg-vista-paginas", v === "paginas");
    E.panel.querySelectorAll(".eg-vista button").forEach((b) => b.classList.toggle("eg-activo", b.dataset.vista === v));
    cerrarSugerencias();
    if (v === "paginas") { leerPagina(); decorar(); pintarPaginas(); }
    else caja().focus();
  }
  function pintarOpciones() {
    if (!E.panel) return;
    E.panel.querySelector(".eg-papel").value = E.opciones.papel === "a4" ? "a4" : "carta";
    E.panel.querySelector(".eg-numerar input").checked = !!E.opciones.numerarEscenas;
    E.panel.querySelector(".eg-formato").value = E.formato;
    E.panel.classList.toggle("eg-a4", E.opciones.papel === "a4");
    pintarPortada();
  }
  function pintarPortada() {
    const f = E.panel.querySelector(".eg-portada");
    f.hidden = !E.portada;
    for (const inp of f.querySelectorAll("[data-campo]")) if (document.activeElement !== inp) inp.value = E.g[inp.dataset.campo] || "";
    E.panel.querySelector(".eg-btn-portada").classList.toggle("eg-activo", E.portada);
  }

  function armar() {
    const P = el("section", "eg-panel");
    P.id = "dzEditorGuion";
    P.setAttribute("role", "dialog");
    P.setAttribute("aria-label", "Editor de guion");
    const cab = el("header", "eg-head");
    cab.append(el("strong", "", "Editor de guion"), el("span", "eg-archivo"), el("span", "eg-flex"),
      boton("Nuevo", "Un guion en blanco (Ctrl+Z vuelve al anterior)", nuevoGuion),
      boton("Abrir…", "Abrir un guion Fountain (.fountain) o FDX (.fdx) — Ctrl+O", abrirArchivo),
      boton("Guardar", "Guardar en el formato elegido — Ctrl+S", () => guardar(false)),
      boton("Guardar como…", "Guardar con otro nombre — Ctrl+Shift+S", () => guardar(true)));
    const formato = el("select", "eg-formato");
    formato.title = "El formato del archivo al guardar";
    for (const [v, t] of [["fountain", "Fountain (.fountain)"], ["fdx", "FDX (.fdx)"]]) { const o = el("option", "", t); o.value = v; formato.append(o); }
    formato.onchange = () => { E.formato = formato.value; guardarBorrador(); avisar("Se va a guardar como " + (E.formato === "fdx" ? "FDX (el XML de los editores profesionales)" : "Fountain (texto plano)") + "."); };
    cab.append(formato,
      boton("Exportar PDF", "El guion en PDF con el formato de industria (Courier 12), con la portada si tiene título", exportarPdf),
      boton("Al storyboard", "Pasa el guion a «Del guion al storyboard», que arma el guion técnico y los paneles", alStoryboard, "eg-primario"),
      boton("×", "Cerrar (el borrador queda guardado en este equipo)", cerrar, "eg-cerrar"));

    const barra = el("div", "eg-barra");
    const tipo = el("select", "eg-tipo");
    tipo.title = "El tipo del párrafo donde está el cursor (Ctrl+1 … Ctrl+8)";
    F().TIPOS.forEach(([v, t], k) => { const o = el("option", "", t + "   Ctrl+" + (k + 1)); o.value = v; tipo.append(o); });
    tipo.onchange = () => { const i = E.ultimoCursor ? E.ultimoCursor.i : 0; caja().focus(); cambiarTipo(i, tipo.value, E.ultimoCursor ? E.ultimoCursor.off : 0); };
    tipo.onmousedown = () => { E.ultimoCursor = cursor() || E.ultimoCursor; };
    const papel = el("select", "eg-papel");
    papel.title = "El papel: cambia los renglones por página";
    for (const [v, p] of Object.entries(F().PAPELES)) { const o = el("option", "", p.nombre); o.value = v; papel.append(o); }
    papel.onchange = () => { E.opciones.papel = papel.value; pintarOpciones(); ajustarZoom(); guardarBorrador(); decorar(); };
    const numerar = el("label", "eg-numerar"), tilde = el("input");
    tilde.type = "checkbox";
    tilde.onchange = () => { E.opciones.numerarEscenas = tilde.checked; guardarBorrador(); decorar(); };
    numerar.title = "Los números de escena a los dos lados del encabezado, como en un guion de rodaje";
    numerar.append(tilde, document.createTextNode(" Numerar escenas"));
    const vista = el("span", "eg-vista");
    const bE = boton("Escribir", "La hoja para escribir, con los saltos de página marcados", () => ponerVista("escribir"));
    const bP = boton("Páginas", "Las páginas como salen impresas: números de página, (MORE)/(CONT'D), números de escena", () => ponerVista("paginas"));
    bE.dataset.vista = "escribir"; bP.dataset.vista = "paginas";
    vista.append(bE, bP);
    const bPortada = boton("Portada", "Título, autor y contacto de la portada", () => { E.portada = !E.portada; pintarPortada(); }, "eg-btn-portada");
    barra.append(el("span", "eg-lbl", "Elemento"), tipo, el("span", "eg-sep"), el("span", "eg-lbl", "Papel"), papel, numerar, bPortada, el("span", "eg-flex"), vista);

    const cuerpo = el("div", "eg-cuerpo");
    const lateral = el("aside", "eg-escenas");
    lateral.append(el("div", "eg-escenas-tit", "Escenas"), el("ol", "eg-lista"),
      el("p", "eg-sin-escenas", "Todavía no hay escenas. Un encabezado (INT. LUGAR - DÍA) empieza una."),
      el("p", "eg-escenas-ayuda", "Clic: ir a la escena. Arrastrar o ↑↓: reordenar."));
    const scroll = el("div", "eg-scroll");
    const portada = el("div", "eg-portada");
    for (const [campo, nombre, multi] of [["titulo", "Título"], ["credito", "Crédito"], ["autor", "Autor", true], ["fuente", "Basado en"], ["fecha", "Fecha / versión"], ["contacto", "Contacto", true]]) {
      const lab = el("label", "eg-campo"), inp = el(multi ? "textarea" : "input");
      inp.dataset.campo = campo; inp.rows = 2;
      inp.oninput = () => { E.g[campo] = inp.value; E.sucio = true; pintarCabecera(); guardarBorrador(); };
      lab.append(el("span", "", nombre), inp);
      portada.append(lab);
    }
    const hoja = el("div", "eg-hoja");
    const texto = el("div", "eg-texto");
    texto.contentEditable = "true";
    texto.spellcheck = true;
    texto.lang = "es";
    texto.setAttribute("role", "textbox");
    texto.setAttribute("aria-multiline", "true");
    texto.setAttribute("aria-label", "El guion");
    texto.addEventListener("beforeinput", antesDeEscribir);
    texto.addEventListener("input", alEscribir);
    texto.addEventListener("paste", alPegar);
    texto.addEventListener("drop", (ev) => ev.preventDefault());
    hoja.append(texto);
    scroll.append(portada, hoja, el("div", "eg-paginas"));
    scroll.addEventListener("scroll", cerrarSugerencias);
    cuerpo.append(lateral, scroll);

    const estado = el("footer", "eg-estado");
    estado.append(el("span", "eg-estado-dato"), el("span", "eg-flex"), el("span", "eg-estado-ayuda"));
    P.append(cab, barra, cuerpo, estado, el("div", "eg-aviso"));
    return P;
  }

  /* El teclado de la ventana: en fase de captura, antes que los atajos de la
     mesa de dibujo (que con un contenteditable creerían que no se está
     escribiendo y cambiarían de herramienta con cada letra). */
  function captura(ev) {
    if (!E.panel || !E.panel.contains(ev.target)) return;
    if (ev.type === "keydown") tecla(ev);
    ev.stopPropagation();
  }
  for (const t of ["keydown", "keyup", "keypress"]) global.addEventListener(t, captura, true);
  document.addEventListener("selectionchange", () => {
    if (!E.panel || E.vista !== "escribir") return;
    const c = cursor();
    if (!c) return;
    E.ultimoCursor = c;
    clearTimeout(E.relojCursor);
    E.relojCursor = setTimeout(() => { pintarEstado(); pintarEscenas(); if (E.sug && E.sug.i !== c.i) cerrarSugerencias(); }, 60);
  });

  /** La hoja entra a lo ancho: si la ventana es angosta, se achica (zoom). */
  function ajustarZoom() {
    if (!E.panel) return;
    const scroll = E.panel.querySelector(".eg-scroll");
    const ancho = (E.opciones.papel === "a4" ? 8.27 : 8.5) * 96 + 24;
    const z = Math.max(0.5, Math.min(1, (scroll.clientWidth - 48) / ancho));
    E.panel.style.setProperty("--eg-zoom", z.toFixed(3));
  }
  global.addEventListener("resize", () => { ajustarZoom(); if (E.sug) pintarSugerencias(); });

  function abrir() {
    if (!E.g) cargarBorrador();
    if (!E.panel) {
      E.panel = armar();
      document.body.appendChild(E.panel);
      pintarTexto();
      pintarOpciones();
      pintarCabecera();
      ajustarZoom();
      ponerVista(E.vista);
      ponerCursor(Math.max(0, E.g.elementos.length - 1));
      if (!E.aviso) avisar("Enter pasa al elemento que sigue · Tab cambia el tipo · Ctrl+1…8 elige el tipo · Shift+Enter: otro renglón en el mismo párrafo.");
      else avisar(E.aviso);
    }
    return E.panel;
  }
  function cerrar() {
    if (!E.panel) return;
    if (E.pregunta) E.pregunta(null);
    leerPagina();
    guardarBorrador();
    E.panel.remove();
    E.panel = null; E.sug = null;
  }

  /** Para las pruebas y para otras ventanas: cargar un guion desde texto. */
  function cargarTexto(texto, nombre) {
    abrir();
    cargarGuion(F().deArchivo(nombre || "guion.fountain", texto), { ruta: "", nombre: nombre || "", formato: /\.fdx$/i.test(nombre || "") ? "fdx" : "fountain", sucio: true });
  }

  /* ── Archivo → Abrir documento con un guion, un Word o un Excel ──────────
   * main.py (open_dialog / open_file) los lee con leer_editor y los manda en
   * `guion`; app.js le pregunta a LOW.pdf.abrirSiEsPdf antes de leerlos como
   * escena, así que se engancha ahí, sin tocar app.js. Antes un .docx o un
   * .xlsx iba al lector de .low: «Unexpected token 'P', "PK…" is not valid JSON». */
  function abrirSiEsGuion(r) {
    if (!r || !r.guion) return false;
    abrir();
    cargarLeido(r.guion);
    return true;
  }
  function engancharAbrir() {
    const pdf = (global.LOW = global.LOW || {}).pdf = global.LOW.pdf || {};
    const antes = pdf.abrirSiEsPdf;
    if (antes && antes.__guion) return;
    pdf.abrirSiEsPdf = Object.assign((r) => abrirSiEsGuion(r) || (typeof antes === "function" ? antes(r) : false), { __guion: true });
  }
  engancharAbrir();
  if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", engancharAbrir);

  /* ── la entrada de menú, sin tocar app.js (como la planilla de producción) ── */
  for (const t of ["mousedown", "click"]) document.addEventListener(t, (ev) => {
    const item = ev.target.closest && ev.target.closest('[data-act="editor-guion"]');
    if (item) abrir();
  }, true);

  global.LOW = global.LOW || {};
  global.LOW.editorGuion = { abrir, cerrar, guardar, abrirArchivo, cargarLeido, abrirSiEsGuion, exportarPdf, alStoryboard, mover, cargarTexto, irA, ponerVista,
    texto: (formato) => (E.g ? textoArchivo(formato || E.formato) : ""), estado: E };
})(typeof window !== "undefined" ? window : globalThis);
