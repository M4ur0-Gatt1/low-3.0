/* ══ X-SHEET: planilla de exposición vertical ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* X-sheet: planilla de exposición vertical (número · nombre · claves) */
function dzXsSetVisible(show) {
  const panel = $("#dzXsheet");
  const button = $("#tlXs");
  const timeline = $("#dzTimeline");
  const canvas = $("#dzCanvas");
  if (!panel) return;
  show = !!show && !dzIsPanelDetached("xsheet");
  panel.hidden = !show;
  if (show) dzXsMount();          // planilla sobre el modelo (fase 3)
  if (button) button.classList.toggle("active", show);
  if (timeline) timeline.classList.toggle("xsheet-mode", show);
  if (canvas) canvas.classList.toggle("xsheet-open", show && panel.parentElement === canvas);
  // Un panel acoplado no conserva coordenadas flotantes.
  if (show && !panel.classList.contains("dz-panel-floating")) {
    panel.style.left = "";
    panel.style.top = "";
    panel.style.right = "";
  }
  if (show) dzXsRender();
}
function dzAnimSetView(mode) {
  const xsheet = mode === "xsheet";
  const grid = $("#dzTlGrid"), timeline = $("#dzTimeline");
  if (grid) grid.hidden = xsheet;
  dzXsSetVisible(xsheet);
  if (timeline) {
    timeline.classList.toggle("grid-mode", !xsheet);
    timeline.classList.toggle("xsheet-mode", xsheet);
  }
  const layers = $("#tlLayers"), xs = $("#tlXs");
  if (layers) layers.classList.toggle("active", !xsheet);
  if (xs) xs.classList.toggle("active", xsheet);
  if (!xsheet) void dzTlMount().then(() => dzPublishAnimationPanelState([], [], 0));
}
async function dzDetachAnimationPanel(kind) {
  if (!DZ.anim) await dzAnimToggle();
  if (!DZ.anim) return dzSetStatus("Abrí una animación antes de separar el panel");
  await dzTlGridRender();
  const result = await api.open_animation_panel(kind);
  if (!result || !result.error) {
    DZ.detachedAnimationPanels = DZ.detachedAnimationPanels || new Set();
    DZ.detachedAnimationPanels.add(kind);
    DZ.detached = DZ.detached || new Set();
    DZ.detached.add(kind);
    window.LOW?.workspace?.panels?.detach(kind);
    // Desacople real: la mesa principal recupera el espacio ocupado por el panel.
    if (kind === "timeline") {
      $("#dzTimeline").hidden = true;
      $("#dzTlGrid").hidden = true;
    } else {
      dzXsSetVisible(false);
    }
  }
  if (result && result.error) return dzSetStatus("No pude abrir la ventana: " + result.error);
  dzSetStatus((kind === "xsheet" ? "X-sheet" : "Timeline") + " separada · movela al segundo monitor");
}
function dzXsToggle() {
  if (!DZ.anim) { dzAnimToggle().then(() => dzAnimSetView("xsheet")); return; }
  dzAnimSetView("xsheet");
}
/* X-sheet (planilla de exposición): una fila por cuadro con MINIATURA, número,
   marcas (🔑 clave · 🎬 cámara) y NOTAS editables. Las notas se guardan en la
   escena (<base>_escena.json) junto a las claves y la cámara. */
function dzXsRender() {
  // La vista canónica es la dueña del panel: si ya está montada sobre el
  // modelo (LowDoc), la renderiza; el render legacy queda sólo como adaptador
  // mientras la escena todavía no se migró. Evita que la x-sheet vieja (basada
  // en archivos) pise la nueva (basada en el modelo).
  if (DZ.doc) { if (DZ.xsView) DZ.xsView.render(); else if (!$("#dzXsheet")?.hidden) void dzXsMount(); return; }   // con documento, NUNCA el adaptador viejo: mirar DZ.xsView antes de su await no alcanzaba, volvía y pisaba la vista con «(vacío)» (misma carrera que dzTlGridRender)
  return dzOpenToonzXsRender();
  /* Implementación histórica conservada temporalmente para compatibilidad. */
  const box = $("#dzXsRows");
  if (!box || $("#dzXsheet").hidden || !DZ.anim) return;
  const keys = (DZ.scene && DZ.scene.keys) || [];
  const cams = (DZ.scene && DZ.scene.cam) || {};
  const notes = (DZ.scene && DZ.scene.notes) || {};
  box.innerHTML =
    '<div class="dz-xs-head"><span>#</span><span>cuadro</span><span></span><span>nota</span></div>';
  DZ.anim.frames.forEach((f, i) => {
    const num = dzFrameNum(f);
    const row = document.createElement("div");
    row.className = "dz-xs-row" + (i === DZ.anim.idx ? " cur" : "") +
      (keys.includes(num) ? " key" : "");
    // número (clic = ir al cuadro)
    const n = document.createElement("span");
    n.className = "dz-xs-n"; n.textContent = i + 1;
    n.title = "Ir al cuadro " + (i + 1);
    n.onclick = () => { dzAnimStopIf(); dzGoFrame(i); };
    // miniatura (clic = ir al cuadro)
    const thumb = document.createElement("div");
    thumb.className = "dz-xs-thumb";
    thumb.onclick = () => { dzAnimStopIf(); dzGoFrame(i); };
    dzXsThumbInto(thumb, f, i);
    // marcas
    const badge = document.createElement("span");
    badge.className = "dz-xs-b";
    badge.textContent = (keys.includes(num) ? "🔑" : "") + (cams[num] ? "🎬" : "");
    // nota editable
    const note = document.createElement("input");
    note.className = "dz-xs-note"; note.type = "text";
    note.placeholder = "…"; note.value = notes[num] || "";
    note.title = "Nota de este cuadro (timing, acción, referencia…)";
    note.onchange = () => {
      DZ.scene = DZ.scene || {}; DZ.scene.notes = DZ.scene.notes || {};
      const v = note.value.trim();
      if (v) DZ.scene.notes[num] = v; else delete DZ.scene.notes[num];
      dzSceneSave();
    };
    row.append(n, thumb, badge, note);
    box.appendChild(row);
  });
}

