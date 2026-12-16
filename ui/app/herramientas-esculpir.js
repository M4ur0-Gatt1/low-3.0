/* ══ HERRAMIENTAS VECTORIALES DE ESCULPIR: inflador, manejador de contorno, plancha, pinza e imán ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ═══════════════════════════════════════════════════════════════════════
   HERRAMIENTAS VECTORIALES estilo Toon Boom
   ═══════════════════════════════════════════════════════════════════════ */

/* ── Inflador: seleccioná una forma y arrastrá para inflarla (expandir)
   o Shift+arrastrar para desinflarla (contraer). Escala alrededor del
   centro geométrico con un factor proporcional a la distancia arrastrada. ── */
let INFLATOR = null;   // gesto con geometría original (no acumula error por frame)

const DZ_VECTOR_ATTRS = ["d", "points", "x", "y", "width", "height", "cx", "cy",
  "r", "rx", "ry", "x1", "y1", "x2", "y2", "stroke", "stroke-width",
  "stroke-linejoin", "stroke-linecap"];
function dzVectorRemember(el, journal, attrs = DZ_VECTOR_ATTRS) {
  if (!el || journal.has(el)) return;
  const values = {};
  attrs.forEach(a => { values[a] = el.hasAttribute(a) ? el.getAttribute(a) : null; });
  journal.set(el, values);
}
function dzVectorRestore(journal) {
  if (!journal) return;
  journal.forEach((values, el) => {
    if (!el?.isConnected) return;
    Object.entries(values).forEach(([a, value]) => {
      if(a === "__html") el.innerHTML=value; else if (value == null) el.removeAttribute(a); else el.setAttribute(a, value);
    });
  });
  dzPositionHandle(); dzBuildLayers();
}
function dzVectorBegin(owner, e, state, clear) {
  state.pid = e.pointerId;
  state.journal ||= new Map();
  if (DZPointerController) state.gestureToken = DZPointerController.begin({
    owner: "vector:" + owner, pointerId: e.pointerId,
    cancel: () => { dzVectorRestore(state.journal); clear(); }
  });
  return state;
}
function dzVectorAccept(state, e) {
  if (!state) return false;
  if (state.pid != null && e.pointerId != null && state.pid !== e.pointerId) return false;
  return !DZPointerController || state.gestureToken == null ||
    DZPointerController.accepts(state.gestureToken, state.pid);
}
function dzVectorFinish(state, e) {
  if (!dzVectorAccept(state, e)) return false;
  return !DZPointerController || state.gestureToken == null ||
    DZPointerController.finish(state.gestureToken, state.pid);
}
function dzVectorGestureCancel(reason = "cancel") {
  const active = DZPointerController?.active;
  if (!active || !String(active.owner || "").startsWith("vector:")) return false;
  return DZPointerController.cancel(reason);
}

function dzVectorElementAt(e, shapesOnly = false) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return null;
  let el = e.target?.closest?.("path,line,polyline,polygon,circle,ellipse,rect");
  if (el && svg.contains(el) && !el.closest("[data-locked],g.dz-onion")) {
    if (!shapesOnly || el.tagName.toLowerCase() !== "line") return el;
  }
  return dzPickStroke(e.clientX, e.clientY, 22, true);
}

function dzPointInElement(el, clientX, clientY) {
  try {
    const svg = el.ownerSVGElement, p = svg.createSVGPoint(); p.x = clientX; p.y = clientY;
    return p.matrixTransform(el.getScreenCTM().inverse());
  } catch (_) { return dzToUser(clientX, clientY); }
}

/* EL INFLADOR infla la LINEA —el Pump de OpenToonz—, no la forma: lo pidio
   Mauro. La cuenta y el porque, en ui/vector/inflar-linea.js. */
function dzInflatorDown(e) {
  e.preventDefault(); e.stopPropagation();
  const el = dzPickStroke(e.clientX, e.clientY, 26, true) || DZ.sel || DZ.multi?.[0];
  if (!el) return dzSetStatus("🎈 El inflador trabaja sobre una linea: acercate a un trazo");
  dzSnapshot();
  const journal = new Map(); dzVectorRemember(el, journal);
  if (el.hasAttribute("data-low-brush-points"))
    journal.set(el, { ...journal.get(el), __html: el.innerHTML,
      "data-low-brush-points": el.getAttribute("data-low-brush-points") });
  INFLATOR = dzVectorBegin("inflator", e, { el, journal }, () => { INFLATOR = null; });
  dzInflatorAplicar(e);
}

