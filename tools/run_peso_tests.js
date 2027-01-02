/* PESO Y AIRE contra física conocida, no contra números sacados del propio código.
 * Uso: node tools/run_peso_tests.js */
const fs = require("fs"), path = require("path");
global.window = global;
eval(fs.readFileSync(path.join(__dirname, "..", "ui", "animation", "peso.js"), "utf8"));
const { trayectoria, velocidadLimite, escalaDe, COSAS, GRAVEDAD: g } = LOW.animation.peso;
let ok = 0, mal = 0;
const check = (que, si, detalle = "") => { if (si) ok++; else { mal++; console.log("FALLA:", que, detalle); } };
const cerca = (que, a, b, tol) => check(que, Math.abs(a - b) <= tol, a + " y tenía que dar " + b);
const ult = (t) => t[t.length - 1];

// ── vacío: ½·g·t², y pesa lo mismo una bocha que una pluma
const vacio = (c) => ult(trayectoria(c, { escala: 100, cuadros: 25, aire: 0 }));
cerca("un segundo de caída en el vacío", vacio("bocha").y, 100 * g / 2, .5);
cerca("en el vacío la pluma cae igual que la bocha", vacio("pluma").y, vacio("bocha").y, 1e-6);
// el espaciado de manual: distancias 1, 3, 5, 7
const e = trayectoria("bocha", { escala: 1000, cuadros: 5, aire: 0 }), pasos = [1, 2, 3, 4].map((i) => e[i].y - e[i - 1].y);
[3, 5, 7].forEach((r, i) => cerca("la caída se espacia 1, 3, 5, 7", pasos[i + 1] / pasos[0], r, .01));

// ── con aire: la fórmula exacta de la caída con resistencia, y = (V²/a)·ln cosh(a·t/V)
for (const c of ["tenis", "playa", "globo", "papel", "pluma"]) {
  const V = velocidadLimite(c), k = COSAS[c], vol = 4 / 3 * Math.PI * k.radio ** 3;
  const a = g * (k.masa - 1.2 * vol) / (k.masa + .6 * vol);
  cerca("caída con aire: " + c, ult(trayectoria(c, { escala: 1, cuadros: 49 })).y, V * V / a * Math.log(Math.cosh(a * 2 / V)), .01);
  cerca("llega a su velocidad límite: " + c, ult(trayectoria(c, { escala: 1, cuadros: 24 * 60 })).vy, V, V * .001);
}
// órdenes de magnitud conocidos: tenis y básquet, unos 20 m/s; un globo, menos de 1
for (const [c, min, max] of [["tenis", 18, 27], ["basquet", 18, 24], ["bocha", 60, 95], ["playa", 3, 6], ["globo", 1, 1.7], ["pluma", .5, 2]])
  check("velocidad límite creíble: " + c, velocidadLimite(c) >= min && velocidadLimite(c) <= max, String(velocidadLimite(c)));
check("un globo de helio sube", velocidadLimite({ masa: .005, radio: .14 }) < 0);

// ── rebote: sin aire vuelve a e² de la altura; nunca más alto; al final, quieto
const b = trayectoria({ masa: 1, radio: .1, rebote: .8, roce: 0 }, { escala: 1000, aire: 0, piso: 2100, fps: 240, cuadros: 1200 });
const i1 = b.findIndex((p) => p.contacto), i2 = b.findIndex((p, i) => i > i1 && p.contacto);
cerca("cae 2 m y vuelve a 1,28 m", 2000 - Math.min(...b.slice(i1, i2).map((p) => p.y)), 1280, 3);
for (const c of Object.keys(COSAS)) {
  const t = trayectoria(c, { escala: 200, piso: 400, cuadros: 24 * 20, velocidad: { x: 1 } });
  check("no atraviesa el piso: " + c, t.every((p) => p.y <= 400 - COSAS[c].radio * 200 + 1e-6));
  check("termina apoyado: " + c, Math.abs(ult(t).y - (400 - COSAS[c].radio * 200)) < 1e-6 && ult(t).vy === 0, JSON.stringify(ult(t)));
}

