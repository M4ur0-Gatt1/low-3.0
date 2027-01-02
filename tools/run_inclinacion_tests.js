/* LA INCLINACIÓN DEL LÁPIZ: el motor y lo que se conserva del trazo.
 * Uso: node tools/run_inclinacion_tests.js */
const fs = require("fs"), path = require("path");
global.window = global;
for (const f of ["brush-engine-pro", "inclinacion"]) eval(fs.readFileSync(path.join(__dirname, "..", "ui", "drawing", f + ".js"), "utf8"));
const { brushEngine: M, inclinacion: I } = LOW.drawing;
let ok = 0, mal = 0;
const check = (que, si, detalle = "") => { if (si) ok++; else { mal++; console.log("FALLA:", que, detalle); } };
const cerca = (a, b, t) => Math.abs(a - b) <= t;

// ── hacia dónde y cuánto
let l = M.lapiz(0, 0); check("parado son 0 grados", l.grados === 0);
l = M.lapiz(50, 0); check("50 a la derecha", cerca(l.grados, 50, .01) && cerca(l.azimut, 0, .01), JSON.stringify(l));
l = M.lapiz(0, -40); check("40 hacia arriba", cerca(l.grados, 40, .01) && cerca(l.azimut, -90, .01));
l = M.lapiz(60, 60); check("60 y 60 son 67,8, no 85", cerca(l.grados, 67.79, .02) && cerca(l.azimut, 45, .01), JSON.stringify(l));

// ── el lápiz acostado
const lapiz = { id: "p", engine: "raster", size: 10, pressureSize: 0, opacity: .9, flow: .2, spacing: .1, tiltWide: 1, tiltOpacity: .5, tiltGrain: 1, tiltStart: 30 };
const linea = (dx, dy, tx, ty, n = 60) => Array.from({ length: n }, (_, i) => ({ x: i * dx, y: i * dy, pressure: 1, tiltX: tx, tiltY: ty, time: i * 8 }));
const sello = (ps, b = lapiz) => { const d = M.buildRasterDabs(ps, b); return d[d.length >> 1]; };
const parado = sello(linea(3, 0, 0, 0)), normal = sello(linea(3, 0, 20, 0)), costado = sello(linea(3, 0, 0, 65));
check("parado: marca redonda del tamaño del pincel", cerca(parado.width, 10, .01) && cerca(parado.height, 10, .01));
check("sosteniéndolo normal (20 grados) no se ensancha", cerca(normal.width, 10, .01) && normal.grano === 0);
check("de costado: muy larga y poco ancha", costado.width > 70 && costado.height < 20, costado.width + "x" + costado.height);
check("apunta hacia donde se acuesta", cerca(costado.angle, 90, .1), costado.angle);
check("de costado asoma el grano", costado.grano > .9);
let antes = 10; for (let g = 0; g <= 80; g += 2) { const w = sello(linea(3, 0, 0, g)).width; check("se ensancha de a poco, sin saltos (" + g + ")", w >= antes - 1e-9 && w - antes < 9, w + " después de " + antes); antes = w; }

// ── tinta pareja: el mismo tono cruzado que a lo largo, y más claro que parado
const tono = (ps) => { const b = M.normalizeBrush(lapiz), d = M.buildRasterDabs(ps, lapiz), c = d[d.length >> 1]; let libre = 1;
  for (const s of d) { const a = -s.angle * Math.PI / 180, x = c.x - s.x, y = c.y - s.y, u = x * Math.cos(a) - y * Math.sin(a), v = x * Math.sin(a) + y * Math.cos(a);
    if ((u / (s.width / 2)) ** 2 + (v / (s.height / 2)) ** 2 < 1) libre *= 1 - s.opacity; } void b; return 1 - libre; };
const tp = tono(linea(3, 0, 0, 0, 200)), tc = tono(linea(3, 0, 0, 65, 200)), tl = tono(linea(3, 0, 65, 0, 200));
check("de costado, el mismo gris en las dos direcciones", Math.abs(tc - tl) < .06, tc.toFixed(2) + " y " + tl.toFixed(2));
check("de costado es más claro que parado", tc < tp - .1, tc.toFixed(2) + " contra " + tp.toFixed(2));

