/* Del guion al guion técnico y al storyboard: el modelo (storyboard/guion-tecnico.js).
 *
 *  1. El desglose sin IA lee encabezados (INT./EXT., «ESCENA 3», Fountain «.»),
 *     acciones, personajes con (V.O.)/(OFF), acotaciones y transiciones, y arma
 *     un plano de situación por escena, uno por acción y uno por réplica.
 *  2. El detalle cambia la cantidad de planos: «menos» junta réplicas, «más»
 *     parte las acciones por oración. Nada del guion se pierde.
 *  3. Lo de la IA, en limpio: nombres de plano y ángulo en cualquier forma,
 *     campos en castellano o inglés, duraciones con tope.
 *  4. Los paneles: uno por plano, con la duración en cuadros, la toma y las
 *     notas; entran al documento en UN paso de Ctrl+Z y sobreviven a guardar.
 *  5. La planilla CSV y los dos PDF (guion técnico y páginas de storyboard):
 *     seis planos por hoja, caracteres que Helvetica no tiene, texto que no entra.
 *
 *  Uso: node tools/run_guion_tecnico_tests.js */
const path = require("path");
const root = path.resolve(__dirname, "..");
global.window = global; global.self = global;
for (const rel of ["animation/palette.js", "animation/coloring.js", "animation/scene-model.js", "animation/exposures.js",
  "animation/onion.js", "core/history.js", "rigging/binding.js", "animation/document.js", "storyboard/shot-model.js", "storyboard/guion-tecnico.js"]) {
  require(path.join(root, "ui", rel));
}
const PDFLib = require(path.join(root, "ui/vendor/pdf/pdf-lib.min.js"));
const G = global.LOW.storyboard.guionTecnico, A = global.LOW.animation;

let bien = 0, malos = 0;
const check = (que, ok, extra) => { if (ok) bien++; else { malos++; console.log("MAL: " + que + (extra ? " :: " + extra : "")); } };

const GUION = `Título: La última función

ESCENA 1. EXT. PLAZA - NOCHE

La plaza vacía. Las luces se apagan una por una.

ROSA, 60, camina con un bolso. Se detiene frente a un cine cerrado.

ROSA
(en voz baja)
Treinta años y nadie vino a despedirse.

TOMÁS (OFF)
Yo vine.

ROSA
¿De dónde saliste?

CORTE A:

.SALA DEL CINE

Butacas rojas. Un haz de luz atraviesa la sala. Rosa enciende el proyector.

NARRADOR (V.O.)
Esa noche, la última función fue para dos.

FUNDIDO A NEGRO.`;

// 1. el desglose
const g = G.desglosar(GUION);
check("el título sale de la portada", g.titulo === "La última función", g.titulo);
check("dos escenas: INT./EXT. con número y el encabezado forzado de Fountain", g.escenas.length === 2 && g.escenas[1].encabezado === "SALA DEL CINE",
  JSON.stringify(g.escenas.map((e) => e.encabezado)));
const e1 = g.escenas[0], e2 = g.escenas[1];
check("la escena abre con un plano de situación", e1.planos[0].tipo === "plano-general" && /situación/.test(e1.planos[0].notas));
check("una acción con movimiento pide plano entero", e1.planos[1].tipo === "plano-entero");
const rosa = e1.planos.find((p) => p.personaje === "ROSA");
check("la réplica va en primer plano, con su acotación", rosa && rosa.tipo === "primer-plano" && rosa.dialogo === "Treinta años y nadie vino a despedirse." && rosa.accion === "(en voz baja)");
const tomas = e1.planos.find((p) => /TOMÁS/.test(p.personaje));
check("(OFF) es parte del nombre y la réplica siguiente es un contraplano", tomas && tomas.dialogo === "Yo vine." && /Contraplano de ROSA/.test(tomas.notas));
check("la transición queda en el último plano de la escena", e1.planos[e1.planos.length - 1].transicion === "CORTE A");
check("(V.O.) también es un personaje", e2.planos.some((p) => p.personaje === "NARRADOR (V.O.)"));
check("y el fundido final", e2.planos[e2.planos.length - 1].transicion === "FUNDIDO A NEGRO");
check("las duraciones salen del largo del texto, de medio en medio segundo",
  g.escenas.every((e) => e.planos.every((p) => p.duracion >= 1.5 && p.duracion * 2 === Math.round(p.duracion * 2))));
check("los planos se numeran por escena", e1.planos.map((p) => p.numero).join() === e1.planos.map((_, i) => i + 1).join());
const sinEncabezados = G.desglosar("Un perro corre por el campo.\n\nSe detiene y mira el horizonte.");
check("un texto sin encabezados es una sola escena", sinEncabezados.escenas.length === 1 && sinEncabezados.escenas[0].planos.length === 2);
check("un texto vacío no tiene escenas", G.desglosar("   \n\n").escenas.length === 0);
const conPortada = G.desglosar("Title: Otra\nAuthor: Mauro\n\nINT. CASA - DÍA\n\nNada pasa.");
check("la portada de Fountain no se vuelve una acción", conPortada.titulo === "Otra" && conPortada.escenas[0].planos.length === 1);