// ── viento: corre a la pelota de playa, no a la bocha; nada va más rápido que él
const deriva = (c) => ult(trayectoria(c, { escala: 1, cuadros: 25, viento: { x: 5 } })).x;
check("el viento lleva a la de playa y no a la bocha", deriva("playa") > 20 * deriva("bocha"), deriva("playa") + " " + deriva("bocha"));
for (const x of [5, 40, 200]) {
  const t = trayectoria("pluma", { escala: 1, cuadros: 240, viento: { x } });
  check("con viento de " + x + " la pluma no lo pasa ni tiembla", t.every((p, i) => p.vx <= x + 1e-6 && (!i || p.vx >= t[i - 1].vx - 1e-6)), Math.max(...t.map((p) => p.vx)));
}

// ── en el piso: patina hasta agarrar y después rueda; no se clava
const tiro = (c, op) => trayectoria(c, { escala: 200, piso: 400, aire: 0, velocidad: { x: 2 }, cuadros: 24 * 6, ...op });
const alApoyarse = (t) => t.find((p, i) => i && p.vy === 0 && t[i - 1].vy === 0) || ult(t);
const gira = (extra) => ({ masa: 1, radio: .1, rebote: .7, roce: .6, rodadura: 0, ...extra });
cerca("hueca: conserva 3/5 al empezar a rodar", ult(tiro(gira())).vx, 2 * 3 / 5, 1e-6);
cerca("maciza: conserva 5/7", ult(tiro(gira({ maciza: true }))).vx, 2 * 5 / 7, 1e-6);
cerca("sin agarre no pierde nada", ult(tiro(gira({ roce: 0 }))).vx, 2, 1e-9);
for (const c of ["basquet", "tenis"]) { const u = alApoyarse(tiro(c, { aire: 1 })).vx; check("deja de botar y sigue rodando: " + c, u > .85 && u <= 1.2, String(u)); }
// rodando en el vacío frena parejo: distancia = v²·(1 + giro) / (2·rodadura·g)
const rueda = tiro(gira({ rodadura: .05 }), { desde: { x: 0, y: 400 }, velocidad: { x: 2 }, cuadros: 24 * 20 });
check("rodando se termina deteniendo", ult(rueda).vx === 0);
const lisa = tiro(gira({ rodadura: .05, roce: 5 }), { desde: { x: 0, y: 400 }, cuadros: 24 * 20 });
cerca("frena rodando la distancia que corresponde", ult(lisa).x / 200, 1.2 ** 2 * (5 / 3) / (2 * .05 * g), .03);
// lo que no rueda se arrastra: v²/(2·roce·g)
cerca("la piedra se arrastra lo que corresponde", ult(tiro("piedra", { desde: { x: 0, y: 400 } })).x / 200, 4 / (2 * .6 * g), .01);
// ── viento sobre lo que está apoyado
const soplado = (c, viento) => ult(trayectoria(c, { escala: 200, piso: 400, desde: { x: 0, y: 400 }, viento, cuadros: 73 }));
for (const c of ["playa", "globo", "papel"]) { const p = soplado(c, { x: 10 }); check("el viento se lleva rodando: " + c, p.x > 400 && p.vx < 10, JSON.stringify(p)); }
for (const c of ["bocha", "piedra"]) check("una brisa no mueve lo pesado: " + c, soplado(c, { x: 5 }).x === 0, String(soplado(c, { x: 5 }).x));
// a 10 m/s la bocha sí rueda, apenas: empuje menos rodadura, sobre masa más giro
const b0 = COSAS.bocha, empuje = .6 * b0.cd * Math.PI * b0.radio ** 2 * 100;
cerca("10 m/s corren la bocha lo que da la cuenta", soplado("bocha", { x: 10 }).x / 200, (empuje - b0.rodadura * b0.masa * g) / (b0.masa * 1.4) * 9 / 2, .01);
check("un viento desde abajo levanta el globo y no la bocha", soplado("globo", { y: -5 }).y < 300 && soplado("bocha", { y: -5 }).vy === 0);
// ── contactos: quieto no golpea; cada golpe trae su instante y su lugar, en el piso
for (const c of Object.keys(COSAS)) check("arrancar apoyado no es un golpe: " + c, trayectoria(c, { escala: 200, piso: 400, desde: { x: 0, y: 400 }, cuadros: 48 }).every((p) => !p.contacto && !p.toques.length));
const golpes = tiro(gira({ radio: .1 }), { piso: 100 * 2 + 20 }).flatMap((p) => p.toques);
cerca("el primer golpe, en su instante exacto", golpes[0].cuadro, 1 + 24 * Math.sqrt(2 / g), .01);
cerca("y con su fuerza", golpes[0].golpe, Math.sqrt(2 * g), .01);
check("los golpes están en el piso y en orden", golpes.every((q, i) => Math.abs(q.y - 200) < 1e-9 && (!i || q.cuadro > golpes[i - 1].cuadro)));
check("a doses no se pierde ningún golpe", tiro("tenis", { cada: 2 }).flatMap((p) => p.toques).length === tiro("tenis").flatMap((p) => p.toques).length);

