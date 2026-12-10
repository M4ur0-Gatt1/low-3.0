/* ══════════════════════════════════════════════════════════════════════════
   MARIONETA: POSAR Y CORREGIR EL MOVIMIENTO DEL RIG COMO EN «MARIONETTE»

   Pedido de Mauro (nov-2026), a partir del complemento Marionette de Blender
   (Animatica, oct-2026). LOW ya tenía lo que importa del posado —IK de dos
   huesos con pole, pies y manos clavados por tramos que se re-resuelven al
   mover la cadera, cebolla de poses, arco de la pieza—; acá se suma lo que
   le faltaba para EDITAR un movimiento ya hecho:

   1. ALCANCE (el «Reach» de Marionette). Con el alcance prendido, corregir
      la pose en un cuadro arrastra también las claves vecinas de esa pieza,
      enteras en el cuadro y cada vez menos hacia las puntas. Así un cambio no
      deja un «pico» suelto en medio del movimiento. Sigue siendo UN Ctrl+Z.
   2. SUAVIZAR CLAVES (el pincel de suavizado). Cada clave del tramo se acerca
      a lo que darían sus vecinas: saca temblores de una captura o de un posado
      a mano sin aplanar el movimiento (la fuerza decide cuánto).
   3. REVISAR EL MOVIMIENTO («Motion Check»). Busca, sin tocar nada:
      - pies o manos CLAVADOS que patinan entre claves (el apoyo se movió);
      - SALTOS: una pieza que en un cuadro se mueve o gira mucho más que en
        los de al lado (una articulación que «salta»).
      Cada problema lleva al cuadro con un clic.
   4. LA TRAYECTORIA SE ARRASTRA. Los puntos del arco de la pieza (botón Arco)
      se agarran: mover un punto posa ESE cuadro —con IK si la pieza es parte
      de una cadena, girando la pieza si es FK—. Con Alt, un punto clave se
      arrastra a lo largo del arco para cambiarle el cuadro (retiming).

   Lo puro (claves, pesos, revisión) se prueba en node sin la app.

   @module animation/marioneta
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const A = () => (global.LOW && global.LOW.animation) || {};
  const dz = () => (typeof DZ !== "undefined" ? DZ : null);
  const avisar = (t) => { if (typeof global.dzSetStatus === "function") global.dzSetStatus(t); };
  const PROPS = ["x", "y", "r", "sx", "sy"];
  const val = (k, p) => (p === "sx" || p === "sy") ? (k[p] == null ? (k.s == null ? 1 : +k.s) : +k[p]) : (+k[p] || 0);
  const cuadros = (keys) => Object.keys(keys || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b);

  /* ── lo puro ────────────────────────────────────────────────────────────── */
  /** La pose en `f` interpolando las claves, SIN la clave de `f` (si la hay).
   *  Es «lo que el movimiento haría ahí si ese cuadro no existiera». */
  function interpSin(keys, f) {
    const fs = cuadros(keys).filter((k) => k !== f);
    if (!fs.length) return null;
    let a = null, b = null;
    for (const k of fs) { if (k < f) a = k; else if (b == null) b = k; }
    if (a == null) return Object.fromEntries(PROPS.map((p) => [p, val(keys[b], p)]));
    if (b == null) return Object.fromEntries(PROPS.map((p) => [p, val(keys[a], p)]));
    const ease = A().rigEaseT, raw = (f - a) / (b - a);
    const t = typeof ease === "function" ? ease(raw, keys[a].ease, keys[b].ease) : raw;
    return Object.fromEntries(PROPS.map((p) => [p, val(keys[a], p) + (val(keys[b], p) - val(keys[a], p)) * t]));
  }
  /** La pose en `f` con todas las claves (null si no hay ninguna). */
  function poseEn(keys, f) {
    if (keys && keys[f]) return Object.fromEntries(PROPS.map((p) => [p, val(keys[f], p)]));
    return interpSin(keys, f);
  }
  /** Cuánto arrastra el alcance a una clave a `d` cuadros (0 a 1). */
  function pesoAlcance(d, radio, curva) {
    d = Math.abs(d);
    if (!(radio > 0) || d > radio) return 0;
    const t = 1 - d / (radio + 1);
    return curva === "lineal" ? t : t * t * (3 - 2 * t);
  }
  /** ALCANCE: las claves de una pieza después de que el cuadro `f` pasó de
   *  `antes` (pose) a la clave nueva. Las vecinas dentro del radio reciben la
   *  misma diferencia, atenuada. Devuelve un mapa nuevo (o null si no cambia). */
  function extender(keys, f, antes, radio, curva) {
    const ahora = keys && keys[f];
    if (!ahora || !antes) return null;
    const delta = Object.fromEntries(PROPS.map((p) => [p, val(ahora, p) - (+antes[p] || (p === "sx" || p === "sy" ? 1 : 0))]));
    if (PROPS.every((p) => Math.abs(delta[p]) < 1e-9)) return null;
    const out = JSON.parse(JSON.stringify(keys));
    let hubo = false;
    for (const k of cuadros(keys)) {
      if (k === f) continue;
      const w = pesoAlcance(k - f, radio, curva);
      if (!w) continue;
      for (const p of PROPS) out[k][p] = +(val(keys[k], p) + delta[p] * w).toFixed(4);
      hubo = true;
    }
    return hubo ? out : null;
  }
  /** SUAVIZAR: cada clave interior del tramo se acerca a lo que darían sus
   *  vecinas. Se calcula todo contra las claves de antes (no en cadena). La
   *  fuerza máxima va a MITAD de camino: ir entero da vuelta un zigzag en vez
   *  de aplanarlo (cada pico salta adonde estaba el valle). */
  function suavizar(keys, desde, hasta, fuerza) {
    const fs = cuadros(keys), w = Math.max(0, Math.min(1, +fuerza || 0)) * 0.5;
    if (fs.length < 3 || !w) return null;
    const out = JSON.parse(JSON.stringify(keys));
    let hubo = false;
    for (let i = 1; i < fs.length - 1; i++) {
      const k = fs[i];
      if (k < desde || k > hasta) continue;
      const vec = interpSin(keys, k);
      for (const p of PROPS) {
        const v = val(keys[k], p), n = v + (vec[p] - v) * w;
        if (Math.abs(n - v) > 1e-9) { out[k][p] = +n.toFixed(4); hubo = true; }
      }
    }
    return hubo ? out : null;
  }
  /** Mueve la clave de `de` a `a` (retiming). null si no se puede. */
  function moverClave(keys, de, a) {
    if (!keys || !keys[de] || de === a || a < 1 || keys[a]) return null;
    const out = JSON.parse(JSON.stringify(keys));
    out[a] = out[de]; delete out[de];
    return out;
  }

  /** REVISAR: problemas del movimiento del rig en [desde, hasta].
   *  op: { tolPatina (unidades), minSalto (unidades), minGiro (°), factor }. */
  function revisar(scene, desde, hasta, op = {}) {
    const rig = scene && scene.rig;
    if (!rig) return [];
    const tol = op.tolPatina == null ? 2 : +op.tolPatina;
    const minSalto = op.minSalto == null ? 8 : +op.minSalto, minGiro = op.minGiro == null ? 20 : +op.minGiro;
    const factor = op.factor == null ? 3 : +op.factor;
    const problemas = [];
    // 1. apoyos que patinan
    for (const c of Object.values(rig.constraints || {})) {
      if (!c || c.type !== "ik2" || c.enabled === false) continue;
      const end = scene.rigNode(c.effectorId);
      if (!end || !end.pivot) continue;
      let tramo = null;
      const cerrar = () => {
        if (tramo && tramo.peor > tol)
          problemas.push({ tipo: "patina", cadena: c.id, pieza: c.effectorId, desde: tramo.desde, hasta: tramo.hasta,
            cuadro: tramo.cuadro, valor: +tramo.peor.toFixed(1) });
        tramo = null;
      };
      for (let f = desde; f <= hasta; f++) {
        if (!scene.rigPinnedAt(c.id, f)) { cerrar(); continue; }
        const p = scene.rigWorldPoint(c.effectorId, f, end.pivot);
        if (!tramo) { tramo = { desde: f, hasta: f, base: p, peor: 0, cuadro: f }; continue; }
        tramo.hasta = f;
        const d = Math.hypot(p.x - tramo.base.x, p.y - tramo.base.y);
        if (d > tramo.peor) { tramo.peor = d; tramo.cuadro = f; }
      }
      cerrar();
    }
    // 2. saltos: un cuadro que se mueve o gira mucho más que sus vecinos
    for (const node of Object.values(rig.nodes || rig.bones || {})) {
      if (!node || node.role === "control") continue;
      const ancla = node.tail || node.pivot || { x: 0, y: 0 };
      const pts = [], rots = [];
      for (let f = desde; f <= hasta; f++) {
        pts.push(scene.rigWorldPoint(node.id, f, ancla));
        const pose = scene.rigPose(node.id, f);
        rots.push(pose ? +pose.r || 0 : 0);
      }
      // un cuadro «salta» si se aparta mucho de la mitad entre sus vecinos,
      // mucho más de lo que avanza el movimiento ahí: un pico, no un gesto rápido
      for (let i = 1; i < pts.length - 1; i++) {
        const f = desde + i, a = pts[i - 1], b = pts[i], c = pts[i + 1];
        const dev = Math.hypot(b.x - (a.x + c.x) / 2, b.y - (a.y + c.y) / 2), paso = Math.hypot(c.x - a.x, c.y - a.y) / 2;
        const devR = Math.abs(rots[i] - (rots[i - 1] + rots[i + 1]) / 2), pasoR = Math.abs(rots[i + 1] - rots[i - 1]) / 2;
        if (dev >= minSalto && dev > factor * paso) problemas.push({ tipo: "salto", pieza: node.id, cuadro: f, valor: +dev.toFixed(1) });
        else if (devR >= minGiro && devR > factor * pasoR) problemas.push({ tipo: "giro", pieza: node.id, cuadro: f, valor: +devR.toFixed(1) });
      }
    }
    return problemas.sort((a, b) => a.cuadro - b.cuadro);
  }

  /* ── el documento: el alcance se engancha a cada cambio del rig ─────────── */
  const estado = { radio: 0, curva: "suave", apagado: 0 };
  try { const g = JSON.parse(global.localStorage && global.localStorage.getItem("low.marioneta") || "null");
    if (g) { estado.radio = Math.max(0, Math.min(60, +g.radio || 0)); estado.curva = g.curva === "lineal" ? "lineal" : "suave"; } } catch (_) { /* sin guardado */ }
  const guardar = () => { try { global.localStorage && global.localStorage.setItem("low.marioneta", JSON.stringify({ radio: estado.radio, curva: estado.curva })); } catch (_) { /* sin guardado */ } };

  /** Las claves de antes de cada pieza → qué cuadro cambió y desde qué pose. */
  function aplicarAlcance(doc, rig, antes) {
    for (const [id, node] of Object.entries(rig.nodes || {})) {
      const viejas = antes[id] || {}, nuevas = node.keys || {};
      const cambiados = [...new Set([...cuadros(viejas), ...cuadros(nuevas)])]
        .filter((f) => JSON.stringify(viejas[f] || null) !== JSON.stringify(nuevas[f] || null));
      // sólo un gesto en UN cuadro: secuencias, pegados y borrados no se extienden
      if (cambiados.length !== 1 || !nuevas[cambiados[0]]) continue;
      const f = cambiados[0];
      const keys = extender(nuevas, f, poseEn(viejas, f), estado.radio, estado.curva);
      if (!keys) continue;
      node.keys = keys;
      if (typeof doc._syncRigPoseChannels === "function") doc._syncRigPoseChannels(rig, id, node.keys);
    }
  }
  function engancharDoc() {
    const L = A().LowDoc;
    if (!L || !L.prototype || L.prototype._rigChange.__marioneta) return;
    const orig = L.prototype._rigChange;
    const nuevo = function (label, mutate, options) {
      if (!(estado.radio > 0) || estado.apagado) return orig.call(this, label, mutate, options);
      const doc = this;
      return orig.call(this, label, (rig) => {
        const antes = {};
        for (const [id, n] of Object.entries(rig.nodes || {})) antes[id] = JSON.parse(JSON.stringify(n.keys || {}));
        const r = mutate(rig);
        if (r !== false) aplicarAlcance(doc, rig, antes);
        return r;
      }, options);
    };
    nuevo.__marioneta = true;
    L.prototype._rigChange = nuevo;
  }
  engancharDoc();

  /** Cambia las claves de varias piezas en UN paso, sin alcance encima. */
  function cambiarClaves(doc, label, porPieza) {
    const ids = Object.keys(porPieza);
    if (!ids.length) return 0;
    estado.apagado++;
    try {
      doc._rigChange(label, (rig) => {
        for (const id of ids) {
          const n = rig.nodes[id]; if (!n) continue;
          n.keys = porPieza[id];
          doc._syncRigPoseChannels(rig, id, n.keys);
        }
        return true;
      });
    } finally { estado.apagado--; }
    return ids.length;
  }
  /** La pieza y todo lo que cuelga de ella. */
  function rama(rig, id) {
    const out = [id], nodes = rig.nodes || {};
    for (let i = 0; i < out.length; i++)
      for (const n of Object.values(nodes)) if (n.parentId === out[i] && !out.includes(n.id)) out.push(n.id);
    return out;
  }
  function suavizarDoc(doc, ids, desde, hasta, fuerza) {
    const cambios = {};
    for (const id of ids) {
      const n = doc.scene.rigNode(id);
      const k = n && suavizar(n.keys, desde, hasta, fuerza);
      if (k) cambios[id] = k;
    }
    return cambiarClaves(doc, "Suavizar claves del rig", cambios);
  }

  /* ── la trayectoria que se arrastra ─────────────────────────────────────── */
  /** La cadena IK en la que la pieza es el medio o el extremo. */
  function cadenaDe(scene, id) {
    return Object.values(scene.rig.constraints || {}).find((c) => c && c.type === "ik2" && c.enabled !== false &&
      (c.midId === id || c.effectorId === id)) || null;
  }
  /** Posa el cuadro `f` llevando el punto del arco de la pieza a `p` (lienzo). */
  function posarPunto(doc, id, f, ancla, p) {
    const sc = doc.scene, node = sc.rigNode(id);
    if (!node) return false;
    const actual = sc.rigWorldPoint(id, f, ancla);
    const c = cadenaDe(sc, id);
    if (c) {
      const end = sc.rigNode(c.effectorId);
      const e = sc.rigWorldPoint(c.effectorId, f, end.pivot);
      return doc.setRigIKTarget(c.id, f, { x: e.x + p.x - actual.x, y: e.y + p.y - actual.y });
    }
    const piv = sc.rigWorldPoint(id, f, node.pivot || { x: 0, y: 0 });
    const giro = (Math.atan2(p.y - piv.y, p.x - piv.x) - Math.atan2(actual.y - piv.y, actual.x - piv.x)) * 180 / Math.PI;
    const g = ((giro + 540) % 360) - 180;
    if (Math.abs(g) < 1e-6) return false;
    const pose = sc.rigPose(id, f) || { x: 0, y: 0, r: 0, sx: 1, sy: 1 };
    // con un padre espejado, girar «a la izquierda» en el lienzo es girar al revés en la pieza
    const espejo = (() => { if (!node.parentId) return false; const m = sc.rigWorldMatrix(node.parentId, f); return Array.isArray(m) && m[0] * m[3] - m[1] * m[2] < 0; })();
    return doc.setRigKey(id, f, { ...pose, r: (+pose.r || 0) + (espejo ? -g : g), ease: node.keys && node.keys[f] && node.keys[f].ease });
  }
  /** Retiming: la clave de la pieza (y de su cadena) pasa del cuadro `de` al `a`. */
  function retimar(doc, id, de, a) {
    const sc = doc.scene, c = cadenaDe(sc, id);
    const ids = c ? [c.rootId, c.midId, c.effectorId] : [id];
    const cambios = {};
    for (const x of ids) {
      const n = sc.rigNode(x); const k = n && moverClave(n.keys, de, a);
      if (k) cambios[x] = k;
    }
    if (!cambios[id] && !(c && Object.keys(cambios).length)) return false;
    estado.apagado++;
    try {
      doc._rigChange("Cambiar el cuadro de una clave", (rig) => {
        for (const [x, k] of Object.entries(cambios)) { rig.nodes[x].keys = k; doc._syncRigPoseChannels(rig, x, k); }
        const con = c && rig.constraints[c.id];
        if (con) for (const campo of ["targetKeys", "poleKeys", "pinKeys"]) {
          const m = con[campo]; if (m && m[de] != null && m[a] == null) { m[a] = m[de]; delete m[de]; }
        }
        return true;
      }, { pins: false });
    } finally { estado.apagado--; }
    return true;
  }

  /* ── la app ─────────────────────────────────────────────────────────────── */
  function refrescar() {
    if (typeof global.dzRigOverlayRender === "function") global.dzRigOverlayRender();
    if (typeof global.dzMarkDirty === "function") global.dzMarkDirty();
  }
  function irA(f) {
    if (typeof global.dzDocGoTo === "function") global.dzDocGoTo(f);
    else { const D = dz(); if (D && D.doc) D.doc.goTo(f); }
  }
  function tramo(doc) {
    const r = doc.scene.playRange ? doc.scene.playRange() : null;
    const fin = Math.max(1, doc.scene.lastFrame ? doc.scene.lastFrame() : 1);
    return { desde: r && r.in ? r.in : 1, hasta: r && r.out ? r.out : fin };
  }
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

  // el arco: cada punto sabe su cuadro y se puede agarrar
  function engancharArco() {
    const orig = global.dzRigArcoDibujar;
    if (typeof orig !== "function" || orig.__marioneta) return;
    const nuevo = function (get, node, cv, num) {
      const conCuadro = (key, tag, attrs, cls) => {
        const el = get(key, tag, attrs, cls);
        const m = /^arcp:(\d+)$/.exec(key);
        if (m && el) { el.setAttribute("data-f", m[1]); el.setAttribute("data-pieza", node.id); el.classList.add("dz-rig-arco-agarre"); }
        return el;
      };
      return orig.call(this, conCuadro, node, cv, num);
    };
    nuevo.__marioneta = true;
    global.dzRigArcoDibujar = nuevo;
  }
  function anclaDe(doc, id) {
    const node = doc.scene.rigNode(id);
    if (!node) return null;
    if (node.tail) return node.tail;
    const hijo = Object.values(doc.scene.rig.nodes).find((n) => n.parentId === id && n.pivot);
    return hijo ? hijo.pivot : (node.pivot || { x: 0, y: 0 });
  }
  function arrastrarPunto(ev, el) {
    const D = dz(), doc = D && D.doc;
    if (!doc || typeof global.dzToUser !== "function") return;
    const f = +el.getAttribute("data-f"), id = el.getAttribute("data-pieza");
    const ancla = anclaDe(doc, id);
    if (!f || !ancla) return;
    ev.preventDefault(); ev.stopPropagation();
    const alt = ev.altKey, esClave = el.classList.contains("clave");
    if (alt && !esClave) return avisar("Con Alt se arrastran los puntos clave (los naranjas) para cambiarles el cuadro");
    const svg = el.ownerSVGElement, ini = { x: ev.clientX, y: ev.clientY };
    const cx0 = +el.getAttribute("cx"), cy0 = +el.getAttribute("cy");
    el.classList.add("arrastrando");
    const mover = (e) => {
      el.setAttribute("cx", cx0 + e.clientX - ini.x); el.setAttribute("cy", cy0 + e.clientY - ini.y);
      avisar(alt ? "Soltá sobre otro punto del arco para llevar la clave del cuadro " + f + " a ese cuadro" : "Posando el cuadro " + f + " desde el arco");
    };
    const soltar = (e) => {
      global.removeEventListener("pointermove", mover, true); global.removeEventListener("pointerup", soltar, true);
      el.classList.remove("arrastrando");
      if (Math.hypot(e.clientX - ini.x, e.clientY - ini.y) < 2) { irA(f); refrescar(); return; }
      if (typeof global.dzDocCommit === "function") global.dzDocCommit();
      if (alt) {
        // el punto del arco más cercano a donde se soltó
        let mejor = null, dist = Infinity;
        for (const p of svg ? svg.querySelectorAll(".dz-rig-arco-agarre[data-f]") : []) {
          if (p === el) continue;
          const b = p.getBoundingClientRect(), d = Math.hypot(b.left + b.width / 2 - e.clientX, b.top + b.height / 2 - e.clientY);
          if (d < dist) { dist = d; mejor = +p.getAttribute("data-f"); }
        }
        if (mejor && retimar(doc, id, f, mejor)) avisar("La clave pasó del cuadro " + f + " al " + mejor + " · Ctrl+Z lo deshace");
        else avisar("Ese cuadro ya tiene clave: elegí uno libre del arco");
      } else {
        const p = global.dzToUser(e.clientX, e.clientY);
        if (posarPunto(doc, id, f, ancla, { x: p.x, y: p.y })) avisar("Cuadro " + f + " posado desde el arco · Ctrl+Z lo deshace");
      }
      refrescar();
    };
    global.addEventListener("pointermove", mover, true); global.addEventListener("pointerup", soltar, true);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("pointerdown", (ev) => {
      const el = ev.target && ev.target.closest && ev.target.closest(".dz-rig-arco-agarre[data-f]");
      if (el && ev.button === 0) arrastrarPunto(ev, el);
    }, true);
    const listo = () => engancharArco();
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", listo); else listo();
  }

  /* ── los diálogos ───────────────────────────────────────────────────────── */
  function dialogoAlcance() {
    if (typeof global.openModal !== "function") return;
    global.openModal(`<h2>Alcance de la pose</h2>
      <div class="sub">Con el alcance prendido, corregir la pose de una pieza en un cuadro arrastra también sus claves vecinas: enteras al lado y cada vez menos hacia las puntas. Así un cambio no deja un pico suelto en el medio del movimiento. En 0 queda apagado.</div>
      <div class="dz-style-row"><span class="dz-hint">Cuadros para cada lado</span><input type="number" id="maRadio" class="dz-win" value="${estado.radio}" min="0" max="60"></div>
      <div class="dz-style-row"><span class="dz-hint">Atenuación</span><select id="maCurva" class="langsel"><option value="suave"${estado.curva === "suave" ? " selected" : ""}>Suave</option><option value="lineal"${estado.curva === "lineal" ? " selected" : ""}>Lineal</option></select></div>
      <div class="m-actions"><button class="ghost" id="mCancel">Cancelar</button><button class="primary" id="maOk">Listo</button></div>`);
    const $m = (s) => document.querySelector(s);
    $m("#mCancel").onclick = () => global.closeModal();
    $m("#maOk").onclick = () => {
      estado.radio = Math.max(0, Math.min(60, Math.round(+$m("#maRadio").value || 0)));
      estado.curva = $m("#maCurva").value === "lineal" ? "lineal" : "suave";
      guardar(); global.closeModal();
      avisar(estado.radio ? "Alcance prendido: " + estado.radio + " cuadros para cada lado" : "Alcance apagado");
    };
  }
  function dialogoSuavizar() {
    const D = dz(), doc = D && D.doc;
    if (!doc || !Object.keys(doc.scene.rig.nodes || {}).length) return avisar("No hay rig en esta escena");
    if (typeof global.openModal !== "function") return;
    const sel = typeof global.dzRigSelectedNode === "function" ? global.dzRigSelectedNode() : null;
    const t = tramo(doc);
    global.openModal(`<h2>Suavizar claves del rig</h2>
      <div class="sub">Cada clave del tramo se acerca a lo que darían sus vecinas: saca temblores sin aplanar el movimiento. La primera y la última clave no se tocan.</div>
      <div class="dz-style-row"><span class="dz-hint">Piezas</span><select id="msQuien" class="langsel">${sel ? `<option value="rama">«${esc(sel.id)}» y lo que cuelga de ella</option><option value="una">Sólo «${esc(sel.id)}»</option>` : ""}<option value="todo">Todo el rig</option></select></div>
      <div class="dz-style-row"><span class="dz-hint">Cuadros</span><input type="number" id="msDesde" class="dz-win" value="${t.desde}" min="1"><input type="number" id="msHasta" class="dz-win" value="${t.hasta}" min="1"></div>
      <div class="dz-style-row"><span class="dz-hint">Fuerza</span><input type="number" id="msFuerza" class="dz-win" value="0.5" step="0.1" min="0.1" max="1"></div>
      <div class="m-actions"><button class="ghost" id="mCancel">Cancelar</button><button class="primary" id="msOk">Suavizar</button></div>`);
    const $m = (s) => document.querySelector(s);
    $m("#mCancel").onclick = () => global.closeModal();
    $m("#msOk").onclick = () => {
      const quien = $m("#msQuien").value;
      const ids = quien === "todo" || !sel ? Object.keys(doc.scene.rig.nodes) : quien === "una" ? [sel.id] : rama(doc.scene.rig, sel.id);
      const desde = +$m("#msDesde").value || 1, hasta = +$m("#msHasta").value || t.hasta, fuerza = +$m("#msFuerza").value || 0.5;
      global.closeModal();
      if (typeof global.dzDocCommit === "function") global.dzDocCommit();
      const n = suavizarDoc(doc, ids, desde, hasta, fuerza);
      refrescar();
      avisar(n ? "Suavizadas las claves de " + n + " pieza" + (n === 1 ? "" : "s") + " · Ctrl+Z lo deshace" : "No había claves para suavizar (hacen falta tres o más por pieza)");
    };
  }
  function dialogoRevisar() {
    const D = dz(), doc = D && D.doc;
    if (!doc || !Object.keys(doc.scene.rig.nodes || {}).length) return avisar("No hay rig en esta escena");
    if (typeof global.openModal !== "function") return;
    const t = tramo(doc), lista = revisar(doc.scene, t.desde, t.hasta);
    const texto = (p) => p.tipo === "patina"
      ? `<b>${esc(p.pieza)}</b> está clavado y patina ${p.valor} px (cuadros ${p.desde}–${p.hasta}; peor en el ${p.cuadro})`
      : p.tipo === "salto" ? `<b>${esc(p.pieza)}</b> salta ${p.valor} px en el cuadro ${p.cuadro}`
        : `<b>${esc(p.pieza)}</b> gira de golpe ${p.valor}° en el cuadro ${p.cuadro}`;
    global.openModal(`<h2>Revisar el movimiento</h2>
      <div class="sub">Cuadros ${t.desde} a ${t.hasta}. Busca apoyos clavados que patinan y piezas que saltan o giran de golpe. No cambia nada: un clic lleva al cuadro.</div>
      <div class="dz-marioneta-lista">${lista.length ? lista.slice(0, 80).map((p, i) => `<button class="ghost dz-marioneta-item" data-i="${i}" data-tipo="${p.tipo}">${texto(p)}</button>`).join("")
        : `<div class="dz-hint">No encontré problemas: los apoyos no patinan y nada salta.</div>`}</div>
      <div class="m-actions"><button class="primary" id="mCancel">Cerrar</button></div>`);
    const $m = (s) => document.querySelector(s);
    $m("#mCancel").onclick = () => global.closeModal();
    for (const b of document.querySelectorAll(".dz-marioneta-item")) b.onclick = () => {
      const p = lista[+b.getAttribute("data-i")];
      global.closeModal();
      if (D) D.rigSelectedId = p.pieza;
      irA(p.cuadro); refrescar();
    };
    avisar(lista.length ? lista.length + " cosa" + (lista.length === 1 ? "" : "s") + " para revisar en el movimiento" : "El movimiento está limpio");
    return lista;
  }

  // las entradas del menú Animación (se disparan al apretar; ver produccion.js)
  let ultimo = 0;
  if (typeof document !== "undefined") for (const tipo of ["mousedown", "click"]) document.addEventListener(tipo, (ev) => {
    const item = ev.target && ev.target.closest && ev.target.closest('[data-act="rig-alcance"], [data-act="rig-suavizar"], [data-act="rig-revisar"]');
    if (!item || Date.now() - ultimo < 600) return;
    ultimo = Date.now();
    const act = item.getAttribute("data-act");
    if (act === "rig-alcance") dialogoAlcance(); else if (act === "rig-suavizar") dialogoSuavizar(); else dialogoRevisar();
  }, true);

  const a = (global.LOW = global.LOW || {}).animation = global.LOW.animation || {};
  a.marioneta = { interpSin, poseEn, pesoAlcance, extender, suavizar, moverClave, revisar, estado, engancharDoc,
    suavizarDoc, posarPunto, retimar, cadenaDe, rama, dialogoAlcance, dialogoSuavizar, dialogoRevisar };
})(typeof window !== "undefined" ? window : globalThis);
