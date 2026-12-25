/* LAS FÓRMULAS Y LOS FORMATOS DE LA PLANILLA (ui/planilla/formulas.js, formato.js), sin navegador.
   Uso: node tools/check_planilla_formulas.js */
const P = require("../ui/planilla/formulas.js"), Fo = require("../ui/planilla/formato.js");
let mal = 0, n = 0;
const ok = (c, m, d) => { n++; if (!c) { mal++; console.log("FALLA " + m + (d !== undefined ? " :: " + JSON.stringify(d) : "")); } };
/** Un libro desde {Hoja: {A1: "=…" | valor}} (las fórmulas, como se escriben en castellano). */
function libro(hojas, nombres) {
  const ns = Object.keys(hojas), hs = ns.map((k) => { const m = new Map(); for (const [r, v] of Object.entries(hojas[k])) { const c = P.leerCelda(r); m.set(c.f * 16384 + c.c, typeof v === "string" && v[0] === "=" ? { f: P.deUsuario(v.slice(1)) } : v && v.f ? v : { v }); } return m; });
  let maxF = 0, maxC = 0; for (const h of hs) for (const k of h.keys()) { maxF = Math.max(maxF, Math.floor(k / 16384)); maxC = Math.max(maxC, k % 16384); }
  const L = new P.Libro({ hojas: ns, celda: (h, f, c) => hs[h].get(f * 16384 + c), nombres: new Map(Object.entries(nombres || {})), maxF, maxC });
  L.ver = (r, h) => { const c = P.leerCelda(r); const v = L.valor(h || 0, c.f, c.c); return P.esFallo(v) ? v.err : v; };
  return L;
}
const D = { A1: 10, A2: 20, A3: 30, A4: "hola", A5: true, B1: "pera", B2: "uva", B3: "pera", B4: "Kiwi", C1: 1.5, C2: -2, C3: 0, D1: 46016, E1: "ñandú" };
const calc = (f, extra) => libro({ Hoja1: { ...D, Z99: "=" + f }, "Otra hoja": { A1: 7, A2: 8 } }, extra).ver("Z99");
const casos = [
  ["1+2*3", 7], ["(1+2)*3", 9], ["2^3^2", 64], ["-2^2", 4], ["10%", 0.1], ["200*10%", 20], ["1,5+1", 2.5], ["0,1+0,2-0,3", 0], ["7/0", "#DIV/0!"],
  ['"a"&1&"b"', "a1b"], ['"A"="a"', true], ["1<2", true], ['"b">"a"', true], ['1<"a"', true], ["A1+A4", "#VALUE!"], ["A1&A9", "10"], ["A9=0", true], ['A9=""', true],
  ["SUMA(A1:A5)", 60], ["SUMA(A1:A3;1,5)", 61.5], ["SUM(A1:A3,1.5)", 61.5], ["suma(a1;a2)", 30], ["PROMEDIO(A1:A5)", 20], ["CONTAR(A1:A9)", 3], ["CONTARA(A1:A9)", 5],
  ["CONTAR.BLANCO(A1:A9)", 4], ["MIN(A1:A3)", 10], ["MAX(A1:C3)", 30], ["PRODUCTO(A1:A2)", 200], ["REDONDEAR(1,005;2)", 1.01], ["REDONDEAR(-2,5;0)", -3], ["REDONDEAR(1234;-2)", 1200],
  ["REDONDEAR.MAS(1,01;0)", 2], ["REDONDEAR.MENOS(-1,9;0)", -1], ["ENTERO(-1,5)", -2], ["TRUNCAR(-1,5)", -1], ["RESIDUO(-1;3)", 2], ["RESIDUO(5;0)", "#DIV/0!"], ["RAIZ(-1)", "#NUM!"],
  ["MULTIPLO.SUPERIOR(7;5)", 10], ["MULTIPLO.INFERIOR(7;5)", 5], ["SI(A1>5;\"sí\";\"no\")", "sí"], ["SI(A1>50;1)", false], ["SI(1=1;;2)", 0], ["IF(A1>5,1,2)", 1], ["SI(Y(A1>5;A2>5);1;0)", 1], ["O(A1>50;A2>5)", true],
  ["NO(VERDADERO)", false], ["SI.ERROR(1/0;\"-\")", "-"], ["SI.ERROR(5;0)", 5], ["SI.ND(BUSCARV(\"x\";B1:C3;2;0);\"no está\")", "no está"], ["SI.CONJUNTO(A1>50;1;A1>5;2)", 2], ["CAMBIAR(2;1;\"a\";2;\"b\";\"c\")", "b"],
  ['SUMAR.SI(B1:B3;"pera";A1:A3)', 40], ['SUMAR.SI(A1:A3;">10")', 50], ['SUMAR.SI.CONJUNTO(A1:A3;B1:B3;"p*";A1:A3;">=30")', 30], ['CONTAR.SI(B1:B4;"?iwi")', 1], ['CONTAR.SI(A1:A9;"")', 4], ['CONTAR.SI(B1:B4;"<>pera")', 2],
  ['PROMEDIO.SI(B1:B3;"pera";A1:A3)', 20], ['CONTAR.SI.CONJUNTO(B1:B3;"pera";A1:A3;">10")', 1], ['MAX.SI.CONJUNTO(A1:A3;B1:B3;"pera")', 30],
  ["SUMAPRODUCTO(A1:A3;C1:C3)", -25], ['SUMAPRODUCTO((B1:B3="pera")*(A1:A3))', 40], ['SUMAPRODUCTO(--(A1:A3>10))', 2], ["SUBTOTALES(9;A1:A3)", 60],
  ['BUSCARV("uva";B1:C3;2;FALSO)', -2], ['BUSCARV("zzz";B1:C3;2;0)', "#N/A"], ["BUSCARV(25;A1:C3;3)", -2], ["BUSCARV(5;A1:C3;3)", "#N/A"], ["INDICE(A1:C3;2;3)", -2], ['INDICE(A1:A3;COINCIDIR("uva";B1:B3;0))', 20],
  ["COINCIDIR(25;A1:A3;1)", 2], ['BUSCARX("uva";B1:B3;A1:A3)', 20], ['BUSCARX("no";B1:B3;A1:A3;"nada")', "nada"], ["SUMA(INDICE(A1:C3;0;1))", 60], ["ELEGIR(2;\"a\";\"b\")", "b"],
  ["FILA(A7)", 7], ["COLUMNA(C1)", 3], ["FILAS(A1:A3)", 3], ["SUMA(DESREF(A1;1;0;2;1))", 50], ['INDIRECTO("A"&2)', 20], ["DIRECCION(2;3)", "$C$2"], ["'Otra hoja'!A1+1", 8], ["SUMA('Otra hoja'!A:A)", 15], ["NoHay!A1", "#REF!"],
  ['CONCATENAR("a";1,5)', "a1,5"], ['UNIRCADENAS("-";VERDADERO;"a";"";"b")', "a-b"], ['IZQUIERDA("hola";2)', "ho"], ['DERECHA("hola";2)', "la"], ['EXTRAE("hola";2;2)', "ol"], ['LARGO("año")', 3], ['MAYUSC("ñandú")', "ÑANDÚ"],
  ['NOMPROPIO("juan pérez")', "Juan Pérez"], ['ESPACIOS("  a   b ")', "a b"], ['SUSTITUIR("a-b-c";"-";"+")', "a+b+c"], ['SUSTITUIR("a-b-c";"-";"+";2)', "a-b+c"], ['ENCONTRAR("b";"abc")', 2], ['HALLAR("B";"abc")', 2], ['HALLAR("z";"abc")', "#VALUE!"],
  ['TEXTO(1234,5;"#.##0,00")', "1.234,50"], ['TEXTO(D1;"dd/mm/aaaa")', "25/12/2025"], ['VALOR("1.234,5")', 1234.5], ['REPETIR("ab";2)', "abab"],
  ["FECHA(2026;12;25)", 46381], ["AÑO(D1)", 2025], ["MES(D1)", 12], ["DIA(D1)", 25], ["DIASEM(D1;2)", 4], ["FECHA.MES(FECHA(2026;1;31);1)", 46081], ["FIN.MES(D1;0)", 46022], ['SIFECHA(FECHA(2020;1;15);FECHA(2026;1;14);"Y")', 5],
  ["DIAS.LAB(FECHA(2026;12;21);FECHA(2026;12;27))", 5], ["DIA.LAB(FECHA(2026;12;25);1)", 46384], ["FECHA(2026;14;1)", 46419], ["ISO.NUM.DE.SEMANA(FECHA(2027;1;1))", 53],
  ["ESBLANCO(A9)", true], ["ESNUMERO(A4)", false], ["ESERROR(1/0)", true], ["ESTEXTO(A4)", true], ["MEDIANA(A1:A3)", 20], ["K.ESIMO.MAYOR(A1:A3;2)", 20], ["JERARQUIA(20;A1:A3)", 2],
  ["{1;2;3}", 1], ["SUMA({1\\2;3\\4})", 10], ["NOEXISTE(1)", "#NAME?"], ["nombre_raro", "#NAME?"], ["total*2", 120], ["DESVEST(A1:A3)", 10],
];
for (const [f, e] of casos) { let r; try { r = calc(f, { total: "SUM(Hoja1!$A$1:$A$3)" }); } catch (x) { r = "EXPLOTA " + x.message; } ok(typeof e === "number" && typeof r === "number" ? Math.abs(r - e) < 1e-9 : r === e, f + " tenía que dar " + JSON.stringify(e), r); }
ok(Math.abs(calc("PAGO(0,01;12;-1000)") - 88.8487886783) < 1e-6, "PAGO", calc("PAGO(0,01;12;-1000)"));
ok(Math.abs(calc("TASA(12;-88,8487886783;1000)") - 0.01) < 1e-8, "TASA"); ok(P.faltan.length === 0, "funciones con nombre pero sin hacer", P.faltan);

