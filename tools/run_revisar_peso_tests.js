/* REVISAR EL PESO: que calle ante lo bien hecho y pregunte ante lo raro.
 * Los movimientos buenos salen de peso.js; esto NO reemplaza probar con dibujos
 * hechos por una persona. Uso: node tools/run_revisar_peso_tests.js [casos] [semilla] */
const fs = require("fs"), path = require("path");
global.window = global;
for (const f of ["peso", "revisar-peso"]) eval(fs.readFileSync(path.join(__dirname, "..", "ui", "animation", f + ".js"), "utf8"));
const { trayectoria, COSAS } = LOW.animation.peso, { revisar } = LOW.animation.revisarPeso;
const N = Number(process.argv[2]) || 3000;
let ok = 0, mal = 0, semilla = Number(process.argv[3]) || 7;
const check = (que, si, detalle = "") => { if (si) ok++; else { mal++; console.log("FALLA:", que, detalle); } };
const azar = (a = 0, b = 1) => { semilla = (semilla * 48271) % 2147483647; return a + (b - a) * semilla / 2147483647; };
const mano = (ps, px) => ps.map((p) => ({ cuadro: p.cuadro, x: Math.round(p.x + azar(-px, px)), y: Math.round(p.y + azar(-px, px)) }));
const tipos = (r) => r.avisos.map((a) => a.tipo).join(",");

// ── CONTROL NEGATIVO: lo bien hecho no recibe ningún aviso
const falsos = {}; let casos = 0, opinados = 0;
for (let i = 0; i < N; i++) {
  const cosa = Object.keys(COSAS)[i % 8], cada = 1 + Math.floor(azar(0, 3)), fps = azar() < .8 ? 24 : 12, escala = azar(60, 500), px = azar(0, 3);
  const alto = azar(.3, 3), t = trayectoria(cosa, { fps, cada, escala, cuadros: fps * 3, desde: { x: 0, y: 0 }, piso: (alto + COSAS[cosa].radio) * escala,
    velocidad: { x: azar(-3, 3), y: azar(-5, 2) }, viento: { x: azar(-4, 4) } });
  const toques = [];
  const puntos = mano(t, px).map((p, j) => { if (!t[j].contacto) return p; toques.push(p.cuadro); return { ...p, y: Math.round(alto * escala) }; });   // el contacto se dibuja EN el piso
  // hasta que deja de botar: apoyado ya no hay aire que revisar
  const fin = t.findIndex((p, j) => j && p.vy === 0 && t[j - 1].vy === 0), corte = fin < 0 ? puntos.length : fin;
  const r = revisar(puntos.slice(0, corte), { fps, contactos: toques, cosa });
  casos++; opinados += r.tramos.length;
  for (const a of r.avisos) (falsos[a.tipo + " " + cosa] ??= []).push(i);
}
check(`cero avisos en ${casos} movimientos bien hechos`, !Object.keys(falsos).length, JSON.stringify(Object.fromEntries(Object.entries(falsos).map(([k, v]) => [k, v.length]))));
check("y no es por callarse siempre", opinados > casos, opinados + " tramos medidos");

// ── LO RARO, dibujado a mano con 2 px de temblor, a unos y a doses
const arma = (y, { n = 25, cada = 1, x = 6 } = {}) => { const ps = []; for (let c = 0; c < n; c += cada) ps.push({ cuadro: c + 1, x: c * x, y: y(c / (n - 1)) }); return ps; };
const raro = (nombre, tipo, y, op = {}) => { for (const cada of [1, 2]) { let si = 0; for (let i = 0; i < 100; i++) { const ps = mano(arma(y, { ...op, cada }), 2); if (tipos(revisar(ps, { contactos: op.contactos || [ps[ps.length - 1].cuadro] })) === tipo) si++; } check(`${nombre}, cada ${cada}`, si >= 95, si + " de 100"); } };
raro("cae siempre a la misma velocidad", "parejo", (t) => 600 * t);
raro("frena antes del piso", "frena", (t) => 300 * (1 - Math.cos(Math.PI * t)));
raro("sube rápido y baja flotando", "mitades", (t) => (t < .28 ? 500 * ((t - .28) / .28) ** 2 : 500 * ((t - .28) / .72) ** 2));
raro("un dibujo corrido", "salto", (t) => 600 * t * t + (Math.abs(t - .5) < .01 ? 70 : 0));
for (const cada of [1, 2]) {
  const ps = mano(arma((t) => (t <= .5 ? 400 * (t / .5) ** 2 : 400 - 700 * (1 - ((t - .75) / .25) ** 2)), { n: 49, cada }), 2);
  check("rebota más alto de lo que cayó, cada " + cada, tipos(revisar(ps, { contactos: [25] })) === "rebote", tipos(revisar(ps, { contactos: [25] })));
}

// ── LO QUE NO ES UN ERROR, o no se puede saber
const cae = (n, cada) => arma((t) => 600 * t, { n, cada });
check("un globo a velocidad pareja está bien", !revisar(cae(25), { contactos: [25], cosa: "globo" }).avisos.length);
check("pocos dibujos: dice que no sabe", (() => { const r = revisar(cae(9, 2), { contactos: [9] }); return !r.avisos.length && r.callados.length === 1; })());
check("sin contacto marcado: pide marcarlo", (() => { const r = revisar(cae(25)); return !r.avisos.length && /toca el piso/.test(r.callados[0].motivo); })());
check("tirada contra el piso puede rebotar alto", !revisar(mano(arma((t) => (t <= .3 ? 900 * t + 500 * t * t : 315 - 1500 * (t - .3) + 1500 * (t - .3) ** 2), { n: 41 }), 1), { contactos: [13] }).avisos.some((a) => a.tipo === "rebote"));
check("casi quieto en el aire no es caer parejo", !revisar(mano(arma(() => 300), 2), { contactos: [25] }).avisos.length);
const caida = trayectoria("bocha", { escala: 200, cuadros: 20 }), d = revisar(caida, { contactos: [20] });
check("la escala es un dato", Math.abs(d.tramos[0].pixelesPorMetro - 200) < 5 && !d.avisos.length, JSON.stringify(d.tramos));
const crudo = JSON.stringify(caida); revisar(caida, { contactos: [20] });
check("no toca lo que recibe", JSON.stringify(caida) === crudo);
check("entradas rotas no rompen nada", [null, [], [{}], [{ cuadro: 1, x: NaN, y: 2 }], [{ cuadro: 1, x: 1, y: 1 }, { cuadro: 1, x: 2, y: 2 }]].every((p) => revisar(p, { contactos: [1], fps: "x" }).avisos.length === 0));

console.log(`REVISAR EL PESO: ${ok + mal} pruebas, ${ok} bien, ${mal} fallan · ${opinados} tramos buenos medidos`);
process.exit(mal ? 1 : 0);
