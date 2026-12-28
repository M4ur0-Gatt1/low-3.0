/* ══════════════════════════════════════════════════════════════════════════
   CÓMO SE VE Y CÓMO SE LEE UN VALOR DE LA PLANILLA

   formatear(valor, código): los códigos de formato de Excel («#,##0.00»,
   «dd/mm/yyyy», «0%», «[Red]-0;…») con la escritura de acá: 1.234,56.
   interpretar(texto): lo que se escribe en una celda → número, fecha, hora,
   porcentaje, plata, sí/no o texto, con el formato que le toca.

   Sin DOM; se prueba con tools/check_planilla_formulas.js.
   @module planilla/formato
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const ERR = { "#DIV/0!": "#¡DIV/0!", "#N/A": "#N/D", "#NAME?": "#¿NOMBRE?", "#NULL!": "#¡NULO!", "#NUM!": "#¡NUM!", "#REF!": "#¡REF!", "#VALUE!": "#¡VALOR!", "#CICLO!": "#¡CICLO!" };
  const COLORES = { red: "#FF0000", rojo: "#FF0000", blue: "#0000FF", azul: "#0000FF", green: "#00B050", verde: "#00B050", black: "#000000", negro: "#000000",
    white: "#FFFFFF", blanco: "#FFFFFF", yellow: "#FFFF00", amarillo: "#FFFF00", magenta: "#FF00FF", cyan: "#00FFFF" };
  // los formatos numerados de Excel que no traen su código en el archivo
  const NUMERADOS = { 0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?", 13: "# ??/??", 14: "dd/mm/yyyy",
    15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "dd/mm/yyyy h:mm", 37: "#,##0;-#,##0",
    38: "#,##0;[Red]-#,##0", 39: "#,##0.00;-#,##0.00", 40: "#,##0.00;[Red]-#,##0.00", 41: "#,##0", 42: "\\$ #,##0", 43: "#,##0.00", 44: "\\$ #,##0.00", 45: "mm:ss", 46: "[h]:mm:ss",
    47: "mm:ss.0", 48: "##0.0E+0", 49: "@" };

  function fijo(x, d) {            // redondeo como Excel (1,005 con dos decimales es 1,01)
    x = Math.abs(x);
    if (x >= 1e21) return BigInt(Math.round(x)).toString() + (d ? "." + "0".repeat(d) : "");
    const y = Number(parseFloat(x.toPrecision(15)) + "e" + d);
    return Number.isFinite(y) ? Number(Math.round(y) + "e-" + d).toFixed(d) : x.toFixed(d);
  }
  const miles = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  function general(x) {
    if (x === 0) return "0";
    const a = Math.abs(x);
    let s;
    if (a >= 1e11 || a < 1e-9) { const [m, e] = x.toExponential(5).split("e"); s = String(parseFloat(m)) + "E" + e[0] + e.slice(1).padStart(2, "0"); if (a >= 1e11 && a < 1e15 && Number.isInteger(x)) s = String(x); }
    else s = String(parseFloat(x.toPrecision(11)));
    if (/e/.test(s)) s = parseFloat(x.toPrecision(11)).toFixed(12).replace(/0+$/, "");
    return s.replace(".", ",");
  }

  const CACHE = new Map();
  function secciones(cod) {
    let r = CACHE.get(cod);
    if (r) return r;
    r = [""];
    for (let i = 0; i < cod.length; i++) {
      const ch = cod[i];
      if (ch === '"') { const j = cod.indexOf('"', i + 1); const f = j < 0 ? cod.length : j; r[r.length - 1] += cod.slice(i, f + 1); i = f; }
      else if (ch === "\\") { r[r.length - 1] += cod.slice(i, i + 2); i++; }
      else if (ch === ";") r.push("");
      else r[r.length - 1] += ch;
    }
    r = r.map(partir);
    CACHE.set(cod, r);
    return r;
  }
  /** Una sección en piezas: {lit}, {num}, {fecha}, {txt}… y su color o condición. */
  function partir(s) {
    const o = { ps: [], color: null, cond: null, fecha: false };
    let i = 0;
    const lit = (t) => { const u = o.ps[o.ps.length - 1]; if (u && u.lit != null) u.lit += t; else o.ps.push({ lit: t }); };
    if (/^\s*general\s*$/i.test(s)) { o.ps.push({ gen: true }); return o; }
    while (i < s.length) {
      const r = s.slice(i), ch = r[0];
      let m;
      if (ch === '"') { const j = r.indexOf('"', 1), f = j < 0 ? r.length : j; lit(r.slice(1, f)); i += f + 1; continue; }
      if (ch === "\\") { lit(r[1] || ""); i += 2; continue; }
      if (ch === "_") { lit(" "); i += 2; continue; }
      if (ch === "*") { i += 2; continue; }
      if ((m = /^\[\$([^\]-]*)(?:-[^\]]*)?\]/.exec(r))) { lit(m[1]); i += m[0].length; continue; }
      if ((m = /^\[(h+|m+|s+)\]/i.exec(r))) { o.ps.push({ acum: m[1][0].toLowerCase(), n: m[1].length }); o.fecha = true; i += m[0].length; continue; }
      if ((m = /^\[(<=|>=|<>|<|>|=)\s*(-?[\d.]+)\]/.exec(r))) { o.cond = [m[1], parseFloat(m[2])]; i += m[0].length; continue; }
      if ((m = /^\[([^\]]*)\]/.exec(r))) { const c = COLORES[m[1].toLowerCase()]; if (c) o.color = c; i += m[0].length; continue; }
      if ((m = /^general/i.exec(r))) { o.ps.push({ gen: true }); i += 7; continue; }
      if ((m = /^(am\/pm|a\/p)/i.exec(r))) { o.ps.push({ ampm: true }); o.fecha = true; i += m[0].length; continue; }
      if ((m = /^(y+|a{2,}|m+|d+|h+|s+(?:\.0+)?)/i.exec(r))) { const k = m[0][0].toLowerCase(); o.ps.push({ fe: k === "a" ? "y" : k, n: m[0].replace(/\.0+/, "").length, dec: (/\.(0+)/.exec(m[0]) || ["", ""])[1].length }); o.fecha = true; i += m[0].length; continue; }
      if (ch === "@") { o.ps.push({ txt: true }); i++; continue; }
      if ((m = /^[#0?][#0?,]*(?:\.[#0?]*,*)?|^\.[#0?]+/.exec(r))) {
        let e = null, c = m[0]; i += c.length;
        const me = /^E([+-])(0+)/i.exec(s.slice(i)); if (me) { e = { mas: me[1] === "+", n: me[2].length }; i += me[0].length; }
        const fr = !e && /^\s*\/\s*([?#\d]+)/.exec(s.slice(i)); if (fr) { i += fr[0].length; if (o.ps.length > 1 && /^ *$/.test(o.ps[o.ps.length - 1].lit || "x") && o.ps[o.ps.length - 2].num) o.ps.splice(-2); o.ps.push({ frac: true, den: fr[1] }); continue; }
        const comas = /,+$/.exec(c.split(".")[0]) || /,+$/.exec(c); const div = comas ? comas[0].length : 0;
        if (div) c = c.replace(/,+(?=\.|$)/, "");
        const [ent, dec] = c.split(".");
        o.ps.push({ num: true, miles: ent.includes(","), ent: ent.replace(/,/g, ""), dec: dec || "", punto: c.includes("."), div, e });
        continue;
      }
      if (ch === "%") { o.pct = (o.pct || 0) + 1; }
      lit(ch); i++;
    }
    if (o.fecha) {                 // la m después de una hora o antes de los segundos son minutos
      const f = o.ps.filter((p) => p.fe || p.acum || p.ampm);
      f.forEach((p, k) => { if (p.fe === "m" && p.n < 3 && ((k && (f[k - 1].fe === "h" || f[k - 1].acum === "h")) || (f[k + 1] && f[k + 1].fe === "s"))) p.fe = "min"; });
      o.doce = o.ps.some((p) => p.ampm);
    }
    return o;
  }
  function numero(p, x) {
    for (let k = 0; k < p.div; k++) x /= 1000;
    x = Math.abs(x);
    let exp = "";
    if (p.e) {
      let e = x === 0 ? 0 : Math.floor(Math.log10(x));
      const paso = Math.max(1, p.ent.length); if (paso > 1) e = Math.floor(e / paso) * paso;
      let m = x / Math.pow(10, e);
      if (paso === 1 && parseFloat(fijo(m, p.dec.length)) >= 10) { m /= 10; e++; }
      x = m; exp = "E" + (e < 0 ? "-" : p.e.mas ? "+" : "") + String(Math.abs(e)).padStart(p.e.n, "0");
    }
    let [ent, dec] = fijo(x, p.dec.length).split(".");
    dec = dec || "";
    for (let k = p.dec.length - 1; k >= 0 && dec[k] === "0" && p.dec[k] !== "0"; k--) dec = dec.slice(0, k) + (p.dec[k] === "?" ? "\u2007" : "");
    const minimo = (p.ent.match(/0/g) || []).length ? p.ent.length - p.ent.indexOf("0") : 0;
    if (ent === "0" && !minimo) ent = "";
    ent = ent.padStart(minimo, "0");
    if (p.miles) ent = miles(ent);
    return ent + (dec || (p.punto && p.dec.includes("0")) ? "," + dec : "") + exp;
  }
  function fraccion(p, x) {
    x = Math.abs(x);
    let ent = Math.floor(x), r = x - ent, mejor = [0, 1], err = r;
    const max = /^\d+$/.test(p.den) ? 0 : Math.pow(10, p.den.length) - 1;
    if (!max) { mejor = [Math.round(r * +p.den), +p.den]; } else for (let d = 1; d <= max; d++) { const n = Math.round(r * d), e = Math.abs(r - n / d); if (e < err - 1e-12) { err = e; mejor = [n, d]; } }
    if (mejor[0] === mejor[1]) { ent++; mejor[0] = 0; }
    return mejor[0] ? (ent ? ent + " " : "") + mejor[0] + "/" + mejor[1] : String(ent);
  }
  function fecha(sec, x, d1904) {
    const dec = Math.max(0, ...sec.ps.map((p) => p.dec || 0)), paso = 86400 * Math.pow(10, dec);
    let dia = Math.floor(x), seg = Math.round((x - dia) * paso) / Math.pow(10, dec);
    if (seg >= 86400) { seg = 0; dia++; }
    const d = new Date(Date.UTC(1899, 11, 30) + (dia + (d1904 ? 1462 : 0) + (!d1904 && dia < 60 ? 1 : 0)) * 86400000);
    const h = Math.floor(seg / 3600), mi = Math.floor(seg / 60) % 60, s = seg % 60, z = (n, k) => String(n).padStart(k, "0");
    return sec.ps.map((p) => {
      if (p.lit != null) return p.lit;
      if (p.ampm) return h < 12 ? "a. m." : "p. m.";
      if (p.acum) { const t = dia * 86400 + seg; return z(Math.floor(p.acum === "h" ? t / 3600 : p.acum === "m" ? t / 60 : t), p.n); }
      const hh = sec.doce ? h % 12 || 12 : h;
      switch (p.fe) {
        case "y": return p.n <= 2 ? z(d.getUTCFullYear() % 100, 2) : String(d.getUTCFullYear());
        case "m": { const m = d.getUTCMonth(); return p.n === 1 ? String(m + 1) : p.n === 2 ? z(m + 1, 2) : p.n === 3 ? MESES[m].slice(0, 3) : p.n === 5 ? MESES[m][0] : MESES[m]; }
        case "d": return p.n === 1 ? String(d.getUTCDate()) : p.n === 2 ? z(d.getUTCDate(), 2) : p.n === 3 ? DIAS[d.getUTCDay()].slice(0, 3) : DIAS[d.getUTCDay()];
        case "h": return z(hh, Math.min(p.n, 2)); case "min": return z(mi, Math.min(p.n, 2));
        case "s": return p.dec ? s.toFixed(p.dec).replace(".", ",").padStart(p.n + 1 + p.dec, "0") : z(Math.floor(s), Math.min(p.n, 2));
      }
      return "";
    }).join("");
  }
  /** {t: el texto, color: el que pida el formato, o null} */
  function formatear(v, cod, op) {
    if (v == null) return { t: "", color: null };
    if (v && v.err) return { t: ERR[v.err] || v.err, color: null };
    if (typeof v === "boolean") return { t: v ? "VERDADERO" : "FALSO", color: null };
    if (!cod || cod === "General") return { t: typeof v === "number" ? general(v) : String(v), color: null };
    const ss = secciones(cod);
    if (typeof v === "string") {
      const s = ss.length > 3 ? ss[3] : ss.find((x) => x.ps.some((p) => p.txt));
      return s ? { t: s.ps.map((p) => (p.lit != null ? p.lit : p.txt ? v : "")).join(""), color: s.color } : { t: v, color: null };
    }
    let s, signo = v < 0;
    if (ss.some((x) => x.cond)) {
      const cumple = (c) => ({ "<": v < c[1], ">": v > c[1], "<=": v <= c[1], ">=": v >= c[1], "=": v === c[1], "<>": v !== c[1] })[c[0]];
      s = ss.find((x) => (x.cond ? cumple(x.cond) : true)) || ss[ss.length - 1];
    } else if (ss.length > 1 && v < 0 && (ss[1].ps.length || ss.length > 2)) { s = ss[1]; signo = false; }
    else if (ss.length > 2 && v === 0) s = ss[2];
    else s = ss[0];
    if (s.fecha) return v < 0 ? { t: "########", color: s.color } : { t: fecha(s, v, op && op.d1904), color: s.color };
    if (s.ps.length === 1 && s.ps[0].txt) return { t: general(v), color: s.color };
    const x = s.pct ? v * Math.pow(100, s.pct) : v;
    let t = s.ps.map((p) => (p.lit != null ? p.lit : p.gen ? general(Math.abs(x)) : p.num ? numero(p, x) : p.frac ? fraccion(p, x) : p.txt ? general(Math.abs(x)) : "")).join("");
    if (signo && /[1-9]/.test(t)) t = "-" + t;
    return { t, color: s.color };
  }
  const esFecha = (cod) => !!cod && cod !== "General" && secciones(cod)[0].fecha;
  /** El código que se escribe en TEXTO(): «#.##0,00» o «dd/mm/aaaa» → como lo guarda Excel. */
  function codigoDeUsuario(c) {
    c = c.replace(/a{2,4}/gi, (m) => "y".repeat(m.length));
    if (/,0|,#|\.#{2}0|\.0{3}(?!0)/.test(c) && !/#,##0|0\.0{1,2}(?!0)/.test(c)) c = c.replace(/[.,]/g, (x) => (x === "." ? "," : "."));
    return c;
  }

  /* ── leer lo que se escribe ──────────────────────────────────────────── */
  const serie = (y, m, d) => { const x = new Date(Date.UTC(2000, 0, 1)); x.setUTCFullYear(y, m - 1, d); if (x.getUTCDate() !== d || x.getUTCMonth() !== m - 1) return null; const s = Math.round((x.getTime() - Date.UTC(1899, 11, 30)) / 86400000); return s <= 60 ? s - 1 : s; };
  function leerDecimal(s) {
    let m;
    if (/^\d{1,3}(\.\d{3})+(,\d*)?$/.test(s)) return { v: parseFloat(s.replace(/\./g, "").replace(",", ".")), miles: true };
    if (/^\d{1,3}(,\d{3})+\.\d*$/.test(s)) return { v: parseFloat(s.replace(/,/g, "")), miles: true };
    if ((m = /^(?:\d+[.,]?\d*|[.,]\d+)(?:[eE][+-]?\d+)?$/.exec(s))) return { v: parseFloat(s.replace(",", ".")), miles: false, exp: /e/i.test(s) };
    return null;
  }
  const decimales = (s) => { const m = /[.,](\d+)$/.exec(s); return m ? m[1].length : 0; };
  /** {v, nf?}: el valor y, si lo escrito lo pide, el formato. */
  function interpretar(texto) {
    const crudo = String(texto), t = crudo.trim();
    if (t === "") return { v: crudo === "" ? null : crudo };
    if (crudo[0] === "'") return { v: crudo.slice(1), texto: true };
    const U = t.toUpperCase();
    if (U === "VERDADERO" || U === "TRUE") return { v: true };
    if (U === "FALSO" || U === "FALSE") return { v: false };
    for (const k of Object.keys(ERR)) if (U === k || U === ERR[k]) return { v: { err: k } };
    let m, s = t, signo = 1;
    if (/^[-+(\d$.,€U]/i.test(t)) {
      if ((m = /^\((.+)\)$/.exec(s))) { s = m[1].trim(); signo = -1; }
      if (/^[-+]/.test(s)) { if (s[0] === "-") signo = -signo; s = s.slice(1).trim(); }
      let plata = null;
      if ((m = /^(US\$|U\$S|USD|\$|€)\s*/i.exec(s))) { plata = m[1].toUpperCase(); s = s.slice(m[0].length); if (/^-/.test(s)) { signo = -signo; s = s.slice(1).trim(); } }
      let pct = false;
      if ((m = /\s*%$/.exec(s))) { pct = true; s = s.slice(0, m.index); }
      const n = leerDecimal(s);
      if (n && !(plata && pct)) {
        const d = decimales(n.miles ? s.replace(/\.(?=\d{3}(\D|$))/g, "") : s), v = signo * n.v;
        if (pct) return { v: parseFloat((v / 100).toPrecision(15)), nf: d ? "0." + "0".repeat(d) + "%" : "0%" };
        const cola = d ? ".00" : "";
        if (plata) return { v, nf: (plata === "$" ? "\\$ " : plata === "€" ? "\\€ " : '"US$ "') + "#,##0" + cola };
        if (n.exp) return { v, nf: "0.00E+00" };
        return n.miles ? { v, nf: "#,##0" + cola } : { v };
      }
    }
    const hora = (h) => { const q = /^(\d{1,3}):(\d{2})(?::(\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?$/i.exec(h); if (!q || +q[2] > 59 || +(q[3] || 0) > 59) return null; let H = +q[1]; if (q[4]) { if (H < 1 || H > 12) return null; H = H % 12 + (/^p/i.test(q[4]) ? 12 : 0); } return { v: (H * 3600 + +q[2] * 60 + +(q[3] || 0)) / 86400, nf: H > 23 ? "[h]:mm:ss" : (q[3] ? "h:mm:ss" : "h:mm") + (q[4] ? " AM/PM" : "") }; };
    const h = hora(t);
    if (h) return h;
    const anio = (a) => (a == null ? new Date().getFullYear() : a.length <= 2 ? +a + (+a < 30 ? 2000 : 1900) : +a);
    const con = (y, mes, d, nf, cola) => { const x = y >= 1900 && y <= 9999 ? serie(y, mes, d) : null; if (x == null) return null; if (!cola) return { v: x, nf }; const q = hora(cola.trim()); return q && q.v < 1 ? { v: x + q.v, nf: "dd/mm/yyyy h:mm" } : null; };
    let r = null;
    if ((m = /^(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{4}|\d{2}))?(\s+\d.*)?$/.exec(t))) r = con(anio(m[3]), +m[2], +m[1], m[3] ? "dd/mm/yyyy" : "d-mmm", m[4]);
    else if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d.*))?$/.exec(t))) r = con(+m[1], +m[2], +m[3], "dd/mm/yyyy", m[4]);
    else if ((m = /^(\d{1,2})(?:[\s-]|\s+de\s+)+([a-záéíóú]{3,10})\.?(?:(?:[\s-]|\s+de\s+)+(\d{4}|\d{2}))?$/i.exec(t))) { const k = MESES.findIndex((x) => x === m[2].toLowerCase() || x.slice(0, 3) === m[2].toLowerCase() || (m[2].toLowerCase() === "setiembre" && x === "septiembre")); if (k >= 0) r = con(anio(m[3]), k + 1, +m[1], m[3] ? "d-mmm-yy" : "d-mmm"); }
    return r || { v: crudo };
  }
  /** Como aparece un valor al editar la celda (completo, sin redondear). */
  function paraEditar(v, cod, op) {
    if (v == null) return "";
    if (typeof v === "string") { const r = interpretar(v); return typeof r.v === "string" && r.v === v && v[0] !== "=" ? v : "'" + v; }
    if (typeof v === "number") {
      if (esFecha(cod) && v >= 0) { const e = Math.floor(v), resto = v - e; return resto < 1e-9 ? formatear(v, "dd/mm/yyyy", op).t : formatear(v, (e ? "dd/mm/yyyy " : "") + "hh:mm:ss", op).t; }
      if (/%/.test(cod || "")) return String(parseFloat((v * 100).toPrecision(15))).replace(".", ",") + "%";
      return String(v).replace(".", ",").replace("e", "E");
    }
    return formatear(v).t;
  }

  const M = { formatear, interpretar, paraEditar, esFecha, codigoDeUsuario, NUMERADOS, general };
  if (typeof module !== "undefined" && module.exports) module.exports = M;
  global.LOWPlanillaFormato = M;
})(typeof window !== "undefined" ? window : globalThis);