// 2. el detalle
const textoDe = (x) => x.escenas.flatMap((e) => e.planos.map((p) => p.accion + " " + p.dialogo)).join(" ");
const menos = G.desglosar(GUION, { detalle: "menos" }), mas = G.desglosar(GUION, { detalle: "mas" });
const n = (x) => G.resumen(x).planos;
check("menos < normal < más planos", n(menos) < n(g) && n(g) < n(mas), [n(menos), n(g), n(mas)].join());
check("«menos» junta las réplicas seguidas en un plano de dos", menos.escenas[0].planos.some((p) => /Plano de dos/.test(p.notas) && /TOMÁS/.test(p.dialogo)));
for (const [nombre, x] of [["menos", menos], ["normal", g], ["mas", mas]]) {
  check("con «" + nombre + "» no se pierde ninguna réplica ni acción", ["Treinta años", "Yo vine", "De dónde saliste", "Butacas rojas", "enciende el proyector", "fue para dos"].every((t) => textoDe(x).includes(t)));
}

// 3. lo de la IA
const tipos = { "PG": "plano-general", "Plano Detalle": "primerisimo-primer-plano", "primerísimo primer plano": "primerisimo-primer-plano",
  "close-up": "primer-plano", "wide shot": "plano-general", "Plano americano": "plano-americano", "PM": "plano-medio", "GPG": "gran-plano-general",
  "plano entero": "plano-entero", "extreme long shot": "gran-plano-general", "": "plano-medio", "cualquier cosa": "plano-medio" };
for (const [v, esperado] of Object.entries(tipos)) check("«" + v + "» es " + esperado, G.tipoDePlano(v).tipo === esperado, G.tipoDePlano(v).tipo);
check("un plano detalle avisa que lo es", G.tipoDePlano("plano detalle").detalle && !G.tipoDePlano("PPP").detalle);
check("cenital es picado y queda anotado", G.anguloDe("Cenital").angulo === "picado" && G.anguloDe("Cenital").nota === "Cenital");
check("nadir es contrapicado", G.anguloDe("nadir").angulo === "contrapicado");
const ia = G.normalizar({ title: "Test", scenes: [
  { heading: "INT. COCINA - DÍA", shots: [
    { type: "Plano detalle", angle: "cenital", camera: "paneo a la derecha", description: "Una taza humea.", seconds: "3,5", transition: "corte" },
    { size: "CU", dialogue: "Hola", character: "ANA", duration: 999 },
    { tipo: "PM", duracion: -2, accion: "Ana se sienta." },
    "basura", null] },
  { encabezado: "vacía", planos: [] }] });
check("los campos en inglés también entran", ia.titulo === "Test" && ia.escenas.length === 1 && ia.escenas[0].encabezado === "INT. COCINA - DÍA");
const [d1, d2, d3] = ia.escenas[0].planos;
check("el plano detalle de la IA", d1.tipo === "primerisimo-primer-plano" && d1.angulo === "picado" && /Plano detalle/.test(d1.notas) && /Ángulo: cenital/.test(d1.notas));
check("el movimiento y la transición", d1.movimiento === "paneo a la derecha" && d1.transicion === "corte");
check("la duración con coma decimal", d1.duracion === 3.5);
check("una duración absurda queda en el tope", d2.duracion === 120 && d2.tipo === "primer-plano" && d2.personaje === "ANA");
check("una duración negativa se calcula del texto", d3.duracion >= 2);
check("lo que no es un plano se descarta, y la escena sin planos también", ia.escenas[0].planos.length === 3);
check("acepta el objeto envuelto en {guion}", G.normalizar({ guion: { escenas: [{ planos: [{ tipo: "PG" }] }] } }).escenas.length === 1);
check("y no se cae con cualquier cosa", G.normalizar(null).escenas.length === 0 && G.normalizar("texto").escenas.length === 0);

