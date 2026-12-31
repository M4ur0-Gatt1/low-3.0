/* ══════════════════════════════════════════════════════════════════════════
   LOS CONTADORES DE CUADRO DICEN LA VERDAD

   MEDIDO en LOW 3.72.1, animando una pelota de seis dibujos: parado en el
   cuadro 6 de 6, la barra de estado decía «cuadro 1/1» y la pestaña de la
   línea de tiempo «1 / 1». Los dos saben leer el documento, pero nadie les
   avisaba al cambiar de cuadro ni al sumar dibujos: quedaban con el número de
   cuando se abrió. Al lado, la línea de tiempo decía «7 cuadro(s)» en un
   documento de uno: contaba los seis casilleros vacíos que dibuja de más.

   Acá: cada vez que el documento avisa un cambio de cuadro o de celdas, se
   vuelven a escribir los tres, una sola vez por tanda.

   @module animation/contadores-de-cuadro
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const animation = LOW.animation = LOW.animation || {};
  const dz = () => (typeof DZ !== "undefined" ? DZ : null);
  const MOTIVOS = new Set(["frame", "cells", "level", "layer", "document"]);

  const texto = (n) => n + (n === 1 ? " cuadro" : " cuadros");
  function pintar() {
    const d = dz();
    if (!d || !d.doc) return;
    if (typeof global.dzSbFrame === "function") global.dzSbFrame();
    const total = d.doc.scene.lastFrame() || 1;
    const dato = document.querySelector("#dzTlPestania .dz-tlp-dato");
    if (dato && d.doc.scene.lastFrame()) dato.textContent = d.doc.frame + " / " + total;
    const info = document.querySelector("#tlInfo");
    if (info) info.textContent = texto(total);
  }

  let pendiente = false;
  function pedir() {
    if (pendiente) return;
    pendiente = true;
    // setTimeout y no requestAnimationFrame: ése se detiene con la ventana tapada
    global.setTimeout(() => { pendiente = false; pintar(); }, 0);
  }

  function envolver() {
    const P = animation.LowDoc && animation.LowDoc.prototype;
    if (!P || P.emit.__contadores) return false;
    const emit = P.emit;
    P.emit = function (motivo) {
      const r = emit.apply(this, arguments);
      const d = dz();
      if (d && d.doc === this && MOTIVOS.has(motivo)) pedir();
      return r;
    };
    P.emit.__contadores = true;
    return true;
  }

  animation.contadoresDeCuadro = { pintar, texto, envolver };
  envolver();
})(window);
