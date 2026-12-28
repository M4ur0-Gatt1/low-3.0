// Prueba del libro de la planilla (ui/planilla/libro.js): editar, insertar y
// quitar filas, ordenar, filtrar, unir, copiar, rellenar, hojas y deshacer.
// Uso: node tools/check_planilla_libro.js
"use strict";
const { Planilla, Aviso } = require("../ui/planilla/libro.js"), P = require("../ui/planilla/formulas.js");
let n = 0, mal = 0;
const es = (a, b, q) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) { mal++; console.log("MAL", q, "→", JSON.stringify(a), "esperaba", JSON.stringify(b)); } };
const falla = (fn, q) => { n++; try { fn(); mal++; console.log("MAL (tenía que avisar)", q); } catch (e) { if (!(e instanceof Aviso)) { mal++; console.log("MAL", q, e.stack); } } };
const libro = (filas, mas) => { const L = new Planilla(); L.cambiar("x", () => filas.forEach((r, f) => r.forEach((t, c) => { if (t !== "" && t != null) L.poner(f, c, String(t)); }))); if (mas) mas(L); return L; };
const R = P.leerRango, v = (L, ref, h) => { const c = P.leerCelda(ref); const x = L.valor(c.f, c.c, h); return P.esFallo(x) ? x.err : x; };
const f = (L, ref, h) => { const c = P.leerCelda(ref); return L.paraEditar(c.f, c.c, h); }, t = (L, ref) => { const c = P.leerCelda(ref); return L.texto(c.f, c.c).t; };
const col = (L, c, a, b) => { const o = []; for (let q = a; q <= b; q++) o.push(v(L, c + q)); return o; };

// ── escribir
let L = libro([["Material", "Cant", "Precio", "Total"], ["Cable", "10", "$ 1.500,50", "=B2*C2"], ["Ficha", "4", "200", "=B3*C3"], ["Total", "", "", "=SUMA(D2:D3)"]]);
es(v(L, "D2"), 15005, "B2*C2"); es(v(L, "D4"), 15805, "suma"); es(f(L, "D4"), "=SUMA(D2:D3)", "se edita en castellano");
es(L.celda(3, 3).f, "SUM(D2:D3)", "se guarda en inglés");
L.poner(1, 1, "20"); es(v(L, "D4"), 30810, "recalcula"); L.deshacer(); es(v(L, "D4"), 15805, "deshacer"); L.rehacer(); es(v(L, "D4"), 30810, "rehacer"); L.deshacer();
falla(() => L.poner(5, 5, "=SUMA(A1:"), "fórmula mal escrita");
L.poner(6, 0, "25/12/2026"); es(t(L, "A7"), "25/12/2026", "fecha"); L.poner(6, 1, "=A7+7"); es(t(L, "B7"), "01/01/2027", "fecha + 7 hereda el formato");
L.poner(7, 0, "=1/0"); es(v(L, "A8"), "#DIV/0!", "división por cero"); L.poner(7, 1, "50%"); es(v(L, "B8"), 0.5, "porcentaje"); L.poner(7, 1, "8"); es(v(L, "B8"), 0.08, "8 en una celda de porcentaje");
L.poner(8, 0, "=A9"); es(v(L, "A9"), "#CICLO!", "circular");

// ── insertar y quitar
L = libro([["a", "1"], ["b", "2"], ["c", "3"], ["", "=SUMA(B1:B3)"], ["", "=B3"]]);
L.estructura("f", 1, 2); es(f(L, "B6"), "=SUMA(B1:B5)", "insertar filas agranda la suma"); es(f(L, "B7"), "=B5", "y corre las otras"); es(v(L, "B6"), 6, "da lo mismo");
es(L.hoja.ops, [["f", 1, 2]], "anota lo insertado");
L.estructura("f", 4, -1); es(f(L, "B5"), "=SUMA(B1:B4)", "quitar achica"); es(v(L, "B6"), "#REF!", "lo que apuntaba a lo quitado");
L.deshacer(); es(v(L, "B7"), 3, "deshacer quitar"); es(L.hoja.ops.length, 1, "y su anotación");
L.estructura("c", 0, 1); es(f(L, "C6"), "=SUMA(C1:C5)", "insertar columna");

