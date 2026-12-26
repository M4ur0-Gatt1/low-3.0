/* ══ MENÚS: acciones del menú y el menú Ventana ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

const DZ_TOOL_NAMES = { select: "seleccionar", hand: "mano", nodes: "nodos",
  pencil: "lápiz", brush: "pincel", pen: "pluma", eraser: "borrador",
  dropper: "cuentagotas", bucket: "balde", pivot: "pivote de rig", ruler: "regla",
  inflator: "inflador", handler: "manejador", iron: "plancha", pliers: "pinza", magnet: "imán",
  camera: "cámara 2D", shape: "forma" };
function dzMenuAction(act) {
  DZ.ultimoComando = act || "";   // CRASH-01: qué se estaba haciendo al fallar
  // menú Ventana: comparte implementación con dzRunAction (atajos de teclado)
  if (act && (act.startsWith("win-") || act.startsWith("ws-"))) return dzRunAction(act);
  if (act && act.startsWith("panel-")) return dzWindowPanelToggle(act.slice(6));
  if (act === "informefallo") return dzCrashReportManual();
  const A = {
    storyboard: dzStoryboardToggle,
    colab: dzColabToggle,
    nuevo: dzDocumentNew,
    "escena-abrir": dzSceneOpen,
    documento: dzDocModal, guardar: () => DZ.doc ? dzSceneSave(false) : dzSave(),
    "escena-guardar-como": () => DZ.doc ? dzSceneSave(true) : dzSave(),
    "cerrar-documento": closeDesign,   // el mismo camino que la X: saca la PESTAÑA. dzDocumentClose la dejaba colgada y reabrir el archivo «activaba» una pestaña muerta
    "borrar-documento": dzDocumentTrash,
    importar: dzImportImage,
    exportar: dzExportModal, exportanim: dzExportModal, vistaprevia: () => dzVistaPreviaExport(), perspectiva: () => dzPerspectivaAbrir(),
    premiere: dzExportPremiereDirecto,
    navegador: () => api.preview_html(DZ.path || null, $("#dzCanvas").innerHTML),   // idem: NUNCA la ruta del documento
    cerrar: () => closeDesign(),
    deshacer: dzUndo, rehacer: dzRedo, duplicar: dzDuplicate, borrar: dzDeleteSelected,
    agrupar: () => dzGroupSel(false), desagrupar: () => dzGroupSel(true),
    "formas-unir": () => dzOperacionFormas("unir"), "formas-restar": () => dzOperacionFormas("restar"),
    "formas-intersecar": () => dzOperacionFormas("intersecar"), "formas-excluir": () => dzOperacionFormas("excluir"),
    preferencias: dzPrefsModal, atajos: dzPrefsModal, "config-reset": dzConfigResetModal, "safe-mode": dzEnterSafeMode, pendebug: dzPenDebugToggle,
    zoomin: () => dzZoom(0.15), zoomout: () => dzZoom(-0.15),
    zoom100: () => dzRunAction("zoom100"), fit: () => dzFitView(),
    rotl: () => dzRotView(-15), rotr: () => dzRotView(15),
    enderezar: () => (window.LOW_MESA ? LOW_MESA.enderezar() : (DZ.viewRot = 0, dzApplyZoom())), mesa: () => dzDiscToggle(),
    diorama: dzZPanelToggle, profundidad: dzZPanelToggle,
    cebolla: dzOnionPanelToggle, deformar: () => window.dzWarpAlternar?.(), "camara-guia": dzCamGuiaAlternar,
    xsheet: dzXsToggle, codigo: dzToggleCode,
    alfrente: () => { if (!DZ.sel) return dzSetStatus("Seleccioná un elemento primero");
      dzSnapshot(); DZ.sel.parentNode.appendChild(DZ.sel); dzMarkDirty(); dzBuildLayers(); },
    atras: () => { if (!DZ.sel) return dzSetStatus("Seleccioná un elemento primero");
      dzSnapshot(); DZ.sel.parentNode.insertBefore(DZ.sel, DZ.sel.parentNode.firstChild); dzMarkDirty(); dzBuildLayers(); },
    bloquear: () => { if (!DZ.sel) return dzSetStatus("Seleccioná un elemento primero");
      dzSnapshot();
      if (DZ.sel.hasAttribute("data-locked")) DZ.sel.removeAttribute("data-locked");
      else { DZ.sel.setAttribute("data-locked", "1"); const el = DZ.sel; dzDeselect(); }
      dzMarkDirty(); dzBuildLayers(); },
    renombrar: async () => { if (!DZ.sel) return dzSetStatus("Seleccioná un elemento primero");
      const name = await dzPromptModal("Nombre de la capa", "nombre", DZ.sel.id || "");
      if (name === null) return;
      dzSnapshot();
      const clean = name.trim().replace(/[^\w\-áéíóúñÁÉÍÓÚÑ]/g, "_");
      if (clean) DZ.sel.id = clean; else DZ.sel.removeAttribute("id");
      dzMarkDirty(); dzBuildLayers(); },
    "art-line": () => dzArtMoveSelection("line"),
    "art-colour": () => dzArtMoveSelection("colour"),
    pivote: () => dzSetTool("pivot"),
    timeline: dzAnimToggle, cuadro: dzFrameAdd, insertar: () => dzFrameInsert(false),
    clave: () => dzKeyToggle(), intercalar: dzTweenModal, interpolar: dzMoveTween,
    grabar: dzRecToggle, claveia: () => dzAIKeyModal(), esqueleto: dzRigOpen,
    arcos: dzArcoToggle,
    "mocap-video": dzMocapOpen,
    camara: dzCamToggle, clavecam: dzCamKeyToggle,
    tutorialrig: dzRigTutorial,
    ejemplorig: dzRigEjemplo,
    acerca: () => {
      openModal(`<h2>LOW Estudio</h2>
        <div class="sub">Editor de vectores y animación 2D con IA integrada, dentro de LOW v${S.version || ""}.
        Dibujo con presión, X-sheet, papel cebolla, cámara multiplano, rigging con pivotes,
        intercalado automático y fotogramas clave generados por IA.<br><br>
        Hecho por Mauro Gatti con LOW — código abierto.</div>
        <div class="m-actions"><button class="primary" id="mCancel">Cerrar</button></div>`);
      $("#mCancel").onclick = closeModal;
    },
  };
  if (A[act]) A[act]();
}

/** Ventana es el lugar único para recuperar un panel cerrado. Cerrar sólo
 * cambia layout: nunca borra dibujos, timing ni estado de la escena. */
