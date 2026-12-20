/* ══ WORKSPACES: un layout por etapa del proceso ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ WORKSPACES: un layout por etapa del proceso ═════════════════════════
   Cambiar de workspace reorganiza la interfaz y NADA más: la escena, el
   documento abierto y el estado del proyecto quedan intactos. Los layouts son
   datos (workspace/workspaces.js), así que el usuario puede guardar los suyos.
   Esta parte es solo la vista: aplica lo que el modelo decide. */
function dzWsAplicar(ws) {
  const cat = LOW.workspace.PANEL_CATALOG;
  const body = $(".dz-body");
  if (!ws || !body) return;
  $("#designView")?.classList.toggle("color-workspace", ws.id === "color");
  $("#dzInspector")?.classList.toggle("color-studio-open", ws.id === "color");
  const compositor = $("#dzCompositor"); if (compositor) compositor.hidden = ws.id !== "composite";

  for (const [id, meta] of Object.entries(cat)) {
    const cfg = (ws.panels || []).find((x) => x.id === id);
    const el = document.querySelector(meta.element);
    if (!el) continue;
    const oculto = !cfg || cfg.hidden;
    // el viewer no se puede ocultar: sin lienzo no hay programa
    if (meta.fijo) { el.hidden = false; continue; }
    if (id === "timeline") {
      // la timeline tiene su propio encendido (carga la escena): no basta con
      // mostrar el div, hay que pedirle al módulo que se abra o se cierre
      const abierta = !!DZ.anim;   // LA VERDAD ES DZ.anim, NO que el div se vea: la barra de transporte puede estar a la vista con la Timeline APAGADA, y entonces esto daba «ya esta abierta» y no la prendia nunca. Asi se veia el espacio de Animacion sin grilla, sin X-sheet y sin tira de niveles.
      if (!oculto && !abierta) dzAnimToggle();
      else if (oculto && abierta) dzAnimToggle();
      if (!oculto) dzTlMount();
    } else if (id === "xsheet") {
      if (typeof dzXsSetVisible === "function") dzXsSetVisible(!oculto);
    } else if (id === "fn") {
      dzFnSetVisible(!oculto);
    } else if (id === "multiplane") {
      dzCompositionViewShow(!oculto);
      $("#dzZBtn")?.classList.toggle("active", !oculto);
    } else {
      el.hidden = oculto;
    }
    if (!oculto && DZ.panelDock && ["xsheet", "onion", "levelstrip"].includes(id)) {
      if (["left", "right", "bottom"].includes(cfg.dock)) DZ.panelDock.dock(el, cfg.dock);
      else if (cfg.dock === "detached") setTimeout(() => dzDetachPanel(id), 0);
    }
    // NO imponer tamaños. Al hacerlo (tools 56px, inspector 250px, timeline
    // 92px) la barra de herramientas no entraba en su ancho, el lienzo quedaba
    // aplastado y aparecían márgenes enormes por todos lados: el workspace
    // decide QUÉ se ve, no con cuántos píxeles. El tamaño lo manda el CSS de la
    // app, salvo que el usuario lo haya ajustado y guardado a mano.
    if (cfg && cfg.userSize) {
      if (cfg.dock === "bottom" || cfg.dock === "top") el.style.height = cfg.userSize + "px";
      else if (cfg.dock === "left" || cfg.dock === "right") el.style.width = cfg.userSize + "px";
    } else { el.style.width = ""; el.style.height = ""; }
    // el registro de paneles conserva el estado para las ventanas separadas
    if (LOW.workspace.panels && LOW.workspace.panels.panels.has(id)) {
      LOW.workspace.panels.update(id, { visible: !oculto, dock: (cfg && cfg.dock) || "right" });
    }
  }
  // el chat plegado en los workspaces de trabajo: ahí la pantalla es para dibujar
  dzDockWire();
  dzDockPlegar(ws.chat !== true);
  if (ws.abre3d && typeof openL3d === "function") openL3d();
  else if (typeof closeL3d === "function" && !$("#l3dView").hidden) closeL3d();
  dzWsRender();
  dzWindowMenuRender();
  dzSetStatus(" " + ws.name + (ws.descripcion ? " — " + ws.descripcion : ""));
}

