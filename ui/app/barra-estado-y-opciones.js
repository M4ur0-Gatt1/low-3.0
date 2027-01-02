/* ══ BARRA DE ESTADO, OPCIONES DE LA HERRAMIENTA Y DIVISOR DEL INSPECTOR ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* barra de estado: herramienta · posición del cursor · zoom · cuadro · hint */
function dzSbTool() {
  const el = $("#sbTool");
  if (el) el.textContent = DZ_TOOL_NAMES[DZ.tool || "select"] || DZ.tool;
}
function dzSbFrame() {
  const el = $("#sbFrame");
  if (!el) return;
  if (DZ.doc) {
    el.textContent = `cuadro ${DZ.doc.frame}/${DZ.doc.scene.lastFrame() || 1}`;
    return;
  }
  el.textContent = DZ.anim ? `cuadro ${DZ.anim.idx + 1}/${DZ.anim.frames.length}` : "";
}
/* opciones contextuales de la herramienta activa (franja bajo la barra) */
function dzToolOptsRender() {
  const box = $("#dzToolOpts");
  if (!box) return;
  const t = DZ.tool || "select";
  const sm = DZ.smooth === undefined ? 40 : DZ.smooth;
  let html = `<span class="dz-to-name">${DZ_TOOL_NAMES[t] || t}</span>
    <span class="dz-artmodes" title="Plano de arte activo"><button id="toArtLine" class="${(DZ.artMode || "line") === "line" ? "on" : ""}" title="Dibujar contorno arriba">╱</button><button id="toArtColour" class="${DZ.artMode === "colour" ? "on" : ""}" title="Dibujar color debajo">●</button></span>`;
  if (["pencil", "brush", "pen"].includes(t)) {
    const presets = window.LOW?.drawing?.brushes?.all?.() || [];
    const presetSelect = t !== "pen" && presets.length ? `<label title="Pincel"><span class="to-lbl">Pincel</span> <select id="toBrushPreset" class="langsel">${LOW.drawing.opcionesDePinceles(DZ.brushPreset)}</select></label>` : "";
    // por CATEGORÍA (Lápices, Tintas, Pintura, Texturas, Efectos…): con 40 pinceles una lista plana no se recorre (ui/drawing/brushes.js)
    html += presetSelect + (t !== "pen" ? `<button class="ghost" id="toBrushStudio" title="Biblioteca, preview y dinámica de pinceles">Pinceles…</button>` : "") + `<label title="Color del trazo"><span class="to-lbl">Trazo</span> <input type="color" id="toColor" value="${dzHex(DZ.drawColor) || "#1a1a1a"}"></label>
      <label>Grosor <input type="number" id="toW" min="1" max="120" value="${DZ.drawW || 6}" class="dz-win"></label>` +
      (t !== "pen" ? `<label title="Suavizado del trazo al soltar (0 % crudo, 100 % máximo)">Suavizado <input type="range" id="toSmooth" min="0" max="100" value="${sm}"><span id="toSmoothLbl" class="to-pct">${sm}</span></label>` : "") +
      (t === "brush" ? `<span class="dz-hint">el grosor sigue la presión de la tableta</span>` : "") +
      (DZ.mirror ? `<span class="dz-hint">🔄 espejo activo</span>` : "");
  } else if (t === "bucket") {
    const cp = dzColoringPrefs();
    html += `<label>Relleno <input type="color" id="toFill" value="${dzHex(DZ.fillColor) || "#F0450E"}"></label>
      <label>Modo <select id="toFillMode" class="langsel"><option value="paint"${cp.mode === "paint" ? " selected" : ""}>Pintar</option><option value="unpainted"${cp.mode === "unpainted" ? " selected" : ""}>Sólo vacío</option><option value="repaint"${cp.mode === "repaint" ? " selected" : ""}>Recolorear</option><option value="unpaint"${cp.mode === "unpaint" ? " selected" : ""}>Borrar color</option></select></label>
      <label>Aplicar <select id="toFillScope" class="langsel"><option value="current"${cp.scope === "current" ? " selected" : ""}>Cuadro</option><option value="selection"${cp.scope === "selection" ? " selected" : ""}>Rango X-sheet</option><option value="onion"${cp.scope === "onion" ? " selected" : ""}>Mesa de luz</option><option value="level"${cp.scope === "level" ? " selected" : ""}>Nivel completo</option></select></label>
      <label title="Cierra discontinuidades pequeñas sin modificar el dibujo">Hueco <input type="number" id="toFillGap" min="0" max="10" value="${cp.gap}" class="dz-win"> px</label>
      ${DZ.lastColorReport ? '<button class="ghost" id="toFillReport" title="Ver cuadros coloreados y omitidos">Informe</button>' : ""}`;
  } else if (t === "ruler") {
    html += `<label>Trazo <input type="color" id="toColor" value="${dzHex(DZ.drawColor) || "#1a1a1a"}"></label>
      <label>Grosor <input type="number" id="toW" min="1" max="40" value="${DZ.drawW || 4}" class="dz-win"></label>
      <span class="dz-hint">clic = inicio · clic = fin (trazado continuo) · Shift = 15° · clic der = punto de fuga · Esc = cancela</span>`;
  } else if (t === "inflator") {
    html += `<span class="dz-hint">seleccioná una forma y arrastrá para inflar · Shift arrastrar = desinflar</span>`;
  } else if (t === "handler") {
    html += `<label>Sensibilidad <input type="range" id="toPumpSensitivity" min="1" max="12" value="${dzVectorPrefs().pumpSensitivity}"></label>
      <span class="dz-hint">Pump: clic en un trazo y arrastrá ↕ para cambiar el grosor</span>`;
  } else if (t === "iron") {
    html += `<label>Pasadas <input type="number" id="toIronPasses" min="1" max="5" value="${dzVectorPrefs().ironPasses}" class="dz-win"></label>
      <span class="dz-hint">clic sobre un trazo para suavizarlo sin cambiar de herramienta</span>`;
  } else if (t === "pliers") {
    html += `<span class="dz-hint">clic justo sobre el borde de un path para partirlo en dos</span>`;
  } else if (t === "magnet") {
    html += `<label>Radio <input type="range" id="toMagnetRadius" min="10" max="240" value="${dzVectorPrefs().magnetRadius}"></label>
      <label>Fuerza <input type="range" id="toMagnetStrength" min="5" max="100" value="${Math.round(dzVectorPrefs().magnetStrength * 100)}"></label>
      <span class="dz-hint">Pinch/Imán: arrastrá cerca del trazo para deformarlo</span>`;
  } else if (t === "eraser") {
    html += `<span class="dz-hint">pasá por encima y borra trazos enteros — las capas con candado no se tocan</span>`;
  } else if (t === "nodes") {
    html += `<span class="dz-hint">clic en un trazado muestra sus puntos · arrastralos · doble clic borra un punto</span>`;
  } else if (t === "dropper") {
    html += `<span class="dz-hint">clic en cualquier elemento toma su relleno, trazo y grosor</span>`;
  } else if (t === "pivot") {
    html += `<span class="dz-hint">clic fija el eje de rotación de la pieza (hombro, codo…) · Alt+clic lo quita</span>`;
  } else if (t === "hand") {
    html += `<span class="dz-hint">arrastrá para navegar · también espacio+arrastrar o botón del medio</span>`;
  } else if (t === "camera") {
    const cam = dzCamCur(), vb = dzVB(), zoom = Math.round(vb[2] / cam.w * 100);
    html += `<label>X <input type="number" id="toCamX" value="${cam.cx.toFixed(1)}" class="dz-win"></label>
      <label>Y <input type="number" id="toCamY" value="${cam.cy.toFixed(1)}" class="dz-win"></label>
      <label>Zoom <input type="number" id="toCamZoom" min="5" max="2000" value="${zoom}" class="dz-win">%</label>
      <label>Rotación <input type="number" id="toCamRot" step="0.1" value="${(cam.rot || 0).toFixed(1)}" class="dz-win">°</label>
      <button class="ghost" id="toCamKey">${dzCamKeys()[dzCamFrame()] ? "Quitar clave" : "Crear clave"}</button>
      <button class="ghost" id="toCamReset">Restablecer</button>`;
  } else {
    html += `<span class="dz-hint">clic selecciona · marco vacío selecciona varios · Shift suma · Alt+arrastrar duplica · flecha blanca entra al grupo</span>`;
  }
  box.innerHTML = html + (t === "inflator" && typeof dzInflarOpcionesHTML === "function" ? dzInflarOpcionesHTML() : "");
  if (t === "inflator" && typeof dzInflarOpcionesWire === "function") dzInflarOpcionesWire();
  $("#toArtLine").onclick = () => dzArtSetMode("line");
  $("#toArtColour").onclick = () => dzArtSetMode("colour");
  const preset = $("#toBrushPreset"); if (preset) preset.onchange = e => {
    const brush = LOW.drawing.brushes.get(e.target.value); if (!brush) return;
    DZ.brushPreset = brush.id; DZ.drawW = brush.size || DZ.drawW;
    DZ.smooth = Math.round((brush.smoothing || 0) * 100);
    LOW.colorElegido.dePincel(brush);   // si trae su color (lápiz azul), es el elegido
    dzToolOptsRender(); dzSetStatus("Pincel: " + brush.name);
  };
  const brushStudio = $("#toBrushStudio"); if (brushStudio) brushStudio.onclick = dzBrushStudioOpen;
  const oc = $("#toColor"); if (oc) oc.oninput = e => { DZ.drawColor = e.target.value; const p = $("#dzPStroke"); if (p) p.value = e.target.value; };
  const ow = $("#toW"); if (ow) ow.oninput = e => { DZ.drawW = +e.target.value || 6; const p = $("#dzDrawW"); if (p) p.value = DZ.drawW; };
  const os = $("#toSmooth"); if (os) os.oninput = e => {
    DZ.smooth = +e.target.value; $("#toSmoothLbl").textContent = e.target.value;
    const p = $("#dzSmooth"); if (p) { p.value = e.target.value; $("#dzSmoothLbl").textContent = e.target.value; }
    try { dzPrefsStorage().setItem("low.dzsmooth", String(DZ.smooth)); } catch (err) { /* */ }   // la MISMA clave que se lee al arrancar: guardaba en «fidel.dzsmooth» y el suavizado nunca volvía
  };
  const of2 = $("#toFill"); if (of2) of2.oninput = e => { DZ.fillColor = e.target.value; const p = $("#dzPFill"); if (p) p.value = e.target.value; };
  const fillMode = $("#toFillMode"); if (fillMode) fillMode.onchange = e => dzColoringPrefsSet("mode", e.target.value);
  const fillScope = $("#toFillScope"); if (fillScope) fillScope.onchange = e => dzColoringPrefsSet("scope", e.target.value);
  const fillGap = $("#toFillGap"); if (fillGap) fillGap.onchange = e => { e.target.value = dzColoringPrefsSet("gap", e.target.value).gap; };
  const fillReport = $("#toFillReport"); if (fillReport) fillReport.onclick = dzColoringReportShow;
  const pump = $("#toPumpSensitivity"); if (pump) pump.oninput = e => dzVectorPrefsSet("pumpSensitivity", +e.target.value);
  const passes = $("#toIronPasses"); if (passes) passes.oninput = e => dzVectorPrefsSet("ironPasses", Math.max(1, Math.min(5, +e.target.value || 1)));
  const radius = $("#toMagnetRadius"); if (radius) radius.oninput = e => dzVectorPrefsSet("magnetRadius", +e.target.value);
  const strength = $("#toMagnetStrength"); if (strength) strength.oninput = e => dzVectorPrefsSet("magnetStrength", +e.target.value / 100);
}

