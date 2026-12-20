/* ══ ESPACIO 3D (visor del multiplano) ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ ESPACIO 3D: visor tipo Blender para el multiplano ══════════════════════
   Cada capa (elemento de primer nivel del svg) es un PLANO flotando en
   profundidad — el mismo data-z del diorama y del export con parallax, ahora
   navegable: orbitás la escena, activás un plano y dibujás 2D sobre él
   (grease pencil de Blender). El truco que lo hace posible sin librerías:
   el browser proyecta solo los pointer events sobre elementos con CSS 3D,
   así que offsetX/offsetY llegan en coordenadas LOCALES del plano rotado. */
const DZ3D_DEPTH = 1.2;               // px de translateZ por unidad de data-z
const DZ3D_VIEWS = { persp: [-18, 28], front: [0, 0], top: [-89.9, 0], side: [0, 89.9] };

function dz3dToggle() {
  if (DZ.d3) return dz3dExit();
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return sysMsg("Abrí un diseño primero");
  DZ.d3 = { rx: -18, ry: 28, zoom: 0.65, panX: 0, panY: 30, act: -1, els: [] };
  $("#dz3DBtn").classList.add("active");
  dz3dBuild();
  dzSetStatus("Espacio 3D — con el lápiz dibujás DIRECTO en el aire desde cualquier ángulo (el plano se crea solo) · " +
    "arrastrá el fondo: orbitar · rueda: zoom al cursor · Shift/botón medio: panear · " +
    "doble clic: centrar · 1/3/7/5: vistas · Shift+A: plano · Esc: salir");
}

/* vuelve la cámara a su encuadre inicial (doble clic en el fondo o tecla F) */
function dz3dHome() {
  dz3dTween({ panX: 0, panY: 30, zoom: 0.65 });
}

/* navegación de cámara compartida: órbita con izquierdo (fondo) o DERECHO
   (en cualquier lado, incluso sobre un plano — el derecho JAMÁS dibuja);
   paneo con Shift+arrastre o botón medio */
function dz3dNavStart(e) {
  const d3 = DZ.d3, stage = $("#dz3dStage");
  if (!d3 || !stage) return;
  const pan = e.shiftKey || e.button === 1;
  const orbit = !pan && (e.button === 0 || e.button === 2);
  if (!orbit && !pan) return;
  const sx = e.clientX, sy = e.clientY;
  cancelAnimationFrame(d3._tw);                    // frenar tween en curso
  const base = { rx: d3.rx, ry: d3.ry, px: d3.panX, py: d3.panY };
  try { stage.setPointerCapture(e.pointerId); } catch (err) { /* pointer sintético */ }
  stage.classList.add("orbiting");
  const move = ev => {
    if (pan) { d3.panX = base.px + (ev.clientX - sx); d3.panY = base.py + (ev.clientY - sy); }
    else {
      d3.ry = base.ry + (ev.clientX - sx) * 0.4;
      d3.rx = Math.max(-90, Math.min(90, base.rx - (ev.clientY - sy) * 0.4));
      // órbita manual: ninguna vista predefinida queda "activa"
      stage.querySelectorAll(".dz3d-gizmo [data-v]").forEach(x => x.classList.remove("active"));
    }
    dz3dApply();
  };
  const up = () => {
    stage.removeEventListener("pointermove", move); stage.removeEventListener("pointerup", up);
    stage.classList.remove("orbiting");
  };
  stage.addEventListener("pointermove", move);
  stage.addEventListener("pointerup", up);
  e.preventDefault();
}

/* cambia a una vista predefinida con animación (gizmo o teclas 1/3/7/5) */
function dz3dView(v) {
  const [rx, ry] = DZ3D_VIEWS[v] || DZ3D_VIEWS.persp;
  dz3dTween({ rx, ry });
  const stage = $("#dz3dStage");
  if (stage) stage.querySelectorAll(".dz3d-gizmo [data-v]").forEach(x =>
    x.classList.toggle("active", x.dataset.v === v));
}

/* interpola la cámara hasta `to` (rx/ry/zoom/panX/panY) — la órbita deja de
   saltar en seco entre vistas: se siente fluida, estilo Feather */
function dz3dTween(to, ms = 280) {
  const d3 = DZ.d3; if (!d3) return;
  const from = { rx: d3.rx, ry: d3.ry, zoom: d3.zoom, panX: d3.panX, panY: d3.panY };
  // girar por el camino corto (persp→side no da la vuelta larga)
  let dry = ((to.ry !== undefined ? to.ry : from.ry) - from.ry) % 360;
  if (dry > 180) dry -= 360; if (dry < -180) dry += 360;
  const target = { ...from, ...to, ry: from.ry + dry };
  cancelAnimationFrame(d3._tw);
  const t0 = performance.now();
  const ease = t => 1 - Math.pow(1 - t, 3);          // easeOutCubic
  const step = now => {
    if (!DZ.d3) return;                              // salió del 3D a mitad de camino
    const t = Math.min(1, (now - t0) / ms), k = ease(t);
    for (const p of ["rx", "ry", "zoom", "panX", "panY"])
      d3[p] = from[p] + (target[p] - from[p]) * k;
    dz3dApply();
    if (t < 1) d3._tw = requestAnimationFrame(step);
  };
  d3._tw = requestAnimationFrame(step);
}

/* snapshot de undo UNA sola vez por gesto (arrastre de Z/rotación/slider) */
function dz3dSnapOnce() {
  if (DZ.d3 && !DZ.d3._snap) { DZ.d3._snap = true; dzSnapshot(); }
}

/* fija la profundidad del pincel (slider vertical y Ctrl+rueda comparten esto)
   y actualiza el plano fantasma + el indicador */
function dz3dSetAirDepth(v) {
  const d3 = DZ.d3; if (!d3) return;
  d3.airDepth = Math.max(-400, Math.min(400, Math.round(v)));
  const s = $("#dz3dDepth"), lbl = $("#dz3dDepthVal");
  if (s) s.value = d3.airDepth;
  if (lbl) lbl.textContent = "z " + d3.airDepth;
  dz3dGhostUpdate();
}

/* reubica el plano fantasma: siempre mirando a cámara, a la profundidad del
   pincel — la confirmación VISUAL de dónde cae el próximo trazo al aire */
function dz3dGhostUpdate() {
  const g = $("#dz3dGhost"), d3 = DZ.d3;
  if (!g || !d3) return;
  const drawing = DZ.tool === "pencil" || DZ.tool === "brush";
  g.hidden = !drawing;
  if (!drawing) return;
  const rx = Math.round(-d3.rx), ry = Math.round(-d3.ry);
  const B = new DOMMatrix().rotateAxisAngle(1, 0, 0, rx).rotateAxisAngle(0, 1, 0, ry);
  const n = B.transformPoint(new DOMPoint(0, 0, 1, 0));
  const t = -(d3.airDepth || 0) * DZ3D_DEPTH;
  g.style.transform = `translate3d(${(n.x * t).toFixed(1)}px, ${(n.y * t).toFixed(1)}px, ${(n.z * t).toFixed(1)}px) ` +
    `rotateX(${rx}deg) rotateY(${ry}deg)`;
  const tag = $("#dz3dGhostTag");
  if (tag) tag.textContent = `⤓ pincel · z ${d3.airDepth || 0}`;
}

function dz3dKids(svg) {
  return [...svg.children].filter(n => !DZ_SKIP_TAGS.includes(n.tagName.toLowerCase())
    && !(n.classList && (n.classList.contains("dz-onion") || n.classList.contains("dz-penui"))));
}

/* ¿la capa es el FONDO del lienzo? (rect con relleno que cubre todo el viewBox).
   En 3D no es un "plano": se muestra fantasma para que no tape la escena ni
   se coma los trazos — en el archivo y en 2D queda intacto. */
function dz3dIsBackdrop(el, vb) {
  if (!el || el.tagName.toLowerCase() !== "rect") return false;
  const f = el.getAttribute("fill");
  if (!f || f === "none") return false;
  const [x0, y0, W, H] = vb || DZ.d3.vb || [0, 0, 1080, 1080];
  const x = +el.getAttribute("x") || 0, y = +el.getAttribute("y") || 0;
  const w = +el.getAttribute("width") || 0, h = +el.getAttribute("height") || 0;
  return w >= W * 0.95 && h >= H * 0.95 && x <= x0 + W * 0.05 && y <= y0 + H * 0.05;
}

