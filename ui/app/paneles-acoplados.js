/* ══ PANELES ACOPLADOS: chat plegable, sacar paneles, tira de dibujos, storyboard y editor de funciones ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ CHAT PLEGABLE ══════════════════════════════════════════════════════
   El área de dibujo tiene que ser la mayor parte de la pantalla. El chat vive
   plegado en una línea y se abre cuando se lo necesita. */
function dzDockPlegar(plegar) {
  const d = $("#dzDock");
  if (!d) return;
  d.classList.toggle("plegado", plegar !== false);
  if (plegar === false) { const p = $("#dzPrompt"); if (p) p.focus(); }
}
function dzDockWire() {
  const b = $("#dzDockToggle");
  if (b && !b.dataset.wired) { b.dataset.wired = "1"; b.onclick = () => dzDockPlegar(false); }
  const p = $("#dzPrompt");
  if (p && !p.dataset.wiredBlur) {
    p.dataset.wiredBlur = "1";
    // se pliega solo al salir, si no quedó nada escrito: no hay que acordarse
    // de cerrarlo
    p.addEventListener("blur", () => { if (!p.value.trim()) dzDockPlegar(true); });
    p.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      // frenar el evento: si sigue subiendo, el Escape global CIERRA el editor
      // de diseño entero. Acá Escape solo pliega el chat.
      e.preventDefault();
      e.stopPropagation();
      p.blur();
      dzDockPlegar(true);
    });
  }
  if (!window.__dzDockKey) {
    window.__dzDockKey = true;
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        dzDockPlegar($("#dzDock") && !$("#dzDock").classList.contains("plegado"));
      }
    });
  }
}

/* ══ SACAR UN PANEL ARRASTRÁNDOLO (estilo OpenToonz) ═════════════════════
   En OpenToonz se agarra la barra de título de un panel, se tira, y el panel
   se convierte en una ventana flotante que se puede llevar al otro monitor.
   Acá igual: cuando el arrastre se aleja lo suficiente del panel, se abre como
   ventana nativa (open_panel) y el panel acoplado se oculta.

   Se exige distancia — no basta con un clic — porque el mismo encabezado se
   usa para mover el panel dentro de la ventana. */
const DZ_DETACH_PX = 90;

function dzDragOutWire(cabecera, kind) {
  const head = typeof cabecera === "string" ? $(cabecera) : cabecera;
  if (!head || head.dataset.dragout === "1") return;
  head.dataset.dragout = "1";
  head.title = (head.title ? head.title + " · " : "") + "arrastrá para sacarlo a otra pantalla";
  head.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest("button, input, .dz-op-x")) return;
    const x0 = e.clientX, y0 = e.clientY;
    let aviso = null, disparado = false;
    const mover = (ev) => {
      const d = Math.hypot(ev.clientX - x0, ev.clientY - y0);
      if (d > 24 && !aviso) {
        aviso = document.createElement("div");
        aviso.className = "dz-dragout";
        aviso.textContent = "Soltá para sacarlo a otra ventana";
        document.body.appendChild(aviso);
      }
      if (aviso) {
        aviso.style.left = ev.clientX + 14 + "px";
        aviso.style.top = ev.clientY + 14 + "px";
        aviso.classList.toggle("listo", d > DZ_DETACH_PX);
      }
      if (d > DZ_DETACH_PX) disparado = true;
    };
    const soltar = () => {
      document.removeEventListener("pointermove", mover);
      document.removeEventListener("pointerup", soltar);
      if (aviso) aviso.remove();
      if (disparado) dzDetachPanel(kind);
    };
    document.addEventListener("pointermove", mover);
    document.addEventListener("pointerup", soltar);
  });
}

/** Engancha el arrastre en todos los paneles que se pueden separar. */
function dzDragOutAll() {
  // Deshabilitado: el desacople nativo no conserva todavía una experiencia
  // consistente de tamaño, posición y escala entre monitores.
}

function dzAnimationDock(visible) {
  dzPanelDockSetup();
  document.querySelectorAll(".dz-animation-dock").forEach(dock => {
    const panels = Array.from(dock.children).filter(el => !el.matches(".dz-dock-resizer,.dz-panel-splitter"));
    const oculto = !visible || !panels.length; if (dock.hidden !== oculto) dock.hidden = oculto;   // sólo si cambia: se llama ~57 veces por segundo y cada escritura repintaba todas las pestañas plegables
  });
  const view = $("#designView");
  if (view) view.classList.toggle("animation-workspace", !!visible);
}

