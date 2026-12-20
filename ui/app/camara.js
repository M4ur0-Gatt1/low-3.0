/* ══ CÁMARA Y ESCENA: encuadre, movimientos y su interacción ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ CÁMARA + ESCENA (estilo Toon Boom/OpenToonz) ═══════════════════════
   La escena vive en <base>_escena.json: claves de cámara por cuadro
   (posición/zoom/rotación), fotogramas clave de dibujo y curva de easing.
   La cámara se edita como un encuadre naranja sobre el lienzo (auto-key:
   moverla en un cuadro deja clave ahí). El play y el export salen POR la
   cámara, con multiplano: elementos con data-z se mueven en parallax. ══ */
const DZ_EASES = {
  linear: t => t,
  in: t => t * t,
  out: t => t * (2 - t),
  inout: t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
};
function dzFrameNum(path) {
  const m = /_f(\d{3})\.svg$/i.exec(path || "");
  return m ? parseInt(m[1], 10) : 1;
}
/* dzSceneSave vive abajo (sección GUARDAR Y ABRIR LA ESCENA) como UNA sola
   función sobre el modelo LowDoc. La definición histórica que guardaba sólo
   la cámara (api.scene_save) quedó eliminada: tener dos funciones con el mismo
   nombre hacía que la de abajo pisara a ésta por hoisting y la cámara legacy
   dejara de persistir sin avisar. */
function dzVB() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  return ((svg && svg.getAttribute("viewBox")) || "0 0 1080 1080").split(/\s+/).map(Number);
}
function dzCamDefault() {
  const vb = dzVB();
  return { cx: vb[0] + vb[2] / 2, cy: vb[1] + vb[3] / 2, w: vb[2], rot: 0 };
}
function dzCamFrame() { return DZ.doc ? DZ.doc.frame : dzFrameNum(DZ.path); }
function dzCamKeys() {
  if (DZ.doc) {
    DZ.doc.scene.camera = DZ.doc.scene.camera || { keys: {} };
    DZ.doc.scene.camera.keys = DZ.doc.scene.camera.keys || {};
    return DZ.doc.scene.camera.keys;
  }
  DZ.scene = DZ.scene || {}; DZ.scene.cam = DZ.scene.cam || {};
  return DZ.scene.cam;
}
/* cámara interpolada en el cuadro `num` (entre claves, con la curva elegida) */
function dzCamAt(num) {
  const cams = dzCamKeys();
  const ks = Object.keys(cams).map(Number).sort((a, b) => a - b);
  if (!ks.length) return dzCamDefault();
  if (cams[num]) return { ...cams[num] };
  let k1 = ks[0], k2 = ks[ks.length - 1];
  if (num <= k1) return { ...cams[k1] };
  if (num >= k2) return { ...cams[k2] };
  for (const k of ks) { if (k <= num) k1 = k; else { k2 = k; break; } }
  const t = (DZ_EASES[(DZ.scene && DZ.scene.ease) || "inout"] || DZ_EASES.inout)((num - k1) / (k2 - k1));
  const a = cams[k1], b = cams[k2];
  return { cx: dzLerp(a.cx, b.cx, t), cy: dzLerp(a.cy, b.cy, t),
           w: dzLerp(a.w, b.w, t), rot: dzLerp(a.rot || 0, b.rot || 0, t) };
}
/* dzCamView (la vista POR la cámara, 2D y estilo After Effects) vive en
   ui/composition/ae-camera.js desde la 3.50. */
function dzHasCam() { return Object.keys(dzCamKeys()).length > 0; }

/* ── overlay del encuadre: arrastrar = mover · esquina = zoom ·  = rotar ──
   AUTO-KEY: cualquier edición deja una clave de cámara en el cuadro actual. */