function dzInflatorAplicar(e) {
  INFLATOR.ultimo = dzInflarPasada(INFLATOR.el, e); INFLATOR.desinflo = !!e.altKey;
  if (INFLATOR.ultimo?.elemento) INFLATOR.el = INFLATOR.ultimo.elemento; dzPositionHandle(); }

function dzInflatorMove(e) {
  if (INFLATOR?.el && dzVectorAccept(INFLATOR, e)) dzInflatorAplicar(e);
}

function dzInflatorUp(e) {
  if (e?.type === "pointercancel") { dzVectorGestureCancel("pointercancel"); return; }
  if (!INFLATOR?.el || !dzVectorFinish(INFLATOR, e)) return;
  dzMarkDirty(); dzBuildLayers();
  dzSetStatus(INFLATOR.ultimo && INFLATOR.ultimo.tipo === "local"
    ? "🎈 Lista: la linea quedo " + (INFLATOR.desinflo ? "mas fina" : "mas gruesa") + " donde pasaste"
    : "🎈 Lista: cambio el grosor de toda la linea");
  INFLATOR = null;
}

/* ── Manejador de contorno: clic en una línea y arrastrá ↕ para cambiar
   el grosor del trazo (stroke-width) en tiempo real. ── */
let HANDLER = null;   // { el, startW }
function dzVectorPrefs() {
  if (DZ.vectorPrefs) return DZ.vectorPrefs;
  let saved = {};
  try { saved = JSON.parse(dzPrefsStorage().getItem("low.2d.vectorTools") || "{}"); } catch (_) { /* valores seguros */ }
  DZ.vectorPrefs = {
    pumpSensitivity: Math.max(1, Math.min(12, +saved.pumpSensitivity || 4)),
    magnetRadius: Math.max(10, Math.min(240, +saved.magnetRadius || 60)),
    magnetStrength: Math.max(.05, Math.min(1, +saved.magnetStrength || .5)),
    ironPasses: Math.max(1, Math.min(5, +saved.ironPasses || 1)),
  };
  return DZ.vectorPrefs;
}
function dzVectorPrefsSet(key, value) {
  const prefs = dzVectorPrefs(); prefs[key] = value;
  try { dzPrefsStorage().setItem("low.2d.vectorTools", JSON.stringify(prefs)); } catch (_) { /* sesión privada */ }
}

/* Elige la LÍNEA (elemento con trazo) más cercana al cursor, no el relleno de
   fondo. Antes las herramientas de línea usaban elementFromPoint crudo  al no
   pegarle justo al trazo fino agarraban el rectángulo de fondo (falso positivo).
   1) si el elemento bajo el cursor tiene trazo, ese; 2) si no, el path/línea
   con stroke MÁS CERCANO dentro de una tolerancia. */