function dzPanelDockSetup() {
  if (window.LOW_PANEL_DOCKING) return;
  window.LOW_PANEL_DOCKING = true;
  const view = $("#designView"), body = view && view.querySelector(".dz-body");
  const right = $("#dzAnimationDock"), canvas = $("#dzCanvas"), timeline = $("#dzTimeline");
  if (!view || !body || !right || !canvas || !timeline) return;
  right.dataset.zone = "right";
  const makeDock = (zone, before, parent) => {
    const dock = document.createElement(zone === "bottom" ? "section" : "aside");
    dock.className = "dz-animation-dock"; dock.dataset.zone = zone; dock.hidden = true;
    dock.setAttribute("aria-label", "Acople " + zone);
    parent.insertBefore(dock, before); return dock;
  };
  const camFields = ["toCamX", "toCamY", "toCamZoom", "toCamRot"];
  if (camFields.some(id => $("#" + id))) {
    const apply = () => {
      const vb = dzVB(), base = dzCamCur();
      dzCamSetKey({ ...base, cx: +$("#toCamX").value, cy: +$("#toCamY").value,
        w: vb[2] / Math.max(.05, +$("#toCamZoom").value / 100), rot: +$("#toCamRot").value });
    };
    camFields.forEach(id => { const el = $("#" + id); if (el) el.onchange = apply; });
    $("#toCamKey").onclick = () => { dzCamKeyToggle(); dzToolOptsRender(); };
    $("#toCamReset").onclick = () => { dzCamSetKey(dzCamDefault()); dzToolOptsRender(); };
  }
  const left = makeDock("left", canvas, body);
  const bottom = makeDock("bottom", timeline, view);
  const docks = { left, right, bottom };
  const dockSizes = (() => { try { return JSON.parse(dzPrefsStorage().getItem("low.2d.dockSizes") || "{}"); } catch (_) { return {}; } })();
  const sizeDock = (dock, value) => {
    const zone = dock.dataset.zone;
    if (zone === "bottom") {
      const px = Math.max(130, Math.min(Math.round(innerHeight * .55), value));
      dock.style.height = dock.style.flexBasis = px + "px";
      dockSizes.bottom = px;
    } else {
      const px = Math.max(190, Math.min(520, value));
      dock.style.width = dock.style.flexBasis = px + "px";
      dockSizes[zone] = px;
    }
    dzPrefsStorage().setItem("low.2d.dockSizes", JSON.stringify(dockSizes));
  };
  const wireDockResize = dock => {
    const zone = dock.dataset.zone;
    const handle = document.createElement("div");
    handle.className = "dz-dock-resizer";
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-label", zone === "bottom" ? "Cambiar altura de paneles" : "Cambiar ancho de paneles");
    handle.title = zone === "bottom" ? "Arrastrá para cambiar la altura" : "Arrastrá para cambiar el ancho";
    dock.appendChild(handle);
    if (dockSizes[zone]) sizeDock(dock, dockSizes[zone]);
    handle.addEventListener("pointerdown", e => {
      if (DZ.workspaceLocked || e.button !== 0) return;
      e.preventDefault(); e.stopPropagation(); handle.setPointerCapture?.(e.pointerId);
      const startX = e.clientX, startY = e.clientY;
      const start = zone === "bottom" ? dock.getBoundingClientRect().height : dock.getBoundingClientRect().width;
      document.body.classList.add("dz-resizing-dock");
      const move = ev => sizeDock(dock, zone === "bottom"
        ? start + startY - ev.clientY
        : start + (zone === "left" ? ev.clientX - startX : startX - ev.clientX));
      const up = () => {
        document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up);
        document.body.classList.remove("dz-resizing-dock");
      };
      document.addEventListener("pointermove", move); document.addEventListener("pointerup", up);
    });
  };
  Object.values(docks).forEach(wireDockResize);
  const saved = (() => { try { return JSON.parse(dzPrefsStorage().getItem("low.2d.panelLayout") || "{}"); } catch (_) { return {}; } })();
  const save = (panel, place, rect) => {
    saved[panel.id] = { place, ...(rect || {}) };
    dzPrefsStorage().setItem("low.2d.panelLayout", JSON.stringify(saved));
  };
  const panelSizes = (() => { try { return JSON.parse(dzPrefsStorage().getItem("low.2d.panelSizes") || "{}"); } catch (_) { return {}; } })();
  /* Un panel OCULTO no ocupa lugar, así que tampoco tiene borde que arrastrar.
     Contarlos dejaba tiradas por la pantalla líneas de redimensionado con su
     cartelito —"Arrastrá para cambiar la altura del panel"— sobre un panel que
     no estaba, y mantenía abiertos muelles vacíos ocupando ancho de lienzo. */
  const panelesDe = dock => Array.from(dock.children)
    .filter(el => !el.matches(".dz-dock-resizer,.dz-panel-splitter"));
  const visiblesDe = dock => panelesDe(dock)
    .filter(el => !el.hidden && getComputedStyle(el).display !== "none");
  const refreshPanelSplitters = dock => {   // SÓLO si cambió qué paneles se ven: rehacerlas siempre disparaba al vigía y era un bucle de 57 por segundo (medido)
    const clave = visiblesDe(dock).map(p => p.id || p.className).join("|"), n = clave ? clave.split("|").length : 0; if (dock.__divisiones === clave && dock.querySelectorAll(":scope > .dz-panel-splitter").length === Math.max(0, n - 1)) return; dock.__divisiones = clave; dock.querySelectorAll(":scope > .dz-panel-splitter").forEach(el => el.remove());
    const panels = panelesDe(dock);
    if (dock.dataset.zone === "bottom") panels.forEach(panel => {
      if (panelSizes[panel.id]?.w) panel.style.width = panelSizes[panel.id].w + "px";
    });
    else panels.forEach(panel => {
      if (panelSizes[panel.id]?.h) panel.style.height = panel.style.flexBasis = panelSizes[panel.id].h + "px";
    });
    visiblesDe(dock).slice(0, -1).forEach(panel => {
      const split = document.createElement("div");
      split.className = "dz-panel-splitter"; split.setAttribute("role", "separator");
      split.title = dock.dataset.zone === "bottom" ? "Arrastrá para cambiar el ancho del panel" : "Arrastrá para cambiar la altura del panel";
      panel.after(split);
      split.addEventListener("pointerdown", e => {
        if (DZ.workspaceLocked || e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const horizontal = dock.dataset.zone === "bottom";
        const start = horizontal ? panel.getBoundingClientRect().width : panel.getBoundingClientRect().height;
        const origin = horizontal ? e.clientX : e.clientY;
        const move = ev => {
          const value = Math.max(horizontal ? 220 : 110, Math.min(horizontal ? 720 : 620,
            start + (horizontal ? ev.clientX : ev.clientY) - origin));
          if (horizontal) panel.style.width = panel.style.flexBasis = value + "px";
          else panel.style.height = panel.style.flexBasis = value + "px";
        };
        const up = () => {
          document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up);
          panelSizes[panel.id] = horizontal ? { w: panel.offsetWidth } : { h: panel.offsetHeight };
          dzPrefsStorage().setItem("low.2d.panelSizes", JSON.stringify(panelSizes));
        };
        document.addEventListener("pointermove", move); document.addEventListener("pointerup", up);
      });
    });
  };
  const updateDocks = () => Object.values(docks).forEach(d => {
    const oculto = !visiblesDe(d).length || !DZ.anim; if (d.hidden !== oculto) d.hidden = oculto;   // escribir lo mismo también avisa al vigía
  });
  /* Los paneles se muestran y se ocultan desde muchos lados (workspaces, menú
     Ventana, botones propios). En vez de acordarse de avisar en cada uno, se
     mira el atributo `hidden` de los hijos del muelle: si cambia, se rehacen
     las divisiones. El guardia evita el bucle, porque rehacerlas también
     modifica los hijos. */
  let recalculando = false;
  const recalcularMuelles = () => {
    if (recalculando) return;
    recalculando = true;
    requestAnimationFrame(() => {
      Object.values(docks).forEach(refreshPanelSplitters);
      updateDocks();
      recalculando = false;
    });
  };
  if (typeof MutationObserver === "function") {
    const vigia = new MutationObserver(recalcularMuelles);
    Object.values(docks).forEach(d => vigia.observe(d,
      { attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true }));
  }
  const dockPanel = (panel, zone) => {
    panel.classList.remove("dz-panel-floating");
    panel.style.left = panel.style.top = panel.style.right = panel.style.bottom = panel.style.width = panel.style.height = "";
    docks[zone].appendChild(panel); save(panel, zone); refreshPanelSplitters(docks[zone]); updateDocks();
  };
  const floatPanel = (panel, x, y, w, h) => {
    panel.classList.add("dz-panel-floating"); document.body.appendChild(panel);
    const leftPx = Math.max(8, Math.min(innerWidth - w - 8, x));
    const topPx = Math.max(8, Math.min(innerHeight - 80, y));
    Object.assign(panel.style, { left: leftPx + "px", top: topPx + "px", width: w + "px", height: h + "px" });
    save(panel, "float", { x: leftPx, y: topPx, w, h }); Object.values(docks).forEach(refreshPanelSplitters); updateDocks();
  };
  const overlay = document.createElement("div"); overlay.className = "dz-dock-overlay"; overlay.hidden = true;
  overlay.innerHTML = '<i data-zone="left">Izquierda</i><i data-zone="right">Derecha</i><i data-zone="bottom">Abajo</i>';
  document.body.appendChild(overlay);
  const targetAt = (x, y) => {
    const r = view.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    if (y > r.bottom - Math.max(150, r.height * .24)) return "bottom";
    if (x < r.left + Math.max(170, r.width * .18)) return "left";
    if (x > r.right - Math.max(170, r.width * .18)) return "right";
    return null;
  };
  const wire = (panel, head) => {
    if (!panel || !head || head.dataset.dockWire) return;
    head.dataset.dockWire = "1";
    head.title = "Arrastrá para mover · soltá sobre una zona resaltada para acoplar";
    const redock = document.createElement("button");
    redock.className = "dz-redock"; redock.type = "button"; redock.textContent = "Acoplar";
    redock.title = "Volver a acoplar a la derecha";
    redock.onclick = e => { e.stopPropagation(); dockPanel(panel, "right"); };
    head.insertBefore(redock, head.querySelector(".dz-op-x"));
    const external = document.createElement("button");
    external.className = "dz-external"; external.type = "button"; external.textContent = "Otra pantalla";
    external.title = "Abrir como ventana nativa para llevar a otro monitor";
    const panelKind = panel.id === "dzLevelStrip" ? "levelstrip"
      : panel.id === "dzOnionPanel" ? "onion"
      : panel.id === "dzRigPanel" ? "rig"
      : panel.id === "dzMocapPanel" ? "mocap"
      : panel.id === "dzColab" ? "colab" : "xsheet";
    if (panelKind !== "mocap" && panelKind !== "colab") {
      external.onclick = e => { e.stopPropagation(); dzDetachPanel(panelKind); };
      head.insertBefore(external, head.querySelector(".dz-op-x"));
    }
    head.addEventListener("pointerdown", e => {
      if (DZ.workspaceLocked) { dzSetStatus(" Disposición bloqueada · Ventana → Desbloquear disposición"); return; }
      if (e.button !== 0 || e.target.closest("button,input,.dz-op-x")) return;
      e.preventDefault(); e.stopPropagation();
      const r = panel.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      let moved = false, zone = null;
      const move = ev => {
        if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
        if (!moved) { moved = true; floatPanel(panel, r.left, r.top, Math.max(220, r.width), Math.max(150, r.height)); overlay.hidden = false; }
        const nx = Math.max(8, Math.min(innerWidth - panel.offsetWidth - 8, ev.clientX - dx));
        const ny = Math.max(8, Math.min(innerHeight - 56, ev.clientY - dy));
        panel.style.left = nx + "px"; panel.style.top = ny + "px";
        zone = targetAt(ev.clientX, ev.clientY);
        overlay.querySelectorAll("i").forEach(i => i.classList.toggle("active", i.dataset.zone === zone));
      };
      const up = ev => {
        document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up);
        overlay.hidden = true;
        if (!moved) return;
        if (zone) dockPanel(panel, zone);
        else save(panel, "float", { x: parseInt(panel.style.left), y: parseInt(panel.style.top), w: panel.offsetWidth, h: panel.offsetHeight });
      };
      document.addEventListener("pointermove", move); document.addEventListener("pointerup", up);
    });
    head.addEventListener("dblclick", () => { if (panel.classList.contains("dz-panel-floating")) dockPanel(panel, "right"); });
    if (window.ResizeObserver) new ResizeObserver(() => {
      if (!panel.classList.contains("dz-panel-floating")) return;
      save(panel, "float", { x: panel.offsetLeft, y: panel.offsetTop, w: panel.offsetWidth, h: panel.offsetHeight });
    }).observe(panel);
  };
  for (const [id, headId] of [["dzLevelStrip","dzLsHead"],["dzOnionPanel","dzOpHead"],
    ["dzXsheet","dzXsHead"],["dzRigPanel","dzRigHead"],["dzMocapPanel","dzMocapHead"],
    ["dzColab","dzColabHead"]]) {
    const panel = $("#" + id), head = $("#" + headId); if (!panel) continue;
    const cfg = saved[id];
    if (cfg && cfg.place === "float") floatPanel(panel, cfg.x || 80, cfg.y || 80, cfg.w || 260, cfg.h || 260);
    else dockPanel(panel, cfg && docks[cfg.place] ? cfg.place : "right");
    wire(panel, head);
  }
  updateDocks();
  DZ.panelDock = { dock: dockPanel, float: floatPanel, docks, update: updateDocks };
}

