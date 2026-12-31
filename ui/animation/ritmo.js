/* ══════════════════════════════════════════════════════════════════════════
   EL DIBUJO NUEVO ENTRA CON EL RITMO DE LA CAPA

   Animando a doses, «Cuadro vacío después del actual» (Alt+N) agregaba UN
   cuadro: había que sostener cada dibujo a mano. Y parado en la primera mitad
   de un sostenido, lo PARTÍA: 1 1 2 2 pasaba a 1 1 2 _ 2.

   Ahora el dibujo nuevo —y la copia, Alt+I— dura lo mismo que los que vienen,
   y entra cuando el actual termina. El ritmo se lee de la capa, no es un modo
   que haya que prender: si el dibujo actual dura 2, el siguiente también.

   Un sostenido LARGO no es un ritmo, es una pose quieta: después de una pausa
   de 12 cuadros nadie quiere otro de 12. Desde 5 cuadros se mira para atrás el
   último dibujo corto, y en el medio de la pausa se inserta donde se está, como
   siempre. En unos todo queda igual que antes.

   @module animation/ritmo
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const animation = LOW.animation = LOW.animation || {};
  const LARGO = 5;                 // desde acá es una pausa y no un ritmo

  /** Dónde entra el dibujo nuevo y cuántos cuadros dura. */
  function plan(layer, frame) {
    const dura = layer.holdLength(frame);
    if (!dura) return { cuadro: frame + 1, dura: 1 };
    if (dura < LARGO) return { cuadro: layer.holdStart(frame) + dura, dura };
    let f = layer.holdStart(frame) - 1;
    while (f >= 1 && (layer.cellAt(f) == null || layer.holdLength(f) >= LARGO)) f = layer.holdStart(f) - 1;
    return { cuadro: frame + 1, dura: f >= 1 ? layer.holdLength(f) : 1 };
  }

  /** Inserta y se para en el nuevo. Un solo paso de Deshacer. */
  function insertar(doc, copia) {
    const ly = doc.layer, lv = doc.level;
    if (!ly || !lv || ly.locked) return null;
    if (animation.trazoASalvo) animation.trazoASalvo.volcar(doc);   // antes de sacar la foto para Deshacer
    const p = plan(ly, doc.frame), origen = copia ? lv.byNumber(ly.cellAt(doc.frame)) : null;
    const antes = doc._snapshot([ly.id], [lv.id]);
    animation.exposures.insert(ly, p.cuadro, p.dura);
    // en unos, la celda vacía sigue siendo una celda vacía: el dibujo nace con
    // el primer trazo. Sostenida tiene que ser un dibujo, para que dure
    if (origen || p.dura > 1) {
      const nuevo = lv.addDrawing(lv.nextNumber(), origen ? origen.content : "");
      for (let i = 0; i < p.dura; i++) ly.setCell(p.cuadro + i, nuevo.number);
    }
    doc._histRange(origen ? "Insertar una copia" : "Insertar un cuadro vacío", antes, doc._snapshot([ly.id], [lv.id]));
    doc.touch(); doc.emit("level"); doc.emit("cells");
    doc.goTo(p.cuadro);
    return { ...p, copia: !!origen };
  }

  const NOMBRES = { 2: "a doses", 3: "a treses", 4: "a cuatros" };
  function aviso(r, desde) {
    const ritmo = NOMBRES[r.dura] ? " · dura " + r.dura + " cuadros, " + NOMBRES[r.dura] + " como venía" : "";
    return r.copia ? "Copia del cuadro " + desde + " en el " + r.cuadro + ritmo + " · retocala sin tocar el original"
      : "Cuadro vacío en el " + r.cuadro + ritmo + " · dibujá";
  }

  animation.ritmo = { LARGO, plan, insertar, aviso };
})(window);
