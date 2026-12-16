/* ══ TRAMO ACTIVO DE LA LÍNEA DE TIEMPO y COPIAR Y PEGAR UN CUADRO ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* == TRAMO ACTIVO DE LA LINEA DE TIEMPO =====================================
   De que cuadro a que cuadro se anima. Lo de afuera se atenua y no entra ni en
   la reproduccion ni en el export. El modelo ya guardaba In/Out y el transporte
   los respetaba, pero solo se podian escribir a mano en dos casilleros: aca se
   agarran y se arrastran sobre la regla, como en Toon Boom y OpenToonz. */

/** El tramo vigente, resuelto: Out en 0 significa "hasta donde llegue". */
function dzRangoActual(largoVisible) {
  const sc = DZ.doc && DZ.doc.scene;
  const ultimo = Math.max(1, (sc && sc.lastFrame()) || 1, largoVisible ? 0 : 0);
  if (!sc) return { in: 1, out: ultimo, abierto: true };
  const abierto = !(sc.range.out > 0);
  return { in: Math.max(1, sc.range.in || 1),
           out: abierto ? ultimo : Math.max(1, sc.range.out),
           abierto };
}

/** Fija el tramo y lo deja escrito en los dos lados: modelo y casilleros. */
function dzRangoSet(desde, hasta, opciones) {
  const sc = DZ.doc && DZ.doc.scene;
  if (!sc) return;
  const ultimo = Math.max(1, sc.lastFrame() || 1);
  let a = Math.max(1, Math.round(desde));
  let z = Math.max(1, Math.round(hasta));
  if (a > z) { const tmp = a; a = z; z = tmp; }        // cruzarlos no rompe nada
  sc.range.in = a;
  // guardar el Out tal cual: si coincide con el final de la escena se deja
  // abierto (0), asi la zona sigue creciendo cuando la escena crece.
  sc.range.out = (z >= ultimo && (opciones && opciones.abierto !== false)) ? 0 : z;
  if ($("#tlIn")) $("#tlIn").value = sc.range.in;
  if ($("#tlOut")) $("#tlOut").value = sc.range.out;
  DZ.doc.touch(); DZ.doc.emit("frame");
  dzTlGridRender();
  dzMarkDirty();
}

/** Arrastrar una manija de la regla. */
function dzRangoDrag(e, borde) {
  if (!DZ.doc) return;
  e.preventDefault(); e.stopPropagation();
  const cols = $("#dzTlgCols");
  const pointerId = e.pointerId;
  const tramo = dzRangoActual();
  const frameDesdeX = (clientX) => {
    const caja = cols.getBoundingClientRect();
    const primera = cols.querySelector(".dz-tlg-col");
    const ancho = primera ? primera.getBoundingClientRect().width : 22;
    return Math.max(1, Math.floor((clientX - caja.left + cols.scrollLeft) / Math.max(1, ancho)) + 1);
  };
  const mover = ev => {
    if (ev.pointerId !== pointerId) return;
    const f = frameDesdeX(ev.clientX);
    const a = borde === "in" ? f : tramo.in;
    const z = borde === "in" ? tramo.out : f;
    // arrastrar el Out lo fija: si no, moverlo al final lo dejaria abierto y
    // pareceria que el arrastre no hizo nada.
    dzRangoSet(a, z, { abierto: false });
  };
  const soltar = ev => {
    if (ev.pointerId != null && ev.pointerId !== pointerId) return;
    document.removeEventListener("pointermove", mover);
    document.removeEventListener("pointerup", soltar);
    document.removeEventListener("pointercancel", soltar);
    const t = dzRangoActual();
    dzSetStatus("Tramo activo: F" + t.in + " a F" + t.out + " \u00b7 " +
      (t.out - t.in + 1) + " cuadros \u00b7 doble clic en la regla para volver a toda la escena");
  };
  document.addEventListener("pointermove", mover);
  document.addEventListener("pointerup", soltar);
  document.addEventListener("pointercancel", soltar);
}

/** Devolver el tramo a toda la escena. */
function dzRangoTodo() {
  const sc = DZ.doc && DZ.doc.scene;
  if (!sc) return;
  sc.range.in = 1; sc.range.out = 0;
  if ($("#tlIn")) $("#tlIn").value = 1;
  if ($("#tlOut")) $("#tlOut").value = 0;
  DZ.doc.touch(); DZ.doc.emit("frame");
  dzTlGridRender(); dzMarkDirty();
  dzSetStatus("Tramo activo: toda la escena");
}

/* == COPIAR Y PEGAR UN CUADRO ===============================================
   El gesto mas usado de la animacion tradicional: copiar el dibujo y hacer el
   siguiente encima de la copia.

   Pegar crea un dibujo NUEVO con el mismo contenido, no una segunda exposicion
   del mismo: si compartieran dibujo, retocar uno cambiaria los dos y no se
   podria animar. Para compartir esta el sostener (la manija de la hoja de
   tiempos), que es otra cosa. */

function dzCuadroCopiar() {
  if (!DZ.doc) return false;
  dzDocCommit();                       // lo que este en la mesa, primero adentro
  const dibujo = DZ.doc.drawing;
  if (!dibujo) { dzSetStatus("Este cuadro no tiene dibujo para copiar"); return true; }
  DZ.clipCuadro = { numero: dibujo.number, contenido: dibujo.content || "",
                    desde: DZ.doc.frame, capa: DZ.doc.layerId,
                    ultimoDestino: DZ.doc.frame };
  dzSetStatus("Cuadro F" + DZ.doc.frame + " copiado \u00b7 Ctrl+V lo pega en el siguiente");
  return true;
}

function dzCuadroPegar() {
  if (!DZ.doc) return false;
  const clip = DZ.clipCuadro;
  if (!clip) { dzSetStatus("Todav\u00eda no copiaste ning\u00fan cuadro (Ctrl+C)"); return true; }
  const capa = DZ.doc.layer;
  if (!capa) { dzSetStatus("No hay capa activa"); return true; }
  if (capa.locked) { dzSetStatus("La capa est\u00e1 bloqueada"); return true; }

  // Si seguis parado donde dejo el ultimo pegado, el destino es el cuadro
  // siguiente: asi Ctrl+V repetido va encadenando copias, que es como se hace
  // una tira para ir modificandola. Si te moviste vos, pega donde estas.
  const destino = DZ.doc.frame === clip.ultimoDestino ? DZ.doc.frame + 1 : DZ.doc.frame;

  dzDocCommit();
  const copia = DZ.doc.duplicateDrawing(clip.numero);
  if (!copia) { dzSetStatus("No se pudo copiar ese dibujo"); return true; }
  DZ.doc.setCell(destino, copia.number, capa.id);
  DZ.doc.goTo(destino);
  clip.ultimoDestino = destino;
  dzMarkDirty();
  dzSetStatus("Pegado en F" + destino + " como dibujo " + copia.number +
    " \u00b7 es una copia aparte: retocarla no toca el original");
  return true;
}
