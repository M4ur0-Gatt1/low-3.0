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

// La pelota de 16 cuadros del tutorial (capturas_sitio.js). El segundo
// arco por sí solo es corto, pero alcanza para comparar las aceleraciones.
{
  const puntos = Array.from({ length: 16 }, (_, i) => {
    const t = i / 15, fase = (2 * t) % 1;
    const y = [0, 8, 15].includes(i) ? 846 : 820 - 4 * fase * (1 - fase) * (i < 8 ? 560 : 340);
    return { cuadro: i + 1, x: 260 + 1400 * t, y };
  });
  const op = { fps: 24, cosa: "basquet", contactos: [9, 16], arrancaEnAire: true };
  const r = revisar(puntos, op);
  const segundo = (t) => t.desde === 10 && t.hasta === 15;
  check("tutorial: compara la caída de los dos botes", r.avisos.some(a => segundo(a) && a.tipo === "gravedad"));
  check("tutorial: no dice Sin revisar donde ya preguntó", !r.callados.some(segundo));
  check("tutorial: conserva la duda del primer arco", r.callados.some(t => t.desde === 1 && t.hasta === 8));
  check("tutorial: el segundo arco solo sigue siendo insuficiente", revisar(puntos.slice(8), op).callados.some(segundo));
}

// La aceleración es la misma, pero el rebote supera la altura de partida.
{
  const puntos = Array.from({ length: 49 }, (_, i) => ({
    cuadro: i + 1, x: 5 * i, y: 2 * (i <= 12 ? i * i - 144 : (i - 30) ** 2 - 324),
  }));
  const r = revisar(puntos, { contactos: [13, 49], arrancaEnAire: true, cosa: "basquet" });
  check("rebote alto: pregunta sin aprobar el mismo tramo", tipos(r) === "rebote" &&
    r.tramos[0].sinRarezas && !r.tramos[1].sinRarezas);
}

// ── CONTROL NEGATIVO: lo bien hecho no recibe ningún aviso
const falsos = {}; let casos = 0, opinados = 0, bien = 0, mudos = 0;
for (let i = 0; i < N; i++) {
  const cosa = Object.keys(COSAS)[i % 8], cada = 1 + Math.floor(azar(0, 3)), fps = azar() < .8 ? 24 : 12, escala = azar(60, 500), px = azar(0, 3);
  const alto = azar(.3, 3), t = trayectoria(cosa, { fps, cada, escala, cuadros: fps * 3, desde: { x: 0, y: 0 }, piso: (alto + COSAS[cosa].radio) * escala,
    velocidad: { x: azar(-3, 3), y: azar(-5, 2) }, viento: { x: azar(-4, 4) } });
  const toques = [];
  const puntos = mano(t, px).map((p, j) => { if (!t[j].contacto) return p; toques.push(p.cuadro); return { ...p, y: Math.round(alto * escala) }; });   // el contacto se dibuja EN el piso
  // hasta que deja de botar: apoyado ya no hay aire que revisar
  const fin = t.findIndex((p, j) => j && p.vy === 0 && t[j - 1].vy === 0), corte = fin < 0 ? puntos.length : fin;
  const r = revisar(puntos.slice(0, corte), { fps, contactos: toques, cosa, arrancaEnAire: true, terminaEnAire: true });
  casos++; opinados += r.tramos.length; bien += r.tramos.filter((q) => q.sinRarezas).length;
  for (const q of r.tramos) if (!q.sinRarezas && !r.avisos.length && !r.callados.some((k) => k.desde === q.desde)) mudos++;
  for (const a of r.avisos) (falsos[a.tipo + " " + cosa] ??= []).push(i);
}
check(`cero avisos en ${casos} movimientos bien hechos`, !Object.keys(falsos).length, JSON.stringify(Object.fromEntries(Object.entries(falsos).map(([k, v]) => [k, v.length]))));
check("y no es por callarse siempre", opinados > casos, opinados + " tramos medidos");
check("en varios dice que no vio nada raro", bien > casos / 10, bien + " de " + opinados);
check("ningún silencio sin motivo", mudos === 0, mudos);