// Salto más corto que un paso del integrador: al despegar no hay impulso
// del piso. En el vacío el contacto ocurre a 2u/g y llega con velocidad u.
for (const fps of [12, 24, 60, 120]) {
  const u = .002, op = { escala: 100, piso: 10, aire: 0, fps, cuadros: 2, velocidad: { x: 1, y: -u } };
  const fin = ult(trayectoria(gira({ roce: 0 }), op)), toque = fin.toques[0];
  check("un solo contacto tras despegar a " + fps, fin.toques.length === 1);
  cerca("cuadro del contacto al volver a " + fps, toque?.cuadro, 1 + fps * 2 * u / g, 1e-7);
  cerca("velocidad hacia el piso a " + fps, toque?.golpe, u, 1e-8);
  cerca("sin roce conserva el impulso lateral a " + fps, fin.vx, 1, 1e-10);
}

// ── el resultado no depende de los fps, y a doses es la misma caída
const a24 = trayectoria("tenis", { cuadros: 25, piso: 300 }), a60 = trayectoria("tenis", { cuadros: 61, piso: 300, fps: 60 });
cerca("24 y 60 fps dan la misma caída", ult(a24).y, ult(a60).y, .3);
// 12 y 24 fps, cuadro contra cuadro, con aire, viento y botes
for (const c of ["tenis", "playa", "pluma"]) {
  const op = { escala: 200, piso: 500, velocidad: { x: 2, y: -2 }, viento: { x: 3 } };
  const a12 = trayectoria(c, { ...op, fps: 12, cuadros: 37 }), b24 = trayectoria(c, { ...op, fps: 24, cuadros: 73 });
  const peor = Math.max(...a12.map((p, i) => Math.hypot(p.x - b24[i * 2].x, p.y - b24[i * 2].y)));
  check("12 y 24 fps dan el mismo movimiento: " + c, peor < .5, peor + " px");
}
const dos = trayectoria("tenis", { cuadros: 25, piso: 300, cada: 2 });
check("a doses: un dibujo cada dos cuadros, en los mismos lugares", dos.length === 13 && dos.every((p) => Math.abs(p.y - a24[p.cuadro - 1].y) < 1e-9));
check("a doses no se pierde ningún contacto", dos.filter((p) => p.contacto).length > 0 && a24.filter((p) => p.contacto).every((p) => dos.some((q) => q.contacto && (q.cuadro === p.cuadro || q.cuadro === p.cuadro + 1))));

// ── escala: el gigante cae más lento en relación a su tamaño
const cuadrosEnCaer = (metros) => { const s = escalaDe(400, metros); return trayectoria("bocha", { escala: s, piso: 400 + .108 * s, cuadros: 400 }).findIndex((p) => p.contacto); };
check("lo mismo dibujado, si es un gigante tarda más en caer", cuadrosEnCaer(17) > 2.5 * cuadrosEnCaer(1.7), cuadrosEnCaer(17) + " " + cuadrosEnCaer(1.7));
check("valores rotos no dan NaN", trayectoria("tenis", { escala: "x", fps: null, cuadros: "3", viento: { x: "a" }, desde: null }).every((p) => [p.x, p.y, p.vx, p.vy].every(Number.isFinite)));

console.log(`PESO Y AIRE: ${ok + mal} pruebas, ${ok} bien, ${mal} fallan`);
console.log("velocidad límite (m/s): " + Object.keys(COSAS).map((c) => c + " " + velocidadLimite(c).toFixed(1)).join(" · "));
process.exit(mal ? 1 : 0);