// aplica clase al stage según la herramienta (solo en dibujo bloquea otros planos)
function dz3dApplyToolClass() {
  const stage = $("#dz3dStage");
  if (!stage) return;
  const drawing = DZ.tool === "pencil" || DZ.tool === "brush" || DZ.tool === "pen";
  stage.classList.toggle("tool-draw", drawing);
  dz3dGhostUpdate();               // el fantasma solo se ve con lápiz/pincel
}

function dz3dBuild() {
  const cv = $("#dzCanvas");
  const svg = cv.querySelector(":scope > svg");
  if (!svg || !DZ.d3) return;
  const old = $("#dz3dStage"); if (old) old.remove();
  svg.style.visibility = "hidden";
  $("#dzHandle").hidden = true; $("#dzRotate").hidden = true;

  // lienzo vacío: crear un plano base para que se pueda dibujar ya
  if (!dz3dKids(svg).length) {
    const g = document.createElementNS(SVGNS, "g");
    g.setAttribute("data-low", "plano");
    svg.appendChild(g);
  }
  const vb = (svg.getAttribute("viewBox") || "0 0 1080 1080").split(/\s+/).map(Number);
  const W = vb[2] || 1080, H = vb[3] || 1080;
  const G = Math.max(W, H) * 1.6;                       // tamaño del piso/ejes

  DZ.d3.vb = vb;                                        // para reglas y manejador Z
  const stage = document.createElement("div");
  stage.id = "dz3dStage";
  stage.classList.add("show-mesh", "show-rulers");
  stage.innerHTML = `
    <div class="dz3d-world" id="dz3dWorld">
      <div class="dz3d-grid" style="width:${G}px;height:${G}px;margin-left:${-G / 2}px;margin-top:${-G / 2}px;transform:translateY(${H / 2}px) rotateX(90deg)"></div>
      <div class="dz3d-axis ax-x" style="width:${G}px;margin-left:${-G / 2}px;transform:translateY(${H / 2}px)"></div>
      <div class="dz3d-axis ax-y" style="height:${G}px;margin-top:${-G / 2}px"></div>
      <div class="dz3d-axis ax-z" style="width:${G}px;margin-left:${-G / 2}px;transform:translateY(${H / 2}px) rotateY(90deg)"></div>
      <div class="dz3d-zhandle" id="dz3dZH" hidden
        title="Manejador del eje Z: arrastrá para acercar/alejar el plano activo en profundidad">
        <span class="zh-a">▲</span><span class="zh-z">Z</span><span class="zh-a">▼</span>
      </div>
      <div class="dz3d-rothandle" id="dz3dRotH" hidden
        title="Rotar el plano activo: arrastrá horizontal (eje Y) o vertical (eje X) · doble clic lo endereza"></div>
    </div>
    <div class="dz3d-gizmo">
      <span class="dz3d-axlbl x" title="Eje X (ancho del lienzo)">X</span>
      <span class="dz3d-axlbl y" title="Eje Y (alto del lienzo)">Y</span>
      <span class="dz3d-axlbl z" title="Eje Z (profundidad · data-z)">Z</span>
      <button data-v="persp" class="active" title="Vista en perspectiva">Persp</button>
      <button data-v="front" title="De frente (como el lienzo plano)">Frente</button>
      <button data-v="top" title="Desde arriba: se ve la separación en Z">Arriba</button>
      <button data-v="side" title="De costado: los planos de perfil">Lado</button>
      <span class="vsep"></span>
      <button class="dz3d-add" title="Agregar un plano nuevo frente a la cámara para dibujar"> Plano</button>
      <span class="vsep"></span>
      <button data-t="mesh" class="active" title="Malla de edición: grilla sobre el plano activo">Malla</button>
      <button data-t="rulers" class="active" title="Reglas X·Y en unidades del lienzo sobre el plano activo">Reglas</button>
      <button class="dz3d-x" title="Salir del espacio 3D">${icoUse("i-x")}</button>
    </div>
    <div class="dz3d-zbar" id="dz3dZbar" hidden>
      <span class="dz3d-zname" id="dz3dZname"></span>
      <span class="dz3d-orbadge" id="dz3dOrBadge" title="Eje/orientación del plano activo"></span>
      <span class="dz3d-axlbl z">Z</span>
      <input type="range" id="dz3dZr" min="-60" max="400" step="1" value="0"
        title="Profundidad del plano activo: negativo = más cerca de la cámara, 0 = plano de acción, positivo = fondo">
      <input type="number" id="dz3dZn" min="-60" max="400" step="1" value="0" class="dz-win">
      <span class="vsep"></span>
      <span class="dz-hint">orientar</span>
      <button class="dz3d-or" data-or="front" title="Frente (mira al frente, como el lienzo plano)">Frente</button>
      <button class="dz3d-or" data-or="floor" title="Piso (acostado, horizontal)">Piso</button>
      <button class="dz3d-or" data-or="left" title="Pared izquierda">◀</button>
      <button class="dz3d-or" data-or="right" title="Pared derecha"></button>
      <button class="dz3d-or" data-or="face" title="Girar el plano para que mire de frente a la cámara actual (billboard)">↺ cámara</button>
    </div>
    <div class="dz3d-hud" id="dz3dHud">
      <span><b>lápiz</b> dibuja en el aire</span><span><b>⌖</b> apuntá a un trazo: ancla ahí</span>
      <span><b>Ctrl+rueda</b> profundidad del lápiz</span>
      <span><b>arrastrar</b> orbitar</span><span><b>rueda</b> zoom</span>
      <span><b>Shift·medio</b> panear</span><span><b>2·clic</b> centrar</span>
      <span><b>1 3 7 5</b> vistas</span><span><b>Shift+A</b> plano</span><span><b>Esc</b> salir</span>
    </div>
    <div class="dz3d-coords" id="dz3dCoo" hidden></div>
    <div class="dz3d-cross" id="dz3dCross" hidden></div>
    <div class="dz3d-depth" id="dz3dDepthBox" title="Profundidad del pincel: dónde cae el próximo trazo al aire (también Ctrl+rueda)">
      <span class="dz3d-depth-lbl">⤓</span>
      <input type="range" id="dz3dDepth" min="-400" max="400" step="5" value="0">
      <span class="dz3d-depth-val" id="dz3dDepthVal">z 0</span>
      <button class="dz3d-depth-zero" id="dz3dDepth0" title="Pincel de vuelta a z 0">0</button>
    </div>`;
  cv.appendChild(stage);
  dz3dApplyToolClass();

  // ── planos: un svg por capa, con los defs (gradientes/filtros) clonados ──
  const world = $("#dz3dWorld");
  const kids = dz3dKids(svg);
  DZ.d3.els = kids;
  kids.forEach((el, i) => world.appendChild(dz3dMakeCard(el, i)));

  // ── plano FANTASMA del pincel: marco punteado donde cae el próximo trazo ──
  const ghost = document.createElement("div");
  ghost.id = "dz3dGhost";
  ghost.className = "dz3d-ghost";
  ghost.hidden = true;
  ghost.style.cssText = `width:${W}px;height:${H}px;margin-left:${-W / 2}px;margin-top:${-H / 2}px;`;
  ghost.innerHTML = `<span class="dz3d-ghost-tag" id="dz3dGhostTag"></span>`;
  world.appendChild(ghost);

  // ── controles de vista (con transición animada) ──
  stage.querySelectorAll(".dz3d-gizmo [data-v]").forEach(b =>
    b.onclick = () => dz3dView(b.dataset.v));
  stage.querySelector(".dz3d-x").onclick = () => dz3dExit();

  // ── órbita / paneo / zoom sobre el fondo ──
  const overUI = e => e.target.closest(".dz3d-card") || e.target.closest(".dz3d-gizmo") ||
    e.target.closest(".dz3d-zbar") || e.target.closest(".dz3d-hud");
  stage.addEventListener("pointerdown", e => {
    if (overUI(e)) return;
    // ── DIBUJO EN EL AIRE (Feather): con lápiz/pincel, arrastrar sobre el
    //    VACÍO crea (o reutiliza) un plano mirando a cámara y el trazo cae
    //    ahí, en el mismo gesto — se dibuja desde cualquier dirección ──
    const drawTool = DZ.tool === "pencil" || DZ.tool === "brush";
    if (drawTool && e.button === 0 && !e.shiftKey) { dz3dAirDraw(e); return; }
    dz3dNavStart(e);
  });
  stage.addEventListener("dblclick", e => {
    if (overUI(e)) return;
    dz3dHome();                                      // doble clic en el fondo = centrar
  });
  // ── coordenadas x·y·z EN VIVO bajo el cursor (con lápiz/pincel) ──
  // Muestra dónde va a caer el trazo; si hay un trazo existente bajo el
  // cursor se ancla ahí (⌖ cyan). Throttled: no recalcula en cada pixel.
  let cooT = 0;
  stage.addEventListener("pointermove", e => {
    const coo = $("#dz3dCoo"), cross = $("#dz3dCross");
    if (!coo || !cross) return;
    const drawingT = DZ.tool === "pencil" || DZ.tool === "brush";
    if (!drawingT || overUI(e)) { coo.hidden = true; cross.hidden = true; return; }
    const now = performance.now();
    if (now - cooT < 70) return;
    cooT = now;
    const d3 = DZ.d3;
    const vb = d3.vb || [0, 0, 1080, 1080];
    const W = vb[2] || 1080, H = vb[3] || 1080;
    const a = dz3dPickAnchor(e.clientX, e.clientY);
    let world = a && a.world;
    if (!world) {
      // sin ancla: el punto caería en el plano billboard, corrido según la
      // profundidad del lápiz (Ctrl+rueda) sobre el eje de visión
      const P = new DOMMatrix(); P.m34 = -1 / (parseFloat(getComputedStyle(stage).perspective) || 1400);
      const B = new DOMMatrix().rotateAxisAngle(1, 0, 0, Math.round(-d3.rx)).rotateAxisAngle(0, 1, 0, Math.round(-d3.ry));
      const n = B.transformPoint(new DOMPoint(0, 0, 1, 0));
      const t = -(d3.airDepth || 0) * DZ3D_DEPTH;
      const T = new DOMMatrix().translate(n.x * t, n.y * t, n.z * t).multiply(B);
      const M = P.translate(d3.panX, d3.panY).scale(d3.zoom)
        .rotateAxisAngle(1, 0, 0, d3.rx).rotateAxisAngle(0, 1, 0, d3.ry).multiply(T);
      const p = dz3dScreenToPlaneM(M, e.clientX, e.clientY);
      if (p) world = T.transformPoint(new DOMPoint(p.x, p.y, 0, 1));
    }
    if (!world) { coo.hidden = true; cross.hidden = true; return; }
    // coords en unidades del lienzo (x/y como las reglas, z como el slider)
    const X = Math.round(world.x + W / 2 + (vb[0] || 0));
    const Y = Math.round(world.y + H / 2 + (vb[1] || 0));
    const Zu = Math.round(-world.z / DZ3D_DEPTH);
    coo.textContent = `x ${X} · y ${Y} · z ${Zu}` + (a ? "  ⌖ anclado" :
      (d3.airDepth ? "  ⤓ prof. lápiz" : ""));
    coo.classList.toggle("anch", !!a);
    coo.hidden = false;
    const sr2 = stage.getBoundingClientRect();
    cross.style.left = (e.clientX - sr2.left) + "px";
    cross.style.top = (e.clientY - sr2.top) + "px";
    cross.classList.toggle("anch", !!a);
    cross.hidden = false;
  });
  stage.addEventListener("pointerleave", () => {
    const coo = $("#dz3dCoo"), cross = $("#dz3dCross");
    if (coo) coo.hidden = true;
    if (cross) cross.hidden = true;
  });
  stage.addEventListener("contextmenu", e => e.preventDefault());
  stage.addEventListener("wheel", e => {
    // ── Ctrl+rueda = PROFUNDIDAD DEL LÁPIZ (el "cursor 3D" de Blender):
    //    mueve el plano de dibujo sobre el eje de visión de la cámara.
    //    La rueda sola sigue siendo zoom (dolly) — viajar y dibujar en
    //    profundidad son dos controles distintos, como en Feather. ──
    if (e.ctrlKey) {
      e.preventDefault();
      dz3dSetAirDepth((DZ.d3.airDepth || 0) + (e.deltaY > 0 ? 10 : -10));
      dzSetStatus(`Profundidad del pincel: z ${DZ.d3.airDepth} — el marco punteado muestra dónde cae el trazo (apuntar a tinta ⌖ la pisa)`);
      return;
    }
    e.preventDefault();
    // zoom AL CURSOR: el punto bajo el puntero queda quieto (no al centro)
    const d3 = DZ.d3, r = stage.getBoundingClientRect();
    const cx = e.clientX - (r.left + r.width / 2), cy = e.clientY - (r.top + r.height / 2);
    const z2 = Math.max(0.12, Math.min(3, d3.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
    const f = z2 / d3.zoom;
    d3.panX = cx - (cx - d3.panX) * f;
    d3.panY = cy - (cy - d3.panY) * f;
    d3.zoom = z2;
    dz3dApply();
  }, { passive: false });

  // ── toggles de malla y reglas ──
  stage.querySelectorAll(".dz3d-gizmo [data-t]").forEach(b => b.onclick = () => {
    const on = stage.classList.toggle("show-" + b.dataset.t);
    b.classList.toggle("active", on);
  });
  // ── nuevo plano + presets de orientación (dibujar 2D en 3D tipo Feather) ──
  stage.querySelector(".dz3d-add").onclick = dz3dAddPlane;
  stage.querySelectorAll(".dz3d-or").forEach(b => b.onclick = () => {
    // "face" (billboard) rota el plano ACTIVO para que mire a cámara
    if (b.dataset.or === "face") {
      const i = DZ.d3.act; if (i < 0) return;
      dz3dSnapOnce(); dz3dSetRot(i, -DZ.d3.rx, -DZ.d3.ry, true); DZ.d3._snap = false;
      dz3dAxisBadge();
      dzSetStatus("Plano orientado a la cámara — dibujá de frente");
      return;
    }
    // Los demás presets (Piso/Pared/Frente) CREAN un nuevo plano con esa orientación
    dz3dAddOrientedPlane(b.dataset.or);
  });

  // ── slider vertical de profundidad del pincel (stylus-friendly) ──
  $("#dz3dDepth").addEventListener("input", e => {
    dz3dSetAirDepth(+e.target.value);
    dzSetStatus(`Profundidad del pincel: z ${DZ.d3.airDepth}`);
  });
  $("#dz3dDepth0").onclick = () => { dz3dSetAirDepth(0); dzSetStatus("Pincel de vuelta al plano de acción (z 0)"); };

  // ── barra Z (slider) + manejador Z arrastrable — deshacibles con Ctrl+Z ──
  $("#dz3dZr").addEventListener("input", e => { dz3dSnapOnce(); dz3dSetZ(DZ.d3.act, e.target.value, false); });
  $("#dz3dZr").addEventListener("change", e => { dz3dSetZ(DZ.d3.act, e.target.value, true); DZ.d3._snap = false; });
  $("#dz3dZn").addEventListener("change", e => { dz3dSnapOnce(); dz3dSetZ(DZ.d3.act, e.target.value, true); DZ.d3._snap = false; });
  const zh = $("#dz3dZH");
  zh.addEventListener("pointerdown", e => {
    e.stopPropagation(); e.preventDefault();
    const i = DZ.d3.act; if (i < 0) return;
    dz3dSnapOnce();
    const z0 = parseFloat(DZ.d3.els[i].getAttribute("data-z")) || 0;
    const dir = dz3dZDir();                       // eje Z del mundo, en px de pantalla
    const L2 = dir.x * dir.x + dir.y * dir.y;
    const sx = e.clientX, sy = e.clientY;
    zh.setPointerCapture(e.pointerId);
    zh.classList.add("drag");
    const move = ev => {
      // proyecta el arrastre sobre la dirección del eje Z en pantalla;
      // de frente (el eje apunta a cámara) cae al arrastre vertical
      const dz = L2 < 0.01 ? (sy - ev.clientY) * 0.8
        : ((ev.clientX - sx) * dir.x + (ev.clientY - sy) * dir.y) / L2;
      dz3dSetZ(i, z0 + dz, false);
    };
    const up = () => {
      zh.removeEventListener("pointermove", move); zh.removeEventListener("pointerup", up);
      zh.classList.remove("drag");
      dz3dSetZ(i, +$("#dz3dZr").value, true);
      DZ.d3._snap = false;
    };
    zh.addEventListener("pointermove", move);
    zh.addEventListener("pointerup", up);
  });
  // ── manejador de ROTACIÓN del plano activo (): horizontal=Y, vertical=X ──
  const rh = $("#dz3dRotH");
  rh.addEventListener("pointerdown", e => {
    e.stopPropagation(); e.preventDefault();
    const i = DZ.d3.act; if (i < 0) return;
    dz3dSnapOnce();
    const [rx0, ry0] = dz3dRot(DZ.d3.els[i]);
    const sx = e.clientX, sy = e.clientY;
    rh.setPointerCapture(e.pointerId);
    rh.classList.add("drag");
    const move = ev => {
      let ry = ry0 + (ev.clientX - sx) * 0.5;
      let rx = rx0 - (ev.clientY - sy) * 0.5;
      if (ev.shiftKey) { ry = Math.round(ry / 15) * 15; rx = Math.round(rx / 15) * 15; }
      rx = Math.max(-90, Math.min(90, rx)); ry = Math.max(-180, Math.min(180, ry));
      dz3dSetRot(i, rx, ry, false);
    };
    const up = () => {
      rh.removeEventListener("pointermove", move); rh.removeEventListener("pointerup", up);
      rh.classList.remove("drag");
      const [rx, ry] = dz3dRot(DZ.d3.els[i]);
      dz3dSetRot(i, rx, ry, true);
      DZ.d3._snap = false;
    };
    rh.addEventListener("pointermove", move);
    rh.addEventListener("pointerup", up);
  });
  rh.addEventListener("dblclick", e => {
    e.stopPropagation();
    if (DZ.d3.act >= 0) {
      dz3dSnapOnce(); dz3dSetRot(DZ.d3.act, 0, 0, true); DZ.d3._snap = false;   // enderezar
    }
  });

  dz3dApply();
  // activar SIEMPRE un plano al entrar para que la barra Z esté viva — pero
  // uno DIBUJABLE: preferir el <g> de más adelante y jamás el fondo del
  // lienzo (el rect blanco se auto-activaba y "no dibujaba nada")
  if (DZ.d3.act >= 0 && DZ.d3.act < kids.length && !dz3dIsBackdrop(kids[DZ.d3.act], vb)) {
    dz3dActivate(DZ.d3.act);
  } else if (kids.length) {
    let pick = -1;
    for (let i = kids.length - 1; i >= 0; i--) {
      if (dz3dIsBackdrop(kids[i], vb)) continue;
      if (pick < 0) pick = i;
      if (kids[i].tagName.toLowerCase() === "g") { pick = i; break; }
    }
    dz3dActivate(pick >= 0 ? pick : kids.length - 1);
  }
}

/* orientación 3D del plano (data-rot3d="rx,ry") — lo que hace que se pueda
   dibujar 2D sobre planos inclinados como Feather, no solo apilados en Z */
function dz3dRot(el) {
  const r = (el.getAttribute("data-rot3d") || "0,0").split(",").map(Number);
  return [r[0] || 0, r[1] || 0];
}
/* nombre legible de la orientación del plano (para el indicador de eje) */
function dz3dOrientName(el) {
  const [rx, ry] = dz3dRot(el);
  const near = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180) < 20;
  if (near(rx, 0) && near(ry, 0)) return "Frente (Z)";
  if (near(rx, 90) || near(rx, -90)) return "Piso (Y)";
  if (near(ry, 90) || near(ry, -90)) return "Pared (X)";
  return `libre ${Math.round(rx)}°/${Math.round(ry)}°`;
}
/* actualiza el indicador de eje/orientación del plano activo en la barra Z */
function dz3dAxisBadge() {
  const b = $("#dz3dOrBadge");
  if (!b || !DZ.d3 || DZ.d3.act < 0) { if (b) b.textContent = ""; return; }
  b.textContent = dz3dOrientName(DZ.d3.els[DZ.d3.act]);
}
function dz3dCardZ(card, el) {
  const z = parseFloat(el.getAttribute("data-z")) || 0;
  const [rx, ry] = dz3dRot(el);
  const [ox, oy, oz] = dz3dOff(el);
  // el plano se traslada (offset 3D + profundidad Z) y se orienta libremente;
  // se dibuja igual porque las coordenadas se proyectan con la misma matriz
  card.style.transform = `translate3d(${ox.toFixed(1)}px, ${oy.toFixed(1)}px, ${(oz - z * DZ3D_DEPTH).toFixed(1)}px) ` +
    `rotateX(${rx}deg) rotateY(${ry}deg)`;
  const tag = card.querySelector(".dz3d-tag");
  if (tag) tag.textContent = dzLayerLabel(el) + " · z=" + z +
    (rx || ry ? ` · ${Math.round(rx)}°/${Math.round(ry)}°` : "") +
    ((ox || oy || oz) ? " · ⌖" : "");
}
/* fija la orientación del plano i (presets y arrastre comparten esto) */
function dz3dSetRot(i, rx, ry, commit) {
  const d3 = DZ.d3; if (!d3 || i < 0) return;
  const el = d3.els[i];
  rx = Math.round(rx); ry = Math.round(ry);
  if (!rx && !ry) el.removeAttribute("data-rot3d");
  else el.setAttribute("data-rot3d", rx + "," + ry);
  const card = document.querySelector(`#dz3dWorld .dz3d-card[data-i="${i}"]`);
  if (card) dz3dCardZ(card, el);
  if (i === d3.act) dz3dZHandlePlace();
  if (commit) { DZ.dirty = true; dzPersist(); }
}
/* ── PROYECCIÓN pantalla→plano ──
   Matriz total del plano: perspective(stage) · mundo (pan·zoom·órbita) ·
   card (translateZ · rot3d). Como el plano es chato, el mapeo (u,v)→pantalla
   es una homografía 3x3 invertible: con ella dibujamos "en el aire" sin
   depender de offsetX (que solo existe si el evento cae sobre el plano). */
/* offset 3D del plano (data-off3d="x,y,z" en px del mundo) — permite que un
   plano pase por CUALQUIER punto del espacio, no solo por el eje del mundo:
   la base de la precisión al dibujar (anclar la profundidad donde apuntás) */
function dz3dOff(el) {
  const o = (el.getAttribute("data-off3d") || "0,0,0").split(",").map(Number);
  return [o[0] || 0, o[1] || 0, o[2] || 0];
}
/* matriz del plano en el espacio del MUNDO (sin cámara): offset + profundidad + orientación */
function dz3dCardMatrix(el) {
  const [ox, oy, oz] = dz3dOff(el);
  const z = parseFloat(el.getAttribute("data-z")) || 0;
  const [crx, cry] = dz3dRot(el);
  return new DOMMatrix()
    .translate(ox, oy, oz - z * DZ3D_DEPTH)
    .rotateAxisAngle(1, 0, 0, crx)
    .rotateAxisAngle(0, 1, 0, cry);
}
function dz3dPlaneMatrix(el) {
  const d3 = DZ.d3, stage = $("#dz3dStage");
  const persp = parseFloat(getComputedStyle(stage).perspective) || 1400;
  const P = new DOMMatrix();
  P.m34 = -1 / persp;                        // w = 1 − z/d (perspectiva CSS)
  return P.translate(d3.panX, d3.panY)
    .scale(d3.zoom)
    .rotateAxisAngle(1, 0, 0, d3.rx)
    .rotateAxisAngle(0, 1, 0, d3.ry)
    .multiply(dz3dCardMatrix(el));
}
/* núcleo de la proyección inversa: mouse → coords CENTRADAS del plano de
   matriz M (homografía 3x3 invertida por adjunta) */
function dz3dScreenToPlaneM(M, clientX, clientY) {
  const stage = $("#dz3dStage");
  if (!stage) return null;
  const r = stage.getBoundingClientRect();
  const mx = clientX - (r.left + r.width / 2);
  const my = clientY - (r.top + r.height / 2);
  const a = M.m11, b = M.m21, c = M.m41,
        d = M.m12, e = M.m22, f = M.m42,
        g = M.m14, h = M.m24, i = M.m44;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-9) return null;     // plano de canto: sin intersección útil
  const u = ((e * i - f * h) * mx + (c * h - b * i) * my + (b * f - c * e));
  const v = ((f * g - d * i) * mx + (a * i - c * g) * my + (c * d - a * f));
  const w = ((d * h - e * g) * mx + (b * g - a * h) * my + (a * e - b * d));
  if (Math.abs(w) < 1e-9) return null;
  return { x: u / w, y: v / w };
}
/* punto del mouse (clientX/Y) → coordenadas SVG del plano `el` */
function dz3dScreenToPlane(el, clientX, clientY) {
  const d3 = DZ.d3;
  if (!d3) return null;
  const p = dz3dScreenToPlaneM(dz3dPlaneMatrix(el), clientX, clientY);
  if (!p) return null;
  const vb = d3.vb || [0, 0, 1080, 1080];
  const W = vb[2] || 1080, H = vb[3] || 1080;
  return { x: p.x + W / 2 + (vb[0] || 0), y: p.y + H / 2 + (vb[1] || 0) };
}
/* distancia perpendicular de un punto 3D (mundo) al plano `el` */
function dz3dPlaneDist(el, p) {
  const [ox, oy, oz] = dz3dOff(el);
  const z = parseFloat(el.getAttribute("data-z")) || 0;
  const [crx, cry] = dz3dRot(el);
  const n = new DOMMatrix().rotateAxisAngle(1, 0, 0, crx).rotateAxisAngle(0, 1, 0, cry)
    .transformPoint(new DOMPoint(0, 0, 1, 0));           // normal (w=0: solo rota)
  return Math.abs(n.x * (p.x - ox) + n.y * (p.y - oy) + n.z * (p.z - (oz - z * DZ3D_DEPTH)));
}
/* punto de TINTA más cercano a (x,y) en coords del plano, o null si no hay
   nada a menos de `tol` — muestrea los trazos (bbox primero, después puntos) */