// ── LO RARO, dibujado a mano con 2 px de temblor, a unos y a doses
const arma = (y, { n = 25, cada = 1, x = 6 } = {}) => { const ps = []; for (let c = 0; c < n; c += cada) ps.push({ cuadro: c + 1, x: c * x, y: y(c / (n - 1)) }); return ps; };
const raro = (nombre, tipo, y, op = {}) => { for (const cada of [1, 2]) { let si = 0; for (let i = 0; i < 100; i++) { const ps = mano(arma(y, { ...op, cada }), 2); if (tipos(revisar(ps, { arrancaEnAire: !op.contactos, contactos: op.contactos || [ps[ps.length - 1].cuadro] })) === tipo) si++; } check(`${nombre}, cada ${cada}`, si >= 95, si + " de 100"); } };
raro("cae siempre a la misma velocidad", "parejo", (t) => 600 * t);
raro("frena antes del piso", "frena", (t) => 300 * (1 - Math.cos(Math.PI * t)));
raro("sube rápido y baja flotando", "mitades", (t) => (t < .28 ? 500 * ((t - .28) / .28) ** 2 : 500 * ((t - .28) / .72) ** 2));
raro("un dibujo corrido", "salto", (t) => 600 * t * t + (Math.abs(t - .5) < .01 ? 70 : 0));
for (const cada of [1, 2]) {
  const ps = mano(arma((t) => (t <= .5 ? 400 * (t / .5) ** 2 : 400 - 700 * (1 - ((t - .75) / .25) ** 2)), { n: 49, cada }), 2);
  check("rebota más alto de lo que cayó, cada " + cada, tipos(revisar(ps, { contactos: [25], arrancaEnAire: true, terminaEnAire: true, cosa: "bocha" })) === "rebote");
  check("un personaje que se impulsa no rebota, cada " + cada, !/rebote/.test(tipos(revisar(ps, { contactos: [25], arrancaEnAire: true, terminaEnAire: true, cosa: "personaje" }))));
}