function dzCamToggle() {
  DZ.camMode = !DZ.camMode;
  DZ.tool = DZ.camMode ? "camera" : "select"; $("#dzCanvas").dataset.tool = DZ.tool;   // el CSS decide con esto si el encuadre agarra el puntero
  $("#dzCamBtn").classList.toggle("active", DZ.camMode);
  $("#tlCamKey").hidden = !DZ.camMode;
  if (DZ.camMode && !DZ.anim && !DZ.doc) { dzAnimToggle(); }   // la cámara vive en la timeline
  dzCamOverlay();
  dzToolOptsRender(); dzSbTool();
  dzSetStatus(DZ.camMode ?
    "🎬 Cámara: arrastrá el marco (mover), la esquina (adentro acerca, afuera aleja), el círculo de arriba (girar) — cada cambio deja CLAVE en este cuadro. Panel Cámara: inicio → final → ▶." : "");
}
function dzCamCur() { return DZ.camDrag || dzCamAt(dzCamFrame()); }
function dzCamOverlay() {
  const box = $("#dzCam");
  if ((!DZ.camMode && !dzCamGuiaActiva()) || (!DZ.path && !DZ.doc) || !$("#dzCanvas").querySelector(":scope > svg")) { box.hidden = true; return; }
  box.classList.toggle("guia", !DZ.camMode);
  const cam = dzCamCur();
  const vb = dzVB();
  const h = cam.w * (vb[3] / vb[2]);
  const c = dzToScreen(cam.cx, cam.cy);
  const e1 = dzToScreen(cam.cx - cam.w / 2, cam.cy), e2 = dzToScreen(cam.cx + cam.w / 2, cam.cy);
  const t1 = dzToScreen(cam.cx, cam.cy - h / 2), t2 = dzToScreen(cam.cx, cam.cy + h / 2);
  const pw = Math.hypot(e2.x - e1.x, e2.y - e1.y), ph = Math.hypot(t2.x - t1.x, t2.y - t1.y);
  box.style.width = pw + "px"; box.style.height = ph + "px";
  box.style.left = (c.x - pw / 2) + "px"; box.style.top = (c.y - ph / 2) + "px";
  box.style.transform = `rotate(${(cam.rot || 0) + (DZ.viewRot || 0)}deg)`;   // la cámara está en el dibujo: gira con la hoja (mesa giratoria)
  const num = dzCamFrame();
  $("#dzCamTag").textContent = "Cámara 2D · F" + String(num).padStart(3, "0") +
    (dzCamKeys()[num] ? " · CLAVE" : " · interpolada");
  box.hidden = false;
}
function dzCamSetKey(cam) {
  const cams = dzCamKeys();
  cams[dzCamFrame()] = {
    cx: Math.round(cam.cx * 10) / 10, cy: Math.round(cam.cy * 10) / 10,
    w: Math.round(cam.w * 10) / 10, rot: Math.round((cam.rot || 0) * 10) / 10 };
  if (DZ.doc) { DZ.doc.touch(); DZ.doc.emit("camera"); } else dzSceneSave();
  dzCamOverlay(); dzTimelineBadges();
}
function dzCamKeyToggle() {
  if (!DZ.camMode) return;
  const cams = dzCamKeys(), num = dzCamFrame();
  if (cams[num]) {
    delete cams[num];
    dzSetStatus("🎬 Clave de cámara del cuadro " + num + " borrada");
  } else {
    cams[num] = dzCamCur();
    dzSetStatus("🎬🔑 Clave de cámara en el cuadro " + num);
  }
  if (DZ.doc) { DZ.doc.touch(); DZ.doc.emit("camera"); } else dzSceneSave();
  dzCamOverlay(); dzTimelineBadges();
}
/* ── interacción de cámara — v2, predecible ──────────────────────────────
   Durante el arrastre se muestra un PREVIEW en vivo (DZ.camDrag) SIN tocar la
   escena; recién al SOLTAR se deja UNA sola clave en el cuadro. Antes cada
   micro-movimiento clavaba un keyframe (comportamiento impredecible), y un
   simple clic sin mover dejaba una clave. Ahora un clic no clava nada. */
function dzCamCommit() {
  if (DZ.camDrag) { dzCamSetKey(DZ.camDrag); DZ.camDrag = null; }
}
function dzCamDrag(e) {
  if (e.target.id === "dzCamSize" || e.target.id === "dzCamRot") return;
  e.preventDefault(); e.stopPropagation();
  const pointerId = e.pointerId;
  const cam0 = dzCamAt(dzCamFrame());
  const start = dzToUser(e.clientX, e.clientY);
  const move = (ev) => {
    if (ev.pointerId !== pointerId) return;
    const p = dzToUser(ev.clientX, ev.clientY);
    let dx = p.x - start.x, dy = p.y - start.y;
    if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }  // recto
    DZ.camDrag = { ...cam0, cx: Math.round((cam0.cx + dx) * 10) / 10, cy: Math.round((cam0.cy + dy) * 10) / 10 };
    dzCamOverlay();
  };
  const up = (ev) => {
    if (ev.pointerId !== pointerId) return;
    document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    if (ev.type !== "pointercancel") dzCamCommit(); else { DZ.camDrag = null; dzCamOverlay(); }
  };
  document.addEventListener("pointermove", move); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
}
function dzCamResize(e) {
  e.preventDefault(); e.stopPropagation();
  const pointerId = e.pointerId;
  const cam0 = dzCamAt(dzCamFrame());
  const start = dzToUser(e.clientX, e.clientY);
  // zoom proporcional a la distancia al centro (alejar la esquina = achicar zoom)
  const d0 = Math.max(1, Math.hypot(start.x - cam0.cx, start.y - cam0.cy));
  const move = (ev) => {
    if (ev.pointerId !== pointerId) return;
    const p = dzToUser(ev.clientX, ev.clientY);
    const d = Math.hypot(p.x - cam0.cx, p.y - cam0.cy);
    const w = Math.max(40, Math.round(cam0.w * (d / d0) * 10) / 10);
    DZ.camDrag = { ...cam0, w };
    dzCamOverlay();
    const vb = dzVB();
    dzSetStatus("🎬 zoom " + Math.round(vb[2] / w * 100) + "% del encuadre");
  };
  const up = (ev) => {
    if (ev.pointerId !== pointerId) return;
    document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up);
    if (ev.type !== "pointercancel") dzCamCommit(); else { DZ.camDrag = null; dzCamOverlay(); }
    dzSetStatus("");
  };
  document.addEventListener("pointermove", move); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
}
function dzCamRotate(e) {
  e.preventDefault(); e.stopPropagation();
  const pointerId = e.pointerId;
  const cam0 = dzCamAt(dzCamFrame());
  const c = dzToScreen(cam0.cx, cam0.cy);
  const cv = $("#dzCanvas").getBoundingClientRect();
  const a0 = Math.atan2(e.clientY - cv.top - c.y, e.clientX - cv.left - c.x);
  const move = (ev) => {
    if (ev.pointerId !== pointerId) return;
    let deg = (cam0.rot || 0) + (Math.atan2(ev.clientY - cv.top - c.y, ev.clientX - cv.left - c.x) - a0) * 180 / Math.PI;
    if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
    DZ.camDrag = { ...cam0, rot: Math.round(deg * 10) / 10 };
    dzCamOverlay();
    dzSetStatus("🎬 rotación " + Math.round(DZ.camDrag.rot) + "°");
  };
  const up = (ev) => {
    if (ev.pointerId !== pointerId) return;
    document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up);
    if (ev.type !== "pointercancel") dzCamCommit(); else { DZ.camDrag = null; dzCamOverlay(); }
    dzSetStatus("");
  };
  document.addEventListener("pointermove", move); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
}