function dzStroked(el) {
  if (!el || !el.getAttribute) return false;
  const s = el.getAttribute("stroke");
  const t = el.tagName.toLowerCase();
  return s && s !== "none" &&
    ["path", "line", "polyline", "polygon", "circle", "ellipse", "rect"].includes(t);
}
function dzEditableVector(el) {
  if (!el || !el.getAttribute) return false;
  const t = el.tagName.toLowerCase();
  if (!["path", "line", "polyline", "polygon", "circle", "ellipse", "rect"].includes(t)) return false;
  return dzStroked(el) || (t === "path" && el.getAttribute("fill") !== "none") ||
    el.getAttribute("data-low") === "brush";
}
function dzPickStroke(clientX, clientY, maxPx, acceptFilled = true) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return null;
  const el = document.elementsFromPoint(clientX, clientY).find(n => !n.closest?.(DZ_UI_SEL)) || null; // a TRAVES de la UI flotante: un tirador de la seleccion tapaba el trazo y la herramienta pedia acercarse
  const atomic = dzAtomicArtwork(el);
  if(atomic && svg.contains(atomic) && !atomic.closest('[data-locked],g.dz-onion') && dzBrushWidthState(atomic)) return atomic;
  if (el && el.closest && el.closest("#dzCanvas svg") && !el.closest("g.dz-onion")) {
    const s = el.closest("path,line,polyline,polygon,circle,ellipse,rect,text");
    if (s && s.tagName.toLowerCase() !== "svg" && (dzStroked(s) || (acceptFilled && dzEditableVector(s)))
        && !s.closest("[data-locked]")) return dzAtomicArtwork(s);
  }
  // nadie con trazo justo debajo  el más cercano por distancia (unidades usuario)
  const tol = maxPx || 16;
  let best = null, bestD = tol;
  svg.querySelectorAll("path,line,polyline,polygon,circle,ellipse,rect").forEach(c => {
    if ((!dzStroked(c) && !(acceptFilled && dzEditableVector(c))) || c.closest("[data-locked]") || c.closest("g.dz-onion")) return;
    let L; try { L = c.getTotalLength(); } catch (err) { return; }
    if (!L) return;
    const step = Math.max(1, L / 180), matrix = c.getScreenCTM();
    if (!matrix) return;
    for (let d = 0; d <= L; d += step) {
      const q = c.getPointAtLength(d);
      const sp = c.ownerSVGElement.createSVGPoint(); sp.x = q.x; sp.y = q.y;
      const screen = sp.matrixTransform(matrix);
      const dist = Math.hypot(screen.x - clientX, screen.y - clientY);
      if (dist < bestD) { bestD = dist; best = c; }
    }
  });
  return dzAtomicArtwork(best);
}
function dzHandlerDown(e) {
  e.preventDefault(); e.stopPropagation();
  // buscar la LÍNEA más cercana (no el fondo)
  const strokeEl = dzPickStroke(e.clientX, e.clientY);
  if (!strokeEl) return dzSetStatus("📏 Acercate más a una línea para ajustar su grosor");
  dzSnapshot();
  const journal = new Map(); dzVectorRemember(strokeEl, journal);
  const brushWidth = dzBrushWidthState(strokeEl);
  if(brushWidth) journal.set(strokeEl,{...journal.get(strokeEl),__html:strokeEl.innerHTML,filter:strokeEl.getAttribute("filter"),'data-grosor':strokeEl.getAttribute('data-grosor'),'data-low-brush-size':strokeEl.getAttribute('data-low-brush-size')});
  // Los pinceles variables son cintas rellenas. Darles un contorno del mismo
  // color permite que la bomba ensanche/afine también esos trazos reales.
  if (!brushWidth && !dzStroked(strokeEl) && strokeEl.tagName.toLowerCase() === "path") {
    const colour = strokeEl.getAttribute("fill") || DZ.drawColor || "#111111";
    strokeEl.setAttribute("stroke", colour);
    strokeEl.setAttribute("stroke-linejoin", "round");
    strokeEl.setAttribute("stroke-linecap", "round");
    strokeEl.setAttribute("stroke-width", "0.5");
  }
  const sw = parseFloat(strokeEl.getAttribute("stroke-width") || getComputedStyle(strokeEl).strokeWidth || "2");
  HANDLER = dzVectorBegin("handler", e,
    { el: strokeEl, brushWidth, startW: brushWidth?.size || (isNaN(sw) ? 2 : sw), startY: e.clientY, journal },
    () => { HANDLER = null; });
  dzSetStatus("📏 Manejador — arrastrá ↕ para engrosar/afinar el trazo");
}

function dzHandlerMove(e) {
  // se llama desde el move global — lo manejamos en dzDrawMove
}

function dzHandlerUp(e) {
  if (e?.type === "pointercancel") { dzVectorGestureCancel("pointercancel"); return; }
  if (!HANDLER?.el || !dzVectorFinish(HANDLER, e)) return;
  dzMarkDirty(); dzBuildLayers(); dzSetStatus("📏 Grosor ajustado");
  HANDLER = null;
}

/* handler se procesa en el mousemove global porque no usa DRAW_TRACK */
function dzHandlerGlobalMove(e) {
  if (!HANDLER?.el || !dzVectorAccept(HANDLER, e)) return;
  const dy = HANDLER.startY - e.clientY;
  const newW = Math.max(0.5, Math.min(200, HANDLER.startW + dy / dzVectorPrefs().pumpSensitivity));
  if(HANDLER.brushWidth) dzBrushWidthApply(HANDLER.el,HANDLER.brushWidth,newW); else HANDLER.el.setAttribute("stroke-width", newW.toFixed(1));
  dzSetStatus("📏 Grosor: " + newW.toFixed(1) + "px");
}

