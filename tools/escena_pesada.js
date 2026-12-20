/* La escena de referencia pesada de la fase 4 (CAMINO_ESTABILIDAD).

   Un corto de 10 segundos: 3 capas x 240 cuadros a 24 fps, dibujos en dos
   (120 por capa), 100 trazos por dibujo (300 por cuadro) y una pista de sonido.
   Cada trazo es una cinta rellena de 32 puntos por lado, como la que deja el
   pincel. El contenido sale siempre igual: no usa azar.

   La usa tools/check_escena_pesada_ui.js (se arma dentro de la página con la
   misma función) y también se puede escribir como archivo para abrirla en la
   app real y medir ahí:

       node tools/escena_pesada.js escena-pesada.low
*/
"use strict";

function escenaPesada(animation, opciones) {
  const o = Object.assign({ capas: 3, cuadros: 240, enDos: true, trazos: 100, puntos: 32 }, opciones || {});
  const sc = new animation.Scene({ name: "Escena pesada de referencia", fps: 24, width: 1920, height: 1080 });
  // ruido determinista: el mismo número da siempre el mismo trazo
  const r = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const f1 = (v) => Math.round(v * 10) / 10;
  const cinta = (semilla) => {
    const x0 = 80 + r(semilla) * 1760, y0 = 60 + r(semilla + 1) * 960;
    const largo = 80 + r(semilla + 2) * 320, giro = r(semilla + 3) * Math.PI * 2, curva = (r(semilla + 4) - 0.5) * 0.08;
    const ancho = 1.2 + r(semilla + 5) * 4;
    const ida = [], vuelta = [];
    let x = x0, y = y0, a = giro;
    for (let i = 0; i < o.puntos; i++) {
      const t = i / (o.puntos - 1), w = ancho * Math.sin(Math.PI * (0.15 + 0.7 * t));
      const nx = -Math.sin(a), ny = Math.cos(a);
      ida.push(f1(x + nx * w) + " " + f1(y + ny * w));
      vuelta.push(f1(x - nx * w) + " " + f1(y - ny * w));
      x += Math.cos(a) * largo / o.puntos; y += Math.sin(a) * largo / o.puntos; a += curva;
    }
    return "<path d=\"M" + ida.join(" L") + " L" + vuelta.reverse().join(" L") + " Z\" fill=\"#1d1d1f\"/>";
  };
  const dibujo = (capa, n) => {
    let s = "";
    for (let t = 0; t < o.trazos; t++) s += cinta(capa * 100003 + n * 1009 + t * 17);
    return "<g data-low-art=\"colour\"></g><g data-low-art=\"line\">" + s + "</g>";
  };
  for (let c = 0; c < o.capas; c++) {
    const lv = sc.addLevel("Nivel " + (c + 1));
    const ly = sc.addLayer(lv.id, ["Fondo", "Personaje", "Efectos"][c] || "Capa " + (c + 1));
    for (let f = 1; f <= o.cuadros; f++) {
      const n = o.enDos ? Math.ceil(f / 2) : f;
      if (!lv.byNumber(n)) lv.addDrawing(n, dibujo(c, n));
      ly.setCell(f, n);
    }
  }
  const doc = new animation.LowDoc(sc);
  doc.layerId = sc.layers[0].id;
  // la pista de sonido: lo que guarda un .low es su onda (un pico por cuadro)
  if (animation.AudioTrack) {
    doc.audio = new animation.AudioTrack(doc).fromJSON({ name: "referencia.wav", offset: 0, muted: false, volume: 1,
      peaks: Array.from({ length: o.cuadros }, (_, i) => Math.round((0.2 + 0.7 * Math.abs(Math.sin(i / 5)) * r(i + 7)) * 100) / 100) });
  }
  doc.dirty = false;
  return doc;
}

module.exports = { escenaPesada, escenaPesadaFuente: escenaPesada.toString() };

if (require.main === module) {
  const fs = require("fs"), path = require("path");
  const salida = process.argv[2];
  if (!salida) { console.error("uso: node tools/escena_pesada.js ARCHIVO.low"); process.exit(2); }
  const root = path.resolve(__dirname, "..");
  global.window = global; global.self = global;
  for (const rel of ["ui/animation/palette.js", "ui/animation/coloring.js", "ui/animation/scene-model.js",
    "ui/animation/exposures.js", "ui/animation/onion.js", "ui/animation/document.js", "ui/animation/audio.js"]) {
    require(path.join(root, rel));
  }
  const doc = escenaPesada(global.LOW.animation);
  const texto = JSON.stringify(doc.toJSON(), null, 1);
  fs.writeFileSync(salida, texto);
  console.log("escrita %s: %s MB", salida, (texto.length / 1048576).toFixed(1));
}
