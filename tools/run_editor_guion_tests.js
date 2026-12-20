/* El editor de guiones: el modelo (ui/guion/formato-guion.js).
 *
 *  1. Los elementos con sus márgenes de industria: Courier 12 a diez
 *     caracteres por pulgada; acción a 60, diálogo a 35 desde 2,5",
 *     personaje en mayúsculas desde 3,5", paréntesis, transición contra el
 *     margen derecho. Carta = 54 renglones, A4 = 58.
 *  2. El teclado: qué elemento sigue con Enter y con Tab, «int. » en una
 *     acción la vuelve encabezado.
 *  3. Las sugerencias: personajes por frecuencia, extensiones (V.O.),
 *     INT./EXT., lugares ya usados, DÍA/NOCHE, transiciones.
 *  4. La paginación: números de página, un encabezado no queda solo al pie,
 *     (MORE)/(CONT'D) cuando un diálogo cruza, números de escena, octavos,
 *     una página por minuto.
 *  5. Reordenar escenas sin perder nada.
 *  6. Fountain y FDX ida y vuelta (portada, números de escena, acentos,
 *     diálogos dobles, entidades), y un .fountain escrito a mano.
 *  7. El PDF: una página por página del editor más la portada, Courier,
 *     caracteres que Courier no tiene.
 *  8. El texto para «Del guion al storyboard» se desglosa en las mismas escenas.
 *  9. Word y Excel (lo que lee oficina_archivo.py sin Office): párrafos por
 *     estilo, por sangría o por contenido; planillas por títulos de columna.
 *
 *  Uso: node tools/run_editor_guion_tests.js */
const path = require("path");
const root = path.resolve(__dirname, "..");
global.window = global; global.self = global;
require(path.join(root, "ui/guion/formato-guion.js"));
require(path.join(root, "ui/storyboard/guion-tecnico.js"));
const PDFLib = require(path.join(root, "ui/vendor/pdf/pdf-lib.min.js"));
const F = global.LOW.guion.formato, GT = global.LOW.storyboard.guionTecnico;

let bien = 0, malos = 0;
const check = (que, ok, extra) => { if (ok) bien++; else { malos++; console.log("MAL: " + que + (extra !== undefined ? " :: " + JSON.stringify(extra).slice(0, 400) : "")); } };
const E = (tipo, texto, extra) => Object.assign({ tipo, texto }, extra || {});

/* 1. márgenes */
check("ocho elementos", F.TIPOS.length === 8 && F.TIPOS.map((t) => t[0]).join() === "escena,accion,personaje,parentesis,dialogo,transicion,toma,general");
check("acción a 60 caracteres (6 pulgadas)", F.DISENO.accion.izq === 0 && F.DISENO.accion.ancho === 60);
check("diálogo de 2,5\" a 6\"", F.DISENO.dialogo.izq === 10 && F.DISENO.dialogo.ancho === 35);
check("personaje en mayúsculas desde 3,5\"", F.DISENO.personaje.izq === 20 && F.DISENO.personaje.mayus);
check("transición contra el margen derecho", F.DISENO.transicion.derecha && F.DISENO.transicion.izq + F.DISENO.transicion.ancho === 60);
check("Carta 54 renglones, A4 58", F.PAPELES.carta.renglones === 54 && F.PAPELES.a4.renglones === 58);
check("el paréntesis lleva sus paréntesis", F.textoVisible(E("parentesis", "en voz baja")) === "(en voz baja)" && F.textoVisible(E("parentesis", "(ya)")) === "(ya)");
check("encabezado y personaje en mayúsculas", F.textoVisible(E("escena", "int. cocina - noche")) === "INT. COCINA - NOCHE" && F.textoVisible(E("personaje", "josé")) === "JOSÉ");
const env = F.envolver("La plaza vacía. Las luces se apagan una por una mientras Rosa camina con un bolso viejo.", 35);
check("envolver no corta palabras ni pasa el ancho", env.every((l) => l.length <= 35) && env.join(" ") === "La plaza vacía. Las luces se apagan una por una mientras Rosa camina con un bolso viejo.", env);
check("envolver respeta los retornos", F.envolver("uno\ndos", 60).length === 2);