/* ── Plancha: pasá sobre un trazo para suavizarlo progresivamente.
   Cada pasada aplica media móvil  RDP  Catmull-Rom igual que el lápiz. ── */

function dzIronDown(e) {
  e.preventDefault(); e.stopPropagation();
  const el = dzPickStroke(e.clientX, e.clientY);
  if (!el) return dzSetStatus(" Acercate a un trazo para suavizarlo");
  dzSnapshot();
  IRON = dzVectorBegin("iron", e,
    { active:true, lastEl:null, lastX:e.clientX, lastY:e.clientY, journal:new Map() },
    () => { IRON = null; });
  dzIronApply(e);
}

let IRON = null;
function dzIronApply(e) {
  if (!IRON?.active || !dzVectorAccept(IRON, e)) return;
  if (IRON.lastEl && Math.hypot(e.clientX - IRON.lastX, e.clientY - IRON.lastY) < 5) return;
  const el = dzPickStroke(e.clientX, e.clientY, 24);
  if (!el) return;
  dzVectorRemember(el, IRON.journal, ["d", "points"]);
  for (let i = 0; i < dzVectorPrefs().ironPasses; i++) dzIronSmooth(el, false, false);
  IRON.lastEl = el; IRON.lastX = e.clientX; IRON.lastY = e.clientY;
  dzPositionHandle();
}
function dzIronUp(e) {
  if (e?.type === "pointercancel") { dzVectorGestureCancel("pointercancel"); return; }
  if (!IRON?.active || !dzVectorFinish(IRON, e)) return;
  dzMarkDirty(); dzBuildLayers(); dzSetStatus(" Planchado aplicado");
  IRON = null;
}

function dzIronSmooth(el, snapshot = true, finish = true) {
  if (snapshot) dzSnapshot();
  const tag = el.tagName.toLowerCase();
  if (tag === "path") {
    const d = el.getAttribute("d") || "";
    let pts = null;
    try {
      const length = el.getTotalLength(), count = Math.max(8, Math.min(160, Math.ceil(length / 6)));
      pts = Array.from({length:count + 1}, (_, i) => {
        const p = el.getPointAtLength(length * i / count); return [p.x, p.y, .5];
      });
    } catch (_) { pts = dzPathToPoints(d); }
    if (!pts || pts.length < 4) return;
    const refined = dzRefineStroke(pts);
    el.setAttribute("d", dzSmoothPath(refined) + (/\s*[zZ]\s*$/.test(d) ? " Z" : ""));
  } else if (tag === "polyline") {
    const ptsRaw = (el.getAttribute("points") || "").trim().split(/[\s,]+/).map(Number);
    const pts = [];
    for (let i = 0; i + 1 < ptsRaw.length; i += 2)
      pts.push([ptsRaw[i], ptsRaw[i + 1], 0.5]);
    const refined = dzRefineStroke(pts);
    el.setAttribute("points", refined.map(p => Math.round(p[0] * 10) / 10 + " " + Math.round(p[1] * 10) / 10).join(" "));
  }
  if (finish) { dzMarkDirty(); dzBuildLayers(); }
  dzSetStatus(" Plancha — pasá varias veces para alisar más");
}

/* convierte el atributo d de un path a array de puntos [x,y,pr] */
function dzPathToPoints(d) {
  const cmds = dzPathParse(d);
  if (!cmds) return null;
  const pts = [];
  for (const s of cmds) {
    if (s.c === "Z") continue;
    pts.push([s.n[s.n.length - 2], s.n[s.n.length - 1], 0.5]);
  }
  return pts;
}

/* ── Pinza: clic en el borde de un trazado para cortarlo en dos.
   Encuentra el punto más cercano del path al clic y lo parte ahí. ── */