/** Dibuja las pestañas de workspace. */
function dzWsRender() {
  const box = $("#dzWorkspaces");
  if (!box) return;
  const W = LOW.workspace.workspaces;
  const activo = W.activeId || W.lastUsed();
  box.innerHTML = "";
  for (const ws of W.all()) {
    const b = document.createElement("button");
    b.className = "dz-ws-tab" + (ws.id === activo ? " active" : "");
    b.textContent = ws.name;
    b.title = ws.descripcion || ws.name;
    b.onclick = () => W.activate(ws.id, dzWsAplicar);
    // doble clic: guardar el layout actual con otro nombre, como en OpenToonz
    b.ondblclick = async (e) => {
      e.preventDefault();
      const nombre = await dzPromptModal("Nombre del espacio de trabajo", "nombre", ws.name);
      if (!nombre) return;
      W.save(ws.id, ws.panels, nombre);
      dzWsRender();
    };
    box.appendChild(b);
  }
}

function dzWsCapture() {
  return Object.entries(LOW.workspace.PANEL_CATALOG).map(([id, meta]) => {
    const el = document.querySelector(meta.element);
    if (!el) return { id, hidden: true };
    const dock = el.closest(".dz-animation-dock");
    const detached = DZ.detached && DZ.detached.has(id);
    const cfg = { id, hidden: !!el.hidden, dock: detached ? "detached" :
      (el.classList.contains("dz-panel-floating") ? "float" : (dock?.dataset.zone || "center")) };
    if (cfg.dock === "left" || cfg.dock === "right") cfg.userSize = Math.round(el.getBoundingClientRect().width);
    if (cfg.dock === "bottom") cfg.userSize = Math.round(el.getBoundingClientRect().height);
    return cfg;
  });
}
function dzWsSaveCurrent() {
  const W = LOW.workspace.workspaces, id = W.activeId || W.lastUsed(), ws = W.get(id);
  W.save(id, dzWsCapture(), ws?.name || id); dzWsRender();
  dzSetStatus(" Disposición guardada en «" + (ws?.name || id) + "»");
}
async function dzWsDuplicateCurrent() {
  const W = LOW.workspace.workspaces, id = W.activeId || W.lastUsed();
  const nombre = await dzPromptModal("Nuevo espacio de trabajo", "nombre", (W.get(id)?.name || "Espacio") + " · personalizado");
  if (!nombre) return;
  W.save(id, dzWsCapture(), W.get(id)?.name || id);
  const copy = W.duplicate(id, nombre); if (copy) W.activate(copy.id, dzWsAplicar);
}
function dzWsSetLocked(value) {
  DZ.workspaceLocked = !!value;
  dzPrefsStorage().setItem("low.workspace.locked", DZ.workspaceLocked ? "1" : "0");
  $("#designView")?.classList.toggle("workspace-locked", DZ.workspaceLocked);
  dzSetStatus(DZ.workspaceLocked ? " Disposición bloqueada" : " Disposición desbloqueada");
}
function dzWsResetCurrent() {
  const W = LOW.workspace.workspaces, id = W.activeId || W.lastUsed();
  const ws = W.reset(id); if (ws) W.activate(ws.id, dzWsAplicar);
}

function dzWsInit() {
  if (!window.LOW || !LOW.workspace || !LOW.workspace.workspaces) return;
  dzDragOutAll();
  dzPanelDockSetup();
  dzWsSetLocked(dzPrefsStorage().getItem("low.workspace.locked") === "1");
  dzWsRender();
  LOW.workspace.workspaces.activate(LOW.workspace.workspaces.lastUsed(), dzWsAplicar);
}