// ── ordenar y filtrar
L = libro([["Nombre", "Edad", "Doble"], ["Zoe", "30", "=B2*2"], ["Ana", "25", "=B3*2"], ["", "", ""], ["Ñato", "9", "=B5*2"]]);
L.cambiar("x", () => { L.poner(3, 0, "Beto"); L.poner(3, 1, "40"); L.poner(3, 2, "=B4*2"); });
es(L.region(2, 1), R("A1:C5"), "región"); es(L.tieneEncabezado(R("A1:C5")), true, "encabezado");
L.ordenar(R("A2:C5"), [{ c: 0 }]); es(col(L, "A", 2, 5), ["Ana", "Beto", "Ñato", "Zoe"], "por nombre"); es(col(L, "C", 2, 5), [50, 80, 18, 60], "las fórmulas acompañan");
L.ordenar(R("A2:C5"), [{ c: 1, desc: true }]); es(col(L, "B", 2, 5), [40, 30, 25, 9], "de mayor a menor");
L.alternarFiltro(R("A1")); es(L.hoja.filtros[0].r, R("A1:C5"), "filtro toma la región");
L.poner(6, 1, "=SUBTOTALES(9;B2:B5)"); es(v(L, "B7"), 104, "subtotal");
L.filtrar(0, 1, ["40", "9"]); es([2, 3, 4, 5].map((q) => !!(L.hoja.filas.get(q - 1) || {}).o), [false, true, true, false], "esconde"); es(v(L, "B7"), 49, "subtotal de lo que se ve");
es(L.valoresFiltro(0, 1).map((x) => [x.t, x.si]), [["9", true], ["25", false], ["30", false], ["40", true]], "la lista del filtro");
es(L.resumen([R("B2:B5")]).suma, 49, "la barra suma lo que se ve"); es(L.copiar(R("A1:A5")).texto, [["Nombre"], ["Beto"], ["Ñato"]], "copia lo que se ve");
L.alternarFiltro(R("A1")); es(L.hoja.filas.size, 0, "sacar el filtro muestra todo");

// ── unir, copiar y pegar, rellenar
L = libro([["1", "2"], ["3", "=A1+$B$1"]]);
let c = L.copiar(R("B2")); L.pegar(c, R("C3:C4")); es([f(L, "C3"), f(L, "C4")], ["=B2+$B$1", "=B3+$B$1"], "pegar corre y repite");
L.pegar(c, R("E1"), "valores"); es(f(L, "E1"), "3", "pegar valores");
c = L.copiar(R("A1"), true); L.pegar(c, R("D9")); es([v(L, "A1"), f(L, "B2")], [null, "=D9+$B$1"], "cortar: las fórmulas siguen a la celda");
L = libro([["1", "Lunes", "Plano 1", "01/01/2026", "=A1*2"], ["3", "", "", "01/02/2026", ""]]);
L.rellenar(R("A1:A2"), R("A1:A5")); es(col(L, "A", 1, 5), [1, 3, 5, 7, 9], "serie"); L.rellenar(R("B1"), R("B1:B3")); es(col(L, "B", 1, 3), ["Lunes", "Martes", "Miércoles"], "días");
L.rellenar(R("C1"), R("C1:C3")); es(col(L, "C", 1, 3), ["Plano 1", "Plano 2", "Plano 3"], "texto con número"); L.rellenar(R("D1:D2"), R("D1:D4")); es([t(L, "D3"), t(L, "D4")], ["01/03/2026", "01/04/2026"], "meses");
L.rellenar(R("E1"), R("E1:E3")); es(col(L, "E", 1, 3), [2, 6, 10], "fórmulas");
L.unir(R("G1:H2")); es(L.union(1, 7), R("G1:H2"), "unir"); es(L.conUniones(R("H2:I2")), R("G1:I2"), "la selección abarca la unión"); falla(() => L.ordenar(R("G1:H3"), [{ c: 6 }]), "ordenar con uniones");
L.pegarTexto([["1,5", "=A1+1"], ["hola"]], R("J1")); es([v(L, "J1"), v(L, "K1"), v(L, "J2")], [1.5, 2, "hola"], "pegar de afuera");