let DZ_BRUSH_STUDIO = null;
function dzBrushSelect(brush) {
  if (!brush) return;
  DZ.brushPreset = brush.id; DZ.drawW = brush.size || DZ.drawW;
  DZ.smooth = Math.round((brush.smoothing || 0) * 100);
  LOW.colorElegido.dePincel(brush);   // si trae su color (lápiz azul), es el elegido
  dzToolOptsRender(); dzSetStatus("Pincel: " + brush.name);
}
function dzBrushStudioOpen() {
  const root = $("#dzBrushStudio"), inspector = $("#dzInspector");
  if (!root || !inspector || !LOW.drawing?.BrushStudio) return;
  // El escenario multiplano ocupa el viewer completo y oculta el inspector.
  // Abrir el estudio de pinceles es una intención explícita de volver a dibujo.
  const workspaces = LOW.workspace?.workspaces;
  if (workspaces?.activeId !== "drawing") workspaces?.activate?.("drawing", dzWsAplicar);
  else dzCompositionViewShow(false);
  inspector.classList.add("brush-studio-open"); root.hidden = false;
  if (!DZ_BRUSH_STUDIO) DZ_BRUSH_STUDIO = new LOW.drawing.BrushStudio(root, {
    library: LOW.drawing.brushes, engine: LOW.drawing.brushEngine, selected: DZ.brushPreset,
    onSelect: dzBrushSelect, onImport: dzImportBrushes,
    onClose: () => { root.hidden = true; inspector.classList.remove("brush-studio-open"); },
    onError: error => sysMsg(" No pude guardar el pincel: " + error.message)
  });
  DZ_BRUSH_STUDIO.selected = DZ.brushPreset || DZ_BRUSH_STUDIO.selected; DZ_BRUSH_STUDIO.render();
}

/* splitter: redimensionar el inspector arrastrando (persistente) */
function dzSplitWire() {
  const sp = $("#dzSplit"), insp = document.querySelector(".dz-inspector");
  if (!sp || !insp) return;
  const saved = +dzPrefsStorage().getItem("fidel.dzinsw");
  if (saved >= 200 && saved <= 520) insp.style.width = saved + "px";
  sp.addEventListener("mousedown", (e) => {
    e.preventDefault();
    const move = (ev) => {
      const w = Math.max(200, Math.min(520, window.innerWidth - ev.clientX));
      insp.style.width = w + "px";
    };
    const up = () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      try { dzPrefsStorage().setItem("fidel.dzinsw", parseInt(insp.style.width) || 260); } catch (err) { /* */ }
      dzPositionHandle();
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  });
}