function dz3dNearestInk(root, x, y, tol) {
  let best = null, bestD = tol * tol;
  for (const g of root.querySelectorAll("path,line,polyline,polygon,rect,circle,ellipse")) {
    let b; try { b = g.getBBox(); } catch (err) { continue; }
    if (x < b.x - tol || x > b.x + b.width + tol || y < b.y - tol || y > b.y + b.height + tol) continue;
    if (typeof g.getTotalLength !== "function") continue;
    let L; try { L = g.getTotalLength(); } catch (err) { continue; }
    if (!L) continue;
    const step = Math.max(4, L / 300);
    for (let s = 0; s <= L; s += step) {
      const q = g.getPointAtLength(s);
      const dd = (q.x - x) * (q.x - x) + (q.y - y) * (q.y - y);
      if (dd < bestD) { bestD = dd; best = { x: q.x, y: q.y }; }
    }
  }
  return best;
}
/* busca BAJO EL CURSOR un punto de dibujo existente y devuelve su punto 3D
   en el mundo — el ancla de profundidad: el trazo nuevo pasa POR AHÍ, que es
   como Feather logra que dos trazos "se toquen" aunque los dibujes desde
   ángulos distintos. Si hay varios candidatos gana el más cercano a cámara. */
function dz3dPickAnchor(clientX, clientY) {
  const d3 = DZ.d3;
  if (!d3) return null;
  const vb = d3.vb || [0, 0, 1080, 1080];
  const W = vb[2] || 1080, H = vb[3] || 1080;
  let best = null;
  for (let i = 0; i < d3.els.length; i++) {
    const el = d3.els[i];
    if (dz3dIsBackdrop(el, vb)) continue;
    const p = dz3dScreenToPlane(el, clientX, clientY);
    if (!p) continue;
    const card = document.querySelector(`#dz3dWorld .dz3d-card[data-i="${i}"]`);
    const content = card && card.querySelector('[data-dz3d="content"]');
    const ink = content && dz3dNearestInk(content, p.x, p.y, 14);
    if (!ink) continue;
    // anclar al punto de TINTA exacto (no al cursor): el cruce es perfecto
    const local = new DOMPoint(ink.x - (vb[0] || 0) - W / 2, ink.y - (vb[1] || 0) - H / 2, 0, 1);
    const w = dz3dPlaneMatrix(el).transformPoint(local).w;   // menor w = más cerca
    if (!best || w < best.w) best = { w, world: dz3dCardMatrix(el).transformPoint(local), el };
  }
  return best;
}

