/* ══════════════════════════════════════════════════════════════════════════
   EL TRAZO QUEDA A SALVO AUNQUE SE CAMBIE DE CUADRO ENSEGUIDA

   MEDIDO en LOW 3.72.1: dibujar y apretar Alt+N dentro del cuarto de segundo
   siguiente PERDÍA el trazo; seis dibujos seguidos, seis perdidos. El lienzo
   se vuelca al documento 260 ms después de levantar el lápiz (dzMarkDirty, para
   no serializar la hoja en cada punto), y cambiar de cuadro la repintaba con
   lo que el documento tenía: todavía nada. Le pasaba a todo lo que mueve el
   cuadro por el documento: Alt+N, «,» «.», hojear, la línea de tiempo.

   Acá: antes de que el documento cambie de cuadro, de capa o de celdas, se
   vuelca lo pendiente. Tres cuidados, porque volcar de más es peor:
   · sólo si el cambio se hizo en ESTE documento, capa y cuadro: la hoja podría
     estar mostrando otra cosa;
   · si el dibujo cambió en el documento sin pasar por la hoja (una herramienta
     que escribe directo), la hoja es la vieja: no se la vuelca encima. Por eso
     se anota qué tenía el documento la última vez que los dos coincidieron;
   · nunca reproduciendo: ahí la hoja no acompaña al cuadro (se ven imágenes).

   @module animation/trazo-a-salvo
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const animation = LOW.animation = LOW.animation || {};
  const dz = () => (typeof DZ !== "undefined" ? DZ : null);
  let marca = null, volcando = false;
  let coincidian = "";      // el dibujo del documento cuando se pintó o se volcó la hoja
  const contenido = (doc) => {
    const c = doc && doc.drawing ? doc.drawing.content : "";
    return animation.drawingIsEmpty(c) ? "" : c;       // sin dibujo y dibujo vacío son lo mismo
  };

  function volcar(doc) {
    const d = dz();
    if (volcando || !d || !doc || d.doc !== doc || d.docPendiente !== doc || !marca) return false;
    if (marca.doc !== doc || marca.capa !== doc.layerId || marca.cuadro !== doc.frame || coincidian !== contenido(doc)) return false;
    if (d.playback && d.playback.playing) return false;
    volcando = true;
    try { global.dzDocCommit(); } finally { volcando = false; marca = null; }
    return true;
  }

  function envolver() {
    const orig = global.dzMarkDirty, P = animation.LowDoc && animation.LowDoc.prototype;
    if (typeof orig !== "function" || orig.__aSalvo || !P) return false;
    const env = function () {
      const doc = dz() && dz().doc;
      marca = doc ? { doc, capa: doc.layerId, cuadro: doc.frame } : null;
      return orig.apply(this, arguments);
    };
    env.__aSalvo = true;
    global.dzMarkDirty = env;
    for (const nombre of ["dzCanvasSet", "dzDocCommit"]) {
      const f = global[nombre];
      const sincronizar = function () {
        const r = f.apply(this, arguments);
        coincidian = contenido(dz() && dz().doc);
        return r;
      };
      global[nombre] = Object.assign(sincronizar, f);
    }
    for (const nombre of ["goTo", "selectLayer", "apply", "applySelectedTiming", "createBlankDrawing"]) {
      const metodo = P[nombre];
      if (typeof metodo !== "function") continue;
      P[nombre] = function () { volcar(this); return metodo.apply(this, arguments); };
    }
    return true;
  }

  animation.trazoASalvo = { volcar, envolver };
  envolver();
})(window);