// ── la plumilla que gira con el lápiz
const pluma = { id: "n", size: 20, pressureSize: 0, roundness: .15, penAngle: true };
const grosor = (ps) => { const o = M.buildVectorOutline(ps, pluma), i = o.left.length >> 1; return Math.hypot(o.left[i].x - o.right[i].x, o.left[i].y - o.right[i].y); };
check("cruzada es gruesa", cerca(grosor(linea(3, 0, 0, 40)), 20, .6), grosor(linea(3, 0, 0, 40)));
check("a lo largo es fina", cerca(grosor(linea(3, 0, 40, 0)), 3, .6), grosor(linea(3, 0, 40, 0)));

// ── los pinceles que no miran el lápiz no cambian ni un sello
const viejo = { id: "v", engine: "raster", size: 12, tiltSize: .4, scatter: .3, sizeJitter: .3, seed: 5, roundness: .6 };
const firma = M.buildRasterDabs(linea(3, 2, 30, 40), viejo).map((d) => [d.x, d.y, d.width, d.height, d.angle, d.opacity].map((v) => v.toFixed(6)).join()).join("|");
const crudo = M.dynamics({ x: 0, y: 0, pressure: 1, tiltX: 30, tiltY: 40 }, M.normalizeBrush(viejo));
check("un pincel de antes ensancha como antes", cerca(crudo.width, 12 * (1 + .4 * (50 / 90) * .65), 1e-9));
check("un pincel de antes no mira hacia dónde se acuesta", firma === M.buildRasterDabs(linea(3, 2, 40, 30), viejo).map((d) => [d.x, d.y, d.width, d.height, d.angle, d.opacity].map((v) => v.toFixed(6)).join()).join("|"));

// ── la entrada: sin temblor, sin saltos al cruzar 0, desde el primer punto
const pista = (tx, ty) => ({ pts: [[0, 0, 1, tx, ty, 0, 0]] });
let t = pista(0, 0); I.filtrar(t, { tiltX: 0, tiltY: 0, timeStamp: 0 }); const r = I.filtrar(t, { tiltX: 40, tiltY: 10, timeStamp: 5 });
check("el apoyo sin inclinación toma la primera que llega", r[0] === 40 && t.pts[0][3] === 40 && t.pts[0][4] === 10);
t = pista(40, 0); let min = 99, max = 0; for (let i = 0; i < 200; i++) { const [x] = I.filtrar(t, { tiltX: 40 + (i % 2 ? 3 : -3), tiltY: 0, timeStamp: i * 5 }); if (i > 40) { min = Math.min(min, x); max = Math.max(max, x); } }
check("un temblor de 6 grados queda en menos de 1", max - min < 1, max - min);
t = pista(40, 0); let u; for (let i = 0; i <= 20; i++) u = I.filtrar(t, { tiltX: 0, tiltY: 40, timeStamp: i * 8 });
check("sigue a la mano en menos de 0,2 s", cerca(u[1], 40, 1) && Math.abs(u[0]) < 1, u);

// ── nada se pierde al soltar
const dosPuntas = (p) => [p[0], p[p.length - 1]];
const recta = Array.from({ length: 101 }, (_, i) => [i * 5, 0, .2 + .7 * Math.sin(i / 100 * Math.PI), 0, i * .6, 0, i * 5]);
const q = I.simplificar(recta, 1, dosPuntas), en = (x, c) => { const j = q.findIndex((p) => p[0] >= x), a = q[Math.max(0, j - 1)], b = q[j], k = b[0] === a[0] ? 0 : (x - a[0]) / (b[0] - a[0]); return a[c] + (b[c] - a[c]) * k; };
check("una recta conserva la presión del medio", recta.every((p) => Math.abs(en(p[0], 2) - p[2]) < .036), q.length + " puntos");
check("y la inclinación", recta.every((p) => Math.abs(en(p[0], 4) - p[4]) < 4.01));
check("sin guardar puntos de más", q.length < 25, q.length);
check("con la mano pareja, quedan sólo los de la forma", I.simplificar(recta.map((p) => [p[0], p[1], .5, 0, 0, 0, p[6]]), 1, dosPuntas).length === 2);
const temblor = recta.map((p, i) => [p[0], i % 2 ? 2 : -2, ...p.slice(2)]); temblor[0][1] = temblor[100][1] = 0;
check("los puntos agregados no traen de vuelta el temblor", I.simplificar(temblor, 1, dosPuntas).every((p) => Math.abs(p[1]) < 1e-9));

console.log(`INCLINACIÓN: ${ok + mal} pruebas, ${ok} bien, ${mal} fallan · tono parado ${tp.toFixed(2)}, de costado ${tc.toFixed(2)}`);
process.exit(mal ? 1 : 0);