// ida y vuelta del idioma
for (const [es, en] of [["SI(A1>1,5;SUMA($B$2:C3);\"a;b\")", 'IF(A1>1.5,SUM($B$2:C3),"a;b")'], ["BUSCARX(1;A:A;B:B)", "_xlfn.XLOOKUP(1,A:A,B:B)"], ["'Mi hoja'!A1+VERDADERO", "'Mi hoja'!A1+TRUE"], ["DIA.LAB(A1;2)", "WORKDAY(A1,2)"], ["{1\\2;3}", "{1,2;3}"]]) {
  ok(P.deUsuario(es) === en, "al archivo: " + es, P.deUsuario(es)); ok(P.aUsuario(en) === es, "a la pantalla: " + en, P.aUsuario(en));
}
ok(P.revisar("SUM(A1") && P.revisar("1+") && !P.revisar("SUM(A1)"), "una fórmula mal escrita se detecta");
ok(P.aUsuario("Tabla1[Col]+1") === "Tabla1[Col]+1", "lo que no se entiende se muestra tal cual");
// mover
ok(P.desplazar("A1+$B$2+C$3", 1, 1) === "B2+$B$2+D$3", "copiar mueve lo relativo", P.desplazar("A1+$B$2+C$3", 1, 1)); ok(P.desplazar("A1", -1, 0) === "#REF!", "salirse da #REF!");
const c = (f, ...x) => P.correr(f, "Hoja1", "Hoja1", ...x);
ok(c("SUM(A1:A5)+A3", "f", 2, 2) === "SUM(A1:A7)+A5", "insertar filas", c("SUM(A1:A5)+A3", "f", 2, 2)); ok(c("SUM(A1:A5)+A3", "f", 2, -1) === "SUM(A1:A4)+#REF!", "quitar filas", c("SUM(A1:A5)+A3", "f", 2, -1));
ok(c("$C$1+Otra!C1", "c", 0, 1) === "$D$1+Otra!C1", "otra hoja no se corre"); ok(c("SUM(A:C)", "c", 1, -1) === "SUM(A:B)", "columnas enteras"); ok(c("SUM(A3:A5)", "f", 0, -4) === "SUM(A1:A1)", "se recorta", c("SUM(A3:A5)", "f", 0, -4));
ok(P.renombrar("Vieja!A1+B1", "vieja", "La nueva") === "'La nueva'!A1+B1", "renombrar la hoja"); ok(P.seguir("A1+B9", "H", "H", { f1: 0, c1: 0, f2: 0, c2: 0 }, "H", 4, 1) === "B5+B9", "cortar y pegar");
// ciclos, cadenas largas, lo que no se sabe calcular
let L = libro({ H: { A1: "=B1+1", B1: "=A1+1", C1: "=C1" } }); ok(L.ver("A1") === "#CICLO!" && L.ver("C1") === "#CICLO!", "ciclos", [L.ver("A1"), L.ver("C1")]);
const lar = { A1: 1 }, inv = {}; for (let k = 2; k <= 20000; k++) lar["A" + k] = "=A" + (k - 1) + "+1"; for (let k = 1; k < 20000; k++) inv["A" + k] = "=A" + (k + 1) + "+1"; inv.A20000 = 1;
let t = Date.now(); ok(libro({ H: lar }).ver("A20000") === 20000 && libro({ H: inv }).ver("A1") === 20000, "cadena de 20.000 celdas"); ok(Date.now() - t < 4000, "la cadena tarda", Date.now() - t);
L = libro({ H: { A1: { f: "Tabla1[Col]", cache: 42 }, B1: "=A1*2", C1: { f: "CUBEVALUE(1)", cache: "#N/A" } } }); ok(L.ver("B1") === 84 && L.ver("C1") === "#N/A" && L.noSoportadas.size === 2, "lo que no se calcula conserva su resultado", [L.ver("B1"), L.ver("C1")]);
// formatos
for (const [v, f, e] of [[1234.5, "#,##0.00", "1.234,50"], [0.256, "0.0%", "25,6%"], [-5, "#,##0;[Red]-#,##0", "-5"], [0, '0;-0;"nada"', "nada"], [46381, "dd/mm/yyyy", "25/12/2026"], [46381, "d-mmm-yy", "25-dic-26"], [46381, 'dddd d "de" mmmm', "viernes 25 de diciembre"],
  [0.5, "h:mm", "12:00"], [0.75, "h:mm AM/PM", "6:00 p. m."], [1.5, "[h]:mm", "36:00"], [46381.52, "dd/mm/yyyy hh:mm", "25/12/2026 12:28"], [12345678, "0.00E+00", "1,23E+07"], [1234567, "#,##0.0,,", "1,2"], [1.5, "# ?/?", "1 1/2"], [7, "000", "007"], [1.005, "0.00", "1,01"],
  [0.1 + 0.2, "General", "0,3"], [1e20, "General", "1E+20"], [123456789012, "General", "123456789012"], [0.00001, "General", "0,00001"], ["hola", '"→ "@', "→ hola"], [1234.5, '_-"$"\\ * #,##0.00_-', " $ 1.234,50 "], [5, "+#,##0;-#,##0;0", "+5"], [-0.001, "0.00", "0,00"], [3, "0.##", "3"], [1234, "[$$-2C0A] #,##0", "$ 1.234"], [0, "#,##0", "0"]])
  ok(Fo.formatear(v, f).t === e, "formato " + f + " de " + v + " → " + e, Fo.formatear(v, f).t);