/* commit de un trazo terminado sobre la capa `el` (índice idx): compartido
   por el dibujo sobre planos (wire) y el dibujo en el aire */
function dz3dCommitStroke(el, idx, pts, tool, drawColor, drawW) {
  if (pts.length < 3) return;
  dzSnapshot();
  const refined = dzRefineStroke(pts);
  let stroke;
  if (tool === "brush") stroke = dzStyleTag(dzBrushRibbon(refined, drawW, drawColor), "paint");
  else {
    stroke = document.createElementNS(SVGNS, "path");
    stroke.setAttribute("d", dzSmoothPath(refined));
    stroke.setAttribute("fill", "none");
    stroke.setAttribute("stroke", drawColor);
    stroke.setAttribute("stroke-width", drawW);
    stroke.setAttribute("stroke-linecap", "round");
    stroke.setAttribute("stroke-linejoin", "round");
    stroke.setAttribute("data-low", "pencil");
    dzStyleTag(stroke, "ink");
  }
  if (!stroke) return;
  if (el.tagName.toLowerCase() === "g") {
    el.appendChild(stroke);
    dzMirrorClone(stroke);                       // espejo en vivo también en 3D
    DZ.dirty = true; dzPersist();
    dz3dSyncCard(idx);
  } else {
    // capa suelta: el trazo se vuelve una capa hermana con la misma pose
    const z = el.getAttribute("data-z");
    if (z) stroke.setAttribute("data-z", z);
    const rot = el.getAttribute("data-rot3d");
    if (rot) stroke.setAttribute("data-rot3d", rot);
    const off = el.getAttribute("data-off3d");
    if (off) stroke.setAttribute("data-off3d", off);
    el.parentNode.insertBefore(stroke, el.nextSibling);
    const mir = dzMirrorClone(stroke);
    DZ.dirty = true; dzPersist();
    dz3dInsertCard(stroke, idx + 1);             // sin reconstruir el mundo
    if (mir) dz3dInsertCard(mir, idx + 2);
  }
  dzBuildLayers();
}

