/* ══════════════════════════════════════════════════════════════════════════
   OPERACIONES DE FORMAS: UNIR, RESTAR, INTERSECAR Y EXCLUIR

   Lo que en Illustrator es el panel Buscatrazos (los «modos de forma»). Sin
   esto, una media luna, un anillo o una letra calada se dibujaban a mano punto
   por punto; con esto son dos círculos y un clic.

   LAS CURVAS SIGUEN SIENDO CURVAS. Las cuentas las hace Paper.js (MIT, en
   vendor/paper), que opera sobre Bézier: un círculo menos otro círculo da
   arcos, no un polígono de cien lados que después no se puede editar con los
   nodos. Paper se carga recién la primera vez que se usa una operación.

   QUÉ ESTILO QUEDA. Como en Illustrator: unir, intersecar y excluir se quedan
   con el color de la forma de más adelante; restar («menos la de adelante»)
   se queda con el de la de atrás, que es la que sobrevive.

   QUÉ ENTRA. Trazados, rectángulos (con esquinas redondeadas), círculos,
   elipses, polígonos y polilíneas, sueltos o dentro de grupos, con cualquier
   transformación propia o heredada. Un grupo solo, elegido, opera entre sus
   piezas. Un trazo de pincel entra por su forma pintada (la cinta), no por la
   línea de muestras que lo generó: el resultado ya no se re-pinta como pincel.
   NO entran el texto, las imágenes, los mapas de bits ni las piezas de un rig:
   se avisa y no se toca nada.

   UN CLIC, UN PASO DE CTRL+Z.

   @module vector/operaciones-formas
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const doc = global.document;
  const SVGNS = "http://www.w3.org/2000/svg";

  const OPERACIONES = {
    unir: { nombre: "Unir formas", hecho: "Formas unidas" },
    restar: { nombre: "Restar la de adelante", hecho: "Forma de adelante restada" },
    intersecar: { nombre: "Intersecar formas", hecho: "Queda sólo lo que se superpone" },
    excluir: { nombre: "Excluir la superposición", hecho: "Superposición excluida" },
  };

  const FORMAS = new Set(["path", "rect", "circle", "ellipse", "polygon", "polyline", "line"]);
  // Lo que se copia del estilo: la pintura y la paleta, nunca la geometría ni
  // los datos del pincel (data-low-brush-*), que re-pintarían el resultado.
  const ESTILO = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap",
    "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "opacity",
    "paint-order", "vector-effect", "filter", "mask", "clip-path", "data-stk", "data-fil"];
  const PRECISION = 3;
  const TOPE_PIEZAS = 2500;   // medido: 300 puntos de pincel tardan ~1 s

  /* ── Paper.js, cargado al usarlo ── */
  let alcance = null, cargando = null;
  function cargarPaper() {
    if (alcance) return Promise.resolve(alcance);
    if (cargando) return cargando;
    cargando = new Promise((ok, mal) => {
      if (global.paper && global.paper.PaperScope) return ok();
      const s = doc.createElement("script");
      s.src = new URL("vendor/paper/paper-core.min.js", doc.baseURI).href;
      s.onload = ok; s.onerror = () => mal(new Error("no cargó Paper.js (vendor/paper)"));
      doc.head.appendChild(s);
    }).then(() => {
      const P = new global.paper.PaperScope();
      P.setup(new P.Size(1, 1));
      P.settings.insertItems = false;
      alcance = P;
      return P;
    }).catch((e) => { cargando = null; throw e; });
    return cargando;
  }

  /* ── qué se eligió ── */
  const D = () => (typeof DZ !== "undefined" ? DZ : null);
  const hoja = () => doc.querySelector("#dzCanvas > svg");

  /** Las formas en el orden en que se pintan (la primera es la de más atrás). */
  function elegidas() {
    const dz = D(); if (!dz) return [];
    let pack = (dz.multi || []).length > 1 ? dz.multi.slice() : dz.sel ? [dz.sel] : [];
    pack = pack.filter((n) => n && n.isConnected);
    // un grupo solo: se opera entre sus piezas
    if (pack.length === 1 && pack[0].tagName.toLowerCase() === "g")
      pack = [...pack[0].children].filter((n) => !esUI(n));
    return ordenar(pack);
  }
  const esUI = (n) => n.classList && [...n.classList].some((c) => c.startsWith("dz-") && c !== "dz-msel");
  function ordenar(nodos) {
    return [...new Set(nodos)].sort((a, b) =>
      a === b ? 0 : (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  }

  /** Por qué un nodo no puede entrar, o null si puede. */
  function motivoFuera(n) {
    const t = n.tagName.toLowerCase();
    if (n.closest("[data-rig-piece]") || n.querySelector?.("[data-rig-piece]")) return "una pieza del rig";
    if (n.closest("[data-locked='1'],[data-locked='true']")) return "algo bloqueado";
    if (t === "text" || t === "tspan" || n.querySelector?.("text")) return "un texto";
    if (t === "image" || t === "use" || t === "foreignObject" || n.hasAttribute("data-low-bitmap") ||
        n.hasAttribute("data-low-raster") || n.querySelector?.("image,use,foreignObject")) return "una imagen";
    if (t !== "g" && !FORMAS.has(t)) return "un <" + t + ">";
    if (t === "g" && !n.querySelector([...FORMAS].join(","))) return "un grupo vacío";
    return null;
  }

  /* ── de SVG a Paper ── */
  /** La matriz que lleva las coordenadas del nodo a las de `ref`. */
  function matrizHacia(n, ref) {
    const a = n.getCTM && n.getCTM(), b = ref.getCTM && ref.getCTM();
    if (a && b) return b.inverse().multiply(a);
    // sin pintar (oculto): sólo su transform propio
    const t = n.transform && n.transform.baseVal && n.transform.baseVal.consolidate();
    return t ? t.matrix : (hoja() || doc.createElementNS(SVGNS, "svg")).createSVGMatrix();
  }

  /** El contorno de un nodo como un PathItem de Paper, en coordenadas de `ref`. */
  function contorno(P, n, ref) {
    const t = n.tagName.toLowerCase();
    if (t === "g") {
      let suma = null;
      for (const h of n.children) {
        if (esUI(h) || h.getAttribute("display") === "none") continue;
        const ht = h.tagName.toLowerCase();
        if (ht !== "g" && !FORMAS.has(ht)) continue;
        const c = contorno(P, h, ref);
        if (!c || vacio(c)) continue;
        suma = suma ? suma.unite(c, { insert: false }) : c;
      }
      return suma;
    }
    if (t === "line") return null;                    // una línea no encierra nada
    const copia = n.cloneNode(false);
    copia.removeAttribute("transform");
    if (t === "polyline") {                           // Illustrator cierra las abiertas
      const p = doc.createElementNS(SVGNS, "polygon");
      p.setAttribute("points", n.getAttribute("points") || "");
      return conMatriz(P, importar(P, p), n, ref);
    }
    return conMatriz(P, importar(P, copia), n, ref);
  }
  function importar(P, nodo) {
    const it = P.project.importSVG(nodo, { insert: false, expandShapes: true, applyMatrix: true });
    if (!it) return null;
    if (it instanceof P.PathItem) return it;
    // a veces llega envuelto en un grupo: se unen sus caminos
    const caminos = it.getItems ? it.getItems({ class: P.PathItem }) : [];
    return caminos.reduce((a, c) => (a ? a.unite(c, { insert: false }) : c.clone({ insert: false })), null);
  }
  function conMatriz(P, item, n, ref) {
    if (!item) return null;
    const m = matrizHacia(n, ref);
    item.transform(new P.Matrix(m.a, m.b, m.c, m.d, m.e, m.f));
    // un trazado abierto con relleno se pinta cerrado: se opera cerrado
    for (const c of item.children || [item]) if (c.closed === false) c.closed = true;
    return item;
  }
  const vacio = (it) => !it || !it.pathData || Math.abs(it.area) < 1e-6;

  /* ── la operación ── */
  function operar(op, items) {
    const o = { insert: false };
    if (op === "unir") return items.reduce((a, b) => a.unite(b, o));
    if (op === "intersecar") return items.reduce((a, b) => a.intersect(b, o));
    if (op === "excluir") return items.reduce((a, b) => a.exclude(b, o));
    if (op === "restar") {
      const [atras, ...resto] = items;
      return atras.subtract(resto.reduce((a, b) => a.unite(b, o)), o);
    }
    throw new Error("operación desconocida: " + op);
  }

  /** El nodo que presta el estilo y, si es un grupo, la primera forma pintada de adentro. */
  function estiloDe(n) {
    const hojaPintada = n.tagName.toLowerCase() === "g"
      ? n.querySelector("path,rect,circle,ellipse,polygon,polyline") : null;
    const fuentes = hojaPintada ? [hojaPintada, ...ancestrosHasta(hojaPintada, n)] : [n];
    const out = {};
    for (const f of fuentes) for (const a of ESTILO) {
      if (out[a] == null && f.hasAttribute(a)) out[a] = f.getAttribute(a);
    }
    let style = "";
    for (const f of fuentes.slice().reverse()) {
      const s = (f.getAttribute("style") || "").split(";").map((x) => x.trim())
        .filter((x) => x && !/^transform\s*:/i.test(x));
      if (s.length) style += s.join(";") + ";";
    }
    if (style) out.style = style;
    return out;
  }
  function ancestrosHasta(n, tope) {
    const out = [];
    for (let p = n.parentNode; p && p !== tope.parentNode; p = p.parentNode) out.push(p);
    return out;
  }

  /**
   * Aplica una operación a lo elegido (o a `nodos`, si se pasan).
   * Devuelve {ok, elemento?, motivo?} y siempre deja un aviso en la barra.
   */
  async function aplicar(op, nodos) {
    const info = OPERACIONES[op];
    if (!info) return fallo("No conozco la operación «" + op + "»");
    const svg = hoja();
    if (!svg) return fallo("Abrí un dibujo primero");
    const lista = nodos ? ordenar(nodos.filter((n) => n && n.isConnected)) : elegidas();
    if (lista.length < 2)
      return fallo(info.nombre + ": elegí dos formas o más (Shift+clic), o un grupo con varias piezas");
    for (const n of lista) {
      const m = motivoFuera(n);
      if (m) return fallo(info.nombre + ": entre lo elegido hay " + m + ", y eso no es una forma. Sacalo de la selección");
    }

    const piezas = lista.reduce((n, el) => n + (el.tagName.toLowerCase() === "g"
      ? el.querySelectorAll([...FORMAS].join(",")).length : 1), 0);
    if (piezas > TOPE_PIEZAS)
      return fallo(info.nombre + ": lo elegido tiene " + piezas + " piezas (un pincel de puntos muy largo, quizás). " +
        "Con más de " + TOPE_PIEZAS + " LOW se trabaría: limpialo o partilo antes");

    let P;
    try { P = await cargarPaper(); } catch (e) { return fallo("No pude cargar el motor de formas: " + e.message); }

    const arriba = lista[lista.length - 1];
    const ref = arriba.parentNode;
    let items;
    try { items = lista.map((n) => contorno(P, n, ref)); }
    catch (e) { return fallo(info.nombre + ": no pude leer una de las formas (" + e.message + ")"); }
    const vacias = items.filter(vacio).length;
    if (vacias) return fallo(info.nombre + ": " + (vacias === 1 ? "una de las formas no encierra" : vacias + " formas no encierran") +
      " ninguna superficie (una línea suelta no se puede " + (op === "restar" ? "restar" : "combinar") + ")");

    let r;
    try { r = operar(op, items); } catch (e) { return fallo(info.nombre + ": la cuenta falló (" + e.message + ")"); }
    if (vacio(r)) return fallo(op === "intersecar" ? "Intersecar: las formas no se superponen, no queda nada"
      : op === "restar" ? "Restar: la de adelante tapa toda la de atrás, no quedaría nada" : info.nombre + ": no queda ninguna forma");

    // Paper escribe en relativo (c, l…); LOW guarda los trazados en absoluto,
    // que es lo que leen los nodos y las demás herramientas de vector.
    let d = r.getPathData(null, PRECISION);
    if (typeof dzPathParse === "function" && typeof dzPathBuild === "function") {
      const abs = dzPathParse(d);
      if (abs) d = dzPathBuild(abs.map((c) => ({ c: c.c, n: c.n.map((v) => +v.toFixed(PRECISION)) })));
    }
    const fuente = op === "restar" ? lista[0] : arriba;
    const estilo = estiloDe(fuente);
    const antes = typeof dzDrawingEditBegin === "function" ? dzDrawingEditBegin() : null;

    const nuevo = doc.createElementNS(SVGNS, "path");
    for (const [k, v] of Object.entries(estilo)) nuevo.setAttribute(k, v);
    if (!nuevo.hasAttribute("fill")) nuevo.setAttribute("fill", "#000000");
    nuevo.setAttribute("fill-rule", "evenodd");
    nuevo.setAttribute("d", d);
    nuevo.setAttribute("data-forma", op);
    ref.insertBefore(nuevo, arriba.nextSibling);
    // si se operó dentro de un grupo elegido, se saca sólo lo usado
    for (const n of lista) n.remove();

    const dz = D();
    if (dz) { dz.multi = []; dz.sel = null; }
    try { global.dzDeselect?.(); } catch (_) { /* */ }
    if (typeof dzDrawingEditRecord === "function") dzDrawingEditRecord(antes, info.nombre);
    else try { global.dzMarkDirty?.(); } catch (_) { /* */ }
    try { global.dzSelect?.(nuevo); } catch (_) { /* */ }
    try { global.dzBuildLayers?.(); } catch (_) { /* */ }
    aviso(info.hecho + " · Ctrl+Z vuelve a las " + lista.length + " formas");
    return { ok: true, elemento: nuevo };
  }

  function aviso(t) {
    try { if (typeof dzSetStatus === "function") dzSetStatus(" " + t); } catch (_) { /* */ }
  }
  function fallo(motivo) { aviso(motivo); return { ok: false, motivo }; }

  /* ── en la barra de la Flecha, como el panel Propiedades de Illustrator ──
     El inspector no está a la vista en el espacio de Dibujo: el lugar donde se
     ven es la barra de arriba de la herramienta de selección. Los cuatro
     botones están siempre; con menos de dos formas elegidas quedan apagados. */
  const ICONOS = {
    // dos cuadrados que se pisan; lo pintado es lo que queda
    unir: '<path d="M2 2h8v4h4v8H6v-4H2z" fill="currentColor"/>',
    restar: '<path d="M2 2h8v4H6v4H2z" fill="currentColor"/><path d="M6.5 6.5h7v7h-7z" fill="none" stroke="currentColor" stroke-dasharray="1.5 1.5"/>',
    intersecar: '<path d="M2.5 2.5h7v7h-7zM6.5 6.5h7v7h-7z" fill="none" stroke="currentColor" stroke-dasharray="1.5 1.5"/><path d="M6 6h4v4H6z" fill="currentColor"/>',
    excluir: '<path d="M2 2h8v4H6v4H2zM10 6h4v8H6v-4h4z" fill="currentColor"/>',
  };
  let barra = null;
  const esFlecha = () => ["select", "direct"].includes(D()?.tool || "select");   // sin herramienta todavía, es la Flecha
  function pintarBarra() {
    const box = doc.querySelector("#dzToolOpts");
    if (!box || !esFlecha()) { barra = null; return; }
    if (barra && barra.isConnected) return actualizarBarra();
    barra = doc.createElement("span");
    barra.className = "sel-formas";
    barra.setAttribute("role", "group"); barra.setAttribute("aria-label", "Operaciones de formas");
    barra.innerHTML = '<span class="sel-formas-tit">Formas</span>' + Object.entries(OPERACIONES).map(([op, o]) =>
      `<button type="button" data-forma-op="${op}" title="${o.nombre}" aria-label="${o.nombre}">` +
      `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">${ICONOS[op]}</svg></button>`).join("");
    barra.addEventListener("click", (e) => {
      const b = e.target.closest("[data-forma-op]");
      if (b && !b.disabled) aplicar(b.dataset.formaOp).then(actualizarBarra);
    });
    box.appendChild(barra);
    actualizarBarra();
  }
  function actualizarBarra() {
    if (!barra || !barra.isConnected) return;
    const n = elegidas().length, ok = n >= 2;
    barra.querySelectorAll("button").forEach((b) => {
      b.disabled = !ok;
      b.title = OPERACIONES[b.dataset.formaOp].nombre + (ok ? " (" + n + " formas)" : " · elegí dos formas o más con Shift+clic");
    });
  }
  function enganchar() {
    const orig = global.dzToolOptsRender;
    if (typeof orig === "function" && !orig.__formas) {
      const f = function () { const r = orig.apply(this, arguments); try { pintarBarra(); } catch (err) { console.warn("[formas]", err); } return r; };
      Object.assign(f, orig); f.__formas = true;
      global.dzToolOptsRender = f;
    }
    // la selección cambia por muchos caminos (clic, marco, lazo, Ctrl+A, deshacer):
    // se mira después de cada gesto, que es barato
    const luego = () => setTimeout(actualizarBarra, 0);
    doc.addEventListener("pointerup", luego);
    doc.addEventListener("keyup", luego);
    doc.addEventListener("low:seleccion-cambio", luego);
    try { pintarBarra(); } catch (_) { /* */ }
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", enganchar, { once: true });
  else enganchar();

  global.LOW = global.LOW || {};
  global.LOW.vector = global.LOW.vector || {};
  global.LOW.vector.operacionesFormas = { OPERACIONES, aplicar, cargarPaper, elegidas, motivoFuera };
  global.dzOperacionFormas = (op) => aplicar(op);
})(typeof window !== "undefined" ? window : globalThis);