ok(Fo.formatear(-5, "0;[Red]-0").color === "#FF0000", "el rojo del formato");
// lo que se escribe
for (const [s, v, nf] of [["12", 12], ["1.234", 1234, "#,##0"], ["1.234,56", 1234.56, "#,##0.00"], ["1,5", 1.5], ["1.5", 1.5], ["-3", -3], ["12,5%", 0.125, "0.0%"], ["$ 1.500", 1500, "\\$ #,##0"], ["25/12/2026", 46381, "dd/mm/yyyy"], ["2026-12-25", 46381, "dd/mm/yyyy"], ["31/2/2026", "31/2/2026"],
  ["10:30", 0.4375, "h:mm"], ["verdadero", true], ["'007", "007"], ["hola", "hola"], ["1-2-3-4", "1-2-3-4"], ["25 de diciembre de 2026", 46381, "d-mmm-yy"], ["A-12", "A-12"], ["(5)", -5], ["1e3", 1000, "0.00E+00"], ["", null], ["UTP", "UTP"]])
  { const r = Fo.interpretar(s); ok(r.v === v && r.nf === nf, "se escribe " + JSON.stringify(s), r); }
for (const [v, cod] of [[46381, "dd/mm/yyyy"], [46381.5, "dd/mm/yyyy hh:mm"], [0.125, "0.0%"], [1234.5678, "0"], ["007", ""], ["=no es fórmula", ""], ["25/12", ""]]) { const r = Fo.interpretar(Fo.paraEditar(v, cod)); ok(typeof v === "number" ? Math.abs(r.v - v) < 1e-9 : r.v === v, "editar y aceptar sin cambiar deja lo mismo: " + v, [Fo.paraEditar(v, cod), r]); }
console.log(mal ? `${mal} de ${n} fallas` : `OK planilla_formulas (${n} pruebas)`);
process.exit(mal ? 1 : 0);
