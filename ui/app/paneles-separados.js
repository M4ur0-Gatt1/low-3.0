/* ══ PANELES SEPARADOS (segundo monitor) ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ PANELES SEPARADOS (segundo monitor) ═════════════════════════════════
   Python hace de buzón entre la ventana principal y las auxiliares. Para la
   mesa publica el SVG canónico y devuelve trazos al mismo historial/documento. */
const DZ_PANELS = ["viewer", "timeline", "xsheet", "layers", "tools", "color", "onion", "levelstrip", "rig"];
DZ.detached = DZ.detached || new Set();

/** Id estable para una capa: el panel remoto no puede mandar un nodo del DOM. NO se escribe en el dibujo: se guardaba en el archivo y la capa pasaba a llamarse «dz-l-3». */
function dzPanelElId(el) {
  const ids = DZ.panelIds || (DZ.panelIds = new WeakMap()); if (el.id) return el.id;
  if (!ids.has(el)) ids.set(el, "dz-l-" + (DZ.panelSeq = (DZ.panelSeq || 0) + 1)); return ids.get(el);
}

/** Foto chica del panel pedido (lo mínimo para dibujarlo del otro lado). */
function dzPanelSnapshot(kind) {
  if (kind === "viewer") {
    const svg = $("#dzCanvas")?.querySelector(":scope > svg");
    if (!svg) return { schema: 2, kind, svg: "", viewBox: "0 0 1020 1080" };
    const clone = svg.cloneNode(true);
    clone.querySelectorAll(".dz-onion,.dz-penui,.dz-node-overlay,.dz-vp-guides").forEach(el => el.remove());
    // El zoom/paneo pertenece a la ventana principal. Si viaja con el SVG, la
    // mesa separada lo vuelve a aplicar y el dibujo queda fuera de pantalla.
    ["transform", "width", "height", "max-width", "max-height", "aspect-ratio"]
      .forEach(p => clone.style.removeProperty(p));
    if (!clone.getAttribute("style")) clone.removeAttribute("style");
    return { schema: 2, kind, svg: new XMLSerializer().serializeToString(clone),
      viewBox: svg.getAttribute("viewBox") || `0 0 ${svg.getAttribute("width") || 1020} ${svg.getAttribute("height") || 1080}`,
      tool: DZ.tool || "pencil", color: DZ.drawColor || "#1a1a1a", width: DZ.drawW || 6,
      frame: DZ.doc ? DZ.doc.frame : 1,
      rig: DZ.doc ? dzPanelSnapshot("rig") : null };
  }
  if (kind === "levelstrip") {
    const lv = DZ.doc && DZ.doc.level;
    const selected = DZ.lsView?.selected || new Set();
    return { schema: 2, kind, level: lv ? lv.name : "", current: DZ.doc ? DZ.doc.cell : null,
      width: DZ.doc?.scene?.width || 1020, height: DZ.doc?.scene?.height || 1080,
      drawings: lv ? lv.drawings.map(d => ({ number: d.number,
        content: d.content || "", empty: d.isEmpty(), selected: selected.has(d.number),
        exposed: DZ.doc.scene.layers.some(ly => ly.levelId === lv.id && ly.cells.includes(d.number)) })) : [] };
  }
  if (kind === "layers") {
    // mismo filtro y mismo nombre que dzBuildLayers: si no, el panel separado
    // lista cosas que el panel de adentro no muestra (cebolla, UI de la pluma).
    const svg = $("#dzCanvas") && $("#dzCanvas").querySelector(":scope > svg");
    const kids = svg ? [...svg.children].filter(n => !DZ_SKIP_TAGS.includes(n.tagName.toLowerCase())
      && !(n.classList && (n.classList.contains("dz-onion") || n.classList.contains("dz-penui")))) : [];
    return { schema: 2, kind, layers: kids.slice().reverse().map(el => ({
      id: dzPanelElId(el),
      name: el.id ? el.id : dzLayerLabel(el),
      hidden: el.getAttribute("display") === "none",
      locked: el.hasAttribute("data-locked"),
      opacity: Math.round((el.getAttribute("opacity") == null ? 1 : +el.getAttribute("opacity")) * 100),
      selected: el === DZ.sel,
    })) };
  }
  if (kind === "tools") {
    // DZ.tool arranca sin definir: en todo el editor "sin definir" es "select".
    const cur = DZ.tool || "select";
    // El panel separado mostraba una lista de TEXTO: sin el icono no es la
    // barra de herramientas, es un menu. Viaja tambien el simbolo del sprite.
    return { schema: 2, kind, tools: [...document.querySelectorAll(".dz-toolbtn")].map(b => ({
      id: b.dataset.tool, label: (b.title || b.dataset.tool || "").split(/[·(:]/)[0].trim(),
      icon: (b.querySelector("use")?.getAttribute("href") || "").replace("#", ""),
      fill: !!b.querySelector("svg.ico-fill"),
      active: b.dataset.tool === cur,
    })).filter(t => t.id) };
  }
  if (kind === "onion") {
    const cfg = dzOnionCfgActual();
    return { schema: 2, kind, enabled: !!DZ.onionOn, frame: DZ.doc ? DZ.doc.frame : 1, cfg };
  }
  if (kind === "color") {
    // se lee del elemento seleccionado, no de inputs del panel: esos se crean
    // dinámicamente y sus ids cambian según lo que haya elegido.
    const el = DZ.sel || (DZ.multi || [])[0] || null;
    const at = (a, d) => (el && el.getAttribute(a)) || d;
    return { schema: 2, kind, hasSelection: !!el,
             fill: dzHex(at("fill", "#000000")),
             stroke: dzHex(at("stroke", "#000000")),
             width: at("stroke-width", "1") };
  }
  if (kind === "rig") {
    const doc = DZ.doc, frame = doc ? doc.frame : 1;
    const nodes = doc ? Object.values(doc.scene.rig.nodes).map(node => ({
      id: node.id, elementId: node.elementId, parentId: node.parentId,
      pivot: node.pivot, head: node.head, tail: node.tail, pinned: !!node.pinned, limits: node.limits,
      pose: doc.scene.rigPose(node.id, frame), keyed: !!node.keys?.[frame],
      worldPivot: node.pivot ? doc.scene.rigWorldPoint(node.id, frame, node.pivot) : null,
      selected: (DZ.rigSelectedId || DZ.sel?.id) === node.id,
    })) : [];
    const constraints = doc ? Object.values(doc.scene.rig.constraints || {}).map(c => ({
      id: c.id, rootId: c.rootId, midId: c.midId, effectorId: c.effectorId,
      bend: c.bend, target: doc.scene.rigTargetAt(c.id, frame),
      active: c.id === DZ.rigConstraintId,
    })) : [];
    return { schema: 2, kind, frame, mode: DZ.rigSubmode || "build", visible: !!DZ.rigMode,
      selected: DZ.rigSelectedId || DZ.sel?.id || null, activeConstraint: DZ.rigConstraintId || null,
      nodes, constraints };
  }
  return DZ.animationPanelState || null;   // timeline / xsheet
}

/** Contrato común de las ventanas auxiliares. Evita abrir un panel con una
 *  foto incompleta y volver a introducir variantes "sin preview". */
function dzPanelSnapshotValid(kind, state) {
  if (!state || state.kind !== kind) return false;
  if (kind === "viewer") return typeof state.svg === "string" && typeof state.viewBox === "string";
  if (kind === "levelstrip") return Array.isArray(state.drawings) && state.drawings.every(d =>
    Number.isFinite(+d.number) && typeof d.content === "string");
  if (kind === "layers") return Array.isArray(state.layers);
  if (kind === "tools") return Array.isArray(state.tools);
  if (kind === "color") return typeof state.hasSelection === "boolean";
  if (kind === "onion") return !!state.cfg;
  if (kind === "rig") return Array.isArray(state.nodes) && Array.isArray(state.constraints);
  return true;
}

/** Publica el estado de los paneles separados (solo esos: si no hay ninguno
 *  abierto no se toca nada). Se llama en bucle liviano, igual que el panel de
 *  animación, para no tener que enganchar cada mutación del editor. */
let dzPublishing = false;
async function dzPanelsPublish() {
  if (!api || !DZ.detached.size || dzPublishing) return;
  // Cada api.* es un viaje al puente de pywebview: si el anterior todavía no
  // volvió y se encima otro, la app se arrastra y termina sin responder.
  dzPublishing = true;
  try {
    for (const kind of DZ.detached) {
      if (kind === "timeline" || kind === "xsheet") continue;  // ya se publican solos
      const state = dzPanelSnapshot(kind);
      if (!dzPanelSnapshotValid(kind, state)) {
        console.warn("Panel separado sin estado válido:", kind); continue;
      }
      const key = JSON.stringify(state);
      if (DZ["panelLast_" + kind] === key) continue;           // sin cambios: no molestar
      DZ["panelLast_" + kind] = key;
      try { await api.panel_state(kind, state); }
      catch (err) { DZ.detached.delete(kind); }                // panel muerto: dejar de publicar
    }
  } finally { dzPublishing = false; }
}
setInterval(() => { dzPanelsPublish(); }, 900);

/** Separar un panel a su propia ventana. */
async function dzDetachPanel(kind) {
  if (!api || !DZ_PANELS.includes(kind)) return;
  if (kind === "timeline" || kind === "xsheet") return dzDetachAnimationPanel(kind);
  if (kind === "rig" && !DZ.rigMode) {
    if (!DZ.anim) await dzAnimToggle();
    if (!DZ.anim) { dzSetStatus("Abrí una animación para separar el esqueleto"); return; }
    dzRigToggle();
  }
  // Cargar el buzón ANTES de crear la ventana evita el primer render vacío y
  // obliga a que todo panel nuevo cumpla el mismo contrato de estado.
  const initial = dzPanelSnapshot(kind);
  if (!dzPanelSnapshotValid(kind, initial)) {
    dzSetStatus(" No se pudo separar el panel: estado incompleto"); return;
  }
  try { await api.panel_state(kind, initial); }
  catch (err) { dzSetStatus(" No se pudo preparar el panel separado"); return; }
  const call = api.open_panel ? api.open_panel(kind) : api.open_animation_panel(kind);
  const r = await call;
  // sin confirmación no se marca como separado: si no, la ventana principal
  // queda publicando estado para siempre a un panel que nunca abrió
  if (!r || r.error) {
    dzSetStatus(" No se pudo separar el panel" + (r && r.error ? ": " + r.error : ""));
    return;
  }
  DZ.detached.add(kind);
  const meta = LOW.workspace.PANEL_CATALOG[kind];
  const panel = meta && document.querySelector(meta.element);
  if (panel) panel.hidden = true;
  LOW.workspace.panels?.detach(kind);
  DZ["panelLast_" + kind] = "";        // forzar una primera publicación
  dzPanelsPublish();
  dzSetStatus(" Panel separado: arrastralo al otro monitor (vuelve solo la próxima vez)");
}

/** Comandos que llegan desde una ventana separada. */
window.lowPanelCommand = async ({ kind, action, payload }) => {
  payload = payload || {};
  if (kind === "timeline" || kind === "xsheet") return window.lowAnimationPanelCommand({ action, payload });
  if (action === "dock") {
    DZ.detached.delete(kind);
    const meta = LOW.workspace.PANEL_CATALOG[kind], panel = meta && document.querySelector(meta.element);
    // Volver SIEMPRE a la derecha no es restaurar: el riel de herramientas
    // reaparecia del otro lado de la pantalla. Se usa el muelle que el panel
    // tenia anotado; y lo que nunca estuvo en un muelle (el riel, el viewer)
    // se limita a reaparecer donde estaba.
    const zona = LOW.workspace.panels?.get?.(kind)?.dock || (meta?.allowedDocks || [])[0] || "right";
    const muelles = Object.values(DZ.panelDock?.docks || {});
    if (panel) {
      panel.hidden = false;
      if (muelles.includes(panel.parentElement)) DZ.panelDock.dock(panel, zona);
    }
    LOW.workspace.panels?.dock(kind, zona);
    if (kind === "rig") { DZ.rigMode = true; $("#dzRigBtn")?.classList.add("active"); $("#tlRigOpen")?.classList.add("active"); dzRigPanelSync(); dzRigOverlayRender(); }
    return true;
  }

  if (kind === "viewer") {
    if (action === "undo") { dzUndo(); return true; }
    if (action === "redo") { dzRedo(); return true; }
    if (action === "tool" && ["pencil", "brush", "eraser", "hand"].includes(payload.id)) {
      dzSetTool(payload.id); return true;
    }
    if (action === "stroke" && Array.isArray(payload.points) && payload.points.length > 1) {
      const svg = $("#dzCanvas")?.querySelector(":scope > svg"); if (!svg) return false;
      dzSnapshot();
      const points = payload.points.slice(0, 10000).map(p => [+p[0] || 0, +p[1] || 0, Math.max(0, Math.min(1, +p[2] || .5))]);
      const path = document.createElementNS(SVGNS, "path");
      path.setAttribute("d", dzSmoothPath(dzRefineStroke(points)));
      const pressure = points.reduce((sum, p) => sum + p[2], 0) / points.length;
      const baseWidth = Math.max(.5, Math.min(200, +payload.width || DZ.drawW || 6));
      const width = payload.tool === "brush" ? baseWidth * (.25 + pressure * .75) : baseWidth;
      path.setAttribute("fill", "none"); path.setAttribute("stroke", payload.color || DZ.drawColor || "#1a1a1a");
      path.setAttribute("stroke-width", String(width));
      path.setAttribute("stroke-linecap", "round"); path.setAttribute("stroke-linejoin", "round");
      path.setAttribute("data-low", "viewer-stroke"); svg.appendChild(path);
      dzMarkDirty(); dzBuildLayers(); if (DZ.doc) dzDocCommit();
      return true;
    }
    if (action === "rig-select" && DZ.doc) {
      const node = DZ.doc.scene.rigNode(payload.id), el = dzRigNodeElement(node);
      if (el) dzSelect(el); return !!el;
    }
    if (action === "rig-target" && DZ.doc) {
      const target = { x: +payload.x || 0, y: +payload.y || 0 };
      if (!DZ.doc.setRigIKTarget(payload.id, DZ.doc.frame, target)) return false;
      DZ.rigConstraintId = payload.id; dzRigApplyLive(DZ.doc.frame);
      dzTimelineBadges(); dzRigPanelSync(); return true;
    }
  }

  if (kind === "tools" && action === "tool") { dzSetTool(payload.id); return true; }
  if (kind === "levelstrip" && DZ.doc) {
    const number = +payload.number, lv = DZ.doc.level;
    if (!lv || !lv.byNumber(number)) return false;
    if (action === "expose-drawing") {
      return DZ.doc.setCell(DZ.doc.frame, number);
    }
    if (action === "drawing") {
      const strip = DZ.lsView;
      if (strip) {
        const order = lv.drawings.map(d => d.number);
        if (payload.ctrlKey) {
          strip.selected.has(number) ? strip.selected.delete(number) : strip.selected.add(number);
          strip.anchor = number;
        } else if (payload.shiftKey && strip.anchor != null) {
          const a = order.indexOf(strip.anchor), b = order.indexOf(number);
          strip.selected = new Set(order.slice(Math.min(a, b), Math.max(a, b) + 1));
        } else { strip.selected = new Set([number]); strip.anchor = number; }
        strip.render();
      }
      const frame = DZ.doc.frameOfDrawing(number);
      if (frame && !payload.ctrlKey && !payload.shiftKey) DZ.doc.goTo(frame);
      return true;
    }
  }

  if (kind === "layers") {
    const el = payload.id && (document.getElementById(payload.id) || [...($("#dzCanvas")?.querySelector(":scope > svg")?.children || [])].find(n => DZ.panelIds?.get(n) === payload.id));
    if (!el) return false;
    if (action === "select") { dzSelect(el); }
    else if (action === "visible") {
      dzSnapshot();
      if (el.getAttribute("display") === "none") el.removeAttribute("display");
      else el.setAttribute("display", "none");
      dzMarkDirty(); dzBuildLayers();
    } else if (action === "lock") {
      dzSnapshot();
      if (el.hasAttribute("data-locked")) el.removeAttribute("data-locked");
      else { el.setAttribute("data-locked", "1"); if (el === DZ.sel) dzDeselect(); }
      dzMarkDirty(); dzBuildLayers();
    } else if (action === "opacity") {
      dzSnapshot();
      el.setAttribute("opacity", Math.max(0, Math.min(100, +payload.value || 0)) / 100);
      dzMarkDirty(); dzBuildLayers();
    }
    return true;
  }

  if (kind === "onion") {
    if (action === "onion") {
      if (payload.key === "enabled") { DZ.onionOn = !!payload.value; dzOnion2Render(); dzOnionRender(); }
      else dzOnionCfgSet({ [payload.key]: payload.value });
    }
    else if (action === "onion-mixer") dzOnionMixerSet(payload.side, +payload.distance, +payload.value, !!payload.live);
    else if (action === "onion-preset") dzOnionMixerPreset(payload.kind);
    else if (action === "onion-fixed") dzOnionCfgSet(
      LOW.animation.onion.toggleFixed(dzOnionCfgActual(), +payload.frame || (DZ.doc ? DZ.doc.frame : 1)));
    return true;
  }
  if (kind === "color") {
    if (action === "fill" || action === "stroke") dzStyleApply(action, payload.value);
    else if (action === "width") dzStyleApply("stroke-width", payload.value);
    return true;
  }
  if (kind === "rig" && DZ.doc) {
    const node = payload.id && DZ.doc.scene.rigNode(payload.id);
    if (action === "select-node" && node) {
      return dzRigSelectNode(node.id);
    }
    if (action === "mode") { dzRigSetMode(payload.mode); return true; }
    if (action === "rig-library") { dzRigLibraryAdd(payload.key); return true; }
    if (action === "key-all") { dzRigKeyAll(); return true; }
    if (action === "key" && node) { dzRigSetKey(node.id, DZ.doc.frame, payload.pose || DZ.doc.scene.rigPose(node.id, DZ.doc.frame)); return true; }
    if (action === "delete-key" && node) { dzRigDelKey(node.id, DZ.doc.frame); return true; }
    if (action === "pose" && node) { dzRigSetKey(node.id, DZ.doc.frame, payload.pose || {}); return true; }
    if (action === "pin" && node) { DZ.doc.setRigPinned(node.id, !node.pinned); dzRigPanelSync(); dzRigOverlayRender(); return true; }
    if (action === "limits" && node) { DZ.doc.setRigLimits(node.id, payload.min, payload.max); return true; }
    if (action === "constraint") { DZ.rigConstraintId = payload.id || null; dzRigSetMode("ik"); dzRigPanelSync(); dzRigOverlayRender(); return true; }
    const constraint = payload.id && DZ.doc.scene.rigConstraint(payload.id);
    if (action === "flip-ik" && constraint) {
      DZ.rigConstraintId = constraint.id; dzRigFlipIK(); return true;
    }
    if (action === "delete-ik" && constraint) {
      DZ.rigConstraintId = constraint.id; dzRigDeleteIK(); return true;
    }
    if (action === "create-ik") {
      const id = DZ.doc.createRigIK(payload.rootId, payload.midId, payload.effectorId);
      if (!id) return false;
      DZ.rigConstraintId = id; dzRigSetMode("ik"); dzRigPanelSync(); dzRigOverlayRender(); return true;
    }
  }
  return false;
};

function dzPanelCellSelection() {
  if (!DZ.doc) return null;
  return DZ.doc.cellSelection || { fromLayerId: DZ.doc.layerId, toLayerId: DZ.doc.layerId,
    anchorLayerId: DZ.doc.layerId, anchorFrame: DZ.doc.frame,
    from: DZ.doc.frame, to: DZ.doc.frame };
}
async function dzPanelCellCommand(action) {
  const doc = DZ.doc, selection = dzPanelCellSelection();
  if (!doc || !selection) { dzSetStatus("Abrí una escena de animación para editar celdas"); return false; }
  const cells = LOW.animation.shortcuts && LOW.animation.shortcuts.cells;
  if (action === "new-drawing") {
    doc.createBlankDrawing();
    doc.emit("frame");
  } else if (action === "new-level") {
    // LEVEL-01: un nivel nuevo PROPONE un nombre descriptivo en vez de crear
    // "Nivel 7" en silencio. El id interno no depende del nombre, así que
    // renombrarlo después no rompe ninguna referencia.
    const propuesto = `Nivel ${doc.scene.levels.length + 1}`;
    const nombre = await dzPromptModal("Nivel nuevo",
      "nombre descriptivo — ej. «Cabeza», «Fondo», «Mano izquierda»", propuesto);
    if (nombre == null) { dzSetStatus("Nivel no creado"); return false; }
    doc.addLayer(String(nombre).trim() || propuesto); doc.emit("frame");
  }
  // HIST-02: los tres caminos (X-sheet, barra de la Timeline y teclado) llaman
  // al MISMO comando; antes cada uno tenia su propia copia de la maniobra.
  else if (action === "copy-cells" && cells) {
    const r = cells.copy(doc, selection); if (r) dzSetStatus(cells.medida(r) + " copiadas");
  } else if (action === "cut-cells" && cells) {
    const r = cells.cut(doc, selection); if (r) dzSetStatus(cells.medida(r) + " cortadas");
  } else if (action === "paste-cells" && cells) {
    const r = cells.paste(doc); if (r) dzSetStatus(cells.medida(r) + " pegadas");
  } else if (action === "clear-cells") doc.clearCells(selection, "Vaciar rango");
  else if (action === "shorter-exposure") doc.apply("stepChange", doc.frame, -1);
  else if (action === "longer-exposure") doc.apply("stepChange", doc.frame, +1);
  else if (/^step-[123]$/.test(action)) doc.applySelectedTiming("step", selection, +action.slice(-1));
  else if (action === "autoexpose") doc.applySelectedTiming("autoexpose", selection);
  else if (action === "dedupe") doc.applySelectedTiming("dedupe", selection);
  else if (action === "repeat-cells") doc.applySelectedTiming("repeat", selection, 1);
  else if (action === "reverse-cells") doc.applySelectedTiming("reverse", selection);
  else if (action === "swing-cells") doc.applySelectedTiming("swing", selection);
  else return false;
  return true;
}

window.lowAnimationPanelCommand = async ({ action, payload }) => {
  if (!DZ.anim && action !== "open") await dzAnimToggle();
  if (!DZ.anim) return false;
  const index = Math.max(0, +(payload && payload.index) || 0);
  if (action === "play") await dzPlayToggle();
  else if (action === "stop") { if (DZ.playback) DZ.playback.stop(); else dzAnimStopIf(); }
  else if (action === "frame") await dzTimelineCellActivate(index, false, payload || null);
  else if (action === "create-frame") await dzTimelineCellActivate(index, true, payload || null);
  else if (action === "first") await dzNavegar("first");
  else if (action === "previous") await dzNavegar("prev");
  else if (action === "next") await dzNavegar("next");
  else if (action === "last") await dzNavegar("last");
  else if (action === "toggle-loop") {
    DZ.anim.loop = !(DZ.anim.loop !== false);
    $("#tlLoop")?.classList.toggle("active", DZ.anim.loop);
    if (DZ.playback) DZ.playback.setLoop(DZ.anim.loop);
    dzSetStatus(DZ.anim.loop ? "Loop activado" : "Reproducción única");
  }
  else if (action === "set-fps") {
    const fps = Math.max(1, Math.min(60, Math.round(+(payload && payload.value) || 12)));
    if ($("#tlFps")) $("#tlFps").value = fps;
    if (DZ.playback) DZ.playback.setFps(fps);
    else if (DZ.doc) { DZ.doc.scene.fps = fps; DZ.doc.touch(); }
  }
  else if (action === "set-range") {
    const input = payload && payload.edge === "out" ? $("#tlOut") : $("#tlIn");
    if (input) input.value = payload && payload.edge === "out"
      ? Math.max(0, Math.round(+payload.value || 0))
      : Math.max(1, Math.round(+payload.value || 1));
    if (DZ.playback) DZ.playback.setRange(+$("#tlIn").value || 1, +$("#tlOut").value || 0);
  }
  else if (action === "add") await dzFrameAdd();
  else if (action === "add-blank") await dzFrameInsert(true);
  else if (action === "insert") await dzFrameInsert(!!(payload && payload.blank));
  else if (action === "onion") $("#tlOnion")?.click();
  else if (action === "key") dzKeyToggle();
  else if (action === "tween") dzTweenModal();
  else if (action === "move") await dzMoveTween();
  else if (action === "record") dzRecToggle();
  else if (action === "puppet") dzPuppetToggle();
  else if (action === "walk") dzWalkCycleModal();
  else if (action === "ai") dzAIKeyModal();
  else if (action === "delete") await dzDeleteFrameSelection();
  else if (action === "camera") dzCamToggle();
  else if (action === "camera-key") dzCamKeyToggle();
  else if (action === "export") dzExportModal();
  else if (action === "audio-load") dzAudioCargar();
  else if (action === "audio-remove") dzAudioQuitar();
  else if (action === "audio-mute") {
    const track = DZ.doc && DZ.doc.audio;
    if (track) track.setMuted(!track.muted);
  }
  else if (["new-drawing", "new-level", "cut-cells", "copy-cells", "paste-cells", "clear-cells",
    "shorter-exposure", "longer-exposure", "step-1", "step-2", "step-3", "autoexpose", "dedupe",
    "repeat-cells", "reverse-cells", "swing-cells"].includes(action)) {
    dzPanelCellCommand(action);
  }
  else if (action === "toggle-onion-fixed") {
    const frame = Math.max(1, Math.round(+(payload && payload.frame) || 1));
    dzOnionCfgSet(LOW.animation.onion.toggleFixed(dzOnionCfgActual(), frame));
    DZ.onionOn = true;
  try { DZ.anchoFijo = dzPrefsStorage().getItem("low.anchoFijo") === "1"; } catch (_) { /* sin storage */ }
  $("#dzAnchoFijo")?.classList.toggle("on", !!DZ.anchoFijo); if (DZ.anim) DZ.anim.onion = true;
  }
  else if (action === "undo") dzUndo();
  else if (action === "redo") dzRedo();
  else if (action === "dock") {
    const kind = payload && payload.kind === "xsheet" ? "xsheet" : "timeline";
    DZ.detachedAnimationPanels = DZ.detachedAnimationPanels || new Set();
    DZ.detachedAnimationPanels.delete(kind);
    DZ.detached?.delete(kind);
    window.LOW?.workspace?.panels?.dock(kind);
    if (kind === "xsheet") {
      dzTimelineReveal();
      dzAnimSetView("xsheet");
    } else {
      dzTimelineReveal();
      dzAnimSetView("timeline");
    }
  }
  await dzTlGridRender();
  return true;
};

async function dzTimelineCellActivate(index, createFuture, event=null) {
  if (!DZ.anim && !DZ.doc) return;
  if (DZ.playback) DZ.playback.stop(); else dzAnimStopIf();
  const aqui = DZ.doc ? DZ.doc.frame - 1 : DZ.anim.idx, previous = DZ.timelineSelection || { anchor: aqui, from: aqui, to: aqui };   // en un .low DZ.anim.idx no se actualiza al navegar: el ancla del Shift+clic quedaba vieja
  if (event && event.shiftKey) {
    const anchor = previous.anchor == null ? aqui : previous.anchor;
    DZ.timelineSelection = { anchor, from: Math.min(anchor, index), to: Math.max(anchor, index) };
  } else {
    DZ.timelineSelection = { anchor: index, from: index, to: index };
  }
  if (DZ.doc) {
    const s = DZ.timelineSelection;
    DZ.doc.selectCellRange(DZ.doc.layerId, s.from + 1, DZ.doc.layerId, s.to + 1);
    DZ.doc.goTo(index + 1);
    if (createFuture) { DZ.doc.ensureDrawing(); DZ.doc.emit("frame"); }
    return;
  }
  if (index < DZ.anim.frames.length) { await dzGoFrame(index); return; }
  if (!createFuture) {
    dzSetStatus(`Fotograma ${index + 1} vacío · doble clic para extender la exposición hasta acá`);
    return;
  }
  const missing = index + 1 - DZ.anim.frames.length;
  if (missing > 120) return dzSetStatus("Extensión demasiado grande — ajustá el rango Out primero");
  dzSetStatus(`Creando ${missing} fotograma(s) hasta ${index + 1}…`);
  for (let i = 0; i < missing; i++) await dzFrameAdd();
  dzSetStatus(`Timeline extendida hasta el fotograma ${index + 1}`);
}

async function dzDeleteFrameSelection() {
  // Modelo nuevo: quitar TIEMPO de la capa activa. Los dibujos no se borran
  // (es la regla de la xsheet: borrar una exposición nunca borra el dibujo).
  if (DZ.doc) {
    const sel = DZ.doc.cellSelection;
    const from = sel ? Math.max(1, sel.from) : DZ.doc.frame;
    const to = sel ? Math.max(from, sel.to) : DZ.doc.frame;
    const label = from === to ? "el frame " + from : `los frames ${from}–${to}`;
    if (!(await dzConfirmModal(`¿Quitar ${label} de la capa activa? (los dibujos no se borran)`, { ok: "Quitar", danger: true }))) return;
    dzAnimStopIf();
    DZ.doc.apply("remove", from, to);
    DZ.doc.goTo(Math.max(1, Math.min(from, DZ.doc.scene.lastFrame() || 1)));
    dzSetStatus(" Frames quitados de la capa activa");
    return;
  }
  if (!DZ.anim || !DZ.anim.frames.length) return;
  const selection = DZ.timelineSelection || { from: DZ.anim.idx, to: DZ.anim.idx };
  const from = Math.max(0, Math.min(selection.from, DZ.anim.frames.length - 1));
  const to = Math.max(from, Math.min(selection.to, DZ.anim.frames.length - 1));
  const paths = DZ.anim.frames.slice(from, to + 1);
  if (paths.length >= DZ.anim.frames.length) return dzSetStatus("La escena debe conservar al menos un fotograma");
  const label = paths.length === 1 ? "este cuadro" : `los ${paths.length} cuadros seleccionados`;
  if (!(await dzConfirmModal(`¿Borrar ${label}? (no se puede deshacer)`, { ok: "Borrar", danger: true }))) return;
  dzAnimStopIf();
  let result = null;
  for (let i = paths.length - 1; i >= 0; i--) {
    result = await api.del_frame(paths[i]);
    if (result && result.error) return sysMsg(" " + result.error);
  }
  DZ.timelineSelection = null;
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
  if (result && result.path) await openDesign(result.path);
  dzTimelineReveal();
  await dzTimelineRefresh();
  dzOnionUpdate();
  dzSetStatus(`${paths.length} fotograma(s) eliminados`);
}