/* ── DIBUJO EN EL AIRE (gesto Feather): con lápiz/pincel, arrastrar sobre el
   vacío dibuja YA desde cualquier ángulo — se reutiliza el plano billboard
   que mira a la cámara actual (±8°) o se crea uno, y el trazo se proyecta
   al plano con dz3dScreenToPlane. Sin eventos sintéticos: matemática. ── */
function dz3dAirDraw(e) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  const d3 = DZ.d3, stage = $("#dz3dStage");
  if (!svg || !d3 || !stage) return;
  const tool = DZ.tool === "brush" ? "brush" : "pencil";
  const rx = Math.round(-d3.rx), ry = Math.round(-d3.ry);
  // ANCLA DE PROFUNDIDAD: si apuntás a un trazo existente, el plano nuevo
  // pasa por ESE punto 3D — dos elipses dibujadas desde ángulos distintos se
  // cruzan donde las apuntaste, no cada una por su lado (precisión Feather)
  let anchor = dz3dPickAnchor(e.clientX, e.clientY);
  // sin tinta bajo el lápiz: manda la PROFUNDIDAD elegida con Ctrl+rueda
  // (offset sobre el eje de visión — el "cursor 3D")
  if (!anchor && d3.airDepth) {
    const n = new DOMMatrix().rotateAxisAngle(1, 0, 0, rx).rotateAxisAngle(0, 1, 0, ry)
      .transformPoint(new DOMPoint(0, 0, 1, 0));         // normal del billboard
    const t = -d3.airDepth * DZ3D_DEPTH;                 // + = fondo (misma escala que el slider Z)
    anchor = { world: new DOMPoint(n.x * t, n.y * t, n.z * t, 1) };
  }
  // ¿ya hay un plano <g> mirando a esta cámara? (±8°: no explotar en planos)
  const dAng = (p, q) => Math.abs(((p - q) % 360 + 540) % 360 - 180);
  const near = (p, q) => dAng(p, q) <= 8;
  const facing = el => {
    if (!el || el.tagName.toLowerCase() !== "g" || dz3dIsBackdrop(el, d3.vb)) return false;
    const [erx, ery] = dz3dRot(el);
    if (!near(erx, rx) || !near(ery, ry)) return false;
    // con ancla: además tiene que pasar cerca del punto anclado
    return !anchor || dz3dPlaneDist(el, anchor.world) <= 8;
  };
  // preferir el plano ACTIVO si sirve: el trazo que sigue cae en el mismo
  // plano que el anterior (continuidad), no en el primer <g> que matchee
  let idx = facing(d3.els[d3.act]) ? d3.act : d3.els.findIndex(facing);
  if (idx < 0) {
    dzSnapshot();
    const g = document.createElementNS(SVGNS, "g");
    g.setAttribute("data-low", "plano");
    if (rx || ry) g.setAttribute("data-rot3d", rx + "," + ry);
    if (anchor) {
      const a = anchor.world;
      g.setAttribute("data-off3d", `${a.x.toFixed(1)},${a.y.toFixed(1)},${a.z.toFixed(1)}`);
    }
    svg.appendChild(g);
    DZ.dirty = true;
    dz3dInsertCard(g, d3.els.length);
    idx = d3.els.length - 1;
    dzBuildLayers();
  }
  dz3dActivate(idx);
  const el = d3.els[idx];
  const card = document.querySelector(`#dz3dWorld .dz3d-card[data-i="${idx}"]`);
  const cs = card && card.querySelector("svg");
  if (!cs) return;
  const p0 = dz3dScreenToPlane(el, e.clientX, e.clientY);
  if (!p0) return;
  const ptrack = {};
  const pts = [[p0.x, p0.y, dzSmoothPressure(_otPressure(e), Object.assign(ptrack, { _horaMuestra: e.timeStamp }))]];
  const drawColor = DZ.drawColor || (tool === "brush" ? "#E93D82" : "#F0450E");
  const drawW = DZ.drawW || 6;
  const live = document.createElementNS(SVGNS, "path");
  live.setAttribute("fill", "none");
  live.setAttribute("stroke", drawColor);
  live.setAttribute("stroke-width", drawW);
  live.setAttribute("stroke-linecap", "round");
  live.setAttribute("stroke-linejoin", "round");
  live.setAttribute("opacity", "0.85");
  cs.appendChild(live);
  try { stage.setPointerCapture(e.pointerId); } catch (err) { /* pointer sintético */ }
  const move = ev => {
    const evs = (ev.getCoalescedEvents && ev.getCoalescedEvents().length)
          ? ev.getCoalescedEvents() : [ev];
    for (const c of evs) {
      const p = dz3dScreenToPlane(el, c.clientX, c.clientY);
      if (p) pts.push([p.x, p.y, dzSmoothPressure(_otPressure(c), Object.assign(ptrack, { _horaMuestra: c.timeStamp }))]);
    }
    live.setAttribute("d", "M " + pts.map(p => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L "));
  };
  const up = () => {
    stage.removeEventListener("pointermove", move); stage.removeEventListener("pointerup", up);
    live.remove();
    dz3dCommitStroke(el, idx, pts, tool, drawColor, drawW);
  };
  stage.addEventListener("pointermove", move);
  stage.addEventListener("pointerup", up);
  e.preventDefault();
}

/* agrega un plano nuevo para dibujar, orientado frente a la cámara (billboard) */
function dz3dAddPlane() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg || !DZ.d3) return;
  dzSnapshot();
  const g = document.createElementNS(SVGNS, "g");
  g.setAttribute("data-low", "plano");
  // frente a la cámara actual: contrarrestar la órbita del mundo
  const rx = Math.round(-DZ.d3.rx), ry = Math.round(-DZ.d3.ry);
  if (rx || ry) g.setAttribute("data-rot3d", rx + "," + ry);
  svg.appendChild(g);
  DZ.dirty = true;
  dz3dInsertCard(g, DZ.d3.els.length);            // sin reconstruir el mundo
  dz3dActivate(DZ.d3.els.length - 1);
  dzSetTool("pencil");
  dzSetStatus("Plano nuevo frente a la cámara — dibujá con lápiz/pincel. Orientalo con los presets o el manejador .");
}
/* Crea un NUEVO plano con orientación predefinida (front/floor/left/right)
   y orbita la cámara para verlo de frente y dibujar cómodo. */
