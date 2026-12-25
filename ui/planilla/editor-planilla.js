/* ══════════════════════════════════════════════════════════════════════════
   EDITOR DE PLANILLAS — lo que hacía falta para no abrir más Excel

   Pedido de Mauro (dic-2026): que LOW reemplace también a Excel, sin usar
   nunca el paquete Office. Celdas, fórmulas (en castellano, como en Excel),
   varias hojas, formato, uniones, ordenar, filtrar, inmovilizar, rellenar
   arrastrando, copiar y pegar con otros programas, buscar y reemplazar,
   deshacer, imprimir y PDF. Abre .xlsx, .xlsm, .xls, .ods y .csv; guarda
   .xlsx, .xlsm y .csv.

   Al guardar un .xlsx se cambian sólo las celdas dentro del archivo original
   (planilla_archivo.py): gráficos, comentarios, validaciones y macros, que acá
   no se editan, quedan como estaban.

   Las piezas: formulas.js (calcular), formato.js (números y fechas), libro.js
   (las hojas y lo que se les hace, con deshacer), vista.js (el dibujo) y esta
   ventana.

   tools/check_editor_planilla_ui.js · tools/check_planilla_*.{js,py}
   @module planilla/editor
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const P = global.LOWPlanillaFormulas, Fo = global.LOWPlanillaFormato, { Planilla, Aviso } = global.LOWPlanillaLibro, V = global.LOWPlanillaVista;
  const FUENTES = ["Calibri", "Arial", "Times New Roman", "Georgia", "Cambria", "Verdana", "Tahoma", "Trebuchet MS", "Segoe UI", "Consolas", "Courier New"];
  const TAMANOS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
  const NUMEROS = [["General", "General"], ["0.00", "Número"], ["#,##0", "Miles"], ["#,##0.00", "Miles con decimales"], ['"$"\\ #,##0.00', "Pesos"], ['"US$"\\ #,##0.00', "Dólares"], ["0%", "Porcentaje"], ["0.00%", "Porcentaje con decimales"],
    ["dd/mm/yyyy", "Fecha"], ["dddd d \"de\" mmmm \"de\" yyyy", "Fecha larga"], ["dd/mm/yyyy h:mm", "Fecha y hora"], ["h:mm", "Hora"], ["# ?/?", "Fracción"], ["0.00E+00", "Científico"], ["@", "Texto"]];
  const COLORES = ["#000000", "#434343", "#7F7F7F", "#A6A6A6", "#D9D9D9", "#F2F2F2", "#FFFFFF", "#1F3864", "#4472C4", "#5B9BD5", "#C00000", "#FF0000", "#FFC000", "#FFFF00", "#92D050", "#00B050", "#00B0F0", "#0070C0", "#002060", "#7030A0",
    "#F8CBAD", "#FFC7CE", "#FFE699", "#FFF2CC", "#E2EFDA", "#C6E0B4", "#DDEBF7", "#BDD7EE", "#D9E1F2", "#E4DFEC", "#843C0C", "#9C0006", "#BF8F00", "#7F6000", "#375623", "#548235", "#1F4E78", "#2F75B5", "#305496", "#5B2C6F"];
  const EXT = { xlsx: ".xlsx", xlsm: ".xlsm", csv: ".csv" };
  const FIRMAS = { SUMA: "número1; [número2]; …", PROMEDIO: "número1; [número2]; …", CONTAR: "valor1; [valor2]; …", CONTARA: "valor1; [valor2]; …", MAX: "número1; [número2]; …", MIN: "número1; [número2]; …",
    SI: "condición; si_es_cierto; [si_no]", "SI.ERROR": "valor; si_hay_error", "SUMAR.SI": "rango; criterio; [rango_a_sumar]", "SUMAR.SI.CONJUNTO": "rango_a_sumar; rango1; criterio1; …", "CONTAR.SI": "rango; criterio",
    "CONTAR.SI.CONJUNTO": "rango1; criterio1; …", "PROMEDIO.SI": "rango; criterio; [rango_a_promediar]", BUSCARV: "qué; tabla; columna; [aproximado: FALSO = exacto]", BUSCARH: "qué; tabla; fila; [aproximado]", BUSCARX: "qué; dónde; devolver; [si_no_está]",
    INDICE: "rango; fila; [columna]", COINCIDIR: "qué; rango; [0 = exacto]", REDONDEAR: "número; decimales", "REDONDEAR.MAS": "número; decimales", "REDONDEAR.MENOS": "número; decimales", Y: "condición1; …", O: "condición1; …", NO: "condición",
    CONCATENAR: "texto1; texto2; …", IZQUIERDA: "texto; [cuántas]", DERECHA: "texto; [cuántas]", EXTRAE: "texto; desde; cuántas", LARGO: "texto", TEXTO: "valor; \"formato\"", FECHA: "año; mes; día", "FECHA.MES": "fecha; meses", "DIAS.LAB": "desde; hasta; [feriados]",
    "DIA.LAB": "desde; días; [feriados]", SUBTOTALES: "9 = suma; rango", PAGO: "tasa; períodos; monto", SUSTITUIR: "texto; viejo; nuevo", HOY: "", AHORA: "" };
  const TINTAS = ["#2F75B5", "#C00000", "#7030A0", "#00803C", "#BF6A00", "#007C89"], AN = P.MAXC, FN = P.MAXF;

  const E = { panel: null, L: null, act: { f: 0, c: 0 }, a: { f: 0, c: 0 }, b: { f: 0, c: 0 }, otras: [], zoom: 1, ed: null, clip: null, ruta: "", nombre: "", formato: "xlsx", base: "", huella: "", macros: false, sucio: false, dialogo: null, vistas: new Map() };
  const bridge = () => (global.pywebview && global.pywebview.api) || null;
  const el = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };
  const $ = (s) => E.panel && E.panel.querySelector(s);
  const lim = (x, a, b) => Math.max(a, Math.min(b, x));

  /* ── la selección ────────────────────────────────────────────────────── */
  function rangoDe(a, b, tipo) {
    if (tipo === "cols") return { f1: 0, f2: FN - 1, c1: Math.min(a.c, b.c), c2: Math.max(a.c, b.c) };
    if (tipo === "filas") return { f1: Math.min(a.f, b.f), f2: Math.max(a.f, b.f), c1: 0, c2: AN - 1 };
    if (tipo === "todo") return { f1: 0, f2: FN - 1, c1: 0, c2: AN - 1 };
    return E.L.conUniones({ f1: Math.min(a.f, b.f), f2: Math.max(a.f, b.f), c1: Math.min(a.c, b.c), c2: Math.max(a.c, b.c) });
  }
  const sel = () => rangoDe(E.a, E.b, E.tipo);
  const selTodas = () => [...E.otras, sel()];
  function elegir(a, b, op) {
    op = op || {};
    if (!op.suma) E.otras = [];
    E.a = { ...a }; E.b = { ...(b || a) }; E.tipo = op.tipo || null;
    if (!op.quieta) { const u = E.L.union(a.f, a.c); E.act = u ? { f: u.f1, c: u.c1 } : { ...a }; }
    if (!op.noVer) ver(E.b);
    if (E.pincel && op.fin) usarPincel();
    refrescar();
  }
  function elegirRango(r) { elegir({ f: r.f1, c: r.c1 }, { f: r.f2, c: r.c2 }, { noVer: true, tipo: r.f1 === 0 && r.f2 >= FN - 1 ? (r.c1 === 0 && r.c2 >= AN - 1 ? "todo" : "cols") : r.c1 === 0 && r.c2 >= AN - 1 ? "filas" : null }); ver(E.a); }
  const escondida = (eje, n) => { const m = E.L.hoja[eje === "f" ? "filas" : "cols"].get(n); return !!(m && m.o); };
  function saltar(eje, desde, d, otro) {       // Ctrl+flecha
    const H = E.L.hoja, hay = (n) => { const x = eje === "f" ? E.L.celda(n, otro) : E.L.celda(otro, n); return !!x && (x.v != null || x.f != null); }, tope = eje === "f" ? FN - 1 : AN - 1, fin = Math.min(tope, eje === "f" ? H.maxF : H.maxC);
    let n = desde;
    if (hay(n) && n + d >= 0 && hay(n + d)) { while (n + d >= 0 && n + d <= fin && hay(n + d)) n += d; return n; }
    for (n += d; n >= 0 && n <= fin; n += d) if (hay(n)) return n;
    return d < 0 ? 0 : tope;
  }
  function mover(df, dc, ev) {
    const ext = ev && ev.shiftKey, de = ext ? E.b : E.act, eje = df ? "f" : "c", d = df || dc, tope = eje === "f" ? FN - 1 : AN - 1;
    let q = { ...de };
    if (ev && ev.ctrlKey) q[eje] = saltar(eje, de[eje], d > 0 ? 1 : -1, eje === "f" ? E.act.c : E.act.f);
    else { const u = E.L.union(de.f, de.c); let n = u && !ext ? (d > 0 ? u[eje + "2"] : u[eje + "1"]) : de[eje], falta = Math.abs(d); const s = Math.sign(d); while (falta && n + s >= 0 && n + s <= tope) { n += s; if (!escondida(eje, n)) falta--; } q[eje] = n; }
    q[eje] = lim(q[eje], 0, tope);
    if (ext) elegir(E.a, q, { quieta: true, tipo: E.tipo }); else elegir(q);
  }
  /** Enter y Tab: si hay varias elegidas recorre lo elegido; si no, pasa a la que sigue. */
  function seguir(df, dc) {
    const r = sel(), una = E.L.union(r.f1, r.c1), sola = (r.f1 === r.f2 && r.c1 === r.c2) || (una && una.f2 === r.f2 && una.c2 === r.c2);
    if (sola || r.f2 - r.f1 > 100000) {
      if (dc) { if (E.tabC == null) E.tabC = E.act.c; mover(0, dc); } else { const c = E.tabC; mover(df, 0); if (c != null && df > 0) elegir({ f: E.act.f, c }); E.tabC = null; }
      return;
    }
    let { f, c } = E.act; const nf = r.f2 - r.f1 + 1, nc = r.c2 - r.c1 + 1, t = nf * nc; let i = df ? (c - r.c1) * nf + f - r.f1 : (f - r.f1) * nc + c - r.c1;
    for (let k = 0; k < 5000; k++) { i = (i + (df || dc) + t) % t; [f, c] = df ? [r.f1 + (i % nf), r.c1 + Math.floor(i / nf)] : [r.f1 + Math.floor(i / nc), r.c1 + (i % nc)]; const u = E.L.union(f, c); if (!escondida("f", f) && !escondida("c", c) && (!u || (u.f1 === f && u.c1 === c))) break; }
    E.act = { f, c }; ver(E.act); refrescar();
  }

  /* ── la vista ────────────────────────────────────────────────────────── */
  const scroll = () => $(".ep-scroll");
  function vista() { const s = scroll(); return new V.Vista(E.L, E.zoom, s.scrollLeft, s.scrollTop, s.clientWidth, s.clientHeight); }
  /** El alto y ancho que se puede recorrer: lo usado y un poco más (crece al ir más lejos). */
  function extender() {
    const s = scroll(), g = V.geo(E.L), H = E.L.hoja, z = E.zoom;
    const f = Math.min(FN, Math.max(H.maxF + 60, E.b.f < FN - 1 ? E.b.f + 40 : 0, E.act.f + 40, g.f.a((s.scrollTop + s.clientHeight) / z) + 40)), c = Math.min(AN, Math.max(H.maxC + 12, 30, E.b.c < AN - 1 ? E.b.c + 8 : 0, E.act.c + 8, g.c.a((s.scrollLeft + s.clientWidth) / z) + 8));
    const i = s.firstChild, w = Math.round(g.c.en(c) * z) + 60 + "px", h = Math.round(g.f.en(f) * z) + 40 + "px"; if (i.style.width !== w) i.style.width = w; if (i.style.height !== h) i.style.height = h;
  }
  function ver(p) {
    if (!E.panel) return; extender();
    const s = scroll(), v = vista(), r = { x: v.X(p.c), y: v.Y(p.f), x2: v._fin("c", Math.min(p.c, AN - 1)), y2: v._fin("f", Math.min(p.f, FN - 1)) };
    if (p.c >= v.cc && E.tipo !== "filas" && E.tipo !== "todo") { if (r.x < v.fx) s.scrollLeft -= v.fx - r.x; else if (r.x2 > v.w) s.scrollLeft += Math.min(r.x2 - v.w + 2, r.x - v.fx); }
    if (p.f >= v.cf && E.tipo !== "cols" && E.tipo !== "todo") { if (r.y < v.fy) s.scrollTop -= v.fy - r.y; else if (r.y2 > v.h) s.scrollTop += Math.min(r.y2 - v.h + 2, r.y - v.fy); }
  }
  let cuadro = 0;
  function dibujar() { if (!cuadro) cuadro = requestAnimationFrame(() => { cuadro = 0; pintar(); }); }
  function pintar() {
    if (!E.panel || !E.L) return;
    extender();
    const s = scroll(), k = $("canvas"), w = s.clientWidth, h = s.clientHeight, dpr = global.devicePixelRatio || 1; if (!w || !h) return;
    if (k.width !== Math.round(w * dpr) || k.height !== Math.round(h * dpr)) { k.width = Math.round(w * dpr); k.height = Math.round(h * dpr); k.style.width = w + "px"; k.style.height = h + "px"; }
    const x = k.getContext("2d"), v = vista(), marcos = [];
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (E.ed) for (const m of refsEscritas()) if (m.h === E.L.activa) marcos.push(m);
    if (E.clip && E.clip.hoja === E.L.hoja.nombre && E.clip.vivo) marcos.push({ r: E.clip.r, color: acento(), an: 2, guion: [5, 4] });
    if (E.estira) marcos.push({ r: E.estira, color: "#555", an: 1, guion: [3, 3] });
    V.pintar(x, v, { act: E.act, r: sel(), otras: E.otras, editando: E.ed ? (E.ed.h === E.L.activa ? "aca" : "otra") : null, marcos, acento: acento() });
    ubicarCelda(v);
  }
  const acento = () => (E.acento = E.acento || getComputedStyle(E.panel).getPropertyValue("--accent").trim() || "#F0450E");
  /** El cuadro donde se escribe está siempre sobre la celda activa (invisible hasta que se escribe). */
  function ubicarCelda(v) {
    const t = $(".ep-celda"), p = E.ed || E.act, u = E.L.union(p.f, p.c) || { f1: p.f, c1: p.c, f2: p.f, c2: p.c }, r = v.rect(u), e = E.L.estilo(p.f, p.c, E.ed ? E.ed.h : null);
    const lejos = E.ed && E.ed.h !== E.L.activa; t.classList.toggle("ep-dormida", !E.ed || lejos);
    const x = lim(r.x, 0, v.w - 20), y = lim(r.y, 0, v.h - 10); Object.assign(t.style, { left: x - 1 + "px", top: y - 1 + "px", font: V.fuente(e, E.zoom), lineHeight: V.renglon(e) * E.zoom + "px", color: e.color || "#000", background: e.fondo || "#fff", textAlign: E.ed && E.ed.texto[0] === "=" ? "left" : e.ah === "center" || e.ah === "right" ? e.ah : "left" });
    if (E.ed && !lejos) { const an = Math.min(v.w - x - 4, Math.max(r.w + 1, V.medir(t.value.split("\n").reduce((a, b) => (a.length > b.length ? a : b), ""), V.fuente(e, E.zoom)) + 16)); t.style.width = an + "px"; t.style.height = r.h + 1 + "px"; t.style.height = Math.min(v.h - y - 4, Math.max(r.h + 1, t.scrollHeight)) + "px"; } else { t.style.width = Math.max(20, Math.min(400, r.w)) + "px"; t.style.height = Math.max(10, Math.min(200, r.h)) + "px"; }
  }
  /** Todo lo que cambia al elegir otra celda: barra de fórmulas, botones, resumen. */
  function refrescar() {
    if (!E.panel) return;
    const L = E.L, { f, c } = E.act, e = L.estilo(f, c), r = sel();
    if (!E.ed) { $(".ep-escrito").value = L.paraEditar(f, c); const n = $(".ep-nombre"); if (document.activeElement !== n) n.value = P.nombreCelda(f, c); }
    const on = (k, v) => { const b = $(`[data-e="${k}"]`); if (b) b.classList.toggle("activo", !!v); };
    for (const k of ["b", "i", "u", "k", "aj"]) on(k, e[k]); for (const k of ["left", "center", "right"]) on("ah-" + k, e.ah === k); for (const k of ["top", "center"]) on("av-" + k, e.av === k); on("av-bottom", !e.av || e.av === "bottom");
    on("unir", L.union(f, c)); on("filtro", L.hoja.filtros.length); on("pincel", E.pincel); on("congelar", L.hoja.congelar[0] || L.hoja.congelar[1]);
    const fu = $(".ed-fuente"), nom = e.fuente || "Calibri"; if (![...fu.options].some((o) => o.value === nom)) { const o = el("option", "", nom); o.value = nom; fu.append(o); } fu.value = nom;
    const ta = $(".ed-tamano"); if (document.activeElement !== ta) ta.value = String(e.tam || 11).replace(".", ",");
    const nf = $(".ep-nf"), cod = e.nf || "General"; nf.querySelector("option[data-otro]")?.remove(); if (!NUMEROS.some((x) => x[0] === cod)) { const o = el("option", "", "Otro: " + cod); o.value = cod; o.dataset.otro = "1"; nf.append(o); } nf.value = cod;
    const s = r.f1 === r.f2 && r.c1 === r.c2 && !E.otras.length ? null : L.resumen(selTodas()), num = (x) => Fo.formatear(x, cod === "@" ? "General" : Fo.esFecha(cod) ? "General" : cod, {}).t;
    $(".ep-resumen").textContent = s && s.n ? (s.err ? "Hay " + s.err.err + " · " : s.nn ? "Suma: " + num(s.suma) + " · Promedio: " + num(s.prom) + " · Mín.: " + num(s.min) + " · Máx.: " + num(s.max) + " · " : "") + "Cuenta: " + s.n : "";
    dibujar();
  }
  function hojas() {
    const cont = $(".ep-solapas"); cont.replaceChildren(...E.L.hojas.map((h, i) => {
      if (h.estado !== "visible") return null;
      const b = el("button", i === E.L.activa ? "activo" : "", h.nombre); b.type = "button"; b.title = "Doble clic: cambiar el nombre · Clic derecho: más"; if (h.color) b.style.setProperty("--ep-c", h.color);
      b.addEventListener("mousedown", (ev) => { ev.preventDefault(); if (ev.button === 0) irAHoja(i); }); b.addEventListener("dblclick", () => renombrar(i)); b.addEventListener("contextmenu", (ev) => { ev.preventDefault(); irAHoja(i); menuHoja(i, ev.clientX, ev.clientY); });
      return b;
    }).filter(Boolean)); const a = cont.querySelector(".activo"); if (a) a.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function recordarVista() { const s = scroll(); E.vistas.set(E.L.hoja.nombre, { x: s.scrollLeft, y: s.scrollTop, act: E.act, a: E.a, b: E.b, tipo: E.tipo }); }
  function irAHoja(i) {
    if (i === E.L.activa) return; if (E.ed && !puedeApuntar() && !confirmar()) return;
    recordarVista(); E.L.activa = i; E.pinta = null; mostrarHoja();
  }
  function mostrarHoja() { const v = E.vistas.get(E.L.hoja.nombre) || { x: 0, y: 0, act: { f: 0, c: 0 }, a: { f: 0, c: 0 }, b: { f: 0, c: 0 } }; E.otras = []; Object.assign(E, { act: v.act, a: v.a, b: v.b, tipo: v.tipo, tabC: null }); hojas(); extender(); const s = scroll(); s.scrollLeft = v.x; s.scrollTop = v.y; refrescar(); }

  /* ── hacer cambios ───────────────────────────────────────────────────── */
  function hacer(fn) {
    try { const r = fn(); if (r !== false) tocado(); refrescar(); return r; }
    catch (e) { if (!(e instanceof Aviso)) { console.error(e); avisar("No se pudo: " + (e.message || e)); } else avisar(e.message); refrescar(); return false; }
  }
  function tocado() { E.sucio = true; if (E.clip) E.clip.vivo = E.clip.vivo && E.clip.version === E.L.version; cabecera(); hojas(); borradorLuego(); }
  function volver(cual) {
    if (E.ed) return cancelar();
    const hoja = E.L.activa, p = E.L[cual](); if (!p) return avisar(cual === "deshacer" ? "No hay nada para deshacer." : "No hay nada para rehacer.");
    if (E.L.activa !== hoja) mostrarHoja(); if (p.sel) { elegirRango(p.sel); }
    tocado(); refrescar(); avisar((cual === "deshacer" ? "Deshecho: " : "Rehecho: ") + p.nombre.toLowerCase() + ".");
  }
  /** Envuelve cada cambio para que Ctrl+Z vuelva también a donde se estaba. */
  const cambio = (fn, sr) => hacer(() => { const n = E.L.pasos.length, s = sr || sel(), r = fn(); const p = E.L.pasos[E.L.pasos.length - 1]; if (p && E.L.pasos.length >= n) p.sel = p.sel || s; return r; });
  const estilo = (fn, nombre) => { if (E.ed && !confirmar()) return; const p = typeof fn === "function" ? fn : () => fn; return cambio(() => E.L.conEstilo(selTodas(), p, nombre)); };
  const alternar = (k, nombre) => estilo({ [k]: !E.L.estilo(E.act.f, E.act.c)[k] }, nombre);
  const alinear = (k, v) => estilo({ [k]: E.L.estilo(E.act.f, E.act.c)[k] === v ? null : v }, "Alineación");
  function decimales(d) {
    const nf0 = E.L.estilo(E.act.f, E.act.c).nf || "General"; let nf = nf0;
    if (nf === "General") { const v = E.L.valor(E.act.f, E.act.c), n = typeof v === "number" ? (/\.(\d+)/.exec(String(+v.toPrecision(12))) || [0, ""])[1].length : 0, q = lim(n + d, 0, 15); nf = "0" + (q ? "." + "0".repeat(q) : ""); }
    else nf = nf.split(";").map((s) => { const i = s.replace(/"[^"]*"|\\./g, (m) => " ".repeat(m.length)), m = /\.([0#?]+)/.exec(i); if (m) return d > 0 ? s.slice(0, m.index + m[0].length) + "0" + s.slice(m.index + m[0].length) : m[1].length === 1 ? s.slice(0, m.index) + s.slice(m.index + m[0].length) : s.slice(0, m.index + m[0].length - 1) + s.slice(m.index + m[0].length); const u = /0(?!.*0)/.exec(i); return d > 0 && u && !Fo.esFecha(s) ? s.slice(0, u.index + 1) + ".0" + s.slice(u.index + 1) : s; }).join(";");
    if (nf !== nf0) estilo({ nf, nfn: undefined }, "Decimales");
  }
  function bordes(cual) {
    const col = E.colorBorde || "#000000", t = cual === "grueso" ? "medium" : cual === "doble" ? "double" : "thin", b = [t, col];
    cambio(() => E.L.cambiar("Bordes", () => {
      E.L.conEstilo(selTodas(), (e, f, c, r) => {
        if (cual === "nada") return { bo: null }; const o = { ...(e.bo || {}) }, en = { a: f === r.f1, b: f === r.f2, i: c === r.c1, d: c === r.c2 };
        if (cual === "todos") for (const k of "abid") o[k] = b; else if (cual === "contorno" || cual === "grueso") { for (const k of "abid") if (en[k]) o[k] = b; } else if (cual === "doble") { if (en.b) o.b = b; } else if (en[cual]) o[cual] = b;
        return { bo: o };
      }, "Bordes");
      // la misma línea puede estar puesta del lado de la celda vecina
      if (cual === "nada") for (const r of selTodas()) { if (r.f2 >= FN - 1 || r.c2 >= AN - 1) continue; const saca = (q, k) => { if (q.f1 >= 0 && q.c1 >= 0) E.L.conEstilo([q], (e, f, c, _) => (e.bo && e.bo[k] ? { bo: { ...e.bo, [k]: null } } : {})); }; saca({ ...r, f1: r.f1 - 1, f2: r.f1 - 1 }, "b"); saca({ ...r, f1: r.f2 + 1, f2: r.f2 + 1 }, "a"); saca({ ...r, c1: r.c1 - 1, c2: r.c1 - 1 }, "d"); saca({ ...r, c1: r.c2 + 1, c2: r.c2 + 1 }, "i"); }
    }));
  }
  const cuantas = (eje) => { const r = sel(); return [r[eje + "1"], Math.min(r[eje + "2"], r[eje + "1"] + 9999) - r[eje + "1"] + 1]; };
  function insertar(eje) { const [en, n] = cuantas(eje); if ((eje === "f" ? E.tipo === "cols" : E.tipo === "filas") || E.tipo === "todo") return avisar("Elegí las " + (eje === "f" ? "filas" : "columnas") + " donde insertar."); cambio(() => E.L.estructura(eje, en, n)); }
  function quitar(eje) { const [en, n] = cuantas(eje); if ((eje === "f" ? E.tipo === "cols" : E.tipo === "filas") || E.tipo === "todo") return avisar("Elegí las " + (eje === "f" ? "filas" : "columnas") + " a quitar."); cambio(() => E.L.estructura(eje, en, -n)); }
  function ocultar(eje, si) { const r = sel(); let [a, b] = [r[eje + "1"], r[eje + "2"]]; if (!si) { a = Math.max(0, a - 1); b = Math.min(eje === "f" ? Math.max(E.L.hoja.maxF, b === FN - 1 ? 0 : b + 1) : Math.max(E.L.hoja.maxC, b === AN - 1 ? 0 : b + 1), b + 1); const m = E.L.hoja[eje === "f" ? "filas" : "cols"], xs = [...m].filter(([n, o]) => o.o && n >= a && n <= b).map((q) => q[0]); if (!xs.length) return avisar("No hay nada escondido ahí. Elegí las que están a los dos lados."); return cambio(() => E.L.cambiar("Mostrar", () => { for (const n of xs) E.L.medida(eje, n, n, { o: false, fil: false }); })); } cambio(() => E.L.medida(eje, a, b, { o: true })); }
  async function pedirMedida(eje) { const g = V.geo(E.L)[eje], r = sel(), v = await preguntarTexto(eje === "c" ? "Ancho de columna" : "Alto de fila", "En píxeles.", String(Math.round(g.de(r[eje + "1"])))); const n = parseFloat(String(v || "").replace(",", ".")); if (n > 0) cambio(() => E.L.medida(eje, r[eje + "1"], r[eje + "2"], eje === "c" ? { w: lim(n, 4, 1790) } : { h: lim(n, 4, 545), ch: true })); }
  function ajustarAncho(a, b) { cambio(() => E.L.cambiar("Ajustar el ancho", () => { for (let c = a; c <= Math.min(b, E.L.hoja.maxC); c++) { const w = V.anchoJusto(E.L, c); if (w) E.L.medida("c", c, c, { w }); } })); }
  function ajustarAlto(a, b) { cambio(() => E.L.cambiar("Ajustar el alto", () => { for (let f = a; f <= Math.min(b, E.L.hoja.maxF); f++) E.L.medida("f", f, f, { h: null, ch: false }); })); }
  async function unir() { const r = sel(), L = E.L, ya = L.hoja.uniones.some((u) => u.f1 === r.f1 && u.c1 === r.c1 && u.f2 === r.f2 && u.c2 === r.c2); if (!ya && r.f1 === r.f2 && r.c1 === r.c2) return avisar("Elegí dos o más celdas para unir."); if (!ya && L.seriaPerdida(r) && !(await dialogo("¿Unir las celdas?", "Queda sólo lo de la primera celda; lo escrito en las otras se borra.", [[null, "Cancelar"], ["si", "Unir", true]]))) return; cambio(() => L.unir(r)); elegirRango(r); }
  function congelar() { const [a, b] = E.L.hoja.congelar; if (a || b) return cambio(() => E.L.congelar(0, 0)); const r = sel(), f = E.tipo === "cols" ? 0 : E.act.f, c = E.tipo === "filas" ? 0 : E.act.c; if (!f && !c) { cambio(() => E.L.congelar(1, 0)); return avisar("La primera fila queda siempre a la vista. Para otras, elegí la celda de abajo a la derecha de lo que querés dejar fijo."); } const g = V.geo(E.L), s = scroll(); if (g.f.en(f) * E.zoom > s.clientHeight * 0.8 || g.c.en(c) * E.zoom > s.clientWidth * 0.8) return avisar("Quedaría fija casi toda la pantalla. Elegí una celda más cerca del principio."); void r; cambio(() => E.L.congelar(f, c)); }
  function autosuma(fn) {
    if (E.ed) return; const L = E.L, r = sel(), es = P.funciones.find((x) => x.en === fn).es, num = (f, c) => f >= 0 && c >= 0 && typeof L.valor(f, c) === "number";
    if (r.f1 !== r.f2 && !E.tipo) { let f = r.f2, f2 = r.f2 - 1, vacia = true; for (let c = r.c1; c <= r.c2; c++) if (L.valor(r.f2, c) != null) vacia = false; if (!vacia) { f = r.f2 + 1; f2 = r.f2; for (let c = r.c1; c <= r.c2; c++) if (L.valor(f, c) != null) return avisar("Debajo de lo elegido ya hay algo escrito."); } cambio(() => L.cambiar("Autosuma", () => { for (let c = r.c1; c <= r.c2; c++) L.poner(f, c, "=" + es + "(" + P.nombreRango({ f1: r.f1, c1: c, f2, c2: c }) + ")"); })); return; }
    const { f, c } = E.act; let q = null; if (num(f - 1, c)) { let a = f - 1; while (num(a - 1, c)) a--; q = { f1: a, c1: c, f2: f - 1, c2: c }; } else if (num(f, c - 1)) { let a = c - 1; while (num(f, a - 1)) a--; q = { f1: f, c1: a, f2: f, c2: c - 1 }; }
    empezar("=" + es + "(" + (q ? P.nombreRango(q) : "") + ")", true); const t = foco(), p = t.value.length - 1; t.setSelectionRange(q ? es.length + 2 : p, p); if (q) E.apunta = { i: es.length + 2, j: p, a: { f: q.f1, c: q.c1 }, b: { f: q.f2, c: q.c2 } };
  }

  /* ── escribir en una celda ───────────────────────────────────────────── */
  const foco = () => (E.ed && E.ed.barra ? $(".ep-escrito") : $(".ep-celda"));
  function enfocar() { const t = foco(); if (t && document.activeElement !== t && !E.dialogo) t.focus({ preventScroll: true }); }
  function empezar(texto, editar, barra) {
    if (E.ed) return; E.ed = { f: E.act.f, c: E.act.c, h: E.L.activa, editar: !!editar, barra: !!barra, texto }; E.apunta = null; E.pincel = null;
    const t = $(".ep-celda"), b = $(".ep-escrito"); if (t.value !== texto) t.value = texto; if (b.value !== texto) b.value = texto;
    enfocar(); if (editar && !barra) t.setSelectionRange(texto.length, texto.length); ver(E.act); sugerir(); dibujar();
  }
  function escribiendo(t) { E.ed.texto = t.value; const o = t.classList.contains("ep-celda") ? $(".ep-escrito") : $(".ep-celda"); o.value = t.value; E.apunta = null; sugerir(); dibujar(); }
  function terminar() { const h = E.ed.h; E.ed = null; E.apunta = null; cerrarSug(); $(".ep-celda").value = ""; if (E.L.activa !== h) { E.L.activa = h; mostrarHoja(); } enfocar(); }
  function cancelar() { if (!E.ed) return; terminar(); refrescar(); }
  /** Deja lo escrito en la celda. false = está mal y sigue editando. */
  function confirmar(todas) {
    if (!E.ed) return true; const L = E.L, { f, c, h } = E.ed; let t = E.ed.texto;
    if (t[0] === "=") { const s = t.replace(/"[^"]*"/g, ""), ab = (s.match(/\(/g) || []).length - (s.match(/\)/g) || []).length; if (ab > 0 && !/"[^"]*$/.test(t.replace(/"[^"]*"/g, ""))) t += ")".repeat(ab); }
    if (t === L.paraEditar(f, c, h) && !todas) { terminar(); refrescar(); return true; }
    const s0 = { f1: f, c1: c, f2: f, c2: c };
    try {
      const n = L.pasos.length;
      if (todas) { const rs = selTodas(); L.cambiar("Escribir", () => { L.poner(f, c, t, h); const x = L.celda(f, c, h); for (const r of rs) { if ((r.f2 - r.f1 + 1) * (r.c2 - r.c1 + 1) > 200000) throw new Aviso("Es demasiado para escribir de una vez."); for (let a = r.f1; a <= r.f2; a++) for (let b = r.c1; b <= r.c2; b++) if (a !== f || b !== c) L.poner(a, b, x && x.f != null ? "=" + P.aUsuario(P.desplazar(x.f, a - f, b - c)) : t); } }); }
      else L.poner(f, c, t, h);
      if (L.pasos.length > n || L.pasos.length) L.pasos[L.pasos.length - 1].sel = s0;
      const m = L.hojas[h].filas.get(f); if (m && m.h != null && !m.ch && !m.o && (L.estilo(f, c, h).aj || (L.estilo(f, c, h).tam || 11) > 11)) { const p = L.pasos[L.pasos.length - 1], W = L.hojas[h]; if (W.filas !== p.hojas[h].filas) { const { h: _, ...q } = m; W.filas.set(f, q); } }
      if (/\n/.test(t) && !L.estilo(f, c, h).aj) L.cambiar("Escribir", () => { const a = L.activa; L.activa = h; L.conEstilo([s0], () => ({ aj: true })); L.activa = a; });
    } catch (e) { if (!(e instanceof Aviso)) console.error(e); avisar(e.message || String(e)); enfocar(); return false; }
    terminar(); tocado(); refrescar();
    const v = L.valor(f, c, h); if (P.esFallo(v) && v.err === "#CICLO!") avisar("La fórmula de " + P.nombreCelda(f, c) + " se usa a sí misma (referencia circular)."); else if (P.esFallo(v) && v.err === "#NAME?") avisar("LOW no conoce algo de esa fórmula: revisá el nombre de la función o del rango."); else avisar("");
    return true;
  }
  /* apuntar celdas con el mouse o las flechas mientras se escribe una fórmula */
  function puedeApuntar() { if (!E.ed || E.ed.texto[0] !== "=") return false; if (E.apunta) return true; const t = foco(), s = t.value.slice(0, t.selectionStart).replace(/\s+$/, ""); return (s.replace(/"[^"]*"/g, "").match(/"/g) || []).length === 0 && /[=(;:+\-*/^&<>]$/.test(s); }
  function apuntar(a, b, tipo) {
    const t = foco(), p = E.apunta || { i: t.selectionStart, j: t.selectionEnd }; const r = rangoDe(a, b, tipo); let n = tipo === "cols" ? P.letra(r.c1) + ":" + P.letra(r.c2) : tipo === "filas" ? r.f1 + 1 + ":" + (r.f2 + 1) : (a.f === b.f && a.c === b.c) ? P.nombreCelda(a.f, a.c) : P.nombreRango(r);
    if (E.L.activa !== E.ed.h) n = P.comillaHoja(E.L.hoja.nombre) + n;
    t.value = t.value.slice(0, p.i) + n + t.value.slice(p.j); t.setSelectionRange(p.i + n.length, p.i + n.length); escribiendo(t); E.apunta = { i: p.i, j: p.i + n.length, a: { ...a }, b: { ...b } }; ver(b); enfocar();
  }
  const RE_REF = /("[^"]*"?)|((?:'(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!)?(?<![\p{L}\p{N}_.$])(\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3})(?![\p{L}\p{N}_(.!])/gu;
  function refsEscritas() {
    if (!E.ed || E.ed.texto[0] !== "=") return []; const out = [], ya = new Map();
    for (const m of E.ed.texto.matchAll(RE_REF)) { if (m[1] != null) continue; const r = P.leerRango(m[3].toUpperCase().replace(/\$/g, "")) || (/:/.test(m[3]) ? (() => { const [a, b] = m[3].toUpperCase().replace(/\$/g, "").split(":").map(P.numeroCol); return { f1: 0, f2: FN - 1, c1: Math.min(a, b), c2: Math.max(a, b) }; })() : null); if (!r || r.c2 >= AN) continue; const n = m[2] ? m[2].slice(0, -1).replace(/^'|'$/g, "").replace(/''/g, "'").toLowerCase() : null, h = n == null ? E.ed.h : E.L.hojas.findIndex((x) => x.nombre.toLowerCase() === n); const k = h + "!" + P.nombreRango(r); if (!ya.has(k)) { ya.set(k, 1); out.push({ r, h, color: TINTAS[out.length % TINTAS.length] }); } }
    return out;
  }
  /* las funciones, a medida que se escribe */
  function cerrarSug() { if (E.sug) { E.sug.n.remove(); E.sug = null; } }
  function sugerir() {
    cerrarSug(); if (!E.ed || E.ed.texto[0] !== "=") return; const t = foco(), s = t.value.slice(0, t.selectionStart); if ((s.match(/"/g) || []).length % 2) return;
    const m = /(?:^=|[=(;:+\-*/^&<>\s])([\p{L}][\p{L}\p{N}.]*)$/u.exec(s), caja = t.getBoundingClientRect(), n = el("div", "ep-menu ep-sug"), plano = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase(); let ops = [];
    if (m && !/^\$?[A-Z]{1,3}\$?\d+$/i.test(m[1])) { const q = plano(m[1]); ops = P.funciones.filter((x) => plano(x.es).startsWith(q) || (q.length > 2 && x.en.startsWith(q))).slice(0, 9); }
    if (ops.length) { ops.forEach((x, i) => { const b = el("button", i ? "" : "elegida", x.es); b.type = "button"; if (FIRMAS[x.es]) b.append(el("kbd", "", FIRMAS[x.es])); b.addEventListener("mousedown", (ev) => { ev.preventDefault(); E.sug.k = i; aceptarSug(); }); n.append(b); }); E.sug = { n, ops, k: 0, largo: m[1].length }; }
    else { let d = 0, i = s.length - 1; for (; i >= 0; i--) { if (s[i] === ")") d++; else if (s[i] === "(") { if (!d) break; d--; } } const g = i > 0 && /([\p{L}][\p{L}\p{N}.]*)$/u.exec(s.slice(0, i)), f = g && P.funciones.find((x) => plano(x.es) === plano(g[1])), k = f && FIRMAS[Object.keys(FIRMAS).find((q) => plano(q) === plano(f.es))]; if (!k) return; n.append(el("div", "ep-nota", f.es + "(" + k + ")")); E.sug = { n, ops: [], k: 0 }; }
    E.panel.append(n); n.style.left = Math.min(caja.left, innerWidth - n.offsetWidth - 8) + "px"; n.style.top = (caja.bottom + n.offsetHeight + 6 > innerHeight ? caja.top - n.offsetHeight - 4 : caja.bottom + 4) + "px";
  }
  function aceptarSug() { const t = foco(), { ops, k, largo } = E.sug, p = t.selectionStart, n = ops[k].es + "(", sin = FIRMAS[ops[k].es] === ""; t.value = t.value.slice(0, p - largo) + n + (sin ? ")" : "") + t.value.slice(p); const q = p - largo + n.length + (sin ? 1 : 0); t.setSelectionRange(q, q); escribiendo(t); enfocar(); }

  /* ── el teclado ──────────────────────────────────────────────────────── */
  function tecla(ev) {
    if (E.dialogo) { if (ev.key === "Escape") { ev.preventDefault(); E.dialogo(null); } else if (ev.key === "Enter" && ev.target.matches("input:not([type=checkbox])")) { ev.preventDefault(); E.dialogo("si"); } return; }
    const t = ev.target, k = ev.key, ctrl = ev.ctrlKey || ev.metaKey, kk = k.toLowerCase(), hacerlo = (fn) => { ev.preventDefault(); fn(); };
    if (E.menu) { if (k === "Escape") return hacerlo(cerrarMenu); if ((k === "ArrowDown" || k === "ArrowUp") && !t.matches("input")) { const bs = [...E.menu.querySelectorAll("button:not([disabled])")], i = bs.indexOf(document.activeElement); return hacerlo(() => bs[(i + (k === "ArrowDown" ? 1 : -1) + bs.length) % bs.length]?.focus()); } if (E.menu.contains(t)) { if (k === "Enter" && t.matches("input") && E.menu.aplicar) hacerlo(E.menu.aplicar); return; } cerrarMenu(); }
    if (ctrl && !ev.altKey) {
      const g = { s: () => (confirmar() ? guardar(!!ev.shiftKey) : 0), o: abrirArchivo, p: () => (confirmar() ? imprimir() : 0), n: nuevo, f: () => abrirBuscar(false), h: () => abrirBuscar(true), l: () => abrirBuscar(true) }[kk]; if (g && !(kk === "l" && ev.shiftKey)) return hacerlo(g);
    }
    if (t.matches(".ep-nombre")) { if (k === "Enter") hacerlo(() => irA(t.value)); else if (k === "Escape") hacerlo(() => { enfocar(); refrescar(); }); return; }
    const barra = t.matches(".ep-escrito"), celda = t.matches(".ep-celda"); if (!barra && !celda) { if (k === "Escape") hacerlo(() => { cerrarBuscar(); enfocar(); }); else if (k === "Enter" && t.matches(".ed-que")) hacerlo(() => buscar(ev.shiftKey)); else if (k === "Enter" && t.matches(".ed-por")) hacerlo(() => reemplazar(false)); return; }
    if (E.ed) {
      if (E.sug && E.sug.ops.length) { if (k === "Tab" || (k === "Enter" && E.sug.movida)) return hacerlo(aceptarSug); if (k === "ArrowDown" || k === "ArrowUp") return hacerlo(() => { E.sug.movida = true; E.sug.k = (E.sug.k + (k === "ArrowDown" ? 1 : -1) + E.sug.ops.length) % E.sug.ops.length; [...E.sug.n.children].forEach((b, i) => b.classList.toggle("elegida", i === E.sug.k)); }); }
      if (k === "Escape") return hacerlo(cancelar);
      if (k === "Enter" && ev.altKey) return hacerlo(() => { t.setRangeText("\n", t.selectionStart, t.selectionEnd, "end"); escribiendo(t); });
      if (k === "Enter" && ctrl) return hacerlo(() => confirmar(true));
      if (k === "Enter") return hacerlo(() => { if (confirmar()) seguir(ev.shiftKey ? -1 : 1, 0); }); if (k === "Tab") return hacerlo(() => { if (confirmar()) seguir(0, ev.shiftKey ? -1 : 1); });
      if (k === "F4") return hacerlo(() => anclar(t)); if (k === "F2") return hacerlo(() => { E.ed.editar = !E.ed.editar; });
      const fl = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
      if (fl && !E.ed.editar && !barra) { if (puedeApuntar()) return hacerlo(() => { const p = E.apunta || { a: { f: E.ed.f, c: E.ed.c }, b: { f: E.ed.f, c: E.ed.c } }, q = { f: lim(p.b.f + fl[0], 0, FN - 1), c: lim(p.b.c + fl[1], 0, AN - 1) }; apuntar(ev.shiftKey ? p.a : q, q); }); return hacerlo(() => { if (confirmar()) mover(...fl); }); }
      return;
    }
    if (barra) return;               // recién enfocada: al escribir empieza a editar
    if (ctrl && !ev.altKey) {
      if (kk === "z" || kk === "y") return hacerlo(() => volver(kk === "y" || ev.shiftKey ? "rehacer" : "deshacer"));
      if (/^[cxv]$/.test(kk)) { if (kk === "v" && ev.shiftKey) hacerlo(() => pegarEspecial("valores")); return; }     // los maneja el evento de copiar o pegar
      const f = { b: () => alternar("b", "Negrita"), n: () => alternar("b", "Negrita"), i: () => alternar("i", "Cursiva"), u: () => alternar("u", "Subrayado"), "5": () => alternar("k", "Tachado"), a: () => elegirTodo(), e: () => elegirTodo(), d: () => rellenarHacia("f"), r: () => rellenarHacia("c"), j: () => rellenarHacia("f"),
        "+": () => (E.tipo === "cols" ? insertar("c") : insertar("f")), "-": () => (E.tipo === "cols" ? quitar("c") : quitar("f")), "1": () => formatoPropio(), ";": () => escribirHoy(), ",": () => escribirHoy(), home: () => { const [f, c] = E.L.hoja.congelar, s = scroll(); s.scrollLeft = s.scrollTop = 0; elegir({ f, c }); }, l: () => filtro(), "9": () => ocultar("f", true), "0": () => ocultar("c", true) }[kk];
      if (kk === "end") return hacerlo(() => elegir({ f: Math.max(0, E.L.hoja.maxF), c: Math.max(0, E.L.hoja.maxC) })); if (k === " ") return hacerlo(() => elegir(E.act, E.b, { tipo: "cols", quieta: true }));
      if (k === "PageDown" || k === "PageUp") return hacerlo(() => { const n = E.L.hojas.length, d = k === "PageDown" ? 1 : -1; for (let i = E.L.activa + d; i >= 0 && i < n; i += d) if (E.L.hojas[i].estado === "visible") return irAHoja(i); });
      if (f) return hacerlo(f);
    }
    const flecha = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
    if (flecha && ev.altKey && k === "ArrowDown") return hacerlo(() => { const i = E.L.filtroEn(E.act.f, E.act.c); if (i >= 0) menuFiltro(i, E.act.c - E.L.hoja.filtros[i].r.c1); });
    if (flecha) { if (!ev.shiftKey) E.tabC = null; return hacerlo(() => mover(flecha[0], flecha[1], ev)); }
    if (k === "PageDown" || k === "PageUp") return hacerlo(() => { const v = vista(), n = Math.max(1, Math.floor((v.h - v.fy) / (E.L.hoja.alto * E.zoom)) - 1); mover(k === "PageDown" ? n : -n, 0, { shiftKey: ev.shiftKey }); });
    if (k === "Home") return hacerlo(() => (ev.shiftKey ? elegir(E.a, { f: E.b.f, c: 0 }, { quieta: true }) : elegir({ f: E.act.f, c: 0 })));
    if (k === "Enter") return hacerlo(() => seguir(ev.shiftKey ? -1 : 1, 0)); if (k === "Tab") return hacerlo(() => seguir(0, ev.shiftKey ? -1 : 1));
    if (k === "F2") return hacerlo(() => empezar(E.L.paraEditar(E.act.f, E.act.c), true)); if (k === "Delete") return hacerlo(() => cambio(() => E.L.borrar(selTodas()))); if (k === "Backspace") return hacerlo(() => empezar("", false));
    if (k === "Escape") return hacerlo(() => { E.clip = null; E.pincel = null; cerrarBuscar(); refrescar(); }); if (k === " " && ev.shiftKey) return hacerlo(() => elegir(E.act, E.b, { tipo: "filas", quieta: true }));
    if (k === "ContextMenu" || (k === "F10" && ev.shiftKey)) return hacerlo(() => { const v = vista(), r = v.rect(sel()), b = scroll().getBoundingClientRect(); menuCelda(b.left + lim(r.x, 0, v.w - 100) + 20, b.top + lim(r.y, 0, v.h - 60) + 20); });
  }
  function elegirTodo() { const r = E.L.region(E.act.f, E.act.c), s = sel(); if ((r.f1 === r.f2 && r.c1 === r.c2) || (s.f1 === r.f1 && s.f2 === r.f2 && s.c1 === r.c1 && s.c2 === r.c2)) elegir({ f: 0, c: 0 }, { f: 0, c: 0 }, { tipo: "todo", noVer: true, quieta: true }); else elegir({ f: r.f1, c: r.c1 }, { f: r.f2, c: r.c2 }, { quieta: true, noVer: true }); }
  function anclar(t) {      // F4: A1 → $A$1 → A$1 → $A1
    const p = t.selectionStart; for (const m of t.value.matchAll(/\$?([A-Za-z]{1,3})\$?(\d{1,7})(?![\p{L}\p{N}(])/gu)) { if (p < m.index || p > m.index + m[0].length) continue; const a = m[0].startsWith("$"), b = m[0].slice(1).includes("$"), n = !a && !b ? `$${m[1]}$${m[2]}` : a && b ? `${m[1]}$${m[2]}` : b ? `$${m[1]}${m[2]}` : m[1] + m[2]; t.setRangeText(n, m.index, m.index + m[0].length, "end"); escribiendo(t); return; }
  }
  function rellenarHacia(eje) { const r = sel(); if (r[eje + "1"] === r[eje + "2"]) { if (!r[eje + "1"]) return; const o = { ...r, [eje + "1"]: r[eje + "1"] - 1, [eje + "2"]: r[eje + "1"] - 1 }; return cambio(() => E.L.rellenar(o, { ...r, [eje + "1"]: r[eje + "1"] - 1 }, true)); } const d = { ...r, f2: Math.min(r.f2, Math.max(E.L.hoja.maxF, r.f1)), c2: Math.min(r.c2, Math.max(E.L.hoja.maxC, r.c1)) }; cambio(() => E.L.rellenar({ ...d, [eje + "2"]: d[eje + "1"] }, d, true)); }
  function escribirHoy() { const d = new Date(), t = [d.getDate(), d.getMonth() + 1].map((x) => String(x).padStart(2, "0")).join("/") + "/" + d.getFullYear(); empezar(t, true); }
  function irA(q) {
    q = q.trim(); let h = E.L.activa, r = null; const m = /^(?:'((?:[^']|'')+)'|([^'!]+))!(.+)$/.exec(q); if (m) { const n = (m[1] || m[2]).replace(/''/g, "'").toLowerCase(); h = E.L.hojas.findIndex((x) => x.nombre.toLowerCase() === n); q = m[3]; }
    const n = E.L.nombres.find((x) => x.n.toLowerCase() === q.toLowerCase() && !/^_xlnm/.test(x.n)); if (n && !m) return irA(n.f.replace(/\$/g, "") + " ");
    r = P.leerRango(q.toUpperCase().replace(/\$/g, "")); if (!r || h < 0 || r.f2 >= FN || r.c2 >= AN) { avisar("No existe «" + q + "»: escribí una celda (C15), un rango (A1:C15) o un nombre."); return; }
    if (h !== E.L.activa) irAHoja(h); elegirRango(r); enfocar();
  }

  /* ── el mouse ────────────────────────────────────────────────────────── */
  function dondeEsta(ev) {
    const b = scroll().getBoundingClientRect(), x = ev.clientX - b.left, y = ev.clientY - b.top, v = vista(), p = { x, y, v, f: v.aFila(Math.max(y, v.ch)), c: v.aCol(Math.max(x, v.cw)) };
    if (x < v.cw && y < v.ch) return { ...p, q: "todo" };
    const orilla = (e, n, pos) => { for (const k of [n, n - 1]) if (k >= 0 && Math.abs(v._fin(e, k) - pos) <= 4 && (k >= (e === "c" ? v.cc : v.cf) || pos <= (e === "c" ? v.fx : v.fy) + 4)) { let u = k; while (u + 1 < 1e6 && escondida(e, u + 1) && k === n) { u++; } return k; } return null; };
    if (y < v.ch) { const k = orilla("c", p.c, x); return k != null ? { ...p, q: "ancho", c: k } : { ...p, q: "col" }; }
    if (x < v.cw) { const k = orilla("f", p.f, y); return k != null ? { ...p, q: "alto", f: k } : { ...p, q: "fila" }; }
    if (!E.ed && !E.otras.length) { const r = v.rect(sel()); if (Math.abs(x - (r.x + r.w)) <= 5 && Math.abs(y - (r.y + r.h)) <= 5 && E.tipo !== "todo") return { ...p, q: "rellenar" }; }
    for (let i = 0; i < E.L.hoja.filtros.length; i++) { const r = E.L.hoja.filtros[i].r; if (p.f === r.f1 && p.c >= r.c1 && p.c <= r.c2) { const k = V.botonFiltro(v, p.f, p.c); if (k && x >= k.x - 1 && x <= k.x + k.w + 1 && y >= k.y - 1 && y <= k.y + k.h + 1) return { ...p, q: "filtro", i, col: p.c - r.c1 }; } }
    return { ...p, q: "celda" };
  }
  function arrastrar(alMover, alSoltar) {
    let ult = null, reloj = setInterval(() => { if (!ult) return; const b = scroll().getBoundingClientRect(), s = scroll(), dx = ult.clientX > b.right - 14 ? 1 : ult.clientX < b.left + 30 ? -1 : 0, dy = ult.clientY > b.bottom - 14 ? 1 : ult.clientY < b.top + 14 ? -1 : 0; if (dx || dy) { extender(); s.scrollLeft += dx * 30; s.scrollTop += dy * 30; alMover(ult); } }, 50);
    const m = (ev) => { ult = ev; alMover(ev); }, u = (ev) => { clearInterval(reloj); global.removeEventListener("mousemove", m, true); global.removeEventListener("mouseup", u, true); alSoltar && alSoltar(ev); };
    global.addEventListener("mousemove", m, true); global.addEventListener("mouseup", u, true);
  }
  function alApretar(ev) {
    const s = scroll(); if (ev.clientX - s.getBoundingClientRect().left > s.clientWidth || ev.clientY - s.getBoundingClientRect().top > s.clientHeight) return;   // las barras de desplazamiento
    ev.preventDefault(); cerrarMenu(); const p = dondeEsta(ev), der = ev.button === 2; if (ev.button === 1) return;
    if (!der && p.q === "ancho") return medirArrastrando("c", p, ev); if (!der && p.q === "alto") return medirArrastrando("f", p, ev);
    const tipo = { col: "cols", fila: "filas", todo: "todo" }[p.q] || null, aca = { f: p.f, c: p.c };
    if (E.ed && !der && puedeApuntar() && !(E.L.activa === E.ed.h && !tipo && p.f === E.ed.f && p.c === E.ed.c)) { const a = ev.shiftKey && E.apunta ? E.apunta.a : aca; apuntar(a, aca, tipo); return arrastrar((e) => { const q = dondeEsta(e); if (q.f !== E.apunta.b.f || q.c !== E.apunta.b.c) apuntar(a, { f: q.f, c: q.c }, tipo); }); }
    if (E.ed && !confirmar()) return; enfocar(); E.tabC = null;
    if (der) { const r = selTodas().some((q) => p.f >= q.f1 && p.f <= q.f2 && p.c >= q.c1 && p.c <= q.c2) && (!tipo || E.tipo === tipo || E.tipo === "todo"); if (!r) elegir(aca, aca, { tipo, noVer: true }); return; }
    if (p.q === "filtro") { elegir(aca, aca, { noVer: true }); return menuFiltro(p.i, p.col); }
    if (p.q === "rellenar") {
      const o = sel(); let d = null; if (ev.detail > 1) return rellenarSolo(o);
      return arrastrar((e) => { const q = dondeEsta(e), ff = q.f > o.f2 ? q.f - o.f2 : q.f < o.f1 ? o.f1 - q.f : 0, cc = q.c > o.c2 ? q.c - o.c2 : q.c < o.c1 ? o.c1 - q.c : 0; d = !ff && !cc ? null : (ff >= cc && E.tipo !== "cols") || E.tipo === "filas" ? { ...o, f1: Math.min(o.f1, q.f), f2: Math.max(o.f2, q.f) } : { ...o, c1: Math.min(o.c1, q.c), c2: Math.max(o.c2, q.c) }; E.estira = d; dibujar(); }, (e) => { E.estira = null; if (d) { cambio(() => E.L.rellenar(o, d, !!e.ctrlKey)); elegir({ f: d.f1, c: d.c1 }, { f: d.f2, c: d.c2 }, { quieta: true, noVer: true }); } dibujar(); });
    }
    if (ev.shiftKey) elegir(E.a, aca, { quieta: true, tipo, noVer: true }); else if (ev.ctrlKey) { E.otras.push(sel()); elegir(aca, aca, { suma: true, tipo, noVer: true }); } else elegir(aca, aca, { tipo, noVer: true });
    const a = { ...E.a }; arrastrar((e) => { const q = dondeEsta(e); if (q.f !== E.b.f || q.c !== E.b.c) elegir(a, { f: q.f, c: q.c }, { suma: true, quieta: true, tipo, noVer: true }); }, () => { if (E.pincel) usarPincel(); });
  }
  function medirArrastrando(eje, p, ev) {
    const n = eje === "c" ? p.c : p.f, r = sel(), varias = (eje === "c" ? E.tipo === "cols" : E.tipo === "filas") && n >= r[eje + "1"] && n <= r[eje + "2"], [a, b] = varias ? [r[eje + "1"], r[eje + "2"]] : [n, n];
    if (ev.detail > 1) return eje === "c" ? ajustarAncho(a, b) : ajustarAlto(a, b);
    const g = V.geo(E.L)[eje].de(n), x0 = eje === "c" ? ev.clientX : ev.clientY; let m = null;
    const guia = el("div"); Object.assign(guia.style, { position: "absolute", background: acento(), zIndex: 3, pointerEvents: "none" }); $(".ep-malla").append(guia);
    const poner = () => { const v = vista(), q = (eje === "c" ? v.X(n) : v.Y(n)) + (m == null ? g : m) * E.zoom; Object.assign(guia.style, eje === "c" ? { left: q - 1 + "px", top: 0, width: "1px", height: "100%" } : { top: q - 1 + "px", left: 0, height: "1px", width: "100%" }); }; poner();
    arrastrar((e) => { m = lim(Math.round(g + ((eje === "c" ? e.clientX : e.clientY) - x0) / E.zoom), 0, eje === "c" ? 1790 : 545); avisar((eje === "c" ? "Ancho: " : "Alto: ") + m + " px"); poner(); }, () => { guia.remove(); if (m != null && m !== Math.round(g)) cambio(() => E.L.medida(eje, a, b, m === 0 ? { o: true } : eje === "c" ? { w: m, o: false } : { h: m, ch: true, o: false })); avisar(""); });
  }
  function rellenarSolo(o) { const L = E.L, hay = (f, c) => c >= 0 && L.valor(f, c) != null, c = hay(o.f2 + 1, o.c1 - 1) ? o.c1 - 1 : hay(o.f2 + 1, o.c2 + 1) ? o.c2 + 1 : null; if (c == null) return; let f = o.f2; while (hay(f + 1, c)) f++; cambio(() => L.rellenar(o, { ...o, f2: f })); elegir({ f: o.f1, c: o.c1 }, { f, c: o.c2 }, { quieta: true, noVer: true }); }
  function alPasar(ev) {
    if (ev.buttons) return; const p = dondeEsta(ev), s = scroll(); s.style.cursor = { ancho: "col-resize", alto: "row-resize", col: "s-resize", fila: "e-resize", rellenar: "crosshair", filtro: "pointer" }[p.q] || (E.pincel ? "copy" : "cell");
    const c = p.q === "celda" && E.L.hoja.comentarios.find((x) => x[0] === p.f && x[1] === p.c); const t = c ? c[2] : ""; if (s.title !== t) s.title = t;
  }

  /* ── copiar y pegar ──────────────────────────────────────────────────── */
  const tsv = (c) => c.texto.map((r) => r.map((t) => (/[\t\n"]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t)).join("\t")).join("\r\n");
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  function css(e, k) {
    k = k || 1; let s = ""; if (e.b) s += "font-weight:bold;"; if (e.i) s += "font-style:italic;"; if (e.u || e.k) s += "text-decoration:" + (e.u ? "underline " : "") + (e.k ? "line-through" : "") + ";"; if (e.color) s += "color:" + e.color + ";"; if (e.fondo) s += "background:" + e.fondo + ";"; s += "font-family:" + (e.fuente || "Calibri").replace(/["';<>]/g, "") + ",Calibri,Carlito,Arial,sans-serif;font-size:" + ((e.tam || 11) * k).toFixed(2) + "pt;";
    if (e.ah && /^(left|center|right|justify)$/.test(e.ah)) s += "text-align:" + e.ah + ";"; s += "vertical-align:" + (e.av === "top" ? "top" : e.av === "center" ? "middle" : "bottom") + ";"; if (e.aj) s += "white-space:pre-wrap;"; for (const [q, n] of [["a", "top"], ["b", "bottom"], ["i", "left"], ["d", "right"]]) if (e.bo && e.bo[q]) s += `border-${n}:${{ medium: "1.5pt solid", thick: "2.2pt solid", double: "2.2pt double", dashed: "0.7pt dashed", dotted: "0.7pt dotted", hair: "0.4pt dotted" }[e.bo[q][0]] || "0.7pt solid"} ${e.bo[q][1]};`; return s;
  }
  function alCopiar(ev, cortar) {
    if (E.ed || !ev.clipboardData) return; ev.preventDefault(); if (E.otras.length) return avisar("Se copia de a un rango por vez.");
    try { const c = E.L.copiar(sel(), cortar); c.vivo = true; c.tsv = tsv(c); ev.clipboardData.setData("text/plain", c.tsv); if (c.celdas.length * c.nc < 20000) ev.clipboardData.setData("text/html", "<table>" + c.celdas.map((r, i) => "<tr>" + r.map((o, j) => `<td style="${esc(css(E.L.estilos[o.s] || {}))}">${esc(c.texto[i][j]).replace(/\n/g, "<br>")}</td>`).join("") + "</tr>").join("") + "</table>"); E.clip = c; avisar(""); dibujar(); } catch (e) { avisar(e.message); }
  }
  function alPegar(ev) { if (E.ed) return; ev.preventDefault(); pegarTexto(ev.clipboardData ? ev.clipboardData.getData("text/plain") : ""); }
  const igual = (a, b) => a.replace(/\r\n?/g, "\n").replace(/\n+$/, "") === b.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  function pegarTexto(t, modo) {
    const d = sel(); if (E.clip && (igual(E.clip.tsv, t) || !t)) { const c = E.clip; let r; if (cambio(() => { r = E.L.pegar(c, d, modo); }) !== false && r) { elegirRango(r); if (c.cortar) E.clip = null; else { c.version = E.L.version; } } return dibujar(); }
    if (!t) return avisar("No hay nada para pegar (o no es texto)."); const filas = []; let f = [""], com = false; t = t.replace(/\r\n?/g, "\n").replace(/\n$/, "");
    for (let i = 0; i < t.length; i++) { const x = t[i]; if (com) { if (x === '"') { if (t[i + 1] === '"') { f[f.length - 1] += '"'; i++; } else com = false; } else f[f.length - 1] += x; } else if (x === '"' && f[f.length - 1] === "" && t.indexOf('"', i + 1) > 0) com = true; else if (x === "\t") f.push(""); else if (x === "\n") { filas.push(f); f = [""]; } else f[f.length - 1] += x; } filas.push(f);
    let r; if (filas.length === 1 && filas[0].length === 1 && (d.f1 !== d.f2 || d.c1 !== d.c2) && (d.f2 - d.f1 + 1) * (d.c2 - d.c1 + 1) < 50000) { const m = Array.from({ length: d.f2 - d.f1 + 1 }, () => Array(d.c2 - d.c1 + 1).fill(filas[0][0])); if (cambio(() => { r = E.L.pegarTexto(m, d); }) !== false && r) elegirRango(r); return; }
    if (cambio(() => { r = E.L.pegarTexto(filas, d); }) !== false && r) elegirRango(r);
  }
  async function delPortapapeles() { try { return await navigator.clipboard.readText(); } catch (_) { return null; } }
  async function pegarEspecial(modo) { if (modo === "todo") { const t = await delPortapapeles(); if (t == null && !E.clip) return avisar("Pegá con Ctrl+V."); return pegarTexto(t || ""); } if (!E.clip) { if (modo === "valores") { const t = await delPortapapeles(); if (t) return pegarTexto(t); } return avisar("Primero copiá celdas de esta planilla."); } const c = E.clip; if (c.cortar) return avisar("Con «Cortar» se pega todo: usá «Copiar»."); const d = sel(); let r; if (cambio(() => { r = E.L.pegar(c, d, modo); }) !== false && r) elegirRango(r); }
  function copiarBoton(cortar) { enfocar(); document.execCommand(cortar ? "cut" : "copy"); }
  function usarPincel() { const c = E.pincel; E.pincel = null; if (c) { const d = sel(); cambio(() => { E.L.pegar(c, d, "formato"); }); } }

  /* ── ordenar, filtrar, buscar ────────────────────────────────────────── */
  function queOrdenar() { const s = sel(), sola = s.f1 === s.f2 && s.c1 === s.c2; let r = sola || E.tipo ? null : s; if (!r) { const k = E.L.filtroEn(E.act.f, E.act.c); r = k >= 0 ? E.L.hoja.filtros[k].r : E.L.region(E.act.f, E.act.c); const t = E.L.hoja.tablas.find((x) => E.act.f >= x.r.f1 && E.act.f <= x.r.f2 && E.act.c >= x.r.c1 && E.act.c <= x.r.c2); if (t) r = { ...t.r, f2: t.r.f2 - (t.tot || 0) }; } return { r, cab: E.L.tieneEncabezado(r) }; }
  function ordenar(desc) { if (E.ed && !confirmar()) return; const { r, cab } = queOrdenar(), d = { ...r, f1: r.f1 + (cab ? 1 : 0) }; if (d.f1 >= d.f2) return avisar("No hay nada para ordenar acá."); if (cambio(() => E.L.ordenar(d, [{ c: lim(E.act.c, r.c1, r.c2), desc }]), d) !== false) avisar("Ordenado por la columna " + P.letra(E.act.c) + (cab ? " (la primera fila es el encabezado)." : ".")); }
  async function ordenarPor() {
    if (E.ed && !confirmar()) return; const { r, cab } = queOrdenar(); if (r.f1 === r.f2) return avisar("No hay nada para ordenar acá."); const cuerpo = el("div"), g = el("div", "ep-orden"), c = el("input"); c.type = "checkbox"; c.checked = cab; const l = el("label", "", " La primera fila es el encabezado"); l.prepend(c); const filas = [];
    const nombres = () => { for (const [s] of filas) { const v = s.value; s.replaceChildren(); const o0 = el("option", "", "—"); o0.value = ""; s.append(o0); for (let k = r.c1; k <= Math.min(r.c2, r.c1 + 200); k++) { const o = el("option", "", (c.checked && E.L.texto(r.f1, k).t.trim()) || "Columna " + P.letra(k)); o.value = String(k); s.append(o); } s.value = v; } };
    ["Ordenar por", "Después por", "Y después por"].forEach((t, i) => { const s = el("select"), d = el("select"); for (const [v, x] of [["", "De menor a mayor (A → Z)"], ["1", "De mayor a menor (Z → A)"]]) { const o = el("option", "", x); o.value = v; d.append(o); } filas.push([s, d]); g.append(el("span", "", t), s, d); void i; }); nombres(); filas[0][0].value = String(lim(E.act.c, r.c1, r.c2)); c.addEventListener("change", nombres);
    cuerpo.append(el("p", "", "Se ordena " + P.nombreRango(r) + ". Las filas se mueven enteras dentro de ese rango."), l, g); if (!(await dialogo("Ordenar", cuerpo, [[null, "Cancelar"], ["si", "Ordenar", true]]))) return; const ks = filas.filter(([s]) => s.value !== "").map(([s, d]) => ({ c: +s.value, desc: !!d.value })); if (ks.length) cambio(() => E.L.ordenar({ ...r, f1: r.f1 + (c.checked ? 1 : 0) }, ks), r);
  }
  function filtro() { if (E.ed && !confirmar()) return; cambio(() => E.L.alternarFiltro(sel())); }
  function menuFiltro(i, col) {
    const L = E.L, vals = L.valoresFiltro(i, col), r = L.hoja.filtros[i].r, v = vista(), k = v.rect({ f1: r.f1, c1: r.c1 + col, f2: r.f1, c2: r.c1 + col }), b = scroll().getBoundingClientRect(); const n = menu(b.left + Math.max(0, k.x + k.w - 230), b.top + k.y + k.h + 2, [["Ordenar de menor a mayor (A → Z)", () => ordF(false)], ["Ordenar de mayor a menor (Z → A)", () => ordF(true)], null, ["Quitar el filtro de esta columna", () => cambio(() => L.filtrar(i, col, null)), { off: !L.hoja.filtros[i].criterios[col] && !L.hoja.filtros[i].otros }]]);
    const ordF = (desc) => cambio(() => L.ordenar({ ...r, f1: r.f1 + 1 }, [{ c: r.c1 + col, desc }]), r); const q = el("input", "ed-campo"); q.placeholder = "Buscar en la lista"; const lista = el("div", "ep-valores"), marcados = new Set(vals.filter((x) => x.si).map((x) => x.t));
    const pinta = () => { const f = q.value.trim().toLowerCase(), vs = vals.filter((x) => !f || x.t.toLowerCase().includes(f)); lista.replaceChildren(); const fila = (t, on, fn, n2) => { const l = el("label"), c = el("input"); c.type = "checkbox"; c.checked = on; c.addEventListener("change", () => fn(c.checked)); l.append(c, el("span", "", t)); if (n2) l.append(el("small", "", String(n2))); lista.append(l); }; fila(f ? "(Todo lo encontrado)" : "(Todo)", vs.every((x) => marcados.has(x.t)), (si) => { for (const x of vs) si ? marcados.add(x.t) : marcados.delete(x.t); pinta(); }); for (const x of vs.slice(0, 1000)) fila(x.t === "" ? "(Vacías)" : x.t, marcados.has(x.t), (si) => { si ? marcados.add(x.t) : marcados.delete(x.t); }, x.n); if (vs.length > 1000) lista.append(el("small", "", "y " + (vs.length - 1000) + " más: buscá para verlos")); };
    q.addEventListener("input", () => { const f = q.value.trim().toLowerCase(); marcados.clear(); for (const x of vals) if (!f ? x.si : x.t.toLowerCase().includes(f)) marcados.add(x.t); pinta(); }); pinta(); const ac = el("div", "ed-dialogo-acciones"), ap = el("button", "ed-primario", "Aplicar"), ca = el("button", "", "Cancelar"); ap.type = ca.type = "button";
    const aplicar = () => { if (!marcados.size) return avisar("Dejá al menos un valor marcado."); cerrarMenu(); cambio(() => L.filtrar(i, col, marcados.size === vals.length ? null : [...marcados])); }; ap.addEventListener("click", aplicar); ca.addEventListener("click", cerrarMenu); n.aplicar = aplicar; ac.append(ca, ap); if (L.hoja.filtros[i].otros) n.append(el("div", "ep-nota", "Tiene una condición que LOW no maneja (se conserva). Al aplicar otra, se reemplaza.")); n.append(q, lista, ac); acomodar(n); setTimeout(() => q.focus(), 0);
  }
  function abrirBuscar(conR) { if (E.ed && !confirmar()) return; const b = $(".ed-buscar"); b.hidden = false; b.querySelector(".ed-reemplazo").hidden = !conR; const q = b.querySelector(".ed-que"); q.focus(); q.select(); }
  function cerrarBuscar() { const b = $(".ed-buscar"); if (!b.hidden) { b.hidden = true; } }
  function buscar(atras) { const q = $(".ed-que").value, r = E.L.buscar(q, E.act, atras); if (!q) return; if (!r) return avisar("No está «" + q + "» en esta hoja."); elegir({ f: r.f, c: r.c }); avisar(r.k + " de " + r.n + "."); }
  function reemplazar(todo) { const q = $(".ed-que").value, p = $(".ed-por").value; if (!q) return; let n = 0; hacer(() => { n = E.L.reemplazar(q, p, todo ? null : E.act); return n > 0; }); if (todo) avisar(n ? "Cambiado en " + n + " celda(s) de esta hoja." : "No está «" + q + "» en lo escrito de esta hoja."); else buscar(); }

  /* ── menús ───────────────────────────────────────────────────────────── */
  function cerrarMenu() { if (E.menu) { E.menu.remove(); E.menu = null; enfocar(); } }
  function acomodar(n) { const r = n.getBoundingClientRect(); if (r.right > innerWidth - 6) n.style.left = Math.max(6, innerWidth - r.width - 6) + "px"; if (r.bottom > innerHeight - 6) n.style.top = Math.max(6, innerHeight - r.height - 6) + "px"; }
  function menu(x, y, items) { cerrarMenu(); const n = (E.menu = el("div", "ep-menu")); n.style.left = x + "px"; n.style.top = y + "px"; for (const it of items) { if (!it) { n.append(el("hr")); continue; } const b = el("button", "", (it[2] && it[2].si ? "✓ " : "") + it[0]); b.type = "button"; if (it[2] && it[2].tecla) b.append(el("kbd", "", it[2].tecla)); if (it[2] && it[2].off) b.disabled = true; b.addEventListener("mousedown", (ev) => ev.preventDefault()); b.addEventListener("click", () => { cerrarMenu(); it[1](); }); n.append(b); } E.panel.append(n); acomodar(n); return n; }
  const bajo = (b) => { const r = b.getBoundingClientRect(); return [r.left, r.bottom + 3]; };
  function menuCelda(x, y) {
    const cols = E.tipo === "cols", filas = E.tipo === "filas", todo = E.tipo === "todo";
    menu(x, y, [["Cortar", () => copiarBoton(true), { tecla: "Ctrl+X" }], ["Copiar", () => copiarBoton(false), { tecla: "Ctrl+C" }], ["Pegar", () => pegarEspecial("todo"), { tecla: "Ctrl+V" }], ["Pegar sólo los valores", () => pegarEspecial("valores"), { tecla: "Ctrl+Shift+V" }], ["Pegar sólo el formato", () => pegarEspecial("formato"), { off: !E.clip }], null,
      ...(cols || todo ? [] : [["Insertar filas arriba", () => insertar("f")], ["Quitar filas", () => quitar("f")]]), ...(filas || todo ? [] : [["Insertar columnas a la izquierda", () => insertar("c")], ["Quitar columnas", () => quitar("c")]]), null, ["Borrar el contenido", () => cambio(() => E.L.borrar(selTodas())), { tecla: "Supr" }], ["Borrar el formato", () => estilo((e) => Object.fromEntries(Object.keys(e).map((k) => [k, null])), "Borrar el formato")], null,
      ...(cols || filas ? [[cols ? "Ancho de columna…" : "Alto de fila…", () => pedirMedida(cols ? "c" : "f")], ["Ajustar al contenido", () => { const r = sel(); cols ? ajustarAncho(r.c1, r.c2) : ajustarAlto(r.f1, r.f2); }], ["Ocultar", () => ocultar(cols ? "c" : "f", true)], ["Mostrar las ocultas", () => ocultar(cols ? "c" : "f", false)], null] : []), ["Ordenar…", ordenarPor], ["Formato de número…", formatoPropio, { tecla: "Ctrl+1" }]]);
  }
  function menuHoja(i, x, y) {
    const L = E.L, oc = L.hojas.map((h, k) => [h, k]).filter(([h]) => h.estado === "hidden" || h.estado === "veryHidden"), tras = (fn) => { recordarVista(); hacer(fn); mostrarHoja(); };
    menu(x, y, [["Cambiar el nombre…", () => renombrar(i)], ["Duplicar", () => tras(() => L.duplicarHoja(i))], ["Mover a la izquierda", () => tras(() => L.moverHoja(i, i - 1)), { off: i === 0 }], ["Mover a la derecha", () => tras(() => L.moverHoja(i, i + 1)), { off: i === L.hojas.length - 1 }], ["Ocultar", () => tras(() => L.estadoHoja(i, "hidden"))], ...oc.map(([h, k]) => ["Mostrar «" + h.nombre + "»", () => tras(() => L.estadoHoja(k, "visible"))]), null, ["Quitar la hoja…", async () => { if (L.hojas[i].celdas.size && !(await dialogo("¿Quitar la hoja «" + L.hojas[i].nombre + "»?", "Ctrl+Z la trae de vuelta mientras no cierres la planilla.", [[null, "Cancelar"], ["si", "Quitar", true]]))) return; tras(() => L.quitarHoja(i)); }]]);
  }
  async function renombrar(i) { const v = await preguntarTexto("Nombre de la hoja", "Hasta 31 letras. Las fórmulas que la usan se actualizan solas.", E.L.hojas[i].nombre); if (v != null) { hacer(() => E.L.renombrarHoja(i, v)); hojas(); } }
  function paleta(b, titulo, sin, fn) { const n = menu(...bajo(b), [[sin, () => fn(null)]]); const g = el("div", "ep-colores"); for (const c of COLORES) { const q = el("button"); q.type = "button"; q.style.background = c; q.title = c; q.addEventListener("mousedown", (ev) => ev.preventDefault()); q.addEventListener("click", () => { cerrarMenu(); fn(c); }); g.append(q); } const otro = el("button", "", "Otro color…"), i = el("input"); otro.type = "button"; i.type = "color"; Object.assign(i.style, { position: "absolute", opacity: 0, width: 0, height: 0 }); otro.addEventListener("click", () => i.click()); i.addEventListener("change", () => { cerrarMenu(); fn(i.value.toUpperCase()); }); n.prepend(g); n.append(otro, i); n.setAttribute("aria-label", titulo); acomodar(n); }
  async function formatoPropio() { const e = E.L.estilo(E.act.f, E.act.c), v = await preguntarTexto("Formato de número", "Como en Excel: #.##0,00 · 0,0% · dd/mm/aaaa · \"$\" #.##0 · 0\" m²\"", (e.nf || "General") === "General" ? "Estándar" : mostrarCodigo(e.nf)); if (v == null) return; const nf = /^(est[aá]ndar|general)?$/i.test(v.trim()) ? "General" : Fo.codigoDeUsuario(v.trim()); try { Fo.formatear(1234.5, nf, {}); } catch (_) { return avisar("Ese formato no se entiende."); } estilo({ nf, nfn: undefined }, "Formato de número"); }
  const mostrarCodigo = (c) => c.split(/("[^"]*"|\\.)/).map((x, i) => (i % 2 ? x : Fo.esFecha(c) ? x.replace(/y/gi, "a") : x.replace(/[.,]/g, (q) => (q === "." ? "," : ".")))).join("");

  /* ── avisos y diálogos (los del editor de documentos) ────────────────── */
  function avisar(t) { const a = $(".ed-aviso"); if (a) { a.textContent = t || ""; a.title = t || ""; } }
  function cabecera() { if (!E.panel) return; $(".ed-archivo").textContent = (E.nombre || "Sin título") + (E.sucio ? " •" : ""); const s = $(".ed-formato"); s.querySelector('[value="xlsm"]').hidden = !E.macros; s.value = E.formato; }
  function dialogo(titulo, cuerpo, botones) {
    if (E.dialogo) E.dialogo(null); cerrarMenu();
    return new Promise((ok) => {
      const f = el("div", "ed-dialogo"), c = el("div", "ed-dialogo-cuadro"), ac = el("div", "ed-dialogo-acciones"); f.setAttribute("role", "alertdialog"); f.setAttribute("aria-label", titulo); c.append(el("strong", "", titulo), typeof cuerpo === "string" ? el("p", "", cuerpo) : cuerpo);
      const fin = (v) => { E.dialogo = null; f.remove(); enfocar(); ok(v); }; let pr = null; for (const [v, t, p] of botones) { const b = el("button", p ? "ed-primario" : "", t); b.type = "button"; b.addEventListener("click", () => fin(v)); ac.append(b); if (p) pr = b; } c.append(ac); f.append(c); E.dialogo = fin; E.panel.append(f); setTimeout(() => (c.querySelector("input:not([type=checkbox]), select") || pr || f).focus(), 0);
    });
  }
  async function preguntarTexto(titulo, ayuda, valor) { const q = el("div"), i = el("input", "ed-campo"); i.value = valor || ""; q.append(el("p", "", ayuda), i); setTimeout(() => i.select(), 10); return (await dialogo(titulo, q, [[null, "Cancelar"], ["si", "Aceptar", true]])) ? i.value : null; }

  /* ── abrir, guardar y el borrador ────────────────────────────────────── */
  async function seguirSiHayCambios() { if (E.ed && !confirmar()) return false; if (!E.sucio) return true; const r = await dialogo("Hay cambios sin guardar", "«" + (E.nombre || "Sin título") + "» tiene cambios que no se guardaron.", [[null, "Cancelar"], ["no", "Seguir sin guardar"], ["si", "Guardar", true]]); return r === "si" ? guardar(false) : r === "no"; }
  function poner(json, datos) { E.L = new Planilla(json); E.vistas.clear(); E.clip = E.pincel = E.ed = null; cerrarSug(); Object.assign(E, { ruta: "", nombre: "", formato: "xlsx", base: "", huella: "", macros: false, sucio: false, otras: [], csvOk: false }, datos); if (E.panel) { E.zoom = 1; $(".ep-celda").value = ""; $(".ed-zoom").value = "1"; cabecera(); mostrarHoja(); enfocar(); } borradorLuego(); }
  async function nuevo() { if (!(await seguirSiHayCambios())) return; poner(null, {}); avisar("Planilla nueva."); }
  async function abrirArchivo() {
    if (!(await seguirSiHayCambios())) return; const api = bridge(); if (!api || typeof api.planilla_abrir !== "function") return avisar("Abrir archivos necesita la app de escritorio."); let r; try { r = await api.planilla_abrir(); } catch (e) { return avisar("No se pudo abrir: " + (e.message || e)); } if (!r || r.cancel) return; cargar(r);
  }
  /** Lo que devuelve planilla_abrir (o Archivo → Abrir documento) → la ventana. */
  async function cargar(r) {
    abrir(); await E.listo; if (r.error) return avisar(r.error); if (!r.preguntado && E.sucio && !(await seguirSiHayCambios())) return;
    const mismo = r.formato === "xlsx" || r.formato === "xlsm" || r.formato === "csv"; const base = String(r.name || "planilla").replace(/\.[^.]+$/, "");
    try { poner(r.libro, { ruta: mismo ? r.path : "", nombre: mismo ? r.name : base + ".xlsx", formato: mismo ? r.formato : "xlsx", base: r.base || "", huella: r.huella || "", macros: r.formato === "xlsm" }); } catch (e) { console.error(e); return avisar("«" + r.name + "» no se pudo mostrar: " + (e.message || e)); }
    const sin = E.L.sinCalcular().length, n = E.L.hojas.filter((h) => h.estado !== "visible" && h.estado !== "otra").length, av = [...(r.avisos || [])]; if (sin) av.push(sin + " fórmula(s) usan algo que LOW no calcula: se ve el último resultado que tenían, y se conservan"); if (n) av.push(n + " hoja(s) oculta(s): clic derecho en una solapa para verlas");
    avisar("«" + r.name + "»" + (av.length ? ": " + av.join(" · ") + "." : " abierto.") + (mismo ? "" : " Se va a guardar aparte, como .xlsx."));
  }
  async function guardar(como) {
    if (E.ed && !confirmar()) return false; const api = bridge(), formato = E.formato, ext = EXT[formato]; if (!api || typeof api.planilla_guardar !== "function") { avisar("Guardar necesita la app de escritorio."); return false; }
    if (formato === "csv" && !E.csvOk) { const masDeUna = E.L.hojas.length > 1, f = [...E.L.hoja.celdas.values()].some((x) => x.f != null), e = E.L.estilos.length > 1 && [...E.L.hoja.celdas.values()].some((x) => x.s); if (masDeUna || f || e) { const r = await dialogo("¿Guardar como .csv?", "Un .csv guarda sólo los valores de " + (masDeUna ? "la hoja que se está viendo («" + E.L.hoja.nombre + "»)" : "la hoja") + ": sin fórmulas, colores ni anchos.", [[null, "Cancelar"], ["xlsx", "Guardar como Excel (.xlsx)"], ["csv", "Guardar .csv", true]]); if (!r) return false; if (r === "xlsx") { E.formato = "xlsx"; cabecera(); return guardar(true); } E.csvOk = true; } }
    if (formato === "xlsx" && E.macros && !(await dialogo("¿Guardar sin las macros?", "El archivo original tiene macros. Un .xlsx no las lleva; para conservarlas elegí el formato .xlsm.", [[null, "Cancelar"], ["si", "Guardar sin macros", true]]))) return false;
    const nombre = (E.nombre || "planilla").replace(/\.[^.]+$/, "") + ext, ruta = !como && E.ruta && E.ruta.toLowerCase().endsWith(ext) ? E.ruta : "", h = E.L.hoja;
    let libro; if (formato === "csv") { const filas = []; for (let f = 0; f <= h.maxF; f++) { const r = []; for (let c = 0; c <= h.maxC; c++) r.push(E.L.texto(f, c).t); while (r.length && r[r.length - 1] === "") r.pop(); filas.push(r); } libro = { filas, separador: E.L.separador }; } else libro = E.L.aJSON();
    const pedir = async (op) => { try { return await api.planilla_guardar(ruta, libro, nombre, formato, { base: E.base, huella: E.huella, ...op }); } catch (e) { return { error: "No se pudo guardar: " + (e.message || e) }; } };
    avisar("Guardando…"); const v = E.L.version; let r = await pedir({});
    if (r && r.cambiado) { const q = await dialogo("«" + E.nombre + "» cambió en el disco", "Otro programa lo modificó después de que lo abriste acá. Si guardás encima, esos cambios se pierden.", [[null, "Cancelar"], ["encima", "Guardar encima"], ["como", "Guardar como…", true]]); if (q === "como") return guardar(true); if (!q) { avisar("No se guardó."); return false; } r = await pedir({ encima: true }); }
    if (r && r.sin_base) { const q = await dialogo("Falta el archivo original", "LOW guarda cambiando sólo las celdas del original, y ya no lo encuentra. Puede hacer un archivo nuevo con las celdas, fórmulas y formatos, pero sin los gráficos, comentarios, validaciones o tablas que tuviera.", [[null, "Cancelar"], ["si", "Guardar uno nuevo", true]]); if (!q) { avisar("No se guardó."); return false; } r = await api.planilla_guardar("", libro, nombre, formato, { sin_original: true }); }
    if (!r || r.cancel) { avisar(""); return false; } if (r.error) { avisar(r.error); return false; }
    Object.assign(E, { ruta: r.path || "", nombre: r.name || nombre, huella: r.huella || "" }); if (E.L.version === v) E.sucio = false; cabecera(); borradorLuego(); avisar("Guardado: " + (r.path || r.name) + "."); return true;
  }
  const base = () => new Promise((ok, mal) => { const q = indexedDB.open("low-planilla", 1); q.onupgradeneeded = () => q.result.createObjectStore("b"); q.onsuccess = () => ok(q.result); q.onerror = () => mal(q.error); });
  let reloj = 0; function borradorLuego() { clearTimeout(reloj); let n = 0; for (const h of E.L.hojas) n += h.celdas.size; reloj = setTimeout(guardarBorrador, n > 50000 ? 8000 : 1500); }
  async function guardarBorrador() { clearTimeout(reloj); if (!E.L) return; try { const d = await base(), t = d.transaction("b", "readwrite"); t.objectStore("b").put({ libro: E.L.aJSON(true), ruta: E.ruta, nombre: E.nombre, formato: E.formato, base: E.base, huella: E.huella, macros: E.macros, sucio: E.sucio }, "actual"); await new Promise((ok, mal) => { t.oncomplete = ok; t.onerror = () => mal(t.error); }); d.close(); } catch (e) { console.warn("planilla: sin borrador", e); } }
  async function leerBorrador() { try { const d = await base(), q = d.transaction("b").objectStore("b").get("actual"); const r = await new Promise((ok, mal) => { q.onsuccess = () => ok(q.result); q.onerror = () => mal(q.error); }); d.close(); return r; } catch (_) { return null; } }

  /* ── imprimir y PDF ──────────────────────────────────────────────────── */
  function armarImpresion(soloSel) {
    limpiarImpresion(true); const L = E.L, H = L.hoja, g = V.geo(L), s = sel(); let r = soloSel ? { ...s, f2: Math.min(s.f2, Math.max(H.maxF, s.f1)), c2: Math.min(s.c2, Math.max(H.maxC, s.c1)) } : { f1: 0, c1: 0, f2: -1, c2: -1 };
    if (!soloSel) { for (const [k, x] of H.celdas) { const e = L.estilos[x.s || 0] || {}; if (x.v != null || x.f != null || e.bo || e.fondo) { r.f2 = Math.max(r.f2, Math.floor(k / AN)); r.c2 = Math.max(r.c2, k % AN); } } if (r.f2 < 0) return null; r = L.conUniones(r); }
    const cols = [], filas = []; for (let c = r.c1; c <= r.c2; c++) if (g.c.de(c) > 0) cols.push(c); for (let f = r.f1; f <= r.f2; f++) if (g.f.de(f) > 0) filas.push(f); if (!cols.length || !filas.length) return null; if (cols.length * filas.length > 300000) throw new Aviso("Es demasiado para imprimir de una vez: elegí una parte e imprimí la selección.");
    const ancho = cols.reduce((a, c) => a + g.c.de(c), 0) * 0.75, ap = ancho > 540, p = ap ? [841.9, 595.3] : [595.3, 841.9], m = 28.3, k = Math.min(1, (p[0] - 2 * m) / ancho), t = el("table"), cg = el("colgroup"); for (const c of cols) { const q = el("col"); q.style.width = (g.c.de(c) * 0.75 * k).toFixed(2) + "pt"; cg.append(q); }
    let html = ""; const nCab = H.congelar[0] && r.f1 === 0 ? H.congelar[0] : 0; if (nCab) html += "<thead>"; else html += "<tbody>"; let cerrada = !nCab;
    for (const f of filas) { if (!cerrada && f >= nCab) { html += "</thead><tbody>"; cerrada = true; } html += `<tr style="height:${(g.f.de(f) * 0.75 * k).toFixed(2)}pt">`;
      for (let ci = 0; ci < cols.length; ci++) { const c = cols[ci], u = L.union(f, c); if (u && !(u.f1 === f && u.c1 === c)) continue; const e = { ...L.estiloVisto(f, c) }, v = L.valor(f, c), x = L.texto(f, c); if (!e.ah) e.ah = typeof v === "number" ? "right" : typeof v === "boolean" || P.esFallo(v) ? "center" : "left"; if (x.color) e.color = x.color; if (u) { const z = L.estiloVisto(u.f2, u.c2).bo; if (z) e.bo = { ...e.bo, b: z.b || (e.bo && e.bo.b), d: z.d || (e.bo && e.bo.d) }; }
        const libre = typeof v === "string" && !e.aj && !u && e.ah === "left" && L.valor(f, c + 1) == null; html += `<td${u ? ` rowspan="${filas.filter((q) => q >= u.f1 && q <= u.f2).length}" colspan="${cols.filter((q) => q >= u.c1 && q <= u.c2).length}"` : ""} style="${esc(css(e, k))}${libre ? "overflow:visible;" : ""}">${esc(x.t).replace(/\n/g, "<br>")}</td>`; } html += "</tr>"; }
    html += cerrada ? "</tbody>" : "</thead>"; t.innerHTML = html; t.prepend(cg); const cont = el("div"); cont.id = "planImprimir"; cont.setAttribute("aria-hidden", "true"); cont.append(t); const st = el("style"); st.id = "planImprimirEstilo";
    st.textContent = `#planImprimir{display:none}
@page planHoja{size:${p[0]}pt ${p[1]}pt;margin:${m}pt}
@media print{html,body{margin:0!important;padding:0!important;background:#fff!important;overflow:visible!important;height:auto!important}
body>*:not(#planImprimir){display:none!important}
#planImprimir{display:block!important;page:planHoja;color:#000}
#planImprimir table{border-collapse:collapse;table-layout:fixed;width:${(ancho * k).toFixed(2)}pt}
#planImprimir td{padding:0 ${(2.2 * k).toFixed(2)}pt;overflow:hidden;white-space:nowrap;line-height:1.2;print-color-adjust:exact;-webkit-print-color-adjust:exact}
#planImprimir tr{break-inside:avoid}}`; document.head.append(st); document.body.append(cont); return { p, ap };
  }
  function limpiarImpresion(ya) { const q = () => { document.getElementById("planImprimir")?.remove(); document.getElementById("planImprimirEstilo")?.remove(); }; if (ya) q(); else setTimeout(q, 1500); }
  const papel = (a) => ({ ancho: Math.min(...a.p) / 72, alto: Math.max(...a.p) / 72, apaisada: a.ap });
  function preparar(soloSel) { if (E.ed && !confirmar()) return null; try { const a = armarImpresion(soloSel); if (!a) avisar("No hay nada para imprimir en esta hoja."); return a; } catch (e) { avisar(e.message || String(e)); return null; } }
  async function imprimir(soloSel) {
    const a = preparar(soloSel === true); if (!a) return; const imp = global.LOW && global.LOW.pdf && global.LOW.pdf.imprimir, api = bridge(), o = imp ? await imp.pedir({ n: 1, actual: 0, w: a.p[0], h: a.p[1], nombre: (E.nombre || "planilla").replace(/\.[^.]+$/, "") }) : { sistema: true }; if (!o) return limpiarImpresion(true);
    if (!o.sistema && o.papel === "auto") Object.assign(o, papel(a)); const aPdf = imp && o.impresora === imp.PDF; avisar(o.sistema ? "" : aPdf ? "Guardando como PDF…" : "Imprimiendo en " + o.impresora + "…"); let r = null; try { r = api && typeof api.pdf_imprimir === "function" ? await api.pdf_imprimir(o.sistema ? null : o) : null; } catch (_) { r = null; }
    if (r && r.ok) avisar(aPdf ? "Guardado: " + (r.name || "el PDF") : o.sistema ? "" : "Enviado a " + o.impresora + "."); else if (r && r.cancel) avisar(""); else if (r && r.error) avisar("No se pudo imprimir: " + r.error); else window.print(); limpiarImpresion();
  }
  async function exportarPdf() {
    const a = preparar(false); if (!a) return; const api = bridge(); if (!api || typeof api.pdf_imprimir !== "function") { window.print(); return limpiarImpresion(); } avisar("Guardando como PDF…"); let r; try { r = await api.pdf_imprimir({ recordar: false, impresora: ":pdf", papel: "auto", orientacion: "auto", copias: 1, color: "color", duplex: "no", paginas: "", nombre: (E.nombre || "planilla").replace(/\.[^.]+$/, ""), ...papel(a) }); } catch (e) { r = { error: e.message || String(e) }; }
    avisar(r && r.ok ? "PDF guardado: " + (r.path || r.name) + "." : r && r.cancel ? "" : "No se pudo guardar el PDF" + (r && r.error ? ": " + r.error : ".")); limpiarImpresion();
  }

  /* ── armar la ventana ────────────────────────────────────────────────── */
  function boton(txt, titulo, fn, cls, clave) { const b = el("button", cls || "", txt); b.type = "button"; b.title = titulo; if (clave) b.dataset.e = clave; b.addEventListener("mousedown", (ev) => ev.preventDefault()); b.addEventListener("click", (ev) => { ev.preventDefault(); fn(b); }); return b; }
  function selector(cls, titulo, ops, fn) { const s = el("select", cls); s.title = titulo; s.setAttribute("aria-label", titulo); for (const [v, t] of ops) { const o = el("option", "", t); o.value = v; s.append(o); } s.addEventListener("change", () => { fn(s.value); enfocar(); }); return s; }
  function tinta(letra, titulo, k, sin, ini) { const b = boton("", titulo, () => estilo({ [k]: E["tinta_" + k] || ini }, titulo)), i = el("span", "ep-tinta", letra); b.append(i); i.style.setProperty("--ep-c", ini); const fl = boton("▾", titulo + ": elegir", (q) => paleta(q, titulo, sin, (c) => { E["tinta_" + k] = c; i.style.setProperty("--ep-c", c || "transparent"); estilo({ [k]: c }, titulo); }), "ep-flecha"); return [b, fl]; }
  function armar() {
    const X = el("section", "ed-panel ep-panel"); X.id = "dzEditorPlanilla"; X.setAttribute("role", "dialog"); X.setAttribute("aria-label", "Editor de planillas");
    const cab = el("header", "ed-head"); cab.append(el("strong", "", "Planilla"), el("span", "ed-archivo"), el("span", "ed-flex"), boton("Nueva", "Una planilla en blanco — Ctrl+N", nuevo), boton("Abrir…", "Abrir Excel (.xlsx, .xlsm, .xls), OpenDocument (.ods) o .csv — Ctrl+O", abrirArchivo), boton("Guardar", "Guardar — Ctrl+S", () => guardar(false)), boton("Guardar como…", "Guardar con otro nombre o formato — Ctrl+Shift+S", () => guardar(true)),
      selector("ed-formato", "El formato del archivo al guardar", [["xlsx", "Excel (.xlsx)"], ["xlsm", "Excel con macros (.xlsm)"], ["csv", "Texto separado (.csv)"]], (v) => { E.formato = v; E.csvOk = false; avisar("Se va a guardar como " + EXT[v] + "."); }), boton("Exportar PDF", "Guardar la hoja como PDF, ajustada al ancho del papel", exportarPdf), boton("Imprimir", "Imprimir la hoja — Ctrl+P", (b) => { const s = sel(); if (s.f1 === s.f2 && s.c1 === s.c2) return imprimir(); menu(...bajo(b), [["Imprimir la hoja", () => imprimir()], ["Imprimir lo elegido", () => imprimir(true)]]); }), boton("×", "Cerrar (el borrador queda guardado en este equipo)", cerrar, "ed-cerrar"));
    const barra = el("div", "ed-barra"), grupo = (...h) => { const g = el("span", "ed-grupo"); g.append(...h.flat()); return g; }, tam = el("input", "ed-tamano"), dl = el("datalist"); dl.id = "epTamanos"; for (const t of TAMANOS) { const o = el("option"); o.value = String(t); dl.append(o); } tam.title = "Tamaño (puntos)"; tam.setAttribute("aria-label", "Tamaño de letra"); tam.setAttribute("list", "epTamanos");
    tam.addEventListener("change", () => { const n = parseFloat(tam.value.replace(",", ".")); if (n >= 1 && n <= 409) estilo({ tam: n }, "Tamaño"); refrescar(); enfocar(); });
    barra.append(grupo(boton("↶", "Deshacer — Ctrl+Z", () => volver("deshacer")), boton("↷", "Rehacer — Ctrl+Y", () => volver("rehacer")), boton("🖌", "Copiar el formato: tocá acá y después las celdas que lo van a llevar", () => { E.pincel = E.pincel ? null : E.L.copiar(sel()); refrescar(); }, "", "pincel")),
      grupo(selector("ed-fuente", "Fuente", FUENTES.map((f) => [f, f]), (v) => estilo({ fuente: v }, "Fuente")), tam, dl), grupo(boton("N", "Negrita — Ctrl+B", () => alternar("b", "Negrita"), "ed-b", "b"), boton("K", "Cursiva — Ctrl+I", () => alternar("i", "Cursiva"), "ed-i", "i"), boton("S", "Subrayado — Ctrl+U", () => alternar("u", "Subrayado"), "ed-u", "u"), boton("abc", "Tachado — Ctrl+5", () => alternar("k", "Tachado"), "ed-s", "k")),
      grupo(tinta("▦", "Color de fondo", "fondo", "Sin fondo", "#FFFF00"), tinta("A", "Color del texto", "color", "Automático", "#C00000"), boton("Bordes ▾", "Bordes de las celdas", (b) => menu(...bajo(b), [["Todos los bordes", () => bordes("todos")], ["Contorno", () => bordes("contorno")], ["Contorno grueso", () => bordes("grueso")], ["Arriba", () => bordes("a")], ["Abajo", () => bordes("b")], ["Abajo, doble", () => bordes("doble")], ["Izquierda", () => bordes("i")], ["Derecha", () => bordes("d")], null, ["Sin bordes", () => bordes("nada")]]))),
      grupo(boton("⯇", "Alinear a la izquierda", () => alinear("ah", "left"), "", "ah-left"), boton("≡", "Centrar", () => alinear("ah", "center"), "", "ah-center"), boton("⯈", "Alinear a la derecha", () => alinear("ah", "right"), "", "ah-right"), boton("⤒", "Alinear arriba", () => alinear("av", "top"), "", "av-top"), boton("↕", "Centrar en el alto", () => alinear("av", "center"), "", "av-center"), boton("⤓", "Alinear abajo", () => estilo({ av: null }, "Alineación"), "", "av-bottom"), boton("↩", "Ajustar el texto al ancho (varios renglones)", () => alternar("aj", "Ajustar texto"), "", "aj"), boton("Unir", "Unir o separar las celdas elegidas", unir, "", "unir")),
      grupo(selector("ep-nf", "Formato de número", NUMEROS, (v) => estilo({ nf: v, nfn: undefined }, "Formato de número")), boton("%", "Porcentaje", () => estilo({ nf: "0%", nfn: undefined }, "Porcentaje")), boton(",0+", "Más decimales", () => decimales(1)), boton(",0−", "Menos decimales", () => decimales(-1)), boton("…", "Otro formato de número — Ctrl+1", formatoPropio)),
      grupo(boton("Σ", "Sumar lo de arriba o lo de la izquierda", () => autosuma("SUM")), boton("▾", "Promedio, contar, máximo, mínimo", (b) => menu(...bajo(b), [["Suma", () => autosuma("SUM")], ["Promedio", () => autosuma("AVERAGE")], ["Contar números", () => autosuma("COUNT")], ["Máximo", () => autosuma("MAX")], ["Mínimo", () => autosuma("MIN")]]), "ep-flecha")),
      grupo(boton("Filas ▾", "Insertar, quitar u ocultar filas", (b) => menu(...bajo(b), [["Insertar arriba", () => insertar("f"), { tecla: "Ctrl +" }], ["Quitar", () => quitar("f"), { tecla: "Ctrl −" }], ["Alto…", () => pedirMedida("f")], ["Ajustar al contenido", () => { const r = sel(); ajustarAlto(r.f1, r.f2); }], ["Ocultar", () => ocultar("f", true)], ["Mostrar las ocultas", () => ocultar("f", false)]])), boton("Columnas ▾", "Insertar, quitar u ocultar columnas", (b) => menu(...bajo(b), [["Insertar a la izquierda", () => insertar("c")], ["Quitar", () => quitar("c")], ["Ancho…", () => pedirMedida("c")], ["Ajustar al contenido", () => { const r = sel(); ajustarAncho(r.c1, r.c2); }], ["Ocultar", () => ocultar("c", true)], ["Mostrar las ocultas", () => ocultar("c", false)]]))),
      grupo(boton("A→Z", "Ordenar de menor a mayor por esta columna", () => ordenar(false)), boton("Z→A", "Ordenar de mayor a menor por esta columna", () => ordenar(true)), boton("Ordenar…", "Ordenar por varias columnas", ordenarPor), boton("Filtro", "Poner o sacar los filtros — Ctrl+Shift+L", filtro, "", "filtro"), boton("Inmovilizar", "Dejar fijas las filas de arriba y las columnas de la izquierda de la celda elegida (en A1: la primera fila)", congelar, "", "congelar"), boton("Buscar", "Buscar — Ctrl+F · Reemplazar — Ctrl+H", () => abrirBuscar(true))));
    const fx = el("div", "ep-formula"), nom = el("input", "ep-nombre"), esc2 = el("textarea", "ep-escrito"); nom.title = "La celda elegida. Escribí otra (C15, A1:C15) y Enter para ir"; nom.setAttribute("aria-label", "Celda"); esc2.setAttribute("aria-label", "Contenido de la celda"); esc2.spellcheck = false; esc2.rows = 1; fx.append(nom, el("span", "ep-fx", "fx"), esc2);
    esc2.addEventListener("focus", () => { if (!E.ed) empezar(E.L.paraEditar(E.act.f, E.act.c), true, true); else E.ed.barra = true; }); esc2.addEventListener("input", () => { if (E.ed) escribiendo(esc2); }); esc2.addEventListener("click", () => { if (E.ed) { E.apunta = null; sugerir(); } });
    const bb = el("div", "ed-buscar"), que = el("input", "ed-campo ed-que"), por = el("input", "ed-campo ed-por"), re = el("span", "ed-reemplazo"); bb.hidden = true; que.placeholder = "Buscar en la hoja"; por.placeholder = "Reemplazar por"; re.append(por, boton("Reemplazar", "Cambiar en esta celda y buscar la que sigue", () => reemplazar(false)), boton("Reemplazar todo", "Cambiar en toda la hoja", () => reemplazar(true))); bb.append(que, boton("Anterior", "Shift+Enter", () => buscar(true)), boton("Siguiente", "Enter", () => buscar()), re, boton("×", "Cerrar — Escape", () => { cerrarBuscar(); enfocar(); }));
    const malla = el("div", "ep-malla"), sc = el("div", "ep-scroll"), t = el("textarea", "ep-celda ep-dormida"); sc.append(el("i")); t.spellcheck = false; t.setAttribute("aria-label", "Celda activa"); t.wrap = "soft"; malla.append(el("canvas"), sc, t);
    sc.addEventListener("scroll", dibujar); sc.addEventListener("mousedown", alApretar); sc.addEventListener("mousemove", alPasar); sc.addEventListener("dblclick", (ev) => { const p = dondeEsta(ev); if (p.q === "celda" && !E.ed) empezar(E.L.paraEditar(E.act.f, E.act.c), true); }); sc.addEventListener("contextmenu", (ev) => { ev.preventDefault(); if (!E.ed) menuCelda(ev.clientX, ev.clientY); });
    sc.addEventListener("wheel", (ev) => { if (ev.ctrlKey) { ev.preventDefault(); ponerZoom(E.zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false }); t.addEventListener("wheel", (ev) => { sc.scrollTop += ev.deltaY; }, { passive: true });
    t.addEventListener("input", () => { if (!E.ed) { const v = t.value; if (v) empezar(v, false); } else escribiendo(t); }); t.addEventListener("focus", () => { if (E.ed) E.ed.barra = false; }); t.addEventListener("click", () => { if (E.ed) { E.ed.editar = true; E.apunta = null; sugerir(); } }); t.addEventListener("copy", (ev) => alCopiar(ev)); t.addEventListener("cut", (ev) => alCopiar(ev, true)); t.addEventListener("paste", alPegar);
    const hs = el("div", "ep-hojas"); hs.append(el("div", "ep-solapas"), boton("+", "Agregar una hoja", () => { if (E.ed && !confirmar()) return; recordarVista(); hacer(() => E.L.agregarHoja()); mostrarHoja(); }, "ep-mas")); const pie = el("footer", "ed-estado"); pie.append(el("span", "ep-resumen"), el("span", "ed-flex"), el("span", "ed-aviso"), selector("ed-zoom", "Zoom", [0.5, 0.75, 0.9, 1, 1.25, 1.5, 2].map((z) => [String(z), Math.round(z * 100) + "%"]), (v) => ponerZoom(+v)));
    X.append(cab, barra, fx, bb, malla, hs, pie); return X;
  }
  function ponerZoom(z) { z = lim(Math.round(z * 100) / 100, 0.3, 3); const s = $(".ed-zoom"), k = z / E.zoom, c = scroll(), x = c.scrollLeft * k, y = c.scrollTop * k; E.zoom = z; s.querySelector("[data-otro]")?.remove(); if (![...s.options].some((o) => +o.value === z)) { const o = el("option", "", Math.round(z * 100) + "%"); o.value = String(z); o.dataset.otro = "1"; s.append(o); } s.value = String(z); extender(); c.scrollLeft = x; c.scrollTop = y; dibujar(); }

  function abrir() {
    if (E.panel) return E.panel; E.panel = armar(); document.body.append(E.panel); E.mira = new ResizeObserver(dibujar); E.mira.observe(scroll());
    if (E.L) { cabecera(); mostrarHoja(); enfocar(); E.listo = Promise.resolve(); }
    else { poner(null, {}); clearTimeout(reloj); const L = E.L; E.listo = Promise.race([leerBorrador(), new Promise((ok) => setTimeout(ok, 4000))]).then((b) => { if (b && b.libro && E.L === L && !E.sucio && !E.ed) { try { const { libro, ...d } = b; poner(libro, d); clearTimeout(reloj); if (b.sucio) avisar("Se recuperó «" + (b.nombre || "Sin título") + "», con los cambios sin guardar."); } catch (e) { console.warn(e); poner(null, {}); } } }); }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(dibujar); return E.panel;
  }
  function cerrar() { if (!E.panel) return; if (E.ed && !confirmar()) return; if (E.dialogo) E.dialogo(null); recordarVista(); cerrarMenu(); cerrarSug(); guardarBorrador(); E.mira.disconnect(); E.panel.remove(); E.panel = null; E.acento = null; }

  /* ── el resto de LOW: teclado, menú y Archivo → Abrir, sin tocar app.js ── */
  function captura(ev) { if (!E.panel || !E.panel.contains(ev.target)) return; if (ev.type === "keydown") tecla(ev); else if (ev.type === "keyup" && ev.target.matches(".ep-escrito") && E.ed && !E.apunta && /^(Arrow(Left|Right)|Home|End)$/.test(ev.key)) sugerir(); ev.stopPropagation(); }
  for (const t of ["keydown", "keyup", "keypress"]) global.addEventListener(t, captura, true);
  global.addEventListener("mousedown", (ev) => { if (E.menu && !E.menu.contains(ev.target)) cerrarMenu(); }, true);
  for (const t of ["mousedown", "click"]) document.addEventListener(t, (ev) => { if (ev.target.closest && ev.target.closest('[data-act="editor-planilla"]')) abrir(); }, true);
  function abrirSiEsPlanilla(r) { if (!r || !r.planilla) return false; cargar(r.planilla); return true; }
  function engancharAbrir() { const pdf = ((global.LOW = global.LOW || {}).pdf = global.LOW.pdf || {}), antes = pdf.abrirSiEsPdf; if (antes && antes.__planilla) return; pdf.abrirSiEsPdf = Object.assign((r) => abrirSiEsPlanilla(r) || (typeof antes === "function" ? antes(r) : false), { __planilla: true, __documento: antes && antes.__documento, __guion: antes && antes.__guion }); }
  engancharAbrir(); document.addEventListener("DOMContentLoaded", engancharAbrir);
  global.LOW.editorPlanilla = { abrir, cerrar, cargar, guardar, abrirArchivo, nuevo, imprimir, exportarPdf, estado: E, _vista: vista, _sel: sel, _armarImpresion: armarImpresion, _guardarBorrador: guardarBorrador };
})(window);
