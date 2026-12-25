/* ══════════════════════════════════════════════════════════════════════════
   LAS FÓRMULAS DE LA PLANILLA — leer, traducir, mover y calcular

   Sin DOM: lo usa ui/planilla/editor-planilla.js y se prueba solo con node
   (tools/check_planilla_formulas.js).

   Una fórmula se guarda como en el archivo .xlsx (en inglés, con comas y punto
   decimal: SUM(A1:A3,1.5)) y se muestra y se escribe como en un Excel en
   castellano (SUMA(A1:A3;1,5)). También se entiende si se escribe en inglés.

   Lo que LOW no sabe calcular no se inventa: la celda conserva el resultado
   que traía el archivo, y se avisa (`noSoportada`).

   @module planilla/formulas
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  /* ── los nombres: inglés del archivo ↔ castellano de la pantalla ──────── */
  const NOMBRES = `SUM SUMA|AVERAGE PROMEDIO|COUNT CONTAR|COUNTA CONTARA|COUNTBLANK CONTAR.BLANCO|MIN MIN|MAX MAX|PRODUCT PRODUCTO
ROUND REDONDEAR|ROUNDUP REDONDEAR.MAS|ROUNDDOWN REDONDEAR.MENOS|INT ENTERO|TRUNC TRUNCAR|ABS ABS|SIGN SIGNO|SQRT RAIZ|POWER POTENCIA
MOD RESIDUO|QUOTIENT COCIENTE|CEILING MULTIPLO.SUPERIOR|FLOOR MULTIPLO.INFERIOR|MROUND REDOND.MULT|EVEN REDONDEA.PAR|ODD REDONDEA.IMPAR
PI PI|EXP EXP|LN LN|LOG LOG|LOG10 LOG10|SIN SENO|COS COS|TAN TAN|ASIN ASENO|ACOS ACOS|ATAN ATAN|ATAN2 ATAN2|RADIANS RADIANES|DEGREES GRADOS
RAND ALEATORIO|RANDBETWEEN ALEATORIO.ENTRE|FACT FACT|GCD M.C.D|LCM M.C.M|SUMPRODUCT SUMAPRODUCTO|SUMSQ SUMA.CUADRADOS
SUMIF SUMAR.SI|SUMIFS SUMAR.SI.CONJUNTO|COUNTIF CONTAR.SI|COUNTIFS CONTAR.SI.CONJUNTO|AVERAGEIF PROMEDIO.SI|AVERAGEIFS PROMEDIO.SI.CONJUNTO
MAXIFS MAX.SI.CONJUNTO|MINIFS MIN.SI.CONJUNTO|SUBTOTAL SUBTOTALES|MEDIAN MEDIANA|MODE MODA|STDEV DESVEST|STDEV.S DESVEST.M|STDEVP DESVESTP
STDEV.P DESVEST.P|VAR VAR|VAR.S VAR.S|VARP VARP|VAR.P VAR.P|LARGE K.ESIMO.MAYOR|SMALL K.ESIMO.MENOR|RANK JERARQUIA|RANK.EQ JERARQUIA.EQV
PERCENTILE PERCENTIL|PERCENTILE.INC PERCENTIL.INC|QUARTILE CUARTIL|QUARTILE.INC CUARTIL.INC
IF SI|IFS SI.CONJUNTO|AND Y|OR O|NOT NO|XOR XO|IFERROR SI.ERROR|IFNA SI.ND|SWITCH CAMBIAR|TRUE VERDADERO|FALSE FALSO
VLOOKUP BUSCARV|HLOOKUP BUSCARH|XLOOKUP BUSCARX|LOOKUP BUSCAR|INDEX INDICE|MATCH COINCIDIR|CHOOSE ELEGIR|ROW FILA|ROWS FILAS|COLUMN COLUMNA
COLUMNS COLUMNAS|OFFSET DESREF|INDIRECT INDIRECTO|ADDRESS DIRECCION|HYPERLINK HIPERVINCULO
CONCATENATE CONCATENAR|CONCAT CONCAT|TEXTJOIN UNIRCADENAS|LEFT IZQUIERDA|RIGHT DERECHA|MID EXTRAE|LEN LARGO|UPPER MAYUSC|LOWER MINUSC
PROPER NOMPROPIO|TRIM ESPACIOS|CLEAN LIMPIAR|SUBSTITUTE SUSTITUIR|REPLACE REEMPLAZAR|FIND ENCONTRAR|SEARCH HALLAR|TEXT TEXTO|VALUE VALOR
REPT REPETIR|EXACT IGUAL|CHAR CARACTER|CODE CODIGO|T T|N N
TODAY HOY|NOW AHORA|DATE FECHA|YEAR AÑO|MONTH MES|DAY DIA|HOUR HORA|MINUTE MINUTO|SECOND SEGUNDO|TIME NSHORA|WEEKDAY DIASEM
WEEKNUM NUM.DE.SEMANA|ISOWEEKNUM ISO.NUM.DE.SEMANA|EDATE FECHA.MES|EOMONTH FIN.MES|DATEDIF SIFECHA|DAYS DIAS|NETWORKDAYS DIAS.LAB
WORKDAY DIA.LAB|DATEVALUE FECHANUMERO
ISBLANK ESBLANCO|ISNUMBER ESNUMERO|ISTEXT ESTEXTO|ISERROR ESERROR|ISERR ESERR|ISNA ESNOD|ISLOGICAL ESLOGICO|ISEVEN ES.PAR|ISODD ES.IMPAR|NA NOD
PMT PAGO|PV VA|FV VF|NPER NPER|RATE TASA|NPV VNA|IRR TIR`.split(/[|\n]/).map((x) => x.trim().split(" "));
  const A_ES = new Map(NOMBRES), A_EN = new Map(NOMBRES.map(([en, es]) => [es, en]));
  A_EN.set("REDONDEAR.MÁS", "ROUNDUP");
  // las que Excel guarda con el prefijo _xlfn. (posteriores a 2007)
  const XLFN = new Set(["IFS", "SWITCH", "CONCAT", "TEXTJOIN", "XLOOKUP", "MAXIFS", "MINIFS", "XOR", "IFNA", "STDEV.S", "STDEV.P",
    "VAR.S", "VAR.P", "RANK.EQ", "PERCENTILE.INC", "QUARTILE.INC", "DAYS", "ISOWEEKNUM"]);
  const ERRORES = { "#DIV/0!": "#¡DIV/0!", "#N/A": "#N/D", "#NAME?": "#¿NOMBRE?", "#NULL!": "#¡NULO!", "#NUM!": "#¡NUM!", "#REF!": "#¡REF!", "#VALUE!": "#¡VALOR!" };
  const ERR_EN = new Map(Object.entries(ERRORES).map(([a, b]) => [b, a]));

  class Fallo { constructor(codigo) { this.err = codigo; } toString() { return this.err; } }
  const F = {}; for (const k of Object.keys(ERRORES)) F[k] = new Fallo(k);
  const DIV0 = F["#DIV/0!"], ND = F["#N/A"], NOMBRE = F["#NAME?"], NUM = F["#NUM!"], REF = F["#REF!"], VALOR = F["#VALUE!"];
  F["#CICLO!"] = new Fallo("#CICLO!");
  const esFallo = (v) => v instanceof Fallo;
  const fallo = (codigo) => F[codigo] || (F[codigo] = new Fallo(codigo));
  class NoSoportada extends Error {}
  class Sintaxis extends Error {}

  /* ── columnas y referencias ───────────────────────────────────────────── */
  const MAXF = 1048576, MAXC = 16384;
  function letra(c) { let s = ""; for (c++; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; }
  function numeroCol(s) { let n = 0; for (const x of s.toUpperCase()) n = n * 26 + x.charCodeAt(0) - 64; return n - 1; }
  const nombreCelda = (f, c) => letra(c) + (f + 1);
  function leerCelda(s) {
    const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(String(s).trim());
    if (!m) return null;
    const c = numeroCol(m[1]), f = +m[2] - 1;
    return f >= 0 && f < MAXF && c < MAXC ? { f, c } : null;
  }
  function leerRango(s) {
    const [a, b] = String(s).split(":"), x = leerCelda(a), y = b == null ? x : leerCelda(b);
    return x && y ? { f1: Math.min(x.f, y.f), c1: Math.min(x.c, y.c), f2: Math.max(x.f, y.f), c2: Math.max(x.c, y.c) } : null;
  }
  const nombreRango = (r) => nombreCelda(r.f1, r.c1) + (r.f1 === r.f2 && r.c1 === r.c2 ? "" : ":" + nombreCelda(r.f2, r.c2));

  /* ── partir en piezas ─────────────────────────────────────────────────── */
  const RE_HOJA = /^(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{N}_.]*))!/u;
  const RE_CELDA = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![\p{L}\p{N}_.(])/u;
  const RE_COLS = /^(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![\p{L}\p{N}_.(])/u;
  const RE_FILAS = /^(\$?)(\d{1,7}):(\$?)(\d{1,7})(?![\p{L}\p{N}_.])/u;
  const RE_NOMBRE = /^[\p{L}_][\p{L}\p{N}_.?]*/u;
  function piezas(texto, op) {
    const es = !!(op && op.es), out = [];
    let i = 0, llaves = 0, comaDecimal = es;
    if (es) {
      const sinTextos = texto.replace(/"[^"]*"|'[^']*'/g, "");
      if (!sinTextos.includes(";")) {
        // escrita en inglés: IF(A1>2,3,4)
        const fs = [...sinTextos.matchAll(/([\p{L}_][\p{L}\p{N}_.]*)\s*\(/gu)].map((m) => m[1].toUpperCase());
        if (fs.some((n) => A_ES.has(n) && !A_EN.has(n))) comaDecimal = false;
      }
    }
    const crudo = (t, v, n) => { out.push({ t, v }); i += n; };
    while (i < texto.length) {
      const resto = texto.slice(i), ch = resto[0];
      let m;
      if (/\s/.test(ch)) { m = /^\s+/.exec(resto); crudo("esp", m[0], m[0].length); continue; }
      if (ch === '"') {
        m = /^"((?:[^"]|"")*)"/.exec(resto);
        if (!m) throw new Sintaxis("falta cerrar unas comillas");
        crudo("txt", m[1].replace(/""/g, '"'), m[0].length); continue;
      }
      if (ch === "#") {
        m = /^#[¡¿]?[\p{L}/0-9]+[!?]?/u.exec(resto);
        const e = m && (ERR_EN.get(m[0].toUpperCase()) || (ERRORES[m[0].toUpperCase()] ? m[0].toUpperCase() : null));
        if (!e) throw new NoSoportada("#");
        crudo("err", e, m[0].length); continue;
      }
      let hoja = null, largo = 0;
      if ((m = RE_HOJA.exec(resto))) { hoja = m[1] != null ? m[1].replace(/''/g, "'") : m[2]; largo = m[0].length; }
      const r = resto.slice(largo);
      if (hoja != null && /^#REF!/.test(r)) { crudo("err", "#REF!", largo + 5); continue; }
      if ((m = RE_COLS.exec(r))) {
        let a = { c: numeroCol(m[2]), ca: !!m[1] }, b = { c: numeroCol(m[4]), ca: !!m[3] };
        if (b.c < a.c) [a, b] = [b, a];
        if (b.c < MAXC) { out.push({ t: "ref", hoja, que: "col", a, b }); i += largo + m[0].length; continue; }
      }
      if ((m = RE_FILAS.exec(r))) {
        let a = { f: +m[2] - 1, fa: !!m[1] }, b = { f: +m[4] - 1, fa: !!m[3] };
        if (b.f < a.f) [a, b] = [b, a];
        out.push({ t: "ref", hoja, que: "fila", a, b }); i += largo + m[0].length; continue;
      }
      if ((m = RE_CELDA.exec(r)) && numeroCol(m[2]) < MAXC && +m[4] >= 1 && +m[4] <= MAXF) {
        const una = (q) => ({ c: numeroCol(q[2]), ca: !!q[1], f: +q[4] - 1, fa: !!q[3] });
        const a = una(m); let n = largo + m[0].length, b = null;
        const cola = texto.slice(i + n), m2 = cola[0] === ":" ? RE_CELDA.exec(cola.slice(1)) : null;
        if (m2) { b = una(m2); n += 1 + m2[0].length; }
        if (b && (b.f < a.f || b.c < a.c)) {
          const [x, y] = [a, b];
          out.push({ t: "ref", hoja, que: "rango", a: { f: Math.min(x.f, y.f), fa: x.f <= y.f ? x.fa : y.fa, c: Math.min(x.c, y.c), ca: x.c <= y.c ? x.ca : y.ca },
            b: { f: Math.max(x.f, y.f), fa: x.f <= y.f ? y.fa : x.fa, c: Math.max(x.c, y.c), ca: x.c <= y.c ? y.ca : x.ca } });
        } else out.push({ t: "ref", hoja, que: b ? "rango" : "celda", a, b });
        i += n; continue;
      }
      if (hoja != null) {
        if ((m = RE_NOMBRE.exec(r))) { out.push({ t: "nom", v: m[0], hoja }); i += largo + m[0].length; continue; }
        throw new NoSoportada("referencia");
      }
      const reNum = comaDecimal && !llaves ? /^(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?/ : /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
      if ((m = reNum.exec(resto))) { crudo("num", parseFloat(m[0].replace(",", ".")), m[0].length); continue; }
      if ((m = RE_NOMBRE.exec(resto))) {
        const n = m[0], sigue = texto.slice(i + n.length);
        if (sigue[0] === "[") throw new NoSoportada("referencia a tabla");
        if (/^\s*\(/.test(sigue)) {
          let N = n.toUpperCase().replace(/^_XLFN\.(_XLWS\.)?/, "");
          if (es && A_EN.has(N) && !(A_ES.has(N) && !comaDecimal)) N = A_EN.get(N);
          out.push({ t: "fun", v: A_ES.has(N) ? N : n }); i += n.length; continue;
        }
        const N = n.toUpperCase();
        if (N === "TRUE" || N === "VERDADERO") { crudo("log", true, n.length); continue; }
        if (N === "FALSE" || N === "FALSO") { crudo("log", false, n.length); continue; }
        crudo("nom", n, n.length); continue;
      }
      if (ch === "[") throw new NoSoportada("referencia a otro libro");
      if (ch === "{") { llaves++; crudo("{", "{", 1); continue; }
      if (ch === "}") { llaves--; crudo("}", "}", 1); continue; }
      if (llaves && (ch === "\\" || ch === ",")) { crudo(",", ",", 1); continue; }
      if (llaves && ch === ";") { crudo(";", ";", 1); continue; }
      if (ch === "," || (es && ch === ";")) { crudo(",", ",", 1); continue; }
      if ((m = /^(<=|>=|<>|[-+*/^&=<>%])/.exec(resto))) { crudo("op", m[0], m[0].length); continue; }
      if (ch === "(" || ch === ")") { crudo(ch, ch, 1); continue; }
      if (ch === ":" || ch === "@") throw new NoSoportada(ch);
      throw new Sintaxis("no entiendo «" + ch + "»");
    }
    return out;
  }

  /* ── volver a texto ───────────────────────────────────────────────────── */
  const comillaHoja = (h) => (/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(h) && !/^[A-Za-z]{1,3}\d+$/.test(h) && !/^[rRcC]\d*$/.test(h) ? h : "'" + h.replace(/'/g, "''") + "'") + "!";
  function textoRef(p) {
    const C = (x) => (x.ca ? "$" : "") + letra(x.c), R = (x) => (x.fa ? "$" : "") + (x.f + 1);
    const h = p.hoja != null ? comillaHoja(p.hoja) : "";
    if (p.que === "col") return h + C(p.a) + ":" + C(p.b);
    if (p.que === "fila") return h + R(p.a) + ":" + R(p.b);
    return h + C(p.a) + R(p.a) + (p.que === "rango" ? ":" + C(p.b) + R(p.b) : "");
  }
  function aTexto(ps, es) {
    let s = "", llaves = 0;
    for (const p of ps) {
      if (p.t === "{") llaves++; else if (p.t === "}") llaves--;
      s += p.t === "txt" ? '"' + p.v.replace(/"/g, '""') + '"'
        : p.t === "num" ? (es ? String(p.v).replace(".", ",") : String(p.v))
        : p.t === "log" ? (es ? (p.v ? "VERDADERO" : "FALSO") : (p.v ? "TRUE" : "FALSE"))
        : p.t === "err" ? (es ? ERRORES[p.v] || p.v : p.v)
        : p.t === "ref" ? textoRef(p)
        : p.t === "fun" ? (es ? A_ES.get(p.v) || p.v : (XLFN.has(p.v) ? "_xlfn." : "") + p.v)
        : p.t === "nom" ? (p.hoja != null ? comillaHoja(p.hoja) : "") + p.v
        : p.t === "," ? (es ? (llaves ? "\\" : ";") : ",")
        : p.v;
    }
    return s;
  }
  /** Lo que se escribe (castellano o inglés, sin el =) → como va en el archivo. */
  const deUsuario = (t) => aTexto(piezas(t, { es: true }), false);
  /** Lo del archivo → como se muestra. Si no se puede traducir, tal cual. */
  function aUsuario(f) { try { return aTexto(piezas(f), true); } catch (_) { return f; } }

  /* ── mover referencias ────────────────────────────────────────────────── */
  function mapear(f, fn) {
    let ps;
    try { ps = piezas(f); } catch (_) { return f; }
    let toco = false;
    const out = ps.map((p) => { if (p.t !== "ref" && p.t !== "nom") return p; const q = fn(p); if (q !== p) toco = true; return q; });
    return toco ? aTexto(out, false) : f;
  }
  const RP = { t: "err", v: "#REF!" };
  /** Copiar la fórmula df filas abajo y dc columnas a la derecha (lo que tiene $ no se mueve). */
  function desplazar(f, df, dc) {
    if (!df && !dc) return f;
    return mapear(f, (p) => {
      if (p.t !== "ref") return p;
      const uno = (x) => x && ({ ...x, ...(x.f != null ? { f: x.fa ? x.f : x.f + df } : {}), ...(x.c != null ? { c: x.ca ? x.c : x.c + dc } : {}) });
      const a = uno(p.a), b = uno(p.b);
      for (const x of [a, b]) if (x && (x.f < 0 || x.f >= MAXF || x.c < 0 || x.c >= MAXC)) return RP;
      return { ...p, a, b };
    });
  }
  /** Un tramo [a, b] cuando se insertan (n > 0) o se quitan (n < 0) lugares en `en`. null = desapareció. */
  function correrTramo(a, b, en, n) {
    if (n > 0) return [a >= en ? a + n : a, b >= en ? b + n : b];
    const k = -n, fin = en + k;
    if (a >= en && b < fin) return null;
    return [a >= fin ? a - k : a >= en ? en : a, b >= fin ? b - k : b >= en ? en - 1 : b];
  }
  /** Se insertaron o quitaron filas/columnas en `hoja`: la fórmula vive en `propia`. */
  function correr(f, propia, hoja, eje, en, n) {
    return mapear(f, (p) => {
      if (p.t !== "ref" || String(p.hoja != null ? p.hoja : propia).toLowerCase() !== hoja.toLowerCase()) return p;
      const k = eje === "f" ? "f" : "c";
      if (p.a[k] == null) return p;
      const t = correrTramo(p.a[k], p.b ? p.b[k] : p.a[k], en, n);
      if (!t) return RP;
      if (t[0] === p.a[k] && (!p.b || t[1] === p.b[k])) return p;
      return { ...p, a: { ...p.a, [k]: t[0] }, b: p.b ? { ...p.b, [k]: t[1] } : p.b };
    });
  }
  /** Se cortaron y pegaron celdas: las referencias a `r` (de `hoja`) las siguen. */
  function seguir(f, propia, hoja, r, hojaDestino, df, dc) {
    return mapear(f, (p) => {
      if (p.t !== "ref" || (p.que !== "celda" && p.que !== "rango") || String(p.hoja != null ? p.hoja : propia).toLowerCase() !== hoja.toLowerCase()) return p;
      const b = p.b || p.a;
      if (p.a.f < r.f1 || b.f > r.f2 || p.a.c < r.c1 || b.c > r.c2) return p;
      const uno = (x) => x && { ...x, f: x.f + df, c: x.c + dc };
      return { ...p, a: uno(p.a), b: uno(p.b), hoja: hojaDestino.toLowerCase() !== hoja.toLowerCase() ? hojaDestino : p.hoja };
    });
  }
  const renombrar = (f, vieja, nueva) => mapear(f, (p) => (p.hoja != null && p.hoja.toLowerCase() === vieja.toLowerCase() ? (nueva == null ? RP : { ...p, hoja: nueva }) : p));

  /* ── el árbol ─────────────────────────────────────────────────────────── */
  function arbol(f) {
    const ps = piezas(f).filter((p) => p.t !== "esp");
    let i = 0;
    const ver = () => ps[i], es = (t, v) => ps[i] && ps[i].t === t && (v === undefined || ps[i].v === v);
    const exigir = (t) => { if (!es(t)) throw new Sintaxis(t === ")" ? "falta un paréntesis" : "la fórmula está incompleta"); i++; };
    const nivel = (ops, abajo) => () => { let a = abajo(); while (ps[i] && ps[i].t === "op" && ops.includes(ps[i].v)) { const o = ps[i++].v; a = { k: "bin", o, a, b: abajo() }; } return a; };
    function primario() {
      const p = ver();
      if (!p) throw new Sintaxis("la fórmula está incompleta");
      i++;
      if (p.t === "num" || p.t === "txt" || p.t === "log") return { k: "v", v: p.v };
      if (p.t === "err") return { k: "v", v: fallo(p.v) };
      if (p.t === "ref") return { k: "ref", p };
      if (p.t === "nom") return { k: "nom", n: p.v };
      if (p.t === "(") { const a = comparar(); exigir(")"); return a; }
      if (p.t === "{") {
        const filas = [[]];
        for (;;) {
          let sg = 1; if (es("op", "-")) { sg = -1; i++; }
          const x = ps[i++];
          if (!x || !["num", "txt", "log", "err"].includes(x.t)) throw new Sintaxis("la lista entre llaves está mal");
          filas[filas.length - 1].push(x.t === "num" ? sg * x.v : x.t === "err" ? fallo(x.v) : x.v);
          if (es(",")) i++; else if (es(";")) { i++; filas.push([]); } else break;
        }
        exigir("}");
        return { k: "v", v: filas };
      }
      if (p.t === "fun") {
        if (!FUN[p.v]) throw new NoSoportada(p.v);
        exigir("(");
        const args = [];
        if (!es(")")) for (;;) {
          if (es(",") || es(")")) args.push(null); else args.push(comparar());
          if (es(",")) { i++; continue; }
          break;
        }
        exigir(")");
        return { k: "fun", n: p.v, args };
      }
      throw new Sintaxis("no esperaba «" + (p.v || p.t) + "»");
    }
    function porciento() { let a = primario(); while (es("op", "%")) { i++; a = { k: "pct", a }; } return a; }
    function unario() { if (es("op", "-") || es("op", "+")) { const o = ps[i++].v; return { k: "neg", o, a: unario() }; } return porciento(); }
    const potencia = nivel(["^"], unario), mult = nivel(["*", "/"], potencia), suma = nivel(["+", "-"], mult);
    const une = nivel(["&"], suma), comparar = nivel(["=", "<>", "<", ">", "<=", ">="], une);
    const a = comparar();
    if (i < ps.length) throw new Sintaxis("sobra algo cerca de «" + (ps[i].v || textoRef(ps[i])) + "»");
    return a;
  }
  const ARBOLES = new Map();
  function compilar(f) {
    let r = ARBOLES.get(f);
    if (!r) {
      try { r = { a: arbol(f) }; } catch (e) {
        r = e instanceof NoSoportada ? { noSoportada: e.message } : { mal: e.message };
      }
      if (ARBOLES.size > 60000) ARBOLES.clear();
      ARBOLES.set(f, r);
    }
    return r;
  }
  /** null si está bien escrita; si no, qué le falta (para no aceptarla). */
  function revisar(f) { return compilar(f).mal || null; }

  /* ── valores ──────────────────────────────────────────────────────────── */
  class Rango {
    constructor(L, h, f1, c1, f2, c2) { this.L = L; this.h = h; this.f1 = f1; this.c1 = c1; this.f2 = f2; this.c2 = c2; }
    get nf() { return this.f2 - this.f1 + 1; }
    get nc() { return this.c2 - this.c1 + 1; }
    en(f, c) { return this.L.valor(this.h, this.f1 + f, this.c1 + c); }
    matriz() { const o = []; for (let f = 0; f < this.nf; f++) { const r = []; for (let c = 0; c < this.nc; c++) r.push(this.en(f, c)); o.push(r); } return o; }
  }
  const esMat = Array.isArray;
  const matriz = (v) => (v instanceof Rango ? v.matriz() : esMat(v) ? v : [[v]]);
  const dim = (v) => (v instanceof Rango ? [v.nf, v.nc] : esMat(v) ? [v.length, v[0].length] : [1, 1]);
  const en = (v, f, c) => { const x = v instanceof Rango ? v.en(f, c) : v[f] ? v[f][c] : null; return x === undefined ? null : x; };
  function* cada(v) {
    if (v instanceof Rango) { for (let f = 0; f < v.nf; f++) for (let c = 0; c < v.nc; c++) yield v.en(f, c); }
    else if (esMat(v)) { for (const r of v) for (const x of r) yield x; }
    else yield v;
  }
  function leerNumero(s) {
    const r = global.LOWPlanillaFormato || (typeof require === "function" ? require("./formato.js") : null);
    const x = r.interpretar(String(s));
    return typeof x.v === "number" ? x.v : null;
  }
  function num(v) {
    if (typeof v === "number") return v;
    if (v == null) return 0;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (esFallo(v)) return v;
    if (v === "") return VALOR;
    const n = leerNumero(v);
    return n == null ? VALOR : n;
  }
  function txt(v) {
    if (v == null) return "";
    if (typeof v === "string") return v;
    if (typeof v === "boolean") return v ? "VERDADERO" : "FALSO";
    if (esFallo(v)) return v;
    return String(parseFloat(v.toPrecision(15))).replace(".", ",").replace("e", "E");
  }
  function log(v) {
    if (typeof v === "boolean") return v;
    if (v == null) return false;
    if (typeof v === "number") return v !== 0;
    if (esFallo(v)) return v;
    const s = v.toUpperCase();
    return s === "VERDADERO" || s === "TRUE" ? true : s === "FALSO" || s === "FALSE" ? false : VALOR;
  }
  const rangoTipo = (v) => (typeof v === "number" ? 0 : typeof v === "string" ? 1 : 2);
  const comparador = new Intl.Collator("es", { sensitivity: "accent" });
  function cmp(a, b) {
    if (a == null) a = typeof b === "string" ? "" : typeof b === "boolean" ? false : 0;
    if (b == null) b = typeof a === "string" ? "" : typeof a === "boolean" ? false : 0;
    const x = rangoTipo(a), y = rangoTipo(b);
    if (x !== y) return x - y;
    if (x === 0) { const d = a - b; return Math.abs(d) <= Math.max(Math.abs(a), Math.abs(b)) * 1e-15 ? 0 : d; }
    if (x === 1) return a.toLowerCase() === b.toLowerCase() ? 0 : comparador.compare(a, b) || (a.toLowerCase() < b.toLowerCase() ? -1 : 1);
    return a === b ? 0 : a ? 1 : -1;
  }
  function binaria(o, a, b) {
    if (esFallo(a)) return a;
    if (esFallo(b)) return b;
    if (o === "&") return txt(a) + txt(b);
    if (o === "=") return cmp(a, b) === 0;
    if (o === "<>") return cmp(a, b) !== 0;
    if (o === "<") return cmp(a, b) < 0;
    if (o === ">") return cmp(a, b) > 0;
    if (o === "<=") return cmp(a, b) <= 0;
    if (o === ">=") return cmp(a, b) >= 0;
    a = num(a); b = num(b);
    if (esFallo(a)) return a;
    if (esFallo(b)) return b;
    let r;
    if (o === "+" || o === "-") {
      r = o === "+" ? a + b : a - b;
      if (r !== 0 && Math.abs(r) < Math.max(Math.abs(a), Math.abs(b)) * 2e-16 * 4) r = 0;   // 0,3-0,1-0,2 da 0, como en Excel
    } else if (o === "*") r = a * b;
    else if (o === "/") { if (b === 0) return DIV0; r = a / b; }
    else { if (a === 0 && b === 0) return NUM; if (a === 0 && b < 0) return DIV0; r = Math.pow(a, b); }
    return Number.isFinite(r) ? r : NUM;
  }
  /** Una operación celda a celda, repitiendo la fila, la columna o el valor suelto. */
  function difundir(fn, ...vs) {
    if (!vs.some((v) => v instanceof Rango || esMat(v))) return fn(...vs);
    const ds = vs.map(dim), nf = Math.max(...ds.map((d) => d[0])), nc = Math.max(...ds.map((d) => d[1])), out = [];
    const ms = vs.map((v) => (v instanceof Rango || esMat(v) ? v : [[v]]));
    for (let f = 0; f < nf; f++) {
      const r = [];
      for (let c = 0; c < nc; c++) {
        const xs = ms.map((m, k) => { const ff = ds[k][0] === 1 ? 0 : f, cc = ds[k][1] === 1 ? 0 : c; return ff < ds[k][0] && cc < ds[k][1] ? en(m, ff, cc) : ND; });
        r.push(fn(...xs));
      }
      out.push(r);
    }
    return out;
  }

  /* ── evaluar ──────────────────────────────────────────────────────────── */
  function evaluar(n, X) {
    switch (n.k) {
      case "v": return n.v;
      case "ref": return X.rango(n.p);
      case "nom": return X.nombre(n.n);
      case "neg": { const a = evaluar(n.a, X); return n.o === "+" ? a : difundir((x) => { const y = num(x); return esFallo(y) ? y : y === 0 ? 0 : -y; }, X.uno(a)); }
      case "pct": return difundir((x) => { const y = num(x); return esFallo(y) ? y : y / 100; }, X.uno(evaluar(n.a, X)));
      case "bin": return difundir((a, b) => binaria(n.o, a, b), X.uno(evaluar(n.a, X)), X.uno(evaluar(n.b, X)));
      case "fun": return FUN[n.n](n.args, X);
    }
    return VALOR;
  }

  /* ── las funciones ────────────────────────────────────────────────────── */
  const FUN = Object.create(null);
  class Corta { constructor(v) { this.v = v; } }
  const cortar = (v) => { throw new Corta(v); };
  const conCorte = (fn) => (args, X) => { try { return fn(args, X); } catch (e) { if (e instanceof Corta) return e.v; throw e; } };
  const def = (n, fn) => { for (const x of n.split(" ")) FUN[x] = conCorte(fn); };
  /** El argumento k como un solo valor, un número, un texto o un sí/no. */
  const arg = (a, X, k, omision) => { if (k >= a.length || a[k] == null) { if (k < a.length && a[k] === null && omision === undefined) return null; if (omision === undefined) cortar(VALOR); return omision; } const v = X.escalar(evaluar(a[k], X)); if (esFallo(v)) cortar(v); return v; };
  const aNum = (a, X, k, om) => { const v = num(arg(a, X, k, om)); if (esFallo(v)) cortar(v); return v; };
  const aTxt = (a, X, k, om) => txt(arg(a, X, k, om));
  const aLog = (a, X, k, om) => { const v = log(arg(a, X, k, om)); if (esFallo(v)) cortar(v); return v; };
  const aVal = (a, X, k) => { if (k >= a.length) cortar(VALOR); return a[k] == null ? null : evaluar(a[k], X); };
  const aRango = (a, X, k) => { const v = aVal(a, X, k); if (esFallo(v)) cortar(v); return v; };
  /** Los números de los argumentos: en un rango se saltean textos, lógicos y vacíos. */
  function numeros(a, X, desde) {
    const out = [];
    for (let k = desde || 0; k < a.length; k++) {
      if (a[k] == null) { out.push(0); continue; }
      const v = evaluar(a[k], X);
      if (v instanceof Rango || esMat(v)) { for (const x of cada(v)) { if (typeof x === "number") out.push(x); else if (esFallo(x)) cortar(x); } }
      else { const n = num(v); if (esFallo(n)) cortar(n); if (v !== null) out.push(n); }
    }
    return out;
  }
  const sumar = (ns) => { let s = 0, c = 0; for (const x of ns) { const y = x - c, t = s + y; c = t - s - y; s = t; } return s; };
  /** Una función de un número que también anda sobre un rango (en SUMAPRODUCTO). */
  const def1 = (n, fn) => def(n, (a, X) => { if (!a.length || a[0] == null) return VALOR; return difundir((x) => { const y = num(x); if (esFallo(y)) return y; const r = fn(y); return typeof r === "number" && !Number.isFinite(r) ? NUM : r; }, X.uno(evaluar(a[0], X))); });

  def("SUM", (a, X) => sumar(numeros(a, X)));
  def("AVERAGE", (a, X) => { const n = numeros(a, X); return n.length ? sumar(n) / n.length : DIV0; });
  def("MAX", (a, X) => { const n = numeros(a, X); return n.length ? n.reduce((m, x) => (x > m ? x : m)) : 0; });
  def("MIN", (a, X) => { const n = numeros(a, X); return n.length ? n.reduce((m, x) => (x < m ? x : m)) : 0; });
  def("PRODUCT", (a, X) => { const n = numeros(a, X); return n.length ? n.reduce((m, x) => m * x, 1) : 0; });
  def("SUMSQ", (a, X) => sumar(numeros(a, X).map((x) => x * x)));
  def("COUNT", (a, X) => { let n = 0; for (const x of a) { if (x == null) { n++; continue; } const v = evaluar(x, X); if (v instanceof Rango || esMat(v)) { for (const y of cada(v)) if (typeof y === "number") n++; } else if (!esFallo(v) && v != null && !esFallo(num(v))) n++; } return n; });
  def("COUNTA", (a, X) => { let n = 0; for (const x of a) { if (x == null) { n++; continue; } for (const y of cada(evaluar(x, X))) if (y != null) n++; } return n; });
  def("COUNTBLANK", (a, X) => { let n = 0; for (const y of cada(aRango(a, X, 0))) if (y == null || y === "") n++; return n; });

  function redondear(x, d, modo) {
    if (x === 0) return 0;
    d = Math.trunc(d);
    const s = x < 0 ? -1 : 1, p = Math.pow(10, Math.abs(d));
    let y = Math.abs(x); y = d >= 0 ? y * p : y / p;
    y = parseFloat(y.toPrecision(15));
    y = modo === "mas" ? Math.ceil(y) : modo === "menos" ? Math.floor(y) : Math.floor(y + 0.5);
    return s * (d >= 0 ? y / p : y * p);
  }
  const def2 = (n, fn, om) => def(n, (a, X) => { if (!a.length || a[0] == null) return VALOR;
    return difundir((x, y) => { x = num(x); if (esFallo(x)) return x; y = num(y); if (esFallo(y)) return y; const r = fn(x, y); return typeof r === "number" && !Number.isFinite(r) ? NUM : r; },
      X.uno(evaluar(a[0], X)), a.length > 1 && a[1] != null ? X.uno(evaluar(a[1], X)) : om === undefined ? VALOR : om); });
  def2("ROUND", (x, d) => redondear(x, d), 0);
  def2("ROUNDUP", (x, d) => redondear(x, d, "mas"), 0);
  def2("ROUNDDOWN", (x, d) => redondear(x, d, "menos"), 0);
  def2("TRUNC", (x, d) => redondear(x, d, "menos"), 0);
  def1("INT", (x) => Math.floor(parseFloat(x.toPrecision(15))));
  def1("ABS", Math.abs); def1("SIGN", Math.sign);
  def1("SQRT", (x) => (x < 0 ? NUM : Math.sqrt(x)));
  def2("POWER", (x, y) => binaria("^", x, y));
  def2("MOD", (x, y) => (y === 0 ? DIV0 : parseFloat((x - y * Math.floor(x / y)).toPrecision(15))));
  def2("QUOTIENT", (x, y) => (y === 0 ? DIV0 : Math.trunc(x / y)));
  const multiplo = (x, m, fn) => (m === 0 ? 0 : x > 0 && m < 0 ? NUM : parseFloat((fn(parseFloat((x / m).toPrecision(15))) * m).toPrecision(15)));
  def2("CEILING", (x, m) => multiplo(x, m, Math.ceil), 1);
  def2("FLOOR", (x, m) => multiplo(x, m, Math.floor), 1);
  def2("MROUND", (x, m) => (m === 0 ? 0 : x * m < 0 ? NUM : multiplo(Math.abs(x), Math.abs(m), Math.round) * Math.sign(x)));
  def1("EVEN", (x) => Math.sign(x) * Math.ceil(Math.abs(x) / 2) * 2);
  def1("ODD", (x) => (x === 0 ? 1 : Math.sign(x) * (Math.ceil((Math.abs(x) + 1) / 2) * 2 - 1)));
  def("PI", () => Math.PI);
  def1("EXP", Math.exp); def1("LN", (x) => (x <= 0 ? NUM : Math.log(x))); def1("LOG10", (x) => (x <= 0 ? NUM : Math.log10(x)));
  def2("LOG", (x, b) => (x <= 0 || b <= 0 ? NUM : b === 1 ? DIV0 : b === 10 ? Math.log10(x) : Math.log(x) / Math.log(b)), 10);
  def1("SIN", Math.sin); def1("COS", Math.cos); def1("TAN", Math.tan); def1("ASIN", Math.asin); def1("ACOS", Math.acos); def1("ATAN", Math.atan);
  def2("ATAN2", (x, y) => (x === 0 && y === 0 ? DIV0 : Math.atan2(y, x)));
  def1("RADIANS", (x) => x * Math.PI / 180); def1("DEGREES", (x) => x * 180 / Math.PI);
  def("RAND", (a, X) => { X.volatil(); return Math.random(); });
  def("RANDBETWEEN", (a, X) => { X.volatil(); const x = Math.ceil(aNum(a, X, 0)), y = Math.floor(aNum(a, X, 1)); return y < x ? NUM : x + Math.floor(Math.random() * (y - x + 1)); });
  def1("FACT", (x) => { if (x < 0 || x > 170) return NUM; let r = 1; for (let k = 2; k <= Math.floor(x); k++) r *= k; return r; });
  const mcd = (x, y) => (y ? mcd(y, x % y) : x);
  def("GCD", (a, X) => { const n = numeros(a, X).map(Math.trunc); return n.some((x) => x < 0) ? NUM : n.reduce(mcd, 0); });
  def("LCM", (a, X) => { const n = numeros(a, X).map(Math.trunc); return n.some((x) => x < 0) ? NUM : n.includes(0) ? 0 : n.reduce((x, y) => x / mcd(x, y) * y, 1); });
  def("SUMPRODUCT", (a, X) => {
    const ms = a.map((_, k) => aRango(a, X, k)), [nf, nc] = dim(ms[0]);
    if (ms.some((m) => dim(m)[0] !== nf || dim(m)[1] !== nc)) return VALOR;
    const xs = ms.map((m) => (m instanceof Rango || esMat(m) ? m : [[m]])), out = [];
    for (let f = 0; f < nf; f++) for (let c = 0; c < nc; c++) {
      let p = 1;
      for (const m of xs) { const v = en(m, f, c); if (esFallo(v)) return v; p *= typeof v === "number" ? v : 0; }
      out.push(p);
    }
    return sumar(out);
  });

  /* criterios de SUMAR.SI y compañía */
  function patron(s) {
    let re = "";
    for (let i = 0; i < s.length; i++) {
      if (s[i] === "~" && "*?~".includes(s[i + 1] || " ")) re += "\\" + s[++i];
      else re += s[i] === "*" ? "[\\s\\S]*" : s[i] === "?" ? "[\\s\\S]" : s[i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    return new RegExp("^" + re + "$", "i");
  }
  function criterio(k) {
    if (typeof k === "number" || typeof k === "boolean") return (v) => (typeof v === typeof k && v === k) || (typeof k === "number" && typeof v === "string" && v !== "" && leerNumero(v) === k);
    if (esFallo(k)) return (v) => v === k;
    if (k == null) return (v) => v === 0;
    const m = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(k), op = m[1] || "=", s = m[2];
    const n = s === "" ? null : leerNumero(s), su = s.toUpperCase();
    const l = su === "VERDADERO" || su === "TRUE" ? true : su === "FALSO" || su === "FALSE" ? false : null;
    if (op === "=" || op === "<>") {
      let igual;
      if (s === "") igual = m[1] === "=" || m[1] === "<>" ? (v) => v == null : (v) => v == null || v === "";
      else if (n != null) igual = (v) => v === n || (typeof v === "string" && v !== "" && leerNumero(v) === n);
      else if (l != null) igual = (v) => v === l;
      else { const re = patron(s); igual = (v) => (typeof v === "string" ? re.test(v) : esFallo(v) && (v.err === su || ERRORES[v.err] === su)); }
      return op === "=" ? igual : (v) => !igual(v);
    }
    const b = n != null ? n : s, prueba = { "<": (d) => d < 0, ">": (d) => d > 0, "<=": (d) => d <= 0, ">=": (d) => d >= 0 }[op];
    return (v) => v != null && !esFallo(v) && typeof v === typeof b && prueba(cmp(v, b));
  }
  function siConjunto(a, X, desde) {
    const pares = [];
    for (let k = desde; k < a.length; k += 2) { const r = aRango(a, X, k); if (!(r instanceof Rango)) cortar(VALOR); const c = a[k + 1] == null ? null : X.escalar(evaluar(a[k + 1], X)); pares.push([r, criterio(c)]); }
    if (!pares.length) cortar(VALOR);
    const [nf, nc] = dim(pares[0][0]);
    if (pares.some(([r]) => r.nf !== nf || r.nc !== nc)) cortar(VALOR);
    const out = [];
    for (let f = 0; f < nf; f++) for (let c = 0; c < nc; c++) if (pares.every(([r, k]) => k(r.en(f, c)))) out.push([f, c]);
    return out;
  }
  const deLosElegidos = (r, donde) => { const o = []; for (const [f, c] of donde) { const v = r.L.valor(r.h, r.f1 + f, r.c1 + c); if (esFallo(v)) cortar(v); if (typeof v === "number") o.push(v); } return o; };
  const unoSi = (a, X) => { const r = a.length > 2 && a[2] != null ? aRango(a, X, 2) : aRango(a, X, 0); if (!(r instanceof Rango)) cortar(VALOR); return deLosElegidos(r, siConjunto(a.slice(0, 2), X, 0)); };
  const variosSi = (a, X) => { const r = aRango(a, X, 0); if (!(r instanceof Rango)) cortar(VALOR); const d = siConjunto(a, X, 1), q = aRango(a, X, 1); if (q.nf !== r.nf || q.nc !== r.nc) cortar(VALOR); return deLosElegidos(r, d); };
  const prom = (n) => (n.length ? sumar(n) / n.length : DIV0);
  def("SUMIF", (a, X) => sumar(unoSi(a, X))); def("SUMIFS", (a, X) => sumar(variosSi(a, X)));
  def("AVERAGEIF", (a, X) => prom(unoSi(a, X))); def("AVERAGEIFS", (a, X) => prom(variosSi(a, X)));
  def("COUNTIF", (a, X) => siConjunto(a.slice(0, 2), X, 0).length); def("COUNTIFS", (a, X) => siConjunto(a, X, 0).length);
  def("MAXIFS", (a, X) => { const n = variosSi(a, X); return n.length ? n.reduce((x, y) => Math.max(x, y)) : 0; });
  def("MINIFS", (a, X) => { const n = variosSi(a, X); return n.length ? n.reduce((x, y) => Math.min(x, y)) : 0; });

  const varianza = (n, m) => { if (n.length <= m) return DIV0; const p = sumar(n) / n.length; return sumar(n.map((x) => (x - p) * (x - p))) / (n.length - m); };
  const raiz = (v) => (esFallo(v) ? v : Math.sqrt(v));
  def("VAR VAR.S", (a, X) => varianza(numeros(a, X), 1)); def("VARP VAR.P", (a, X) => varianza(numeros(a, X), 0));
  def("STDEV STDEV.S", (a, X) => raiz(varianza(numeros(a, X), 1))); def("STDEVP STDEV.P", (a, X) => raiz(varianza(numeros(a, X), 0)));
  const orden = (n) => n.sort((x, y) => x - y);
  const percentil = (n, p) => { if (!n.length || p < 0 || p > 1) return NUM; orden(n); const k = p * (n.length - 1), i = Math.floor(k); return i + 1 < n.length ? n[i] + (k - i) * (n[i + 1] - n[i]) : n[i]; };
  def("MEDIAN", (a, X) => percentil(numeros(a, X), 0.5));
  def("PERCENTILE PERCENTILE.INC", (a, X) => percentil(numeros(a.slice(0, 1), X), aNum(a, X, 1)));
  def("QUARTILE QUARTILE.INC", (a, X) => percentil(numeros(a.slice(0, 1), X), Math.trunc(aNum(a, X, 1)) / 4));
  def("MODE", (a, X) => { const q = new Map(); let mejor = ND, m = 1; const n = numeros(a, X); for (const x of n) q.set(x, (q.get(x) || 0) + 1); for (const x of n) if (q.get(x) > m) { m = q.get(x); mejor = x; } return mejor; });
  def("LARGE", (a, X) => { const n = orden(numeros(a.slice(0, 1), X)), k = Math.ceil(aNum(a, X, 1)); return k < 1 || k > n.length ? NUM : n[n.length - k]; });
  def("SMALL", (a, X) => { const n = orden(numeros(a.slice(0, 1), X)), k = Math.ceil(aNum(a, X, 1)); return k < 1 || k > n.length ? NUM : n[k - 1]; });
  def("RANK RANK.EQ", (a, X) => { const x = aNum(a, X, 0), n = numeros(a.slice(1, 2), X), sube = aNum(a, X, 2, 0) !== 0; return n.includes(x) ? 1 + n.filter((y) => (sube ? y < x : y > x)).length : ND; });
  def("SUBTOTAL", (a, X) => {
    const q = aNum(a, X, 0), sinOcultas = q > 100, k = q % 100, vs = [], ns = [];
    for (let i = 1; i < a.length; i++) {
      const r = aRango(a, X, i);
      if (!(r instanceof Rango)) return VALOR;
      for (let f = 0; f < r.nf; f++) {
        const o = r.L.oculta ? r.L.oculta(r.h, r.f1 + f) : 0;    // 1 escondida a mano, 2 por un filtro
        if (o === 2 || (o && sinOcultas)) continue;
        for (let c = 0; c < r.nc; c++) {
          if (r.L.esSubtotal && r.L.esSubtotal(r.h, r.f1 + f, r.c1 + c)) continue;
          const v = r.en(f, c);
          if (v == null) continue;
          vs.push(v);
          if (typeof v === "number") ns.push(v); else if (esFallo(v) && k !== 2 && k !== 3) return v;
        }
      }
    }
    switch (k) {
      case 1: return prom(ns); case 2: return ns.length; case 3: return vs.length;
      case 4: return ns.length ? ns.reduce((x, y) => Math.max(x, y)) : 0; case 5: return ns.length ? ns.reduce((x, y) => Math.min(x, y)) : 0;
      case 6: return ns.length ? ns.reduce((x, y) => x * y, 1) : 0; case 7: return raiz(varianza(ns, 1)); case 8: return raiz(varianza(ns, 0));
      case 9: return sumar(ns); case 10: return varianza(ns, 1); case 11: return varianza(ns, 0);
    }
    return VALOR;
  });

  /* lógicas */
  def("IF", (a, X) => {
    if (!a.length) return VALOR;
    const c = X.uno(evaluar(a[0], X));
    if (c instanceof Rango || esMat(c)) {
      const s = a.length > 1 && a[1] ? X.uno(evaluar(a[1], X)) : 0, n = a.length > 2 ? (a[2] ? X.uno(evaluar(a[2], X)) : 0) : false;
      return difundir((x, y, z) => { const l = log(x); return esFallo(l) ? l : l ? y : z; }, c, s, n);
    }
    const l = log(c);
    if (esFallo(l)) return l;
    if (l) return a.length > 1 ? (a[1] ? evaluar(a[1], X) : 0) : true;
    return a.length > 2 ? (a[2] ? evaluar(a[2], X) : 0) : false;
  });
  def("IFS", (a, X) => { for (let k = 0; k + 1 < a.length; k += 2) if (aLog(a, X, k)) return aVal(a, X, k + 1); return ND; });
  const logicos = (a, X) => { const o = []; for (const x of a) { if (x == null) { o.push(false); continue; } const v = evaluar(x, X), r = v instanceof Rango || esMat(v); for (const y of cada(v)) { if (esFallo(y)) cortar(y); if (r && (y == null || typeof y === "string")) continue; const l = log(y); if (esFallo(l)) cortar(l); o.push(l); } } if (!o.length) cortar(VALOR); return o; };
  def("AND", (a, X) => logicos(a, X).every(Boolean)); def("OR", (a, X) => logicos(a, X).some(Boolean));
  def("XOR", (a, X) => logicos(a, X).filter(Boolean).length % 2 === 1);
  def("NOT", (a, X) => difundir((x) => { const l = log(x); return esFallo(l) ? l : !l; }, X.uno(aVal(a, X, 0))));
  def("TRUE", () => true); def("FALSE", () => false); def("NA", () => ND);
  const siFalla = (cual) => (a, X) => { let v = X.uno(aVal(a, X, 0)); const otro = () => (a[1] ? evaluar(a[1], X) : 0); if (v instanceof Rango || esMat(v)) return difundir((x) => (cual(x) ? X.escalar(otro()) : x), v); return cual(v) ? otro() : v == null ? 0 : v; };
  def("IFERROR", siFalla(esFallo)); def("IFNA", siFalla((v) => v === ND));
  def("SWITCH", (a, X) => { const v = arg(a, X, 0); let k = 1; for (; k + 1 < a.length; k += 2) if (cmp(v, arg(a, X, k)) === 0) return aVal(a, X, k + 1); return k < a.length ? aVal(a, X, k) : ND; });
  def("CHOOSE", (a, X) => { const k = Math.trunc(aNum(a, X, 0)); return k < 1 || k >= a.length ? VALOR : aVal(a, X, k); });

  /* buscar */
  const exacto = (k) => { if (typeof k === "string" && /[*?~]/.test(k)) { const re = patron(k); return (v) => typeof v === "string" && re.test(v); } return (v) => v != null && !esFallo(v) && typeof v === typeof k && cmp(v, k) === 0; };
  /** La posición del último valor ≤ k en una lista ordenada (búsqueda binaria, como Excel). */
  function aproximado(leer, n, k) {
    let a = 0, b = n - 1, r = -1;
    while (a <= b) {
      let m = (a + b) >> 1, v = leer(m), q = m;
      while (q > a && (v == null || esFallo(v) || typeof v !== typeof k)) v = leer(--q);
      if (v == null || esFallo(v) || typeof v !== typeof k) { a = m + 1; continue; }
      if (cmp(v, k) <= 0) { r = q; a = m + 1; } else b = q - 1;
    }
    return r;
  }
  function posicion(leer, n, k, modo) {
    if (k == null) k = 0;
    if (modo === 0) { const p = exacto(k); for (let i = 0; i < n; i++) if (p(leer(i))) return i; return -1; }
    if (modo > 0) return aproximado(leer, n, k);
    let r = -1;
    for (let i = 0; i < n; i++) { const v = leer(i); if (v == null || esFallo(v) || typeof v !== typeof k) continue; if (cmp(v, k) >= 0) r = i; else break; }
    return r;
  }
  const tabla = (a, X, k) => { const t = aRango(a, X, k); return t instanceof Rango || esMat(t) ? t : [[t]]; };
  def("VLOOKUP", (a, X) => { const k = arg(a, X, 0), t = tabla(a, X, 1), c = Math.trunc(aNum(a, X, 2)), [nf, nc] = dim(t); if (c < 1) return VALOR; if (c > nc) return REF; const p = posicion((i) => en(t, i, 0), nf, k, aLog(a, X, 3, true) ? 1 : 0); return p < 0 ? ND : en(t, p, c - 1); });
  def("HLOOKUP", (a, X) => { const k = arg(a, X, 0), t = tabla(a, X, 1), f = Math.trunc(aNum(a, X, 2)), [nf, nc] = dim(t); if (f < 1) return VALOR; if (f > nf) return REF; const p = posicion((i) => en(t, 0, i), nc, k, aLog(a, X, 3, true) ? 1 : 0); return p < 0 ? ND : en(t, f - 1, p); });
  const enLinea = (t) => { const [nf, nc] = dim(t); return nc === 1 ? [(i) => en(t, i, 0), nf, "f"] : nf === 1 ? [(i) => en(t, 0, i), nc, "c"] : null; };
  def("MATCH", (a, X) => { const k = arg(a, X, 0), l = enLinea(tabla(a, X, 1)); if (!l) return ND; const p = posicion(l[0], l[1], k, Math.sign(aNum(a, X, 2, 1))); return p < 0 ? ND : p + 1; });
  def("LOOKUP", (a, X) => { const k = arg(a, X, 0), t = tabla(a, X, 1), [nf, nc] = dim(t); if (a.length < 3) { const v = nf >= nc, p = posicion((i) => (v ? en(t, i, 0) : en(t, 0, i)), v ? nf : nc, k, 1); return p < 0 ? ND : v ? en(t, p, nc - 1) : en(t, nf - 1, p); } const l = enLinea(t), r = enLinea(tabla(a, X, 2)); if (!l || !r) return ND; const p = posicion(l[0], l[1], k, 1); return p < 0 ? ND : r[0](p); });
  def("XLOOKUP", (a, X) => {
    const k = arg(a, X, 0), l = enLinea(tabla(a, X, 1)), r = tabla(a, X, 2), m = aNum(a, X, 4, 0), al = aNum(a, X, 5, 1);
    if (!l) return VALOR;
    let p = -1;
    const igual = m === 2 ? exacto(k == null ? 0 : k) : (v) => (v == null ? k == null || k === "" : !esFallo(v) && typeof v === typeof k && cmp(v, k) === 0);
    for (let i = 0; i < l[1] && p < 0; i++) { const q = al < 0 ? l[1] - 1 - i : i; if (igual(l[0](q))) p = q; }
    if (p < 0 && (m === 1 || m === -1)) { let mejor = null; for (let i = 0; i < l[1]; i++) { const v = l[0](i); if (v == null || typeof v !== typeof k) continue; const d = cmp(v, k) * m; if (d > 0 && (mejor == null || cmp(v, mejor) * m < 0)) { mejor = v; p = i; } } }
    if (p < 0) return a.length > 3 && a[3] ? aVal(a, X, 3) : ND;
    const [nf, nc] = dim(r);
    if (l[2] === "f") return nc === 1 ? en(r, p, 0) : r instanceof Rango ? new Rango(r.L, r.h, r.f1 + p, r.c1, r.f1 + p, r.c2) : [r[p]];
    return nf === 1 ? en(r, 0, p) : r instanceof Rango ? new Rango(r.L, r.h, r.f1, r.c1 + p, r.f2, r.c1 + p) : r.map((x) => [x[p]]);
  });
  def("INDEX", (a, X) => {
    const t = tabla(a, X, 0), [nf, nc] = dim(t);
    let f = Math.trunc(aNum(a, X, 1, 0)), c = Math.trunc(aNum(a, X, 2, 0));
    if (a.length < 3 && nf === 1 && nc > 1) { c = f; f = 1; }
    if (f < 0 || c < 0) return VALOR;
    if (f > nf || c > nc) return REF;
    if (t instanceof Rango) return new Rango(t.L, t.h, t.f1 + (f ? f - 1 : 0), t.c1 + (c ? c - 1 : 0), f ? t.f1 + f - 1 : t.f2, c ? t.c1 + c - 1 : t.c2);
    if (f && (c || nc === 1)) return en(t, f - 1, c ? c - 1 : 0);
    return f ? [t[f - 1]] : c ? t.map((r) => [r[c - 1]]) : t;
  });
  const suelto = (a, X, eje) => { if (!a.length || a[0] == null) return X[eje] + 1; const r = aRango(a, X, 0); if (!(r instanceof Rango)) return VALOR; const d = r[eje + "1"], n = eje === "f" ? r.nf : r.nc; if (n === 1) return d + 1; const s = Array.from({ length: n }, (_, k) => d + k + 1); return eje === "f" ? s.map((x) => [x]) : [s]; };
  def("ROW", (a, X) => suelto(a, X, "f")); def("COLUMN", (a, X) => suelto(a, X, "c"));
  def("ROWS", (a, X) => dim(aRango(a, X, 0))[0]); def("COLUMNS", (a, X) => dim(aRango(a, X, 0))[1]);
  def("OFFSET", (a, X) => { X.volatil(); const r = aRango(a, X, 0); if (!(r instanceof Rango)) return VALOR; const f = r.f1 + Math.trunc(aNum(a, X, 1)), c = r.c1 + Math.trunc(aNum(a, X, 2)), nf = Math.trunc(aNum(a, X, 3, r.nf)), nc = Math.trunc(aNum(a, X, 4, r.nc)); if (f < 0 || c < 0 || nf < 1 || nc < 1 || f + nf > MAXF || c + nc > MAXC) return REF; return new Rango(r.L, r.h, f, c, f + nf - 1, c + nc - 1); });
  def("INDIRECT", (a, X) => { X.volatil(); let ps; try { ps = piezas(aTxt(a, X, 0).trim()); } catch (_) { return REF; } return ps.length === 1 && ps[0].t === "ref" ? X.rango(ps[0]) : ps.length === 1 && ps[0].t === "nom" ? X.nombre(ps[0].v) : REF; });
  def("ADDRESS", (a, X) => { const f = aNum(a, X, 0), c = aNum(a, X, 1), k = aNum(a, X, 2, 1), h = a.length > 4 ? aTxt(a, X, 4) : null; return f < 1 || c < 1 ? VALOR : (h ? comillaHoja(h) : "") + (k === 1 || k === 3 ? "$" : "") + letra(c - 1) + (k === 1 || k === 2 ? "$" : "") + f; });
  def("HYPERLINK", (a, X) => (a.length > 1 && a[1] ? arg(a, X, 1) : aTxt(a, X, 0)));

  /* textos */
  const def1T = (n, fn) => def(n, (a, X) => { if (!a.length) return VALOR; return difundir((x) => { const s = txt(x); return esFallo(s) ? s : fn(s); }, a[0] ? X.uno(evaluar(a[0], X)) : null); });
  const unir = (a, X, desde) => { const o = []; for (let k = desde; k < a.length; k++) { if (a[k] == null) { o.push(""); continue; } for (const v of cada(evaluar(a[k], X))) { if (esFallo(v)) cortar(v); o.push(txt(v)); } } return o; };
  def("CONCATENATE", (a, X) => a.map((_, k) => aTxt(a, X, k)).join("")); def("CONCAT", (a, X) => unir(a, X, 0).join(""));
  def("TEXTJOIN", (a, X) => { const s = aTxt(a, X, 0), saltea = aLog(a, X, 1); return unir(a, X, 2).filter((x) => !saltea || x !== "").join(s); });
  def("LEFT", (a, X) => { const n = aNum(a, X, 1, 1); return n < 0 ? VALOR : aTxt(a, X, 0).slice(0, n); });
  def("RIGHT", (a, X) => { const n = Math.trunc(aNum(a, X, 1, 1)), s = aTxt(a, X, 0); return n < 0 ? VALOR : n ? s.slice(-n) : ""; });
  def("MID", (a, X) => { const d = Math.trunc(aNum(a, X, 1)), n = Math.trunc(aNum(a, X, 2)); return d < 1 || n < 0 ? VALOR : aTxt(a, X, 0).substr(d - 1, n); });
  def1T("LEN", (s) => s.length); def1T("UPPER", (s) => s.toLocaleUpperCase("es")); def1T("LOWER", (s) => s.toLocaleLowerCase("es"));
  def1T("PROPER", (s) => s.toLocaleLowerCase("es").replace(/\p{L}+/gu, (p) => p[0].toLocaleUpperCase("es") + p.slice(1)));
  def1T("TRIM", (s) => s.replace(/ +/g, " ").replace(/^ | $/g, "")); def1T("CLEAN", (s) => s.replace(/[\x00-\x1f]/g, ""));
  def1T("VALUE", (s) => { const n = s === "" ? null : leerNumero(s); return n == null ? VALOR : n; }); def1T("DATEVALUE", (s) => { const n = leerNumero(s); return n == null ? VALOR : Math.floor(n); });
  def1T("CODE", (s) => (s ? s.charCodeAt(0) : VALOR));
  def1("CHAR", (n) => (n < 1 || n > 255 ? VALOR : String.fromCharCode(n)));
  def("SUBSTITUTE", (a, X) => { const s = aTxt(a, X, 0), v = aTxt(a, X, 1), n = aTxt(a, X, 2); if (!v) return s; if (a.length < 4) return s.split(v).join(n); const k = Math.trunc(aNum(a, X, 3)); if (k < 1) return VALOR; let i = -1; for (let q = 0; q < k; q++) { i = s.indexOf(v, i < 0 ? 0 : i + v.length); if (i < 0) return s; } return s.slice(0, i) + n + s.slice(i + v.length); });
  def("REPLACE", (a, X) => { const s = aTxt(a, X, 0), d = Math.trunc(aNum(a, X, 1)), n = Math.trunc(aNum(a, X, 2)); return d < 1 || n < 0 ? VALOR : s.slice(0, d - 1) + aTxt(a, X, 3) + s.slice(d - 1 + n); });
  def("FIND", (a, X) => { const d = aNum(a, X, 2, 1), i = d < 1 ? -1 : aTxt(a, X, 1).indexOf(aTxt(a, X, 0), d - 1); return i < 0 ? VALOR : i + 1; });
  def("SEARCH", (a, X) => { const q = aTxt(a, X, 0), s = aTxt(a, X, 1), d = aNum(a, X, 2, 1); if (d < 1) return VALOR; const re = new RegExp(patron(q).source.replace(/^\^|\$$/g, "").replace(/\[\\s\\S\]\*/g, "[\\s\\S]*?"), "i"), m = re.exec(s.slice(d - 1)); return m ? m.index + d : VALOR; });
  def("REPT", (a, X) => { const n = Math.trunc(aNum(a, X, 1)); return n < 0 || n * aTxt(a, X, 0).length > 32767 ? VALOR : aTxt(a, X, 0).repeat(n); });
  def("EXACT", (a, X) => aTxt(a, X, 0) === aTxt(a, X, 1));
  def("T", (a, X) => { const v = arg(a, X, 0); return typeof v === "string" ? v : ""; }); def("N", (a, X) => { const v = arg(a, X, 0); return typeof v === "number" ? v : v === true ? 1 : 0; });
  def("TEXT", (a, X) => {
    const v = arg(a, X, 0), f = aTxt(a, X, 1), Fo = global.LOWPlanillaFormato || require("./formato.js");
    const n = typeof v === "string" ? leerNumero(v) : num(v);
    return Fo.formatear(n == null ? v : n, Fo.codigoDeUsuario(f), { d1904: X.L.d1904 }).t;
  });

  /* fechas: el número de serie de Excel (1 = 1/1/1900) */
  const DIA = 86400000, BASE = Date.UTC(1899, 11, 30);
  const aFecha = (n, d1904) => new Date(BASE + (Math.floor(n) + (d1904 ? 1462 : 0) + (!d1904 && n < 60 ? 1 : 0)) * DIA);
  const aSerie = (y, m, d, d1904) => { const x = new Date(Date.UTC(2000, 0, 1)); x.setUTCFullYear(y, m, d); const s = Math.round((x.getTime() - BASE) / DIA) - (d1904 ? 1462 : 0); return !d1904 && s <= 60 ? s - 1 : s; };
  const fechaDe = (a, X, k) => { const n = aNum(a, X, k); if (n < 0) cortar(NUM); return aFecha(n, X.L.d1904); };
  const ahora = () => { const h = new Date(); return aSerie(h.getFullYear(), h.getMonth(), h.getDate()) + (h.getHours() * 3600 + h.getMinutes() * 60 + h.getSeconds()) / 86400; };
  def("TODAY", (a, X) => { X.volatil(); return Math.floor(ahora()) - (X.L.d1904 ? 1462 : 0); }); def("NOW", (a, X) => { X.volatil(); return ahora() - (X.L.d1904 ? 1462 : 0); });
  def("DATE", (a, X) => { let y = Math.trunc(aNum(a, X, 0)); if (y < 0 || y > 9999) return NUM; if (y < 1900) y += 1900; const s = aSerie(y, Math.trunc(aNum(a, X, 1)) - 1, Math.trunc(aNum(a, X, 2)), X.L.d1904); return s < 0 ? NUM : s; });
  const parteFecha = (n, fn) => def(n, (a, X) => { if (!a.length || a[0] == null) return VALOR; return difundir((x) => { const v = num(x); return esFallo(v) ? v : v < 0 ? NUM : fn(aFecha(v, X.L.d1904)); }, X.uno(evaluar(a[0], X))); });
  parteFecha("YEAR", (d) => d.getUTCFullYear()); parteFecha("MONTH", (d) => d.getUTCMonth() + 1); parteFecha("DAY", (d) => d.getUTCDate());
  const seg = (x) => Math.round((x - Math.floor(x)) * 86400) % 86400;
  def1("HOUR", (x) => Math.floor(seg(x) / 3600)); def1("MINUTE", (x) => Math.floor(seg(x) / 60) % 60); def1("SECOND", (x) => seg(x) % 60);
  def("TIME", (a, X) => { const s = Math.trunc(aNum(a, X, 0)) * 3600 + Math.trunc(aNum(a, X, 1)) * 60 + Math.trunc(aNum(a, X, 2)); return s < 0 ? NUM : (s % 86400) / 86400; });
  def("WEEKDAY", (a, X) => { const d = fechaDe(a, X, 0).getUTCDay(), t = aNum(a, X, 1, 1); if (t === 1) return d + 1; if (t === 2) return (d + 6) % 7 + 1; if (t === 3) return (d + 6) % 7; if (t >= 11 && t <= 17) return (d - (t - 10) + 14) % 7 + 1; return NUM; });
  def("WEEKNUM", (a, X) => { const d = fechaDe(a, X, 0), t = aNum(a, X, 1, 1); if (t === 21) return semanaIso(d); const ini = t === 1 ? 0 : t === 2 ? 1 : t >= 11 && t <= 17 ? (t - 10) % 7 : -1; if (ini < 0) return NUM; const e = new Date(Date.UTC(d.getUTCFullYear(), 0, 1)); return Math.floor(((d - e) / DIA + (e.getUTCDay() - ini + 7) % 7) / 7) + 1; });
  const semanaIso = (d) => { const j = new Date(d.getTime() + (3 - (d.getUTCDay() + 6) % 7) * DIA), e = Date.UTC(j.getUTCFullYear(), 0, 1); return Math.floor((j - e) / DIA / 7) + 1; };
  parteFecha("ISOWEEKNUM", semanaIso);
  def("EDATE", (a, X) => { const d = fechaDe(a, X, 0), m = d.getUTCMonth() + Math.trunc(aNum(a, X, 1)), y = d.getUTCFullYear(), u = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return aSerie(y, m, Math.min(d.getUTCDate(), u), X.L.d1904); });
  def("EOMONTH", (a, X) => { const d = fechaDe(a, X, 0); return aSerie(d.getUTCFullYear(), d.getUTCMonth() + Math.trunc(aNum(a, X, 1)) + 1, 0, X.L.d1904); });
  def("DAYS", (a, X) => Math.floor(aNum(a, X, 0)) - Math.floor(aNum(a, X, 1)));
  def("DATEDIF", (a, X) => {
    const x = Math.floor(aNum(a, X, 0)), y = Math.floor(aNum(a, X, 1)), u = aTxt(a, X, 2).toUpperCase(), p = aFecha(x, X.L.d1904), q = aFecha(y, X.L.d1904);
    if (y < x) return NUM;
    const meses = (q.getUTCFullYear() - p.getUTCFullYear()) * 12 + q.getUTCMonth() - p.getUTCMonth() - (q.getUTCDate() < p.getUTCDate() ? 1 : 0);
    if (u === "D") return y - x; if (u === "M") return meses; if (u === "Y") return Math.floor(meses / 12); if (u === "YM") return meses % 12;
    if (u === "MD") return q.getUTCDate() >= p.getUTCDate() ? q.getUTCDate() - p.getUTCDate() : q.getUTCDate() + new Date(Date.UTC(q.getUTCFullYear(), q.getUTCMonth(), 0)).getUTCDate() - p.getUTCDate();
    if (u === "YD") { const r = new Date(Date.UTC(q.getUTCFullYear(), p.getUTCMonth(), p.getUTCDate())); if (r > q) r.setUTCFullYear(r.getUTCFullYear() - 1); return Math.round((q - r) / DIA); }
    return NUM;
  });
  const feriados = (a, X, k) => new Set(a.length > k && a[k] ? numeros(a.slice(k, k + 1), X).map(Math.floor) : []);
  const habil = (n, fe, d1904) => { const d = aFecha(n, d1904).getUTCDay(); return d !== 0 && d !== 6 && !fe.has(n); };
  def("NETWORKDAYS", (a, X) => { let x = Math.floor(aNum(a, X, 0)), y = Math.floor(aNum(a, X, 1)), s = 1, n = 0; const fe = feriados(a, X, 2); if (y < x) { [x, y] = [y, x]; s = -1; } if (y - x > 200000) return NUM; for (let d = x; d <= y; d++) if (habil(d, fe, X.L.d1904)) n++; return n * s; });
  def("WORKDAY", (a, X) => { let d = Math.floor(aNum(a, X, 0)), n = Math.trunc(aNum(a, X, 1)); const fe = feriados(a, X, 2), s = Math.sign(n); if (Math.abs(n) > 100000) return NUM; while (n) { d += s; if (d < 0) return NUM; if (habil(d, fe, X.L.d1904)) n -= s; } return d; });

  /* información */
  const pregunta = (n, fn) => def(n, (a, X) => { if (!a.length) return VALOR; return difundir(fn, a[0] ? X.uno(evaluar(a[0], X)) : null); });
  pregunta("ISBLANK", (v) => v == null); pregunta("ISNUMBER", (v) => typeof v === "number"); pregunta("ISTEXT", (v) => typeof v === "string");
  pregunta("ISERROR", esFallo); pregunta("ISERR", (v) => esFallo(v) && v !== ND); pregunta("ISNA", (v) => v === ND); pregunta("ISLOGICAL", (v) => typeof v === "boolean");
  def1("ISEVEN", (x) => Math.trunc(x) % 2 === 0); def1("ISODD", (x) => Math.trunc(x) % 2 !== 0);

  /* plata */
  const vf = (t, n, p, v, tipo) => (t === 0 ? -(v + p * n) : -(v * Math.pow(1 + t, n) + p * (1 + t * tipo) * (Math.pow(1 + t, n) - 1) / t));
  def("FV", (a, X) => vf(aNum(a, X, 0), aNum(a, X, 1), aNum(a, X, 2, 0), aNum(a, X, 3, 0), aNum(a, X, 4, 0)));
  def("PMT", (a, X) => { const t = aNum(a, X, 0), n = aNum(a, X, 1), v = aNum(a, X, 2), f = aNum(a, X, 3, 0), k = aNum(a, X, 4, 0); if (n === 0) return NUM; if (t === 0) return -(v + f) / n; const q = Math.pow(1 + t, n); return -(v * q + f) * t / ((1 + t * k) * (q - 1)); });
  def("PV", (a, X) => { const t = aNum(a, X, 0), n = aNum(a, X, 1), p = aNum(a, X, 2, 0), f = aNum(a, X, 3, 0), k = aNum(a, X, 4, 0); if (t === 0) return -(f + p * n); const q = Math.pow(1 + t, n); return -(f + p * (1 + t * k) * (q - 1) / t) / q; });
  def("NPER", (a, X) => { const t = aNum(a, X, 0), p = aNum(a, X, 1), v = aNum(a, X, 2), f = aNum(a, X, 3, 0), k = aNum(a, X, 4, 0); if (t === 0) return p === 0 ? NUM : -(v + f) / p; const z = p * (1 + t * k) / t, r = Math.log((z - f) / (z + v)) / Math.log(1 + t); return Number.isFinite(r) ? r : NUM; });
  /** Un cero de fn por secante; null si no aparece. */
  function cero(fn, x0) { let x1 = x0 + 0.01, y0 = fn(x0), y1 = fn(x1); for (let i = 0; i < 100; i++) { if (Math.abs(y1) < 1e-9) return x1; const x = x1 - y1 * (x1 - x0) / (y1 - y0); if (!Number.isFinite(x) || x <= -1) return null; x0 = x1; y0 = y1; x1 = x; y1 = fn(x); if (Math.abs(x1 - x0) < 1e-13) return x1; } return null; }
  def("RATE", (a, X) => { const n = aNum(a, X, 0), p = aNum(a, X, 1), v = aNum(a, X, 2), f = aNum(a, X, 3, 0), k = aNum(a, X, 4, 0); const r = cero((t) => vf(t, n, p, v, k) - f, aNum(a, X, 5, 0.1)); return r == null ? NUM : r; });
  const vna = (t, n) => sumar(n.map((x, i) => x / Math.pow(1 + t, i + 1)));
  def("NPV", (a, X) => { const t = aNum(a, X, 0); return t === -1 ? DIV0 : vna(t, numeros(a, X, 1)); });
  def("IRR", (a, X) => { const n = numeros(a.slice(0, 1), X); if (!n.some((x) => x > 0) || !n.some((x) => x < 0)) return NUM; const r = cero((t) => vna(t, n), aNum(a, X, 1, 0.1)); return r == null ? NUM : r; });

  /* ── el libro: calcular en orden, sin trabarse en un ciclo ─────────────────
   * fuente: { hojas: [nombre…], celda(h, f, c) → {v, f, cache} | undefined, nombres: Map(nombre → fórmula), maxF, maxC,
   *           oculta?(h, f), esSubtotal?(h, f, c), d1904 }                                                          */
  const PROFUNDO = 150, clave = (h, f, c) => (h * MAXF + f) * MAXC + c;
  class Pendiente { constructor(h, f, c) { this.h = h; this.f = f; this.c = c; } }
  class Libro {
    constructor(fuente) { this.fu = fuente; this.limpiar(); }
    get d1904() { return !!this.fu.d1904; }
    limpiar() { this.memo = new Map(); this.enCurso = new Set(); this.nivel = 0; this.noSoportadas = new Set(); this.hojas = new Map(this.fu.hojas.map((n, i) => [n.toLowerCase(), i])); }
    oculta(h, f) { return this.fu.oculta ? this.fu.oculta(h, f) : 0; }
    esSubtotal(h, f, c) { return this.fu.esSubtotal ? this.fu.esSubtotal(h, f, c) : false; }
    /** El valor de una celda (número, texto, sí/no, Fallo o null si está vacía). */
    valor(h, f, c) {
      const x = this.fu.celda(h, f, c);
      if (!x) return null;
      if (x.f == null) return x.v === undefined ? null : x.v;
      const k = clave(h, f, c);
      if (this.memo.has(k)) return this.memo.get(k);
      if (this.nivel === 0) return this._desde(h, f, c);
      if (this.enCurso.has(k)) return F["#CICLO!"];
      if (this.nivel >= PROFUNDO) throw new Pendiente(h, f, c);
      return this._calcular(h, f, c, x, k);
    }
    /** Las cadenas largas (A2=A1+1, A3=A2+1…) se resuelven con una pila propia, no con la del navegador. */
    _desde(h, f, c) {
      const pila = [new Pendiente(h, f, c)], vistas = new Set([clave(h, f, c)]);
      while (pila.length) {
        const p = pila[pila.length - 1], k = clave(p.h, p.f, p.c);
        if (this.memo.has(k)) { pila.pop(); vistas.delete(k); continue; }
        try { this._calcular(p.h, p.f, p.c, this.fu.celda(p.h, p.f, p.c), k); pila.pop(); vistas.delete(k); }
        catch (e) {
          if (!(e instanceof Pendiente)) throw e;
          const q = clave(e.h, e.f, e.c);
          if (vistas.has(q)) { this.memo.set(q, F["#CICLO!"]); continue; }
          vistas.add(q); pila.push(e);
        }
      }
      return this.memo.get(clave(h, f, c));
    }
    _calcular(h, f, c, x, k) {
      this.enCurso.add(k); this.nivel++;
      try {
        const r = compilar(x.f);
        let v;
        if (r.a) { v = this._ejecutar(r.a, h, f, c); if (v == null) v = 0; }
        else { this.noSoportadas.add(k); v = x.cache !== undefined ? x.cache : r.mal ? VALOR : NOMBRE; if (typeof v === "string" && F[v]) v = F[v]; }
        this.memo.set(k, v);
        return v;
      } finally { this.nivel--; this.enCurso.delete(k); }
    }
    _ejecutar(a, h, f, c) {
      const L = this;
      const X = {
        L, f, c, h,
        volatil() { L.hayVolatiles = true; },
        rango(p) {
          let hh = h;
          if (p.hoja != null) { hh = L.hojas.get(p.hoja.toLowerCase()); if (hh === undefined) return REF; }
          if (p.que === "col") return new Rango(L, hh, 0, p.a.c, Math.max(L.fu.maxF, 0), p.b.c);
          if (p.que === "fila") return new Rango(L, hh, p.a.f, 0, p.b.f, Math.max(L.fu.maxC, 0));
          const b = p.b || p.a;
          return new Rango(L, hh, p.a.f, p.a.c, b.f, b.c);
        },
        nombre(n) {
          const def = L.fu.nombres && L.fu.nombres.get(n.toLowerCase());
          if (def == null) return NOMBRE;
          const r = compilar(def);
          if (!r.a) return NOMBRE;
          if (L.nivel > PROFUNDO + 20) return F["#CICLO!"];
          L.nivel++;
          try { return evaluar(r.a, X); } finally { L.nivel--; }
        },
        /** Un rango de una celda es esa celda; uno más grande queda como rango. */
        uno(v) { return v instanceof Rango && v.nf === 1 && v.nc === 1 ? v.en(0, 0) : v; },
        /** Un solo valor: de un rango, el de la misma fila o columna (como el Excel clásico). */
        escalar(v) {
          if (v instanceof Rango) {
            if (v.nf === 1 && v.nc === 1) return v.en(0, 0);
            if (v.nc === 1 && f >= v.f1 && f <= v.f2) return v.en(f - v.f1, 0);
            if (v.nf === 1 && c >= v.c1 && c <= v.c2) return v.en(0, c - v.c1);
            return VALOR;
          }
          return esMat(v) ? en(v, 0, 0) : v;
        },
      };
      return X.escalar(evaluar(a, X));
    }
    /** Evalúa una fórmula suelta parada en una celda (formato condicional). */
    suelta(texto, h, f, c) {
      const r = compilar(texto);
      if (!r.a) return null;
      for (let i = 0; i < 5000; i++) {
        this.nivel++;
        try { return this._ejecutar(r.a, h, f, c); } catch (e) { if (!(e instanceof Pendiente)) throw e; this.nivel--; try { this._desde(e.h, e.f, e.c); } finally { this.nivel++; } } finally { this.nivel--; }
      }
      return null;
    }
  }

  const M = { Libro, Fallo, esFallo, fallo, ERRORES, MAXF, MAXC, letra, numeroCol, nombreCelda, nombreRango, leerCelda, leerRango, comillaHoja, piezas, aTexto, deUsuario, aUsuario,
    desplazar, correr, correrTramo, seguir, renombrar, revisar, compilar, cmp, criterio, aFecha, aSerie,
    funciones: NOMBRES.filter(([en]) => FUN[en]).map(([en, es]) => ({ en, es })).sort((a, b) => a.es.localeCompare(b.es)), faltan: NOMBRES.filter(([en]) => !FUN[en]).map(([en]) => en) };
  if (typeof module !== "undefined" && module.exports) module.exports = M;
  global.LOWPlanillaFormulas = M;
})(typeof window !== "undefined" ? window : globalThis);