function dzWindowPanelVisible(id) {
  const meta = LOW.workspace?.PANEL_CATALOG?.[id], panel = LOW.workspace?.panels?.panels?.get(id);
  if (!meta) return false;
  if (panel?.detached || dzIsPanelDetached(id)) return true;
  const node = document.querySelector(meta.element);
  return !!node && !node.hidden;
}
async function dzWindowPanelSet(id, show) {
  const meta = LOW.workspace?.PANEL_CATALOG?.[id];
  if (!meta || meta.closable === false) return false;
  const node = document.querySelector(meta.element);
  if (!node) return false;
  if (show && meta.owner) {
    const owner = LOW.workspace.PANEL_CATALOG[meta.owner];
    const ownerNode = owner && document.querySelector(owner.element);
    if (ownerNode) ownerNode.hidden = false;
    LOW.workspace.panels?.show?.(meta.owner);
  }
  if (id === "timeline") {
    // La timeline son DOS superficies: el transporte y la grilla de capas.
    // Cerrar sólo la barra dejaba la grilla ocupando la mesa: el panel decía
    // estar cerrado y seguía en pantalla.
    if (show) {
      if (!DZ.anim) await dzAnimToggle();
      dzAnimSetView("timeline");
      node.hidden = false;
      await dzTlMount();
    } else {
      node.hidden = true;
      const grid = $("#dzTlGrid"); if (grid) grid.hidden = true;
    }
  } else if (id === "xsheet") {
    if (show && !DZ.anim) await dzAnimToggle();
    dzXsSetVisible(show);
  } else if (id === "levelstrip") {
    if (show && !DZ.anim) await dzAnimToggle();
    if (show) dzLsMount(); else node.hidden = true;
  } else if (id === "onion") {
    if (show && !DZ.anim) await dzAnimToggle();
    dzOnionPanelSet(show);
  } else if (id === "rig") {
    if (show) await dzRigOpen(); else node.hidden = true;
  } else if (id === "mocap") {
    if (show) await dzMocapOpen(); else node.hidden = true;
  } else if (id === "storyboard") {
    if (show) await dzSbMount(); else node.hidden = true;
  } else if (id === "colab") {
    if (show) dzColabInit();
    node.hidden = !show;
    DZ.panelDock?.update?.();
  } else if (id === "multiplane") {
    // La mesa multiplano NO es un panel que se muestra: es una superficie que
    // se monta sobre el lienzo. Sacarle `hidden` sin montarla dejaba una capa
    // vacía a pantalla completa tapando todo el editor.
    dzCompositionViewShow(show);
  } else if (id === "fn") {
    dzFnSetVisible(show);
  } else if (id === "camera") {
    if (show !== !!DZ.camMode) dzCamToggle();   // contra el MODO, no contra el div: la guía también lo muestra y la orden quedaba invertida
  } else if (id === "code") {
    if (show !== !node.hidden) dzToggleCode();
  } else node.hidden = !show;
  LOW.workspace.panels?.update?.(id, { visible: !!show, detached: false });
  dzWindowMenuRender();
  return true;
}
function dzWindowPanelToggle(id) { return dzWindowPanelSet(id, !dzWindowPanelVisible(id)); }
function dzWindowMenuRender() {
  const host = document.querySelector("#dzPanelMenu");
  if (!host || !LOW.workspace?.PANEL_CATALOG) return;
  host.innerHTML = "";
  Object.entries(LOW.workspace.PANEL_CATALOG).forEach(([id, meta]) => {
    if (meta.closable === false || id === "canvas") return;
    const button = document.createElement("button"), panel = LOW.workspace.panels?.panels?.get(id);
    button.type = "button"; button.dataset.panel = id; button.textContent = meta.label || id;
    button.classList.toggle("checked", dzWindowPanelVisible(id));
    button.classList.toggle("detached", !!panel?.detached || dzIsPanelDetached(id));
    button.setAttribute("role", "menuitemcheckbox");
    button.setAttribute("aria-checked", dzWindowPanelVisible(id) ? "true" : "false");
    button.onmousedown = e => {
      e.preventDefault(); e.stopPropagation();
      button.closest(".dz-menu")?.classList.remove("open");
      dzWindowPanelToggle(id);
    };
    host.appendChild(button);
  });
}
function dzMenubarWire() {
  const menus = document.querySelectorAll("#dzMenubar .dz-menu");
  const closeAll = () => menus.forEach(m => m.classList.remove("open"));
  // La lista de paneles se dibuja al ABRIR el menú, no al arrancar: un panel se
  // enciende también desde su botón, desde un workspace o desde otra pantalla, y
  // una tilde que miente es peor que no tenerla.
  const abrir = (m) => { m.classList.add("open"); if (m.dataset.menu === "ventana") dzWindowMenuRender(); };
  menus.forEach(m => {
    m.addEventListener("mousedown", (e) => {
      if (e.target.closest(".dz-dd")) return;
      e.preventDefault();
      const was = m.classList.contains("open");
      closeAll();
      if (!was) abrir(m);
    });
    m.addEventListener("mouseenter", () => {
      // si hay un menú abierto, pasar el mouse cambia de menú (comportamiento clásico)
      if ([...menus].some(x => x.classList.contains("open"))) { closeAll(); abrir(m); }
    });
    m.querySelectorAll("[data-act]").forEach(item =>
      item.addEventListener("mousedown", (e) => {
        e.preventDefault(); e.stopPropagation();
        closeAll();
        dzMenuAction(item.dataset.act);
      }));
  });
  document.addEventListener("mousedown", (e) => {
    if (!e.target.closest || !e.target.closest("#dzMenubar")) closeAll();
  });
}