function dz3dAddOrientedPlane(or) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg || !DZ.d3) return;
  const OR = { front: [0, 0], floor: [90, 0], left: [0, 90], right: [0, -90] };
  const VIEW = { front: [0, 0], floor: [-89.9, 0], left: [0, -90], right: [0, 90] };
  const NAMES = { front: "Frente (Z)", floor: "Piso (Y)", left: "Pared izquierda (X)", right: "Pared derecha (X)" };
  const [rx, ry] = OR[or] || [0, 0];
  dzSnapshot();
  const g = document.createElementNS(SVGNS, "g");
  g.setAttribute("data-low", "plano");
  if (rx || ry) g.setAttribute("data-rot3d", rx + "," + ry);
  svg.appendChild(g);
  DZ.dirty = true;
  dz3dInsertCard(g, DZ.d3.els.length);            // sin reconstruir el mundo
  dz3dActivate(DZ.d3.els.length - 1);
  // orbitar (animado) para verlo de frente y dibujar cómodo
  const [vrx, vry] = VIEW[or] || [0, 0];
  dz3dTween({ rx: vrx, ry: vry });
  const stage = $("#dz3dStage");
  if (stage) stage.querySelectorAll(".dz3d-gizmo [data-v]").forEach(x => x.classList.remove("active"));
  dzSetTool("pencil");
  dzSetStatus("Plano nuevo: «" + (NAMES[or] || or) + "» — dibujá con lápiz. Orbitá con arrastre para ver la escena 3D.");
}

function dz3dApply() {
  const d3 = DZ.d3, w = $("#dz3dWorld");
  if (!d3 || !w) return;
  w.style.transform = `translate(${d3.panX}px, ${d3.panY}px) scale(${d3.zoom}) ` +
                      `rotateX(${d3.rx}deg) rotateY(${d3.ry}deg)`;
  dz3dGhostUpdate();               // el fantasma del pincel sigue a la cámara
  const sb = $("#sbZoom");
  if (sb) sb.textContent = Math.round(d3.zoom * 100) + "% · 3D " +
    Math.round(d3.rx) + "°/" + Math.round(d3.ry) + "°";
}

function dz3dActivate(i) {
  const d3 = DZ.d3; if (!d3) return;
  d3.act = i;
  document.querySelectorAll("#dz3dWorld .dz3d-card").forEach(c =>
    c.classList.toggle("act", +c.dataset.i === i));
  const el = d3.els[i];
  DZ.sel = el;                                   // props/rig/walk usan la selección
  const zb = $("#dz3dZbar");
  zb.hidden = false;
  $("#dz3dZname").textContent = dzLayerLabel(el);
  const z = parseFloat(el.getAttribute("data-z")) || 0;
  $("#dz3dZr").value = z; $("#dz3dZn").value = z;
  const zh = $("#dz3dZH"), rh = $("#dz3dRotH");
  if (zh) zh.hidden = false;
  if (rh) rh.hidden = false;
  dz3dZHandlePlace();
  dz3dAxisBadge();
  dz3dApplyToolClass();         // 🔒 refresca pointer-events según tool y plano activo
}

