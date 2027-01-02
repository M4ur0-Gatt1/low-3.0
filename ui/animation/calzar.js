/* ══════════════════════════════════════════════════════════════════════════
   CALZAR LOS DIBUJOS VECINOS PARA INTERCALAR A MANO

   Cuando el anterior y el siguiente están lejos, el papel cebolla muestra dos
   dibujos separados y el del medio hay que inventarlo a ojo: las proporciones
   se van. En la mesa de luz eso se resuelve sacando las dos hojas de los
   pernos, encimándolas donde va el dibujo nuevo y dibujando entre las líneas.
   LOW no tenía cómo.

   Alt+S abre el modo. Los dos vecinos se enciman solos, en el punto medio de
   su recorrido; «Posición» los corre hacia uno u otro (25 % = más cerca del
   anterior: sirve para acelerar y frenar). Arrastrando en la hoja se ajusta el
   arco; con Shift, se giran. «Listo» —o Alt+S, o Esc— deja la cebolla calzada
   para dibujar encima.

   Lo que se mueve es SÓLO el papel cebolla. Los dibujos no se tocan, no se
   guarda nada y no entra en Deshacer. El calce vale para ese par de dibujos:
   en otro cuadro la cebolla se ve como siempre, y al volver sigue calzada.

   Mientras hay calce se muestran nada más que el anterior y el siguiente: el
   resto quedaría en su lugar de siempre y ensuciaría la lectura.

   @module animation/calzar
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const animation = LOW.animation = LOW.animation || {};
  const dz = () => (typeof DZ !== "undefined" ? DZ : null);
  const avisar = (t) => { if (typeof global.dzSetStatus === "function") global.dzSetStatus(t); };
  const LADOS = ["before", "after"];

  /* ── lo puro ────────────────────────────────────────────────────────────── */
  const quieto = () => ({ dx: 0, dy: 0, rot: 0 });
  /** Cuánto correr cada vecino para que sus centros caigan en el mismo punto:
   *  el que está a `t` (0 a 1) del camino entre el anterior y el siguiente. */
  function encimar(centroAntes, centroDespues, t) {
    const x = centroAntes.x + (centroDespues.x - centroAntes.x) * t;
    const y = centroAntes.y + (centroDespues.y - centroAntes.y) * t;
    return { before: { dx: x - centroAntes.x, dy: y - centroAntes.y, rot: 0 },
      after: { dx: x - centroDespues.x, dy: y - centroDespues.y, rot: 0 } };
  }
  /** El transform de un vecino: girar sobre su centro y después correrlo. */
  function transform(m, c) {
    const n = (v) => +v.toFixed(3);
    return `translate(${n(m.dx)} ${n(m.dy)}) rotate(${n(m.rot)} ${n(c.x)} ${n(c.y)})`;
  }

  /* ── el estado: un calce por par de dibujos, mientras el documento viva ──── */
  const porDoc = new WeakMap();
  let abierto = false, claveAbierta = "", objetivo = "ambos", panel = null, arrastre = null;
  let ahora = null;       // { clave, centros: {before, after} } de lo último que se pintó

  function calces(doc) {
    let m = porDoc.get(doc);
    if (!m) { m = new Map(); porDoc.set(doc, m); }
    return m;
  }
  /** La configuración de la cebolla con un solo dibujo de cada lado. */
  function configVecinos(doc) {
    return { ...animation.onion.DEFAULTS, ...(doc.onionCfg || {}), enabled: true, before: 1, after: 1,
      beforeOpacity: null, afterOpacity: null, alpha: 0.5, fixed: [] };
  }
  function vecinos(doc) {
    return animation.onion.resolve(doc.scene, doc.layerId, doc.frame, configVecinos(doc));
  }
  /** Por DIBUJOS y no por cuadro: sigue valiendo al dibujar el del medio, al
   *  cambiar las exposiciones o al insertar cuadros antes. */
  function claveDe(doc, lista) {
    const num = (tipo) => { const v = lista.find((x) => x.tipo === tipo); return v ? v.drawing.number : "-"; };
    return doc.layerId + ":" + num("before") + ":" + num("after");
  }
  const calceActual = () => { const d = dz(); return d && d.doc && ahora ? calces(d.doc).get(ahora.clave) : null; };

  /* ── pintar ─────────────────────────────────────────────────────────────── */
  function centro(g) {
    try { const b = g.getBBox(); return b.width || b.height ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; }
    catch (_) { return null; }
  }
  function aplicar() {
    const calce = calceActual();
    if (!ahora) return;
    for (const lado of LADOS) {
      const g = ahora.nodos[lado], c = ahora.centros[lado];
      if (!g) continue;
      if (calce && c) g.setAttribute("transform", transform(calce[lado], c)); else g.removeAttribute("transform");
    }
    pintarPanel();
  }
  function envolverCebolla() {
    const original = global.dzOnionRender;
    if (typeof original !== "function" || original.__calzar) return false;
    const envuelta = function () {
      const d = dz(), doc = d && d.doc;
      ahora = null;
      if (!doc || !doc.layer || !d.onionOn) {
        // sin cebolla no hay qué calzar: abierto, el modo no dejaba dibujar
        if (abierto) ocultarPanel();
        return original.apply(this, arguments);
      }
      const lista = vecinos(doc), clave = claveDe(doc, lista);
      // pasar a otro dibujo con el panel abierto lo cierra: si no, recorrer la
      // escena —o reproducirla— iría calzando cada par por el camino
      if (abierto && claveAbierta && clave !== claveAbierta) ocultarPanel();
      if (!abierto && !calces(doc).has(clave)) return original.apply(this, arguments);
      // la cebolla de siempre, pero con un vecino por lado: se le presta la
      // configuración sólo mientras pinta (es todo en el momento)
      const suya = doc.onionCfg;
      let r;
      try { doc.onionCfg = configVecinos(doc); r = original.apply(this, arguments); }
      finally { doc.onionCfg = suya; }
      const nodos = [...document.querySelectorAll("#dzCanvas > svg > g.dz-onion:not(.dz-onion-pose):not(.dz-papel):not(.dz-peso):not([class*='dz-capa'])")];   // las otras capas también son .dz-onion
      ahora = { clave, nodos: {}, centros: {} };
      // cada fantasma entra PRIMERO en la hoja: el orden queda al revés que la lista
      lista.slice().reverse().forEach((v, i) => {
        const g = nodos[i]; if (!g) return;
        ahora.nodos[v.tipo] = g; ahora.centros[v.tipo] = centro(g);
      });
      aplicar();
      return r;
    };
    envuelta.__calzar = true;
    global.dzOnionRender = envuelta;
    return true;
  }

  /* ── cambiar el calce ───────────────────────────────────────────────────── */
  function encimarEn(t) {
    const { before, after } = ahora.centros;
    calces(dz().doc).set(ahora.clave, { ...encimar(before, after, t), t });
  }
  function posicion(t) {
    if (!ahora || !ahora.centros.before || !ahora.centros.after) return;
    encimarEn(Math.max(0, Math.min(1, t))); aplicar();
  }
  function mover(lados, dx, dy, rot) {
    if (!ahora) return;
    const m = calces(dz().doc);
    const calce = m.get(ahora.clave) || { before: quieto(), after: quieto(), t: null };
    for (const l of lados) { calce[l].dx += dx; calce[l].dy += dy; calce[l].rot += rot; }
    m.set(ahora.clave, calce); aplicar();
  }
  function soltar() {
    const d = dz();
    if (d && d.doc && ahora) calces(d.doc).delete(ahora.clave);
    cerrar(true);
    avisar("El papel cebolla volvió a su lugar");
  }

  /* ── el panel ───────────────────────────────────────────────────────────── */
  function armarPanel() {
    if (panel) return panel;
    panel = document.createElement("div");
    panel.className = "dz-calzar"; panel.id = "dzCalzar"; panel.hidden = true;
    panel.setAttribute("role", "group"); panel.setAttribute("aria-label", "Calzar los dibujos vecinos");
    panel.innerHTML = `
      <b>Calzar</b>
      <span class="calzar-lados" role="group" aria-label="Qué se mueve al arrastrar">
        <button type="button" data-o="before" title="Arrastrar mueve sólo el dibujo anterior">Anterior</button>
        <button type="button" data-o="ambos" title="Arrastrar mueve los dos dibujos juntos">Los dos</button>
        <button type="button" data-o="after" title="Arrastrar mueve sólo el dibujo siguiente">Siguiente</button>
      </span>
      <label title="Dónde se enciman, en el camino del anterior al siguiente: 50 % es el medio">Posición
        <input type="range" min="0" max="100" step="1" value="50"><output>50 %</output></label>
      <button type="button" data-a="soltar" title="Devolver el papel cebolla a su lugar">Volver a su lugar</button>
      <button type="button" data-a="listo" class="calzar-listo" title="Dejarlos calzados y dibujar encima (Alt+S)">Listo</button>`;
    panel.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.o) { objetivo = b.dataset.o; pintarPanel(); }
      else if (b.dataset.a === "soltar") soltar(); else cerrar();
      b.blur();                                    // que las teclas vuelvan a la mesa
    });
    const rango = panel.querySelector("input");
    rango.addEventListener("input", () => posicion(+rango.value / 100));
    rango.addEventListener("change", () => rango.blur());
    document.querySelector("#designView").appendChild(panel);
    return panel;
  }
  function pintarPanel() {
    if (!panel || !abierto) return;
    panel.querySelectorAll("[data-o]").forEach((b) => {
      const si = b.dataset.o === objetivo;
      b.classList.toggle("on", si); b.setAttribute("aria-pressed", String(si));
    });
    const calce = calceActual(), dos = !!(ahora && ahora.centros.before && ahora.centros.after);
    const rango = panel.querySelector("input"), t = calce && calce.t != null ? Math.round(calce.t * 100) : 50;
    rango.disabled = !dos;
    if (document.activeElement !== rango) rango.value = t;
    panel.querySelector("output").textContent = t + " %";
    const c = document.querySelector("#dzCanvas").getBoundingClientRect();
    panel.style.left = Math.round(c.left + c.width / 2) + "px";
    panel.style.top = Math.round(c.top + 10) + "px";
  }

  function abrir() {
    const d = dz(), doc = d && d.doc;
    if (!doc || !doc.layer) { avisar("Calzar: abrí un documento con dibujos"); return false; }
    if (!vecinos(doc).length) { avisar("Calzar: esta capa no tiene un dibujo anterior ni uno siguiente"); return false; }
    if (d.playback && d.playback.playing) d.playback.stop();
    abierto = true; claveAbierta = ""; objetivo = "ambos";
    armarPanel().hidden = false;
    document.querySelector("#dzCanvas").classList.add("calzando");
    if (!d.onionOn) { d.onionOn = true; if (typeof global.dzOnion2Render === "function") global.dzOnion2Render(); }
    global.dzOnionRender();
    claveAbierta = ahora ? ahora.clave : "";
    if (!calceActual()) posicion(0.5);             // encimados de entrada: es a lo que se vino
    avisar("Calzar · arrastrá para ajustar, Shift+arrastrar gira · «Listo» para dibujar encima");
    return true;
  }
  function ocultarPanel() {
    abierto = false; arrastre = null;
    if (panel) panel.hidden = true;
    document.querySelector("#dzCanvas").classList.remove("calzando");
  }
  function cerrar(callado) {
    if (!abierto) return false;
    ocultarPanel();
    global.dzOnionRender();
    if (!callado) avisar("Dibujos calzados · dibujá encima; los originales no se movieron");
    return true;
  }
  const alternar = () => (abierto ? cerrar() : abrir());

  /* ── arrastrar en la hoja ───────────────────────────────────────────────── */
  function punto(e) {
    const m = document.querySelector("#dzCanvas > svg")?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }
  const ladosActivos = () => (objetivo === "ambos" ? LADOS : [objetivo]);
  function alBajar(e) {
    const d = dz(), lienzo = document.querySelector("#dzCanvas");
    if (!abierto || !lienzo || !lienzo.contains(e.target) || e.button === 1) return;
    if (d.spaceDown || d.tool === "hand" || e.target.closest(".dz-disc,.dz-onionpanel")) return;   // navegar sigue andando
    // la goma del lápiz (5), el derecho o un segundo dedo no arrastran, pero
    // tampoco pueden llegar a la herramienta: borraban el dibujo
    const p = (e.button || 0) === 0 && !arrastre ? punto(e) : null;
    if (!p) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    arrastre = { id: e.pointerId, p };
    e.preventDefault(); e.stopImmediatePropagation();
  }
  function alMover(e) {
    if (!arrastre || e.pointerId !== arrastre.id) return;
    const p = punto(e); if (!p) return;
    if (e.shiftKey) {
      const calce = calceActual();
      for (const l of ladosActivos()) {
        const c = ahora && ahora.centros[l]; if (!c) continue;
        const cx = c.x + (calce ? calce[l].dx : 0), cy = c.y + (calce ? calce[l].dy : 0);
        let g = (Math.atan2(p.y - cy, p.x - cx) - Math.atan2(arrastre.p.y - cy, arrastre.p.x - cx)) * 180 / Math.PI;
        if (g > 180) g -= 360; else if (g < -180) g += 360;
        mover([l], 0, 0, g);
      }
    } else mover(ladosActivos(), p.x - arrastre.p.x, p.y - arrastre.p.y, 0);
    arrastre.p = p;
    e.preventDefault(); e.stopImmediatePropagation();
  }
  function alSoltar(e) {
    if (!arrastre || e.pointerId !== arrastre.id) return;
    arrastre = null;
    e.preventDefault(); e.stopImmediatePropagation();
  }
  global.addEventListener("pointerdown", alBajar, true);
  global.addEventListener("pointermove", alMover, true);
  global.addEventListener("pointerup", alSoltar, true);
  global.addEventListener("pointercancel", alSoltar, true);
  global.addEventListener("keydown", (e) => {
    if (abierto && e.key === "Escape") { cerrar(); e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  global.addEventListener("resize", pintarPanel);

  function envolverMenu() {
    const orig = global.dzMenuAction;
    if (typeof orig !== "function" || orig.__calzar) return;
    const env = function (act) { return act === "calzar" ? alternar() : orig.apply(this, arguments); };
    Object.assign(env, orig); env.__calzar = true; global.dzMenuAction = env;
  }

  animation.calzar = { encimar, transform, abrir, cerrar, alternar, soltar, posicion, abierto: () => abierto, calceActual };
  global.dzCalzar = alternar;
  envolverMenu();
  // DESPUÉS de las otras envolturas de la cebolla, que se cuelgan al terminar de cargar
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", envolverCebolla, { once: true });
  else envolverCebolla();
})(window);