/* 2. teclado */
check("Enter: personaje → diálogo → acción", F.siguienteTipo("personaje") === "dialogo" && F.siguienteTipo("dialogo") === "accion");
check("Enter: encabezado → acción, paréntesis → diálogo, transición → encabezado",
  F.siguienteTipo("escena") === "accion" && F.siguienteTipo("parentesis") === "dialogo" && F.siguienteTipo("transicion") === "escena");
check("Enter en una acción vacía la vuelve encabezado", F.tipoVacioEnter("accion") === "escena" && F.tipoVacioEnter("dialogo") === "accion");
check("Tab: acción → personaje → transición → encabezado → acción",
  F.tipoTab("accion") === "personaje" && F.tipoTab("personaje") === "transicion" && F.tipoTab("transicion") === "escena" && F.tipoTab("escena") === "accion");
check("Shift+Tab vuelve", ["accion", "personaje", "transicion", "escena", "dialogo", "parentesis"].every((t) => F.tipoTab(F.tipoTab(t), true) === t));
check("Tab con texto en personaje o diálogo crea un paréntesis", F.tabCrea("personaje") === "parentesis" && F.tabCrea("dialogo") === "parentesis" && F.tabCrea("accion") === null);
check("«int. » en una acción es un encabezado", F.tipoPorTexto("accion", "int. ") === "escena" && F.tipoPorTexto("accion", "Interior oscuro") === null && F.tipoPorTexto("dialogo", "int. ") === null);

/* 3. sugerencias */
const G1 = { elementos: [E("escena", "INT. COCINA - NOCHE"), E("personaje", "ANA"), E("dialogo", "Hola."), E("personaje", "ANDRÉS (V.O.)"),
  E("dialogo", "Chau."), E("personaje", "ANA"), E("dialogo", "¿Qué?"), E("escena", "EXT. PLAZA - AMANECER"), E("personaje", "A")] };
check("personajes por frecuencia, sin la extensión", JSON.stringify(F.personajes(G1)) === JSON.stringify(["ANA", "A", "ANDRÉS"]), F.personajes(G1));
check("sugiere personajes por las primeras letras (sin el que se escribe)", JSON.stringify(F.sugerir(G1, "personaje", "an", 8)) === JSON.stringify(["ANA", "ANDRÉS"]), F.sugerir(G1, "personaje", "an", 8));
check("y sin acentos: «andres» → ANDRÉS", F.sugerir(G1, "personaje", "andre", 8)[0] === "ANDRÉS");
check("extensiones: «ANA (V» → ANA (V.O.)", F.sugerir(G1, "personaje", "ANA (V", 8)[0] === "ANA (V.O.)");
check("encabezado vacío: INT./EXT.", F.sugerir(G1, "escena", "", 8).slice(0, 2).join("|") === "INT. |EXT. ");
check("«i» → INT. e INT./EXT.", F.sugerir(G1, "escena", "i", 8).includes("INT. ") && F.sugerir(G1, "escena", "i", 8).includes("INT./EXT. "));
check("lugares ya usados: «EXT. CO» → EXT. COCINA - ", F.sugerir(G1, "escena", "EXT. CO", 7)[0] === "EXT. COCINA - ", F.sugerir(G1, "escena", "EXT. CO", 7));
check("momento: «INT. COCINA - N» → NOCHE", F.sugerir(G1, "escena", "INT. COCINA - N", 7)[0] === "INT. COCINA - NOCHE");
check("momento: los usados primero, después DÍA", (() => { const s = F.sugerir(G1, "escena", "INT. PATIO - ", 99); return s.slice(0, 2).join() === "INT. PATIO - AMANECER,INT. PATIO - NOCHE" && s.includes("INT. PATIO - DÍA"); })());
check("transiciones: «cor» → CORTE A:", F.sugerir(G1, "transicion", "cor", 0)[0] === "CORTE A:");
check("partes del encabezado", JSON.stringify(F.partesEncabezado("int./ext. auto de ana - día")) === JSON.stringify({ prefijo: "INT./EXT.", lugar: "AUTO DE ANA", tiempo: "DÍA", conGuion: true }));