/* mueve el plano activo en el eje Z (slider, manejador y teclado comparten esto) */
function dz3dSetZ(i, z, commit) {
  const d3 = DZ.d3; if (!d3 || i < 0) return;
  const el = d3.els[i];
  z = Math.max(-60, Math.min(400, Math.round(+z || 0)));
  if (z === 0) el.removeAttribute("data-z"); else el.setAttribute("data-z", z);
  $("#dz3dZr").value = z; $("#dz3dZn").value = z;
  const card = document.querySelector(`#dz3dWorld .dz3d-card[data-i="${i}"]`);
  if (card) dz3dCardZ(card, el);
  if (i === d3.act) dz3dZHandlePlace();
  if (commit) { DZ.dirty = true; dzPersist(); dzZPanelRender(); }
}

/* dirección del eje Z del mundo en PANTALLA (px por unidad de data-z) */
function dz3dZDir() {
  const w = $("#dz3dWorld");
  const m = new DOMMatrix(getComputedStyle(w).transform);
  const o = m.transformPoint(new DOMPoint(0, 0, 0));
  const p = m.transformPoint(new DOMPoint(0, 0, -DZ3D_DEPTH));
  return { x: p.x - o.x, y: p.y - o.y };
}

/* pega los manejadores Z (derecha) y rotación (arriba-izq) al plano activo,
   compartiendo su profundidad y orientación para que floten sobre el plano */
function dz3dZHandlePlace() {
  const d3 = DZ.d3, zh = $("#dz3dZH"), rh = $("#dz3dRotH");
  if (!d3 || d3.act < 0) return;
  const el = d3.els[d3.act];
  const z = parseFloat(el.getAttribute("data-z")) || 0;
  const [rx, ry] = dz3dRot(el);
  const [ox, oy, oz] = dz3dOff(el);
  const W = (d3.vb && d3.vb[2]) || 1080, H = (d3.vb && d3.vb[3]) || 1080;
  const base = `translate3d(${ox.toFixed(1)}px, ${oy.toFixed(1)}px, ${(oz - z * DZ3D_DEPTH).toFixed(1)}px) rotateX(${rx}deg) rotateY(${ry}deg)`;
  if (zh) zh.style.transform = base + ` translate(${W / 2 + 30}px, 0)`;
  if (rh) rh.style.transform = base + ` translate(${-W / 2 - 30}px, ${-H / 2}px)`;
}

/* malla de edición + reglas X·Y + capa de guías del plano — UI del visor:
   vive SOLO en el svg del plano, jamás se guarda al archivo */
function dz3dPlaneUI(cs, vb, contentNode) {
  const [x0, y0, W, H] = [vb[0], vb[1], vb[2] || 1080, vb[3] || 1080];
  const mk = (tag, at) => {
    const n = document.createElementNS(SVGNS, tag);
    for (const k in at) n.setAttribute(k, at[k]);
    return n;
  };
  const step = W > 1600 ? 100 : 50, major = step * 2;
  // malla (detrás del dibujo)
  const mesh = mk("g", { "data-dz3d": "mesh", class: "dz3d-mesh" });
  for (let x = x0; x <= x0 + W + 0.1; x += step)
    mesh.appendChild(mk("line", { x1: x, y1: y0, x2: x, y2: y0 + H,
      class: (x - x0) % major === 0 ? "mj" : "mn" }));
  for (let y = y0; y <= y0 + H + 0.1; y += step)
    mesh.appendChild(mk("line", { x1: x0, y1: y, x2: x0 + W, y2: y,
      class: (y - y0) % major === 0 ? "mj" : "mn" }));
  cs.appendChild(mesh);
  cs.appendChild(contentNode);
  // reglas: X arriba (rojo) · Y a la izquierda (verde), en unidades del lienzo
  const rul = mk("g", { "data-dz3d": "rulers", class: "dz3d-rulers" });
  rul.appendChild(mk("rect", { x: x0, y: y0, width: W, height: 17, class: "rbg" }));
  rul.appendChild(mk("rect", { x: x0, y: y0, width: 17, height: H, class: "rbg" }));
  for (let x = x0; x <= x0 + W + 0.1; x += step) {
    const mj = (x - x0) % major === 0;
    rul.appendChild(mk("line", { x1: x, y1: y0, x2: x, y2: y0 + (mj ? 13 : 7), class: "rx" }));
    if (mj && x > x0) {
      const t = mk("text", { x: x + 3, y: y0 + 13, class: "rt" });
      t.textContent = x; rul.appendChild(t);
    }
  }
  for (let y = y0; y <= y0 + H + 0.1; y += step) {
    const mj = (y - y0) % major === 0;
    rul.appendChild(mk("line", { x1: x0, y1: y, x2: x0 + (mj ? 13 : 7), y2: y, class: "ry" }));
    if (mj && y > y0) {
      const t = mk("text", { x: x0 + 3, y: y - 4, class: "rt" });
      t.textContent = y; rul.appendChild(t);
    }
  }
  cs.appendChild(rul);
  cs.appendChild(mk("g", { "data-dz3d": "guides" }));
  // superficie de dibujo: rect transparente que cubre TODO el plano y queda
  // arriba de todo  es siempre el target del puntero, así offsetX/offsetY caen
  // en coordenadas del plano (aunque esté rotado en 3D). fill=transparent recibe
  // eventos (a diferencia de fill=none). Es UI: no se guarda al archivo.
  cs.appendChild(mk("rect", { "data-dz3d": "surf", x: x0, y: y0, width: W, height: H,
                              fill: "transparent" }));
}

/* crea la card 3D de una capa: svg clonado (con defs), malla, reglas y
   superficie de dibujo. Compartida por dz3dBuild y dz3dInsertCard. */
function dz3dMakeCard(el, i) {
  const d3 = DZ.d3, vb = d3.vb;
  const W = vb[2] || 1080, H = vb[3] || 1080;
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  const defs = [...svg.children].filter(n => DZ_SKIP_TAGS.includes(n.tagName.toLowerCase()));
  const card = document.createElement("div");
  card.className = "dz3d-card";
  card.dataset.i = i;
  card.style.cssText = `width:${W}px;height:${H}px;margin-left:${-W / 2}px;margin-top:${-H / 2}px;`;
  const cs = document.createElementNS(SVGNS, "svg");
  cs.setAttribute("viewBox", vb.join(" "));
  cs.setAttribute("width", W); cs.setAttribute("height", H);
  defs.forEach(d => cs.appendChild(d.cloneNode(true)));
  const clone = el.cloneNode(true);
  clone.setAttribute("data-dz3d", "content");
  dz3dPlaneUI(cs, vb, clone);        // malla + contenido + reglas X·Y + guías
  card.appendChild(cs);
  const tag = document.createElement("span");
  tag.className = "dz3d-tag";
  card.appendChild(tag);
  if (dz3dIsBackdrop(el, vb)) card.classList.add("dz3d-bg");   // fondo: fantasma
  dz3dCardZ(card, el);
  dz3dWireCard(card, cs);
  return card;
}

/* inserta un plano nuevo en el mundo SIN reconstruir todo: la cámara no
   parpadea y los demás planos quedan intactos (antes cada trazo sobre una
   capa suelta reconstruía el espacio 3D completo) */
function dz3dInsertCard(el, idx) {
  const d3 = DZ.d3, world = $("#dz3dWorld");
  if (!d3 || !world) return;
  d3.els.splice(idx, 0, el);
  const cards = [...world.querySelectorAll(".dz3d-card")];
  const card = dz3dMakeCard(el, idx);
  if (cards[idx]) world.insertBefore(card, cards[idx]); else world.appendChild(card);
  // renumerar: los handlers leen data-i al momento del evento, así que basta
  [...world.querySelectorAll(".dz3d-card")].forEach((c, j) => c.dataset.i = j);
  if (d3.act >= idx) d3.act++;
  return card;
}

/* refresca el contenido del plano i desde el svg real (tras dibujar/mover) */
function dz3dSyncCard(i) {
  const d3 = DZ.d3; if (!d3) return;
  const card = document.querySelector(`#dz3dWorld .dz3d-card[data-i="${i}"]`);
  const el = d3.els[i];
  if (!card || !el) return;
  const cs = card.querySelector("svg");
  const clone = el.cloneNode(true);
  clone.setAttribute("data-dz3d", "content");
  cs.replaceChild(clone, cs.querySelector('[data-dz3d="content"]'));
  dz3dCardZ(card, el);
}