// ── formato
L = libro([["5"]]); L.conEstilo([R("A1:B2")], () => ({ b: true })); es([L.estilo(1, 1).b, L.valor(1, 1)], [true, null], "negrita en vacías");
L.conEstilo([R("A1")], () => ({ nf: "0.00%" })); es(t(L, "A1"), "500,00%", "porcentaje"); L.conEstilo([{ f1: 0, c1: 3, f2: P.MAXF - 1, c2: 3 }], () => ({ fondo: "#FF0000" })); es([L.estilo(900, 3).fondo, L.hoja.celdas.size], ["#FF0000", 4], "columna entera sin llenar celdas");
L.borrar([R("A1")]); es([L.valor(0, 0), L.estilo(0, 0).b], [null, true], "borrar deja el formato");

// ── hojas
L = libro([["7"]]); L.agregarHoja(); es(L.hojas.map((h) => h.nombre), ["Hoja1", "Hoja2"], "agregar"); L.poner(0, 0, "=Hoja1!A1*2"); es(v(L, "A1"), 14, "otra hoja");
L.renombrarHoja(0, "Mis datos"); es(f(L, "A1"), "='Mis datos'!A1*2", "renombrar cambia las fórmulas"); falla(() => L.renombrarHoja(1, "mis DATOS"), "nombre repetido"); falla(() => L.renombrarHoja(1, "a/b"), "nombre con barra");
L.moverHoja(0, 1); es([L.hojas[0].nombre, L.activa, v(L, "A1")], ["Hoja2", 0, 14], "mover"); L.duplicarHoja(0); es([L.hojas[1].nombre, v(L, "A1", 1)], ["Hoja2 (2)", 14], "duplicar");
L.quitarHoja(2); es(v(L, "A1", 0), "#REF!", "quitar la hoja que se usaba"); L.deshacer(); es(v(L, "A1", 0), 14, "deshacer");
L.quitarHoja(1); L.quitarHoja(1); falla(() => L.quitarHoja(0), "la última");

// ── buscar, reemplazar, CSV, ida y vuelta
L = libro([["cable utp", "ficha"], ["Cable 2", "=\"cable\"&1"]]); es(L.buscar("cable").n, 3, "buscar"); es(L.reemplazar("cable", "caño"), 3, "reemplazar"); es([v(L, "A2"), v(L, "B2")], ["caño 2", "caño1"], "reemplazado");
L = new Planilla({ hojas: [{ nombre: "x", celdas: [["007", 0], ["1.234,5", 1], ["12345678901234567", 2], ["=1+1", 3], ["31/12/2025", 4]].map(([q, k]) => ({ r: 0, c: k, t: q })) }], estilos: [{}] });
es([v(L, "A1"), v(L, "B1"), v(L, "C1"), v(L, "D1"), t(L, "E1")], ["007", 1234.5, "12345678901234567", "=1+1", "31/12/2025"], "de un CSV");
L = libro([["a", "=2*3"], ["b", "=1/0"]]); L.unir(R("C1:D1")); const j = L.aJSON(), M = new Planilla(JSON.parse(JSON.stringify(j))); es(M.aJSON(), j, "ida y vuelta del JSON");
console.log(mal ? `MAL: ${mal} de ${n}` : `OK planilla_libro (${n} pruebas)`); process.exit(mal ? 1 : 0);