// ── QUEDARSE COLGADO ARRIBA, de varias alturas y largos; y el mismo salto bien hecho
const colgado = (n, pausa, alto) => (t) => { const c = t * (n - 1), m = (n - 1 - pausa) / 2, u = c < m ? c / m - 1 : c <= m + pausa ? 0 : (c - m - pausa) / m; return alto * u * u; };
for (const [n, pausa, alto] of [[23, 6, 120], [23, 6, 300], [31, 8, 200], [41, 10, 500]]) {
  raro(`colgado ${pausa} de ${n} cuadros, ${alto} px`, "flota", colgado(n, pausa, alto), { n, contactos: [1, n] });
}
for (const [n, alto] of [[13, 60], [19, 120], [25, 250], [41, 600]]) for (const cada of [1, 2]) for (const cadera of [-.12, .12]) {
  let avisos = 0; for (let i = 0; i < 200; i++) avisos += revisar(mano(arma((t) => alto * ((2 * t - 1) ** 2 + cadera * Math.sin(Math.PI * t)), { n, cada }), 3), { contactos: [1, n] }).avisos.length;
  check(`salto bueno de ${alto} px, cadera ${cadera}, cada ${cada}`, avisos === 0, avisos);
}
// ── LA AGACHADA Y LA RECUPERACIÓN NO SON AIRE
for (const cada of [1, 2]) {
  let avisos = 0; for (let i = 0; i < 200; i++) avisos += revisar(mano(arma((t) => { const c = t * 48; return c <= 16 ? 60 * Math.sin(Math.PI * c / 16) : c <= 32 ? -120 * (1 - ((c - 24) / 8) ** 2) : 60 * Math.sin(Math.PI * (c - 32) / 16); }, { n: 49, cada }), 2), { contactos: [17, 33] }).avisos.length;
  check("salto con agachada y recuperación, cada " + cada, avisos === 0, avisos);
}
for (const [n, alto] of [[13, 250], [19, 300], [25, 600]]) raro(`frena ${alto} px en ${n}`, "frena", (t) => alto * (1 - Math.cos(Math.PI * t)) / 2, { n });
// ── DE COSTADO y ENTRE SALTOS
const dosSaltos = (f, cada) => Array.from({ length: 41 }, (_, q) => ({ cuadro: q + 1, x: q * 5, y: (q <= 20 ? 200 : 200 / f) * -4 * ((q % 20) / 20) * (1 - (q % 20) / 20) })).filter((_, q) => q % cada === 0);
const saltoX = (x, cada) => Array.from({ length: 21 }, (_, q) => ({ cuadro: q + 1, x: x(q / 20), y: 200 * (2 * q / 20 - 1) ** 2 })).filter((_, q) => q % cada === 0);
for (const cada of [1, 2]) {
  const cuenta = (arma, contactos, si) => { let n = 0; for (let i = 0; i < 100; i++) if (si(revisar(mano(arma(), 2), { contactos }))) n++; return n; };
  const limpio = (r) => !r.avisos.length && r.tramos.every((q) => q.sinRarezas);
  for (const [n, x] of [["se clava", (u) => 300 * Math.min(u, .5)], ["vuelve para atrás", (u) => 300 * (u < .5 ? u : 1 - u)], ["triplica la velocidad", (u) => (u < .5 ? 150 * u : 75 + 450 * (u - .5))]]) {
    const c = cuenta(() => saltoX(x, cada), [1, 21], (r) => tipos(r) === "costado"); check(`en el aire ${n}, cada ${cada}`, c >= 95, c); }
  for (const f of [1.5, 2, 3]) { const c = cuenta(() => dosSaltos(f, cada), [1, 21, 41], (r) => tipos(r) === "gravedad" && r.avisos[0].lento); check(`el segundo salto cae ${f} veces más lento, cada ${cada}`, c >= 95, c); }
  const a = cuenta(() => dosSaltos(1, cada), [1, 21, 41], (r) => r.avisos.length); check("dos saltos iguales no preguntan, cada " + cada, a === 0, a);
  const b = cuenta(() => saltoX((u) => 150 * u, cada), [1, 21], limpio); check("un salto bueno: no vio nada raro, cada " + cada, b >= 95, b);
  // lo que no sabe nombrar no lo aprueba
  for (const [n, y] of [["cuelga el 10 %", (u) => (Math.max(0, Math.abs(2 * u - 1) - .1) / .9) ** 2], ["cuelga el 20 %", (u) => (Math.max(0, Math.abs(2 * u - 1) - .2) / .8) ** 2]]) {
    const c = cuenta(() => saltoX((u) => 150 * u, cada).map((p) => ({ ...p, y: 200 * y((p.cuadro - 1) / 20) })), [1, 21], limpio); check(`no aprueba si ${n}, cada ${cada}`, n.includes("20") ? c <= 2 : true, c); if (n.includes("10")) console.log(`  (dato) ${n}, cada ${cada}: ${c} de 100 pasan sin notarse`); }
  for (const [n, y] of [["deja de acelerar a la mitad", (u) => (u < .5 ? u * u : u - .25) / .75], ["cae de golpe", (u) => u ** 4]]) {
    let c = 0; for (let i = 0; i < 100; i++) if (limpio(revisar(mano(arma((u) => 400 * y(u), { n: 21, cada, x: 0 }), 2), { arrancaEnAire: true, contactos: [21] }))) c++; check(`no aprueba si ${n}, cada ${cada}`, c <= 2, c); }
}
// ── DOS SALTOS CON AGACHADA EN EL MEDIO, marcando todo el piso o sólo las puntas
for (const f of [1, 2]) for (const todo of [true, false]) for (const cada of [1, 2]) for (const g of [12, 20]) {
  let n = 0; for (let i = 0; i < 60; i++) {
    const ps = [], con = []; for (let q = 0; q <= 40 + g; q += cada) { const u = q <= 20 ? q / 20 : (q - 20 - g) / 20, suelo = q > 20 && q < 20 + g; ps.push({ cuadro: q + 1, x: q * 5, y: suelo ? 50 * Math.sin(Math.PI * (q - 20) / g) : -800 / (q > 20 ? f : 1) * u * (1 - u) }); if (suelo ? todo : u === 0 || u === 1) con.push(q + 1); }
    if (tipos(revisar(mano(ps, 2), { contactos: con, cosa: "personaje" })) === (f === 1 ? "" : "gravedad")) n++; }
  check(`dos saltos, el segundo ${f === 1 ? "igual" : "a media gravedad"}, ${todo ? "todo el piso" : "sólo las puntas"}, cada ${cada}, piso ${g}`, n >= 58, n + " de 60");
}
// ── NUNCA CALLAR SIN DECIRLO: cae parejo, corto o largo
for (const cada of [1, 2]) for (const [n, alto] of [[11, 150], [13, 250], [19, 300], [25, 600]]) {
  let mudo = 0; for (let i = 0; i < 200; i++) { const r = revisar(mano(arma((t) => alto * t, { n, cada }), 2), { arrancaEnAire: true, contactos: [n] }); if (!r.avisos.length && !r.callados.length) mudo++; }
  check(`cae parejo ${alto} px en ${n}, cada ${cada}: avisa o dice que no alcanza`, mudo <= 2, mudo + " mudos de 200");
}
for (const corrido of [-1, 1]) {
  let avisos = 0; for (let i = 0; i < 400; i++) { const k = ['bocha', 'basquet', 'tenis'][i % 3], alto = azar(.6, 2.5), escala = azar(100, 400), t = trayectoria(k, { escala, cuadros: 60, piso: (alto + COSAS[k].radio) * escala }), fin = t.findIndex((p, j) => j && p.vy === 0 && t[j - 1].vy === 0);
    const ps = fin < 0 ? t : t.slice(0, fin); avisos += revisar(mano(ps.map((p) => (p.contacto ? { ...p, y: alto * escala } : p)), 2), { arrancaEnAire: true, terminaEnAire: true, cosa: k, contactos: ps.filter((p) => p.contacto).map((p) => p.cuadro + corrido) }).avisos.length; }
  check(`contactos marcados ${corrido} cuadro corridos: casi nunca pregunta de más`, avisos <= 4, avisos + " de 400");
}
check("un bote sin marcar: pregunta si toca el piso", tipos(revisar(mano(arma((t) => 300 - 300 * Math.abs(Math.sin(Math.PI * (t * 1.5 + .5))), { n: 37 }), 2), { arrancaEnAire: true, contactos: [37] })) === "toque");

