/* ══════════════════════════════════════════════════════════════════════════
   EL CONTENIDO DE UNA PÁGINA PDF, COMO OBJETOS QUE SE PUEDEN TOCAR

   Pedido de Mauro (dic-2026): «que se puedan abrir y editar PDFs al mejor
   estilo Illustrator y Adobe Reader». La parte Illustrator es ésta.

   Una página PDF es un programa: una lista de operadores («m l c … f»,
   «BT /F1 12 Tf (Hola) Tj ET», «/Im0 Do») que pintan sobre la hoja. Este
   módulo lo LEE y lo convierte en objetos —trazos, textos, imágenes— cada uno
   con su caja en la página, sus colores y el pedazo exacto del programa que lo
   dibuja. Y lo EDITA tocando sólo ese pedazo: lo demás queda byte por byte
   como estaba, así que lo que no tocaste no pierde nada (fuentes incrustadas,
   degradés, transparencias, perfiles de color).

   Cómo se edita cada cosa, sin redibujar la página:
   · MOVER / ESCALAR / ROTAR: el pedazo va entre «q … Q» con un «cm» delante.
   · RECOLOREAR / GROSOR: un «rg» / «RG» / «w» dentro de ese mismo «q … Q».
   · NODOS de un trazo: se reescriben sus operadores de construcción.
   · BORRAR: el pedazo desaparece. Un texto se reemplaza por un AVANCE vacío
     (`[-n] TJ`) del mismo ancho, para que lo que venía después en la misma
     línea quede donde estaba.
   · TEXTO movido o recoloreado: se cierra el bloque de texto, se dibuja el
     mismo texto CON SU FUENTE ORIGINAL en su lugar nuevo, y se vuelve a abrir
     el bloque en el punto exacto donde lo dejó (sin correr al resto).
   · TEXTO reescrito: igual, pero con una fuente estándar (como Acrobat cuando
     la fuente incrustada no trae las letras nuevas).

   Es puro: recibe y devuelve cadenas «binarias» (un char = un byte), sin DOM
   ni pdf-lib. Lo usa pdf-documento.js y se prueba con tools/run_pdf_tests.js.

   @module pdf/contenido
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  /* ── matrices [a b c d e f]: p' = p × M (convención PDF) ─────────────── */
  const ID = [1, 0, 0, 1, 0, 0];
  function mul(m, n) {
    return [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
      m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
      m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
  }
  function inv(m) {
    const d = m[0] * m[3] - m[1] * m[2];
    if (!d) return ID.slice();
    return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d,
      (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
  }
  const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const escalaDe = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;

  function cajaDe(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    return x0 === Infinity ? null : [x0, y0, x1, y1];
  }
  const unirCajas = (a, b) => !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

  /** Número para escribir en el programa: corto, sin exponentes. */
  function fmt(v) {
    if (!isFinite(v)) return "0";
    const r = Math.round(v * 10000) / 10000;
    if (Object.is(r, -0) || r === 0) return "0";
    return String(r);
  }
  const fmtM = (m) => m.map(fmt).join(" ");
  const fmtRGB = (c) => c.map((v) => fmt(Math.max(0, Math.min(1, v)))).join(" ");

  /* ── léxico ────────────────────────────────────────────────────────────── */
  const ES_BLANCO = new Uint8Array(256); for (const c of [0, 9, 10, 12, 13, 32]) ES_BLANCO[c] = 1;
  const ES_DELIM = new Uint8Array(256); for (const c of "()<>[]{}/%") ES_DELIM[c.charCodeAt(0)] = 1;

  /**
   * Lee el programa de la página. Devuelve los operadores con sus operandos
   * ya convertidos y el rango [ini, fin) de cada uno en la cadena.
   * Operandos: números, {s: bytes} cadenas, {n: nombre}, arreglos, {d:…}.
   */
  function leer(s) {
    const L = s.length; let i = 0;
    const ops = [];
    let pila = [], ini = -1;
    const cod = (k) => s.charCodeAt(k);

    function saltarBlancos() {
      for (;;) {
        while (i < L && ES_BLANCO[cod(i)]) i++;
        if (i < L && cod(i) === 37) { while (i < L && cod(i) !== 10 && cod(i) !== 13) i++; continue; }
        return;
      }
    }
    function cadenaLiteral() {          // en s[i] === "("
      i++; let prof = 1, out = "";
      while (i < L) {
        let c = s[i++];
        if (c === "\\") {
          const n = s[i++];
          if (n === "n") out += "\n"; else if (n === "r") out += "\r"; else if (n === "t") out += "\t";
          else if (n === "b") out += "\b"; else if (n === "f") out += "\f";
          else if (n === "\r") { if (s[i] === "\n") i++; }
          else if (n === "\n") { /* continúa en la línea siguiente */ }
          else if (n >= "0" && n <= "7") {
            let o = n; for (let k = 0; k < 2 && s[i] >= "0" && s[i] <= "7"; k++) o += s[i++];
            out += String.fromCharCode(parseInt(o, 8) & 255);
          } else if (n !== undefined) out += n;
          continue;
        }
        if (c === "(") prof++;
        else if (c === ")") { if (--prof === 0) break; }
        out += c;
      }
      return { s: out };
    }
    function cadenaHex() {               // en s[i] === "<"
      i++; let h = "";
      while (i < L && s[i] !== ">") { const c = s[i++]; if (/[0-9a-fA-F]/.test(c)) h += c; }
      i++;
      if (h.length % 2) h += "0";
      let out = ""; for (let k = 0; k < h.length; k += 2) out += String.fromCharCode(parseInt(h.substr(k, 2), 16));
      return { s: out };
    }
    function nombre() {                  // en s[i] === "/"
      i++; let n = "";
      while (i < L && !ES_BLANCO[cod(i)] && !ES_DELIM[cod(i)]) {
        if (s[i] === "#" && /[0-9a-fA-F]{2}/.test(s.substr(i + 1, 2))) { n += String.fromCharCode(parseInt(s.substr(i + 1, 2), 16)); i += 3; }
        else n += s[i++];
      }
      return { n };
    }
    function palabra() {
      const a = i; while (i < L && !ES_BLANCO[cod(i)] && !ES_DELIM[cod(i)]) i++;
      return s.slice(a, i);
    }
    function valor() {                   // un operando (o null si viene un operador)
      saltarBlancos(); if (i >= L) return undefined;
      const c = s[i];
      if (c === "(") return cadenaLiteral();
      if (c === "<") { if (s[i + 1] === "<") return dicc(); return cadenaHex(); }
      if (c === "[") { i++; const a = []; for (;;) { saltarBlancos(); if (i >= L) break; if (s[i] === "]") { i++; break; } const v = valor(); if (v === undefined) break; if (v && v.op) { a.push(v.op); continue; } a.push(v); } return a; }
      if (c === "/") return nombre();
      if (c === "]" || c === ">" || c === ")" || c === "{" || c === "}") { i++; return { op: c }; }
      const w = palabra();
      if (!w) { i++; return { op: c }; }
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) return parseFloat(w);
      if (w === "true") return true; if (w === "false") return false; if (w === "null") return null;
      return { op: w };
    }
    function dicc() {                    // en "<<"
      i += 2; const d = {}; let k = null;
      for (;;) {
        saltarBlancos(); if (i >= L) break;
        if (s[i] === ">" && s[i + 1] === ">") { i += 2; break; }
        const v = valor(); if (v === undefined) break;
        if (k === null) { k = v && v.n != null ? v.n : String(v); } else { d[k] = v; k = null; }
      }
      return { d };
    }

    for (;;) {
      saltarBlancos(); if (i >= L) break;
      const a = i;
      const v = valor();
      if (v === undefined) break;
      if (v && v.op !== undefined && typeof v.op === "string" && v.s === undefined && v.n === undefined) {
        const op = v.op;
        if (op === "BI") {                     // imagen en línea: BI … ID <datos> EI
          const k0 = ini >= 0 ? ini : a;
          const dic = {}; let k = null;
          for (;;) { const w = valor(); if (w === undefined) break; if (w && w.op === "ID") break; if (k === null) k = w && w.n != null ? w.n : String(w); else { dic[k] = w; k = null; } }
          i++;                                   // el blanco después de ID
          let j = i;
          for (;;) {
            j = s.indexOf("EI", j); if (j < 0) { j = L; break; }
            if (ES_BLANCO[cod(j - 1)] && (j + 2 >= L || ES_BLANCO[cod(j + 2)])) break;
            j += 2;
          }
          i = Math.min(L, j + 2);
          ops.push({ op: "BI", args: [{ d: dic }], ini: k0, fin: i });
          pila = []; ini = -1; continue;
        }
        ops.push({ op, args: pila, ini: ini >= 0 ? ini : a, fin: i });
        pila = []; ini = -1;
      } else {
        if (ini < 0) ini = a;
        pila.push(v);
      }
    }
    return ops;
  }

  /* ── intérprete ───────────────────────────────────────────────────────── */
  const OPS_PINTAR = new Set(["S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "n"]);
  const RELLENA = new Set(["f", "F", "f*", "B", "B*", "b", "b*"]);
  const TRAZA = new Set(["S", "s", "B", "B*", "b", "b*"]);

  function cmykARgb(c, m, y, k) { return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]; }
  function colorDe(nums) {
    if (nums.length === 1) return [nums[0], nums[0], nums[0]];
    if (nums.length === 3) return nums.slice();
    if (nums.length === 4) return cmykARgb(nums[0], nums[1], nums[2], nums[3]);
    return null;
  }
  const FUENTE_VACIA = { nombre: "?", base: "", bytes: 1, ancho: () => 500, unicode: (c) => (c >= 32 ? String.fromCharCode(c) : ""), escala: 0.001 };

  /**
   * Interpreta el programa y devuelve los objetos dibujados.
   * `recursos`: { fuentes: {nombre → {base, bytes(1|2), ancho(code) en
   * unidades de glifo, escala (1/1000 o la FontMatrix de una Type3),
   * unicode(code)}}, xobjetos: {nombre → {tipo:"imagen"|"form", caja, matriz}} }.
   */
  function analizar(s, recursos) {
    recursos = recursos || {};
    const fuentes = recursos.fuentes || {}, xobjs = recursos.xobjetos || {};
    const ops = leer(s);
    const objetos = [];
    let st = { ctm: ID.slice(), relleno: [0, 0, 0], trazo: [0, 0, 0], csR: 1, csT: 1, lw: 1,
      fuente: null, fs: 0, tc: 0, tw: 0, th: 1, tl: 0, ts: 0, tr: 0 };
    const pila = [];
    let ruta = null, actual = [0, 0], inicioSub = [0, 0], recorte = false;
    let enBT = false, tm = ID.slice(), tlm = ID.slice(), bt = 0;

    const nuevaRuta = (o) => { if (!ruta) ruta = { ini: o.ini, segs: [] }; };
    const nums = (args) => args.filter((v) => typeof v === "number");

    function mostrar(o, codigos, tj, previo) {
      const f = st.fuente || FUENTE_VACIA;
      const tmIni = tm.slice(), tlmIni = tlm.slice();
      let tx = 0, uni = "";
      const fs = st.fs, th = st.th;
      for (const it of tj) {
        if (typeof it === "number") { tx += -it / 1000 * fs * th; if (it < -180 && uni && !/\s$/.test(uni)) uni += " "; continue; }
        const b = it.s; const n = f.bytes === 2 ? 2 : 1;
        for (let k = 0; k + n <= b.length; k += n) {
          const code = n === 2 ? (b.charCodeAt(k) << 8) | b.charCodeAt(k + 1) : b.charCodeAt(k);
          const w0 = (f.ancho(code) || 0) * (f.escala || 0.001);
          tx += (w0 * fs + st.tc + (n === 1 && code === 32 ? st.tw : 0)) * th;
          uni += f.unicode(code) || "";
        }
      }
      const tmFin = mul([1, 0, 0, 1, tx, 0], tm);
      // caja: de la línea base al ascendente, en espacio de texto → página
      const M = mul(tmIni, st.ctm);
      const lo = st.ts - 0.22 * fs, hi = st.ts + 0.82 * fs;
      const caja = cajaDe([ap(M, 0, lo), ap(M, tx, lo), ap(M, 0, hi), ap(M, tx, hi)]);
      objetos.push({
        id: objetos.length, tipo: "texto", ini: o.ini, fin: o.fin, op: o.op, args: o.args, bt,
        ctm: st.ctm.slice(), caja, tm: tmIni, tlm: tlmIni, tmFin, avance: tx,
        fuente: f.nombre, fuenteBase: f.base, fs, th, tc: st.tc, tw: st.tw, ts: st.ts, tr: st.tr,
        relleno: st.relleno, trazo: st.trazo, texto: uni, tj, previo,
      });
      tm = tmFin;
    }

    for (const o of ops) {
      const a = o.args, op = o.op;
      switch (op) {
        case "q": pila.push({ ...st, ctm: st.ctm.slice() }); break;
        case "Q": if (pila.length) st = pila.pop(); break;
        case "cm": if (a.length >= 6) st.ctm = mul(a.slice(0, 6), st.ctm); break;
        case "w": if (typeof a[0] === "number") st.lw = a[0]; break;
        case "g": st.relleno = colorDe(nums(a)) || st.relleno; st.csR = 1; break;
        case "G": st.trazo = colorDe(nums(a)) || st.trazo; st.csT = 1; break;
        case "rg": st.relleno = colorDe(nums(a)) || st.relleno; st.csR = 3; break;
        case "RG": st.trazo = colorDe(nums(a)) || st.trazo; st.csT = 3; break;
        case "k": st.relleno = colorDe(nums(a)) || st.relleno; st.csR = 4; break;
        case "K": st.trazo = colorDe(nums(a)) || st.trazo; st.csT = 4; break;
        case "cs": case "CS": {
          const n = a[0] && a[0].n; const comp = n === "DeviceGray" || n === "CalGray" ? 1 : n === "DeviceCMYK" ? 4 : n === "Pattern" ? 0 : 3;
          if (op === "cs") { st.csR = comp; st.relleno = comp ? [0, 0, 0] : null; } else { st.csT = comp; st.trazo = comp ? [0, 0, 0] : null; }
          break;
        }
        case "sc": case "scn": { const c = a.some((v) => v && v.n) ? null : colorDe(nums(a)); st.relleno = c; break; }
        case "SC": case "SCN": { const c = a.some((v) => v && v.n) ? null : colorDe(nums(a)); st.trazo = c; break; }

        // ── rutas
        case "m": nuevaRuta(o); actual = [a[0], a[1]]; inicioSub = actual.slice(); ruta.segs.push({ op: "m", p: [a[0], a[1]] }); break;
        case "l": nuevaRuta(o); ruta.segs.push({ op: "l", p: [a[0], a[1]] }); actual = [a[0], a[1]]; break;
        case "c": nuevaRuta(o); ruta.segs.push({ op: "c", p: a.slice(0, 6) }); actual = [a[4], a[5]]; break;
        case "v": nuevaRuta(o); ruta.segs.push({ op: "c", p: [actual[0], actual[1], a[0], a[1], a[2], a[3]] }); actual = [a[2], a[3]]; break;
        case "y": nuevaRuta(o); ruta.segs.push({ op: "c", p: [a[0], a[1], a[2], a[3], a[2], a[3]] }); actual = [a[2], a[3]]; break;
        case "h": if (ruta) { ruta.segs.push({ op: "h" }); actual = inicioSub.slice(); } break;
        case "re": nuevaRuta(o); ruta.segs.push({ op: "re", p: a.slice(0, 4) }); actual = [a[0], a[1]]; inicioSub = actual.slice(); break;
        case "W": case "W*": recorte = true; break;

        // ── texto
        case "BT": enBT = true; bt++; tm = ID.slice(); tlm = ID.slice(); break;
        case "ET": enBT = false; break;
        case "Tc": st.tc = a[0] || 0; break;
        case "Tw": st.tw = a[0] || 0; break;
        case "Tz": st.th = (a[0] == null ? 100 : a[0]) / 100; break;
        case "TL": st.tl = a[0] || 0; break;
        case "Ts": st.ts = a[0] || 0; break;
        case "Tr": st.tr = a[0] || 0; break;
        case "Tf": st.fuente = (a[0] && fuentes[a[0].n]) ? { ...fuentes[a[0].n], nombre: a[0].n } : { ...FUENTE_VACIA, nombre: a[0] && a[0].n }; st.fs = a[1] || 0; break;
        case "Td": tlm = mul([1, 0, 0, 1, a[0] || 0, a[1] || 0], tlm); tm = tlm.slice(); break;
        case "TD": st.tl = -(a[1] || 0); tlm = mul([1, 0, 0, 1, a[0] || 0, a[1] || 0], tlm); tm = tlm.slice(); break;
        case "Tm": if (a.length >= 6) { tlm = a.slice(0, 6); tm = tlm.slice(); } break;
        case "T*": tlm = mul([1, 0, 0, 1, 0, -st.tl], tlm); tm = tlm.slice(); break;
        case "Tj": if (a[0] && a[0].s != null) mostrar(o, null, [a[0]], ""); break;
        case "TJ": if (Array.isArray(a[0])) mostrar(o, null, a[0].filter((v) => typeof v === "number" || (v && v.s != null)), ""); break;
        case "'": tlm = mul([1, 0, 0, 1, 0, -st.tl], tlm); tm = tlm.slice(); if (a[0] && a[0].s != null) mostrar(o, null, [a[0]], "'"); break;
        case "\"": st.tw = a[0] || 0; st.tc = a[1] || 0; tlm = mul([1, 0, 0, 1, 0, -st.tl], tlm); tm = tlm.slice(); if (a[2] && a[2].s != null) mostrar(o, null, [a[2]], "\""); break;

        // ── imágenes y formularios
        case "Do": {
          const x = a[0] && xobjs[a[0].n];
          if (!x) break;
          if (x.tipo === "imagen") {
            const m = st.ctm;
            objetos.push({ id: objetos.length, tipo: "imagen", ini: o.ini, fin: o.fin, ctm: m.slice(), nombre: a[0].n,
              caja: cajaDe([ap(m, 0, 0), ap(m, 1, 0), ap(m, 0, 1), ap(m, 1, 1)]) });
          } else {
            const m = mul(x.matriz || ID, st.ctm), b = x.caja || [0, 0, 0, 0];
            objetos.push({ id: objetos.length, tipo: "grupo", ini: o.ini, fin: o.fin, ctm: st.ctm.slice(), nombre: a[0].n,
              caja: cajaDe([ap(m, b[0], b[1]), ap(m, b[2], b[1]), ap(m, b[0], b[3]), ap(m, b[2], b[3])]) });
          }
          break;
        }
        case "BI": {
          const m = st.ctm;
          if (!enBT) objetos.push({ id: objetos.length, tipo: "imagen", ini: o.ini, fin: o.fin, ctm: m.slice(), nombre: "(en línea)",
            caja: cajaDe([ap(m, 0, 0), ap(m, 1, 0), ap(m, 0, 1), ap(m, 1, 1)]) });
          break;
        }
        default:
          if (OPS_PINTAR.has(op)) {
            if (ruta && op !== "n" && !recorte && !enBT) {
              const pts = [];
              for (const g of ruta.segs) {
                if (g.op === "re") { const [x, y, w, h] = g.p; pts.push([x, y], [x + w, y + h]); }
                else if (g.p) for (let k = 0; k < g.p.length; k += 2) pts.push([g.p[k], g.p[k + 1]]);
              }
              const m = st.ctm, c = cajaDe(pts.map(([x, y]) => ap(m, x, y)));
              const traza = TRAZA.has(op), mitad = traza ? st.lw * escalaDe(m) / 2 : 0;
              objetos.push({
                id: objetos.length, tipo: "trazo", ini: ruta.ini, fin: o.fin, pintura: op, ctm: m.slice(),
                segs: ruta.segs, lw: st.lw, rellena: RELLENA.has(op), traza,
                relleno: st.relleno, trazo: st.trazo,
                caja: c && [c[0] - mitad, c[1] - mitad, c[2] + mitad, c[3] + mitad],
              });
            }
            ruta = null; recorte = false;
          }
      }
    }
    const equilibrado = pila.length === 0 && !enBT && st.ctm.every((v, k) => Math.abs(v - ID[k]) < 1e-9);
    return { objetos, equilibrado, ops: ops.length };
  }

  /* ── agrupar textos en líneas (como selecciona Acrobat) ──────────────── */
  /**
   * Muchos PDF escriben letra por letra o palabra por palabra. Para editar
   * como en Acrobat se juntan los textos seguidos de un mismo bloque, en la
   * misma línea base, con la misma fuente, tamaño y color.
   */
  function agruparTextos(objetos) {
    const grupos = [];
    let g = null, prev = null;
    for (const o of objetos) {
      if (o.tipo !== "texto") { g = null; prev = null; continue; }
      const M = mul(o.tm, o.ctm), base = ap(M, 0, 0), dir = Math.atan2(M[1], M[0]);
      let pega = false;
      if (g && prev && prev.bt === o.bt && prev.fuente === o.fuente && prev.fs === o.fs && String(prev.relleno) === String(o.relleno)) {
        const Mp = mul(prev.tmFin, prev.ctm), fin = ap(Mp, 0, 0), dirP = Math.atan2(Mp[1], Mp[0]);
        const alto = Math.abs(o.fs * escalaDe(M)) || 1;
        // en coordenadas de la línea: distancia a lo largo y de costado
        const dx = base[0] - fin[0], dy = base[1] - fin[1], c = Math.cos(dir), s = Math.sin(dir);
        const largo = dx * c + dy * s, costado = -dx * s + dy * c;
        pega = Math.abs(dir - dirP) < 0.01 && Math.abs(costado) < alto * 0.2 && largo > -alto * 0.3 && largo < alto * 1.2;
        if (pega && largo > alto * 0.18 && !/\s$/.test(g.texto) && !/^\s/.test(o.texto)) g.texto += " ";
      }
      if (!pega) { g = { id: "t" + o.id, miembros: [], caja: null, texto: "" }; grupos.push(g); }
      g.miembros.push(o.id); g.caja = unirCajas(g.caja, o.caja); g.texto += o.texto;
      prev = o;
    }
    for (const gr of grupos) gr.texto = gr.texto.replace(/\s+$/, "");
    return grupos;
  }

  /* ── escribir ─────────────────────────────────────────────────────────── */
  function hexDe(bytes) { let h = ""; for (let k = 0; k < bytes.length; k++) h += bytes.charCodeAt(k).toString(16).padStart(2, "0"); return "<" + h + ">"; }
  function mostrarOriginal(o) {
    if (o.tj.length === 1 && typeof o.tj[0] !== "number") return hexDe(o.tj[0].s) + " Tj";
    return "[" + o.tj.map((v) => (typeof v === "number" ? fmt(v) : hexDe(v.s))).join(" ") + "] TJ";
  }
  function segsATexto(segs) {
    return segs.map((g) => g.op === "h" ? "h" : g.p.map(fmt).join(" ") + " " + g.op).join(" ");
  }
  /** Lleva una transformación en espacio de página al espacio local del objeto. */
  const cmLocal = (ctm, T) => mul(mul(ctm, T), inv(ctm));
  const esId = (m) => !m || m.every((v, k) => Math.abs(v - ID[k]) < 1e-9);

  /** Avance vacío que deja el cursor de texto donde lo dejaba `o`. */
  function avanceVacio(o, desdeLinea) {
    const den = (o.fs || 1) * (o.th || 1);
    let tx = o.avance;
    if (desdeLinea) { const M = mul(o.tm, inv(o.tlm)); tx += M[4]; }
    return "[" + fmt(-tx * 1000 / den) + "] TJ";
  }

  function reemplazoTexto(o, c) {
    const pre = o.previo === "\"" ? fmt(o.tw) + " Tw " + fmt(o.tc) + " Tc " : "";
    const preEnBloque = o.previo === "'" ? "T* " : o.previo === "\"" ? pre + "T* " : "";
    if (c.borrar) return preEnBloque + avanceVacio(o, false);
    const X = c.transformar ? cmLocal(o.ctm, c.transformar) : null;
    let color = "";
    if (c.relleno) color += fmtRGB(c.relleno) + " rg ";
    if (c.trazo) color += fmtRGB(c.trazo) + " RG ";
    let pinta;
    if (c.texto) pinta = c.texto.fuente + " " + fmt(c.texto.tam || o.fs) + " Tf 0 Tc 0 Tw 100 Tz " + c.texto.hex + " Tj";
    else pinta = mostrarOriginal(o);
    const tmUsar = c.texto && c.texto.tm ? c.texto.tm : o.tm;
    return pre + "ET q " + (X && !esId(X) ? fmtM(X) + " cm " : "") + "BT " + color + fmtM(tmUsar) + " Tm " + pinta +
      " ET Q BT " + fmtM(o.tlm) + " Tm " + avanceVacio(o, true);
  }

  function reemplazoOtro(s, o, c) {
    if (c.borrar) return "";
    const X = c.transformar ? cmLocal(o.ctm, c.transformar) : null;
    let pre = "q " + (X && !esId(X) ? fmtM(X) + " cm " : "");
    if (o.tipo === "trazo") {
      if (c.lw != null) pre += fmt(c.lw) + " w ";
      if (c.relleno) pre += fmtRGB(c.relleno) + " rg ";
      if (c.trazo) pre += fmtRGB(c.trazo) + " RG ";
      let pintura = o.pintura;
      if (c.sinRelleno && o.rellena) pintura = o.traza ? "S" : "n";
      if (c.sinTrazo && o.traza) pintura = o.rellena ? "f" : "n";
      if (c.conRelleno && !o.rellena) pintura = o.traza ? "B" : "f";
      if (c.conTrazo && !o.traza) pintura = o.rellena ? "B" : "S";
      const cuerpo = c.segs ? segsATexto(c.segs) + " " + pintura
        : pintura !== o.pintura ? segsATexto(o.segs) + " " + pintura : s.slice(o.ini, o.fin);
      return pre + cuerpo + " Q";
    }
    return pre + s.slice(o.ini, o.fin) + " Q";
  }

  /**
   * Aplica cambios sobre el programa original.
   * `cambios`: [{id, borrar?, transformar? (matriz en la página), relleno?,
   *  trazo? ([r,g,b] 0..1), lw?, segs? (espacio local), sinRelleno?, sinTrazo?,
   *  conRelleno?, conTrazo?, texto?: {fuente:"/LOWF1", tam, hex:"<…>"}}]
   * `agregar`: programa nuevo que va arriba de todo (en espacio de página).
   */
  function editar(s, analisis, cambios, agregar) {
    const porId = new Map();
    for (const c of cambios || []) porId.set(c.id, { ...(porId.get(c.id) || {}), ...c });
    const lista = [...porId.values()].map((c) => ({ c, o: analisis.objetos[c.id] })).filter((x) => x.o).sort((a, b) => b.o.ini - a.o.ini);
    let out = s;
    for (const { c, o } of lista) {
      const r = o.tipo === "texto" ? reemplazoTexto(o, c) : reemplazoOtro(out, o, c);
      out = out.slice(0, o.ini) + r + out.slice(o.fin);
    }
    if (agregar) out = analisis.equilibrado ? out + "\n" + agregar + "\n" : "q\n" + out + "\nQ\n" + agregar + "\n";
    return out;
  }

  /* ── objetos nuevos (Illustrator: rectángulo, elipse, línea, texto…) ── */
  function estilo(o) {
    let e = "";
    if (o.lw != null) e += fmt(o.lw) + " w ";
    if (o.relleno) e += fmtRGB(o.relleno) + " rg ";
    if (o.trazo) e += fmtRGB(o.trazo) + " RG ";
    return e;
  }
  const pinturaDe = (o) => (o.relleno && o.trazo ? "B" : o.relleno ? "f" : "S");
  const K = 0.5522847498;
  function elipseSegs(cx, cy, rx, ry) {
    return [{ op: "m", p: [cx + rx, cy] },
      { op: "c", p: [cx + rx, cy + ry * K, cx + rx * K, cy + ry, cx, cy + ry] },
      { op: "c", p: [cx - rx * K, cy + ry, cx - rx, cy + ry * K, cx - rx, cy] },
      { op: "c", p: [cx - rx, cy - ry * K, cx - rx * K, cy - ry, cx, cy - ry] },
      { op: "c", p: [cx + rx * K, cy - ry, cx + rx, cy - ry * K, cx + rx, cy] }, { op: "h" }];
  }
  const nuevo = {
    rect: (x, y, w, h, o) => "q " + estilo(o) + [x, y, w, h].map(fmt).join(" ") + " re " + pinturaDe(o) + " Q",
    elipse: (cx, cy, rx, ry, o) => "q " + estilo(o) + segsATexto(elipseSegs(cx, cy, rx, ry)) + " " + pinturaDe(o) + " Q",
    linea: (pts, o) => "q 1 J 1 j " + estilo({ ...o, relleno: null }) + pts.map((p, k) => fmt(p[0]) + " " + fmt(p[1]) + (k ? " l" : " m")).join(" ") + " S Q",
    texto: (x, y, o) => "q " + (o.relleno ? fmtRGB(o.relleno) + " rg " : "") + "BT " + o.fuente + " " + fmt(o.tam) + " Tf " +
      (o.rot ? fmtM([Math.cos(o.rot), Math.sin(o.rot), -Math.sin(o.rot), Math.cos(o.rot), x, y]) : "1 0 0 1 " + fmt(x) + " " + fmt(y)) + " Tm " + o.hex + " Tj ET Q",
    imagen: (nombre, x, y, w, h) => "q " + fmtM([w, 0, 0, h, x, y]) + " cm /" + nombre + " Do Q",
  };

  const api = { leer, analizar, agruparTextos, editar, nuevo, elipseSegs, segsATexto,
    mat: { ID, mul, inv, ap, escalaDe, cajaDe, unirCajas }, fmt, hexDe };
  const raiz = (global.LOW = global.LOW || {});
  (raiz.pdf = raiz.pdf || {}).contenido = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