/* ══ TIRA DE DIBUJOS DEL NIVEL ══════════════════════════════════════════
   Muestra el MATERIAL (qué dibujos existen), no el tiempo. Un dibujo que no
   está en ninguna celda antes era invisible aunque existiera. */
/** STORYBOARD: monta el panel de paneles y el generador de tomas. Vive del
 *  mismo LowDoc que todo lo demás, así que lo que se decide acá se guarda con
 *  la escena y entra en Undo. */
async function dzSbMount() {
  const host = $("#dzSbBody");
  if (!host || !LOW.storyboard?.BoardView) return false;
  await dzDocInit();
  if (!DZ.doc) return false;
  if (!DZ.sbView) DZ.sbView = new LOW.storyboard.BoardView(host, DZ.doc);
  else DZ.sbView.setDoc(DZ.doc);
  DZ.sbView.status = (texto) => dzSetStatus(" " + texto);
  // Elegir un panel en la lista mueve el escenario: una sola verdad, sin dos
  // selecciones que puedan discrepar.
  DZ.sbView.onStage = async (id) => {
    DZ.sbView.selectedId = id;
    if (await dzSbStageOpen()) dzSbStageSync();
  };
  const panel = $("#dzStoryboard");
  if (panel) panel.hidden = false;
  DZ.sbView.render();
  const cerrar = $("#dzSbClose");
  if (cerrar && !cerrar.dataset.wired) {
    cerrar.dataset.wired = "1";
    cerrar.onclick = () => { if (panel) panel.hidden = true; LOW.workspace.panels?.update?.("storyboard", { visible: false }); };
  }
  return true;
}
/** ESCENARIO 3D de la toma. three.js se carga recién acá: 600 KB que no tienen
 *  por qué pesarle al arranque de quien nunca lo abre. */
