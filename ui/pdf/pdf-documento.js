/* ══════════════════════════════════════════════════════════════════════════
   EL DOCUMENTO PDF: PÁGINAS, ANOTACIONES, FORMULARIOS Y GUARDAR

   La otra mitad del pedido de Mauro (dic-2026): la parte «Adobe Reader» —
   resaltar, notas, cuadros de texto, dibujo a mano, formas, llenar
   formularios, rotar / borrar / ordenar / unir páginas— y el puente entre el
   archivo y el editor de objetos (pdf-contenido.js).

   Se apoya en pdf-lib (MIT, ui/vendor/pdf): lee el archivo, deja tocar sus
   objetos y lo vuelve a escribir. Las anotaciones se escriben COMO
   ANOTACIONES DE VERDAD del PDF (Highlight, Text, FreeText, Ink, Square,
   Circle, Line), cada una con su apariencia dibujada, así Acrobat, Chrome,
   Edge o Preview las muestran iguales y se pueden seguir editando allá.

   Nada acá toca el DOM: se prueba en node (tools/run_pdf_tests.js).

   @module pdf/documento
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const L = () => global.PDFLib || (typeof require === "function" ? require("../vendor/pdf/pdf-lib.min.js") : null);
  const C = () => (global.LOW && global.LOW.pdf && global.LOW.pdf.contenido) || (typeof require === "function" ? require("./pdf-contenido.js") : null);

  /* ── bytes ↔ cadena binaria ───────────────────────────────────────────── */
  function aBinario(u8) {
    let s = ""; for (let k = 0; k < u8.length; k += 8192) s += String.fromCharCode.apply(null, u8.subarray(k, k + 8192));
    return s;
  }
  function deBinario(s) { const u = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) u[k] = s.charCodeAt(k) & 255; return u; }

  /* ── WinAnsi (la codificación de las fuentes estándar) ────────────────── */
  const WIN = { 0x80: 0x20AC, 0x82: 0x201A, 0x83: 0x0192, 0x84: 0x201E, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02C6, 0x89: 0x2030, 0x8A: 0x0160,
    0x8B: 0x2039, 0x8C: 0x0152, 0x8E: 0x017D, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201C, 0x94: 0x201D, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
    0x98: 0x02DC, 0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A, 0x9C: 0x0153, 0x9E: 0x017E, 0x9F: 0x0178 };
  const charWin = (code) => String.fromCharCode(WIN[code] || code);

  const ESTANDAR = ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique", "Times-Roman", "Times-Bold", "Times-Italic",
    "Times-BoldItalic", "Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique"];
  /** La fuente estándar más parecida a una incrustada (para reescribir texto). */
  function estandarParecida(base) {
    const b = String(base || "").replace(/^[A-Z]{6}\+/, "");
    const neg = /bold|black|heavy|semibold|demi/i.test(b), ita = /italic|oblique/i.test(b);
    let fam = /courier|mono|consol/i.test(b) ? "Courier" : /times|serif|roman|georgia|garamond|minion|cambria|book/i.test(b) && !/sans/i.test(b) ? "Times" : "Helvetica";
    if (fam === "Times") return neg && ita ? "Times-BoldItalic" : neg ? "Times-Bold" : ita ? "Times-Italic" : "Times-Roman";
    const suf = neg && ita ? "-BoldOblique" : neg ? "-Bold" : ita ? "-Oblique" : "";
    return fam + suf;
  }

  /* ── utilidades de objetos PDF ────────────────────────────────────────── */
  const N = (s) => L().PDFName.of(s);
  function num(v) { if (!v) return null; if (typeof v.asNumber === "function") return v.asNumber(); if (typeof v.numberValue === "number") return v.numberValue; return null; }
  function nombreDe(v) { return v && typeof v.decodeText === "function" && v.constructor.name !== "PDFHexString" && v.constructor.name !== "PDFString" ? v.decodeText() : v && v.asString ? String(v.asString()).replace(/^\//, "") : null; }
  function arr(doc, v) { const a = v && doc.context.lookup(v); return a && typeof a.asArray === "function" ? a.asArray().map((x) => doc.context.lookup(x)) : null; }
  function nums(doc, v) { const a = arr(doc, v); return a ? a.map(num) : null; }
  function texto(v) { try { return v && typeof v.decodeText === "function" ? v.decodeText() : null; } catch (e) { return null; } }
  function bytesDeStream(st) {
    const P = L();
    if (!st) return new Uint8Array(0);
    if (st instanceof P.PDFRawStream) return P.decodePDFRawStream(st).decode();
    if (typeof st.getUnencodedContents === "function") return st.getUnencodedContents();
    return st.getContents();
  }

  /** Lee un CMap ToUnicode: código → texto. */
  function leerToUnicode(s) {
    const mapa = new Map(); let bytes = 1;
    const hex = (h) => parseInt(h, 16);
    const utf16 = (h) => { let o = ""; for (let k = 0; k + 4 <= h.length; k += 4) o += String.fromCharCode(hex(h.substr(k, 4))); if (h.length === 2) o = String.fromCharCode(hex(h)); return o; };
    const cs = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(s); if (cs) bytes = cs[1].length / 2;
    for (const b of s.match(/beginbfchar[\s\S]*?endbfchar/g) || []) {
      for (const m of b.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) mapa.set(hex(m[1]), utf16(m[2]));
    }
    for (const b of s.match(/beginbfrange[\s\S]*?endbfrange/g) || []) {
      for (const m of b.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<([0-9a-fA-F]*)>|\[([^\]]*)\])/g)) {
        const lo = hex(m[1]), hi = hex(m[2]);
        if (m[4] != null) {
          const base = m[4]; const pre = base.slice(0, -4), u = hex(base.slice(-4) || "0");
          for (let c = lo; c <= hi && c - lo < 65536; c++) mapa.set(c, utf16(pre) + String.fromCharCode(u + c - lo));
        } else {
          const lista = [...m[5].matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => utf16(x[1]));
          lista.forEach((t, k) => mapa.set(lo + k, t));
        }
      }
    }
    return { mapa, bytes };
  }

  /* ════════════════════════════════════════════════════════════════════════ */
  class DocPDF {
    /** Abre los bytes de un PDF. Si está cifrado se puede ver pero no editar. */
    static async abrir(bytes) {
      const P = L();
      const d = await P.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
      return new DocPDF(d);
    }
    static async nuevo(ancho, alto) {
      const P = L(); const d = await P.PDFDocument.create(); d.addPage([ancho || 595.28, alto || 841.89]); return new DocPDF(d);
    }
    constructor(d) { this.d = d; this.cifrado = !!d.isEncrypted; this._cache = new Map(); this._fuentes = new Map(); }

    get paginas() { return this.d.getPageCount(); }
    pagina(i) { return this.d.getPage(i); }
    olvidar() { this._cache.clear(); }
    info(i) {
      const p = this.pagina(i), mb = p.getMediaBox();
      return { ancho: mb.width, alto: mb.height, x: mb.x, y: mb.y, rot: p.getRotation().angle };
    }

    /* ── contenido (objetos estilo Illustrator) ─────────────────────────── */
    leerContenido(i) {
      const p = this.pagina(i), ctx = this.d.context;
      const c = p.node.Contents ? p.node.Contents() : ctx.lookup(p.node.get(N("Contents")));
      if (!c) return "";
      const lista = typeof c.asArray === "function" ? c.asArray().map((r) => ctx.lookup(r)) : [c];
      return lista.map((st) => aBinario(bytesDeStream(st))).join("\n");
    }
    _recursos(i) {
      const p = this.pagina(i), ctx = this.d.context;
      const res = p.node.Resources && p.node.Resources();
      const fuentes = {}, xobjetos = {};
      if (!res) return { fuentes, xobjetos };
      const dF = res.lookup(N("Font"));
      if (dF && dF.entries) for (const [k, v] of dF.entries()) { try { fuentes[k.decodeText()] = this._infoFuente(ctx.lookup(v)); } catch (e) { /* fuente rota: queda la vacía */ } }
      const dX = res.lookup(N("XObject"));
      if (dX && dX.entries) for (const [k, v] of dX.entries()) {
        const x = ctx.lookup(v); if (!x || !x.dict) continue;
        const sub = nombreDe(x.dict.get(N("Subtype")));
        xobjetos[k.decodeText()] = sub === "Image" ? { tipo: "imagen" } : { tipo: "form", caja: nums(this.d, x.dict.get(N("BBox"))), matriz: nums(this.d, x.dict.get(N("Matrix"))) };
      }
      return { fuentes, xobjetos };
    }
    _infoFuente(fd) {
      const P = L(), ctx = this.d.context;
      const sub = nombreDe(fd.get(N("Subtype"))), base = (nombreDe(fd.get(N("BaseFont"))) || "").replace(/^[A-Z]{6}\+/, "");
      let tu = null; const tuS = ctx.lookup(fd.get(N("ToUnicode")));
      if (tuS && tuS.dict) { try { tu = leerToUnicode(aBinario(bytesDeStream(tuS))); } catch (e) { tu = null; } }
      if (sub === "Type0") {
        const desc = arr(this.d, fd.get(N("DescendantFonts")))?.[0];
        const dw = (desc && num(ctx.lookup(desc.get(N("DW"))))) || 1000;
        const anchos = new Map(); const W = desc && arr(this.d, desc.get(N("W")));
        if (W) for (let k = 0; k < W.length;) {
          const a = num(W[k]); const b = W[k + 1];
          if (b && typeof b.asArray === "function") { b.asArray().forEach((x, j) => anchos.set(a + j, num(ctx.lookup(x)))); k += 2; }
          else { const z = num(b), w = num(W[k + 2]); for (let c = a; c <= z && c - a < 65536; c++) anchos.set(c, w); k += 3; }
        }
        return { base, bytes: 2, escala: 0.001, ancho: (c) => (anchos.has(c) ? anchos.get(c) : dw), unicode: (c) => (tu && tu.mapa.get(c)) || "" };
      }
      const primero = num(ctx.lookup(fd.get(N("FirstChar")))) || 0;
      const W = nums(this.d, fd.get(N("Widths")));
      const desc = ctx.lookup(fd.get(N("FontDescriptor")));
      const falta = (desc && desc.get && num(ctx.lookup(desc.get(N("MissingWidth"))))) || 0;
      let escala = 0.001;
      if (sub === "Type3") { const fm = nums(this.d, fd.get(N("FontMatrix"))); if (fm) escala = fm[0]; }
      let ancho;
      if (W) ancho = (c) => { const w = W[c - primero]; return w == null ? falta || 500 : w; };
      else {
        const std = ESTANDAR.includes(base) ? base : estandarParecida(base);
        let emb = null; try { emb = P.StandardFontEmbedder.for(std); } catch (e) { emb = null; }
        const memo = new Map();
        ancho = (c) => { if (memo.has(c)) return memo.get(c); let w = 500; try { if (emb) w = emb.widthOfTextAtSize(charWin(c), 1000); } catch (e) { w = 500; } memo.set(c, w); return w; };
      }
      return { base, bytes: 1, escala, ancho, unicode: (c) => (tu && tu.mapa.get(c)) || (c >= 32 ? charWin(c) : "") };
    }

    /** Programa + objetos de la página `i` (cacheado hasta el próximo cambio). */
    analizar(i) {
      if (this._cache.has(i)) return this._cache.get(i);
      const s = this.leerContenido(i);
      const a = C().analizar(s, this._recursos(i));
      const r = { s, analisis: a, objetos: a.objetos, grupos: C().agruparTextos(a.objetos) };
      this._cache.set(i, r);
      return r;
    }
    ponerContenido(i, s) {
      const ctx = this.d.context;
      const st = ctx.flateStream(deBinario(s));
      this.pagina(i).node.set(N("Contents"), ctx.register(st));
      this._cache.delete(i);
    }
    /** Aplica cambios a objetos y/o agrega programa nuevo arriba de todo. */
    editar(i, cambios, agregar) {
      if (this.cifrado) throw new Error("el PDF está protegido: se puede leer y anotar en otra copia, no editar");
      const a = this.analizar(i);
      this.ponerContenido(i, C().editar(a.s, a.analisis, cambios, agregar));
    }

    _recursoDict(i, tipo) {
      const p = this.pagina(i), ctx = this.d.context;
      p.node.normalize();
      const res = p.node.Resources();
      let d = res.lookup(N(tipo));
      if (!d) { d = ctx.obj({}); res.set(N(tipo), d); }
      return d;
    }
    /** Pone una fuente estándar en la página y devuelve su nombre («/LOW_Helvetica»). */
    fuenteEstandar(i, base) {
      const P = L(), ctx = this.d.context;
      base = ESTANDAR.includes(base) ? base : estandarParecida(base);
      let ref = this._fuentes.get(base);
      if (!ref) {
        const emb = P.StandardFontEmbedder.for(base), W = [];
        for (let c = 32; c <= 255; c++) { let w = 0; try { w = emb.widthOfTextAtSize(charWin(c), 1000); } catch (e) { w = 0; } W.push(Math.round(w)); }
        ref = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: base, Encoding: "WinAnsiEncoding", FirstChar: 32, LastChar: 255, Widths: W }));
        this._fuentes.set(base, ref);
      }
      const clave = "LOW_" + base.replace(/[^A-Za-z0-9]/g, "");
      this._recursoDict(i, "Font").set(N(clave), ref);
      this._cache.delete(i);
      return "/" + clave;
    }
    /** Texto → «<hex>» en WinAnsi; lo que no entra queda como «?». */
    codificar(base, t) {
      const P = L(), emb = P.StandardFontEmbedder.for(ESTANDAR.includes(base) ? base : estandarParecida(base));
      let ok = ""; for (const ch of String(t)) { try { emb.encodeText(ch); ok += ch; } catch (e) { ok += "?"; } }
      return emb.encodeText(ok).toString();
    }
    medir(base, t, tam) {
      const P = L(), emb = P.StandardFontEmbedder.for(ESTANDAR.includes(base) ? base : estandarParecida(base));
      let w = 0; for (const ch of String(t)) { try { w += emb.widthOfTextAtSize(ch, tam); } catch (e) { w += tam * 0.5; } }
      return w;
    }
    /** Incrusta una imagen PNG/JPEG en la página; devuelve el nombre del recurso. */
    async agregarImagen(i, bytes, esPng) {
      const img = esPng ? await this.d.embedPng(bytes) : await this.d.embedJpg(bytes);
      await img.embed();
      const clave = "LOWIm" + Date.now().toString(36) + Math.floor(Math.random() * 1e4);
      this._recursoDict(i, "XObject").set(N(clave), img.ref);
      this._cache.delete(i);
      return { nombre: clave, ancho: img.width, alto: img.height };
    }

    /* ── anotaciones (estilo Reader) ────────────────────────────────────── */
    _annots(i) {
      const p = this.pagina(i), ctx = this.d.context;
      const a = ctx.lookup(p.node.get(N("Annots")));
      return a && a.asArray ? a.asArray() : [];
    }
    anotaciones(i) {
      const ctx = this.d.context, out = [];
      for (const ref of this._annots(i)) {
        const d = ctx.lookup(ref); if (!d || !d.get) continue;
        const tipo = nombreDe(d.get(N("Subtype")));
        if (!tipo || tipo === "Link" || tipo === "Widget" || tipo === "Popup") continue;
        const nm = texto(ctx.lookup(d.get(N("NM")))) || "";
        out.push({ ref: ref.toString(), tipo, caja: nums(this.d, d.get(N("Rect"))), color: nums(this.d, d.get(N("C"))),
          contenido: texto(ctx.lookup(d.get(N("Contents")))) || "", autor: texto(ctx.lookup(d.get(N("T")))) || "", propia: nm.startsWith("LOW-") });
      }
      return out;
    }
    _buscarAnnot(i, refTxt) {
      for (const ref of this._annots(i)) if (ref.toString() === refTxt) return { ref, d: this.d.context.lookup(ref) };
      return null;
    }

    _apariencia(spec, caja) {
      const ctx = this.d.context, C0 = C(), f = C0.fmt;
      const rgb = (c) => (c || [0, 0, 0]).map(f).join(" ");
      const res = {};
      let s = "";
      const lw = spec.ancho || 1.5;
      switch (spec.tipo) {
        case "Highlight":
          res.ExtGState = { GSm: { Type: "ExtGState", BM: "Multiply", ca: 1, CA: 1 } };
          s = "/GSm gs " + rgb(spec.color) + " rg " + spec.quads.map((q) => [q[0], q[1], q[2] - q[0], q[3] - q[1]].map(f).join(" ") + " re").join(" ") + " f";
          break;
        case "Underline": case "StrikeOut":
          s = rgb(spec.color) + " RG " + spec.quads.map((q) => {
            const h = q[3] - q[1], y = spec.tipo === "Underline" ? q[1] + h * 0.08 : q[1] + h * 0.42;
            return f(Math.max(0.5, h * 0.07)) + " w " + f(q[0]) + " " + f(y) + " m " + f(q[2]) + " " + f(y) + " l S";
          }).join(" ");
          break;
        case "Ink":
          s = "1 J 1 j " + f(lw) + " w " + rgb(spec.color) + " RG " + spec.trazos.map((t) => t.map((p, k) => f(p[0]) + " " + f(p[1]) + (k ? " l" : " m")).join(" ") + (t.length === 1 ? " " + f(t[0][0] + 0.01) + " " + f(t[0][1]) + " l" : "") + " S").join(" ");
          break;
        case "Square": case "Circle": {
          const [x0, y0, x1, y1] = spec.caja, m = lw / 2;
          const path = spec.tipo === "Square" ? [x0 + m, y0 + m, x1 - x0 - lw, y1 - y0 - lw].map(f).join(" ") + " re"
            : C0.segsATexto(C0.elipseSegs((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0 - lw) / 2, (y1 - y0 - lw) / 2));
          s = f(lw) + " w " + rgb(spec.color) + " RG " + (spec.relleno ? rgb(spec.relleno) + " rg " + path + " B" : path + " S");
          break;
        }
        case "Line": {
          const [x1, y1, x2, y2] = spec.linea;
          s = "1 J 1 j " + f(lw) + " w " + rgb(spec.color) + " RG " + f(x1) + " " + f(y1) + " m " + f(x2) + " " + f(y2) + " l S";
          if (spec.flecha) {
            const ang = Math.atan2(y2 - y1, x2 - x1), t = Math.max(8, lw * 4);
            const a1 = [x2 - t * Math.cos(ang - 0.45), y2 - t * Math.sin(ang - 0.45)], a2 = [x2 - t * Math.cos(ang + 0.45), y2 - t * Math.sin(ang + 0.45)];
            s += " " + f(a1[0]) + " " + f(a1[1]) + " m " + f(x2) + " " + f(y2) + " l " + f(a2[0]) + " " + f(a2[1]) + " l S";
          }
          break;
        }
        case "FreeText": {
          const [x0, y0, x1, y1] = spec.caja, tam = spec.tam || 12;
          res.Font = { Helv: this._helv() };
          if (spec.relleno) s += rgb(spec.relleno) + " rg " + [x0, y0, x1 - x0, y1 - y0].map(f).join(" ") + " re f ";
          if (spec.borde) s += "1 w " + rgb(spec.color) + " RG " + [x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1].map(f).join(" ") + " re S ";
          const lineas = this._envolver(spec.contenido || "", tam, x1 - x0 - 6);
          s += "BT " + rgb(spec.colorTexto || [0, 0, 0]) + " rg /Helv " + f(tam) + " Tf " + f(tam * 1.2) + " TL " + f(x0 + 3) + " " + f(y1 - 3 - tam * 0.9) + " Td " +
            lineas.map((l, k) => (k ? "T* " : "") + this.codificar("Helvetica", l) + " Tj").join(" ") + " ET";
          break;
        }
        case "Text": {
          const [x0, y0] = spec.caja, c = rgb(spec.color || [1, 0.85, 0.2]);
          s = c + " rg 0.35 0.3 0.1 RG 0.8 w " + f(x0 + 1) + " " + f(y0 + 4) + " 18 15 re B 0.35 0.3 0.1 RG 1 w " +
            [11, 14, 17].map((y) => f(x0 + 4) + " " + f(y0 + y) + " m " + f(x0 + 16) + " " + f(y0 + y) + " l S").join(" ") +
            " " + c + " rg " + f(x0 + 5) + " " + f(y0 + 4) + " m " + f(x0 + 3) + " " + f(y0) + " l " + f(x0 + 9) + " " + f(y0 + 4) + " l f";
          break;
        }
      }
      const st = ctx.stream(s, { Type: "XObject", Subtype: "Form", BBox: caja, Resources: ctx.obj(res) });
      return ctx.register(st);
    }
    _helv() {
      if (!this._helvRef) { const ctx = this.d.context; this._helvRef = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" })); }
      return this._helvRef;
    }
    _envolver(t, tam, ancho) {
      const out = [];
      for (const parrafo of String(t).split(/\r?\n/)) {
        let linea = "";
        for (const pal of parrafo.split(/(\s+)/)) {
          const prueba = linea + pal;
          if (linea && this.medir("Helvetica", prueba.trimEnd(), tam) > ancho) { out.push(linea.trimEnd()); linea = pal.trimStart(); }
          else linea = prueba;
        }
        out.push(linea.trimEnd());
      }
      return out;
    }
    _cajaDeSpec(spec) {
      const C0 = C(); const m = (spec.ancho || 1.5) + 2;
      if (spec.quads) return spec.quads.reduce((c, q) => C0.mat.unirCajas(c, q), null);
      if (spec.trazos) { const b = C0.mat.cajaDe(spec.trazos.flat()); return [b[0] - m, b[1] - m, b[2] + m, b[3] + m]; }
      if (spec.linea) { const [a, b, c, d] = spec.linea, t = spec.flecha ? Math.max(10, (spec.ancho || 1.5) * 5) : m; return [Math.min(a, c) - t, Math.min(b, d) - t, Math.max(a, c) + t, Math.max(b, d) + t]; }
      if (spec.tipo === "Text") return [spec.caja[0], spec.caja[1], spec.caja[0] + 20, spec.caja[1] + 20];
      return spec.caja;
    }
    /**
     * Crea una anotación. spec.tipo: Highlight | Underline | StrikeOut (con
     * `quads`: cajas de cada renglón), Ink (`trazos`), Square | Circle | FreeText
     * (`caja`), Line (`linea`, `flecha`), Text (nota, `caja` = esquina).
     */
    crearAnotacion(i, spec) {
      const P = L(), ctx = this.d.context;
      const caja = this._cajaDeSpec(spec).map((v) => Math.round(v * 100) / 100);
      const dic = {
        Type: "Annot", Subtype: spec.tipo, Rect: caja, F: 4, C: spec.color || [0, 0, 0],
        NM: P.PDFHexString.fromText("LOW-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e6)),
        M: P.PDFString.fromDate(new Date()), T: P.PDFHexString.fromText(spec.autor || "LOW"),
        Contents: P.PDFHexString.fromText(spec.contenido || ""),
        AP: { N: this._apariencia(spec, caja) },
      };
      if (spec.quads) dic.QuadPoints = spec.quads.flatMap((q) => [q[0], q[3], q[2], q[3], q[0], q[1], q[2], q[1]]);
      if (spec.trazos) dic.InkList = spec.trazos.map((t) => t.flat());
      if (spec.linea) { dic.L = spec.linea; if (spec.flecha) dic.LE = ["None", "OpenArrow"]; }
      if (spec.relleno && (spec.tipo === "Square" || spec.tipo === "Circle")) dic.IC = spec.relleno;
      if (spec.ancho) dic.BS = { W: spec.ancho, S: "S" };
      if (spec.tipo === "FreeText") { dic.DA = P.PDFString.of("0 0 0 rg /Helv " + (spec.tam || 12) + " Tf"); dic.DR = { Font: { Helv: this._helv() } }; }
      if (spec.tipo === "Text") { dic.Name = "Comment"; dic.Open = false; }
      if (spec.tipo === "Highlight") dic.CA = 1;
      // los datos para volver a dibujarla si se le cambia el color o el texto
      dic.LOWSpec = P.PDFHexString.fromText(JSON.stringify({ ...spec, caja: spec.caja }));
      const ref = ctx.register(ctx.obj(dic));
      this.pagina(i).node.addAnnot(ref);
      return ref.toString();
    }
    _specDe(d) {
      const t = texto(this.d.context.lookup(d.get(N("LOWSpec"))));
      try { return t ? JSON.parse(t) : null; } catch (e) { return null; }
    }
    /** Cambia color / contenido / tamaño de letra de una anotación. */
    editarAnotacion(i, refTxt, props) {
      const P = L(), x = this._buscarAnnot(i, refTxt); if (!x) return false;
      const { d } = x;
      if (props.contenido != null) d.set(N("Contents"), P.PDFHexString.fromText(props.contenido));
      if (props.color) d.set(N("C"), this.d.context.obj(props.color));
      const spec = this._specDe(d);
      if (spec) {
        Object.assign(spec, props);
        const caja = nums(this.d, d.get(N("Rect")));
        if (spec.tipo === "FreeText" || spec.tipo === "Square" || spec.tipo === "Circle") spec.caja = caja;
        if (spec.tipo === "Text") spec.caja = [caja[0], caja[1]];
        d.set(N("LOWSpec"), P.PDFHexString.fromText(JSON.stringify(spec)));
        d.set(N("AP"), this.d.context.obj({ N: this._apariencia(spec, caja) }));
        if (props.relleno && d.get(N("IC"))) d.set(N("IC"), this.d.context.obj(props.relleno));
      }
      return true;
    }
    /** Mueve/escala una anotación con una matriz en espacio de página. */
    transformarAnotacion(i, refTxt, T) {
      const C0 = C(), x = this._buscarAnnot(i, refTxt); if (!x) return false;
      const { d } = x, ctx = this.d.context;
      const pt = (a) => { const o = []; for (let k = 0; k + 1 < a.length; k += 2) o.push(...C0.mat.ap(T, a[k], a[k + 1])); return o; };
      const r = nums(this.d, d.get(N("Rect")));
      const c = C0.mat.cajaDe([C0.mat.ap(T, r[0], r[1]), C0.mat.ap(T, r[2], r[3]), C0.mat.ap(T, r[0], r[3]), C0.mat.ap(T, r[2], r[1])]);
      d.set(N("Rect"), ctx.obj(c));
      for (const k of ["QuadPoints", "L"]) { const v = nums(this.d, d.get(N(k))); if (v) d.set(N(k), ctx.obj(pt(v))); }
      const ink = arr(this.d, d.get(N("InkList"))); if (ink) d.set(N("InkList"), ctx.obj(ink.map((a) => pt(a.asArray().map((z) => num(ctx.lookup(z)))))));
      const spec = this._specDe(d);
      if (spec) {
        const P = L();
        if (spec.quads) spec.quads = spec.quads.map((q) => { const a = C0.mat.ap(T, q[0], q[1]), b = C0.mat.ap(T, q[2], q[3]); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; });
        if (spec.trazos) spec.trazos = spec.trazos.map((t) => t.map((p) => C0.mat.ap(T, p[0], p[1])));
        if (spec.linea) spec.linea = pt(spec.linea);
        if (spec.caja) spec.caja = spec.tipo === "Text" ? [c[0], c[1]] : c;
        d.set(N("LOWSpec"), P.PDFHexString.fromText(JSON.stringify(spec)));
        d.set(N("AP"), ctx.obj({ N: this._apariencia(spec, c) }));
      }
      return true;
    }
    borrarAnotacion(i, refTxt) {
      const x = this._buscarAnnot(i, refTxt); if (!x) return false;
      this.pagina(i).node.removeAnnot(x.ref);
      return true;
    }

    /* ── páginas ────────────────────────────────────────────────────────── */
    rotar(indices, delta) {
      const P = L();
      for (const i of indices) { const p = this.pagina(i); p.setRotation(P.degrees(((p.getRotation().angle + delta) % 360 + 360) % 360)); }
      this.olvidar();
    }
    borrarPaginas(indices) {
      const orden = [...new Set(indices)].sort((a, b) => b - a);
      if (orden.length >= this.paginas) throw new Error("un PDF necesita al menos una página");
      for (const i of orden) this.d.removePage(i);
      this.olvidar();
    }
    async duplicar(i) { const [c] = await this.d.copyPages(this.d, [i]); this.d.insertPage(i + 1, c); this.olvidar(); }
    mover(desde, hasta) {
      if (desde === hasta) return;
      const p = this.d.getPage(desde); this.d.removePage(desde); this.d.insertPage(hasta, p); this.olvidar();
    }
    insertarBlanco(i, ancho, alto) { this.d.insertPage(i, [ancho || 595.28, alto || 841.89]); this.olvidar(); }
    async insertarPDF(i, bytes) {
      const P = L(); const src = await P.PDFDocument.load(bytes, { ignoreEncryption: true });
      const ps = await this.d.copyPages(src, src.getPageIndices());
      ps.forEach((p, k) => this.d.insertPage(i + k, p));
      this.olvidar();
      return ps.length;
    }
    async extraer(indices) {
      const P = L(); const n = await P.PDFDocument.create();
      const ps = await n.copyPages(this.d, indices); ps.forEach((p) => n.addPage(p));
      return n.save({ useObjectStreams: false });
    }

    /* ── formularios ────────────────────────────────────────────────────── */
    _form() {
      if (!this.d.catalog.get(N("AcroForm"))) return null;
      try { return this.d.getForm(); } catch (e) { return null; }
    }
    campos() {
      const P = L(), form = this._form(); if (!form) return [];
      const ctx = this.d.context, paginaDe = new Map();
      for (let i = 0; i < this.paginas; i++) for (const r of this._annots(i)) paginaDe.set(r.toString(), i);
      const out = [];
      for (const f of form.getFields()) {
        let tipo = "otro", valor = null, opciones = null;
        try {
          if (f instanceof P.PDFTextField) { tipo = "texto"; valor = f.getText() || ""; }
          else if (f instanceof P.PDFCheckBox) { tipo = "casilla"; valor = f.isChecked(); }
          else if (f instanceof P.PDFDropdown) { tipo = "lista"; valor = (f.getSelected() || [])[0] || ""; opciones = f.getOptions(); }
          else if (f instanceof P.PDFOptionList) { tipo = "lista"; valor = (f.getSelected() || [])[0] || ""; opciones = f.getOptions(); }
          else if (f instanceof P.PDFRadioGroup) { tipo = "opcion"; valor = f.getSelected() || ""; opciones = f.getOptions(); }
          else continue;
        } catch (e) { continue; }
        const widgets = f.acroField.getWidgets().map((w, k) => {
          const ref = ctx.getObjectRef(w.dict), r = w.getRectangle();
          let estado = null;
          if (tipo === "opcion") { try { estado = w.getOnValue() ? w.getOnValue().decodeText() : (opciones || [])[k]; } catch (e) { estado = (opciones || [])[k]; } }
          return { pagina: ref ? paginaDe.get(ref.toString()) : 0, caja: [r.x, r.y, r.x + r.width, r.y + r.height], estado };
        });
        out.push({ nombre: f.getName(), tipo, valor, opciones, soloLectura: f.isReadOnly(), widgets });
      }
      return out;
    }
    ponerCampo(nombre, valor) {
      const P = L(), form = this._form(); if (!form) return false;
      const f = form.getField(nombre);
      if (f instanceof P.PDFTextField) f.setText(String(valor || ""));
      else if (f instanceof P.PDFCheckBox) { if (valor) f.check(); else f.uncheck(); }
      else if (f instanceof P.PDFDropdown || f instanceof P.PDFOptionList) { if (valor) f.select(String(valor)); else f.clear(); }
      else if (f instanceof P.PDFRadioGroup) { if (valor) f.select(String(valor)); else f.clear(); }
      else return false;
      return true;
    }

    async guardar() {
      return this.d.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: !!this._form() });
    }
  }

  const api = { DocPDF, aBinario, deBinario, leerToUnicode, estandarParecida, ESTANDAR };
  const raiz = (global.LOW = global.LOW || {});
  (raiz.pdf = raiz.pdf || {}).documento = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
