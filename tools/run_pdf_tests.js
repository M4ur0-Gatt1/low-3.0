/* PRUEBAS DEL EDITOR PDF (modelo, sin interfaz): node tools/run_pdf_tests.js

   Arma un PDF de prueba con pdf-lib (texto, rectángulo, imagen, formulario),
   lo edita con LOW.pdf.contenido / LOW.pdf.documento, lo guarda, lo vuelve a
   abrir y verifica con pdf.js (el mismo que dibuja en la app) que:
   1. se leen los objetos: el texto con su contenido, el rectángulo con su color;
   2. mover / recolorear un trazo deja el resto del programa intacto;
   3. borrar una palabra no corre a la que sigue en la misma línea;
   4. mover un texto conserva su fuente original y su posición nueva;
   5. reescribir un texto pone el texto nuevo (fuente estándar) y saca el viejo;
   6. objetos nuevos (rect, elipse, texto con acentos, imagen) se agregan;
   7. anotaciones de verdad (Highlight, Ink, FreeText, nota) con apariencia,
      se mueven, se recolorean y se borran;
   8. páginas: rotar, duplicar, mover, borrar, insertar en blanco, unir, extraer;
   9. formularios: leer y llenar campos;
   10. un programa con «'» y «"», TJ con ajustes, q/Q sin cerrar y una imagen
       en línea se interpreta sin romperse. */
"use strict";
const path = require("path");
const { pathToFileURL } = require("url");
const PDFLib = require("../ui/vendor/pdf/pdf-lib.min.js");
const C = require("../ui/pdf/pdf-contenido.js");
const { DocPDF } = require("../ui/pdf/pdf-documento.js");

let fallas = 0, pruebas = 0;
function ok(cond, msg, dato) { pruebas++; if (!cond) { fallas++; console.error("✗ " + msg + (dato !== undefined ? " :: " + JSON.stringify(dato) : "")); } else console.log("✓ " + msg); }
const cerca = (a, b, t = 0.6) => Math.abs(a - b) <= t;

let pdfjs;
async function textos(bytes) {
  if (!pdfjs) {
    pdfjs = await import(pathToFileURL(path.join(__dirname, "../ui/vendor/pdf/pdf.min.mjs.js")).href);
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(__dirname, "../ui/vendor/pdf/pdf.worker.min.mjs.js")).href;
  }
  const tarea = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0,
    standardFontDataUrl: path.join(__dirname, "../ui/vendor/pdf/standard_fonts").split(path.sep).join("/") + "/" });
  const doc = await tarea.promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const tc = await p.getTextContent();
    const ops = await p.getOperatorList();
    const anots = await p.getAnnotations();
    out.push({ items: tc.items.filter((t) => t.str.trim()).map((t) => ({ s: t.str, x: t.transform[4], y: t.transform[5], f: t.fontName })), nops: ops.fnArray.length, anots, rot: p.rotate, w: p.view[2] });
  }
  await tarea.destroy();
  return out;
}

async function base() {
  const d = await PDFLib.PDFDocument.create();
  const p = d.addPage([400, 300]);
  const helv = await d.embedFont(PDFLib.StandardFonts.TimesRoman);
  p.drawText("Hola mundo", { x: 40, y: 250, size: 20, font: helv });
  p.drawText("Segunda linea", { x: 40, y: 220, size: 12, font: helv });
  p.drawRectangle({ x: 50, y: 50, width: 100, height: 60, color: PDFLib.rgb(1, 0, 0) });
  // imagen PNG 2×2
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");
  const img = await d.embedPng(png);
  p.drawImage(img, { x: 250, y: 50, width: 80, height: 80 });
  const form = d.getForm();
  const campo = form.createTextField("nombre"); campo.setText("Ana"); campo.addToPage(p, { x: 200, y: 200, width: 150, height: 24 });
  const casilla = form.createCheckBox("acepto"); casilla.addToPage(p, { x: 200, y: 170, width: 16, height: 16 });
  d.addPage([400, 300]).drawText("Pagina dos", { x: 40, y: 250, size: 14, font: helv });
  return d.save({ useObjectStreams: false });
}