async function dzSbStageOpen() {
  const raiz = $("#dzStoryboardStage"), host = $("#dzSbStageView");
  if (!raiz || !host || !LOW.storyboard?.StageView) return false;
  await dzDocInit();
  const info = $("#sbStageInfo");
  if (!DZ.sbStage) {
    if (info) info.textContent = "cargando el motor 3D…";
    DZ.sbStage = new LOW.storyboard.StageView(host, DZ.doc);
    // Mover o enfocar una figura vuelve por comando: entra en Undo y se guarda.
    DZ.sbStage.onCast = (cast, focoId, escribir) => {
      const board = DZ.sbStage.board; if (!board) return;
      const patch = { shot: { cast, focus: focoId || board.shot.focus } };
      if (escribir) DZ.doc.updateStoryboardBoard(board.id, patch, "Mover una figura del escenario");
      else DZ.doc.updateStoryboardBoard(board.id, { shot: { focus: focoId } }, "Enfocar una figura");
      DZ.sbStage.board = DZ.doc.scene.board(board.id);
      dzSbStageSync();
    };
  } else DZ.sbStage.setDoc?.(DZ.doc);
  raiz.hidden = false;
  try { await DZ.sbStage.mount(); }
  catch (error) {
    raiz.hidden = true;
    return dzSetStatus(" No se pudo abrir el escenario 3D: " + (error?.message || error));
  }
  DZ.sbStage.status = (t) => dzSetStatus(" " + t);
  dzSbStageWire();
  dzSbStagePark(true);
  dzSbStageSync();
  return true;
}
/** El panel del storyboard flota centrado sobre el lienzo y, con el escenario
 *  abierto, tapaba justo lo que hay que mirar. Se lo estaciona contra el borde
 *  mientras dura el escenario y se le devuelve su lugar al cerrarlo. */