function dzPliersDown(e) {
  e.preventDefault(); e.stopPropagation();
  const pathEl = dzPickStroke(e.clientX, e.clientY);
  if (!pathEl || pathEl.tagName.toLowerCase() !== "path")
    return dzSetStatus("✂ Acercate al borde de un trazado (path) para cortarlo");
  dzSnapshot();
  const p = dzPointInElement(pathEl, e.clientX, e.clientY);
  const cmds = dzPathParse(pathEl.getAttribute("d") || "");
  if (!cmds || cmds.length < 2) return;
  // encontrar el segmento más cercano al clic
  let bestSeg = -1, bestDist = Infinity, bestT = 0.5;
  for (let i = 0; i < cmds.length - 1; i++) {
    const s1 = cmds[i], s2 = cmds[i + 1];
    if (s1.c === "Z" || s2.c === "Z") continue;
    const x1 = s1.n[s1.n.length - 2], y1 = s1.n[s1.n.length - 1];
    const x2 = s2.n[s2.n.length - 2], y2 = s2.n[s2.n.length - 1];
    // punto más cercano en segmento
    const dx = x2 - x1, dy = y2 - y1;
    const L2 = dx * dx + dy * dy;
    let t = L2 ? Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / L2)) : 0.5;
    const cx = x1 + t * dx, cy = y1 + t * dy;
    const d = Math.hypot(p.x - cx, p.y - cy);
    if (d < bestDist) { bestDist = d; bestSeg = i; bestT = t; }
  }
  if (bestSeg < 0 || bestDist > 25 / (DZ.zoom || 1)) return dzSetStatus("✂ Muy lejos del trazo — acercate más al borde");
  // partir el path en bestSeg
  const s1 = cmds[bestSeg], s2 = cmds[bestSeg + 1];
  const x1 = s1.n[s1.n.length - 2], y1 = s1.n[s1.n.length - 1];
  const x2 = s2.n[s2.n.length - 2], y2 = s2.n[s2.n.length - 1];
  const mx = x1 + bestT * (x2 - x1), my = y1 + bestT * (y2 - y1);
  // primer path: desde 0 hasta bestSeg + punto de corte
  const cmds1 = cmds.slice(0, bestSeg + 1);
  const lastCmd = cmds1[cmds1.length - 1];
  lastCmd.n[lastCmd.n.length - 2] = mx;
  lastCmd.n[lastCmd.n.length - 1] = my;
  // segundo path: M al punto de corte + resto
  const cmds2 = [{ c: "M", n: [mx, my] }];
  // modificar el primer comando del resto para que empiece desde el corte
  const restStart = cmds[bestSeg + 1];
  restStart.n[restStart.n.length - 2] = x2;  // mantener el final igual
  restStart.n[restStart.n.length - 1] = y2;
  // arrancar el resto con M en el corte
  cmds2.push({ c: "L", n: [x2, y2] });
  for (let i = bestSeg + 2; i < cmds.length; i++) cmds2.push(cmds[i]);
  // crear los dos paths nuevos
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  const NS = "http://www.w3.org/2000/svg";
  const el1 = document.createElementNS(NS, "path");
  el1.setAttribute("d", dzPathBuild(cmds1));
  copyStyle(pathEl, el1);
  const el2 = document.createElementNS(NS, "path");
  el2.setAttribute("d", dzPathBuild(cmds2));
  copyStyle(pathEl, el2);
  pathEl.parentNode.insertBefore(el1, pathEl);
  pathEl.parentNode.insertBefore(el2, pathEl);
  pathEl.remove();
  dzSelect(el1);
  dzMarkDirty(); dzBuildLayers();
  dzSetStatus("✂ Trazo cortado en dos — el primero queda seleccionado");
}

function copyStyle(src, dst) {
  for (const attr of ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity", "data-low"]) {
    const v = src.getAttribute(attr);
    if (v) dst.setAttribute(attr, v);
  }
}

/* ── Imán: deforma los vértices cercanos de TODOS los trazados visibles.
   Clic y arrastrá: los puntos dentro del radio son atraídos hacia el cursor.
   Como el magnet warp de Toon Boom. ── */
let MAGNET = null;   // { active, radius }

function dzMagnetDown(e) {
  e.preventDefault(); e.stopPropagation();
  dzSnapshot();
  MAGNET = dzVectorBegin("magnet", e,
    { active: true, radius: dzVectorPrefs().magnetRadius / (DZ.zoom || 1), journal:new Map() },
    () => { MAGNET = null; });
  // Sin ancla cerca no movia NADA y decia «Deformacion aplicada»: se agrega el punto que falta (ui/vector/puntos-linea.js).
  MAGNET.agrego = dzMagnetAsegurarAncla(dzPickStroke(e.clientX, e.clientY, 26, true), e, MAGNET);
  dzMagnetApply(e);
  dzSetStatus("🧲 Imán activo — arrastrá para deformar · soltá para terminar");
}

