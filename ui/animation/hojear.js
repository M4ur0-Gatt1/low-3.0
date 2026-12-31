/* ══════════════════════════════════════════════════════════════════════════
   HOJEAR, Y REPETIR SÓLO LO ELEGIDO

   Revisar el movimiento es la mitad del trabajo de animar a mano, y en LOW
   había dos formas: ir de dibujo en dibujo con Alt+, y Alt+. —dos teclas, con
   la mano que tiene el lápiz— o reproducir la escena entera.

   1. HOJEAR (tecla 1, MANTENER). Lo que se hace con las hojas entre los dedos:
      anterior → actual → siguiente → actual…, saltando los sostenidos y sin
      papel cebolla. Al soltar se vuelve al cuadro donde se estaba dibujando.
      Un toque corto es un vistazo al dibujo anterior. Apoyar el lápiz también
      corta: el trazo cae en el cuadro de siempre, nunca en un vecino. Desde el
      menú (sin tecla que soltar) da dos vueltas y vuelve solo.

   2. REPETIR LOS CUADROS ELEGIDOS (Shift+Enter). Reproduce en bucle el rango
      elegido en la línea de tiempo, con el audio en su lugar. No toca In ni
      Out, que mandan en la exportación, ni la opción de bucle: al parar queda
      todo como estaba. Enter sigue reproduciendo la escena entera.

   @module animation/hojear
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const animation = LOW.animation = LOW.animation || {};
  const dz = () => (typeof DZ !== "undefined" ? DZ : null);
  const avisar = (t) => { if (typeof global.dzSetStatus === "function") global.dzSetStatus(t); };
  const PASO_MS = 170, VUELTAS_MENU = 2;

  /* ── lo puro ────────────────────────────────────────────────────────────── */
  /** Los cuadros que se muestran, en orden, empezando por el vecino. */
  function secuencia(layer, frame) {
    const vecino = (dir) => animation.exposures.nextDrawingFrame(layer, frame, dir);
    const antes = vecino(-1), despues = vecino(1);
    if (antes == null && despues == null) return [];
    if (antes == null) return [despues, frame];
    if (despues == null) return [antes, frame];
    return [antes, frame, despues, frame];
  }
  /** El tramo a repetir, o null si no hay dos cuadros elegidos. */
  function tramoDe(sel) {
    if (!sel) return null;
    const a = Math.max(1, Math.min(sel.from, sel.to)), b = Math.max(sel.from, sel.to);
    return b > a ? { in: a, out: b } : null;
  }

  /* ── hojear ─────────────────────────────────────────────────────────────── */
  let ultima = null;      // la última tecla apretada: la que hay que soltar
  // los punteros apoyados, por su número: un dedo que se levanta no puede hacer
  // creer que se levantó el lápiz
  const apoyados = new Set();
  const plumaAbierta = () => typeof PEN !== "undefined" && !!PEN;
  const volcar = (doc) => { if (animation.trazoASalvo) animation.trazoASalvo.volcar(doc); };
  let vivo = null;

  function terminar() {
    if (!vivo) return false;
    const v = vivo; vivo = null;
    global.clearInterval(v.reloj);
    if (animation.cebollaAlReproducir) animation.cebollaAlReproducir.marcar(false);
    v.doc.goTo(v.desde);          // también si ya no es el documento activo: no puede quedar en un vecino
    return true;
  }
  function empezar() {
    const d = dz(), doc = d && d.doc;
    if (vivo) { avisar("Hojeando · soltá la tecla para volver al cuadro " + vivo.desde); return true; }
    if (!doc || !doc.layer) { avisar("Hojear: abrí un documento con dibujos"); return false; }
    if (apoyados.size) return false;               // a mitad de un trazo no se cambia de cuadro
    if (plumaAbierta()) { avisar("Terminá el trazado de la Pluma (Enter) y después hojeá"); return false; }
    if (d.playback && d.playback.playing) d.playback.stop();
    const cuadros = secuencia(doc.layer, doc.frame);
    if (!cuadros.length) { avisar("Hojear: esta capa no tiene un dibujo anterior ni uno siguiente"); return false; }
    volcar(doc);
    vivo = { doc, desde: doc.frame, cuadros, i: 0, tecla: ultima, reloj: 0 };
    if (animation.cebollaAlReproducir) animation.cebollaAlReproducir.marcar(true);
    doc.goTo(cuadros[0]);
    vivo.reloj = global.setInterval(() => {
      if (!vivo) return;
      if (dz().doc !== vivo.doc) return terminar();
      vivo.i++;
      if (!vivo.tecla && vivo.i >= vivo.cuadros.length * VUELTAS_MENU) return terminar();
      vivo.doc.goTo(vivo.cuadros[vivo.i % vivo.cuadros.length]);
    }, PASO_MS);
    avisar("Hojeando · soltá la tecla para volver al cuadro " + vivo.desde);
    return true;
  }

  global.addEventListener("keydown", (e) => {
    ultima = e.code || e.key;
    // otra tecla mientras se hojea: primero se vuelve al cuadro de partida, para
    // que insertar, borrar o cambiar de solapa actúen ahí y no en el vecino
    if (vivo && vivo.tecla !== ultima) terminar();
  }, true);
  global.addEventListener("keyup", (e) => {
    const c = e.code || e.key;
    if (vivo && vivo.tecla === c) terminar();
    if (ultima === c) ultima = null;
  }, true);
  global.addEventListener("pointerdown", (e) => { terminar(); apoyados.add(e.pointerId); }, true);
  for (const fin of ["pointerup", "pointercancel"]) global.addEventListener(fin, (e) => { apoyados.delete(e.pointerId); }, true);
  global.addEventListener("blur", () => { terminar(); ultima = null; apoyados.clear(); });

  /* ── repetir lo elegido ─────────────────────────────────────────────────── */
  function envolverPlayback() {
    const P = animation.Playback && animation.Playback.prototype;
    if (!P || P.range.__tramo) return false;
    const range = P.range, stop = P.stop;
    P.range = function () { return this.tramo ? { ...this.tramo } : range.apply(this, arguments); };
    P.range.__tramo = true;
    P.stop = function () {
      if (this.tramo) { this.loop = this.tramo.bucle; this.tramo = null; }
      return stop.apply(this, arguments);
    };
    return true;
  }
  function repetirElegidos() {
    const d = dz(), pb = d && d.playback;
    if (!d || !d.doc || !pb) { avisar("Para repetir un tramo, abrí la línea de tiempo"); return false; }
    if (pb.playing) { pb.stop(); avisar("Reproducción detenida"); return true; }
    const t = tramoDe(d.doc.cellSelection);
    if (!t) { avisar("Elegí dos o más cuadros en la línea de tiempo y volvé a pedirlo"); return false; }
    if (plumaAbierta()) { avisar("Terminá el trazado de la Pluma (Enter) y después repetí"); return false; }
    volcar(d.doc);
    pb.tramo = { in: t.in, out: t.out, bucle: pb.loop };
    pb.loop = true;
    pb.play();
    avisar("Repitiendo los cuadros " + t.in + " a " + t.out + " · Enter para parar");
    return true;
  }

  function envolverMenu() {
    const orig = global.dzMenuAction;
    if (typeof orig !== "function" || orig.__hojear) return;
    const env = function (act) {
      if (act === "hojear") { ultima = null; return empezar(); }
      if (act === "repetir-elegidos") return repetirElegidos();
      return orig.apply(this, arguments);
    };
    Object.assign(env, orig); env.__hojear = true; global.dzMenuAction = env;
  }

  animation.hojear = { secuencia, tramoDe, empezar, terminar, repetirElegidos, activo: () => !!vivo, PASO_MS };
  global.dzHojear = empezar;
  global.dzRepetirElegidos = repetirElegidos;
  envolverPlayback();
  envolverMenu();
})(window);