/** X-sheet principal estilo OpenToonz: tiempo vertical y una columna por nivel.
 * Las celdas sólidas inician una exposición y la línea vertical indica hold. */
async function dzOpenToonzXsRender() {
  const box = $("#dzXsRows");
  if (!box || $("#dzXsheet").hidden || !DZ.anim) return;
  const keys = (DZ.scene && DZ.scene.keys) || [];
  const cams = (DZ.scene && DZ.scene.cam) || {};
  const notes = (DZ.scene && DZ.scene.notes) || {};
  const svgs = await dzTlFrameSvgs();
  if (!box.isConnected || !DZ.anim) return;
  const perFrame = svgs.map(dzTlKeysOf);
  const levels = [];
  perFrame.forEach(set => set.forEach(name => { if (!levels.includes(name)) levels.push(name); }));
  levels.reverse();
  const shownLevels = levels.length ? levels : ['(vacío)'];
  const cols = `42px 32px repeat(${shownLevels.length}, minmax(74px, 1fr)) minmax(150px, 1.4fr)`;
  box.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'dz-xs-head';
  head.style.gridTemplateColumns = cols;
  head.innerHTML = '<span>F</span><span>CAM</span>' +
    shownLevels.map(name => `<span title="${name}">${name.replace(/^#/, '')}</span>`).join('') +
    '<span>Notas</span>';
  box.appendChild(head);
  DZ.anim.frames.forEach((f, i) => {
    const num = dzFrameNum(f);
    const current = perFrame[i] || new Set();
    const previous = i > 0 ? perFrame[i - 1] : new Set();
    const row = document.createElement('div');
    row.className = 'dz-xs-row' + (i === DZ.anim.idx ? ' cur' : '') + (keys.includes(num) ? ' key' : '');
    row.style.gridTemplateColumns = cols;
    const frame = document.createElement('span');
    frame.className = 'dz-xs-n'; frame.textContent = String(i + 1);
    frame.onclick = () => { dzAnimStopIf(); dzGoFrame(i); };
    const camera = document.createElement('span');
    camera.className = 'dz-xs-cam' + (cams[num] ? ' on' : '');
    camera.textContent = cams[num] ? '◆' : '';
    camera.onclick = () => { dzAnimStopIf(); dzGoFrame(i); };
    row.append(frame, camera);
    shownLevels.forEach(level => {
      const present = current.has(level);
      const start = present && !previous.has(level);
      const cell = document.createElement('button');
      cell.className = 'dz-xs-cell' + (present ? ' exposed' : '') + (start ? ' start' : ' hold');
      cell.textContent = start ? String(i + 1) : '';
      cell.title = present ? `${level} · ${start ? 'inicio' : 'exposición sostenida'}` : `${level} · vacío`;
      cell.onclick = () => { dzAnimStopIf(); dzGoFrame(i); };
      row.appendChild(cell);
    });
    const note = document.createElement('input');
    note.className = 'dz-xs-note'; note.type = 'text'; note.placeholder = 'Nota…';
    note.value = notes[num] || '';
    note.onchange = () => {
      DZ.scene = DZ.scene || {}; DZ.scene.notes = DZ.scene.notes || {};
      const value = note.value.trim();
      if (value) DZ.scene.notes[num] = value; else delete DZ.scene.notes[num];
      dzSceneSave();
    };
    row.appendChild(note);
    box.appendChild(row);
  });
}
/* miniatura del cuadro dentro de una celda del X-sheet */
async function dzXsThumbInto(cell, f, i) {
  let txt = DZ.anim && DZ.anim.cache[f];
  if (!txt) {
    if (i === DZ.anim.idx) {
      const svg = $("#dzCanvas").querySelector(":scope > svg");
      if (svg) txt = dzSerialize(svg);
    } else {
      const r = await api.image_data(f);
      txt = r && r.svg;
    }
    if (DZ.anim && txt) DZ.anim.cache[f] = txt;
  }
  if (!txt || !cell.isConnected) return;
  const tmp = document.createElement("div"); tmp.innerHTML = txt;
  const svg = tmp.querySelector("svg");
  if (!svg) return;
  svg.removeAttribute("width"); svg.removeAttribute("height");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  cell.innerHTML = ""; cell.appendChild(svg);
}