function dz3dWireCard(card, cs) {
  const surf = cs.querySelector('[data-dz3d="surf"]') || cs;
  surf.addEventListener("pointerdown", e => {
    e.stopPropagation();
    const d3 = DZ.d3;
    // botón derecho/medio/Shift SIEMPRE navegan, incluso sobre un plano —
    // el derecho jamás dibuja (antes pintaba si caía sobre el plano activo)
    if (e.button !== 0 || e.shiftKey) { e.preventDefault(); return dz3dNavStart(e); }
    // índice y capa se leen AL MOMENTO del evento (data-i): las cards pueden
    // renumerarse cuando se insertan planos nuevos sin reconstruir el mundo
    const i = +card.dataset.i;
    const el = d3.els[i];
    if (!el) return;
    const tool = DZ.tool || "select";
    const drawing = (tool === "pencil" || tool === "brush" || tool === "pen");
    // dibujar dibuja YA (activa + traza en el mismo gesto); mover/seleccionar
    // en un plano nuevo solo activa con el primer clic
    if (d3.act !== i) {
      dz3dActivate(i);
      if (!drawing) return;
    }

    // ── dibujo 2D sobre el plano activo (lápiz / pincel), en cualquier ángulo ──
    if (drawing) {
      // si el plano activo NO mira a la cámara (>25°), el trazo va al AIRE
      // (billboard): siempre dibujás donde estás mirando, como Feather.
      // Para dibujar SOBRE un plano inclinado, orientate a él primero
      // (presets Piso/Pared/Frente de la barra Z te orbitan solos).
      if (tool === "pencil" || tool === "brush") {
        const [crx, cry] = dz3dRot(el);
        const dAng = (p, q) => Math.abs(((p - q) % 360 + 540) % 360 - 180);
        if (Math.max(dAng(crx, -d3.rx), dAng(cry, -d3.ry)) > 25)
          return dz3dAirDraw(e);
      }
      // coordenadas por PROYECCIÓN (homografía), no por offsetX: un solo
      // camino matemático para dibujar sobre planos y en el aire, idéntico
      // en pywebview, Chrome y tests — y verificable
      const p0 = dz3dScreenToPlane(el, e.clientX, e.clientY);
      if (!p0) return;
      const ptrack = {};                             // buffer de presión de ESTE trazo
      const pts = [[p0.x, p0.y, dzSmoothPressure(_otPressure(e), Object.assign(ptrack, { _horaMuestra: e.timeStamp }))]];
      const drawColor = DZ.drawColor || (tool === "pencil" ? "#F0450E" : tool === "pen" ? "#F0450E" : "#E93D82");
      const drawW = DZ.drawW || (tool === "pen" ? 2 : 6);
      const live = document.createElementNS(SVGNS, "path");
      live.setAttribute("fill", "none");
      live.setAttribute("stroke", drawColor);
      live.setAttribute("stroke-width", drawW);
      live.setAttribute("stroke-linecap", "round");
      live.setAttribute("stroke-linejoin", "round");
      live.setAttribute("opacity", "0.85");
      cs.appendChild(live);
      try { surf.setPointerCapture(e.pointerId); } catch (err) { /* pointer sintético */ }
      const move = ev => {
        // eventos coalescidos: el trazo captura TODOS los puntos intermedios
        // (misma fidelidad que el dibujo 2D, clave con tableta)
        const evs = (ev.getCoalescedEvents && ev.getCoalescedEvents().length)
          ? ev.getCoalescedEvents() : [ev];
        for (const c of evs) {
          const p = dz3dScreenToPlane(el, c.clientX, c.clientY);
          if (p) pts.push([p.x, p.y, dzSmoothPressure(_otPressure(c), Object.assign(ptrack, { _horaMuestra: c.timeStamp }))]);
        }
        live.setAttribute("d", "M " + pts.map(p => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L "));
      };
      const up = () => {
        surf.removeEventListener("pointermove", move); surf.removeEventListener("pointerup", up);
        live.remove();
        dz3dCommitStroke(el, i, pts, tool, drawColor, drawW);
      };
      surf.addEventListener("pointermove", move);
      surf.addEventListener("pointerup", up);
      e.preventDefault();
      return;
    }

    // ── mover la capa DENTRO de su plano (ejes X·Y locales) con guías ──
    if (tool === "select" || tool === "direct") {
      const P0 = dz3dScreenToPlane(el, e.clientX, e.clientY);
      if (!P0) return;
      const sx = P0.x, sy = P0.y;
      const clone = cs.querySelector('[data-dz3d="content"]');
      const start = dzReadPos(clone);
      const guides = cs.querySelector('[data-dz3d="guides"]');
      const vb = (cs.getAttribute("viewBox") || "0 0 1080 1080").split(/\s+/).map(Number);
      const [x0, y0, W, H] = [vb[0], vb[1], vb[2] || 1080, vb[3] || 1080];
      // guías inteligentes: centro y bordes del lienzo + centros de las otras capas
      let b0 = null;
      try { b0 = clone.getBBox(); } catch (err) { /* sin render */ }
      const tX = [x0 + W / 2], tY = [y0 + H / 2];
      document.querySelectorAll("#dz3dWorld .dz3d-card").forEach(c => {
        if (+c.dataset.i === i) return;
        try {
          const b = c.querySelector('[data-dz3d="content"]').getBBox();
          if (b.width || b.height) { tX.push(b.x + b.width / 2); tY.push(b.y + b.height / 2); }
        } catch (err) { /* vacía */ }
      });
      const SNAP = 8;
      let dx = 0, dy = 0;
      try { surf.setPointerCapture(e.pointerId); } catch (err) { /* pointer sintético */ }
      const move = ev => {
        const P = dz3dScreenToPlane(el, ev.clientX, ev.clientY);
        if (!P) return;
        dx = P.x - sx; dy = P.y - sy;
        guides.innerHTML = "";
        if (b0 && !ev.altKey) {                       // Alt = mover libre, sin imán
          const cx = b0.x + b0.width / 2 + dx, cy = b0.y + b0.height / 2 + dy;
          let gx = null, gy = null;
          for (const t of tX) if (Math.abs(cx - t) < SNAP) { dx += t - cx; gx = t; break; }
          for (const t of tY) if (Math.abs(cy - t) < SNAP) { dy += t - cy; gy = t; break; }
          if (gx === null && Math.abs(b0.x + dx - x0) < SNAP) { dx = x0 - b0.x; gx = x0; }
          if (gx === null && Math.abs(b0.x + b0.width + dx - (x0 + W)) < SNAP) { dx = x0 + W - b0.x - b0.width; gx = x0 + W; }
          if (gy === null && Math.abs(b0.y + dy - y0) < SNAP) { dy = y0 - b0.y; gy = y0; }
          if (gy === null && Math.abs(b0.y + b0.height + dy - (y0 + H)) < SNAP) { dy = y0 + H - b0.y - b0.height; gy = y0 + H; }
          const gl = (x1, y1, x2, y2) => {
            const l = document.createElementNS(SVGNS, "line");
            l.setAttribute("x1", x1); l.setAttribute("y1", y1);
            l.setAttribute("x2", x2); l.setAttribute("y2", y2);
            l.setAttribute("class", "dz3d-gl");
            guides.appendChild(l);
          };
          if (gx !== null) gl(gx, y0, gx, y0 + H);
          if (gy !== null) gl(x0, gy, x0 + W, gy);
        }
        dzWritePos(clone, start, dx, dy);
      };
      const up = () => {
        surf.removeEventListener("pointermove", move); surf.removeEventListener("pointerup", up);
        guides.innerHTML = "";
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        dzSnapshot();
        dzWritePos(el, dzReadPos(el), dx, dy);
        DZ.dirty = true; dzPersist();
        dz3dSyncCard(i);
      };
      surf.addEventListener("pointermove", move);
      surf.addEventListener("pointerup", up);
      e.preventDefault();
    }
  });
}

function dz3dExit(silent) {
  const stage = $("#dz3dStage"); if (stage) stage.remove();
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (svg) svg.style.visibility = "";
  $("#dz3DBtn").classList.remove("active");
  DZ.d3 = null;
  if (!silent) {
    dzPersist();
    dzBuildLayers();
    dzApplyZoom();
    dzSetStatus("Lienzo plano — la profundidad Z de cada capa quedó guardada (cámara multiplano/parallax)");
  }
}