/* 4. paginación */
const frase = "Rosa camina por la plaza vacía y mira el cine cerrado, las letras caídas del cartel.";
const largo = { elementos: [] };
for (let k = 1; k <= 12; k++) {
  largo.elementos.push(E("escena", "INT. CINE " + k + " - NOCHE"), E("accion", frase + " " + frase), E("personaje", "ROSA"), E("parentesis", "en voz baja"),
    E("dialogo", "Treinta años y nadie vino a despedirse. " + "Treinta años y nadie. ".repeat(k % 4 === 0 ? 14 : 1)), E("transicion", "CORTE A:"));
}
const P = F.paginar(largo, { papel: "carta", numerarEscenas: true });
check("varias páginas, ninguna pasa de 54 renglones", P.paginas.length > 2 && P.paginas.every((p) => p.renglones.length <= 54), P.paginas.map((p) => p.renglones.length));
check("ninguna página empieza con un renglón en blanco", P.paginas.every((p) => p.renglones[0].tipo !== "blanco"));
check("un encabezado nunca queda último ni con sólo blanco después",
  P.paginas.every((p) => { const r = p.renglones; const ult = r.filter((x) => x.tipo !== "blanco").pop(); return ult.tipo !== "escena"; }));
const more = P.paginas.filter((p) => p.renglones.some((r) => r.tipo === "more"));
check("un diálogo que cruza deja (MORE) al pie", more.length > 0 && more.every((p) => p.renglones[p.renglones.length - 1].texto === "(MORE)"), more.length);
check("y la página siguiente empieza con ROSA (CONT'D)", more.every((p) => P.paginas[p.numero].renglones[0].texto === "ROSA (CONT'D)" && P.paginas[p.numero].renglones[1].tipo === "dialogo"),
  more.map((p) => P.paginas[p.numero].renglones[0].texto));
check("(MORE) y (CONT'D) a la sangría del personaje", more.every((p) => p.renglones[p.renglones.length - 1].izq === 20));
check("no se corta después de un paréntesis", more.every((p) => p.renglones[p.renglones.length - 2].tipo !== "parentesis"));
const numerosEsc = P.escenas.map((e) => e.numero);
check("escenas numeradas 1..12, en su renglón", numerosEsc.join() === "1,2,3,4,5,6,7,8,9,10,11,12" && P.paginas[0].renglones[0].escena === "1", numerosEsc);
check("sin numerar no hay números", F.paginar(largo, {}).escenas.every((e) => !e.numero));
check("un número propio gana", F.paginar({ elementos: [E("escena", "INT. A - DÍA", { numero: "12A" }), E("accion", "x")] }, { numerarEscenas: true }).escenas[0].numero === "12A");
check("octavos de página por escena", P.escenas.every((e) => e.octavos >= 1) && F.octavosTexto(11) === "1 3/8" && F.octavosTexto(4) === "1/2" && F.octavosTexto(8) === "1");
check("paginaDe: cada elemento sabe en qué página empieza", P.paginaDe.length === largo.elementos.length && P.paginaDe[0] === 1 && P.paginaDe[P.paginaDe.length - 1] === P.paginas.length);
const A4 = F.paginar(largo, { papel: "a4" });
check("A4 entra más por página que Carta", A4.paginas.length <= P.paginas.length && A4.paginas.every((p) => p.renglones.length <= 58));
const corto = F.paginar({ elementos: [E("escena", "INT. A - DÍA"), E("accion", "Algo pasa.")] });
check("un guion corto: una página, sin blancos sobrantes", corto.paginas.length === 1 && corto.paginas[0].renglones.length === 3);
const dur = F.duracion(largo, {});
check("una página por minuto", Math.abs(dur.minutos - (P.paginas.length - 1 + P.paginas[P.paginas.length - 1].renglones.length / 54)) < 1e-9 && dur.escenas === 12);
const espacio = F.paginar({ elementos: [E("escena", "INT. A - DÍA"), E("accion", "x"), E("personaje", "ANA"), E("parentesis", "ríe"), E("dialogo", "Sí."), E("accion", "y")] }).paginas[0].renglones.map((r) => r.tipo);
check("los blancos de industria: uno antes de acción y personaje, ninguno dentro del diálogo",
  espacio.join() === "escena,blanco,accion,blanco,personaje,parentesis,dialogo,blanco,accion", espacio);