function dzMagnetMove(e) {
  if (!MAGNET?.active || !dzVectorAccept(MAGNET, e)) return;
  dzMagnetApply(e);
}

function dzMagnetApply(e) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  const paths = svg.querySelectorAll("path,polygon,polyline,line");
  let moved = 0;
  for (const el of paths) {
    if (el.closest("g.dz-onion") || el.closest("[data-locked]")) continue;
    const p = dzPointInElement(el, e.clientX, e.clientY);
    // Radio expresado en coordenadas locales del elemento, incluso si la capa
    // está trasladada, rotada o escalada.
    let localRadius = MAGNET.radius;
    try {
      const m = el.getScreenCTM();
      const pxPerUnit = Math.max(.001, (Math.hypot(m.a, m.b) + Math.hypot(m.c, m.d)) / 2);
      localRadius = dzVectorPrefs().magnetRadius / pxPerUnit;
    } catch (_) { /* usar radio del lienzo */ }
    const r2 = localRadius * localRadius;
    const tag = el.tagName.toLowerCase();
    dzVectorRemember(el, MAGNET.journal, tag === "path" ? ["d"] :
      (tag === "line" ? ["x1","y1","x2","y2"] : ["points"]));
    if (tag === "path") {
      const cmds = dzPathParse(el.getAttribute("d") || "");
      if (!cmds) continue;
      let dirty = false;
      for (const s of cmds) {
        if (s.c === "Z") continue;
        const lx = s.n[s.n.length - 2], ly = s.n[s.n.length - 1];
        const dx = p.x - lx, dy = p.y - ly;
        const d2 = dx * dx + dy * dy;
        if (d2 < r2) {
          const force = 1 - Math.sqrt(d2) / localRadius;
          s.n[s.n.length - 2] = lx + dx * force * dzVectorPrefs().magnetStrength;
          s.n[s.n.length - 1] = ly + dy * force * dzVectorPrefs().magnetStrength;
          dirty = true; moved++;
        }
      }
      if (dirty) el.setAttribute("d", dzPathBuild(cmds));
    } else if (tag === "polygon" || tag === "polyline") {
      const pts = (el.getAttribute("points") || "").trim().split(/[\s,]+/).map(Number);
      let dirty = false;
      for (let i = 0; i + 1 < pts.length; i += 2) {
        const dx = p.x - pts[i], dy = p.y - pts[i + 1];
        if (dx * dx + dy * dy < r2) {
          const force = 1 - Math.hypot(dx, dy) / localRadius;
          pts[i] += dx * force * dzVectorPrefs().magnetStrength;
          pts[i + 1] += dy * force * dzVectorPrefs().magnetStrength;
          dirty = true; moved++;
        }
      }
      if (dirty) el.setAttribute("points", pts.map(v => Math.round(v * 100) / 100).join(" "));
    } else if (tag === "line") {
      for (const attr of ["x1", "y1", "x2", "y2"]) {
        const v = +el.getAttribute(attr);
        const isY = attr[0] === "y";
        const dx = p.x - (isY ? (+el.getAttribute(attr === "y1" ? "x1" : "x2")) : v);
        const dy = p.y - (isY ? v : (+el.getAttribute(attr === "x1" ? "y1" : "y2")));
        if (dx * dx + dy * dy < r2) {
          const force = 1 - Math.hypot(dx, dy) / localRadius;
          if (isY) el.setAttribute(attr, v + dy * force * dzVectorPrefs().magnetStrength);
          else el.setAttribute(attr, v + dx * force * dzVectorPrefs().magnetStrength);
          moved++;
        }
      }
    }
  }
  if (moved) dzSetStatus("🧲 Imán — " + moved + " puntos afectados");
}

function dzMagnetUp(e) {
  if (e?.type === "pointercancel") { dzVectorGestureCancel("pointercancel"); return; }
  if (!MAGNET?.active || !dzVectorFinish(MAGNET, e)) return;
  dzMarkDirty(); dzBuildLayers(); dzSetStatus("🧲 Deformación aplicada");
  MAGNET = null;
}
