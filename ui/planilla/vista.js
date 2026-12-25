/* ══════════════════════════════════════════════════════════════════════════
   LA VISTA DE LA PLANILLA — las medidas de filas y columnas, y el dibujo

   Se dibuja en un canvas sólo lo que está en la pantalla: una planilla de
   cien mil filas se mueve igual que una de diez. Acá no hay eventos: los
   maneja editor-planilla.js.

   @module planilla/vista
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const P = global.LOWPlanillaFormulas, AN = P.MAXC, ALTO_CAB = 22;
  const pincel = document.createElement("canvas").getContext("2d"), medidas = new Map();
  const fuente = (e, z) => (e.i ? "italic " : "") + (e.b ? "700 " : "400 ") + (((e.tam || 11) * 96) / 72 * (z || 1)).toFixed(2) + "px " + JSON.stringify(e.fuente || "Calibri") + ", Carlito, Arial, sans-serif";
  function medir(t, f) { const k = f + "\n" + t; let w = medidas.get(k); if (w == null) { if (medidas.size > 40000) medidas.clear(); pincel.font = f; w = pincel.measureText(t).width; medidas.set(k, w); } return w; }
  const renglon = (e) => Math.ceil((((e.tam || 11) * 96) / 72) * 1.32);
  function partir(t, f, ancho) {
    const out = [];
    for (const p of t.split(/\r?\n/)) {
      let l = "";
      for (const w of p.split(/(?<=[\s-])/)) {
        if (medir((l + w).trimEnd(), f) <= ancho) { l += w; continue; }
        if (l) { out.push(l.trimEnd()); l = ""; }
        let r = w; while (medir(r.trimEnd(), f) > ancho && r.length > 1) { let n = r.length - 1; while (n > 1 && medir(r.slice(0, n), f) > ancho) n = n > 40 ? n >> 1 : n - 1; out.push(r.slice(0, n)); r = r.slice(n); }
        l = r;
      }
      out.push(l.trimEnd());
    }
    return out;
  }

  /* ── las medidas: dónde cae cada fila y columna (sin zoom) ───────────── */
  class Eje {
    constructor(base, especiales, tope) { this.base = base; this.tope = tope; this.q = especiales.map((x) => x[0]); this.m = especiales.map((x) => x[1]); this.d = []; let s = 0; for (const m of this.m) { this.d.push(s); s += m - base; } this.s = s; }
    _i(n) { let a = 0, b = this.q.length; while (a < b) { const m = (a + b) >> 1; if (this.q[m] < n) a = m + 1; else b = m; } return a; }
    de(n) { const i = this._i(n); return i < this.q.length && this.q[i] === n ? this.m[i] : this.base; }
    en(n) { const i = this._i(n); return n * this.base + (i < this.q.length ? this.d[i] : this.s); }
    a(p) { let a = 0, b = this.tope - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.en(m) <= p) a = m; else b = m - 1; } return a; }
  }
  const geos = new WeakMap();
  function geo(L) {
    const H = L.hoja; let g = geos.get(H); if (g) return g;
    const cs = [...H.cols].filter(([, m]) => m.o || m.w != null).sort((a, b) => a[0] - b[0]).map(([c, m]) => [c, m.o ? 0 : m.w]);
    g = { c: new Eje(H.ancho, cs, AN) };
    const alto = new Map(); for (const [f, m] of H.filas) if (m.o) alto.set(f, 0); else if (m.h != null) alto.set(f, m.h);
    // las filas sin alto propio crecen con lo que tienen adentro (letra grande, texto en varios renglones)
    const una = new Set(); for (const u of H.uniones) if (u.f2 - u.f1 < 200 && u.c2 - u.c1 < 200) for (let f = u.f1; f <= u.f2; f++) for (let c = u.c1; c <= u.c2; c++) una.add(f * AN + c);
    const pide = new Map();
    for (const [k, x] of H.celdas) {
      const e = L.estilos[x.s || 0]; if (!e || !((e.tam || 11) > 11 || e.aj) || (x.v == null && x.f == null)) continue;
      const f = Math.floor(k / AN), c = k % AN; if (alto.has(f) || una.has(k)) continue;
      const n = e.aj ? partir(L.texto(f, c).t, fuente(e), g.c.de(c) - 6).length : 1, h = Math.max(H.alto, n * renglon(e) + 1); if (h > (pide.get(f) || H.alto)) pide.set(f, Math.min(546, h));
    }
    for (const [f, h] of pide) alto.set(f, h);
    g.f = new Eje(H.alto, [...alto].sort((a, b) => a[0] - b[0]), P.MAXF);
    geos.set(H, g); return g;
  }

  /* ── dónde está cada cosa en la pantalla ─────────────────────────────── */
  class Vista {
    constructor(L, z, sx, sy, w, h) {
      this.L = L; this.z = z; this.w = w; this.h = h; this.g = geo(L); this.H = L.hoja;
      [this.cf, this.cc] = L.hoja.congelar;
      this.sx = sx; this.sy = sy; this.ch = ALTO_CAB;
      const ultima = this.g.f.a((sy + h) / z); this.cw = Math.max(34, String(ultima + 1).length * 8 + 12);
    }
    X(c) { return this.cw + Math.round(this.g.c.en(c) * this.z) - (c >= this.cc ? this.sx : 0); }
    Y(f) { return this.ch + Math.round(this.g.f.en(f) * this.z) - (f >= this.cf ? this.sy : 0); }
    get fx() { return this.cw + Math.round(this.g.c.en(this.cc) * this.z); }
    get fy() { return this.ch + Math.round(this.g.f.en(this.cf) * this.z); }
    aCol(x) { return Math.max(0, this.g.c.a((x - this.cw + (x >= this.fx ? this.sx : 0) + 0.5) / this.z)); }
    aFila(y) { return Math.max(0, this.g.f.a((y - this.ch + (y >= this.fy ? this.sy : 0) + 0.5) / this.z)); }
    rect(r) { const x = this.X(r.c1), y = this.Y(r.f1); return { x, y, w: this._fin("c", r.c2) - x, h: this._fin("f", r.f2) - y }; }
    _fin(e, n) { return e === "c" ? this.X(n) + Math.round(this.g.c.en(n + 1) * this.z) - Math.round(this.g.c.en(n) * this.z) : this.Y(n) + Math.round(this.g.f.en(n + 1) * this.z) - Math.round(this.g.f.en(n) * this.z); }
    tramos(e, a, b) {      // las filas o columnas que se ven entre a y b (px)
      const out = [], E = this.g[e], fijo = e === "c" ? this.cc : this.cf, pos = e === "c" ? (n) => this.X(n) : (n) => this.Y(n);
      let n = e === "c" ? this.aCol(a) : this.aFila(a); if (a >= (e === "c" ? this.fx : this.fy)) n = Math.max(n, fijo);
      for (; n < E.tope; n++) { const p = pos(n); if (p >= b) break; const m = this._fin(e, n) - p; if (m > 0 && p + m > a) out.push({ n, p, m }); if (n < fijo && n === fijo - 1 && a < (e === "c" ? this.fx : this.fy)) break; }
      return out;
    }
    cuadrantes() { const { fx, fy, cw, ch, w, h } = this, o = [[fx, fy, w, h]]; if (this.cf) o.push([fx, ch, w, fy]); if (this.cc) o.push([cw, fy, fx, h]); if (this.cf && this.cc) o.push([cw, ch, fx, fy]); return o.filter((q) => q[2] > q[0] && q[3] > q[1]); }
  }

  const ANCHO_BORDE = { medium: 2, mediumDashed: 2, mediumDashDot: 2, mediumDashDotDot: 2, thick: 3, double: 3 };
  const GUION = { dashed: [3, 2], mediumDashed: [6, 3], dotted: [1, 1], hair: [1, 1], dashDot: [5, 2, 1, 2], mediumDashDot: [6, 2, 2, 2], dashDotDot: [5, 2, 1, 2, 1, 2], mediumDashDotDot: [6, 2, 2, 2, 2, 2], slantDashDot: [5, 2, 1, 2] };
  function linea(x, tipo, color, a, b, c, d) {
    const w = ANCHO_BORDE[tipo] || 1; x.strokeStyle = color; x.setLineDash(GUION[tipo] || []);
    const una = (k) => { x.beginPath(); if (b === d) { x.moveTo(a, b + k); x.lineTo(c, d + k); } else { x.moveTo(a + k, b); x.lineTo(c + k, d); } x.stroke(); };
    if (tipo === "double") { x.lineWidth = 1; una(-1.5); una(0.5); } else { x.lineWidth = w; una(w % 2 ? -0.5 : 0); }
    x.setLineDash([]);
  }

  /** El texto de una celda en su rectángulo. `libre`: cuánto puede salirse a cada lado. */
  function texto(x, v, e, val, t, r, libre) {
    if (t.t === "" || t.t == null) return;
    const z = v.z, num = typeof val === "number", f = fuente(e, z), pad = 3 * z, sang = (e.sang || 0) * 9 * z;
    let ah = e.ah || (num ? "right" : typeof val === "boolean" || P.esFallo(val) ? "center" : "left"), s = t.t; if (ah === "centerContinuous" || ah === "distributed") ah = "center"; if (ah === "fill" || ah === "justify") ah = "left";
    x.font = f; x.fillStyle = t.color || e.color || "#000"; x.textBaseline = "alphabetic";
    const util = r.w - 2 * pad - sang, alto = renglon(e) * z;
    let ls;
    if (e.rot && e.rot !== 255) { // girado
      const g = e.rot <= 90 ? -e.rot : e.rot - 90; x.save(); x.beginPath(); x.rect(r.x, r.y, r.w, r.h); x.clip(); x.translate(r.x + r.w / 2, r.y + r.h / 2); x.rotate((g * Math.PI) / 180); x.textAlign = "center"; x.fillText(s, 0, alto * 0.28); x.restore(); return;
    }
    if (e.aj && !num) ls = partir(s, f, Math.max(4, util)); else {
      s = s.replace(/\r?\n/g, ""); let w = medir(s, f);
      if (num && w > util + 1) { // un número no se sale nunca
        if (!e.nf || e.nf === "General") { for (let d = 10; d >= 1; d--) { const u = String(+val.toPrecision(d)).replace(".", ","); if (medir(u, f) <= util + 1 && (Math.abs(val) < Math.pow(10, d) || /e/.test(u))) { s = u.replace("e", "E"); w = 0; break; } } }
        if (w) s = "#".repeat(Math.max(1, Math.floor(util / medir("#", f))));
      }
      ls = [s];
    }
    const total = ls.length * alto; let y = e.av === "top" ? r.y : e.av === "center" || e.av === "justify" || e.av === "distributed" ? r.y + (r.h - total) / 2 : r.y + r.h - total - z; if (ls.length > 1 && total > r.h) y = Math.max(y, r.y);
    const px = ah === "right" ? r.x + r.w - pad - sang : ah === "center" ? r.x + r.w / 2 : r.x + pad + sang;
    x.save(); x.beginPath(); x.rect(r.x - (libre ? libre[0] : 0), r.y, r.w - 1 + (libre ? libre[0] + libre[1] : 0), r.h); x.clip(); x.textAlign = ah === "center" ? "center" : ah === "right" ? "right" : "left";
    for (const l of ls) {
      const by = y + alto * 0.77; x.fillText(l, px, by);
      if (e.u || e.k) { const w = medir(l, f), x0 = ah === "right" ? px - w : ah === "center" ? px - w / 2 : px; if (e.u) x.fillRect(x0, by + 1.5 * z, w, Math.max(1, z)); if (e.k) x.fillRect(x0, by - alto * 0.22, w, Math.max(1, z)); }
      y += alto;
    }
    x.restore();
  }

  function cuadrante(x, v, q, op) {
    const { L, H } = v, [ax, ay, bx, by] = q, cols = v.tramos("c", ax, bx), filas = v.tramos("f", ay, by);
    x.save(); x.beginPath(); x.rect(ax, ay, bx - ax, by - ay); x.clip(); x.fillStyle = "#fff"; x.fillRect(ax, ay, bx - ax, by - ay);
    if (!cols.length || !filas.length) { x.restore(); return; }
    if (H.cuad) { x.fillStyle = "#d9dce1"; for (const c of cols) x.fillRect(c.p + c.m - 1, ay, 1, by - ay); for (const f of filas) x.fillRect(ax, f.p + f.m - 1, bx - ax, 1); }
    const f1 = filas[0].n, f2 = filas[filas.length - 1].n, c1 = cols[0].n, c2 = cols[cols.length - 1].n;
    const us = H.uniones.filter((u) => u.f1 <= f2 && u.f2 >= f1 && u.c1 <= c2 && u.c2 >= c1), en = (f, c) => us.length && us.some((u) => f >= u.f1 && f <= u.f2 && c >= u.c1 && c <= u.c2);
    const est = new Map(), E = (f, c) => { const k = f * AN + c; let e = est.get(k); if (!e) est.set(k, (e = L.estiloVisto(f, c))); return e; };
    for (const f of filas) for (const c of cols) { if (en(f.n, c.n)) continue; const e = E(f.n, c.n); if (e.fondo) { x.fillStyle = e.fondo; x.fillRect(c.p - 1, f.p - 1, c.m + 1, f.m + 1); } }
    const cajas = us.map((u) => ({ u, r: v.rect(u), e: E(u.f1, u.c1) }));
    for (const { r, e } of cajas) { x.fillStyle = e.fondo || "#fff"; x.fillRect(r.x, r.y, r.w - 1, r.h - 1); }
    const lleno = (f, c) => { const y = H.celdas.get(f * AN + c); return !!y && (y.v != null || y.f != null) && y.v !== ""; };
    for (const f of filas) {
      const pinta = (c, p, m) => {
        const k = H.celdas.get(f.n * AN + c); if (!k || (k.v == null && k.f == null) || en(f.n, c)) return;
        const e = E(f.n, c), val = L.valor(f.n, c), t = L.texto(f.n, c); if (t.t === "") return;
        let libre = null;
        if (typeof val === "string" && !e.aj && !e.rot) {
          const ah = e.ah || "left", falta = medir(t.t, fuente(e, v.z)) + 6 * v.z + (e.sang || 0) * 9 * v.z - m;
          if (falta > 0 && ah !== "fill") {
            const pide = ah === "center" ? falta / 2 : falta, lado = (d) => { let s = 0; for (let q2 = c + d; q2 >= 0 && q2 < AN && s < pide; q2 += d) { if (lleno(f.n, q2) || en(f.n, q2)) break; const an = v._fin("c", q2) - v.X(q2); if (H.cuad && an > 0) { const e2 = E(f.n, q2); x.fillStyle = e2.fondo || E(f.n, d > 0 ? q2 - 1 : q2).fondo || "#fff"; x.fillRect(d > 0 ? v.X(q2) - 1 : v._fin("c", q2) - 1, f.p, 1, f.m - 1); } s += an; } return s; };
            libre = [ah === "right" || ah === "center" ? lado(-1) : 0, ah !== "right" ? lado(1) : 0];
          }
        }
        texto(x, v, e, val, t, { x: p, y: f.p, w: m, h: f.m }, libre);
      };
      // el texto que viene de una celda que quedó a la izquierda, fuera de la vista
      for (let c = c1 - 1, n = 0; c >= 0 && n < 60; c--, n++) if (lleno(f.n, c)) { if (!lleno(f.n, c1)) pinta(c, v.X(c), v._fin("c", c) - v.X(c)); break; }
      for (const c of cols) pinta(c.n, c.p, c.m);
      for (let c = c2 + 1, n = 0; c < AN && n < 20; c++, n++) if (lleno(f.n, c)) { if (/right|center/.test(E(f.n, c).ah || "")) pinta(c, v.X(c), v._fin("c", c) - v.X(c)); break; }
    }
    for (const { u, r, e } of cajas) texto(x, v, e, L.valor(u.f1, u.c1), L.texto(u.f1, u.c1), r, null);
    for (const f of filas) for (const c of cols) { let b = E(f.n, c.n).bo; if (!b) continue; const u = us.length && us.find((q) => f.n >= q.f1 && f.n <= q.f2 && c.n >= q.c1 && c.n <= q.c2); if (u) b = { a: f.n === u.f1 && b.a, b: f.n === u.f2 && b.b, i: c.n === u.c1 && b.i, d: c.n === u.c2 && b.d }; const X1 = c.p, Y1 = f.p, X2 = c.p + c.m, Y2 = f.p + f.m; if (b.a) linea(x, b.a[0], b.a[1], X1 - 1, Y1, X2, Y1); if (b.b) linea(x, b.b[0], b.b[1], X1 - 1, Y2, X2, Y2); if (b.i) linea(x, b.i[0], b.i[1], X1, Y1 - 1, X1, Y2); if (b.d) linea(x, b.d[0], b.d[1], X2, Y1 - 1, X2, Y2); }
    x.fillStyle = "#d33"; for (const [f, c] of H.comentarios) if (f >= f1 && f <= f2 && c >= c1 && c <= c2) { const r = v.rect(L.union(f, c) || { f1: f, c1: c, f2: f, c2: c }); if (r.w > 0 && r.h > 0) { x.beginPath(); x.moveTo(r.x + r.w - 8, r.y); x.lineTo(r.x + r.w - 1, r.y); x.lineTo(r.x + r.w - 1, r.y + 7); x.fill(); } }
    H.filtros.forEach((fi) => { if (fi.r.f1 < f1 || fi.r.f1 > f2) return; for (const c of cols) if (c.n >= fi.r.c1 && c.n <= fi.r.c2) { const b = botonFiltro(v, fi.r.f1, c.n), on = !!(fi.criterios || {})[c.n - fi.r.c1]; if (!b) continue; x.fillStyle = on ? op.acento : "#f2f3f5"; x.strokeStyle = on ? op.acento : "#a4a9b3"; x.lineWidth = 1; x.beginPath(); x.rect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1); x.fill(); x.stroke(); x.fillStyle = on ? "#fff" : "#444"; x.beginPath(); x.moveTo(b.x + 4, b.y + 6); x.lineTo(b.x + b.w - 4, b.y + 6); x.lineTo(b.x + b.w / 2, b.y + b.h - 5); x.fill(); } });

    /* la selección */
    const marco = (r, col, an, guion) => { const k = v.rect(r); x.strokeStyle = col; x.lineWidth = an; x.setLineDash(guion || []); x.strokeRect(k.x - 0.5, k.y - 0.5, k.w, k.h); x.setLineDash([]); return k; };
    const act = L.union(op.act.f, op.act.c) || { f1: op.act.f, c1: op.act.c, f2: op.act.f, c2: op.act.c };
    if (!op.editando) for (const r of [...op.otras, op.r]) { const k = v.rect(r), a = v.rect(act); x.save(); x.beginPath(); x.rect(k.x, k.y, k.w, k.h); x.rect(a.x + a.w, a.y, -a.w, a.h); x.clip("evenodd"); x.globalAlpha = 0.13; x.fillStyle = op.acento; x.fillRect(k.x, k.y, k.w, k.h); x.restore(); }
    if (!op.editando || op.editando === "aca") { for (const r of op.otras) marco(r, op.acento, 1); const k = marco(op.r, op.acento, 2); if (op.otras.length) marco(act, op.acento, 1); if (!op.editando && !op.otras.length) { x.fillStyle = "#fff"; x.fillRect(k.x + k.w - 5, k.y + k.h - 5, 9, 9); x.fillStyle = op.acento; x.fillRect(k.x + k.w - 4, k.y + k.h - 4, 7, 7); } }
    for (const m of op.marcos) marco(m.r, m.color, m.an || 2, m.guion);
    x.restore();
  }
  function botonFiltro(v, f, c) { const r = v.rect(v.L.union(f, c) || { f1: f, c1: c, f2: f, c2: c }); return r.w < 20 || r.h < 12 ? null : { x: r.x + r.w - 18, y: r.y + r.h - Math.min(18, r.h), w: 16, h: Math.min(16, r.h - 2) }; }

  /** op: { act, r, otras, editando, marcos, acento } */
  function pintar(x, v, op) {
    const { w, h, cw, ch } = v; x.fillStyle = "#fff"; x.fillRect(0, 0, w, h);
    for (const q of v.cuadrantes()) cuadrante(x, v, q, op);
    x.fillStyle = "#7d8490"; if (v.cf) x.fillRect(0, v.fy - 1, w, 1); if (v.cc) x.fillRect(v.fx - 1, 0, 1, h);
    /* los encabezados */
    const rs = [...op.otras, op.r]; x.font = "500 11px Figtree, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
    const lado = (e, a, b) => {
      for (const t of v.tramos(e, a, b)) {
        const en = rs.some((r) => t.n >= r[e + "1"] && t.n <= r[e + "2"]), todo = rs.some((r) => t.n >= r[e + "1"] && t.n <= r[e + "2"] && (e === "c" ? r.f1 === 0 && r.f2 >= P.MAXF - 1 : r.c1 === 0 && r.c2 >= AN - 1));
        const [X, Y, W, A] = e === "c" ? [t.p, 0, t.m, ch] : [0, t.p, cw, t.m];
        x.fillStyle = todo ? op.acento : en ? "#d6d9df" : "#eceef1"; x.fillRect(X, Y, W, A); x.fillStyle = "#c3c7cf"; if (e === "c") x.fillRect(X + W - 1, 0, 1, A); else x.fillRect(0, Y + A - 1, W, 1);
        x.fillStyle = todo ? "#fff" : "#3b4049"; if (A > 9 && W > 9) { x.save(); x.beginPath(); x.rect(X, Y, W, A); x.clip(); x.fillText(e === "c" ? P.letra(t.n) : String(t.n + 1), X + W / 2, Y + A / 2 + 0.5); x.restore(); }
      }
    };
    const banda = (X, Y, W, A, fn) => { x.save(); x.beginPath(); x.rect(X, Y, W, A); x.clip(); fn(); x.restore(); };
    banda(v.fx, 0, w, ch, () => lado("c", v.fx, w)); if (v.cc) banda(cw, 0, v.fx - cw, ch, () => lado("c", cw, v.fx));
    banda(0, v.fy, cw, h, () => lado("f", v.fy, h)); if (v.cf) banda(0, ch, cw, v.fy - ch, () => lado("f", ch, v.fy));
    x.fillStyle = "#eceef1"; x.fillRect(0, 0, cw, ch); x.fillStyle = "#a4a9b3"; x.beginPath(); x.moveTo(cw - 5, 6); x.lineTo(cw - 5, ch - 5); x.lineTo(cw - 17, ch - 5); x.fill();
    x.fillStyle = "#a4a9b3"; x.fillRect(0, ch - 1, w, 1); x.fillRect(cw - 1, 0, 1, h);
  }

  /** El ancho que pide el contenido de una columna. */
  function anchoJusto(L, c) { let m = 0, n = 0; for (const [k, x] of L.hoja.celdas) if (k % AN === c && (x.v != null || x.f != null) && n++ < 5000) { const f = Math.floor(k / AN); if (L.union(f, c)) continue; const e = L.estiloVisto(f, c), an = Math.max(...L.texto(f, c).t.split("\n").map((l) => medir(l, fuente(e)))) + 9 + (e.sang || 0) * 9; if (an > m) m = an; } return m ? Math.min(1790, Math.ceil(m)) : null; }

  global.LOWPlanillaVista = { Vista, pintar, geo, botonFiltro, anchoJusto, fuente, medir, partir, renglon };
})(window);
