/* ══ ACTUACIÓN, animación de elementos, titiritero y caminata ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ 🎥 ACTUACIÓN — titiritero digital (Momo/motion-sketch) ═══════════════
   Marcás el lapso, ⏹, y ACTUÁS el movimiento arrastrando la pieza en vivo
   (Shift = rotarla desde su pivote, como el bastón del títere). Las pasadas
   anteriores SE REPRODUCEN mientras grabás la nueva — animación por capas,
   una pieza por toma. Al cortar, la actuación se vuelve claves de rig. */
function dzPerfFps() { return Math.max(1, Math.min(60, +($("#tlFps") && $("#tlFps").value) || 12)); }
function dzPerfDur() { return Math.max(0.5, Math.min(30, +($("#perfDur") && $("#perfDur").value) || 3)); }

function dzPerfRec() {
  if (DZ.perf && DZ.perf.rec) { dzPerfRecEnd(true); return; }   // cortar antes
  if (!DZ.rigMode) return dzSetStatus("🎥 Activá el modo rig () primero");
  if (!DZ.scene) DZ.scene = {};
  let n = 3;
  $("#perfRec").classList.add("rec");
  dzSetStatus("🎥 " + n + "…");
  const cd = setInterval(() => {
    n--;
    if (n > 0) { dzSetStatus("🎥 " + n + "…"); return; }
    clearInterval(cd);
    const dur = dzPerfDur(), fps = dzPerfFps();
    DZ.perf = { rec: { t0: performance.now(), dur, fps, take: {}, active: null } };
    const loop = () => {
      if (!DZ.perf || !DZ.perf.rec) return;
      const t = (performance.now() - DZ.perf.rec.t0) / 1000;
      if (t >= dur) { dzPerfRecEnd(); return; }
      // replay de las pistas ya grabadas (menos la pieza que estás actuando)
      const num = 1 + t * fps;
      const active = DZ.perf.rec.active, live = DZ.perf.rec.livePose;
      dzRigApplyLive(num, active && live ? { [active]: live } : {});
      dzSetStatus("⏹ " + t.toFixed(1) + " / " + dur + "s — ¡actuá! (arrastrá la pieza · Shift rota)");
      DZ.perf.rec.raf = requestAnimationFrame(loop);
    };
    DZ.perf.rec.raf = requestAnimationFrame(loop);
  }, 700);
}
function dzPerfRecEnd(early) {
  const rec = DZ.perf && DZ.perf.rec;
  if (!rec) return;
  cancelAnimationFrame(rec.raf);
  DZ.perf = null;
  $("#perfRec").classList.remove("rec");
  const ids = Object.keys(rec.take).filter(id => rec.take[id].length > 1);
  if (!ids.length) { dzSetStatus("🎥 Toma vacía — no moviste ninguna pieza. ⏹ y arrastrá durante la cuenta."); return; }
  // remuestrear la actuación a una clave por cuadro del lapso
  const N = Math.max(2, Math.round(rec.dur * rec.fps));
  for (const id of ids) {
    const ss = rec.take[id];
    const keys = { ...(dzRigTracks()[id] || {}) };
    for (let f = 1; f <= N + 1; f++) {
      const tf = (f - 1) / rec.fps;
      let a = ss[0], b = ss[ss.length - 1];
      if (tf <= a.t) b = a;
      else if (tf >= b.t) a = b;
      else for (let i = 0; i < ss.length - 1; i++)
        if (ss[i].t <= tf && ss[i + 1].t >= tf) { a = ss[i]; b = ss[i + 1]; break; }
      const u = (b.t === a.t) ? 0 : (tf - a.t) / (b.t - a.t);
      keys[f] = {
        x: Math.round(dzLerp(a.x, b.x, u) * 10) / 10,
        y: Math.round(dzLerp(a.y, b.y, u) * 10) / 10,
        r: Math.round(dzLerp(a.r || 0, b.r || 0, u) * 10) / 10,
        sx: dzLerp(a.sx == null ? 1 : a.sx, b.sx == null ? 1 : b.sx, u),
        sy: dzLerp(a.sy == null ? 1 : a.sy, b.sy == null ? 1 : b.sy, u),
      };
    }
    if (DZ.doc) DZ.doc.replaceRigKeys(id, keys, "Grabar actuación");
    else { DZ.scene.rig = DZ.scene.rig || {}; DZ.scene.rig[id] = keys; }
  }
  if (!DZ.doc) dzSceneSave(); dzTimelineBadges(); dzRigPanelSync();
  dzSetStatus("🎥 Toma lista: " + ids.join(", ") + " (" + N + " claves). Otra ⏹ suma la próxima pieza.  para verla.");
  dzPerfPlay();
}
/* reproducir la actuación completa (reloj virtual, claves fraccionales) */
function dzPerfPlay() {
  if (DZ.perfPlaying) { DZ.perfPlaying = false; return; }
  const dur = dzPerfDur(), fps = dzPerfFps();
  DZ.perfPlaying = true;
  const t0 = performance.now();
  const loop = () => {
    if (!DZ.perfPlaying) { dzRigApplyLive(dzRigCur()); return; }
    const t = (performance.now() - t0) / 1000;
    if (t >= dur) { DZ.perfPlaying = false; dzRigApplyLive(dzRigCur()); dzSetStatus("🎥 fin de la actuación"); return; }
    dzRigApplyLive(1 + t * fps);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
/*  suavizado: promedio móvil sobre las claves — saca el temblor del pulso */
function dzPerfSmooth() {
  const rig = dzRigTracks();
  let done = 0;
  for (const id of Object.keys(rig)) {
    const ks = Object.keys(rig[id]).map(Number).sort((a, b) => a - b);
    if (ks.length < 3) continue;
    const orig = ks.map(k => ({ ...rig[id][k] }));
    for (let i = 1; i < ks.length - 1; i++) {
      const p = orig[i - 1], c = orig[i], nx = orig[i + 1];
      rig[id][ks[i]] = {
        x: Math.round((p.x + 2 * c.x + nx.x) / 4 * 10) / 10,
        y: Math.round((p.y + 2 * c.y + nx.y) / 4 * 10) / 10,
        r: Math.round(((p.r || 0) + 2 * (c.r || 0) + (nx.r || 0)) / 4 * 10) / 10,
        sx: c.sx == null ? (c.s == null ? 1 : c.s) : c.sx,
        sy: c.sy == null ? (c.s == null ? 1 : c.s) : c.sy,
      };
    }
    if (DZ.doc) DZ.doc.replaceRigKeys(id, rig[id], "Suavizar actuación");
    done++;
  }
  if (!DZ.doc) dzSceneSave(); dzRigApplyLive(dzRigCur()); dzRigPanelSync();
  dzSetStatus(done ? " actuación suavizada (" + done + " pista(s)) — repetí para más suave" : " no hay pistas para suavizar");
}
/*  generar los cuadros del lapso (mismo dibujo; el rig se aplica al exportar) */
async function dzPerfBake() {
  if (DZ.doc) { const r = dzSostenerHastaCuadro(DZ.doc, Math.max(2, Math.round(dzPerfDur() * dzPerfFps()))); dzTimelineBadges(); return dzSetStatus(r.error ? " " + r.error : " " + r.hasta + " cuadros listos (" + r.puestos + " nuevos, el mismo dibujo) — el esqueleto lo mueve en todo el lapso"); } if (!DZ.anim) return dzSetStatus(" Abrí la animación (🎞) primero");
  const N = Math.max(2, Math.round(dzPerfDur() * dzPerfFps()));
  if (N > 200) return dzSetStatus(" Demasiados cuadros (" + N + ") — bajá duración o fps");
  await dzPersist();
  let cur = DZ.anim.frames.length;
  dzSetStatus(" generando cuadros… (" + cur + "/" + N + ")");
  let last = DZ.anim.frames[DZ.anim.frames.length - 1];
  while (cur < N) {
    const r = await api.dup_frame(last);
    if (r && r.error) return dzSetStatus(" " + r.error);
    last = r.path; cur++;
    if (cur % 6 === 0) dzSetStatus(" generando cuadros… (" + cur + "/" + N + ")");
  }
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
  await dzTimelineRefresh();
  dzSetStatus(" " + cur + " cuadros listos — la actuación sale en el export (GIF/video)");
}

/* ══ animación de ELEMENTOS (pegs de Toon Boom, versión LOW) ═══════════
   ↦ interpolación de movimiento: fijás inicio, movés el elemento al final
   y LOW genera los cuadros del recorrido con la curva elegida.
   ⏹ grabación en vivo: arrastrás el elemento y el recorrido REAL de tu mano
   (con sus tiempos) se convierte en cuadros — actuación en vivo. ══ */
function dzElPath(el) {
  // ruta de índices desde el svg raíz (las capas de UI van siempre al final,
  // así que los índices del contenido se mantienen entre vivo y serializado)
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  const path = [];
  let n = el;
  while (n && n !== svg) {
    const p = n.parentNode;
    if (!p) return null;
    path.unshift([...p.children].indexOf(n));
    n = p;
  }
  return n === svg ? path : null;
}
function dzElAt(root, path) {
  let n = root;
  for (const i of path) { n = n.children[i]; if (!n) return null; }
  return n;
}
function dzPosDelta(a, b) {
  if (a.mode === "c") return [b.cx - a.cx, b.cy - a.cy]; if (a.mode === "xy") return [b.x - a.x, b.y - a.y];
  if (a.mode === "matrix") { const L = a.rootToParent, px = b.base.e - a.base.e, py = b.base.f - a.base.f, det = (L.a * L.d - L.b * L.c) || 1; return [(L.d * px - L.c * py) / det, (L.a * py - L.b * px) / det]; }   // dzReadPos devuelve una MATRIZ: sin esto la resta daba NaN y la 🏃 escribía el objeto en NaN (desaparecía)
  return [b.tx - a.tx, b.ty - a.ty];
}
async function dzTweenFrames(baseSvgText, elPath, offsets) {
  // genera un cuadro por offset [dx,dy,rot] (en orden) insertándolos tras el actual
  // pivote de rotación: bbox del elemento VIVO — los clones no están montados y
  // getBBox() en un árbol desmontado devuelve 0×0 (giraría sobre el origen)
  let cx = 540, cy = 540; const alDoc = !DZ.path && !!DZ.doc, nuevos = [];   // en un .low los cuadros van al documento, no a archivos _fNNN.svg
  const live = dzElAt($("#dzCanvas").querySelector(":scope > svg"), elPath);
  if (live && live.getBBox) {
    try { const b = live.getBBox(); cx = b.x + b.width / 2; cy = b.y + b.height / 2; } catch (e) { /* sin render */ }
  }
  for (let k = offsets.length - 1; k >= 0; k--) {
    const tmp = document.createElement("div"); tmp.innerHTML = baseSvgText;
    const svg2 = tmp.querySelector("svg");
    const el2 = dzElAt(svg2, elPath);
    if (!el2) return "no encontré el elemento en el cuadro clonado";
    dzWritePos(el2, dzReadPos(el2), offsets[k][0], offsets[k][1]);
    if (offsets[k][2]) {
      const tr = el2.getAttribute("transform") || "";
      el2.setAttribute("transform", (tr ? tr + " " : "")
        + `rotate(${offsets[k][2]} ${cx + offsets[k][0]} ${cy + offsets[k][1]})`);
    }
    if (alDoc) { nuevos.unshift(svg2.innerHTML); continue; }   const r = await api.insert_frame(DZ.path, svg2.outerHTML);
    if (r && r.error) return r.error;
  }
  if (alDoc) { const t = dzCuadrosAlDocumento(DZ.doc, nuevos, DZ.doc.frame || 1); if (t && t.error) return t.error; dzDocGoTo(t.desde); }   return null;
}
async function dzMoveTween() {
  if (!DZ.anim) return sysMsg("↦ Abrí la animación (🎞) primero");
  if (!DZ.moveT) {
    if (!DZ.sel) return dzSetStatus("↦ Elegí el elemento con la flecha y tocá «Interpolación de movimiento» (↦, en la línea de tiempo) para fijar el INICIO");
    const path = dzElPath(DZ.sel);
    if (!path) return dzSetStatus("↦ Ese elemento no se puede animar (no cuelga del lienzo)");
    DZ.moveT = { el: DZ.sel, path, start: dzReadPos(DZ.sel) };
    $("#tlMove").classList.add("rec");
    dzSetStatus("↦ INICIO fijado. Arrastrá el elemento a su posición FINAL y tocá «Interpolación de movimiento» (↦) otra vez.");
    return;
  }
  const t = DZ.moveT; DZ.moveT = null; $("#tlMove").classList.remove("rec");
  if (!t.el.isConnected) return dzSetStatus("↦ El elemento ya no está — cancelo");
  const [dx, dy] = dzPosDelta(t.start, dzReadPos(t.el));
  if (Math.abs(dx) + Math.abs(dy) < 2)
    return dzSetStatus("↦ No lo moviste de lugar — cancelo. Fijá el inicio, arrastrá y volvé a tocar «Interpolación de movimiento» (↦).");
  openModal(`<h2>↦ Interpolación de movimiento</h2>
    <div class="sub">Recorrido: ${Math.round(Math.hypot(dx, dy))} unidades. El elemento vuelve al inicio
    y se generan los cuadros del viaje (el último queda en la posición final).</div>
    <div class="dz-style-row">
      <span class="dz-hint">Cuadros</span>
      <input type="number" id="mtN" class="dz-win" value="6" min="2" max="24">
      <span class="dz-hint">Curva</span>
      <select id="mtEase" class="langsel">
        <option value="linear">Lineal</option>
        <option value="in">Ease in (acelera)</option>
        <option value="out">Ease out (frena)</option>
        <option value="inout" selected>Ease in-out (natural)</option>
      </select>
    </div>
    <div class="m-actions">
      <button class="ghost" id="mCancel">Cancelar</button>
      <button class="primary" id="mtGo">↦ Generar</button>
    </div>`);
  $("#mCancel").onclick = () => { closeModal(); };
  $("#mtGo").onclick = async () => {
    const n = Math.max(2, Math.min(24, +$("#mtN").value || 6));
    const fn = DZ_EASES[$("#mtEase").value] || DZ_EASES.inout;
    closeModal();
    // el elemento vuelve al INICIO en este cuadro; los nuevos hacen el viaje
    dzWritePos(t.el, dzReadPos(t.el), -dx, -dy);
    dzMarkDirty();
    await dzPersist();
    const base = dzSerialize($("#dzCanvas").querySelector(":scope > svg"));
    dzSetStatus("↦ Generando " + n + " cuadros del recorrido…");
    const offs = [];
    for (let k = 1; k <= n; k++) offs.push([dx * fn(k / n), dy * fn(k / n)]);
    const err = await dzTweenFrames(base, t.path, offs);
    if (err) return dzSetStatus(" " + err);
    DZ.anim.cache = {};
    try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
    await dzTimelineRefresh(); dzOnionUpdate(); dzTimelineBadges();
    dzSetStatus("↦ " + n + " cuadros generados — reproducí (Enter) para ver el movimiento.");
  };
}
/* ⏹ grabación en vivo: armás la grabación, arrastrás el elemento y el
   recorrido con SUS TIEMPOS reales se muestrea al fps de la timeline */
function dzRecToggle() {
  if (!DZ.anim) return sysMsg("⏹ Abrí la animación (🎞) primero");
  if (DZ.rec) { DZ.rec = null; $("#tlRec").classList.remove("rec"); dzSetStatus("⏹ Grabación desarmada"); return; }
  DZ.rec = { armed: true };
  $("#tlRec").classList.add("rec");
  dzSetStatus("⏹ Grabación ARMADA: agarrá un elemento y arrastralo actuando el movimiento — al soltar, cada instante se vuelve un cuadro.");
}
async function dzRecFinish(rec) {
  $("#tlRec").classList.remove("rec");
  DZ.rec = null;
  const fps = Math.max(1, Math.min(60, +$("#tlFps").value || 12));
  const dur = rec.samples.length ? rec.samples[rec.samples.length - 1][2] : 0;
  let nFrames = Math.min(48, Math.max(2, Math.round(dur / 1000 * fps)));
  if (rec.samples.length < 2 || dur < 120)
    return dzSetStatus("⏹ Muy corto — arrastrá el recorrido completo con el mouse apretado.");
  // remuestrear el gesto al fps de la timeline (interpolando entre muestras)
  const at = (ms) => {
    let i = rec.samples.findIndex(s => s[2] >= ms);
    if (i < 0) return rec.samples[rec.samples.length - 1];
    if (i === 0) return rec.samples[0];
    const a = rec.samples[i - 1], b = rec.samples[i];
    const f = (ms - a[2]) / Math.max(1, b[2] - a[2]);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const offs = [];
  for (let k = 1; k <= nFrames; k++) offs.push(at(dur * k / nFrames));
  // el elemento vuelve al inicio del gesto en el cuadro actual
  dzWritePos(rec.el, dzReadPos(rec.el), -rec.last[0], -rec.last[1]);
  dzMarkDirty();
  await dzPersist();
  const base = dzSerialize($("#dzCanvas").querySelector(":scope > svg"));
  dzSetStatus("⏹ Convirtiendo tu actuación en " + nFrames + " cuadros…");
  const err = await dzTweenFrames(base, rec.path, offs);
  if (err) return dzSetStatus(" " + err);
  DZ.anim.cache = {};
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
  await dzTimelineRefresh(); dzOnionUpdate(); dzTimelineBadges();
  dzSetStatus("⏹ Actuación grabada: " + nFrames + " cuadros a " + fps + " fps — dale .");
}

/* ══ 🎞 TITIRITERO (marioneta digital) ═══════════════════════════════════
   Grabación en vivo de performance: apretás REC, manipulás el muñeco en
   tiempo real (arrastrás/rotás cabeza, brazos, piezas del rig) y LOW captura
   la escena entera cada 1/fps segundos como cuadros — hasta que parás. Es el
   titiritero de varilla (rod puppet) digital: la actuación ES la animación.
   A diferencia de la grabación en vivo (un elemento), acá capturás TODO lo
   que muevas, con las manos, en wall-clock real. ══ */
function dzPuppetToggle() {
  if (DZ.pup && DZ.pup.recording) { dzPuppetStop(); return; }
  if (DZ.pup && DZ.pup.counting) { return; }        // en cuenta regresiva
  if (!DZ.anim) { dzAnimToggle(); }                 // el titiritero vive en la timeline
  if (!DZ.path && !DZ.doc) return sysMsg("🎞 Abrí o creá un documento primero.");
  // cuenta regresiva 3·2·1 para que agarres el muñeco listo
  DZ.pup = { counting: true, recording: false, snaps: [] };
  dzPuppetHUD("preparate…");
  let n = 3;
  const tick = () => {
    if (!DZ.pup || !DZ.pup.counting) return;        // cancelado
    if (n > 0) { dzPuppetHUD(" " + n); n--; setTimeout(tick, 700); }
    else dzPuppetStart();
  };
  tick();
}
function dzPuppetStart() {
  const fps = Math.max(1, Math.min(60, +$("#tlFps").value || 12));
  DZ.pup = { recording: true, counting: false, snaps: [], t0: performance.now(), fps };
  $("#tlPuppet").classList.add("rec");
  dzPuppetHUD(" REC  0.0s · 0 cuadros");
  // capturá la escena entera cada 1/fps mientras manipulás el muñeco
  DZ.pup.timer = setInterval(() => {
    const svg = $("#dzCanvas").querySelector(":scope > svg");
    if (!svg) return;
    DZ.pup.snaps.push(!DZ.path && DZ.doc ? dzCanvasInner() : dzSerialize(svg));   // en un .low la toma va ADENTRO del documento: se guarda el contenido de la mesa, no el <svg> entero
    const secs = ((performance.now() - DZ.pup.t0) / 1000).toFixed(1);
    dzPuppetHUD(" REC  " + secs + "s · " + DZ.pup.snaps.length + " cuadros");
  }, 1000 / fps);
  dzSetStatus("🎞 GRABANDO — movés el muñeco con la mano; cada instante es un cuadro. Apretá 🎞 (o Esc) para cortar.");
}
async function dzPuppetStop() {
  const pup = DZ.pup; DZ.pup = null;
  if (pup && pup.timer) clearInterval(pup.timer);
  $("#tlPuppet").classList.remove("rec");
  dzPuppetHUD(null);
  if (!pup || !pup.recording) { dzSetStatus("🎞 Titiritero cancelado"); return; }
  const snaps = pup.snaps || [];
  if (snaps.length < 2) return dzSetStatus("🎞 Toma muy corta — apretá REC y movés el muñeco un rato antes de cortar.");
  dzSetStatus("🎞 Guardando la actuación (" + snaps.length + " cuadros)…");
  const r = (!DZ.path && DZ.doc) ? dzTomaAlDocumento(DZ.doc, snaps) : await api.record_take(DZ.path, snaps);
  if (r && r.error) return dzSetStatus(" " + r.error);
  if (DZ.anim) DZ.anim.cache = {};   // la animación se pudo apagar durante la toma: TypeError
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
  await dzTimelineRefresh(); dzTimelineBadges();
  if (r && r.path) { await dzGoFrame(DZ.anim.frames.indexOf(r.path)); } else if (r && r.desde && typeof dzDocGoTo === "function") dzDocGoTo(r.desde);
  dzSetStatus("🎞 ¡Actuación grabada! " + (r.n || snaps.length) + " cuadros a " + pup.fps + " fps — dale  para verla.");
}
/* HUD grande de grabación sobre el lienzo (texto o null para ocultar) */
function dzPuppetHUD(txt) {
  let h = $("#dzPupHud");
  if (txt == null) { if (h) h.remove(); return; }
  if (!h) {
    h = document.createElement("div");
    h.id = "dzPupHud"; h.className = "dz-pup-hud";
    $("#dzCanvas").appendChild(h);
  }
  h.textContent = txt;
}

/* ══ 🚶 CICLO DE CAMINATA automático (estilo Toon Boom / OpenToonz) ══ */
function dzWalkCycleModal() {
  if (!DZ.anim) { dzAnimToggle(); if (!DZ.anim) return; }
  if (!DZ.sel) return sysMsg("🚶 Seleccioná un elemento para animar el ciclo de caminata");
  openModal(`<h2>🚶 Ciclo de caminata</h2>
    <div class="sub">Genera un ciclo automático de pasos: el elemento sube/baja y se inclina
    rítmicamente. Ideal para personajes enteros, siluetas o props que "caminan".</div>
    <div class="dz-style-row">
      <span class="dz-hint">Pasos (ciclo completo)</span>
      <input type="number" id="wcSteps" class="dz-win" value="2" min="1" max="8">
      <span class="dz-hint">Cuadros por paso</span>
      <input type="number" id="wcFrames" class="dz-win" value="8" min="4" max="24">
    </div>
    <div class="dz-style-row">
      <span class="dz-hint">Altura del paso (px)</span>
      <input type="number" id="wcBounce" class="dz-win" value="20" min="1" max="120">
      <span class="dz-hint">Balanceo (°)</span>
      <input type="number" id="wcSway" class="dz-win" value="8" min="0" max="45">
    </div>
    <div class="m-actions">
      <button class="ghost" id="mCancel">Cancelar</button>
      <button class="primary" id="wcGo">🚶 Generar ciclo</button>
    </div>`);
  $("#mCancel").onclick = closeModal;
  $("#wcGo").onclick = () => {
    const steps = Math.max(1, Math.min(8, +$("#wcSteps").value || 2));
    const fpb = Math.max(4, Math.min(24, +$("#wcFrames").value || 8));
    const bounce = Math.max(1, Math.min(120, +$("#wcBounce").value || 20));
    const sway = Math.max(0, Math.min(45, +$("#wcSway").value || 8));
    closeModal();
    dzWalkCycleRun(steps, fpb, bounce, sway);
  };
}
async function dzWalkCycleRun(steps, fpb, bounce, sway) {
  const el = DZ.sel;
  if (!el) return;
  const elPath = dzElPath(el);
  if (!elPath) return dzSetStatus("🚶 Ese elemento no se puede animar (no cuelga del lienzo)");
  const totalFrames = steps * fpb;
  dzSnapshot();
  await dzPersist();
  const base = dzSerialize($("#dzCanvas").querySelector(":scope > svg"));
  dzSetStatus("🚶 Generando " + totalFrames + " cuadros de caminata…");
  const offs = [];
  for (let k = 1; k <= totalFrames; k++) {
    const phase = (k - 1) / fpb;                // 0..steps
    // parábola para el bounce: sube en el medio del paso
    const b = Math.sin(phase * Math.PI) * bounce;
    // sway sinusoidal
    const s = Math.sin(phase * Math.PI * 2) * sway;
    offs.push([0, -Math.abs(b), s]);            // [dx, dy, rotation]
  }
  const err = await dzTweenFrames(base, elPath, offs);
  if (err) return dzSetStatus(" " + err);
  DZ.anim.cache = {};
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
  await dzTimelineRefresh(); dzOnionUpdate(); dzTimelineBadges();
  dzSetStatus("🚶 ¡Ciclo de caminata listo! " + totalFrames + " cuadros — dale  para verlo. Probá distintos bounce/sway para ajustar.");
}