function dzSbStagePark(parked) {
  const panel = $("#dzStoryboard"); if (!panel) return;
  if (parked) {
    if (DZ.sbPanelHome == null) DZ.sbPanelHome = panel.getAttribute("style") || "";
    panel.style.left = "12px";
    panel.style.top = "56px";
    panel.style.right = "auto";
  } else if (DZ.sbPanelHome != null) {
    panel.setAttribute("style", DZ.sbPanelHome);
    DZ.sbPanelHome = null;
  }
}
function dzSbStageClose() {
  const raiz = $("#dzStoryboardStage"); if (raiz) raiz.hidden = true;
  dzSbStagePark(false);
}
/** El escenario siempre muestra el panel elegido en la lista: una sola verdad. */
function dzSbStageSync() {
  const stage = DZ.sbStage; if (!stage || !DZ.doc) return;
  const id = DZ.sbView?.selectedId;
  const board = (id && DZ.doc.scene.board(id)) || DZ.doc.scene.storyboard.boards[0] || null;
  stage.setBoard(board);
  const info = $("#sbStageInfo"), pose = $("#sbStagePose"), alto = $("#sbStageAlto");
  const foco = board && stage._focused && stage._focused();
  if (pose && !pose.options.length)
    (LOW.animation.STAGE_POSES || []).forEach(p => pose.add(new Option(p.replace("-", " "), p)));
  if (pose) { pose.value = foco ? foco.pose : "de-pie"; pose.disabled = !foco; }
  if (alto) { alto.value = foco ? foco.height : 170; alto.disabled = !foco; }
  if (info) {
    if (!board) info.textContent = "no hay paneles: creá uno en el storyboard";
    else if (!foco) info.textContent = "escenario vacío · «+ Figura» pone a alguien delante de la cámara";
    else {
      const shots = LOW.storyboard.shots;
      const tipo = shots.SHOT_TYPES.find(t => t.id === board.shot.type);
      info.textContent = `${tipo ? tipo.name : board.shot.type} · ${board.shot.cast.length} figura(s)` +
        (board.drawingRef?.png ? " · con referencia" : "");
    }
  }
}
function dzSbStageWire() {
  if (DZ.sbStageWired) return;
  DZ.sbStageWired = true;
  const stage = () => DZ.sbStage;
  const modo = (m) => {
    stage().setMode(m);
    $("#sbStageEscenario").classList.toggle("on", m === "escenario");
    $("#sbStageCamara").classList.toggle("on", m === "camara");
  };
  $("#sbStageEscenario").onclick = () => modo("escenario");
  $("#sbStageCamara").onclick = () => modo("camara");
  $("#sbStageClose").onclick = dzSbStageClose;
  const editarFoco = (patch, label) => {
    const board = stage().board, foco = stage()._focused(); if (!board || !foco) return;
    const cast = board.shot.cast.map(f => f.id === foco.id ? { ...f, ...patch } : { ...f });
    DZ.doc.updateStoryboardBoard(board.id, { shot: { cast } }, label);
    stage().board = DZ.doc.scene.board(board.id); dzSbStageSync();
  };
  $("#sbStagePose").onchange = (e) => editarFoco({ pose: e.target.value }, "Cambiar la pose");
  $("#sbStageAlto").onchange = (e) => editarFoco({ height: +e.target.value || 170 }, "Cambiar la altura");
  $("#sbStageAdd").onclick = () => {
    const board = stage().board; if (!board) return dzSetStatus(" Creá un panel primero");
    const cast = board.shot.cast.map(f => ({ ...f }));
    const id = "fig_" + (cast.length + 1) + "_" + Math.random().toString(36).slice(2, 5);
    cast.push({ id, x: cast.length * 70, z: 0, height: 170, pose: "de-pie" });
    DZ.doc.updateStoryboardBoard(board.id, { shot: { cast, focus: cast.length === 1 ? id : board.shot.focus } },
      "Agregar una figura al escenario");
    stage().board = DZ.doc.scene.board(board.id); dzSbStageSync();
  };
  $("#sbStageDel").onclick = () => {
    const board = stage().board, foco = stage()._focused(); if (!board || !foco) return;
    const cast = board.shot.cast.filter(f => f.id !== foco.id).map(f => ({ ...f }));
    DZ.doc.updateStoryboardBoard(board.id, { shot: { cast, focus: cast[0]?.id || null } },
      "Quitar una figura del escenario");
    stage().board = DZ.doc.scene.board(board.id); dzSbStageSync();
  };
  $("#sbStageShot").onclick = () => {
    const board = stage().board; if (!board) return;
    const png = stage().capture(320);
    if (!png) return dzSetStatus(" El escenario todavía no tiene nada que fotografiar");
    DZ.doc.updateStoryboardBoard(board.id, { drawingRef: { kind: "stage", png } },
      "Tomar la referencia del panel");
    stage().board = DZ.doc.scene.board(board.id);
    dzSbStageSync(); DZ.sbView?.render();
    dzSetStatus(" Referencia guardada en el panel · el dibujo va encima, no la reemplaza");
  };
}