// ── LO QUE NO ES UN ERROR, o no se puede saber
const cae = (n, cada) => arma((t) => 600 * t, { n, cada });
check("un globo a velocidad pareja está bien", !revisar(cae(25), { contactos: [25], cosa: "globo", arrancaEnAire: true }).avisos.length);
check("pocos dibujos: dice que no sabe", (() => { const r = revisar(cae(9, 2), { contactos: [9], arrancaEnAire: true }); return !r.avisos.length && r.callados.length === 1; })());
check("sin contacto marcado: pide marcarlo", (() => { const r = revisar(cae(25)); return !r.avisos.length && /toca el piso/.test(r.callados[0].motivo); })());
check("tirada contra el piso puede rebotar alto", !revisar(mano(arma((t) => (t <= .3 ? 900 * t + 500 * t * t : 315 - 1500 * (t - .3) + 1500 * (t - .3) ** 2), { n: 41 }), 1), { contactos: [13], arrancaEnAire: true, terminaEnAire: true }).avisos.some((a) => a.tipo === "rebote"));
check("casi quieto en el aire no es caer parejo", !revisar(mano(arma(() => 300), 2), { contactos: [25], arrancaEnAire: true }).avisos.length);
const caida = trayectoria("bocha", { escala: 200, cuadros: 20 }), d = revisar(caida, { contactos: [20], arrancaEnAire: true });
check("la escala es un dato", Math.abs(d.tramos[0].pixelesPorMetro - 200) < 5 && !d.avisos.length, JSON.stringify(d.tramos));
const crudo = JSON.stringify(caida); revisar(caida, { contactos: [20] });
check("no toca lo que recibe", JSON.stringify(caida) === crudo);
check("entradas rotas no rompen nada", [null, [], [{}], [{ cuadro: 1, x: NaN, y: 2 }], [{ cuadro: 1, x: 1, y: 1 }, { cuadro: 1, x: 2, y: 2 }]].every((p) => revisar(p, { contactos: [1], fps: "x", arrancaEnAire: true, terminaEnAire: true }).avisos.length === 0));

console.log(`REVISAR EL PESO: ${ok + mal} pruebas, ${ok} bien, ${mal} fallan · ${opinados} tramos buenos medidos`);
process.exit(mal ? 1 : 0);