// la acción larga se parte al final de una oración
const accionLarga = { elementos: [E("escena", "INT. A - DÍA"), E("accion", (frase + " ").repeat(60))] };
const PA = F.paginar(accionLarga, {});
check("una acción más larga que una página sigue en la siguiente", PA.paginas.length >= 2 && PA.paginas.every((p) => p.renglones.length <= 54));

/* 5. reordenar escenas */
const orden = { elementos: [E("accion", "FADE IN:"), E("escena", "INT. A - DÍA"), E("accion", "a"), E("escena", "INT. B - DÍA"), E("accion", "b"), E("personaje", "ANA"), E("dialogo", "hola"), E("escena", "INT. C - DÍA"), E("accion", "c")] };
const m1 = F.moverEscena(orden.elementos, 7, 0);
check("la escena C pasa a ser la primera, con lo suyo", m1.map((e) => e.texto).join("|") === "FADE IN:|INT. C - DÍA|c|INT. A - DÍA|a|INT. B - DÍA|b|ANA|hola", m1.map((e) => e.texto));
const m2 = F.moverEscena(orden.elementos, 1, 3);
check("la escena A pasa al final", m2.map((e) => e.texto).join("|") === "FADE IN:|INT. B - DÍA|b|ANA|hola|INT. C - DÍA|c|INT. A - DÍA|a", m2.map((e) => e.texto));
check("moverla a su lugar no cambia nada", F.moverEscena(orden.elementos, 3, 1).map((e) => e.texto).join() === orden.elementos.map((e) => e.texto).join());
check("no se pierde ni se duplica ningún elemento", m1.length === orden.elementos.length && m2.length === orden.elementos.length);

/* 6. Fountain y FDX */
const COMPLETO = F.normalizar({ titulo: "La última función", credito: "Escrito por", autor: "Mauro\nY otra persona", fecha: "19/12/2026", contacto: "mail@ejemplo\nBuenos Aires",
  elementos: [E("escena", "EXT. PLAZA - NOCHE", { numero: "1" }), E("accion", "La plaza vacía.\nLas luces se apagan."), E("toma", "PRIMER PLANO DE ROSA"),
    E("personaje", "ROSA (V.O.)"), E("parentesis", "en voz baja"), E("dialogo", "Treinta años & nadie vino <a despedirse>."),
    E("personaje", "Tomás"), E("dialogo", "Yo vine.\n\n¿No me ves?"), E("transicion", "CORTE A:"), E("escena", "el cine por dentro"),
    E("accion", "BOOM. Todo se apaga."), E("accion", "ROSA"), E("transicion", "FUNDIDO A NEGRO.")] });
const fountain = F.aFountain(COMPLETO);
const deF = F.deFountain(fountain);
const sinGeneral = (g) => g.elementos.map((e) => [e.tipo, e.texto, e.numero || ""]);
check("Fountain ida y vuelta: los elementos", JSON.stringify(sinGeneral(deF)) === JSON.stringify(sinGeneral(COMPLETO).map((x) => x[0] === "escena" || x[0] === "personaje" || x[0] === "transicion" || x[0] === "toma" ? [x[0], x[0] === "personaje" ? x[1] : x[1].toLocaleUpperCase("es"), x[2]] : x)),
  { va: sinGeneral(COMPLETO), vuelve: sinGeneral(deF), fountain });
