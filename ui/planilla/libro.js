/* ══════════════════════════════════════════════════════════════════════════
   EL LIBRO DE LA PLANILLA — las hojas, sus celdas y todo lo que se les hace

   Sin DOM: la ventana es editor-planilla.js; se prueba solo con
   tools/check_planilla_libro.js. El JSON que entra y sale es el de
   planilla_archivo.py.

   Una celda no se modifica nunca: se reemplaza por otra. Así deshacer es
   volver a las hojas de antes (cada cambio copia sólo las hojas que toca).

   `ops` de cada hoja anota las filas y columnas insertadas y quitadas desde
   que se abrió el archivo: con eso, al guardar, planilla_archivo.py corre las
   referencias de lo que LOW no maneja (gráficos, comentarios, validaciones).

   @module planilla/libro
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const P = global.LOWPlanillaFormulas || require("./formulas.js"), Fo = global.LOWPlanillaFormato || require("./formato.js");
  const AN = P.MAXC, key = (f, c) => f * AN + c, fDe = (k) => Math.floor(k / AN), cDe = (k) => k % AN;
  const TOPE_PASOS = 200, TOPE_COPIAS = 4e6;
  const dentro = (r, f, c) => f >= r.f1 && f <= r.f2 && c >= r.c1 && c <= r.c2;
  const cruzan = (a, b) => a.f1 <= b.f2 && b.f1 <= a.f2 && a.c1 <= b.c2 && b.c1 <= a.c2;
  const contiene = (a, b) => b.f1 >= a.f1 && b.f2 <= a.f2 && b.c1 >= a.c1 && b.c2 <= a.c2;
  class Aviso extends Error {}

  function hojaVacia(nombre) {
    return { nombre, parte: null, estado: "visible", celdas: new Map(), cols: new Map(), filas: new Map(), uniones: [], congelar: [0, 0], cuad: true, zoom: 100,
      ancho: 64, alto: 20, filtros: [], tablas: [], cond: [], comentarios: [], ops: [], color: null, protegida: false };
  }

  class Planilla {
    constructor(json) {
      this.pasos = []; this.vueltas = []; this.enCambio = null; this.version = 0;
      this.cargar(json || { hojas: [{ nombre: "Hoja1", celdas: [] }], estilos: [{}], nombres: [], activa: 0 });
    }

    /* ── del archivo y al archivo ─────────────────────────────────────── */
    cargar(j) {
      this.estilos = j.estilos && j.estilos.length ? j.estilos.map((e) => (typeof e.nf === "number" ? { ...e, nf: Fo.NUMERADOS[e.nf] || "General", nfn: e.nf } : e)) : [{}];
      this.porClave = new Map(); this.estilos.forEach((e, i) => { const k = claveEstilo(e); if (!this.porClave.has(k)) this.porClave.set(k, i); });
      this.d1904 = !!j.d1904; this.separador = j.separador || ";";
      this.nombres = (j.nombres || []).map((n) => ({ ...n }));
      this.hojas = j.hojas.map((h) => this._hoja(h));
      this.activa = Math.min(j.activa || 0, this.hojas.length - 1);
      if (this.hojas[this.activa].estado !== "visible") this.activa = Math.max(0, this.hojas.findIndex((h) => h.estado === "visible"));
      this._motor();
      this.recalcular();
    }
    _hoja(h) {
      const o = { ...hojaVacia(h.nombre), ...h }, madres = new Map();
      o.celdas = new Map();
      for (const x of h.celdas || []) if (x.si != null && x.f != null) madres.set(x.si, x);
      for (const x of h.celdas || []) {
        const n = {};
        if (x.s) n.s = x.s;
        let f = x.f;
        if (f == null && x.si != null && madres.has(x.si)) { const m = madres.get(x.si); f = P.desplazar(m.f, x.r - m.r, x.c - m.c); }
        const v = x.e != null ? P.fallo(x.e) : x.v;
        if (x.t != null) {        // de un CSV: números, fechas y sí/no se reconocen; códigos con ceros adelante o muy largos quedan como texto
          const t = x.t, crudo = /^[+-]?0\d/.test(t.trim()) || t.replace(/\D/g, "").length > 15 || /^['=]/.test(t);
          const r = crudo ? { v: t } : Fo.interpretar(t);
          n.v = r.v; if (r.nf) n.s = this.indice({ nf: r.nf });
        } else if (f != null) { n.f = f; if (v !== undefined) n.cache = v; if (x.arr) n.arr = x.arr; }
        else if (v !== undefined) { n.v = v; if (x.ss != null) n.ss = x.ss; }
        for (const k of ["cm", "vm"]) if (x[k]) n[k] = x[k];
        o.celdas.set(key(x.r, x.c), n);
      }
      o.cols = new Map(); for (const [a, b, m] of h.cols || []) for (let c = a; c <= Math.min(b, AN - 1); c++) o.cols.set(c, m);
      o.filas = new Map((h.filas || []).map(([f, m]) => [f, m]));
      o.uniones = (h.uniones || []).map(P.leerRango).filter(Boolean);
      o.tablas = (h.tablas || []).map((t) => ({ ...t, r: P.leerRango(t.ref) })).filter((t) => t.r);
      o.filtros = (h.filtros || []).map((f) => ({ ...f, r: P.leerRango(f.ref) })).filter((f) => f.r);
      o.cond = (h.cond || []).map((c) => ({ rs: c.refs.map(P.leerRango).filter(Boolean), reglas: c.reglas })).filter((c) => c.rs.length);
      o.comentarios = (h.comentarios || []).map((c) => [...c]);
      for (const f of o.filtros) if (Object.keys(f.criterios || {}).length || f.otros) for (let r = f.r.f1 + 1; r <= f.r.f2; r++) { const m = o.filas.get(r); if (m && m.o) o.filas.set(r, { ...m, fil: true }); }
      this._medir(o);
      return o;
    }
    _medir(h) { let f = -1, c = -1; for (const k of h.celdas.keys()) { const x = fDe(k), y = cDe(k); if (x > f) f = x; if (y > c) c = y; } h.maxF = f; h.maxC = c; }
    /** `todo`: para el borrador (con los estilos de las tablas, que el archivo ya tiene). */
    aJSON(todo) {
      return { activa: this.activa, d1904: this.d1904, nombres: this.nombres, estilos: this.estilos.map((e) => (e.nfn != null ? { ...e, nf: e.nfn } : e)),
        hojas: this.hojas.map((h, i) => {
          const celdas = [];
          for (const [k, x] of h.celdas) {
            const n = { r: fDe(k), c: cDe(k) };
            if (x.s) n.s = x.s;
            if (x.f != null) { n.f = x.f; const v = this.motor.valor(i, n.r, n.c); if (P.esFallo(v)) n.e = v.err === "#CICLO!" ? "#REF!" : v.err; else if (v != null) n.v = v; if (x.arr) n.arr = x.arr; }
            else if (P.esFallo(x.v)) n.e = x.v.err; else if (x.v != null) { n.v = x.v; if (x.ss != null) n.ss = x.ss; }
            for (const q of ["cm", "vm"]) if (x[q]) n[q] = x[q];
            celdas.push(n);
          }
          const cols = []; for (const c of [...h.cols.keys()].sort((a, b) => a - b)) { const m = h.cols.get(c), u = cols[cols.length - 1]; if (u && u[1] === c - 1 && (u[2] === m || JSON.stringify(u[2]) === JSON.stringify(m))) u[1] = c; else cols.push([c, c, m]); }
          return { nombre: h.nombre, parte: h.parte, estado: h.estado, congelar: h.congelar, cuad: h.cuad, zoom: h.zoom, ancho: h.ancho, alto: h.alto, ops: h.ops, celdas, cols,
            filas: [...h.filas].map(([f, m]) => { const { fil, ...q } = m; return [f, q]; }), uniones: h.uniones.map(P.nombreRango),
            tablas: h.tablas.map(({ r, estilo, ...t }) => ({ ...t, ...(todo ? { estilo } : {}), ref: P.nombreRango(r) })), filtros: h.filtros.map(({ r, ...f }) => ({ ...f, ref: P.nombreRango(r) })),
            // sólo para el borrador: al guardar no se usan (el archivo ya los tiene)
            cond: h.cond.map((c) => ({ refs: c.rs.map(P.nombreRango), reglas: c.reglas })), comentarios: h.comentarios, color: h.color, protegida: h.protegida };
        }) };
    }

    /* ── calcular ─────────────────────────────────────────────────────── */
    _motor() {
      const yo = this;
      this.motor = new P.Libro({
        get hojas() { return yo.hojas.map((h) => h.nombre); }, get d1904() { return yo.d1904; },
        celda: (h, f, c) => yo.hojas[h].celdas.get(key(f, c)),
        oculta: (h, f) => { const m = yo.hojas[h].filas.get(f); return m && m.o ? (m.fil ? 2 : 1) : 0; },
        esSubtotal: (h, f, c) => { const x = yo.hojas[h].celdas.get(key(f, c)); return !!(x && x.f && /\bSUBTOTAL\(/.test(x.f)); },
        get nombres() { return yo._nombres; }, get maxF() { return yo._maxF; }, get maxC() { return yo._maxC; },
      });
    }
    recalcular() {
      this._nombres = new Map(this.nombres.filter((n) => n.local == null).map((n) => [n.n.toLowerCase(), n.f]));
      this._maxF = Math.max(0, ...this.hojas.map((h) => h.maxF)); this._maxC = Math.max(0, ...this.hojas.map((h) => h.maxC));
      this.motor.limpiar(); this._cond = new Map(); this.version++;
    }
    get hoja() { return this.hojas[this.activa]; }
    celda(f, c, h) { return this.hojas[h == null ? this.activa : h].celdas.get(key(f, c)); }
    valor(f, c, h) { return this.motor.valor(h == null ? this.activa : h, f, c); }
    indiceEstilo(f, c, h) { const H = this.hojas[h == null ? this.activa : h], x = H.celdas.get(key(f, c)); if (x) return x.s || 0; const r = H.filas.get(f); if (r && r.s) return r.s; const k = H.cols.get(c); return (k && k.s) || 0; }
    estilo(f, c, h) { return this.estilos[this.indiceEstilo(f, c, h)] || {}; }
    /** {t, color}: lo que se ve en la celda. */
    texto(f, c, h) { return Fo.formatear(this.valor(f, c, h), this.estilo(f, c, h).nf, { d1904: this.d1904 }); }
    /** Lo que aparece al editarla. */
    paraEditar(f, c, h) { const x = this.celda(f, c, h); if (!x) return ""; if (x.f != null) return "=" + P.aUsuario(x.f); return Fo.paraEditar(x.v, this.estilo(f, c, h).nf, { d1904: this.d1904 }); }
    /** Las fórmulas que LOW no sabe calcular (se conserva el resultado que traían). */
    sinCalcular() { const o = []; this.hojas.forEach((h, i) => { for (const [k, x] of h.celdas) if (x.f != null && !P.compilar(x.f).a) o.push([i, fDe(k), cDe(k)]); }); return o; }
    indice(e) { const k = claveEstilo(e); let i = this.porClave.get(k); if (i == null) { i = this.estilos.length; this.estilos.push(limpio(e)); this.porClave.set(k, i); } return i; }

    /* ── cambiar (un cambio = un paso de Ctrl+Z) ──────────────────────── */
    cambiar(nombre, fn, sel) {
      if (this.enCambio) return fn();
      const antes = { hojas: this.hojas, nombres: this.nombres, activa: this.activa, nombre, sel };
      this.enCambio = new Set(); this.hojas = [...this.hojas];
      try { const r = fn(); if (r === false) throw new Aviso(""); this.enCambio = null; this.pasos.push(antes); this._podar(); this.vueltas = []; this.recalcular(); return r === undefined ? true : r; }
      catch (e) { this.enCambio = null; Object.assign(this, { hojas: antes.hojas, nombres: antes.nombres, activa: antes.activa }); this.recalcular(); if (e instanceof Aviso && !e.message) return false; throw e; }
    }
    _podar() { let n = 0; for (let i = this.pasos.length - 1; i >= 0; i--) { for (const h of this.pasos[i].hojas) n += h.celdas.size; if (n > TOPE_COPIAS || this.pasos.length - i > TOPE_PASOS) { this.pasos.splice(0, i); return; } } }
    /** La hoja h, lista para escribir en ella dentro de un cambiar(). */
    _w(h) {
      const i = h == null ? this.activa : h;
      if (!this.enCambio.has(i)) {
        const x = this.hojas[i];
        this.hojas[i] = { ...x, celdas: new Map(x.celdas), cols: new Map(x.cols), filas: new Map(x.filas), uniones: [...x.uniones], filtros: x.filtros.map((f) => ({ ...f, criterios: { ...f.criterios } })), tablas: x.tablas.map((t) => ({ ...t })),
          cond: [...x.cond], comentarios: [...x.comentarios], ops: [...x.ops], congelar: [...x.congelar], arrs: null };
        this.enCambio.add(i);
      }
      return this.hojas[i];
    }
    _ir(de, a) { if (!de.length) return null; const p = de.pop(); a.push({ hojas: this.hojas, nombres: this.nombres, activa: this.activa, nombre: p.nombre, sel: p.sel }); this.hojas = p.hojas; this.nombres = p.nombres; this.activa = p.activa; this.recalcular(); return p; }
    deshacer() { return this._ir(this.pasos, this.vueltas); }
    rehacer() { return this._ir(this.vueltas, this.pasos); }

    _set(H, f, c, x) {
      const k = key(f, c);
      if (!x || (x.v == null && x.f == null && !x.s)) { H.celdas.delete(k); return; }
      H.celdas.set(k, x); if (f > H.maxF) H.maxF = f; if (c > H.maxC) H.maxC = c;
    }
    /** Escribir en una celda lo que se tipeó. */
    poner(f, c, texto, h) {
      const i = h == null ? this.activa : h;
      this._cuidarMatriz(i, { f1: f, c1: c, f2: f, c2: c });
      let s = this.indiceEstilo(f, c, i);
      const e = this.estilos[s] || {}, conNf = (nf) => { if (nf && (!e.nf || e.nf === "General")) s = this.indice({ ...e, nf, nfn: undefined }); };
      if (e.nf === "@" && !/^=/.test(texto)) return this.cambiar("Escribir", () => this._set(this._w(i), f, c, { v: texto === "" ? null : texto, s }));
      if (/^[=+]./.test(texto) && !(texto[0] === "+" && typeof Fo.interpretar(texto).v === "number")) {
        let fo, mal;
        try { fo = P.deUsuario(texto.slice(1)); mal = P.revisar(fo); } catch (e) { mal = "sobra o falta algo cerca de «" + e.message + "»"; }
        if (mal) throw new Aviso("La fórmula no está bien escrita: " + mal + ".");
        conNf(this._formatoDe(fo, i));
        return this.cambiar("Escribir", () => this._set(this._w(i), f, c, { f: fo, s }));
      }
      const r = Fo.interpretar(texto);
      conNf(r.nf);
      const v = r.v && r.v.err ? P.fallo(r.v.err) : typeof r.v === "number" && this.d1904 && Fo.esFecha(r.nf) && r.v >= 1 ? r.v - 1462 : r.v;
      const sPct = typeof v === "number" && /%/.test(e.nf || "") && !/%/.test(texto) ? v / 100 : v;      // en una celda con %, escribir 5 es 5%
      return this.cambiar("Escribir", () => this._set(this._w(i), f, c, { v: sPct === "" ? null : sPct, s }));
    }
    /** El formato que hereda una fórmula simple de lo primero que nombra (sumar plata da plata). */
    _formatoDe(fo, h) {
      let ps; try { ps = P.piezas(fo); } catch (_) { return null; }
      if (ps.some((p) => p.t === "fun" && !/^(SUM|SUMIFS?|AVERAGE|MIN|MAX|MAXIFS|MINIFS|AVERAGEIFS?|TODAY|NOW|DATE|EDATE|EOMONTH|WORKDAY|IF|IFERROR|ROUND)$/.test(p.v)) || ps.some((p) => p.t === "op" && /[\/^&=<>]/.test(p.v))) return null;
      const fn = ps.find((p) => p.t === "fun");
      if (fn && /^(TODAY|DATE|EDATE|EOMONTH|WORKDAY)$/.test(fn.v)) return "dd/mm/yyyy";
      if (fn && fn.v === "NOW") return "dd/mm/yyyy h:mm";
      const refs = ps.filter((p) => p.t === "ref" && p.a.f != null && p.a.c != null);
      const nf = (p) => { const i = p.hoja == null ? h : this.hojas.findIndex((x) => x.nombre.toLowerCase() === p.hoja.toLowerCase()); return i < 0 ? null : this.estilo(p.a.f, p.a.c, i).nf; };
      if (!refs.length) return null;
      const n0 = nf(refs[0]);
      if (Fo.esFecha(n0) && refs.length > 1 && ps.some((p) => p.t === "op" && p.v === "-") && Fo.esFecha(nf(refs[1]))) return null;   // fecha − fecha = días
      return n0 && n0 !== "General" && n0 !== "@" ? n0 : null;
    }
    _cuidarMatriz(h, r) { for (const [k, x] of this.hojas[h].arrs || this._arrs(h)) { const a = P.leerRango(x.arr); if (a && cruzan(a, r) && !contiene(r, a) && !(a.f1 === a.f2 && a.c1 === a.c2)) throw new Aviso("Esa celda es parte de una fórmula de matriz (" + x.arr + "): hay que cambiarla entera."); } }
    _arrs(h) { const o = []; for (const [k, x] of this.hojas[h].celdas) if (x.arr) o.push([k, x]); return (this.hojas[h].arrs = o); }

    /** Las celdas de un rango que existen (o todas, si `todas`). */
    *enRango(H, r, todas) {
      if (todas) { for (let f = r.f1; f <= r.f2; f++) for (let c = r.c1; c <= r.c2; c++) yield [f, c, H.celdas.get(key(f, c))]; return; }
      if ((r.f2 - r.f1 + 1) * (r.c2 - r.c1 + 1) > H.celdas.size) { for (const [k, x] of [...H.celdas]) { const f = fDe(k), c = cDe(k); if (dentro(r, f, c)) yield [f, c, x]; } return; }
      for (let f = r.f1; f <= r.f2; f++) for (let c = r.c1; c <= r.c2; c++) { const x = H.celdas.get(key(f, c)); if (x) yield [f, c, x]; }
    }
    borrar(rs) { for (const r of rs) this._cuidarMatriz(this.activa, r); return this.cambiar("Borrar", () => { const H = this._w(); for (const r of rs) for (const [f, c, x] of this.enRango(H, r)) this._set(H, f, c, x.s ? { s: x.s } : null); H.arrs = null; }); }
    /** Cambia el estilo: `fn(estilo, f, c, rango)` devuelve lo que se le agrega. Columnas o filas enteras van a la columna o la fila. */
    conEstilo(rs, fn, nombre) {
      return this.cambiar(nombre || "Formato", () => {
        const H = this._w(), memo = new Map();
        const nuevo = (s, f, c, r, libre) => { const k = libre ? s : null; if (k != null && memo.has(k)) return memo.get(k); const e = this.estilos[s] || {}, q = this.indice({ ...e, ...fn(e, f, c, r) }); if (k != null) memo.set(k, q); return q; };
        const libre = fn.length < 2;
        for (const r of rs) {
          const colE = r.f1 === 0 && r.f2 >= P.MAXF - 1, filE = !colE && r.c1 === 0 && r.c2 >= AN - 1;
          if (colE || filE) {
            for (const [f, c, x] of [...this.enRango(H, r)]) this._set(H, f, c, { ...x, s: nuevo(x.s || 0, f, c, r, libre) });
            const m = colE ? H.cols : H.filas, a = colE ? r.c1 : r.f1, b = Math.min(colE ? r.c2 : r.f2, a + 20000);
            for (let q = a; q <= b; q++) { const o = m.get(q) || {}; m.set(q, { ...o, s: nuevo(o.s || 0, colE ? 0 : q, colE ? q : 0, r, libre) }); }
          } else {
            if ((r.f2 - r.f1 + 1) * (r.c2 - r.c1 + 1) > 500000) throw new Aviso("Es demasiado para darle formato de una vez. Elegí las columnas enteras, por su letra.");
            for (const [f, c, x] of this.enRango(H, r, true)) this._set(H, f, c, { ...x, s: nuevo(this.indiceEstilo(f, c), f, c, r, libre) });
          }
        }
      });
    }
    medida(eje, desde, hasta, cambio) { return this.cambiar(eje === "c" ? "Ancho de columna" : "Alto de fila", () => { const H = this._w(), m = eje === "c" ? H.cols : H.filas; for (let q = desde; q <= Math.min(hasta, desde + 20000); q++) m.set(q, { ...(m.get(q) || {}), ...(typeof cambio === "function" ? cambio(q) : cambio) }); }); }

    /* ── insertar y quitar filas y columnas ───────────────────────────── */
    estructura(eje, en, n) {
      const i = this.activa, tope = eje === "f" ? P.MAXF : AN;
      const H0 = this.hojas[i];
      if (n > 0 && (eje === "f" ? H0.maxF : H0.maxC) + n >= tope) throw new Aviso("No entran más " + (eje === "f" ? "filas" : "columnas") + ".");
      for (const [, x] of this._arrs(i)) { const a = P.leerRango(x.arr), t = a && P.correrTramo(a[eje + "1"], a[eje + "2"], en, n); if (a && a[eje + "1"] !== a[eje + "2"] && t && t[1] - t[0] !== a[eje + "2"] - a[eje + "1"]) throw new Aviso("Ahí hay una fórmula de matriz (" + x.arr + "): no se puede partir."); }
      for (const t of H0.tablas) if (eje === "f" && n < 0 && t.cab && t.r.f1 >= en && t.r.f1 < en - n && t.r.f2 >= en - n) throw new Aviso("Esa fila es el encabezado de la tabla «" + t.nombre + "»: no se puede quitar sola.");
      return this.cambiar((n > 0 ? "Insertar " : "Quitar ") + (eje === "f" ? "filas" : "columnas"), () => {
        const H = this._w(), corre = (r) => { const t = P.correrTramo(r[eje + "1"], r[eje + "2"], en, n); return t && { ...r, [eje + "1"]: t[0], [eje + "2"]: t[1] }; };
        const cs = new Map(), vieja = H.celdas;
        for (const [k, x] of vieja) { const p = { f: fDe(k), c: cDe(k) }, t = P.correrTramo(p[eje], p[eje], en, n); if (!t) continue; p[eje] = t[0]; cs.set(key(p.f, p.c), x); }
        H.celdas = cs;
        // las nuevas toman el formato de la de antes (arriba o a la izquierda), como en Excel
        if (n > 0 && en > 0) for (const [k, x] of vieja) if ((eje === "f" ? fDe(k) : cDe(k)) === en - 1 && x.s) for (let q = 0; q < n; q++) cs.set(eje === "f" ? key(en + q, cDe(k)) : key(fDe(k), en + q), { s: x.s });
        const meta = eje === "f" ? "filas" : "cols", m = new Map();
        for (const [q, o] of H[meta]) { const t = P.correrTramo(q, q, en, n); if (t && t[0] < tope) m.set(t[0], o); }
        if (n > 0 && en > 0 && H[meta].has(en - 1)) { const { o, fil, ...b } = H[meta].get(en - 1); for (let q = 0; q < n; q++) m.set(en + q, b); }
        H[meta] = m;
        H.uniones = H.uniones.map(corre).filter((r) => r && (r.f1 !== r.f2 || r.c1 !== r.c2));
        H.tablas = H.tablas.map((t) => ({ ...t, r: corre(t.r) })).filter((t) => t.r);
        H.filtros = H.filtros.map((f) => {
          const r = corre(f.r); if (!r) return null;
          if (eje === "f") return n < 0 && f.r.f1 >= en && f.r.f1 < en - n ? null : { ...f, r };
          const cr = {}; for (const [k, v] of Object.entries(f.criterios || {})) { const t = P.correrTramo(f.r.c1 + +k, f.r.c1 + +k, en, n); if (t) cr[t[0] - r.c1] = v; }
          return { ...f, r, criterios: cr };
        }).filter((f) => f && (!f.tabla || H.tablas.some((t) => t.parte === f.tabla)));
        H.cond = H.cond.map((c) => ({ rs: c.rs.map(corre).filter(Boolean), reglas: c.reglas.map((g) => ({ ...g, fs: g.fs.map((f) => P.correr(f, H.nombre, H.nombre, eje, en, n)) })) })).filter((c) => c.rs.length);
        H.comentarios = H.comentarios.map((c) => { const p = { f: c[0], c: c[1] }, t = P.correrTramo(p[eje], p[eje], en, n); if (!t) return null; p[eje] = t[0]; return [p.f, p.c, c[2]]; }).filter(Boolean);
        const kc = eje === "f" ? 0 : 1; if (H.congelar[kc] > en) H.congelar[kc] = Math.max(0, n > 0 ? H.congelar[kc] + n : Math.max(en, H.congelar[kc] + n));
        H.ops.push([eje, en, n]); H.arrs = null;
        this._formulas((f, propia) => P.correr(f, propia, H.nombre, eje, en, n));
        for (const [k, x] of H.celdas) if (x.arr) { const r = corre(P.leerRango(x.arr)); if (r) H.celdas.set(k, { ...x, arr: P.nombreRango(r) }); }
        this._medir(H);
      });
    }
    /** Pasa todas las fórmulas del libro (y los nombres) por fn(fórmula, hoja donde está). */
    _formulas(fn) {
      this.hojas.forEach((h, i) => { let W = null; for (const [k, x] of h.celdas) if (x.f != null) { const f = fn(x.f, h.nombre); if (f !== x.f) { W = W || this._w(i); const { cache, ...q } = x; W.celdas.set(k, P.compilar(f).a ? { ...q, f } : { ...x, f }); } } });
      this.nombres = this.nombres.map((n) => { const f = fn(n.f, n.local != null && this.hojas[n.local] ? this.hojas[n.local].nombre : ""); return f === n.f ? n : { ...n, f }; });
    }

    /* ── ordenar y filtrar ────────────────────────────────────────────── */
    /** La región con datos alrededor de una celda (Ctrl+E). */
    region(f, c) {
      const H = this.hoja, hay = (a, b) => { const x = H.celdas.get(key(a, b)); return !!x && (x.v != null || x.f != null); };
      let r = { f1: f, c1: c, f2: f, c2: c }, sigue = true;
      while (sigue) {
        sigue = false;
        const fila = (q) => { if (q < 0) return false; for (let k = Math.max(0, r.c1 - 1); k <= r.c2 + 1; k++) if (hay(q, k)) return true; return false; };
        const col = (q) => { if (q < 0) return false; for (let k = Math.max(0, r.f1 - 1); k <= r.f2 + 1; k++) if (hay(k, q)) return true; return false; };
        if (fila(r.f1 - 1)) { r.f1--; sigue = true; } if (fila(r.f2 + 1)) { r.f2++; sigue = true; } if (col(r.c1 - 1)) { r.c1--; sigue = true; } if (col(r.c2 + 1)) { r.c2++; sigue = true; }
      }
      return r;
    }
    /** ¿La primera fila del rango es un encabezado? (texto arriba y otra cosa, o negrita, abajo) */
    tieneEncabezado(r) {
      if (r.f1 === r.f2) return false;
      if (this.hoja.tablas.some((t) => t.cab && t.r.f1 === r.f1 && contiene(t.r, r)) || this.hoja.filtros.some((f) => f.r.f1 === r.f1 && cruzan(f.r, r))) return true;
      let textos = 0, otros = 0, distinto = false;
      for (let c = r.c1; c <= r.c2; c++) { const a = this.valor(r.f1, c), b = this.valor(r.f1 + 1, c); if (typeof a === "string") textos++; else if (a != null) otros++; if (typeof a === "string" && b != null && typeof b !== "string") distinto = true; if (!!this.estilo(r.f1, c).b !== !!this.estilo(r.f1 + 1, c).b || this.estilo(r.f1, c).fondo !== this.estilo(r.f1 + 1, c).fondo) distinto = true; }
      return textos > 0 && !otros && distinto;
    }
    ordenar(r, claves) {
      const i = this.activa, H0 = this.hojas[i];
      r = { ...r, f2: Math.min(r.f2, Math.max(H0.maxF, r.f1)), c2: Math.min(r.c2, Math.max(H0.maxC, r.c1)) };
      if (H0.uniones.some((u) => cruzan(u, r))) throw new Aviso("Hay celdas unidas en lo que se quiere ordenar. Separalas primero.");
      for (const [, x] of this._arrs(i)) if (cruzan(P.leerRango(x.arr), r)) throw new Aviso("Hay una fórmula de matriz en lo que se quiere ordenar.");
      const orden = []; for (let f = r.f1; f <= r.f2; f++) orden.push({ f, vs: claves.map((k) => this.valor(f, k.c, i)) });
      const vacio = (v) => v == null || v === "";
      orden.sort((a, b) => { for (let k = 0; k < claves.length; k++) { const x = a.vs[k], y = b.vs[k]; if (vacio(x) || vacio(y)) { if (vacio(x) !== vacio(y)) return vacio(x) ? 1 : -1; continue; } const d = P.esFallo(x) || P.esFallo(y) ? (P.esFallo(x) ? 1 : 0) - (P.esFallo(y) ? 1 : 0) : P.cmp(x, y); if (d) return claves[k].desc ? -d : d; } return a.f - b.f; });
      if (orden.every((o, k) => o.f === r.f1 + k)) return true;
      return this.cambiar("Ordenar", () => {
        const H = this._w(i), viejas = H0.celdas;
        orden.forEach((o, k) => { const f = r.f1 + k; for (let c = r.c1; c <= r.c2; c++) { const x = viejas.get(key(o.f, c)); if (!x) { H.celdas.delete(key(f, c)); continue; } if (x.f != null && f !== o.f) { const { cache, ...q } = x; H.celdas.set(key(f, c), { ...q, f: P.desplazar(x.f, f - o.f, 0) }); } else H.celdas.set(key(f, c), x); } });
        H.filtros.forEach((_, k) => this._aplicarFiltro(H, k));
      });
    }
    filtroEn(f, c) { return this.hoja.filtros.findIndex((x) => dentro(x.r, f, c)); }
    alternarFiltro(r) {
      const H = this.hoja, t = H.tablas.find((x) => cruzan(x.r, r)), k = H.filtros.findIndex((f) => (t ? f.tabla === t.parte : !f.tabla));
      if (k >= 0) return this.cambiar("Quitar el filtro", () => { const W = this._w(), [f] = W.filtros.splice(k, 1); this._mostrar(W, f.r); this._nombreFiltro(null); });
      if (!t && (r.f1 === r.f2 && r.c1 === r.c2)) r = this.region(r.f1, r.c1);
      if (t && !t.cab) throw new Aviso("La tabla no tiene encabezado para poner los filtros.");
      const q = t ? { ...t.r, f2: t.r.f2 - (t.tot || 0) } : r;
      if (q.f1 === q.f2) throw new Aviso("Para filtrar hace falta un encabezado y al menos una fila de datos.");
      return this.cambiar("Filtro", () => { this._w().filtros.push({ r: { ...q }, criterios: {}, otros: false, ...(t ? { tabla: t.parte } : {}) }); if (!t) this._nombreFiltro(q); });
    }
    _nombreFiltro(r) {
      const i = this.activa, n = "_xlnm._FilterDatabase";
      this.nombres = this.nombres.filter((x) => !(x.n === n && x.local === i));
      if (r) this.nombres = [...this.nombres, { n, local: i, f: P.comillaHoja(this.hojas[i].nombre) + `$${P.letra(r.c1)}$${r.f1 + 1}:$${P.letra(r.c2)}$${r.f2 + 1}`, x: { hidden: "1" } }];
    }
    _mostrar(H, r) { for (let f = r.f1 + 1; f <= r.f2; f++) { const m = H.filas.get(f); if (m && m.o && m.fil) { const { o, fil, ...q } = m; if (Object.keys(q).length) H.filas.set(f, q); else H.filas.delete(f); } } }
    _pasa(f, fila, i, menos) { for (const [k, vs] of Object.entries(f.criterios)) if (+k !== menos) { const t = this.texto(fila, f.r.c1 + +k, i).t.trim().toLowerCase(); if (!vs.some((v) => v.trim().toLowerCase() === t)) return false; } return true; }
    _aplicarFiltro(H, k) {
      const f = H.filtros[k]; if (f.otros) return;
      this.motor.limpiar(); this._mostrar(H, f.r);
      if (!Object.keys(f.criterios).length) return;
      for (let q = f.r.f1 + 1; q <= f.r.f2; q++) if (!this._pasa(f, q, this.hojas.indexOf(H))) { const m = H.filas.get(q) || {}; if (!m.o) H.filas.set(q, { ...m, o: true, fil: true }); }
    }
    /** Los valores distintos de una columna del filtro, con los que hoy se ven. */
    valoresFiltro(k, col) {
      const f = this.hoja.filtros[k], m = new Map();
      for (let q = f.r.f1 + 1; q <= f.r.f2; q++) if (f.otros || this._pasa(f, q, this.activa, col)) { const t = this.texto(q, f.r.c1 + col).t.trim(); if (!m.has(t)) m.set(t, { t, v: this.valor(q, f.r.c1 + col), n: 0 }); m.get(t).n++; }
      const el = f.criterios[col] && new Set(f.criterios[col].map((x) => x.trim().toLowerCase()));
      return [...m.values()].sort((a, b) => (a.t === "" ? 1 : b.t === "" ? -1 : P.esFallo(a.v) || P.esFallo(b.v) ? 0 : P.cmp(a.v, b.v))).map((x) => ({ ...x, si: !el || el.has(x.t.toLowerCase()) }));
    }
    filtrar(k, col, vals) { return this.cambiar("Filtrar", () => { const H = this._w(), f = H.filtros[k]; if (f.otros) { f.otros = false; f.criterios = {}; } if (vals == null) delete f.criterios[col]; else f.criterios[col] = vals; this._aplicarFiltro(H, k); }); }

    /* ── unir, congelar ───────────────────────────────────────────────── */
    unir(r) {
      const H0 = this.hoja;
      if (H0.uniones.some((u) => contiene(r, u) && contiene(u, r))) return this.cambiar("Separar celdas", () => { const H = this._w(); H.uniones = H.uniones.filter((u) => !cruzan(u, r)); });
      if (r.f1 === r.f2 && r.c1 === r.c2) return false;
      if (H0.tablas.some((t) => cruzan(t.r, r))) throw new Aviso("En una tabla no se pueden unir celdas.");
      if (r.f2 - r.f1 > 10000 || r.c2 - r.c1 > 1000) throw new Aviso("Es demasiado para unir.");
      return this.cambiar("Unir celdas", () => {
        const H = this._w(); H.uniones = H.uniones.filter((u) => !cruzan(u, r)); H.uniones.push({ ...r });
        let primero = null; for (const [f, c, x] of [...this.enRango(H, r)]) { if (x.v == null && x.f == null) continue; if (!primero) { primero = x; if (f !== r.f1 || c !== r.c1) { this._set(H, r.f1, r.c1, { ...x }); this._set(H, f, c, x.s ? { s: x.s } : null); } } else this._set(H, f, c, x.s ? { s: x.s } : null); }
      });
    }
    separar(rs) { return this.cambiar("Separar celdas", () => { const H = this._w(), n = H.uniones.length; H.uniones = H.uniones.filter((u) => !rs.some((r) => cruzan(u, r))); return n !== H.uniones.length; }); }
    /** Lo que se perdería al unir (más de una celda con algo). */
    seriaPerdida(r) { let n = 0; for (const [, , x] of this.enRango(this.hoja, r)) if (x.v != null || x.f != null) n++; return n > 1; }
    union(f, c) { return this.hoja.uniones.find((u) => dentro(u, f, c)) || null; }
    /** Agranda un rango hasta abarcar las uniones que toca. */
    conUniones(r) { let q = { ...r }, otra = true; while (otra) { otra = false; for (const u of this.hoja.uniones) if (cruzan(u, q) && !contiene(q, u)) { q = { f1: Math.min(q.f1, u.f1), c1: Math.min(q.c1, u.c1), f2: Math.max(q.f2, u.f2), c2: Math.max(q.c2, u.c2) }; otra = true; } } return q; }
    congelar(f, c) { return this.cambiar("Inmovilizar", () => { this._w().congelar = [f, c]; }); }

    /* ── copiar, pegar, rellenar ──────────────────────────────────────── */
    /** Una foto de un rango (las filas escondidas por un filtro no se copian). */
    copiar(r, cortar) {
      const H = this.hoja; r = { ...r, f2: Math.min(r.f2, Math.max(H.maxF, r.f1)), c2: Math.min(r.c2, Math.max(H.maxC, r.c1)) };
      if ((r.f2 - r.f1 + 1) * (r.c2 - r.c1 + 1) > 500000) throw new Aviso("Es demasiado para copiar de una vez.");
      const filas = []; for (let f = r.f1; f <= r.f2; f++) { const m = H.filas.get(f); if (cortar || !(m && m.fil)) filas.push(f); }
      return { hoja: H.nombre, r, cortar: !!cortar, filas, nc: r.c2 - r.c1 + 1, version: this.version, uniones: H.uniones.filter((u) => contiene(r, u)),
        celdas: filas.map((f) => { const o = []; for (let c = r.c1; c <= r.c2; c++) { const x = H.celdas.get(key(f, c)), v = this.valor(f, c); o.push({ x, s: this.indiceEstilo(f, c), v }); } return o; }),
        texto: filas.map((f) => { const o = []; for (let c = r.c1; c <= r.c2; c++) o.push(this.texto(f, c).t); return o; }) };
    }
    /** modo: "todo" | "valores" | "formato" | "formulas". Devuelve el rango pegado. */
    pegar(clip, d, modo) {
      modo = modo || "todo";
      const nf = clip.celdas.length, nc = clip.nc, iO = this.hojas.findIndex((h) => h.nombre === clip.hoja), cortar = clip.cortar && iO >= 0 && modo === "todo";
      let rf = 1, rc = 1; const af = d.f2 - d.f1 + 1, ac = d.c2 - d.c1 + 1;
      if (!cortar) { if (af % nf === 0 && (af <= 100000)) rf = af / nf; if (ac % nc === 0 && ac <= 2000) rc = ac / nc; }
      const r = { f1: d.f1, c1: d.c1, f2: d.f1 + nf * rf - 1, c2: d.c1 + nc * rc - 1 };
      if (r.f2 >= P.MAXF || r.c2 >= AN) throw new Aviso("No entra: lo copiado se sale de la hoja.");
      this._cuidarMatriz(this.activa, r);
      this.cambiar("Pegar", () => {
        const H = this._w();
        if (cortar) {
          const O = this._w(iO);
          for (const [f, c] of [...this.enRango(O, clip.r)]) O.celdas.delete(key(f, c));
          if (iO !== this.activa || true) O.uniones = O.uniones.filter((u) => !contiene(clip.r, u));
        }
        if (modo === "todo") H.uniones = H.uniones.filter((u) => !cruzan(u, r));
        for (let a = 0; a < nf * rf; a++) for (let b = 0; b < nc * rc; b++) {
          const f = d.f1 + a, c = d.c1 + b, o = clip.celdas[a % nf][b % nc], yo = H.celdas.get(key(f, c)), x = o.x || {};
          const s = modo === "todo" || modo === "formato" ? o.s : this.indiceEstilo(f, c);
          if (modo === "formato") { this._set(H, f, c, { ...(yo || {}), s }); continue; }
          if (x.f != null && modo !== "valores") {
            const { cache, arr, cm, vm, ...q } = x, fo = cortar ? x.f : P.desplazar(x.f, f - clip.filas[a % nf], c - (clip.r.c1 + b % nc));
            this._set(H, f, c, { ...q, f: iO >= 0 && iO !== this.activa && cortar ? this._aOtraHoja(fo, clip.hoja) : fo, s, ...(P.compilar(fo).a ? {} : { cache }) });
          } else this._set(H, f, c, { v: x.f != null ? (P.esFallo(o.v) ? o.v : o.v) : x.v, s, ...(x.ss != null ? { ss: x.ss } : {}) });
        }
        if (modo === "todo") for (const u of clip.uniones) for (let a = 0; a < rf; a++) for (let b = 0; b < rc; b++) if (clip.filas.length === clip.r.f2 - clip.r.f1 + 1) H.uniones.push({ f1: u.f1 - clip.r.f1 + d.f1 + a * nf, f2: u.f2 - clip.r.f1 + d.f1 + a * nf, c1: u.c1 - clip.r.c1 + d.c1 + b * nc, c2: u.c2 - clip.r.c1 + d.c1 + b * nc });
        H.arrs = null;
        if (cortar) { const df = d.f1 - clip.r.f1, dc = d.c1 - clip.r.c1, des = this.hoja.nombre; this._formulas((f, propia) => P.seguir(f, propia, clip.hoja, clip.r, des, df, dc)); this._medir(this._w(iO)); }
      });
      return r;
    }
    /** Una fórmula que se corta y se pega en otra hoja sigue mirando a la de antes. */
    _aOtraHoja(f, vieja) { let ps; try { ps = P.piezas(f); } catch (_) { return f; } return P.aTexto(ps.map((p) => (p.t === "ref" && p.hoja == null ? { ...p, hoja: vieja } : p)), false); }
    /** Pegar texto de afuera (filas y columnas separadas por tabuladores). */
    pegarTexto(filas, d) {
      const r = { f1: d.f1, c1: d.c1, f2: d.f1 + filas.length - 1, c2: d.c1 + Math.max(...filas.map((x) => x.length)) - 1 };
      if (r.f2 >= P.MAXF || r.c2 >= AN) throw new Aviso("No entra: lo copiado se sale de la hoja.");
      this._cuidarMatriz(this.activa, r);
      this.cambiar("Pegar", () => filas.forEach((x, a) => x.forEach((t, b) => { try { this.poner(d.f1 + a, d.c1 + b, t); } catch (e) { if (!(e instanceof Aviso)) throw e; this._set(this._w(), d.f1 + a, d.c1 + b, { v: t, s: this.indiceEstilo(d.f1 + a, d.c1 + b) }); } })));
      return r;
    }
    /** Estirar `o` hasta `d` (que lo contiene): series de números, fechas y «Plano 1, Plano 2…»; las fórmulas se corren. */
    rellenar(o, d, copiar) {
      const eje = d.f1 < o.f1 || d.f2 > o.f2 ? "f" : "c", otro = eje === "f" ? "c" : "f";
      this._cuidarMatriz(this.activa, d);
      return this.cambiar("Rellenar", () => {
        const H = this._w(), n = o[eje + "2"] - o[eje + "1"] + 1;
        for (let q = o[otro + "1"]; q <= o[otro + "2"]; q++) {
          const en = (k) => (eje === "f" ? [k, q] : [q, k]), base = [];
          for (let k = o[eje + "1"]; k <= o[eje + "2"]; k++) base.push({ x: H.celdas.get(key(...en(k))) || {}, s: this.indiceEstilo(...en(k)) });
          const serie = copiar ? null : this._serie(base.map((b) => b.x), base.map((b) => this.estilos[b.s] || {}));
          for (let k = d[eje + "1"]; k <= d[eje + "2"]; k++) {
            if (k >= o[eje + "1"] && k <= o[eje + "2"]) continue;
            const i = k - o[eje + "1"], b = base[((i % n) + n) % n], [f, c] = en(k);
            if (b.x.f != null) { const { cache, arr, cm, vm, ...y } = b.x, de = o[eje + "1"] + ((i % n) + n) % n; this._set(H, f, c, { ...y, f: P.desplazar(b.x.f, eje === "f" ? k - de : 0, eje === "c" ? k - de : 0), s: b.s }); }
            else this._set(H, f, c, { ...(serie ? { v: serie(i) } : { v: b.x.v, ...(b.x.ss != null ? { ss: b.x.ss } : {}) }), s: b.s });
          }
        }
      });
    }
    _serie(xs, es) {
      if (xs.some((x) => x.f != null)) return null;
      const vs = xs.map((x) => x.v), n = vs.length;
      if (vs.every((v) => typeof v === "number")) {
        const fecha = Fo.esFecha(es[0].nf);
        if (n === 1) return fecha ? (i) => vs[0] + i : null;
        const a = (vs[n - 1] - vs[0]) / (n - 1);
        if (fecha) {                              // de mes en mes
          const ds = vs.map((v) => P.aFecha(v, this.d1904)), m = ds.map((x) => x.getUTCFullYear() * 12 + x.getUTCMonth()), dm = m[1] - m[0];
          if (dm && ds.every((x, k) => x.getUTCDate() === ds[0].getUTCDate() && m[k] === m[0] + dm * k)) return (i) => { const t = m[0] + dm * i, u = new Date(Date.UTC(Math.floor(t / 12), t % 12 + 1, 0)).getUTCDate(); return P.aSerie(Math.floor(t / 12), t % 12, Math.min(ds[0].getUTCDate(), u), this.d1904); };
        }
        const mx = (n - 1) / 2, my = vs.reduce((s, v) => s + v, 0) / n; let nu = 0, de = 0; vs.forEach((v, k) => { nu += (k - mx) * (v - my); de += (k - mx) * (k - mx); });
        const recta = vs.every((v, k) => Math.abs(v - (vs[0] + a * k)) < 1e-9 * Math.max(1, Math.abs(v))), p = recta ? a : nu / de, b = recta ? vs[0] : my - p * mx;
        return (i) => parseFloat((b + p * i).toPrecision(14));
      }
      if (vs.every((v) => typeof v === "string")) {
        for (const L of LISTAS) { const k = vs.map((v) => L.findIndex((x) => x.toLowerCase() === v.toLowerCase())); if (k[0] >= 0 && k.every((x) => x >= 0)) { const p = n > 1 ? k[1] - k[0] : 1; if (k.every((x, j) => (((k[0] + p * j) % L.length) + L.length) % L.length === x)) { const may = vs[0][0] === vs[0][0].toUpperCase(); return (i) => { const t = L[(((k[0] + p * i) % L.length) + L.length) % L.length]; return may ? t[0].toUpperCase() + t.slice(1) : t; }; } } }
        const ms = vs.map((v) => /^([\s\S]*?)(\d{1,9})$/.exec(v));
        if (ms.every((m) => m && m[1] === ms[0][1])) { const p = n > 1 ? +ms[1][2] - +ms[0][2] : 1, l = ms[0][2][0] === "0" ? ms[0][2].length : 0; if (ms.every((m, k) => +m[2] === +ms[0][2] + p * k)) return (i) => ms[0][1] + String(Math.abs(+ms[0][2] + p * i)).padStart(l, "0"); }
      }
      return null;
    }

    /* ── las hojas ────────────────────────────────────────────────────── */
    nombreLibre(base) { const u = new Set(this.hojas.map((h) => h.nombre.toLowerCase())); let n = base || "Hoja1", k = 1; if (!base) while (u.has(n.toLowerCase())) n = "Hoja" + ++k; else for (k = 2; u.has(n.toLowerCase()); k++) n = base.slice(0, 26) + " (" + k + ")"; return n; }
    _reindexar(mapa) { this.nombres = this.nombres.map((n) => (n.local == null ? n : { ...n, local: mapa(n.local) })).filter((n) => n.local == null || n.local >= 0); this.enCambio = new Set([...this.enCambio].map(mapa).filter((x) => x >= 0)); }
    agregarHoja() { return this.cambiar("Agregar hoja", () => { const k = this.activa + 1; this.hojas.splice(k, 0, { ...hojaVacia(this.nombreLibre()), maxF: -1, maxC: -1 }); this._reindexar((i) => (i >= k ? i + 1 : i)); this.activa = k; }); }
    duplicarHoja(i) { return this.cambiar("Duplicar hoja", () => { const h = this.hojas[i]; this.hojas.splice(i + 1, 0, { ...h, nombre: this.nombreLibre(h.nombre), parte: null, tablas: [], filtros: h.filtros.filter((f) => !f.tabla), comentarios: [], cond: [], ops: [] }); this._reindexar((k) => (k > i ? k + 1 : k)); this.activa = i + 1; const W = this._w(i + 1); for (const [k, x] of W.celdas) if (x.ss != null) { const { ss, ...q } = x; W.celdas.set(k, q); } }); }
    quitarHoja(i) { if (this.hojas.filter((h) => h.estado === "visible").length < 2 && this.hojas[i].estado === "visible") throw new Aviso("El libro tiene que tener al menos una hoja a la vista."); return this.cambiar("Quitar hoja", () => { const n = this.hojas[i].nombre; this._formulas((f) => P.renombrar(f, n, null)); this.hojas.splice(i, 1); this._reindexar((k) => (k === i ? -1 : k > i ? k - 1 : k)); let a = Math.min(this.activa > i ? this.activa - 1 : this.activa, this.hojas.length - 1); if (this.hojas[a].estado !== "visible") a = this.hojas.findIndex((h) => h.estado === "visible"); this.activa = a; }); }
    moverHoja(i, a) { if (a < 0 || a >= this.hojas.length || a === i) return false; return this.cambiar("Mover hoja", () => { const act = this.hojas[this.activa], orden = this.hojas.map((_, k) => k); orden.splice(a, 0, orden.splice(i, 1)[0]); this.hojas = orden.map((k) => this.hojas[k]); this._reindexar((k) => orden.indexOf(k)); this.activa = this.hojas.indexOf(act); }); }
    renombrarHoja(i, nombre) {
      nombre = nombre.trim();
      if (!nombre || nombre.length > 31 || /[\[\]:*?/\\]/.test(nombre) || /^'|'$/.test(nombre)) throw new Aviso("El nombre de la hoja va de 1 a 31 letras, sin [ ] : * ? / \\ ni apóstrofos en las puntas.");
      if (this.hojas.some((h, k) => k !== i && h.nombre.toLowerCase() === nombre.toLowerCase())) throw new Aviso("Ya hay una hoja que se llama «" + nombre + "».");
      const vieja = this.hojas[i].nombre; if (vieja === nombre) return false;
      return this.cambiar("Cambiar el nombre", () => { this._formulas((f) => P.renombrar(f, vieja, nombre)); this._w(i).nombre = nombre; });
    }
    estadoHoja(i, estado) { if (estado !== "visible" && this.hojas.filter((h) => h.estado === "visible").length < 2) throw new Aviso("Tiene que quedar al menos una hoja a la vista."); return this.cambiar(estado === "visible" ? "Mostrar hoja" : "Ocultar hoja", () => { this._w(i).estado = estado; if (this.hojas[this.activa].estado !== "visible") this.activa = this.hojas.findIndex((h) => h.estado === "visible"); }); }

    /* ── buscar ───────────────────────────────────────────────────────── */
    buscar(que, desde, atras) {
      const q = que.toLowerCase(), H = this.hoja, ks = [];
      if (!q) return null;
      for (const [k, x] of H.celdas) if (x.v != null || x.f != null) { const f = fDe(k), c = cDe(k); if (this.texto(f, c).t.toLowerCase().includes(q) || (x.f != null ? "=" + P.aUsuario(x.f) : Fo.paraEditar(x.v)).toLowerCase().includes(q)) ks.push(k); }
      ks.sort((a, b) => a - b); if (!ks.length) return null;
      const y = desde ? key(desde.f, desde.c) : -1, k = atras ? [...ks].reverse().find((z) => z < y) ?? ks[ks.length - 1] : ks.find((z) => z > y) ?? ks[0];
      return { f: fDe(k), c: cDe(k), n: ks.length, k: ks.indexOf(k) + 1 };
    }
    /** Reemplaza en lo escrito (no en los resultados de las fórmulas). Devuelve cuántas celdas. */
    reemplazar(que, por, sola) {
      const re = new RegExp(que.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"); let n = 0;
      if (!que) return 0;
      this.cambiar("Reemplazar", () => { for (const [k] of [...this.hoja.celdas]) { const f = fDe(k), c = cDe(k); if (sola && (sola.f !== f || sola.c !== c)) continue; const x = this.celda(f, c); if (x.v == null && x.f == null) continue; if (typeof x.v === "boolean" || P.esFallo(x.v)) continue; const t = this.paraEditar(f, c), u = t.replace(re, () => por); if (u !== t) { try { this.poner(f, c, u); n++; } catch (e) { if (!(e instanceof Aviso)) throw e; } } } return n > 0; });
      return n;
    }

    /* ── cómo se ve: tablas y formato condicional ─────────────────────── */
    /** El estilo de la celda con el de su tabla debajo y el condicional encima. */
    estiloVisto(f, c) {
      const H = this.hoja, e = this.estilo(f, c);
      let o = e;
      if (H.tablas.length) for (const t of H.tablas) if (dentro(t.r, f, c) && t.estilo) {
        const cab = t.cab && f === t.r.f1, tot = t.tot && f > t.r.f2 - t.tot;
        const d = cab ? t.estilo.cab : tot ? t.estilo.tot : t.bandas ? ((f - t.r.f1 - (t.cab ? 1 : 0)) % 2 ? t.estilo.dos : t.estilo.uno) : null;
        const b = { ...(t.estilo.todo || {}), ...(d || {}) };
        o = { ...b, ...e }; if (b.color && (!e.color || e.color === "#000000")) o.color = b.color; if (b.b) o.b = true;
      }
      if (H.cond.length) { const d = this.condicional(f, c); if (d) o = { ...o, ...d, ...(d.bo ? { bo: { ...(o.bo || {}), ...d.bo } } : {}) }; }
      return o;
    }
    condicional(f, c) {
      const k = key(f, c); if (this._cond.has(k)) return this._cond.get(k);
      const i = this.activa, H = this.hoja, rs = [];
      for (const x of H.cond) if (x.rs.some((r) => dentro(r, f, c))) for (const g of x.reglas) rs.push([g, Math.min(...x.rs.map((r) => r.f1)), Math.min(...x.rs.map((r) => r.c1))]);
      let d = null;
      for (const [g, f0, c0] of rs.sort((a, b) => a[0].p - b[0].p)) {
        const ev = (t) => this.motor.suelta(P.desplazar(t, f - f0, c - c0), i, f, c);
        let si = false;
        if (g.tipo === "cellIs") {
          const v = this.valor(f, c), a = ev(g.fs[0]), b = g.fs[1] != null ? ev(g.fs[1]) : null;
          if (!P.esFallo(v) && !P.esFallo(a) && a != null) { const x = P.cmp(v, a); si = { equal: x === 0, notEqual: x !== 0, greaterThan: x > 0, lessThan: x < 0, greaterThanOrEqual: x >= 0, lessThanOrEqual: x <= 0, between: b != null && x >= 0 && P.cmp(v, b) <= 0, notBetween: b != null && (x < 0 || P.cmp(v, b) > 0) }[g.op] || false; }
        } else if (g.fs.length) { const r = ev(g.fs[0]); si = r === true || (typeof r === "number" && r !== 0); }
        if (si) { d = { ...g.d, ...(d || {}) }; if (g.corta) break; }
      }
      this._cond.set(k, d); return d;
    }
    /** Suma, promedio y cuenta de lo elegido (lo que se ve). */
    resumen(rs) {
      let n = 0, nn = 0, s = 0, mi = Infinity, ma = -Infinity, err = null; const H = this.hoja, vistas = new Set();
      for (const r of rs) for (const [f, c, x] of this.enRango(H, r)) { const k = key(f, c); if (vistas.has(k) || (x.v == null && x.f == null)) continue; vistas.add(k); const m = H.filas.get(f); if (m && m.fil) continue; const v = this.valor(f, c); if (v == null) continue; n++; if (typeof v === "number") { nn++; s += v; if (v < mi) mi = v; if (v > ma) ma = v; } else if (P.esFallo(v)) err = v; }
      return { n, nn, suma: parseFloat(s.toPrecision(15)), prom: nn ? s / nn : null, min: mi, max: ma, err };
    }
  }
  const LISTAS = [["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"], ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
    ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"], ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]];
  function limpio(e) { const o = {}; for (const k of ["b", "i", "u", "k", "color", "fondo", "fuente", "tam", "nf", "ah", "av", "aj", "sang", "rot", "bo"]) { const v = e[k]; if (v == null || v === false || v === "" || v === 0 || (k === "nf" && v === "General") || (k === "bo" && !Object.values(v).some(Boolean))) continue; o[k] = k === "bo" ? Object.fromEntries(["i", "d", "a", "b"].filter((q) => v[q]).map((q) => [q, v[q]])) : v; } return o; }
  const claveEstilo = (e) => JSON.stringify(limpio(e));

  const M = { Planilla, Aviso, dentro, cruzan, contiene, key };
  if (typeof module !== "undefined" && module.exports) module.exports = M;
  global.LOWPlanillaLibro = M;
})(typeof window !== "undefined" ? window : globalThis);