// 4. los paneles en el documento
const paneles = G.aPaneles(g, { fps: 24 });
check("un panel por plano", paneles.length === n(g));
check("la duración en cuadros", paneles[0].duration === Math.round(e1.planos[0].duracion * 24));
check("el nombre es el número de escena y plano", paneles[0].name === "1.1", paneles[0].name);
const pr = paneles.find((p) => p.dialogue.startsWith("ROSA:"));
check("el diálogo con su personaje y la toma del plano", pr && pr.shot.type === "primer-plano" && pr.shot.angle === "nivel");
check("las notas llevan la transición y la escena", /Transición: CORTE A/.test(paneles.find((p) => /CORTE/.test(p.notes)).notes) && /Escena 1: ESCENA 1/.test(paneles[0].notes));
const doc = new A.LowDoc();
const hist = new global.LOW.core.HistoryManager({ limit: 50 }); doc.setHistory(hist);
const ids = doc.addStoryboardBoards(paneles, "Storyboard desde el guion");
check("entran todos al storyboard del documento", ids.length === paneles.length && doc.scene.storyboard.boards.length === paneles.length);
const vuelta = A.LowDoc.fromJSON(JSON.parse(JSON.stringify(doc.toJSON())));
const b0 = vuelta.scene.storyboard.boards[0];
check("sobreviven a guardar y abrir, con su origen en el guion", b0.name === paneles[0].name && b0.source && b0.source.guion.escena === 1 && b0.shot.type === "plano-general");
hist.undo();
check("un solo Ctrl+Z los saca a todos", doc.scene.storyboard.boards.length === 0);
const deVuelta = G.panelesDelDocumento(vuelta.scene);
check("las páginas desde el documento usan el número del guion", deVuelta[0].numero === "1.1" && deVuelta[0].duracion === e1.planos[0].duracion && deVuelta[0].png === null);

// 5. CSV y PDF
const csv = G.csv(g);
const filas = csv.replace(/^\uFEFF/, "").trim().split("\r\n");
check("la planilla abre con BOM y punto y coma", csv.startsWith("\uFEFFEscena;Plano;") && filas.length === n(g) + 1);
check("la coma decimal y las comillas", csv.includes(";1,5;") || csv.includes(";2,5;") || /;\d+,5;/.test(csv));
const conPuntoYComa = G.csv({ escenas: [{ numero: 1, encabezado: "A; B", planos: [{ numero: 1, tipo: "plano-medio", angulo: "nivel", movimiento: "Fijo", accion: 'dice "hola"', personaje: "", dialogo: "", sonido: "", duracion: 2, transicion: "", notas: "" }] }] });
check("los campos con ; y comillas van entre comillas", conPuntoYComa.includes('"A; B"') && conPuntoYComa.includes('"dice ""hola"""'));

(async () => {
  const tec = await PDFLib.PDFDocument.load(await G.pdfGuionTecnico(PDFLib, g));
  check("el guion técnico en PDF, A4 apaisado", tec.getPageCount() >= 1 && Math.round(tec.getPage(0).getWidth()) === 842, tec.getPage(0).getWidth());
  const muchos = { titulo: "Largo", escenas: [{ numero: 1, encabezado: "X", planos: Array.from({ length: 80 }, (_, i) => ({ numero: i + 1, tipo: "plano-medio", angulo: "nivel",
    movimiento: "Fijo", accion: "Una acción bastante larga que ocupa más de un renglón en la columna de acción del guion técnico. ".repeat(2),
    personaje: "", dialogo: "", sonido: "", duracion: 2, transicion: "", notas: "" })) }] };
  const tecLargo = await PDFLib.PDFDocument.load(await G.pdfGuionTecnico(PDFLib, muchos));
  check("un guion largo ocupa varias páginas", tecLargo.getPageCount() > 3, tecLargo.getPageCount());
  const sb = await PDFLib.PDFDocument.load(await G.pdfStoryboard(PDFLib, G.panelesDelGuion(muchos), { titulo: "Largo" }));
  check("las páginas del storyboard: seis planos por hoja", sb.getPageCount() === Math.ceil(80 / 6), sb.getPageCount());
  const raro = await G.pdfStoryboard(PDFLib, [{ numero: "1", tipo: "plano-medio", accion: "Emoji 🎬 y flechas → ← y comillas “así” … ñandú", dialogo: "", notas: "" }], {});
  check("los caracteres que Helvetica no tiene no rompen el PDF", raro.length > 500);
  const f = await (await PDFLib.PDFDocument.create()).embedFont(PDFLib.StandardFonts.Helvetica);
  const ls = G.renglones(f, 8, "palabra ".repeat(200), 120, 4);
  check("el texto que no entra se corta con puntos suspensivos", ls.length === 4 && ls[3].endsWith("..."));
  check("cada renglón entra en su ancho", G.renglones(f, 8, "supercalifragilisticoespialidoso ".repeat(5), 60).every((l) => f.widthOfTextAtSize(l, 8) <= 60));
  // con dibujo: un PNG de 1 x 1
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const conDibujo = await PDFLib.PDFDocument.load(await G.pdfStoryboard(PDFLib, [{ numero: "1", accion: "x", png }, { numero: "2", accion: "y", png: "data:image/png;base64,roto" }], {}));
  check("un plano con dibujo lo lleva en la página, y una imagen rota no la rompe", conDibujo.getPageCount() === 1);

  console.log("Guion técnico: " + bien + " bien, " + malos + " mal");
  process.exit(malos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