check("Fountain ida y vuelta: la portada", deF.titulo === "La última función" && deF.autor === "Mauro\nY otra persona" && deF.fecha === "19/12/2026" && deF.contacto === "mail@ejemplo\nBuenos Aires" && deF.credito === "Escrito por", deF);
check("Fountain: el encabezado que no empieza con INT/EXT va forzado con «.»", /\n\.EL CINE POR DENTRO\n/.test(fountain));
check("Fountain: el número de escena como #1#", /EXT\. PLAZA - NOCHE #1#/.test(fountain));
check("Fountain: personaje con minúsculas va con «@», la transición sin TO:/A: con «>»", /\n@Tomás\n/.test(fountain) && /\n> FUNDIDO A NEGRO\.\n?/.test(fountain));
check("Fountain: una acción en mayúsculas va con «!» (no se lee como personaje)", /\n!ROSA\n/.test(fountain) && /\n!BOOM\. Todo/.test(fountain) === false);
check("Fountain: segunda vuelta idéntica", F.aFountain(deF) === fountain);
const fdx = F.aFdx(COMPLETO, { papel: "a4" });
check("FDX: XML con FinalDraft, párrafos y tipos", /^<\?xml/.test(fdx) && /<FinalDraft DocumentType="Script"/.test(fdx) && /<Paragraph Type="Scene Heading" Number="1">/.test(fdx) && /Type="Parenthetical">\s*<Text>\(en voz baja\)<\/Text>/.test(fdx));
check("FDX: escapa & y <", /Treinta años &amp; nadie vino &lt;a despedirse&gt;\./.test(fdx));
const deX = F.deFdx(fdx);
check("FDX ida y vuelta: los elementos tal cual", JSON.stringify(sinGeneral(deX)) === JSON.stringify(sinGeneral(COMPLETO)), { va: sinGeneral(COMPLETO), vuelve: sinGeneral(deX) });
check("FDX ida y vuelta: portada y papel", deX.titulo === "LA ÚLTIMA FUNCIÓN" && deX.credito === "Escrito por" && deX.autor === "Mauro\nY otra persona" && deX.fecha === "19/12/2026" && deX.papel === "a4", deX);
check("FDX: segunda vuelta idéntica", F.aFdx(deX, { papel: "a4" }) === F.aFdx(F.deFdx(F.aFdx(deX, { papel: "a4" })), { papel: "a4" }));
const ajeno = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="4"><Content>
<Paragraph Type="Scene Heading" Number="4"><SceneProperties Length="1/8" Page="2"/><Text>INT. </Text><Text Style="Bold">BAR</Text><Text> - NIGHT</Text></Paragraph>
<Paragraph Type="Action"><Text>Smoke &#8212; and jazz &quot;fills&quot; the room.</Text></Paragraph>
<Paragraph><DualDialogue>
 <Paragraph Type="Character"><Text>JOE</Text></Paragraph><Paragraph Type="Dialogue"><Text>Hi.</Text></Paragraph>
 <Paragraph Type="Character"><Text>ANN</Text></Paragraph><Paragraph Type="Dialogue"><Text/></Paragraph>
</DualDialogue></Paragraph>
<Paragraph Type="Cast List"><Text>JOE, ANN</Text></Paragraph>
<Paragraph Type="Shot"><Text><![CDATA[ANGLE ON <JOE>]]></Text></Paragraph>
</Content><TitlePage><Content><Paragraph Alignment="Center" Type="General"><Text>Smoke</Text></Paragraph><Paragraph Alignment="Center"><Text>by</Text></Paragraph><Paragraph Alignment="Center"><Text>Someone</Text></Paragraph></Content></TitlePage></FinalDraft>`;
const deA = F.deFdx(ajeno);
check("FDX de otro programa: textos partidos, entidades, diálogo doble, tipos desconocidos, CDATA",
  JSON.stringify(sinGeneral(deA)) === JSON.stringify([["escena", "INT. BAR - NIGHT", "4"], ["accion", "Smoke — and jazz \"fills\" the room.", ""], ["personaje", "JOE", ""], ["dialogo", "Hi.", ""],
    ["personaje", "ANN", ""], ["dialogo", "", ""], ["general", "JOE, ANN", ""], ["toma", "ANGLE ON <JOE>", ""]]), sinGeneral(deA));
check("FDX de otro programa: la portada", deA.titulo === "Smoke" && deA.credito === "by" && deA.autor === "Someone", deA);
let error = "";
try { F.deFdx("<html>no</html>"); } catch (e) { error = e.message; }
check("un XML que no es FDX da un error que se entiende", /FDX/.test(error));
const aMano = `Title: _Brick & Steel_
Credit: Written by
Author: Stu Maschwitz
Draft date: 1/27/2012
Contact:
    Next Level Productions
    1588 Mission Dr.

EXT. BRICK'S PATIO - DAY

A gorgeous day.  The sun is shining.

[[Una nota que no va.]]
BRICK
Did you read the paper?
(beat)
Nothing.

STEEL (O.S.)^
Nope.

/* boneyard
INT. NO VA - DAY
*/
CUT TO:

.SNIPER SCOPE POV

> THE END <

===

# Acto 2

= sinopsis

int. casa - noche #3A#

Ella mira.
Y espera.`;
const deM = F.deFountain(aMano);
check("un .fountain escrito a mano: portada", deM.titulo === "_Brick & Steel_" && deM.credito === "Written by" && deM.autor === "Stu Maschwitz" && deM.contacto === "Next Level Productions\n1588 Mission Dr.", deM);
check("un .fountain escrito a mano: elementos",
  JSON.stringify(sinGeneral(deM)) === JSON.stringify([["escena", "EXT. BRICK'S PATIO - DAY", ""], ["accion", "A gorgeous day.  The sun is shining.", ""], ["personaje", "BRICK", ""],
    ["dialogo", "Did you read the paper?", ""], ["parentesis", "beat", ""], ["dialogo", "Nothing.", ""], ["personaje", "STEEL (O.S.)", ""], ["dialogo", "Nope.", ""],
    ["transicion", "CUT TO:", ""], ["escena", "SNIPER SCOPE POV", ""], ["general", "THE END", ""], ["escena", "int. casa - noche", "3A"], ["accion", "Ella mira.\nY espera.", ""]]), sinGeneral(deM));
check("deArchivo elige por la extensión o por el contenido", F.deArchivo("x.fdx", fdx).elementos.length === COMPLETO.elementos.length && F.deArchivo("x.txt", fdx).titulo === "LA ÚLTIMA FUNCIÓN" && F.deArchivo("x.fountain", fountain).titulo === "La última función");
check("Fountain en español: «CORTE A:» es transición sin forzar", /\nCORTE A:\n/.test(fountain));

/* 9. Word y Excel → guion */
const tipos = (g) => g.elementos.map((e) => e.tipo + ":" + e.texto);
// un Word escrito sin estilos (lo más común): manda el contenido
let w = F.deParrafos(["LA ÚLTIMA FUNCIÓN", "Escrito por", "Ana Pérez", "", "1. INT. CINE - NOCHE", "",
  "Rosa enciende el proyector.", "", "ROSA", "(bajito)", "¿Quién está ahí?", "", "JUAN: Soy yo.", "", "CORTE A:", "", "EXT. CALLE - DÍA"]);
check("Word sin estilos: portada (título, crédito, autor)", w.titulo === "LA ÚLTIMA FUNCIÓN" && w.credito === "Escrito por" && w.autor === "Ana Pérez", [w.titulo, w.credito, w.autor]);
check("Word sin estilos: escena numerada, acción, personaje, paréntesis, diálogo, «JUAN: …», transición",
  tipos(w).join("|") === "escena:INT. CINE - NOCHE|accion:Rosa enciende el proyector.|personaje:ROSA|parentesis:bajito|dialogo:¿Quién está ahí?|personaje:JUAN|dialogo:Soy yo.|transicion:CORTE A:|escena:EXT. CALLE - DÍA", tipos(w));
check("Word sin estilos: el número de escena se conserva", w.elementos[0].numero === "1", w.elementos[0]);
// con estilos de guion (un .docx exportado de un programa de guiones)
w = F.deParrafos([{ texto: "INT. CASA - DÍA", estilo: "Scene Heading" }, { texto: "Pasa algo.", estilo: "Action" },
  { texto: "Rosa", estilo: "Character" }, { texto: "Primera línea.", estilo: "Dialogue" }, { texto: "Segunda línea.", estilo: "Dialogue" },
  { texto: "en voz baja", estilo: "Parenthetical" }, { texto: "FUNDIDO A:", estilo: "Transition" }]);
check("Word con estilos: manda el nombre del estilo; un diálogo en dos párrafos queda junto",
  tipos(w).join("|") === "escena:INT. CASA - DÍA|accion:Pasa algo.|personaje:ROSA|dialogo:Primera línea.\nSegunda línea.|parentesis:en voz baja|transicion:FUNDIDO A:", tipos(w));
check("estilos en castellano", F.tipoDeEstilo("Encabezado de escena") === "escena" && F.tipoDeEstilo("Personaje") === "personaje" && F.tipoDeEstilo("Diálogo") === "dialogo" && F.tipoDeEstilo("Acotación") === "parentesis" && F.tipoDeEstilo("Normal") === null);
// formateado a mano con sangrías (sin estilos): manda la sangría
w = F.deParrafos([{ texto: "INT. BAR - NOCHE", sangria: 0 }, { texto: "Humo.", sangria: 0 }, { texto: "MOZO", sangria: 2.2 },
  { texto: "(seco)", sangria: 1.5 }, { texto: "Cerramos.", sangria: 1 }, { texto: "Sale.", sangria: 0 }, { texto: "CORTE A:", sangria: 4.5 }]);
check("Word con sangrías: personaje a 2,2\", paréntesis a 1,5\", diálogo a 1\", transición a 4,5\"",
  tipos(w).join("|") === "escena:INT. BAR - NOCHE|accion:Humo.|personaje:MOZO|parentesis:seco|dialogo:Cerramos.|accion:Sale.|transicion:CORTE A:", tipos(w));
check("Word: un texto en mayúsculas sin diálogo después no es personaje", tipos(F.deParrafos(["INT. A - DÍA", "SE APAGA TODO.", "", "Silencio."])).join("|") === "escena:INT. A - DÍA|accion:SE APAGA TODO.|accion:Silencio.");
check("Word vacío: un guion con una escena en blanco", F.deParrafos([]).elementos.length === 1);

// una planilla de guion con títulos de columna
let x = F.dePlanilla([["Guion de La función"], ["Esc.", "Int/Ext", "Lugar", "Momento", "Acción", "Personaje", "Diálogo", "Acotación"],
  ["1", "Int", "Cine", "Noche", "Rosa entra.", "", "", ""], ["1", "Int", "Cine", "Noche", "", "ROSA", "¿Hay alguien?", "bajito"],
  ["", "", "", "", "", "", "", ""], ["2", "Ext", "Calle", "Día", "Llueve.", "JUAN", "Vamos.", ""]]);
check("Excel con títulos: escenas armadas con Int/Ext + Lugar + Momento, una sola vez por escena",
  tipos(x).join("|") === "escena:INT. CINE - NOCHE|accion:Rosa entra.|personaje:ROSA|parentesis:bajito|dialogo:¿Hay alguien?|escena:EXT. CALLE - DÍA|accion:Llueve.|personaje:JUAN|dialogo:Vamos.", tipos(x));
check("Excel con títulos: el número de escena", x.elementos[0].numero === "1" && x.elementos[5].numero === "2", x.elementos.map((e) => e.numero));
x = F.dePlanilla([["Escena", "Descripción", "Diálogo"], ["INT. AUTO - NOCHE", "Maneja.", "ROSA: Llegamos tarde."], ["", "", "Frena de golpe."]]);
check("Excel: «Escena» con texto es el encabezado; «PERSONAJE: texto» en la columna de diálogo",
  tipos(x).join("|") === "escena:INT. AUTO - NOCHE|accion:Maneja.|personaje:ROSA|dialogo:Llegamos tarde.|accion:Frena de golpe.", tipos(x));
x = F.dePlanilla([["ROSA", "Hola."], ["JUAN", "Chau."], ["INT. PASILLO - DÍA", ""]]);
check("Excel sin títulos, dos columnas: PERSONAJE | diálogo", tipos(x).join("|") === "personaje:ROSA|dialogo:Hola.|personaje:JUAN|dialogo:Chau.|escena:INT. PASILLO - DÍA", tipos(x));
x = F.dePlanilla([["INT. CASA - DÍA"], ["Entra Rosa."]]);
check("Excel de una columna: renglones como párrafos", tipos(x).join("|") === "escena:INT. CASA - DÍA|accion:Entra Rosa.", tipos(x));
const hoja = F.elegirHoja([{ nombre: "Vacía", filas: [] }, { nombre: "Notas", filas: [["hola"]] }, { nombre: "Guion", filas: [["Personaje", "Diálogo"], ["A", "b"]] }]);
check("Excel con varias hojas: elige la que tiene títulos de guion", hoja.nombre === "Guion", hoja.nombre);
check("lo leído de Word/Excel pagina y se guarda en Fountain", F.paginar(w).paginas.length === 1 && /MOZO\n\(seco\)\nCerramos\./.test(F.aFountain(w)), F.aFountain(w));

/* 7 y 8: PDF (asíncrono) y storyboard */
(async () => {
  const bytes = await F.aPdf(PDFLib, Object.assign({}, largo, { titulo: "Larga", autor: "Alguien", credito: "Escrito por" }), { papel: "carta", numerarEscenas: true });
  const pdf = await PDFLib.PDFDocument.load(bytes);
  check("PDF: portada + una hoja por página del editor", pdf.getPageCount() === P.paginas.length + 1, [pdf.getPageCount(), P.paginas.length]);
  const [w, h] = [pdf.getPage(1).getWidth(), pdf.getPage(1).getHeight()];
  check("PDF: papel Carta (8,5 × 11\")", w === 612 && h === 792);
  check("PDF: el título del documento", pdf.getTitle() === "Larga");
  const a4 = await PDFLib.PDFDocument.load(await F.aPdf(PDFLib, largo, { papel: "a4" }));
  check("PDF A4 sin portada (sin título)", a4.getPageCount() === A4.paginas.length && Math.round(a4.getPage(0).getWidth()) === 595);
  const raro = await F.aPdf(PDFLib, { titulo: "Ω “comillas”", elementos: [E("escena", "INT. 東京 - NOCHE"), E("accion", "Emoji 🎬 y ñandú… listo.")] }, {});
  check("PDF: caracteres que Courier no tiene no lo rompen", raro.length > 500 && Buffer.from(raro.slice(0, 5)).toString() === "%PDF-");

  const texto = F.paraStoryboard(COMPLETO);
  const tecnico = GT.desglosar(texto, { detalle: "normal" });
  check("al storyboard: el título llega", GT.tituloDe(texto) === "La última función", GT.tituloDe(texto));
  check("al storyboard: las mismas escenas", tecnico.escenas.length === 2 && /PLAZA/.test(tecnico.escenas[0].encabezado), tecnico.escenas.map((e) => e.encabezado));
  const rosa = tecnico.escenas[0].planos.find((p) => /Treinta/.test(p.dialogo || ""));
  check("al storyboard: el diálogo con su personaje", rosa && /ROSA/.test(rosa.personaje), rosa);

  console.log((malos ? "FALLAN " + malos + " de " : "OK editor de guion: ") + (bien + malos) + " comprobaciones");
  process.exit(malos ? 1 : 0);
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