(async () => {
  const bytes0 = await base();

  // 1. leer objetos
  let doc = await DocPDF.abrir(bytes0);
  let a = doc.analizar(0);
  const txt = a.objetos.filter((o) => o.tipo === "texto");
  const rect = a.objetos.find((o) => o.tipo === "trazo" && o.relleno && o.relleno[0] === 1 && o.relleno[1] === 0);
  const imagen = a.objetos.find((o) => o.tipo === "imagen");
  ok(txt.some((o) => o.texto === "Hola mundo"), "lee el texto «Hola mundo»", txt.map((o) => o.texto));
  ok(rect && cerca(rect.caja[0], 50) && cerca(rect.caja[1], 50) && cerca(rect.caja[2], 150) && cerca(rect.caja[3], 110), "el rectángulo rojo con su caja", rect && rect.caja);
  ok(imagen && cerca(imagen.caja[0], 250) && cerca(imagen.caja[3], 130), "la imagen con su caja", imagen && imagen.caja);
  const hola = txt.find((o) => o.texto === "Hola mundo");
  ok(hola && cerca(hola.caja[0], 40) && hola.caja[2] > 120 && hola.caja[2] < 160, "el ancho del texto sale de las métricas de la fuente", hola && hola.caja);
  ok(a.grupos.some((g) => g.texto === "Hola mundo"), "agrupa el texto en una línea", a.grupos.map((g) => g.texto));

  // 2. mover y recolorear el rectángulo
  doc.editar(0, [{ id: rect.id, transformar: [1, 0, 0, 1, 30, 20], relleno: [0, 0, 1] }]);
  a = doc.analizar(0);
  const r2 = a.objetos.find((o) => o.tipo === "trazo" && o.caja && cerca(o.caja[0], 80));
  ok(r2 && cerca(r2.caja[1], 70) && cerca(r2.caja[2], 180), "el rectángulo se movió 30,20", r2 && r2.caja);
  ok(a.objetos.some((o) => o.tipo === "texto" && o.texto === "Hola mundo"), "el texto sigue intacto tras editar el rectángulo");
  let bytes = await doc.guardar();
  let t = await textos(bytes);
  ok(t[0].items.some((i) => i.s === "Hola mundo" && cerca(i.x, 40) && cerca(i.y, 250)), "pdf.js sigue leyendo el texto en su lugar", t[0].items);

  // 3. borrar un texto armado letra por letra no corre al resto
  {
    const d = await PDFLib.PDFDocument.create(); const p = d.addPage([300, 200]);
    const f = await d.embedFont(PDFLib.StandardFonts.Helvetica);
    p.drawText("x", { x: 0, y: 0, size: 1, font: f }); // para tener la fuente en recursos
    const doc3 = await DocPDF.abrir(await d.save());
    const fn = Object.keys(doc3._recursos(0).fuentes)[0];
    const prog = `BT /${fn} 12 Tf 20 100 Td (Uno) Tj (Dos) Tj [(T) 120 (res)] TJ ET`;
    doc3.ponerContenido(0, prog);
    const an = doc3.analizar(0);
    const dos = an.objetos.find((o) => o.texto === "Dos");
    ok(!!dos, "lee tres pedazos de texto en una línea", an.objetos.map((o) => o.texto));
    ok(an.grupos.length === 1 && /^UnoDosT\s?res$/.test(an.grupos[0].texto), "los junta en un grupo", an.grupos.map((g) => g.texto));
    const tresAntes = an.objetos.find((o) => o.texto.startsWith("T") && o.texto.endsWith("res"));
    doc3.editar(0, [{ id: dos.id, borrar: true }]);
    const tt = await textos(await doc3.guardar());
    const tres = tt[0].items.find((i) => /res/.test(i.s));
    ok(!tt[0].items.some((i) => /Dos/.test(i.s)), "«Dos» se borró", tt[0].items);
    ok(tres && cerca(tres.x, C.mat.mul(tresAntes.tm, tresAntes.ctm)[4], 0.5), "«Tres» quedó donde estaba", { tres, antes: tresAntes.tm });

    // 4. mover «Uno» conserva la fuente original
    const doc4 = await DocPDF.abrir(await doc3.guardar());
    const uno = doc4.analizar(0).objetos.find((o) => o.texto === "Uno");
    doc4.editar(0, [{ id: uno.id, transformar: [1, 0, 0, 1, 0, -40], relleno: [0, 0.5, 0] }]);
    const an4 = doc4.analizar(0);
    const uno4 = an4.objetos.find((o) => o.texto === "Uno");
    ok(uno4 && cerca(C.mat.mul(uno4.tm, uno4.ctm)[5], 60) && uno4.fuente === fn, "«Uno» bajó 40 con su fuente", uno4 && { tm: uno4.tm, f: uno4.fuente });
    ok(uno4 && String(uno4.relleno) === "0,0.5,0", "y cambió de color", uno4 && uno4.relleno);
    const t4 = await textos(await doc4.guardar());
    const tres4 = t4[0].items.find((i) => /res/.test(i.s));
    ok(tres4 && cerca(tres4.x, tres.x, 0.5) && cerca(tres4.y, 100), "lo que seguía en la línea no se movió", tres4);
  }

  // 5. reescribir un texto
  doc = await DocPDF.abrir(bytes);
  a = doc.analizar(0);
  const seg = a.objetos.find((o) => o.texto === "Segunda linea");
  const fnew = doc.fuenteEstandar(0, C ? seg.fuenteBase : "Helvetica");
  a = doc.analizar(0);
  const seg2 = a.objetos.find((o) => o.texto === "Segunda linea");
  doc.editar(0, [{ id: seg2.id, texto: { fuente: fnew, hex: doc.codificar(seg2.fuenteBase, "Línea reescrita ñ"), tam: 12 } }]);
  a = doc.analizar(0);
  ok(a.objetos.some((o) => o.texto === "Línea reescrita ñ"), "el texto nuevo se lee con acentos", a.objetos.filter((o) => o.tipo === "texto").map((o) => o.texto));
  ok(!a.objetos.some((o) => o.texto === "Segunda linea"), "el texto viejo ya no está");
  t = await textos(await doc.guardar());
  ok(t[0].items.some((i) => i.s === "Línea reescrita ñ" && cerca(i.x, 40) && cerca(i.y, 220)), "pdf.js lo lee en el mismo lugar", t[0].items);

  // 6. objetos nuevos
  const fh = doc.fuenteEstandar(0, "Helvetica");
  const im = await doc.agregarImagen(0, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64"), true);
  doc.editar(0, [], [C.nuevo.rect(10, 10, 30, 30, { relleno: [0, 1, 0], trazo: [0, 0, 0], lw: 2 }), C.nuevo.elipse(200, 150, 20, 10, { trazo: [1, 0, 1], lw: 1 }),
    C.nuevo.texto(10, 280, { fuente: fh, tam: 10, relleno: [0, 0, 0], hex: doc.codificar("Helvetica", "Acción €") }), C.nuevo.imagen(im.nombre, 300, 200, 40, 40)].join("\n"));
  a = doc.analizar(0);
  ok(a.objetos.some((o) => o.tipo === "trazo" && cerca(o.caja[0], 9) && cerca(o.caja[2], 41)), "rectángulo nuevo con su trazo", a.objetos.filter((o) => o.tipo === "trazo").map((o) => o.caja));
  ok(a.objetos.some((o) => o.tipo === "texto" && o.texto === "Acción €"), "texto nuevo con acentos y euro");
  ok(a.objetos.filter((o) => o.tipo === "imagen").length === 2, "imagen nueva");
  t = await textos(await doc.guardar());
  ok(t[0].items.some((i) => i.s === "Acción €"), "pdf.js lee el texto nuevo", t[0].items.map((i) => i.s));

  // 7. anotaciones
  const hi = doc.crearAnotacion(0, { tipo: "Highlight", color: [1, 1, 0], quads: [[40, 245, 150, 268]], contenido: "ojo" });
  const ink = doc.crearAnotacion(0, { tipo: "Ink", color: [0, 0, 1], ancho: 2, trazos: [[[10, 10], [20, 30], [40, 20]]] });
  const ft = doc.crearAnotacion(0, { tipo: "FreeText", caja: [200, 100, 360, 140], contenido: "Comentario largo que tiene que partirse en renglones", tam: 10, color: [1, 0, 0], borde: true });
  doc.crearAnotacion(0, { tipo: "Text", caja: [370, 270], contenido: "una nota" });
  doc.crearAnotacion(0, { tipo: "Line", linea: [10, 150, 100, 180], flecha: true, color: [1, 0, 0], ancho: 2 });
  let ans = doc.anotaciones(0);
  ok(ans.length === 5 && ans.every((x) => x.propia), "cinco anotaciones propias", ans.map((x) => x.tipo));
  doc.transformarAnotacion(0, hi, [1, 0, 0, 1, 0, -30]);
  doc.editarAnotacion(0, ft, { contenido: "Corto", color: [0, 0.5, 0] });
  doc.borrarAnotacion(0, ink);
  ans = doc.anotaciones(0);
  const hi2 = ans.find((x) => x.tipo === "Highlight");
  ok(ans.length === 4 && hi2 && cerca(hi2.caja[1], 215), "movida y borrada", ans.map((x) => [x.tipo, x.caja]));
  ok(ans.find((x) => x.tipo === "FreeText").contenido === "Corto", "el cuadro de texto cambió");
  bytes = await doc.guardar();
  t = await textos(bytes);
  const tipos = t[0].anots.map((x) => x.subtype).sort();
  ok(["FreeText", "Highlight", "Line", "Text"].every((x) => tipos.includes(x)), "pdf.js ve las anotaciones", tipos);
  ok(t[0].anots.filter((x) => x.subtype !== "Widget").every((x) => x.hasAppearance), "todas con apariencia propia", t[0].anots.map((x) => [x.subtype, x.hasAppearance]));

  // 8. páginas
  doc = await DocPDF.abrir(bytes);
  doc.rotar([0], 90);
  await doc.duplicar(1);
  ok(doc.paginas === 3, "duplicada: tres páginas");
  doc.mover(2, 0);
  doc.insertarBlanco(1, 200, 200);
  ok(doc.paginas === 4 && doc.info(1).ancho === 200, "página en blanco insertada");
  const n = await doc.insertarPDF(4, bytes0);
  ok(n === 2 && doc.paginas === 6, "se unió otro PDF");
  doc.borrarPaginas([1, 5]);
  bytes = await doc.guardar();
  t = await textos(bytes);
  ok(t.length === 4 && t[0].items[0].s === "Pagina dos" && t[1].rot === 90 && t[3].items[0].s === "Hola mundo", "orden, rotación y borrado", t.map((p) => [p.items[0] && p.items[0].s, p.rot]));
  const ext = await doc.extraer([2]);
  t = await textos(ext);
  ok(t.length === 1 && t[0].items[0].s === "Pagina dos", "extraer una página", t.map((p) => p.items.map((i) => i.s)));
  let err = null; try { doc.borrarPaginas([0, 1, 2, 3]); } catch (e) { err = e; }
  ok(!!err, "no deja un PDF sin páginas");

  // 9. formularios
  doc = await DocPDF.abrir(bytes0);
  const campos = doc.campos();
  ok(campos.length === 2 && campos[0].nombre === "nombre" && campos[0].valor === "Ana" && campos[0].widgets[0].pagina === 0, "lee los campos", campos);
  doc.ponerCampo("nombre", "Beatriz Núñez"); doc.ponerCampo("acepto", true);
  const doc9 = await DocPDF.abrir(await doc.guardar());
  const c9 = doc9.campos();
  ok(c9[0].valor === "Beatriz Núñez" && c9[1].valor === true, "guarda lo llenado", c9.map((c) => c.valor));

  // 10. programa raro
  const raro = "q 1 0 0 1 10 10 cm\n% comentario (con paréntesis\nBT /F9 10 Tf 12 TL 0 0 Td (a\\)b\\050) Tj (dos) ' 1 2 (tres) \" [<0041> -250 (B)] TJ ET\n" +
    "0.5 g 0 0 m 10 0 l 10 10 5 15 0 10 c h f\n0 0 10 10 re W n\nBI /W 1 /H 1 /CS /G /BPC 8 ID \x00 EI\n/F1 gs q 2 0 0 2 0 0 cm 0 0 1 1 re S";
  const r = C.analizar(raro, {});
  const tx = r.objetos.filter((o) => o.tipo === "texto").map((o) => o.texto);
  ok(tx.join("|") === "a)b(|dos|tres|A B", "cadenas con escapes, ' y \" y TJ", tx);
  ok(r.objetos.filter((o) => o.tipo === "trazo").length === 2 && r.objetos.some((o) => o.tipo === "imagen"), "trazos (sin el recorte) e imagen en línea", r.objetos.map((o) => o.tipo));
  ok(!r.equilibrado, "detecta q sin cerrar");
  const ed = C.editar(raro, r, [{ id: r.objetos[1].id, borrar: true }], "0 0 5 5 re f");
  ok(/^q\n/.test(ed) && ed.endsWith("0 0 5 5 re f\n") && C.analizar(ed, {}).objetos.filter((o) => o.tipo === "texto").length === 4, "al agregar, envuelve el original en q…Q", ed.slice(-40));
  const ed2 = C.analizar(ed, {});
  ok(!ed2.objetos.some((o) => o.texto === "dos") && ed2.objetos.some((o) => o.texto === "tres"), "borrar con «'» conserva el salto de línea");
  const tres2 = ed2.objetos.find((o) => o.texto === "tres"), tres1 = r.objetos.find((o) => o.texto === "tres");
  ok(String(tres2.tm) === String(tres1.tm), "«tres» sigue en su renglón", [tres1.tm, tres2.tm]);

  console.log(`\n${pruebas - fallas}/${pruebas} pruebas del editor PDF`);
  process.exit(fallas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