function dzStoryboardToggle() {
  const panel = $("#dzStoryboard");
  if (!panel) return;
  if (panel.hidden) void dzSbMount(); else panel.hidden = true;
}

/* ── FUNCTION EDITOR: la ventana de las curvas ─────────────────────────────
   El editor lee el modelo y escribe con los comandos del documento, así que
   Undo, guardado y reapertura funcionan sin que la vista guarde nada propio.
   Su cabeza lectora es el cuadro del documento: mover una es mover las tres
   —Timeline, X-sheet y curvas— porque hay un solo tiempo. */
function dzFnMount() {
  const host = $("#dzFnEditor");
  if (!host || !LOW.animation.FunctionEditor || !DZ.doc) return null;
  if (!DZ.fnView) {
    DZ.fnView = new LOW.animation.FunctionEditor(host, {
      getDoc: () => DZ.doc,
      onFrame: (f) => { if (DZ.doc) dzDocGoTo(f); },
      status: (t) => dzSetStatus(t),
      // el filtro "Selección" sigue al hueso activo del rig
      getSelection: () => DZ.rigSelectedId || null,
    });
  }
  DZ.fnView.setDoc(DZ.doc);
  DZ.fnView.render();
  return DZ.fnView;
}
function dzFnSetVisible(show) {
  const panel = $("#dzFnEditor");
  if (!panel) return;
  show = !!show && !dzIsPanelDetached("fn");
  panel.hidden = !show;
  if (show) dzFnMount();
}

function dzFnToggle() {
  const panel = $("#dzFnEditor");
  if (!panel) return;
  const abrir = panel.hidden;
  if (abrir && !DZ.doc) return dzSetStatus("Abrí una animación para ver sus curvas");
  dzFnSetVisible(abrir);
  dzSetStatus(abrir ? "Editor de funciones abierto" : "Editor de funciones cerrado");
}

function dzLsMount() {
  const host = $("#dzLsBody");
  if (!host || !LOW.animation.LevelStrip || !DZ.doc) return;
  if (!DZ.lsView) DZ.lsView = new LOW.animation.LevelStrip(host, DZ.doc);
  else DZ.lsView.setDoc(DZ.doc, { sinPintar: true });   // se pinta una vez, al final
  const panel = $("#dzLevelStrip");
  if (panel) panel.hidden = false;
  DZ.lsView.render();
  const cerrar = $("#dzLsClose");
  if (cerrar && !cerrar.dataset.wired) {
    cerrar.dataset.wired = "1";
    cerrar.onclick = () => { $("#dzLevelStrip").hidden = true; };
  }
}
