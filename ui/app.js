/* LOW — frontend. Toda la lógica pesada vive en Python (main.py, js_api). */
"use strict";

const $ = s => document.querySelector(s);
const CM_MODE = { python: "python", javascript: "javascript", bash: "shell", powershell: "powershell" };
// modo de resaltado por extensión (independiente del lenguaje del runner)
const MODE_BY_EXT = {
  ".py": "python", ".js": "javascript", ".ts": "javascript", ".jsx": "javascript",
  ".tsx": "javascript", ".json": "javascript", ".sh": "shell", ".ps1": "powershell",
  ".html": "htmlmixed", ".htm": "htmlmixed", ".css": "css", ".xml": "xml",
};
const extOf = p => { const m = /\.[^.\\/]+$/.exec(p || ""); return m ? m[0].toLowerCase() : ""; };
const esHtml = t => (t && t.path && /\.html?$/i.test(t.path)) ||
                    /^\s*(<!doctype html|<html)/i.test(cm ? cm.getValue() : "");
// lenguaje del RUNNER por extensión (para  Ejecutar en modo "auto")
const RUN_LANG_BY_EXT = {
  ".py": "python", ".js": "javascript", ".mjs": "javascript", ".ts": "typescript",
  ".sh": "bash", ".bash": "bash", ".ps1": "powershell", ".go": "go", ".rb": "ruby",
  ".php": "php", ".pl": "perl", ".lua": "lua", ".r": "r",
};
// idioma efectivo: si el usuario forzó uno lo respeta; si está en "auto",
// lo deduce de la extensión del archivo abierto (default python)
function effectiveLang() {
  const sel = $("#selLang") ? $("#selLang").value : "auto";
  if (sel && sel !== "auto") return sel;
  const t = curTab();
  return RUN_LANG_BY_EXT[extOf(t && t.path)] || "python";
}
// modo de resaltado del editor según selección/archivo
function applyEditorMode() {
  const sel = $("#selLang") ? $("#selLang").value : "auto";
  const t = curTab();
  const mode = (sel && sel !== "auto")
    ? (CM_MODE[sel] || "python")
    : (MODE_BY_EXT[extOf(t && t.path)] || "python");
  cm && cm.setOption("mode", mode);
}

let api = null;
let dzAbrirAlInicio = null;   // .low con el que Windows abrio LOW
let cm = null;
const S = {
  theme: "dark", tabs: [], cur: null, untitled: 0,
  ws: null, providers: [], pending: null, plan: null, loading: false,
  expanded: new Set(), zoom: 1.0,
  chats: [], chatId: null, agent: {},
  attachedImage: null,   // {data, mime, name} pendiente de enviar (visión)
};
const icoUse = name => `<svg class="ico"><use href="#${name}"/></svg>`;

/* ── errores SIEMPRE visibles: en el chat y en %APPDATA%/LOW/low.log ── */
window.__errs = [];
function reportErr(msg) {
  window.__errs.push(msg);
  try { if (api) api.log_js(msg); } catch (e) { /* sin puente */ }
  try { sysMsg(" Error interno: " + msg); } catch (e) { /* UI no lista */ }
  try { dzCrashReport("error no atrapado", msg); } catch (e) { /* informe best effort */ }
}

/* ── CRASH-01 de la matriz ──────────────────────────────────────────────────
   Un error tirado al log no alcanza para entender un fallo ajeno: hace falta
   saber con qué versión, en qué sistema, con qué GPU, cuánto pesaba la escena
   y qué se estaba haciendo. Lo que NO hace falta es el dibujo, la conversación
   ni la ruta completa del disco de nadie, así que el informe arma sus campos a
   mano —nunca vuelca objetos enteros— y del archivo guarda sólo el nombre.
   El backend vuelve a filtrar por lista blanca antes de escribir. */
let DZ_CRASH_ULTIMO = 0;
function dzCrashDatos() {
  const doc = DZ && DZ.doc;
  const escena = doc ? {
    // sólo el NOMBRE del archivo: la ruta completa dice dónde vive y cómo se
    // llama quien lo usa, y para diagnosticar un fallo no hace ninguna falta
    archivo: (doc.path || DZ.path) ? String(doc.path || DZ.path).split(/[\\/]/).pop() : null,
    niveles: doc.scene.levels.length, capas: doc.scene.layers.length,
    dibujos: doc.scene.levels.reduce((n, lv) => n + lv.drawings.length, 0),
    cuadro: doc.frame, fps: doc.scene.fps, sinGuardar: !!doc.dirty,
  } : null;
  let gpu = "";
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl && gl.getExtension("WEBGL_debug_renderer_info");
    gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : (gl ? "webgl sin detalle" : "sin webgl");
  } catch (e) { gpu = "no disponible"; }
  return {
    version: S.version || "", sistema: navigator.userAgent, gpu, escena,
    ultimoComando: (DZ.history && DZ.history.undoStack.at(-1) || {}).label || DZ.ultimoComando || "",
    herramienta: DZ.tool || "select", cuandoUI: new Date().toISOString(),
  };
}
/** Informe pedido a mano desde Ayuda: sirve para adjuntar a un reporte aunque
    la aplicación no se haya caído, y hace visible QUÉ se manda. */
async function dzCrashReportManual() {
  DZ_CRASH_ULTIMO = 0;                       // un pedido explícito nunca se saltea
  const r = await dzCrashReport("informe pedido por la persona", "", "ayuda");
  if (!r || !r.path) return dzNotice("No pude escribir el informe de fallo.", "Informe de fallo");
  const datos = dzCrashDatos();
  return dzNotice("Informe guardado en " + r.name + ". Incluye versión, sistema, GPU (" +
    (datos.gpu || "?") + "), tamaño de la escena y el último comando. No incluye el dibujo, " +
    "la conversación ni rutas completas. Está en " + r.path, "Informe de fallo");
}
async function dzCrashReport(motivo, error, origen) {
  const ahora = Date.now();
  if (ahora - DZ_CRASH_ULTIMO < 4000) return null;   // un fallo en cadena no escribe cien informes
  DZ_CRASH_ULTIMO = ahora;
  if (!api || !api.crash_report) return null;
  const payload = { motivo, error: String(error == null ? "" : error).slice(0, 800),
    origen: origen || "ui", ...dzCrashDatos() };
  try { return await api.crash_report(payload); } catch (e) { return null; }
}
window.addEventListener("error", e =>
  reportErr(`${e.message} @${(e.filename || "").split("/").pop()}:${e.lineno}`));
window.addEventListener("unhandledrejection", e => {
  const reason = e.reason && e.reason.message || e.reason;
  if (reason && reason.includes("No hay workspace abierto")) {
    showNoWorkspace();
  } else {
    reportErr("promesa rechazada: " + reason);
  }
});

/* ── eventos que empuja Python ── */
/* OJO: los módulos (core/, animation/, drawing/, workspace/, ai/) se cargan
   ANTES que app.js y registran sus namespaces en window.LOW. Acá hay que
   FUSIONAR, no asignar: un `window.LOW = {...}` los borraba a todos y dejaba
   LOW.core.HistoryManager en undefined, así que openDesign() explotaba y el
   estudio 2D no abría ni dibujaba. */
Object.assign((window.LOW = window.LOW || {}), {
  onPy(m) {
    try {
      window.LOW.Workbench?.event(m);
      if (m.event === "propose") propose(m.data.code);
      if (m.event === "status") setStatus(m.data);
      if (m.event === "sys") { sysMsg(m.data); persist("system", m.data); }
      if (m.event === "ws") setWs(m.data);
      if (m.event === "wrote") onWrote(m.data.path, m.data.range);
      if (m.event === "think_start") { stopThinking(); setStatus(" Razonando…"); planDone(); S.thinkEl = thinkMsg(); }
      if (m.event === "think_delta" && S.thinkEl) { S.thinkEl.querySelector(".think-body").textContent += m.data; scrollMsgs(); }
      if (m.event === "think_end" && S.thinkEl) {
        S.thinkEl.classList.add("done", "collapsed");
        S.thinkEl.querySelector(".think-toggle").textContent = "mostrar";
        S.thinkEl.querySelector(".think-head").firstChild.textContent = " Pensó unos instantes ";
        S.thinkEl = null;
      }
      if (m.event === "agent_start") { stopThinking(); setStatus("✍ Escribiendo…"); planDone(); S.streamEl = agentMsg("").querySelector(".m-txt"); }
      if (m.event === "agent_delta" && S.streamEl) { S.streamEl.textContent += m.data; scrollMsgs(); }
      if (m.event === "agent_end") { window.LOW.chatFlow?.finalize(S.streamEl); S.streamEl = null; }
      if (m.event === "tool") {
        stopThinking();
        // Mostrar detalles de la herramienta que se está usando
        const toolName = m.data.name;
        const toolRes = m.data.res;
        const fileName = m.data.file || "";
        let toolDesc = "";
        if (toolName === "read_file") toolDesc = ` Leyendo ${fileName}`;
        else if (toolName === "write_file") toolDesc = ` Escribiendo ${fileName}`;
        else if (toolName === "edit_file") toolDesc = ` Editando ${fileName}`;
        else if (toolName === "exec_cmd") toolDesc = " Ejecutando comando";
        else if (toolName === "run_code") toolDesc = " Ejecutando código";
        else if (toolName === "list_files") toolDesc = " Listando archivos";
        else if (toolName === "search_code") toolDesc = " Buscando código";
        else if (toolName === "generate_image") toolDesc = " Generando imagen";
        else if (toolName === "ask_model") toolDesc = " Consultando otro modelo";
        else if (toolName === "web_search") toolDesc = " Buscando en la web";
        else if (toolName === "git") toolDesc = " git";
        else toolDesc = ` ${toolName}`;
        setStatus(toolDesc);
        // indicador persistente (heartbeat) + paso en la tarjeta de actividad
        // (persistente, ya no un mensaje que desaparece a los 3s)
        setWorkingOn(fileName ? `${toolDesc} ${fileName}` : toolDesc);
        toolStep(toolDesc, toolRes);
      }
    } catch (e) { reportErr("onPy(" + m.event + "): " + e.message); }
  },
});

/* ── rasterizar SVG  PNG dataURL (para que el modelo "vea" lo que dibujó) ──
   Lo llama Python por evaluate_js y sondea window.__raster hasta que esté listo.
   Sentinela: "PENDING" mientras carga, "data:..." si salió, "ERR:..." si falló.
   Es async (decodificar la imagen), por eso el patrón de polling. */
window.__raster = "IDLE";
window.rasterizeSVG = function (svg, maxPx) {
  window.__raster = "PENDING";
  try {
    // asegurar width/height (si solo hay viewBox, naturalWidth puede ser 0)
    let s = svg;
    if (!/<svg[^>]*\bwidth=/.test(s)) {
      const vb = /viewBox\s*=\s*["']([\d.\-\s]+)["']/.exec(s);
      if (vb) {
        const p = vb[1].trim().split(/\s+/);
        if (p.length === 4) s = s.replace(/<svg/, `<svg width="${p[2]}" height="${p[3]}"`);
      }
    }
    const blob = new Blob([s], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = function () {
      try {
        const w = img.naturalWidth || 512, h = img.naturalHeight || 512;
        const cap = maxPx || 1024;
        const scale = Math.min(1, cap / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
        const c = document.createElement("canvas"); c.width = cw; c.height = ch;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cw, ch);   // fondo blanco
        ctx.drawImage(img, 0, 0, cw, ch);
        window.__raster = c.toDataURL("image/png");
      } catch (e) { window.__raster = "ERR:" + e.message; }
      URL.revokeObjectURL(url);
    };
    img.onerror = function () { window.__raster = "ERR:no pude cargar el SVG"; URL.revokeObjectURL(url); };
    img.src = url;
  } catch (e) { window.__raster = "ERR:" + e.message; }
};

/* ── redimensionar/recortar imagen a un tamaño exacto (redes sociales) ──
   'cover': escala para llenar w×h y recorta centrado (lo estándar para feeds).
   Mismo patrón async+polling que rasterizeSVG. Convierte el dataURL a Blob
   para no ensuciar (taint) el canvas y poder exportarlo. */
window.__fit = "IDLE";
window.fitImage = function (dataUrl, w, h) {
  window.__fit = "PENDING";
  try {
    const comma = dataUrl.indexOf(",");
    const meta = dataUrl.slice(0, comma), b64 = dataUrl.slice(comma + 1);
    const mime = (meta.match(/data:([^;]+)/) || [])[1] || "image/png";
    const bin = atob(b64), arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([arr], { type: mime }));
    const img = new Image();
    img.onload = function () {
      try {
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h);
        const iw = img.naturalWidth || w, ih = img.naturalHeight || h;
        const scale = Math.max(w / iw, h / ih);          // cover
        const dw = iw * scale, dh = ih * scale;
        ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
        window.__fit = c.toDataURL("image/png");
      } catch (e) { window.__fit = "ERR:" + e.message; }
      URL.revokeObjectURL(url);
    };
    img.onerror = function () { window.__fit = "ERR:no pude cargar la imagen"; URL.revokeObjectURL(url); };
    img.src = url;
  } catch (e) { window.__fit = "ERR:" + e.message; }
};

/* ── menú contextual del chat (copiar) ──
   pywebview apaga el menú nativo del navegador salvo --debug (para no exponer
   "Inspeccionar" a usuarios finales), y con eso también se llevó puesto el
   "Copiar" de toda la vida. Este es chiquito y solo vive dentro de #msgs. */
let ctxMenu = null;
function closeCtxMenu() {
  if (ctxMenu) { ctxMenu.remove(); ctxMenu = null; }
}
function showCtxMenu(e, items) {
  e.preventDefault(); e.stopPropagation(); closeCtxMenu();
  ctxMenu = document.createElement("div");
  ctxMenu.className = "ctx-menu ctx-command-menu";
  ctxMenu.setAttribute("role", "menu");
  for (const entry of items) {
    if (entry === "separator") {
      const sep = document.createElement("div"); sep.className = "ctx-separator"; ctxMenu.appendChild(sep); continue;
    }
    const item = document.createElement("button"); item.className = "ctx-item"; item.type = "button";
    item.disabled = !!entry.disabled; item.setAttribute("role", "menuitem");
    item.innerHTML = `<span class="ctx-symbol" aria-hidden="true">${entry.icon || ""}</span>` +
      `<span class="ctx-label"></span>${entry.shortcut ? `<kbd>${entry.shortcut}</kbd>` : ""}`;
    item.querySelector(".ctx-label").textContent = entry.label;
    item.onclick = () => { closeCtxMenu(); if (!entry.disabled) entry.action?.(); };
    ctxMenu.appendChild(item);
  }
  document.body.appendChild(ctxMenu); ctxMenu.abierto = performance.now();
  const box = ctxMenu.getBoundingClientRect(), gap = 8;
  ctxMenu.style.left = Math.max(gap, Math.min(e.clientX, innerWidth - box.width - gap)) + "px";
  ctxMenu.style.top = Math.max(gap, Math.min(e.clientY, innerHeight - box.height - gap)) + "px";
  const menu = ctxMenu; requestAnimationFrame(() => menu.querySelector("button:not(:disabled)")?.focus({ preventScroll:true }));   // el menu se cierra SOLO (autoscroll del chat, blur, clic) y ctxMenu queda en null antes del cuadro siguiente
  return ctxMenu;
}
document.addEventListener("contextmenu", (e) => {
  if (!e.target.closest("#msgs")) return;
  e.preventDefault();
  const sel = window.getSelection().toString();
  const bubble = e.target.closest(".m-user, .m-txt, .m-sys, .step, .card-b, .think-body");
  const text = sel || (bubble ? bubble.textContent : "");
  if (!text) return;
  showCtxMenu(e, [{ icon:"⧉", label:"Copiar", shortcut:"Ctrl+C",
    action:() => navigator.clipboard.writeText(text).catch(() => {}) }]);
});
document.addEventListener("click", closeCtxMenu);
document.addEventListener("scroll", () => { if (ctxMenu && performance.now() - ctxMenu.abierto > 200) closeCtxMenu(); }, true);   // el aviso de un scroll ANTERIOR al clic llega tarde y cerraba el menú recién abierto
window.addEventListener("blur", closeCtxMenu);

window.addEventListener("pywebviewready", () =>
  init().catch(e => reportErr("init: " + (e.message || e))));

async function init() {
  api = window.pywebview.api;
  cm = CodeMirror($("#cmwrap"), {
    lineNumbers: true, mode: "python", indentUnit: 4, tabSize: 4,
    autoCloseBrackets: true, styleActiveLine: true, scrollbarStyle: "native",
  });
  cm.on("cursorActivity", updateLnCol);
  cm.on("change", () => {
    if (S.loading) return;
    const t = curTab();
    if (t && !t.modified) { t.modified = true; renderTabs(); renderTree(); }
  });

  const st = await api.get_state();
  applyState(st);
  newTab();
  // Doble clic en un .low: Windows abre LOW con el archivo como argumento y el
  // puente lo entrega UNA vez en el estado inicial. Se abre despues de armar la
  // interfaz para que la escena caiga sobre un editor ya listo.
  if (st && st.open_file) {
    dzAbrirAlInicio = st.open_file;
  }
  if (!S.safeMode) await loadChatTabs().catch(() => {});
  // retomar SOLA la última conversación: al reabrir LOW seguís donde quedaste,
  // con el agente recordando el hilo (antes arrancaba con memoria vacía y decía
  // "no tengo contexto de una sesión previa")
  try {
    const last = !S.safeMode && (S.chats || []).find(c => c.n > 0);
    if (last) await resume(last.id);
  } catch (e) { /* sin historial: charla nueva */ }
  bind();
  restorePanelSizes();
  if (dzAbrirAlInicio) {
    const ruta = dzAbrirAlInicio; dzAbrirAlInicio = null;
    dzSceneOpen(ruta).then((ok) => {
      if (ok) dzSetStatus("Abierto desde el archivo: " + ruta);
    }).catch(() => sysMsg(" No pude abrir " + ruta));
  }
  initSplitters(); window.dzPantallaInicial?.();   // el 2D es la primera pantalla; por window: un identificador suelto tiraria init()
  sysMsg((S.safeMode ? "Modo seguro activo: proyecto anterior, disposiciones, atajos y pinceles personalizados no se cargaron. Tus datos siguen guardados.\n" : "") + "LOW v" + (S.version || "?") + " — listo.\n" +
         " API keys ·  proyecto · 🔍 junto al modelo: buscador entre todos los modelos de la API.\n" +
         "barra izquierda: 🖋 Diseño (editor de vectores SVG), 🧊 Artefactos (vista previa en vivo), " +
         " Rutinas,  Herramientas, 🕸 Servidores SSH,  Historial, ▦ Ranking.\n" +
         "El agente sabe git, ssh y scp: pedile «subí esto a github» o «entrá al server X y…».\n" +
         "Aprende solo: /habilidades y /lecciones (global) y /memoria (de este proyecto).\n" +
         "Comandos: /commit /push /git /ssh /compare /ranking /undo /history /resume /run /files /search /preview /habilidades /lecciones /memoria · Zoom Ctrl +/−/0");
  api.log_js("init ok · zoom=" + S.zoom + " · figtree=" +
             document.fonts.check("12px Figtree") + " · jbmono=" +
             document.fonts.check("12px 'JetBrains Mono'"));
  // Ollama: si corre localmente, ofrecer sus modelos en el proveedor 'custom'
  api.ollama_models().then(ms => {
    if (ms && ms.length) {
      S.ollama = ms;
      sysMsg("🤖 Ollama detectado (" + ms.length + " modelos locales, sin límites ni filtros): " +
             "elegí el proveedor «custom» para usarlos — " + ms.slice(0, 4).join(", "));
    }
  }).catch(() => {});
}

function setWs(d) {
  S.ws = d.ws; S.tree = d.tree; S.expanded = new Set();
  $("#projName").textContent = d.ws.split(/[\\/]/).pop().toUpperCase();
  $("#branch").textContent = d.branch ? "⑂ " + d.branch : "";
  renderTree();
  sysMsg(" Workspace: " + d.ws);
  persist("system", " Workspace: " + d.ws);
}

function showNoWorkspace() {
  sysMsg(" No hay workspace abierto. Abre una carpeta de proyecto para comenzar.");
  $("#projName").textContent = "SIN PROYECTO";
  $("#branch").textContent = "";
  S.ws = null;
  S.tree = [];
  renderTree();
}

const SVG_RE = /\.svg$/i;
const IMG_RE = /\.(png|jpe?g|gif|webp|bmp)$/i;
const DOC_RE = /\.(docx|pdf|mp4|webm)$/i;   // se abren con su app (Word, PDF, reproductor)

async function onWrote(path, range) {
  const r = await api.refresh_tree();
  S.tree = r.tree;
  renderTree();
  if (SVG_RE.test(path)) {          // vectores  entorno de diseño interactivo
    await openDesign(path);
    return;
  }
  if (IMG_RE.test(path)) {          // raster  visor + miniatura en el chat
    await openImage(path, true);
    return;
  }
  if (DOC_RE.test(path)) return;    // .docx/.pdf: quedan en el árbol, clic los abre
  await openFile(path, range);   // mostrar lo que editó, resaltando el cambio en vivo
  // si el agente generó una página web, registrarla como artefacto y mostrarla en vivo
  if (/\.html?$/i.test(path)) {
    const a = await api.artifact_content(path);
    if (a && a.content) { addArtifact(a.name, a.content, path); showArtifacts(); }
  }
}

function applyZoom(z, quiet) {
  S.zoom = Math.min(2, Math.max(0.7, Math.round(z * 100) / 100));
  document.documentElement.style.zoom = S.zoom;
  // el zoom escala los px pero no el viewport: compensar la altura del layout
  // para que el pie y la caja del chat sigan entrando en pantalla
  $("#app").style.height = S.zoom === 1 ? "100vh" : `calc(100vh / ${S.zoom})`;
  if (!quiet) {
    api.set_zoom(S.zoom);
    setStatus("Zoom " + Math.round(S.zoom * 100) + "%");
  }
  cm && cm.refresh();
}

/* helper: limpia el sufijo " (media)" del nombre visible del provider */
function providerName(visible) {
  return (visible || "").replace(/ \(media\)$/, "");
}

function applyState(st) {
  S.theme = st.theme; S.ws = st.ws; S.providers = st.providers;
  S.sysPrompt = st.system_prompt || "";
  S.defaultSp = st.default_sp || "";
  S.agentTools = st.tools || [];
  S.routines = st.routines || [];
  S.agent = st.agent || {};
  S.sshHosts = st.ssh_hosts || [];
  if (st.session_id) S.chatId = st.session_id;
  S.version = st.version || ""; S.safeMode = !!st.safe_mode || !!window.LOW?.safeMode?.active; document.body.classList.toggle("low-safe-mode", S.safeMode);
  S.chain = st.chain || [];
  if (st.version) { $("#ver").textContent = "LOW v" + st.version + (S.safeMode ? " · MODO SEGURO" : ""); dzVersionSync?.(st); }
  applyZoom(st.zoom || 1.0, true);
  document.body.classList.toggle("light", st.theme === "light");
  $("#btnTheme").innerHTML = icoUse(st.theme === "dark" ? "i-sun" : "i-moon");
  // mostrar TODOS los providers; los media-only llevan etiqueta "(media)" para distinguirlos
  const allNames = st.providers.map(p => p.media_only ? p.name + " (media)" : p.name);
  const curProv = (st.providers.find(p => p.name === st.provider) || {}).media_only
    ? st.provider + " (media)" : st.provider;
  fillSelect($("#selProv"), allNames, curProv);
  fillSelect($("#selModel"), st.models, st.model);
  fillSelect($("#selLang"), ["auto", ...(st.langs || [])], "auto");
  S.tree = st.tree || [];
  $("#projName").textContent = st.ws ? st.ws.split(/[\\/]/).pop().toUpperCase() : "SIN PROYECTO";
  $("#branch").textContent = st.branch ? "⑂ " + st.branch : "";
  updApis(st);
  updChainBadge();
  renderTree();
}

function updApis(st) {
  const n = st.apis;
  $("#apiTxt").textContent = `${n} clave${n === 1 ? "" : "s"} API guardada${n === 1 ? "" : "s"}`;
  $("#apiDot").classList.toggle("off", !n);
  const p = S.providers.find(x => x.name === providerName($("#selProv").value));
  const ok = p && (p.has_key || p.name === "custom");
  $("#agBadge").textContent = ok ? "activo" : "sin key";
  $("#agBadge").classList.toggle("off", !ok);
  $("#provDot").classList.toggle("off", !ok);
}

function updChainBadge() {
  const chain = S.chain || [];
  if (chain.length <= 1) {
    $("#provDot").title = "Sin failover — solo hay un proveedor con key";
    return;
  }
  const parts = chain.map((c, i) => 
    (i === 0 ? " " : " ") + c.provider + " · " + (c.model || "default"));
  $("#provDot").title = "Cadena de failover:\n" + parts.join("\n");
  // el dot parpadea en naranja si el activo NO es el primero de la cadena (failover ya ocurrió)
  const activeOk = chain.length > 0 && chain[0].provider === providerName($("#selProv").value);
  $("#provDot").classList.toggle("warn", !activeOk && chain.length > 0);
}

function updateChatHeader() {
  // Actualiza el encabezado de quién responde en la UI (barra superior)
  const prov = $("#selProv").value || "";
  const model = $("#selModel").value || "";
  $("#agBadge").textContent = prov && model ? prov + " · " + model : "sin key";
}

function fillSelect(sel, values, cur) {
  sel.innerHTML = "";
  if (!values || !Array.isArray(values)) {
    values = [];
  }
  for (const v of values) {
    const o = document.createElement("option");
    o.value = o.textContent = v;
    sel.appendChild(o);
  }
  if (cur) sel.value = cur;
}

/* ── bindings ── */
function bind() {
  $("#btnTheme").onclick = async () => {
    S.theme = S.theme === "dark" ? "light" : "dark";
    document.body.classList.toggle("light", S.theme === "light");
    $("#btnTheme").innerHTML = icoUse(S.theme === "dark" ? "i-sun" : "i-moon");
    await api.set_theme(S.theme);
  };
  $("#selProv").onchange = async () => {
    const name = providerName($("#selProv").value);
    const st = await api.set_provider(name);
    if (st) {
      fillSelect($("#selModel"), st.models || [], st.model);
      S.providers = st.providers || [];
      S.chain = st.chain || [];
      updApis(st);
      updChainBadge();
      // Reflejar el cambio en el encabezado del chat
      updateChatHeader();
    }
  };
  $("#selModel").onchange = () => {
    api.set_model($("#selModel").value);
    updateChatHeader();
  };
  $("#btnModelSearch").onclick = modalModelSearch;
  $("#abDesign").onclick = designEntry;
  $("#abL3d").onclick = () => ($("#l3dView").hidden ? openL3d() : closeL3d());
  $("#btnKeys").onclick = modalKeys;
  $("#btnCmp").onclick = modalCompare;
  $("#btnWs").onclick = pickWs;
  $("#btnOpen").onclick = openDialog;
  $("#btnSave").onclick = save;
  $("#btnRun").onclick = run;
  $("#btnSend").onclick = () => { if (S.busy) cancelRequest(); else send(); };
  $("#btnAttach").onclick = attachImageDialog;
  $("#imgPreviewClear").onclick = clearAttachedImage;
  $("#inp").addEventListener("paste", onPasteImage);
  $("#btnHist").onclick = history_;
  $("#btnNew").onclick = newChat;
  $("#termTog").onclick = () => {
    const t = $("#term");
    t.classList.toggle("closed");
    $("#splitTerm").hidden = t.classList.contains("closed");
    $("#termTog").innerHTML = icoUse(t.classList.contains("closed") ? "i-chev-r" : "i-chev-d");
  };
  $("#abExplorer").onclick = () => {
    const w = $("#treewrap");
    w.style.display = w.style.display === "none" ? "" : "none";
    $("#splitTree").hidden = w.style.display === "none";
    $("#abExplorer").classList.toggle("active", w.style.display !== "none");
  };
  $("#ctabLeft").onclick = () => { $("#chatTabs").scrollBy({ left: -160, behavior: "smooth" }); setTimeout(updateChatNav, 260); };
  $("#ctabRight").onclick = () => { $("#chatTabs").scrollBy({ left: 160, behavior: "smooth" }); setTimeout(updateChatNav, 260); };
  $("#chatTabs").addEventListener("scroll", updateChatNav);
  window.addEventListener("resize", updateChatNav);
  dzAlinearSuperposicionesWire();
  $("#abSearch").onclick = () => $("#q").focus();
  $("#abGit").onclick = () => {
    const b = $("#branch").textContent;
    sysMsg(b ? "rama: " + b : "⑂ El workspace no es un repo git");
  };
  $("#abAgent").onclick = () => {
    const a = $("#agentPanel");
    a.style.display = a.style.display === "none" ? "" : "none";
    $("#splitAgent").hidden = a.style.display === "none";
    $("#abAgent").classList.toggle("active", a.style.display !== "none");
  };
  $("#abArtifacts").onclick = showArtifacts;
  $("#abSocial").onclick = modalSocial;
  $("#abRoutines").onclick = modalRoutines;
  $("#abTools").onclick = modalTools;
  $("#abServers").onclick = modalServers;
  $("#abHistory").onclick = modalHistory;
  $("#abRanking").onclick = () => { showLeaderboard(); };
  // visor de artefactos
  $("#artClose").onclick = closeArtifacts;
  $("#artReload").onclick = paintArtifact;
  $("#artPrev").onclick = () => galleryNav(-1);
  $("#artNext").onclick = () => galleryNav(1);
  $("#imgSend").onclick = imgEdit;
  $("#imgPromptIn").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); imgEdit(); }
  });
  document.addEventListener("keydown", e => {
    if ($("#artView").hidden || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || ""))) return;
    if (e.key === "ArrowLeft") galleryNav(-1);
    if (e.key === "ArrowRight") galleryNav(1);
  });
  $("#artSel").onchange = () => { S.artIdx = +$("#artSel").value; paintArtifact(); };
  $("#artExt").onclick = async () => {
    const a = (S.artifacts || [])[S.artIdx];
    if (a) await api.preview_html(a.path || "", a.html);
  };
  // entorno de diseño
  dzStudioHierarchyInit();
  $("#dzClose").onclick = closeDesign;
  $("#dzSave").onclick = () => DZ.doc ? dzSceneSave(false) : dzSave();
  // Pointer Events sirven tanto para mouse como para lápiz/tableta. Usar
  // mousedown acá dejaba selección, resize y rotación sin responder al stylus.
  $("#dzCanvas").addEventListener("pointerdown", dzPointerDown);
  $("#dzHandle").addEventListener("pointerdown", dzHandleDown);
  document.querySelectorAll("#dzSelBox .dz-sh").forEach(sh =>
    sh.addEventListener("pointerdown", e =>
      dzBoxHandleDown(e, +sh.dataset.hx, +sh.dataset.hy)));
  document.querySelectorAll("#dzSelBox .dz-corner-widget").forEach(widget => {
    widget.addEventListener("pointerdown", dzCornerDown);
    widget.addEventListener("dblclick", dzCornerExact);
  });
  $("#dzExt").onclick = () => api.preview_html(DZ.path || null, $("#dzCanvas").innerHTML);   // sin .svg, el puente usa un temporal. OJO: preview_html ESCRIBE en la ruta que recibe, asi que pasarle la del .low le encajaria el HTML encima y se perderia el documento.
  $("#dzZoomIn").onclick = () => dzZoom(0.15);
  $("#dzZoomOut").onclick = () => dzZoom(-0.15);
  $("#dzZoomFit").onclick = dzFitView;
  $("#dzDoc").onclick = dzDocModal;
  $("#dzRotL").onclick = () => dzRotView(-15);
$("#dzRotR").onclick = () => dzRotView(15);
$("#dzRotLbl").ondblclick = () => { DZ.viewRot = 0; dzApplyZoom(); };
$("#dzDiscBtn").onclick = () => dzDiscToggle();
  $("#dzMirror").onclick = dzMirrorToggle;
  $("#tlMove").onclick = dzMoveTween;
  $("#tlRec").onclick = dzRecToggle;
  $("#tlPuppet").onclick = dzPuppetToggle;
  $("#tlWalk").onclick = dzWalkCycleModal;
  // scrub del X-sheet: arrastrá sobre los cuadros para hojearlos (flipping)
  $("#tlFrames").addEventListener("pointerdown", (e) => {
    if (!DZ.anim && !DZ.doc) return;   // en un .low DZ.anim puede no existir: el scrub quedaba muerto
    const pointerId = e.pointerId;
    let busy = false;
    const go = async (x, y) => {
      const chip = document.elementFromPoint(x, y);
      const c = chip && chip.closest && chip.closest(".tl-frame");
      if (!c || busy || (!DZ.anim && !DZ.doc)) return;
      const idx = [...$("#tlFrames").children].indexOf(c);
      if (idx >= 0 && idx !== (DZ.doc ? DZ.doc.frame - 1 : DZ.anim.idx)) { busy = true; try { await dzGoFrame(idx); } finally { busy = false; } }
    };
    const mm = (ev) => { if (ev.pointerId === pointerId) go(ev.clientX, ev.clientY); };
    const mu = (ev) => {
      if (ev.pointerId !== pointerId) return;
      document.removeEventListener("pointermove", mm);
      document.removeEventListener("pointerup", mu);
      document.removeEventListener("pointercancel", mu);
    };
    document.addEventListener("pointermove", mm);
    document.addEventListener("pointerup", mu);
    document.addEventListener("pointercancel", mu);
  });
  // herramientas de dibujo (lápiz/pincel/pluma) — pointer events para presión
  document.querySelectorAll(".dz-toolbtn").forEach(b =>
    b.onclick = () => dzSetTool(b.dataset.tool));
  // panel de estilo: color de relleno/trazo, grosor, opacidad, paleta
  $("#dzPFill").oninput = e => { DZ.fillColor = e.target.value; dzStyleApply("fill", e.target.value); };
  $("#dzPStroke").oninput = e => { DZ.drawColor = e.target.value; dzStyleApply("stroke", e.target.value); };
  $("#dzSwapPaint").onclick = dzSwapPaint;
  $("#dzFillNone").onclick = () => dzStyleApply("fill", "none") || dzSetStatus("∅ Seleccioná un elemento para sacarle el relleno");
  $("#dzStrokeNone").onclick = () => dzStyleApply("stroke", "none") || dzSetStatus("∅ Seleccioná un elemento para sacarle el trazo");
  $("#dzDrawW").oninput = e => { DZ.drawW = +e.target.value || 6; dzStyleApply("stroke-width", DZ.drawW); };
  $("#dzOpacity").oninput = e => {
    $("#dzOpacityLbl").textContent = e.target.value + "%";
    DZ.drawOpacity = Math.max(.05, +e.target.value / 100);
    dzStyleApply("opacity", (+e.target.value / 100).toFixed(2));
  };
  DZ.fillColor = $("#dzPFill").value; DZ.drawColor = $("#dzPStroke").value; DZ.drawOpacity = 1;
  dzPaletteRender();
  // preferencias del estudio: atajos configurables + suavizado persistente
  dzKeysLoad();
  DZ.smooth = +(dzPrefsStorage().getItem("low.dzsmooth") || 40);
  $("#dzSmooth").value = DZ.smooth; $("#dzSmoothLbl").textContent = DZ.smooth;
  $("#dzSmooth").oninput = e => {
    DZ.smooth = +e.target.value;
    $("#dzSmoothLbl").textContent = e.target.value;
    try { dzPrefsStorage().setItem("low.dzsmooth", String(DZ.smooth)); } catch (err) { /* */ }
  };
  // gamma de presión (OpenToonz V_BrushPressureSensitivity): <1 más sensible al inicio
  DZ.pressureGamma = +(dzPrefsStorage().getItem("low.dzgamma") || 0.85);
  DZ.pressureMin = +(dzPrefsStorage().getItem("low.dzpressuremin") || 0);
  DZ.pressureMax = +(dzPrefsStorage().getItem("low.dzpressuremax") || 1);
  $("#dzPrefs").onclick = () => dzPrefsModal();   // por nombre: atajos.js e i18n/idioma.js la envuelven después
  $("#dzRotate").addEventListener("pointerdown", dzRotateDown);
  $("#dzGroup").onclick = (e) => dzGroupSel(e.shiftKey);
  $("#dzImg").onclick = dzImportImage;
  $("#dzColor").onclick = dzColorize;
  $("#dzBg").onclick = dzGenBg;
  $("#dzVec").onclick = dzVectorize;
  $("#dzCanvas").addEventListener("pointerdown", dzDrawDown);
  $("#dzCanvas").addEventListener("pointermove", dzDrawMove);
  $("#dzCanvas").addEventListener("pointerup", dzDrawUp);
  $("#dzCanvas").addEventListener("pointermove", dzToolCursorMove);
  $("#dzCanvas").addEventListener("pointerenter", dzToolCursorMove);
  $("#dzCanvas").addEventListener("pointerleave", dzToolCursorHide);
  // pointerrawupdate: eventos de alta frecuencia no coalescidos (como WinTab en OpenToonz).
  // Chrome 77+, Edge 79+. Si no existe, simplemente no se registra.
  try { $("#dzCanvas").addEventListener("pointerrawupdate", dzDrawRaw); } catch (e) { /* no soportado */ }
  // el lápiz saliendo de rango / pointer cancelado no debe dejar el trazo colgado
  $("#dzCanvas").addEventListener("pointercancel", dzDrawUp);

  $("#dzCanvas").addEventListener("dblclick", (e) => {
    if (PEN) { dzPenFinish(false); return; }
    // flecha negra: doble clic ENTRA al grupo (selección profunda, como Animate)
    const t = e.target;
    if ((DZ.tool || "select") === "select" && t && t !== $("#dzCanvas")
        && t.tagName && t.tagName.toLowerCase() !== "svg"
        && !(t.closest && t.closest("[data-locked]"))) {
      dzSelect(t);
      dzSetStatus("⤵ pieza dentro del grupo — la flecha blanca (D) siempre selecciona así");
    }
  });
  // zoom con la rueda del mouse (Alt+scroll = zoom hacia el cursor, pro).
  // Sin Alt la rueda no hace nada raro: dejamos el gesto para el zoom explícito.
  $("#dzCanvas").addEventListener("wheel", (e) => {
    const policy = DZModeMachine?.wheelPolicy({ altKey: e.altKey })
      || (e.altKey ? "zoom" : (DZ.rigMode ? "block" : "scroll"));
    // La máquina de modos garantiza que una rueda común jamás atraviese el
    // overlay de rig ni se convierta accidentalmente en transformación.
    if (policy === "block") { e.preventDefault(); return; }
    if (policy !== "zoom") return;
    e.preventDefault();
    dzZoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY);
  }, { passive: false });
  // regla: clic derecho fija punto de fuga  prevenir menú contextual
  $("#dzCanvas").addEventListener("contextmenu", (e) => {
    if (DZ.tool === "ruler") { e.preventDefault(); return; }
    const svg = $("#dzCanvas").querySelector(":scope > svg");
    if (!svg) return;
    const hit = document.elementsFromPoint(e.clientX, e.clientY).find(el =>
      el !== svg && svg.contains(el) && el.tagName &&
      !DZ_SKIP_TAGS.includes(el.tagName.toLowerCase()) && !el.closest?.("g.dz-onion"));
    if (hit && !hit.closest?.("[data-locked]")) dzSelect(hit);
    const selected = !!DZ.sel;
    const isGroup = selected && DZ.sel.tagName?.toLowerCase() === "g";
    showCtxMenu(e, [
      { icon:"↶", label:"Deshacer", shortcut:"Ctrl+Z", action:dzUndo },
      { icon:"↷", label:"Rehacer", shortcut:"Ctrl+Y", action:dzRedo },
      "separator",
      { icon:"⧉", label:"Duplicar", shortcut:"Ctrl+D", disabled:!selected, action:dzDuplicate },
      { icon:isGroup ? "⌁" : "▣", label:isGroup ? "Desagrupar" : "Agrupar selección", shortcut:isGroup ? "Ctrl+Shift+G" : "Ctrl+G",
        disabled:!selected, action:() => dzGroupSel(isGroup) },
      { icon:"↑", label:"Traer al frente", disabled:!selected, action:() => dzMenuAction("alfrente") },
      { icon:"↓", label:"Enviar atrás", disabled:!selected, action:() => dzMenuAction("atras") },
      { icon:"╱", label:"Mover a Línea", disabled:!selected, action:() => dzArtMoveSelection("line") },
      { icon:"●", label:"Mover a Color", disabled:!selected, action:() => dzArtMoveSelection("colour") },
      { icon:"◇", label:"Renombrar…", disabled:!selected, action:() => dzMenuAction("renombrar") },
      { icon:"▣", label:"Bloquear", disabled:!selected, action:() => dzMenuAction("bloquear") },
      "separator",
      { icon:"▤", label:"Copiar cuadro", shortcut:"Ctrl+C", disabled:!DZ.doc, action:dzCuadroCopiar },
      { icon:"▥", label:"Pegar como cuadro nuevo", shortcut:"Ctrl+V", disabled:!DZ.doc || !DZ.clipCuadro, action:dzCuadroPegar },
      { icon:"＋", label:"Cuadro vacío", disabled:!DZ.doc, action:() => dzFrameInsert(true) },
      "separator",
      { icon:"⌫", label:"Eliminar", shortcut:"Supr", disabled:!selected, action:dzDeleteSelected }
    ]);
  });
  // animación
  $("#dzAnim").onclick = dzAnimToggle;
  $("#tlPlay").onclick = dzPlayToggle;
  $("#tlLoop").onclick = () => {
    if (!DZ.anim && !DZ.playback) return;
    const loop = DZ.playback ? !DZ.playback.loop : !(DZ.anim.loop !== false);
    if (DZ.anim) DZ.anim.loop = loop;
    if (DZ.playback) DZ.playback.setLoop(loop);
    $("#tlLoop").classList.toggle("active", loop);
    dzSetStatus(loop ? " Loop activado" : " Reproducción única (sin loop)");
  };
  $("#tlFps").onchange = (e) => { if (DZ.playback) DZ.playback.setFps(+e.target.value); };
  const syncPlayRange = () => {
    if (DZ.playback) DZ.playback.setRange(+$("#tlIn").value || 1, +$("#tlOut").value || 0);
    // y que la regla lo muestre: los casilleros y las manijas son la misma cosa
    const sc = DZ.doc && DZ.doc.scene;
    if (sc) {
      sc.range.in = Math.max(1, +$("#tlIn").value || 1);
      sc.range.out = Math.max(0, +$("#tlOut").value || 0);
      DZ.doc.touch(); DZ.doc.emit("frame");
      if (typeof dzTlGridRender === "function") dzTlGridRender();
    }
  };
  $("#tlIn").onchange = syncPlayRange;
  $("#tlOut").onchange = syncPlayRange;
  // modo dibujo (zen): pantalla limpia, solo lienzo + herramientas
  $("#dzZen").onclick = dzZenToggle;
  $("#tlAdd").onclick = dzFrameAdd;
  $("#tlBlank").onclick = () => dzFrameInsert(true);
  $("#tlFirst").onclick = () => dzNavegar("first");   // un solo camino para teclas, botones y la ventana separada (animation/navegar-cuadros.js)
  $("#tlPrev").onclick = () => dzNavegar("prev");
  $("#tlNext").onclick = () => dzNavegar("next");
  $("#tlLast").onclick = () => dzNavegar("last");
  $("#tlDel").onclick = dzDeleteFrameSelection;
  $("#tlOnion").onclick = () => {
    if (!DZ.anim) return;
    DZ.anim.onion = !!$("#dzOnionPanel")?.hidden;   // manda lo que SE VE: la marca podía decir «abierto» con el panel oculto y el primer clic no hacía nada
    $("#tlOnion").classList.toggle("active", DZ.anim.onion);
    dzOnionPanelSet(DZ.anim.onion);
    dzOnionUpdate();
  };
  dzOnion2Wire();     // panel de papel cebolla (sobre el modelo de dibujos)
  $("#dzOpClose").onclick = () => dzOnionPanelSet(false);
  // chrome de estudio: menubar, splitter, opciones de herramienta, statusbar
  dzMenubarWire();
  dzSplitWire();
  dzToolOptsRender();
  dzSbTool();
  $("#dzCanvas").addEventListener("pointermove", (e) => {
    // coordenadas del cursor en unidades del documento (statusbar)
    if (DZ.sbTick) return;
    DZ.sbTick = true;
    requestAnimationFrame(() => {
      DZ.sbTick = false;
      const sb = $("#sbPos");
      if (!sb || !$("#dzCanvas").querySelector(":scope > svg")) return;
      try {
        const p = dzToUser(e.clientX, e.clientY);
        sb.textContent = Math.round(p.x) + ", " + Math.round(p.y);
      } catch (err) { /* sin svg todavía */ }
    });
  });
  // X-sheet: vista principal de animación (tiempo vertical estilo OpenToonz)
  $("#tlXs").onclick = dzXsToggle;
  $("#tlLayers").onclick = dzTlGridToggle;
  const tlGrid = $("#dzTlGrid"), tlResize = $("#dzTlgResize");
  const timelineLimits = () => ({
    min: window.innerHeight <= 820 ? 64 : 72,
    max: window.innerHeight <= 820 ? window.innerHeight * .30 : window.innerHeight * .42
  });
  const defaultTlHeight = Math.round(Math.min(180, window.innerHeight * .18));
  const savedTlHeight = +(dzPrefsStorage().getItem("low.timeline.height") || defaultTlHeight);
  const syncTimelineSeparator = () => {
    if (!tlGrid || !tlResize) return;
    const limits = timelineLimits();
    tlResize.setAttribute("aria-valuemin", String(Math.round(limits.min)));
    tlResize.setAttribute("aria-valuemax", String(Math.round(limits.max)));
    tlResize.setAttribute("aria-valuenow", String(Math.round(tlGrid.getBoundingClientRect().height)));
  };
  if (tlGrid) {
    const limits = timelineLimits();
    tlGrid.style.height = Math.max(limits.min, Math.min(limits.max, savedTlHeight)) + "px";
    requestAnimationFrame(syncTimelineSeparator);
  }
  if (tlResize) tlResize.addEventListener("pointerdown", (e) => {
    e.preventDefault(); e.stopPropagation();
    const pointerId = e.pointerId, startY = e.clientY;
    const startHeight = tlGrid.getBoundingClientRect().height;
    const move = (ev) => {
      if (ev.pointerId !== pointerId) return;
      const limits = timelineLimits();
      const height = Math.max(limits.min, Math.min(limits.max, startHeight + startY - ev.clientY));
      tlGrid.style.height = height + "px";
      syncTimelineSeparator();
    };
    const up = (ev) => {
      if (ev.pointerId !== pointerId) return;
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      try { dzPrefsStorage().setItem("low.timeline.height", String(Math.round(tlGrid.getBoundingClientRect().height))); } catch (err) { /* */ }
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });
  if (tlResize) tlResize.addEventListener("dblclick", () => {
    const limits = timelineLimits();
    const current = tlGrid.getBoundingClientRect().height;
    const previous = +(tlGrid.dataset.expandedHeight || defaultTlHeight);
    if (current > limits.min + 8) {
      tlGrid.dataset.expandedHeight = String(Math.round(current));
      tlGrid.style.height = limits.min + "px";
    } else {
      tlGrid.style.height = Math.max(limits.min, Math.min(limits.max, previous)) + "px";
    }
    syncTimelineSeparator();
    try { dzPrefsStorage().setItem("low.timeline.height", String(Math.round(tlGrid.getBoundingClientRect().height))); } catch (err) { /* */ }
  });
  if (tlResize) tlResize.addEventListener("keydown", (e) => {
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const limits = timelineLimits(), current = tlGrid.getBoundingClientRect().height;
    const next = e.key === "Home" ? limits.min : e.key === "End" ? limits.max
      : current + (e.key === "ArrowUp" ? 12 : -12);
    tlGrid.style.height = Math.max(limits.min, Math.min(limits.max, next)) + "px";
    syncTimelineSeparator();
    try { dzPrefsStorage().setItem("low.timeline.height", String(Math.round(tlGrid.getBoundingClientRect().height))); } catch (err) { /* */ }
  });
  $("#dzXsClose").onclick = () => dzAnimSetView("timeline");
  $("#dzXsHead").addEventListener("mousedown", (e) => {
    if (window.LOW_PANEL_DOCKING) return;
    if ($("#dzXsheet").classList.contains("docked") || $("#dzCanvas").classList.contains("xsheet-open")) return;
    if (e.target.id === "dzXsClose") return;
    e.preventDefault();
    const pnl = $("#dzXsheet");
    const r = pnl.getBoundingClientRect(), host = $("#designView").getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => {
      pnl.style.left = Math.max(0, ev.clientX - host.left - dx) + "px";
      pnl.style.top = Math.max(0, ev.clientY - host.top - dy) + "px";
      pnl.style.right = "auto";
    };
    const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); };
    document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
  });
  // 🎭 diorama: toggle, cerrar y arrastre del panel
  $("#dzZBtn").onclick = dzZPanelToggle;
  const zAutoKey = $("#dzZAutoKey"), zExact = $("#dzZExact");
  DZ.compositionAutoKey = localStorage.getItem("low.composition.autokey") === "1";
  if (zAutoKey) {
    zAutoKey.checked = DZ.compositionAutoKey;
    zAutoKey.onchange = () => {
      DZ.compositionAutoKey = zAutoKey.checked;
      localStorage.setItem("low.composition.autokey", DZ.compositionAutoKey ? "1" : "0");
      dzSetStatus(DZ.compositionAutoKey ? "Auto-key de profundidad activo" : "Auto-key de profundidad desactivado");
    };
  }
  if (zExact) zExact.onchange = () => dzCompositionSetExactZ(zExact.value);
  // "Espacio 3D" (dz3d*, ~1100 líneas más abajo) quedó retirado del toolbar:
  // el dibujo/orbit 3D real ahora vive en LOW Estudio (ui/estudio3d/). El
  // código dz3d* sigue en este archivo sin usar — no borrado por si hace
  // falta rescatar algo (matrices de plano orientado, anchor snapping).
  $("#dzRulersBtn").onclick = dzRulersToggle;
  $("#dzGridBtn").onclick = dzGridToggle;
  $("#dzGuidesBtn").onclick = dzGuidesToggle;
  // panel de capas estilo Photoshop (fusión + acciones)
  $("#dzLayNew").onclick = dzLayerNew;
  $("#dzLayDup").onclick = () => { if (DZ.sel) dzDuplicate(); };
  $("#dzLayGroup").onclick = e => dzGroupSel(e.shiftKey);
  $("#dzLayMerge").onclick = dzLayerMergeDown;
  $("#dzLayUp").onclick = () => dzLayerMove(1);
  $("#dzLayDown").onclick = () => dzLayerMove(-1);
  $("#dzLayDel").onclick = () => {
    const layer = DZ.activeLayer?.isConnected && DZ.activeLayer.hasAttribute?.("data-low-layer")
      ? DZ.activeLayer : DZ.sel;
    if (!layer || layer.hasAttribute?.("data-low-art")) return dzSetStatus("Los planos Línea y Color no se pueden borrar");
    dzSelect(layer); dzDeleteSelected(); DZ.activeLayer = null;
  };
  $("#dzBlend").onchange = e => dzLayerBlend(e.target.value);
  $("#dzLayOpacity").oninput = e => dzLayerOpacity(e.target.value, false);
  $("#dzLayOpacity").onchange = e => dzLayerOpacity(e.target.value, true);
  const fnBtn = $("#tlFnOpen");
  if (fnBtn) fnBtn.onclick = () => { dzFnToggle(); fnBtn.classList.toggle("active", !$("#dzFnEditor").hidden); };
  dzCompositorWire();
  $("#dzRlTop").addEventListener("pointerdown", e => dzRulerPull(e, "h"));
  $("#dzRlBottom").addEventListener("pointerdown", e => dzRulerPull(e, "h"));
  $("#dzRlLeft").addEventListener("pointerdown", e => dzRulerPull(e, "v"));
  $("#dzRlRight").addEventListener("pointerdown", e => dzRulerPull(e, "v"));
  $("#dzZpClose").onclick = () => { $("#dzZPanel").hidden = true; $("#dzZBtn").classList.remove("active"); };
  $("#dzZpHead").addEventListener("mousedown", (e) => {
    if (e.target.id === "dzZpClose") return;
    e.preventDefault();
    const pnl = $("#dzZPanel");
    const r = pnl.getBoundingClientRect(), host = $("#designView").getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => {
      pnl.style.left = Math.max(0, ev.clientX - host.left - dx) + "px";
      pnl.style.top = Math.max(0, ev.clientY - host.top - dy) + "px";
      pnl.style.right = "auto";
    };
    const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); };
    document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
  });
  $("#dzOpHead").addEventListener("mousedown", (e) => {
    if (window.LOW_PANEL_DOCKING) return;
    if ($("#dzOnionPanel").closest("#dzAnimationDock")) return;
    if (e.target.id === "dzOpClose") return;
    e.preventDefault();
    const pnl = $("#dzOnionPanel");
    const r = pnl.getBoundingClientRect(), host = $("#designView").getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => {
      pnl.style.left = Math.max(0, ev.clientX - host.left - dx) + "px";
      pnl.style.top = Math.max(0, ev.clientY - host.top - dy) + "px";
      pnl.style.right = "auto";
    };
    const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); };
    document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
  });
  // ── panel de rig ──
  $("#dzRigBtn").onclick = dzRigToggle;
  $("#tlRigOpen").onclick = dzRigOpen;
  $("#dzRigClose").onclick = dzRigToggle;
  $("#dzRigHead").addEventListener("mousedown", (e) => {
    if (window.LOW_PANEL_DOCKING || $("#dzRigPanel").closest("#dzAnimationDock")) return;
    if (e.target.id === "dzRigClose") return;
    e.preventDefault();
    const pnl = $("#dzRigPanel");
    const r = pnl.getBoundingClientRect(), host = $("#designView").getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => {
      pnl.style.left = Math.max(0, ev.clientX - host.left - dx) + "px";
      pnl.style.top = Math.max(0, ev.clientY - host.top - dy) + "px";
      pnl.style.right = "auto";
    };
    const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); };
    document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
  });
  $("#rigLipGen") && ($("#rigLipGen").onclick = () => dzLipGenerar());
  $("#rigLipClear") && ($("#rigLipClear").onclick = () => dzLipBorrar());
  ["Umbral", "Sosten"].forEach((k) => {
    const input = $("#rigLip" + k), out = $("#rigLip" + k + "Val");
    if (input && out) input.oninput = () => {
      out.textContent = k === "Umbral" ? (input.value / 100).toFixed(2) : input.value + " cuadros";
    };
  });
  $("#rigDialNew") && ($("#rigDialNew").onclick = () => dzDialNuevo());
  $("#rigDialRemove") && ($("#rigDialRemove").onclick = () => dzDialQuitar());
  $("#rigSmartNew") && ($("#rigSmartNew").onclick = () => dzSmartNueva());
  $("#rigSmartRecord") && ($("#rigSmartRecord").onclick = () => dzSmartGrabar());
  $("#rigSmartRemove") && ($("#rigSmartRemove").onclick = () => dzSmartQuitar());
  $("#rigSmartList") && ($("#rigSmartList").onchange = () => dzSmartPanelSync());
  ["rigSmartMin", "rigSmartMax"].forEach((k) => {
    const el = $("#" + k); if (el) el.onchange = () => dzSmartRango();
  });
  $("#rigMeshCreate") && ($("#rigMeshCreate").onclick = () => dzMeshCrear());
  $("#rigMeshAuto") && ($("#rigMeshAuto").onclick = () => dzMeshAuto());
  $("#rigMeshPaint") && ($("#rigMeshPaint").onclick = () => dzMeshPaintToggle());
  $("#rigMeshRemove") && ($("#rigMeshRemove").onclick = () => dzMeshQuitar());
  ["Force", "Radius"].forEach((k) => {
    const input = $("#rigMesh" + k), out = $("#rigMesh" + k + "Val");
    if (input && out) input.oninput = () => { out.textContent = input.value + (k === "Force" ? "%" : " px"); };
  });
  $("#rigModeBuild").onclick = () => dzRigSetMode("build");
  $("#rigModeTest").onclick = dzRigEnterTest;
  $("#rigModeFk").onclick = () => dzRigSetMode("fk");
  $("#rigModeIk").onclick = () => dzRigSetMode("ik");
  $("#rigModeAnim").onclick = () => dzRigSetMode(DZ.rigSubmode === "ik" ? "ik" : "fk");
  $("#rigToolSelect").onclick = () => dzRigSetTool("select");
  $("#rigToolPose").onclick = () => dzRigSetTool("pose");
  $("#rigToolCreate").onclick = () => dzRigSetTool("create");
  $("#rigToolEdit").onclick = () => dzRigSetTool("edit");
  $("#rigToolDraw").onclick = () => dzRigSetTool("draw");
  $("#rigToolCut").onclick = () => dzRigSetTool("cut");
  $("#rigToolPivot").onclick = () => dzRigSetTool("pivot");
  $("#rigAutoKey").onchange = e => {
    DZ.rigAutoKey = !!e.target.checked;
    dzSetStatus(DZ.rigAutoKey
      ? "Auto-clave activada — al soltar se clava la pose"
      : "Auto-clave desactivada — posá libre y confirmá con Enter (Esc descarta)");
  };
  $("#rigId").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault(); dzRigRegisterSelected();
  });
  $("#rigAuto").onclick = dzRigPrepareDrawing;
  $("#rigRepartir").onclick = dzRigRepartirDibujo;
  // onclick entrega un MouseEvent. Pasarlo directo hacía que la biblioteca
  // buscara una plantilla cuyo nombre era "[object MouseEvent]".
  $("#rigLibraryAdd").onclick = () => dzRigLibraryAdd();
  $("#rigImportCharacter").onclick = () => dzRigImportCharacter();
  $("#rigCharacterSave").onclick = dzCharacterSave;
  $("#rigCharacterLoad").onclick = dzCharacterLoad;
  $("#rigCharacterDelete").onclick = dzCharacterDelete;
  $("#rigClearAll").onclick = dzRigClearAll;
  dzCharacterLibraryRender();
  $("#rigAdd").onclick = dzRigRegisterSelected;
  $("#rigRemove").onclick = dzRigRemoveSelected;
  $("#rigPivotTool").onclick = () => dzRigSetTool("pivot");
  $("#rigPin").onclick = dzRigTogglePin;
  $("#rigBind").onclick = dzRigBindSelection;
  $("#rigUnbind").onclick = dzRigUnbindSelection;
  // En HTML un input numérico cambia su valor con la rueda aunque el usuario
  // sólo intente recorrer el panel. En el rig eso escribía X/Y/rotación y
  // movía al personaje. La rueda ahora desplaza el panel sin editar valores.
  $("#dzRigPanel").addEventListener("wheel", e => {
    if (!e.target.closest?.('input[type="number"]')) return;
    e.preventDefault(); e.stopPropagation();
    const panel = $("#dzRigPanel");
    panel.scrollTop += e.deltaY;
    panel.scrollLeft += e.deltaX;
  }, { passive: false, capture: true });
  ["rigX", "rigY", "rigR", "rigSX", "rigSY"].forEach(id => {
    $("#" + id).addEventListener("input", () => {
      if (!dzRigSelectedNode()) return dzSetStatus("Esta capa todavía no es una pieza · usá Preparar dibujo o Añadir");
      const k = dzRigReadPanel();
      dzRigApplyLive(dzRigCur(), { [dzRigSelectedNode().id]: k });
    });
    $("#" + id).addEventListener("change", () => {
      if (!dzRigSelectedNode()) return dzSetStatus("Esta capa todavía no es una pieza · usá Preparar dibujo o Añadir");
      dzRigSetKey(dzRigSelectedNode().id, dzRigCur(), dzRigReadPanel());   // auto-clave AE-style
      dzSetStatus(" clave en el cuadro " + dzRigCur());
    });
  });
  ["rigMin", "rigMax"].forEach(id => $("#" + id).addEventListener("change", () => {
    const node = dzRigSelectedNode(); if (!DZ.doc || !node) return;
    DZ.doc.setRigLimits(node.id, +$("#rigMin").value, +$("#rigMax").value);
    dzRigPanelSync(); dzRigOverlayRender();
  }));
  // "Sin topes": libera el giro de TODOS los huesos del personaje actual (360°).
  $("#rigNoTope")?.addEventListener("click", () => {
    if (!DZ.doc) return;
    const nodes = Object.values(DZ.doc.scene.rig?.nodes || {});
    nodes.forEach(n => DZ.doc.setRigLimits(n.id, -180, 180));
    dzRigPanelSync(); dzRigOverlayRender();
  });
  $("#rigKey").onclick = () => {
    if (!dzRigSelectedNode()) return dzSetStatus("Seleccioná una pieza registrada o usá Preparar dibujo");
    dzRigSetKey(dzRigSelectedNode().id, dzRigCur(), dzRigReadPanel());
    dzSetStatus(" pose clavada en el cuadro " + dzRigCur());
  };
  $("#rigKeyAll").onclick = dzRigKeyAll;
  $("#rigDel").onclick = () => {
    const node = dzRigSelectedNode(); if (node) dzRigDelKey(node.id, dzRigCur());
  };
  $("#rigReset").onclick = dzRigResetPose;
  $("#rigParent").onchange = e => {
    const node = dzRigSelectedNode(); if (!DZ.doc || !node) return;
    if (!DZ.doc.setRigParent(node.id, e.target.value || null)) dzSetStatus(" No se puede crear un ciclo en la jerarquía");
    else { dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender(); }
  };
  $("#rigIkCreate").onclick = dzRigCreateIK;
  $("#rigIkDelete").onclick = dzRigDeleteIK;
  $("#rigIkFlip").onclick = dzRigFlipIK;
  $("#rigIkMatch").onclick = dzRigMatchIK;
  $("#rigIkToFk").onclick = dzRigMatchFK;
  $("#rigIkPin").onclick = dzRigTogglePin;
  $("#rigConstraint").onchange = e => { DZ.rigConstraintId = e.target.value || null; dzRigPanelSync(); dzRigOverlayRender(); };
  document.querySelectorAll(".rig2-ease button").forEach(b => b.onclick = () => dzRigEasePreset(b.dataset.ease));
  $("#dzAnchoFijo").onclick = dzAnchoFijoToggle;
  $("#rigArco").onclick = dzRigArcoToggle;
  $("#rigVolumen").onclick = dzPrincipioVolumen;
  $("#rigDesfasar").onclick = () => dzPrincipioDesfase(+$("#rigDesfase").value || 2);
  $("#rigExagerar").onclick = () => dzPrincipioExagerar(+$("#rigExagFactor").value || 1.25);
  $("#rigBlocking").onclick = () => dzPrincipioBlocking(true);
  $("#rigBlockingOff").onclick = () => dzPrincipioBlocking(false);
  $("#rigDefAdd").onclick = dzRigDoblarCrear;
  $("#rigDefDel").onclick = dzRigDoblarQuitar;
  $("#rigDefClear").onclick = dzRigDoblarLimpiar;
  $("#rigVarAdd").onclick = dzRigVarAdd;
  $("#rigVarDel").onclick = dzRigVarDel;
  $("#rigVarClear").onclick = dzRigVarClear;
  $("#perfRec").onclick = dzPerfRec;
  $("#perfPlay").onclick = dzPerfPlay;
  $("#perfSmooth").onclick = dzPerfSmooth;
  $("#perfBake").onclick = dzPerfBake;
  let dzShapeKind = "rect";
  const dzShapeMenu = $("#dzShapeMenu"), dzShapeMainIcon = $("#dzShapeMainIcon");
  const dzShapeMenuAbrir = (boton) => {
    const r=boton.getBoundingClientRect();
    dzShapeMenu.style.left=(r.right+6)+"px";
    dzShapeMenu.style.top=Math.max(6,Math.min(innerHeight-82,r.top-5))+"px";
    dzShapeMenu.hidden=false;
  };
  // El clic ARMA la herramienta con la forma en uso: es lo que uno espera de un
  // botón de herramienta, y lo que hace falta para después arrastrar en la mesa.
  // El menú se abre con la flecha o manteniendo pulsado, como dice el tooltip.
  $("#dzShapeMain").onclick = (e) => {
    if (e.target.closest(".dz-shape-caret")) return dzShapeMenuAbrir(e.currentTarget);
    dzShapeMenu.hidden=true; dzFormaElegir(dzFormaKind());
  };
  $("#dzShapeMain").onpointerdown = (e) => {
    const boton=e.currentTarget;
    clearTimeout(DZ._shapeHold);
    DZ._shapeHold=setTimeout(()=>dzShapeMenuAbrir(boton), 320);
  };
  ["pointerup","pointerleave","pointercancel"].forEach(ev=>
    $("#dzShapeMain").addEventListener(ev, ()=>clearTimeout(DZ._shapeHold)));
  [["dzAddRect","rect"],["dzAddCircle","circle"],["dzAddEllipse","ellipse"],
   ["dzAddPoly","poly"],["dzAddStar","star"]].forEach(([id,kind])=>{
    $("#"+id).onclick=()=>{ dzShapeKind=kind; dzFormaElegir(kind); };
  });
  document.addEventListener("pointerdown", e=>{
    if(!$("#dzShapePicker")?.contains(e.target)) dzShapeMenu.hidden=true;
  });
  $("#dzAddText").onclick = () => dzAddShape("text");
  $("#dzAddLine").onclick = () => dzFormaElegir("line");
  $("#tlIns").onclick = (e) => dzFrameInsert(e.shiftKey);
  $("#tlTween").onclick = dzTweenModal;
  const bArco = $("#tlArco");
  if (bArco) bArco.onclick = (e) => (e.shiftKey ? dzArcoFijar() : dzArcoToggle());
  $("#tlExport").onclick = dzExportModal;
  $("#tlKey").onclick = () => dzKeyToggle();   // por nombre: animation/clave-de-dibujo.js la envuelve para el .low
  $("#tlAI").onclick = () => dzAIKeyModal();   // por nombre: animation/clave-de-dibujo.js la envuelve para el .low
  $("#tlCamKey").onclick = dzCamKeyToggle;
  // cámara: botón de la barra lateral + tiradores del encuadre
  $("#dzCamBtn").onclick = dzCamToggle;
  $("#dzCam").addEventListener("pointerdown", dzCamDrag);
  $("#dzCamSize").addEventListener("pointerdown", dzCamResize);
  $("#dzCamRot").addEventListener("pointerdown", dzCamRotate);
  // espacio mantenido = mano (panear con arrastre)
  document.addEventListener("keydown", e => {
    if (e.code === "Space" && !$("#designView").hidden &&
        !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || "")) {
      if (!DZ.spaceDown) { DZ.spaceDown = true; $("#dzCanvas").style.cursor = "grab"; }
      e.preventDefault();
    }
  });
  document.addEventListener("keyup", e => {
    if (e.code === "Space" && DZ.spaceDown) {
      DZ.spaceDown = false;
      $("#dzCanvas").style.cursor = (DZ.tool || "select") in DZ_CURSORS ? DZ_CURSORS[DZ.tool || "select"] : "crosshair";
    }
  });
  // confirmar/descartar una pose de prueba + atajos de herramienta (rig)
  document.addEventListener("keydown", e => {
    if (!DZ.rigMode || $("#designView").hidden) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || "")) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (DZ.rigTesting) {
        dzSetStatus("Probar nunca crea claves · pasá a Animar para grabar esta pose");
        return;
      }
      if (dzRigCommitPreview()) dzSetStatus("Pose clavada en F" + dzRigCur());
      else dzSetStatus("Nada que clavar — posá un hueso primero");
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault(); e.stopImmediatePropagation(); dzEscapeActive(); return;
    }
    const k = (e.key || "").toLowerCase();
    if (k === "s") { e.preventDefault(); dzRigSetTool("select"); }
    else if (k === "p" && DZ.rigSubmode !== "build") { e.preventDefault(); dzRigSetTool("pose"); }
    else if (k === "b" && DZ.rigSubmode === "build") { e.preventDefault(); dzRigSetTool("create"); }
  });
  $("#dzDup").onclick = dzDuplicate;
  $("#dzDel").onclick = dzDeleteSelected;
  $("#dzVar").onclick = dzVariations;
  $("#dzCodeBtn").onclick = dzToggleCode;
  $("#dzCodeApply").onclick = dzApplyCode;
  $("#dzSend").onclick = designPrompt;
  $("#dzAiSequence").onclick = () => dzAIKeyModal();
  $("#dzPrompt").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); designPrompt(); }
  });
  // atajos del editor de diseño (si no estás escribiendo en un campo)
  document.addEventListener("keydown", e => {
    if ($("#designView").hidden) return;
    // DESHACER / REHACER van ANTES del guard de campos: son lo último que uno
    // quiere que falle. Solo se ceden dentro de un campo de TEXTO, donde
    // Ctrl+Z tiene que deshacer lo que estás escribiendo.
    const t = (e.target.tagName || "").toUpperCase();
    const escribiendoTexto = t === "TEXTAREA"
      || (t === "INPUT" && /^(text|search|email|url|password|)$/i.test(e.target.type || ""));
    if ((e.ctrlKey || e.metaKey) && !escribiendoTexto) {
      const k = e.key.toLowerCase();
      if (k === "n") { e.preventDefault(); dzDocumentNew(); return; }
      if (k === "o") { e.preventDefault(); dzSceneOpen(); return; }
      if (k === "s") { e.preventDefault(); DZ.doc ? dzSceneSave(!!e.shiftKey) : dzSave(); return; }
      if (k === "w") { e.preventDefault(); closeDesign(); return; }
      if (k === "tab" && DZ.documentTabs.length > 1) {
        e.preventDefault();
        const at = DZ.documentTabs.findIndex(tab => tab.id === DZ.activeDocumentTab);
        const step = e.shiftKey ? -1 : 1;
        const next = (at + step + DZ.documentTabs.length) % DZ.documentTabs.length;
        dzDocumentTabActivate(DZ.documentTabs[next].id); return;
      }
      if (k === "z" && !e.shiftKey) { e.preventDefault(); dzUndo(); return; }
      if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); dzRedo(); return; }
    }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(t)) return;
    // Shift+X, Tab, F7, 3 y Z eran teclas escritas a mano ACÁ, antes del mapa: no figuraban en Preferencias ni se reasignaban. Ahora son del mapa (panels/atajos.js).
    if (e.ctrlKey && e.key.toLowerCase() === "r") { e.preventDefault(); dzRulersToggle(); return; } // reglas 2D
    // ── espacio 3D: 3 entra · adentro 1/3/7/5 = vistas (estilo Blender),
    //    F = centrar cámara, Shift+A = plano nuevo, Esc = salir ──
    if (DZ.d3) {
      if (e.key === "Escape" && !PEN && !RULER) {
        e.preventDefault(); e.stopImmediatePropagation(); dz3dExit(); return;
      }
      if (!e.ctrlKey && !e.altKey && !e.metaKey) {
        const V = { "1": "front", "3": "side", "7": "top", "5": "persp" };
        if (V[e.key]) { e.preventDefault(); dz3dView(V[e.key]); return; }
        if (e.key.toLowerCase() === "f") { e.preventDefault(); dz3dHome(); return; }
        if (e.shiftKey && e.key.toLowerCase() === "a") { e.preventDefault(); dz3dAddPlane(); return; }
      }
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      if (dzDeleteContext()) { e.preventDefault(); return; }
    }
    if (e.ctrlKey && e.key.toLowerCase() === "d" && DZ.sel) {
      e.preventDefault(); dzDuplicate();
    }
    // Ctrl+C / Ctrl+V sobre la escena: copiar un cuadro y hacer el siguiente
    // encima de la copia. Si hay texto seleccionado manda el copiar de siempre.
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey &&
        DZ.doc && !$("#designView").hidden) {
      const tecla = e.key.toLowerCase();
      const hayTextoElegido = (window.getSelection() || "").toString().trim().length > 0;
      if (tecla === "c" && !hayTextoElegido) { e.preventDefault(); dzCuadroCopiar(); return; }
      if (tecla === "v" && DZ.clipCuadro) { e.preventDefault(); dzCuadroPegar(); return; }
    }
    if (e.ctrlKey && e.key.toLowerCase() === "g") {
      e.preventDefault(); dzGroupSel(e.shiftKey); return;
    }
    // atajos configurables (Preferencias): una tecla —sola, con Shift o con Alt— → una acción. Si un modo con atajos propios (esqueleto, 3D) ya la atendió (defaultPrevented), no se usa dos veces: en el esqueleto P hacía la pose Y además elegía la Pluma.
    if (!e.ctrlKey && !e.metaKey && !e.defaultPrevented) {
      if (!DZ.keyrev) dzKeysLoad();
      const k = typeof dzAtajoDe === "function" ? dzAtajoDe(e) : (e.key.length === 1 ? e.key.toLowerCase() : null), act = k && DZ.keyrev[k];
      // con la pluma abierta, Enter cierra el trazado: eso manda
      if (act && !(k === "enter" && PEN)) { e.preventDefault(); DZ.aviso = ""; dzRunAction(act); const tecla = "«" + (typeof dzAtajoEtiqueta === "function" ? dzAtajoEtiqueta(k) : k.toUpperCase()) + "»"; if (DZ_KEY_LABELS[act]) dzSetStatus(DZ.aviso ? DZ.aviso + " · tecla " + tecla : DZ_KEY_LABELS[act] + " · lo pidió la tecla " + tecla + " (cambiala en Preferencias → atajos)"); }   /* DE DONDE VINO: «se activa sola una herramienta pincel sin que nadie la elija». Una tecla suelta cambia de herramienta, y las ExpressKeys de una tableta mandan teclas: si vino del teclado, que lo diga. */
    }
    if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "z") { e.preventDefault(); dzUndo(); }
    if (e.ctrlKey && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) { e.preventDefault(); dzRedo(); }
    if (e.key === "Enter" && PEN) { e.preventDefault(); dzPenFinish(false); }
    if (e.key === "Backspace" && PEN) { e.preventDefault(); dzPenBackspace(); }
    if (e.key === "Escape" && PEN) {
      // cancela la pluma SIN cerrar el editor (frena el Escape global)
      e.preventDefault(); e.stopImmediatePropagation(); dzPenFinish(true);
    }
    if (e.key === "Escape" && RULER) {
      e.preventDefault(); e.stopImmediatePropagation(); dzRulerClear();
    }
    if (e.key === "Escape" && DZ.pup) {
      // Esc corta/cancela la grabación de titiritero sin cerrar el editor
      e.preventDefault(); e.stopImmediatePropagation(); dzPuppetStop();
    }
  });
  document.querySelectorAll(".chip").forEach(c => {
    c.onclick = () => {
      const cmd = c.dataset.chip;
      if (cmd === "/compare") modalCompare();
      else if (cmd === "/run") run();
      else command(cmd);
    };
  });
  $("#inp").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
  });
  $("#q").addEventListener("keydown", e => {
    if (e.key === "Enter") {
      const v = $("#q").value.trim();
      $("#q").value = "";
      if (v) { $("#inp").value = v; send(); }
    }
    if (e.key === "Escape") cm.focus();
  });
  $("#selLang").onchange = applyEditorMode;
  document.addEventListener("keydown", e => {
    // El módulo 2D administra sus propios documentos y atajos. No crear una
    // solapa de código ni guardar el editor que quedó detrás del lienzo.
    if (!$("#designView").hidden && (e.ctrlKey || e.metaKey)) return;
    if (e.ctrlKey && e.key.toLowerCase() === "k") { e.preventDefault(); $("#q").focus(); }
    if (e.ctrlKey && e.key.toLowerCase() === "s") { e.preventDefault(); save(); }
    if (e.ctrlKey && e.key.toLowerCase() === "n") { e.preventDefault(); newTab(); }
    if (e.ctrlKey && e.key === "Enter") { e.preventDefault(); run(); }
    if (e.ctrlKey && (e.key === "+" || e.key === "=")) { e.preventDefault(); applyZoom(S.zoom + 0.1); }
    if (e.ctrlKey && e.key === "-") { e.preventDefault(); applyZoom(S.zoom - 0.1); }
    if (e.ctrlKey && e.key === "0") { e.preventDefault(); applyZoom(1.0); }
    if (e.key === "Escape") {
      if (!$("#overlay").hidden) closeModal();         // 1º cierra modal abierto
      else if (!$("#designView").hidden) dzEscapeActive(); // en 2D cancela/suelta; nunca cierra el módulo
      else if (!$("#artView").hidden) closeArtifacts(); // 3º cierra el visor de artefactos
      else if (!$("#l3dView").hidden) closeL3d();       // 4º cierra LOW Estudio (3D)
      else if (S.busy) cancelRequest();                // 5º detiene consulta en curso
    }
  });
  $("#overlay").onclick = e => { if (e.target === $("#overlay")) closeModal(); };
}

// PANEL DE IA: solapas, árbol, ejecutar, chat, comandos, propuestas de cambios, comparar modelos, proveedores y redes: ui/app/panel-ia.js
/* ══ Artefactos: vista previa en vivo del HTML/web generado, DENTRO de LOW ══ */
function addArtifact(name, html, path) {
  S.artifacts = S.artifacts || [];
  const ex = S.artifacts.find(a => a.path === path && path);
  if (ex) { ex.html = html; ex.name = name; S.artIdx = S.artifacts.indexOf(ex); }
  else { S.artifacts.push({ name, html, path: path || "" }); S.artIdx = S.artifacts.length - 1; }
}
function renderArtSelect() {
  const sel = $("#artSel");
  sel.innerHTML = "";
  (S.artifacts || []).forEach((a, i) => {
    const o = document.createElement("option");
    o.value = i; o.textContent = a.name || ("artefacto " + (i + 1));
    sel.appendChild(o);
  });
  sel.value = S.artIdx;
}
function paintArtifact() {
  const a = (S.artifacts || [])[S.artIdx];
  if (!a) return;
  $("#artTitle").textContent = a.name || "Artefacto";
  $("#artFrame").srcdoc = a.html;
  // el dock de edición con IA solo aparece sobre imágenes reales del disco
  $("#imgDock").hidden = !(a.path && IMG_RE.test(a.path));
  renderArtSelect();
}

/* ── editar la imagen abierta con IA (img2img): versión nueva al lado ── */
function imgDockStatus(txt) {
  const el = $("#imgDockStatus");
  if (!txt) { el.hidden = true; el.textContent = ""; return; }
  el.hidden = false; el.textContent = txt;
}
async function imgEdit() {
  const a = (S.artifacts || [])[S.artIdx];
  const ta = $("#imgPromptIn");
  const prompt = ta.value.trim();
  if (!a || !a.path || !prompt || S.imgBusy) return;
  ta.value = "";
  S.imgBusy = true;
  imgDockStatus(" Editando la imagen con IA (puede tardar ~medio minuto)…");
  try {
    const r = await api.edit_image(a.path, prompt);
    if (r && r.error) { imgDockStatus(" " + r.error); return; }
    imgDockStatus(" Versión nueva: " + (r.name || "") + " — la original queda intacta. ‹ › para comparar.");
    try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
    await openImage(r.path);
  } catch (e) {
    imgDockStatus(" " + (e.message || e));
  } finally {
    S.imgBusy = false;
  }
}
function showArtifacts() {
  if (!(S.artifacts || []).length) { sysMsg("Todavía no hay artefactos — pedile al agente una página o app web, o abrí un .html y tocá "); return; }
  $("#artView").hidden = false;
  paintArtifact();
}
function closeArtifacts() { $("#artView").hidden = true; }

/* ══ LOW Estudio: dibujo 3D con guías estilo Feather (bundle propio, ui/estudio3d/) ══ */
function openL3d() {
  const frame = $("#l3dFrame");
  if (!frame.getAttribute("src")) frame.src = "estudio3d/index.html";
  $("#l3dView").hidden = false;
  $("#abL3d").classList.add("active");
  frame.focus();
}
function closeL3d() {
  $("#l3dView").hidden = true;
  $("#abL3d").classList.remove("active");
}

window.addEventListener("message", async (event) => {
  const frame = $("#l3dFrame");
  if (!frame || event.source !== frame.contentWindow) return;
  const msg = event.data || {};
  if (msg.type === "low:close-3d") closeL3d();
  // Guardar proyecto del estudio 3D: dentro de pywebview la descarga del
  // navegador (blob + <a download>) no hace nada, así que el estudio nos pasa
  // el JSON y lo escribimos con el diálogo nativo de guardar.
  if (msg.type === "low:save-project" && typeof msg.json === "string") {
    try {
      // msg.path = archivo ya conocido del proyecto: se SOBRESCRIBE sin diálogo
      // y sin mensaje en el chat. El diálogo queda para "Guardar como…" y para
      // el primer guardado (path vacío).
      const known = typeof msg.path === "string" && msg.path ? msg.path : "";
      const r = await api.save_file(known, msg.json, msg.name || "proyecto.low3d");
      if (dzSaveOk(r)) {
        // avisarle al estudio con qué archivo quedó, para que el próximo
        // Ctrl+S no vuelva a preguntar
        frame.contentWindow && frame.contentWindow.postMessage(
          { type: "low:saved", path: r.path }, "*");
        setStatus(" " + (r.name || "proyecto 3D guardado"));
      } else if (r && r.error) {
        setStatus("⚠ sin guardar: " + dzSaveError(r));
        sysMsg("⚠ El proyecto 3D NO se guardó: " + dzSaveError(r) +
          ". El archivo anterior en disco sigue intacto.");
      } else if (!known) setStatus("Guardado cancelado");
    } catch (err) {
      setStatus("No se pudo guardar el proyecto 3D");
      api.log_js && api.log_js("save-3d error: " + err);
    }
  }
  // STL y otros binarios del estudio 3D: no pueden ir por save_file, que
  // escribe texto UTF-8 y corrompería el archivo.
  if (msg.type === "low:save-binary" && typeof msg.base64 === "string") {
    // Siempre se le CONTESTA al estudio: está en un iframe sin puente con
    // Python, así que sin respuesta no puede distinguir "cancelaste" de
    // "falló" ni mostrar dónde quedó el archivo. Sin esto, el botón Exportar
    // parecía no hacer nada.
    const responder = (d) => frame.contentWindow &&
      frame.contentWindow.postMessage(Object.assign({ type: "low:saved-binary" }, d), "*");
    try {
      if (typeof api.save_binary !== "function") {
        // el main.py que está corriendo es anterior a save_binary
        api.log_js && api.log_js("save-binary: la app no expone save_binary");
        responder({ error: "esta versión de LOW no puede guardar binarios — reiniciá la app" });
        return;
      }
      const r = await api.save_binary(msg.base64, msg.name || "modelo.stl");
      if (r && r.path) {
        setStatus(" " + (r.name || "archivo") + " guardado (" +
                  Math.round((r.bytes || 0) / 1024) + " KB)");
        responder({ path: r.path, name: r.name, bytes: r.bytes });
      } else if (r && r.cancelado) {
        setStatus("Exportación cancelada");
        responder({ cancelado: true });
      } else {
        // sin path, sin error y sin cancelado: la app contestó cualquier cosa.
        // Pasa si el main.py que está corriendo es viejo, así que hay que
        // decir eso y no un "algo falló" que no lleva a ninguna parte.
        const e = (r && r.error) ||
          "la app no devolvió el archivo — si LOW quedó abierto de antes, cerralo y volvé a abrirlo";
        setStatus(" No pude guardar: " + e);
        responder({ error: e });
      }
    } catch (err) {
      setStatus("No pude guardar el archivo");
      api.log_js && api.log_js("save-binary error: " + err);
      responder({ error: String((err && err.message) || err) });
    }
  }
  // el estudio 3D no tiene puente con Python: sus errores llegan por acá
  if (msg.type === "low:log" && typeof msg.text === "string") {
    api.log_js && api.log_js("[estudio3d] " + msg.text);
  }
  if (msg.type === "low:open-project") {
    try {
      const r = await api.open_dialog();
      if (r && typeof r.content === "string") {
        frame.contentWindow && frame.contentWindow.postMessage(
          { type: "low:opened", path: r.path || "", json: r.content }, "*");
      }
    } catch (err) {
      setStatus("No se pudo abrir el proyecto 3D");
      api.log_js && api.log_js("open-3d error: " + err);
    }
  }
});

/* ══ Entorno de diseño: SVG vivo + inspector por elemento ══ */
const DZ = { path: null, sel: null, zoom: 1, rigTool: "select", rigAutoKey: true,
  documentTabs: [], activeDocumentTab: null };

/* La aplicación, las opciones y los documentos son niveles distintos. Photoshop
   acierta en esta jerarquía: el archivo no es un rótulo de la app, sino una
   superficie de trabajo con pestaña propia. Se construye acá para no acoplar el
   modelo de documentos al HTML histórico. */
/* ══ BARRA DE HERRAMIENTAS MOVIBLE, AL MODO PHOTOSHOP ═════════════════════
   Dos decisiones prestadas de Photoshop, por la misma razón que allá:

   1) La barra se puede mover. Se arrastra del grip y flota; soltarla contra un
      borde la acopla de ese lado. En dos monitores o zurdo, el lugar de la
      barra es una decisión del artista, no del programa.
   2) Lo que casi no se usa vive detrás de "⋯". Ensanchar el riel para que
      entrara todo costaba lienzo en TODAS las ventanas; el cajón cuesta un
      clic y sólo cuando hace falta.

   Las herramientas del cajón siguen existiendo en el DOM: atajos, el panel
   separado y la sincronización de herramienta activa las siguen encontrando.
   ═══════════════════════════════════════════════════════════════════════ */
/* La barra de opciones tiene el mismo problema que el riel: en un monitor
   normal no entran las opciones de la herramienta MÁS los diecisiete botones de
   documento y vista. Se aplica la misma regla —lo de uso diario a la vista, lo
   demás detrás de "⋯"— para que un control de la herramienta nunca quede fuera
   de pantalla por culpa de un botón que se usa una vez por sesión. */
const DZ_BARRA_SECUNDARIOS = ["dzVar", "dzAnim", "dzDoc", "dzRotL", "dzRotLbl", "dzRotR",
  "dzDiscBtn", "dzRulersBtn", "dzGridBtn", "dzGuidesBtn", "dzZen", "dzPrefs",
  "dzCodeBtn", "dzExt"];
function dzBarraOverflowInit() {
  const barra = $(".art-bar-inline");
  if (!barra || barra.dataset.overflow) return;
  barra.dataset.overflow = "1";
  const cajon = document.createElement("div");
  cajon.className = "dz-tools-drawer dz-barra-drawer"; cajon.id = "dzBarraDrawer"; cajon.hidden = true;
  document.body.appendChild(cajon);
  const mas = document.createElement("button");
  mas.className = "ibtn dz-tools-more"; mas.id = "dzBarraMore"; mas.textContent = "⋯";
  mas.title = "Más: variaciones, animación, documento, giro de vista, reglas, guías, preferencias, código y ventana";
  DZ_BARRA_SECUNDARIOS.forEach((id) => { const el = $("#" + id); if (el) cajon.appendChild(el); });
  // los separadores que quedaron sueltos ya no separan nada
  [...barra.children].forEach((n) => {
    const previo = n.previousElementSibling;
    if (n.classList.contains("vsep") && (!previo || previo.classList.contains("vsep"))) n.remove();
  });
  while (barra.lastElementChild && barra.lastElementChild.classList.contains("vsep"))
    barra.lastElementChild.remove();
  barra.insertBefore(mas, $("#dzSave") || null);
  const cerrar = () => { cajon.hidden = true; mas.classList.remove("active"); };
  mas.onclick = (e) => {
    e.stopPropagation();
    if (!cajon.hidden) return cerrar();
    cajon.hidden = false;
    const r = mas.getBoundingClientRect(), caja = cajon.getBoundingClientRect();
    cajon.style.left = Math.max(6, Math.min(innerWidth - caja.width - 6, r.right - caja.width)) + "px";
    cajon.style.top = Math.min(innerHeight - caja.height - 8, r.bottom + 6) + "px";
    mas.classList.add("active");
  };
  cajon.addEventListener("click", (e) => { if (e.target.closest("button")) cerrar(); });
  document.addEventListener("pointerdown", (e) => {
    if (cajon.hidden || e.target.closest("#dzBarraDrawer,#dzBarraMore")) return;
    cerrar();
  });
}

const DZ_TOOLBAR_KEY = "low.toolbar.v1";
let DZ_TOOLS_DRAWER = null;
let DZ_TOOLS_FIT = () => {};

function dzToolsBarState() {
  try {
    const guardado = JSON.parse(dzPrefsStorage().getItem(DZ_TOOLBAR_KEY) || "null") || {};
    return { modo: "dock", lado: "left", fijadas: [], ...guardado };
  } catch (_) { return { modo: "dock", lado: "left", fijadas: [] }; }
}
function dzToolsBarSave(state) {
  try { dzPrefsStorage().setItem(DZ_TOOLBAR_KEY, JSON.stringify(state)); } catch (_) { /* sin storage */ }
}
/** Devuelve la barra a la fila: a la izquierda del lienzo o a su derecha. */
function dzToolsDock(rail, lado) {
  const body = $(".dz-body"), canvas = $(".dz-canvas");
  if (!body || !canvas) return;
  rail.classList.remove("dz-tools-float");
  rail.style.left = rail.style.top = "";
  if (lado === "right") body.insertBefore(rail, canvas.nextSibling);
  else body.insertBefore(rail, body.firstChild);
  dzToolsDrawerHide();
  dzToolsBarSave({ ...dzToolsBarState(), modo: "dock", lado: lado === "right" ? "right" : "left" });
  DZ_TOOLS_FIT();
}
function dzToolsFloat(rail, x, y) {
  const ancho = 44, alto = Math.min(rail.scrollHeight || 400, innerHeight - 120);
  const left = Math.max(6, Math.min(innerWidth - ancho - 6, x));
  const top = Math.max(48, Math.min(innerHeight - Math.max(120, alto) - 6, y));
  rail.classList.add("dz-tools-float");
  rail.style.left = left + "px"; rail.style.top = top + "px";
  dzToolsDrawerHide();
  dzToolsBarSave({ ...dzToolsBarState(), modo: "float", x: left, y: top });
}
function dzToolsDrawerHide() {
  if (DZ_TOOLS_DRAWER) DZ_TOOLS_DRAWER.hidden = true;
  $("#dzToolsMore")?.classList.remove("active");
}
function dzToolsBarInit(rail, primarias) {
  if (!rail || rail.dataset.bar) return;
  rail.dataset.bar = "photoshop";

  const grip = document.createElement("div");
  grip.className = "dz-tools-grip";
  grip.textContent = "⠿";
  grip.title = "Arrastrá para mover la barra · doble clic para acoplarla al borde";
  rail.insertBefore(grip, rail.firstChild);

  // Cajón: todo lo que no está en el orden funcional de uso diario.
  const drawer = document.createElement("div");
  drawer.className = "dz-tools-drawer"; drawer.id = "dzToolsDrawer"; drawer.hidden = true;
  document.body.appendChild(drawer);
  DZ_TOOLS_DRAWER = drawer;
  [...rail.children].forEach(node => {
    if (node === grip || primarias.includes(node)) return;
    drawer.appendChild(node);
  });
  while (drawer.firstElementChild && drawer.firstElementChild.classList.contains("hsep"))
    drawer.firstElementChild.remove();

  const secundarias = [...drawer.children];
  const more = document.createElement("button");
  more.className = "ibtn dz-tools-more"; more.id = "dzToolsMore";
  more.textContent = "⋯";
  more.title = "Más herramientas: vectores, esculpir trazos, pivote, espejo, paralelas, lo de AutoCAD (referencias, desfase, matriz, igualar), imagen, cámara, esqueleto y escenario";
  more.setAttribute("aria-haspopup", "true");
  rail.appendChild(more);
  more.onclick = (event) => {
    event.stopPropagation();
    if (!drawer.hidden) return dzToolsDrawerHide();
    drawer.hidden = false;
    const r = more.getBoundingClientRect(), caja = drawer.getBoundingClientRect();
    const aLaDerecha = r.left < innerWidth / 2;
    drawer.style.left = Math.max(6, Math.min(innerWidth - caja.width - 6,
      aLaDerecha ? r.right + 6 : r.left - caja.width - 6)) + "px";
    drawer.style.top = Math.max(48, Math.min(innerHeight - caja.height - 8, r.top - caja.height / 2)) + "px";
    more.classList.add("active");
  };
  // elegir una herramienta del cajón lo cierra: es un menú, no un panel
  drawer.addEventListener("click", (event) => { if (event.target.closest("button")) dzToolsDrawerHide(); });
  document.addEventListener("pointerdown", (event) => {
    if (drawer.hidden || event.target.closest("#dzToolsDrawer,#dzToolsMore")) return;
    dzToolsDrawerHide();
  });

  // Arrastre del grip: flota mientras se mueve, y se acopla si se suelta
  // contra un borde. El umbral es generoso porque acoplar es lo que uno
  // quiere el 90% de las veces.
  grip.addEventListener("pointerdown", (event) => {
    if (event.button) return;
    event.preventDefault();
    const r = rail.getBoundingClientRect();
    const dx = event.clientX - r.left, dy = event.clientY - r.top;
    const mover = (e) => dzToolsFloat(rail, e.clientX - dx, e.clientY - dy);
    const soltar = (e) => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      const vista = ($(".dz-body") || document.body).getBoundingClientRect();
      if (e.clientX < vista.left + 90) dzToolsDock(rail, "left");
      else if (e.clientX > vista.right - 90) dzToolsDock(rail, "right");
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
  });
  grip.addEventListener("dblclick", () => dzToolsDock(rail, dzToolsBarState().lado || "left"));

  // Cuántas entran lo decide el alto disponible, no una lista fija: en una
  // ventana baja las últimas primarias bajan al cajón en vez de quedar debajo
  // del borde, que es exactamente el defecto que tenía el riel viejo.
  // El reparto se recalcula cuando el layout YA se acomodó: leer el alto en el
  // mismo evento de resize devuelve el alto viejo y la barra se queda con más
  // herramientas de las que entran.
  let pendiente = 0;
  // FIJAR: clic derecho sobre una herramienta la ancla al riel o la manda al
  // cajón. No todos usan lo mismo —hay quien vive con la mano y quien no la
  // toca nunca— y una lista decidida por el programa siempre le va a quedar mal
  // a alguien. Lo fijado se respeta antes que cualquier cálculo de espacio.
  const anclar = (node, alRiel) => {
    const id = node.dataset.tool || node.id;
    if (!id) return;
    const estado = dzToolsBarState();
    const fijadas = new Set(estado.fijadas || []), ocultas = new Set(estado.ocultas || []);
    if (alRiel) { fijadas.add(id); ocultas.delete(id); }
    else { ocultas.add(id); fijadas.delete(id); }
    dzToolsBarSave({ ...estado, fijadas: [...fijadas], ocultas: [...ocultas] });
    DZ_TOOLS_FIT();
    dzSetStatus(alRiel ? "Herramienta fijada en la barra" : "Herramienta movida al cajón «⋯»");
  };
  const menuAnclar = (event) => {
    const node = event.target.closest("[data-tool],#dzShapePicker,#dzAddText,#dzAddLine,.ibtn");
    if (!node || node.id === "dzToolsMore") return;
    event.preventDefault();
    // lo que está en el cajón entra a la barra; lo que está en la barra sale
    anclar(node, node.parentElement === drawer);
  };
  rail.addEventListener("contextmenu", menuAnclar);
  drawer.addEventListener("contextmenu", menuAnclar);
  grip.title += " · clic derecho en una herramienta para fijarla o mandarla al cajón";

  DZ_TOOLS_FIT = () => {
    clearTimeout(pendiente);
    pendiente = setTimeout(() => requestAnimationFrame(
      () => dzToolsBarFit(rail, primarias, secundarias, more, drawer)), 60);
  };
  DZ_TOOLS_FIT();
  addEventListener("resize", () => DZ_TOOLS_FIT());
  // Al arrancar, el riel todavía mide 0: el editor no se mostró. Esperar al
  // resize de la ventana no alcanza —abrir un diseño o cambiar de workspace le
  // cambia el alto sin que la ventana se mueva—, así que se observa el riel.
  if (typeof ResizeObserver === "function") new ResizeObserver(() => DZ_TOOLS_FIT()).observe(rail);

  const guardado = dzToolsBarState();
  if (guardado.modo === "float") dzToolsFloat(rail, guardado.x || 60, guardado.y || 120);
  else if (guardado.lado === "right") dzToolsDock(rail, "right");
  DZ_TOOLS_FIT();
}
/** Reparte las herramientas entre el riel y el cajón según el alto real. */
let DZ_TOOLS_FITTING = false;
function dzToolsBarFit(rail, primarias, secundarias, more, drawer) {
  if (!rail || rail.hidden || DZ_TOOLS_FITTING) return;
  const grip = rail.querySelector(".dz-tools-grip");
  const paso = Math.max(18, (rail.querySelector(".ibtn")?.offsetHeight || 27) + 3);   // se MIDE: al achicar los botones a 27 px un 33 fijo mandaba al cajon herramientas que entraban
  const alto = rail.classList.contains("dz-tools-float")
    ? Math.min(innerHeight - 120, paso * (primarias.length + 1) + 24)
    : rail.clientHeight;
  if (!alto) return;
  const util = alto - (grip ? grip.offsetHeight + 3 : 0) - paso - 10;   // grip + "⋯" + padding
  const porColumna = Math.max(3, Math.floor(util / (paso - 3 + (parseFloat(getComputedStyle(rail).rowGap) || 2)))), columnas = rail.classList.contains("dz-tools-float") ? 1 : Math.min(3, Math.max(1, Math.ceil(primarias.length / porColumna)));   // ANTES DE ESCONDER, PARTIR EN COLUMNAS: con la ventana baja —o la timeline abierta, que come la mitad del alto— quedaban SEIS herramientas a la vista. Photoshop, Moho y OpenToonz parten el riel; esconder es el ultimo recurso.
  rail.classList.toggle("dz-cols-2", columnas === 2); rail.classList.toggle("dz-cols-3", columnas >= 3); const flota = rail.classList.contains("dz-tools-float"), entran = flota ? Math.min(primarias.length, porColumna) : porColumna * columnas;
  DZ_TOOLS_FITTING = true;
  // Lo que el usuario fijó va primero y no lo saca ningún cálculo; lo que
  // mandó al cajón no vuelve solo aunque sobre lugar.
  const estado = dzToolsBarState();
  const fijadas = new Set(estado.fijadas || []);
  const idDe = (n) => n.dataset.tool || n.id || "";
  const ocultas = new Set(estado.ocultas || []);
  const todas = [...primarias, ...secundarias];
  const ancladas = todas.filter((n) => fijadas.has(idDe(n)));
  // el lugar que sobra se llena con las del cajón, en su orden: con 14 principales quedaba media barra vacía y el resto escondido (Mauro, dic-2026)
  const esHerramienta = (n) => n.matches(".ibtn,[data-tool]") && !n.hidden && getComputedStyle(n).display !== "none", candidatas = (flota ? primarias : [...primarias, ...secundarias.filter(esHerramienta)]).filter((n) => !fijadas.has(idDe(n)) && !ocultas.has(idDe(n)));
  const cupo = Math.max(0, entran - ancladas.length);
  const enRiel = [...ancladas, ...candidatas.slice(0, cupo)];
  const alCajon = todas.filter((n) => !enRiel.includes(n));
  enRiel.forEach(node => rail.insertBefore(node, more));
  alCajon.forEach(node => drawer.appendChild(node));
  more.hidden = !alCajon.some(esHerramienta); DZ_TOOLS_FITTING = false;
}

function dzStudioHierarchyInit() {
  const view = $("#designView"), menu = $("#dzMenubar"), options = $("#dzToolOpts");
  if (!view || !menu || !options) return;
  menu.setAttribute("role", "menubar");
  const menuOrder = ["archivo", "edicion", "capa", "animacion", "vista", "ventana", "ayuda"];
  const spacer = menu.querySelector(":scope > .flex1");
  menuOrder.forEach(id => {
    const item = menu.querySelector(`:scope > .dz-menu[data-menu="${id}"]`);
    if (item) { item.setAttribute("role", "menuitem"); menu.insertBefore(item, spacer); }
  });
  const title = $("#dzTitle");
  if (title) { title.hidden = true; title.setAttribute("aria-hidden", "true"); }

  let tabs = $("#dzDocumentTabs");
  if (!tabs) {
    tabs = document.createElement("div");
    tabs.id = "dzDocumentTabs"; tabs.className = "dz-document-tabs";
    tabs.setAttribute("role", "tablist"); tabs.setAttribute("aria-label", "Documentos abiertos");
    // las pestañas cuelgan DEBAJO de toda la barra de opciones; insertarlas
    // junto a #dzToolOpts las metía adentro de la fila desde que las opciones
    // y los botones de documento comparten una sola línea.
    (options.closest(".dz-optionsbar") || options).insertAdjacentElement("afterend", tabs);
  }

  // Orden funcional de uso: seleccionar, pintar, construir, navegar. La mano
  // deja de interrumpir las herramientas de edición primaria.
  const tools = view.querySelector(".dz-tools");
  if (tools && !tools.dataset.hierarchy) {
    tools.dataset.hierarchy = "photoshop";
    const ordered = [
      '[data-tool="select"]','[data-tool="direct"]','[data-tool="nodes"]',
      '[data-tool="brush"]','[data-tool="pencil"]','[data-tool="eraser"]',
      '[data-tool="bucket"]','[data-tool="dropper"]','[data-tool="pen"]',
      '#dzShapePicker','#dzAddText','#dzAddLine','[data-tool="ruler"]',
      '[data-tool="hand"]'
    ];
    // appendChild movia cada herramienta primaria al FINAL del riel: quedaba
    // arrancando con dos separadores y las herramientas vectoriales, y las
    // flechas de seleccion terminaban al fondo — fuera de la vista en cuanto la
    // ventana no era alta. Se arma la secuencia completa: primero el orden
    // funcional, despues el resto con su agrupacion original.
    const primarias = ordered.map(selector => tools.querySelector(selector)).filter(Boolean);
    const resto = [...tools.children].filter(node => !primarias.includes(node));
    [...primarias, ...resto].forEach(node => tools.appendChild(node));
    // al mover los bloques quedan separadores pegados que no separan nada
    [...tools.children].forEach(node => {
      const previo = node.previousElementSibling;
      if (node.classList.contains("hsep") && (!previo || previo.classList.contains("hsep"))) node.remove();
    });
    dzToolsBarInit(tools, primarias);
    dzBarraOverflowInit();
  }
  dzDocumentTabsRender();
}

function dzDocumentTabName(path, fallback) {
  return String(fallback || path || "Sin título").split(/[\\/]/).pop() || "Sin título";
}
function dzDocumentTabCurrent() {
  return DZ.documentTabs.find(tab => tab.id === DZ.activeDocumentTab) || null;
}
function dzDocumentTabFind(path) {
  const key = String(path || "").toLowerCase();
  return DZ.documentTabs.find(tab => String(tab.path || "").toLowerCase() === key) || null;
}
function dzDocumentTabCapture() {
  const tab = dzDocumentTabCurrent();
  if (!tab) return;
  if (DZ.doc && (DZ.dirty || DZ.doc.dirty)) dzDocCommit();
  const svg = $("#dzCanvas")?.querySelector(":scope > svg:not(#dzRigOverlay):not(#dzMocapSheet)");
  if (svg) tab.content = dzSerialize(svg);
  tab.dirty = !!(DZ.dirty || DZ.doc?.dirty);
  tab.runtime = {
    path: DZ.path || null,
    doc: DZ.doc || null, anim: DZ.anim || null, scene: DZ.scene || null,
    history: DZ.history || null,
    onionOn: !!DZ.onionOn, zoom: DZ.zoom || 1, panX: DZ.panX || 0,
    panY: DZ.panY || 0, viewRot: DZ.viewRot || 0
  };
  if (tab.dirty && DZ.path && tab.content) {
    window.LOW?.workspace?.recovery?.saveNow(DZ.path, tab.content, {
      frame: DZ.doc?.frame || DZ.anim?.idx + 1 || null,
      tool: DZ.tool || "select", reason: "document-switch"
    });
  }
  if (DZ.doc?.dirty) dzSceneAutosave(DZ.doc, tab);
  dzDocumentTabsRender();
}
function dzDocumentTabParkRuntime() {
  clearTimeout(DZ_DOC_TIMER); clearTimeout(DZ_RECOVERY_TIMER);
  if (DZ.anim?.playing) dzAnimStop();
  if (DZ.playback?.stop) DZ.playback.stop();
  if (DZ.playbackUiUnsub) { DZ.playbackUiUnsub(); DZ.playbackUiUnsub = null; }
  ["xsView", "tlView", "lsView", "palView"].forEach(key => {
    try { DZ[key]?.dispose?.(); } catch (_) { /* separar nunca debe bloquear */ }
  });
  Object.assign(DZ, { path: null, doc: null, anim: null, scene: {}, history: null, playback: null,
    xsView: null, tlView: null, lsView: null, palView: null });
  DZ.sel = null; DZ.multi = []; DZ.dirty = false; DZ.onionOn = false;
  DZ.rigMode = false; DZ.rigSubmode = "build"; DZ.rigNodeId = null;
  DZ.rigSelectedId = null; DZ.rigSelectionSource = null; DZ.rigConstraintId = null;
  DZ.rigLivePose = null; DZ.rigIKPreview = null; DZ.rigBoneTool = false;
  $("#dzRigPanel")?.setAttribute("hidden", "");
  $("#dzRigOverlay")?.setAttribute("hidden", "");
  if ($("#dzRigOverlay")) $("#dzRigOverlay").innerHTML = "";
  $("#dzRigBtn")?.classList.remove("active"); $("#tlRigOpen")?.classList.remove("active");
  dzDeselect();
}
function dzDocumentTabPrepareNew() {
  const previous = DZ.activeDocumentTab;
  dzDocumentTabCapture(); dzDocumentTabParkRuntime();
  DZ.activeDocumentTab = null; dzDocumentTabsRender();
  dzMocapResetSession({ closePanel: true });
  return previous;
}
function dzDocumentTabRegister(path, name) {
  let tab = dzDocumentTabFind(path);
  if (!tab) {
    tab = { id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      path, name: dzDocumentTabName(path, name), content: null, dirty: false, runtime: null };
    DZ.documentTabs.push(tab);
  } else if (name) tab.name = dzDocumentTabName(path, name);
  DZ.activeDocumentTab = tab.id;
  dzDocumentTabsRender();
  return tab;
}
function dzDocumentTabsRender() {
  const host = $("#dzDocumentTabs"); if (!host) return;
  host.hidden = !DZ.documentTabs.length;
  host.innerHTML = "";
  DZ.documentTabs.forEach(tab => {
    const button = document.createElement("button");
    button.type = "button"; button.className = "dz-document-tab";
    button.dataset.tabId = tab.id; button.draggable = true; button.setAttribute("role", "tab");
    const active = tab.id === DZ.activeDocumentTab;
    button.classList.toggle("active", active); button.setAttribute("aria-selected", String(active));
    button.title = tab.path || tab.name;
    const dirty = document.createElement("span"); dirty.className = "dz-document-dirty";
    dirty.textContent = tab.dirty ? "●" : ""; dirty.setAttribute("aria-label", tab.dirty ? "Cambios sin guardar" : "");
    const label = document.createElement("span"); label.className = "dz-document-name"; label.textContent = tab.name;
    const close = document.createElement("span"); close.className = "dz-document-close"; close.textContent = "×";
    close.setAttribute("role", "button"); close.setAttribute("aria-label", `Cerrar ${tab.name}`);
    button.append(dirty, label, close);
    button.onclick = event => event.target === close ? dzDocumentTabClose(tab.id) : dzDocumentTabActivate(tab.id);
    button.ondragstart = event => event.dataTransfer?.setData("text/low-document-tab", tab.id);
    button.ondragover = event => event.preventDefault();
    button.ondrop = event => {
      event.preventDefault(); const from = event.dataTransfer?.getData("text/low-document-tab");
      const a = DZ.documentTabs.findIndex(item => item.id === from), b = DZ.documentTabs.findIndex(item => item.id === tab.id);
      if (a < 0 || b < 0 || a === b) return;
      const [moved] = DZ.documentTabs.splice(a, 1); DZ.documentTabs.splice(b, 0, moved); dzDocumentTabsRender();
    };
    host.appendChild(button);
  });
}
async function dzDocumentTabActivate(id) {
  if (!id || id === DZ.activeDocumentTab) return true;
  const target = DZ.documentTabs.find(tab => tab.id === id); if (!target) return false;
  const previous = dzDocumentTabCurrent();
  dzDocumentTabCapture(); dzDocumentTabParkRuntime(); DZ.activeDocumentTab = id;
  const state = target.runtime;
  const isScene = /\.(low|lowscene)$/i.test(target.path || state?.doc?.path || "");
  // Una .lowscene no es una imagen suelta. Su LowDoc vivo ya contiene capas,
  // dibujos y exposiciones; pedir image_data() aca lo degradaba a un SVG
  // generico y, al volver, podia terminar guardando el lienzo de otra solapa.
  if (!isScene) {
    const opened = await openDesign(target.path, { fromTab: true, sourceSvg: target.content });
    if (!opened) {
      DZ.activeDocumentTab = null;
      if (previous?.id && previous.id !== id) await dzDocumentTabActivate(previous.id);
      return false;
    }
  }
  if (state) {
    Object.assign(DZ, state);
    DZ.path = state.path || (state.doc ? null : target.path);
    DZ.playback = null; DZ.xsView = null; DZ.tlView = null; DZ.lsView = null; DZ.palView = null;
    DZ.dirty = !!target.dirty; DZ.sel = null; DZ.multi = [];
    if (DZ.history) { DZ.undo = DZ.history.undoStack; DZ.redo = DZ.history.redoStack; }
    if (DZ.doc && DZ.history) DZ.doc.setHistory(DZ.history);
    if (DZ.doc) {
      dzSyncCanvasDocument(true); dzSyncTransportFromDoc(); dzOnionRender(); dzOnion2Render();
      if (!$("#dzTimeline")?.hidden) await dzTlMount();
      if (!$("#dzXs")?.hidden) await dzXsMount();
      dzPalMount();
      if (DZ.colab) dzColabVigilar();
    }
    dzApplyZoom(); dzBuildLayers(); dzPaletteRender();
    // Montar Timeline/X-sheet y reconstruir capas puede sincronizar su frame
    // inicial. La escena manda: al final se proyecta exactamente su Drawing.
    if (isScene && DZ.doc) { dzCanvasSet(DZ.doc.drawing ? DZ.doc.drawing.content : target.content || ""); dzOnionRender(); }
  }
  DZ.activeDocumentTab = id; dzDocumentTabsRender();
  return true;
}
async function dzDocumentTabClose(id) {
  const tab = DZ.documentTabs.find(item => item.id === id); if (!tab) return false;
  if (tab.id === DZ.activeDocumentTab) dzDocumentTabCapture();
  if (tab.dirty && !(await dzConfirmModal(`«${tab.name}» tiene cambios sin guardar. ¿Cerrar igualmente?`, { ok: "Cerrar igualmente", danger: true }))) return false;
  // La confirmacion anterior autoriza descartar ESTA solapa solamente. Sus
  // checkpoints no deben reaparecer luego, ni borrarse los de otra escena.
  dzSceneRecoveryClear(tab.runtime?.doc || (tab.id === DZ.activeDocumentTab ? DZ.doc : null), tab);
  const recoveryPath = tab.runtime?.path || tab.path;
  if (recoveryPath) window.LOW?.workspace?.recovery?.clear?.(recoveryPath);
  const index = DZ.documentTabs.indexOf(tab); DZ.documentTabs.splice(index, 1);
  if (tab.id !== DZ.activeDocumentTab) { dzDocumentTabsRender(); return true; }
  DZ.activeDocumentTab = null;
  const next = DZ.documentTabs[Math.min(index, DZ.documentTabs.length - 1)];
  if (next) return dzDocumentTabActivate(next.id);
  dzDocumentTabParkRuntime();
  if (DZ.d3) dz3dExit(true);
  DZ.sel = null; if (RULER) dzRulerClear(); window.dzVolverAlEstudio ? dzVolverAlEstudio() : ($("#designView").hidden = true);   // ídem: al estudio 2D, no al editor de código
  dzDocumentTabsRender(); return true;
}
const DZModeMachine = window.LOW?.application?.createModeMachine?.() || null;
const DZRigGestures = window.LOW?.input?.pointerController
  || window.LOW?.rigging?.input?.createGestureController?.() || null;
function dzRigTrackGesture(cancel) {
  if (!DZRigGestures) { DZ.rigGestureCancel = cancel; return null; }
  const token = DZRigGestures === window.LOW?.input?.pointerController
    ? DZRigGestures.begin({ owner: "rig", cancel }) : DZRigGestures.begin(cancel);
  DZ.rigGestureCancel = () => DZRigGestures.cancel("external");
  return token;
}
function dzRigFinishGesture(token) {
  const accepted = DZRigGestures ? DZRigGestures.finish(token) : true;
  if (accepted) DZ.rigGestureCancel = null;
  return accepted;
}
// Registro central de paneles: base para guardar espacios de trabajo, acoplar
// cualquier panel y restaurarlo en configuraciones de dos monitores.
if (window.LOW && LOW.workspace && LOW.workspace.panels) {
  const panels = LOW.workspace.panels;
  const initiallyHidden = new Set(["timeline", "xsheet", "camera", "onion", "levelstrip", "rig", "mocap", "code"]);
  Object.entries(LOW.workspace.PANEL_CATALOG || {}).forEach(([id, meta]) => panels.register(id, {
    ...meta, dock: meta.allowedDocks?.[0] || "right", visible: !initiallyHidden.has(id),
  }));
  panels.subscribe(panel => {
    const node = panel?.element && document.querySelector(panel.element); if (!node) return;
    if (!panel.detached) node.hidden = !panel.visible;
    if (panel.size?.width) node.style.width = panel.size.width + "px";
    if (panel.size?.height) node.style.height = panel.size.height + "px";
  });
}
if (window.LOW?.ai?.commands) {
  const commands = LOW.ai.commands;
  commands.define("insert_frames", { required: ["at", "count"] }, async ({ count, blank = true }) => {
    for (let i = 0; i < Math.max(1, Math.min(120, +count || 1)); i++) await dzFrameInsert(!!blank, true);
    return { frames: +count || 1 };
  });
  commands.define("duplicate_exposure", { required: ["level", "frame"] }, async () => dzFrameAdd());
  commands.define("create_layer", { required: ["name"] }, async ({ name }) => {
    dzLayerNew(); const selected = DZ.sel; if (selected && name) selected.id = String(name).replace(/[^\w-]+/g, "_");
    dzBuildLayers(); dzMarkDirty(); return { id: selected && selected.id };
  });
  commands.define("apply_brush_preset", { required: ["preset"] }, async ({ preset }) => {
    const brush = LOW.drawing.brushes.get(preset); if (!brush) throw Error("Pincel inexistente");
    DZ.brushPreset = brush.id; DZ.drawW = brush.size || DZ.drawW; DZ.smooth = Math.round((brush.smoothing || 0) * 100);
    LOW.colorElegido.dePincel(brush); dzToolOptsRender(); return brush;
  });
  commands.define("modify_camera", { required: ["frame", "properties"] }, async ({ frame, properties }) => {
    DZ.scene = DZ.scene || {}; DZ.scene.cam = DZ.scene.cam || {}; DZ.scene.cam[frame] = { ...properties };
    dzSceneSave(); dzCamOverlay(); return DZ.scene.cam[frame];
  });
}
const DZ_FONTS = ["Figtree", "Arial", "Helvetica", "Verdana", "Trebuchet MS",
  "Georgia", "Times New Roman", "Courier New", "JetBrains Mono", "Impact",
  "Comic Sans MS", "serif", "sans-serif", "monospace"];
// pares tipográficos sugeridos (título / cuerpo) — clic para aplicar al texto
const DZ_PAIRS = [
  ["Impact", "Helvetica"], ["Georgia", "Verdana"],
  ["Trebuchet MS", "Georgia"], ["Figtree", "JetBrains Mono"],
];

async function openDesign(path, options = {}) {
  const frameOfCurrentScene = !!(DZ.doc && DZ.anim?.frames?.includes(path));
  if (!options.fromTab && !frameOfCurrentScene) {
    const existing = dzDocumentTabFind(path);
    if (existing && existing.id !== DZ.activeDocumentTab) return dzDocumentTabActivate(existing.id);
    const current = dzDocumentTabCurrent();
    if ((current && current.path !== path) || (!current && (DZ.path || DZ.doc))) {
      dzDocumentTabCapture(); dzDocumentTabParkRuntime();
    }
  } else if (frameOfCurrentScene && DZ.path && DZ.path !== path) await dzPersist();
  dzWsInit();          // el editor abre en el workspace donde se dejó
  const r = options.sourceSvg
    ? { svg: options.sourceSvg, name: dzDocumentTabName(path) }
    : await api.image_data(path);
  if (!r || r.error || !r.svg) { sysMsg(" No pude abrir el diseño: " + ((r && r.error) || path)); return false; }
  DZ.path = path; DZ.sel = null;
  $("#dzTitle").textContent = r.name || path.split(/[\\/]/).pop();
  const cv = $("#dzCanvas");
  // NO usar innerHTML: adentro del lienzo viven #dzHandle y #dzPin — pisarlos
  // rompía todo el editor ("Cannot set properties of null"). Solo cambiar el svg.
  // Solo el svg del DISEÑO, que es hijo directo; los overlays del editor se conservan.
  [...cv.children]
    .filter(n => n.tagName.toLowerCase() === "svg" && !["dzRigOverlay","dzMocapSheet","dzMeshOverlay"].includes(n.id))
    .forEach(n => n.remove());
  let sourceSvg = options.sourceSvg || r.svg;
  if (!options.fromTab) {
    const recovery = window.LOW?.workspace?.recovery?.get(path);
    if (recovery && recovery.content !== r.svg) {
      // en mock no hay nadie para contestar: se conserva el punto y se abre el
      // archivo del disco, que es la salida segura (nunca descartar sin elegir)
      const decision = /[?&]mock=1/.test(location.search) ? "keep"
        : await dzRecoveryDecide(path, r.svg, recovery);
      if (decision === "recover") sourceSvg = recovery.content;
      else if (decision === "discard") LOW.workspace.recovery.clear(path);
    } else if (recovery) LOW.workspace.recovery.clear(path);
  }
  const tmp = document.createElement("div"); tmp.innerHTML = sourceSvg;
  const svg = tmp.querySelector("svg");
  if (!svg) { sysMsg(" El archivo no tiene un <svg> válido: " + path); return false; }
  cv.insertBefore(svg, $("#dzHandle"));
  // La resolución vive en el archivo. El panel puede cambiar de tamaño, pero
  // eso sólo afecta al zoom: nunca se vuelve a inferir otro ancho/alto visual.
  dzNormalizeSvgDocument(svg, frameOfCurrentScene ? {
    width: DZ.doc.scene.width, height: DZ.doc.scene.height
  } : null);
  DZ.zoom = 1; DZ.panX = 0; DZ.panY = 0; dzApplyZoom();
  // Abrir un diseño LIMPIA el historial, pero conserva el MISMO objeto: el
  // documento de animación guarda una referencia, y si acá se creaba uno nuevo
  // el doc seguía escribiendo en el viejo — sus cambios de timing no se
  // deshacían nunca porque Ctrl+Z miraba otra pila.
  if (!DZ.history) DZ.history = new LOW.core.HistoryManager({ limit: 180 });
  else DZ.history.clear();
  if (DZ.doc) DZ.doc.setHistory(DZ.history);
  DZ.undo = DZ.history.undoStack; DZ.redo = DZ.history.redoStack;
  DZ.dirty = false;             // recién cargado = limpio (no arrastrar el flag)
  DZ.multi = []; dzNodesClear();
  dzPalCssRender();             // el svg es nuevo: la paleta tiene que gobernarlo
  dzMirrorGuideRender();        // ...y el eje de simetria se redibuja sobre el svg nuevo
  dzPaletteRender();
  $("#dzProps").hidden = true; $("#dzEmpty").hidden = false;
  $("#dzHandle").hidden = true;
  $("#dzCode").hidden = true;
  dzBuildLayers();
  if (!frameOfCurrentScene) dzDocumentTabRegister(path, r.name || dzDocumentTabName(path));
  if (DZ.d3) dz3dBuild();       // en espacio 3D: reconstruir los planos del cuadro nuevo
  $("#designView").hidden = false;
  requestAnimationFrame(() => { if (!$("#designView").hidden) dzFitView(); });
  return true;
}
function closeDesign() {
  const current = dzDocumentTabCurrent();
  return current ? dzDocumentTabClose(current.id) : dzDocumentClose();
}

/* Escape en el estudio 2D es una orden de CANCELAR, no de abandonar el
   espacio de trabajo. La salida queda reservada al botón X y al menú Archivo. */
function dzEscapeActive() {
  if (!$("#overlay")?.hidden) { closeModal(); return true; }
  closeCtxMenu();
  document.querySelectorAll("#dzMenubar .dz-menu.open").forEach(n => n.classList.remove("open"));
  if (typeof dzFormaCancelar === "function" && dzFormaCancelar("escape")) return true;
  if (dzVectorGestureCancel("escape")) {
    dzSetStatus("Edición vectorial cancelada"); return true;
  }
  if (DZ.rigGestureCancel) {
    const cancel = DZ.rigGestureCancel; DZ.rigGestureCancel = null; cancel();
    dzSetStatus("Gesto de esqueleto cancelado"); return true;
  }
  if (DZ.pup) { dzPuppetStop(); return true; }
  if (PEN) { dzPenFinish(true); dzSetStatus("Trazo de pluma cancelado"); return true; }
  if (RULER) { dzRulerClear(); dzSetStatus("Regla cancelada"); return true; }
  if (DZ.rigMode) {
    if (dzRigDiscardPreview()) { dzSetStatus("Pose de prueba descartada"); return true; }
    if (DZ.rigTool !== "select") {
      dzRigSetTool("select"); dzSetStatus("Herramienta de rig soltada · modo Elegir"); return true;
    }
    if (DZ.rigSelectedId) {
      DZ.rigSelectedId = null; DZ.rigSelectionSource = null; dzRigOverlayRender(); dzRigPanelSync();
      dzSetStatus("Hueso soltado"); return true;
    }
  }
  if ((DZ.tool || "select") !== "select") {
    dzSetTool("select"); dzSetStatus("Herramienta soltada · modo Seleccionar"); return true;
  }
  if (DZ.sel || (DZ.multi || []).length) {
    dzDeselect(); dzSetStatus("Selección soltada"); return true;
  }
  dzSetStatus("Escape: no hay ninguna herramienta o selección activa");
  return false;
}

/* zoom del lienzo (no altera el SVG, solo la vista) */
function dzApplyZoom() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (svg) svg.style.transform =
    `translate(-50%, -50%) translate(${DZ.panX || 0}px, ${DZ.panY || 0}px) rotate(${DZ.viewRot || 0}deg) scale(${DZ.zoom})`;
  const lbl = $("#dzZoomLbl"); if (lbl) lbl.textContent = Math.round(DZ.zoom * 100) + "%";
  const rl = $("#dzRotLbl"); if (rl) rl.textContent = Math.round(DZ.viewRot || 0) + "°";
  const sb = $("#sbZoom"); if (sb) sb.textContent = Math.round(DZ.zoom * 100) + "%" +
    (DZ.viewRot ? " · " + Math.round(DZ.viewRot) + "°" : "");
  dzPositionHandle();
  if (DZ.nodeEl && DZ.nodeEl.isConnected) dzNodesShow(DZ.nodeEl);   // reubicar nodos
  if (DZ.camMode || dzCamGuiaActiva()) dzCamOverlay();               // el encuadre y la guia siguen al zoom
  if (DZ.rulers || DZ.grid || (DZ.guides && DZ.guides.length)) dzRulersRender();
  dzPivotMark();
  if (DZ.rigMode) dzRigOverlayRender();
  if (DZ.meshPaint) dzMeshOverlayRender();   // la rejilla de pesos sigue al zoom y al paneo
  dzMocapRenderCanvasGuide();
}
/* modo dibujo (Tab): oculta menús, paneles, timeline y dock — solo lienzo +
   herramientas, para dibujar sin distracción (como el Tab de Photoshop). */
function dzZenToggle() {
  const dv = $("#designView");
  const on = dv.classList.toggle("dz-zen");
  $("#dzZen").classList.toggle("active", on);
  let exit = $("#dzZenExit");
  if (on && !exit) {
    exit = document.createElement("button");
    exit.id = "dzZenExit"; exit.className = "dz-zen-exit";
    exit.textContent = "✕ salir del modo dibujo (Tab)";
    exit.onclick = dzZenToggle;
    dv.appendChild(exit);
  }
  if (exit) exit.style.display = on ? "block" : "none";
  setTimeout(() => { try { dzFitView(); } catch (e) { /* */ } }, 60);
}
/* girar la VISTA (como girar la hoja para dibujar cómodo — Krita/OpenToonz):
   solo cambia cómo se ve; el dibujo y las coordenadas no se tocan */
function dzRotView(delta) {
  DZ.viewRot = ((DZ.viewRot || 0) + delta) % 360;
  dzApplyZoom();
}
/* ajustar a pantalla DE VERDAD: calcula el zoom para que el lienzo entre
   completo en la mesa de trabajo (antes solo reseteaba a 100%) */
function dzFitView() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  const cont = $("#dzCanvas");
  if (!svg || !cont) return;
  DZ.viewRot = 0; DZ.panX = 0; DZ.panY = 0;
  svg.style.transform = "translate(-50%, -50%) scale(1)";
  const r = svg.getBoundingClientRect(), c = cont.getBoundingClientRect();
  if (r.width > 2 && r.height > 2)
    DZ.zoom = Math.max(0.05, Math.min(4,
      Math.min((c.width - 48) / r.width, (c.height - 48) / r.height)));
  dzApplyZoom();
}
/* ──  Documento: tamaño del lienzo, presets y color de fondo ── */
const DZ_DEFAULT_DOCUMENT = Object.freeze({ width: 1920, height: 1080 });
const DZ_DOC_PRESETS = [
  ["Full HD horizontal 1920×1080", 1920, 1080],
  ["LOW vertical 1020×1080", 1020, 1080],
  ["Full HD vertical 1080×1920", 1080, 1920],
  ["HD horizontal 1280×720", 1280, 720],
  ["4K UHD 3840×2160", 3840, 2160],
  ["Cuadrado 1080×1080 (Instagram)", 1080, 1080],
  ["Cine 2048×858 (2K scope)", 2048, 858],
  ["A4 impresión 2480×3508 (300dpi)", 2480, 3508],
  ["Carta 2550×3300", 2550, 3300],
];

function dzSvgDocumentSize(svg) {
  const raw = String(svg?.getAttribute("viewBox") || "").trim().split(/[ ,]+/).map(Number);
  const aw = parseFloat(svg?.getAttribute("width")), ah = parseFloat(svg?.getAttribute("height"));
  const width = Number.isFinite(raw[2]) && raw[2] > 0 ? raw[2] :
    (Number.isFinite(aw) && aw > 0 ? aw : DZ_DEFAULT_DOCUMENT.width);
  const height = Number.isFinite(raw[3]) && raw[3] > 0 ? raw[3] :
    (Number.isFinite(ah) && ah > 0 ? ah : DZ_DEFAULT_DOCUMENT.height);
  return { x: Number.isFinite(raw[0]) ? raw[0] : 0, y: Number.isFinite(raw[1]) ? raw[1] : 0,
    width: Math.max(16, Math.min(16384, Math.round(width))),
    height: Math.max(16, Math.min(16384, Math.round(height))) };
}

/** Normaliza el SVG sin escalar su contenido. `width/height/viewBox` expresan
 *  una sola resolución lógica y el CSS se limita a mostrarla con zoom. */
function dzNormalizeSvgDocument(svg, requested) {
  if (!svg) return null;
  const own = dzSvgDocumentSize(svg), size = requested || own;
  const width = Math.max(16, Math.min(16384, Math.round(Number(size.width) || own.width)));
  const height = Math.max(16, Math.min(16384, Math.round(Number(size.height) || own.height)));
  const x = Number.isFinite(Number(size.x)) ? Number(size.x) : own.x;
  const y = Number.isFinite(Number(size.y)) ? Number(size.y) : own.y;
  svg.setAttribute("viewBox", `${x} ${y} ${width} ${height}`);
  svg.setAttribute("width", width); svg.setAttribute("height", height);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  ["width", "height", "max-width", "max-height", "aspect-ratio"].forEach((p) => svg.style.removeProperty(p));
  return { x, y, width, height };
}

function dzCurrentDocumentSize() {
  const own = dzSvgDocumentSize($("#dzCanvas")?.querySelector(":scope > svg"));
  if (DZ.doc?.scene) return { x: own.x, y: own.y,
    width: DZ.doc.scene.width, height: DZ.doc.scene.height };
  return own;
}

function dzSyncCanvasDocument(fit = false) {
  const svg = $("#dzCanvas")?.querySelector(":scope > svg");
  if (!svg) return null;
  const size = dzNormalizeSvgDocument(svg, dzCurrentDocumentSize());
  if (fit) requestAnimationFrame(dzFitView);
  if (typeof dzCamOverlay === "function") dzCamOverlay();   // la zona de camara, marcada desde que se abre el documento
  return size;
}

function dzDocumentBackground(svg, size) {
  return [...svg.querySelectorAll("rect")].find((rc) => {
    const w = Math.abs(parseFloat(rc.getAttribute("width")) || 0);
    const h = Math.abs(parseFloat(rc.getAttribute("height")) || 0);
    return w * h >= size.width * size.height * .9;
  });
}

function dzDocModal() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  const size = dzCurrentDocumentSize();
  // el fondo es el rect que cubre (casi) todo el lienzo, si existe
  const bg = dzDocumentBackground(svg, size);
  const bgColor = bg ? dzHex(bg.getAttribute("fill")) || "#ffffff" : "#ffffff";
  openModal(`<h2>Configuración del archivo</h2>
    <div class="sub">Resolución fija del archivo. Cambiar panel, monitor o zoom no modifica estos píxeles.
    Si achicás el documento, el contenido conserva sus coordenadas y puede quedar fuera del encuadre.</div>
    <div class="dz-style-row">
      <span class="dz-hint">Preset</span>
      <select id="docPreset" class="langsel" style="flex:1">
        <option value="">— personalizado —</option>
        ${DZ_DOC_PRESETS.map((p, i) => `<option value="${i}">${p[0]}</option>`).join("")}
      </select>
    </div>
    <div class="dz-style-row">
      <label class="dz-hint" for="docW">Ancho</label><input type="number" id="docW" class="dz-win" style="width:82px" value="${size.width}" min="16" max="16384">
      <button class="ghost" id="docSwap" title="Intercambiar ancho y alto" aria-label="Intercambiar ancho y alto">↔</button>
      <label class="dz-hint" for="docH">Alto</label><input type="number" id="docH" class="dz-win" style="width:82px" value="${size.height}" min="16" max="16384">
      <output id="docRatio" class="dz-hint" aria-live="polite"></output>
    </div>
    <div class="dz-style-row">
      <span class="dz-hint">Fondo</span><input type="color" id="docBg" value="${bgColor}">
      <label class="dz-hint" style="display:flex;align-items:center;gap:4px">
        <input type="checkbox" id="docNoBg" ${bg ? "" : "checked"}> sin fondo (transparente)</label>
    </div>
    <div class="m-actions">
      <button class="ghost" id="mCancel">Cancelar</button>
      <button class="primary" id="docGo">Aplicar</button>
    </div>`);
  const ratio = () => {
    const w = Math.max(1, +$("#docW").value || 1), h = Math.max(1, +$("#docH").value || 1);
    $("#docRatio").textContent = `${(w / h).toFixed(3)}:1`;
    const i = DZ_DOC_PRESETS.findIndex((p) => p[1] === w && p[2] === h);
    $("#docPreset").value = i >= 0 ? String(i) : "";
  };
  $("#docPreset").onchange = (e) => {
    const p = DZ_DOC_PRESETS[+e.target.value];
    if (p) { $("#docW").value = p[1]; $("#docH").value = p[2]; ratio(); }
  };
  $("#docW").oninput = ratio; $("#docH").oninput = ratio;
  $("#docSwap").onclick = () => {
    const w = $("#docW").value; $("#docW").value = $("#docH").value; $("#docH").value = w; ratio();
  };
  ratio();
  $("#mCancel").onclick = closeModal;
  $("#docGo").onclick = () => {
    const W = Math.max(16, Math.min(16384, Math.round(+$("#docW").value || size.width)));
    const H = Math.max(16, Math.min(16384, Math.round(+$("#docH").value || size.height)));
    const color = $("#docBg").value, noBg = $("#docNoBg").checked;
    closeModal();
    const before = { width: size.width, height: size.height, svg: dzSerialize(svg) };
    if (DZ.doc) DZ.doc.setSize(W, H, { history: false });
    dzNormalizeSvgDocument(svg, { x: size.x, y: size.y, width: W, height: H });
    if (noBg) {
      if (bg) bg.remove();
    } else if (bg) {
      bg.setAttribute("x", size.x); bg.setAttribute("y", size.y);
      bg.setAttribute("width", W); bg.setAttribute("height", H);
      bg.setAttribute("fill", color);
    } else {
      const rc = document.createElementNS(SVGNS, "rect");
      rc.setAttribute("x", size.x); rc.setAttribute("y", size.y);
      rc.setAttribute("width", W); rc.setAttribute("height", H);
      rc.setAttribute("fill", color);
      svg.insertBefore(rc, svg.firstChild);
    }
    const after = { width: W, height: H, svg: dzSerialize(svg) };
    if (!DZ.history) DZ.history = new LOW.core.HistoryManager({ limit: 180 });
    DZ.history.push({ label: "Cambiar tamaño del documento", domain: "document", before, after,
      apply: (_direction, value) => {
        if (DZ.doc) DZ.doc.setSize(value.width, value.height, { history: false });
        dzApplySvgText(value.svg, { documentSize: value });
        dzFitView();
      } });
    dzMarkDirty(); dzBuildLayers(); dzFitView();
    dzSetStatus(` Documento fijo: ${W}×${H} px` + (noBg ? " · fondo transparente" : ""));
  };
}
/* paneo del lienzo: espacio+arrastrar o botón del medio (mano de Toon Boom).
   Devuelve true si el evento era un paneo (los demás handlers lo ignoran). */
function dzPanMaybe(e, force) {
  if (!force && !DZ.spaceDown && e.button !== 1 && (DZ.tool || "select") !== "hand") return false;
  e.preventDefault(); e.stopPropagation();
  const x0 = e.clientX - (DZ.panX || 0), y0 = e.clientY - (DZ.panY || 0);
  const cv = $("#dzCanvas");
  const pid = e.pointerId != null ? e.pointerId : 1;
  cv.style.cursor = "grabbing";
  // El arrastre se sigue con eventos de PUNTERO, no de mouse. Aca se entra por
  // un pointerdown y se hace preventDefault, y eso suprime los eventos de mouse
  // compatibles: con lapiz de tableta el `mouseup` no llegaba NUNCA, el listener
  // quedaba vivo y el lienzo se quedaba pegado al cursor para siempre.
  const move = (ev) => {
    if (ev.pointerId != null && ev.pointerId !== pid) return;
    DZ.panX = ev.clientX - x0; DZ.panY = ev.clientY - y0; dzApplyZoom();
  };
  const soltar = (ev) => {
    if (ev && ev.pointerId != null && ev.pointerId !== pid) return;
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", soltar);
    document.removeEventListener("pointercancel", soltar);
    window.removeEventListener("blur", soltar);
    try { cv.releasePointerCapture(pid); } catch (_) { /* ya estaba libre */ }
    cv.style.cursor = DZ.spaceDown ? "grab" : ((DZ.tool || "select") in DZ_CURSORS ? DZ_CURSORS[DZ.tool || "select"] : "crosshair");
  };
  // con captura, soltar fuera del lienzo tambien termina el paneo
  try { cv.setPointerCapture(pid); } catch (_) { /* WebView sin captura */ }
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", soltar);
  document.addEventListener("pointercancel", soltar);
  window.addEventListener("blur", soltar);   // alt-tab a mitad del arrastre
  return true;
}
function dzZoom(delta) { DZ.zoom = Math.min(4, Math.max(0.2, Math.round((DZ.zoom + delta) * 100) / 100)); dzApplyZoom(); }
/* zoom HACIA UN PUNTO de pantalla (cursor): el punto bajo el mouse queda fijo
   mientras el lienzo crece/achica — comportamiento pro (OpenToonz/Blender).
   Compensa el pan para que el ancla no se corra. factor >1 acerca, <1 aleja. */
function dzZoomAt(factor, clientX, clientY) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) { dzZoom(factor > 1 ? 0.15 : -0.15); return; }
  const z0 = DZ.zoom;
  const z1 = Math.min(6, Math.max(0.1, Math.round(z0 * factor * 100) / 100));
  const k = z1 / z0;
  if (k === 1) return;
  // centro visual actual del lienzo en pantalla (incluye el pan ya aplicado)
  const r = svg.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  // el offset cursorcentro se escala por k; ajusto el pan para cancelar la deriva
  DZ.panX = (DZ.panX || 0) + (clientX - cx) * (1 - k);
  DZ.panY = (DZ.panY || 0) + (clientY - cy) * (1 - k);
  DZ.zoom = z1;
  dzApplyZoom();
}

function dzSelect(el) { el = dzAtomicArtwork(el);
  if (DZ.sel) DZ.sel.classList.remove("dz-sel");
  DZ.sel = el;
  // La multiselección tiene una sola representación: DZ.sel conserva el
  // elemento activo para el inspector, pero ningún hijo dibuja caja propia.
  const multiple = (DZ.multi || []).filter(n => n?.isConnected).length > 1;
  if (!multiple) el.classList.add("dz-sel");
  (DZ.multi || []).forEach(n => n.classList?.remove("dz-msel"));
  // La capa activa persiste aunque después se seleccione una forma: lo próximo
  // que se dibuje debe entrar en la misma capa, no volver al plano general.
  const layer = dzLayerOf(el);
  if (layer) DZ.activeLayer = layer;
  if (DZ.rigMode && !DZ.rigSelectingNode) {
    // Un clic sobre el dibujo elige ARTE, aunque esté vinculado. Sólo el overlay
    // o el árbol eligen un HUESO. Esta distinción evita que Supr borre lo opuesto
    // a lo que el usuario acaba de tocar.
    DZ.rigSelectedId = DZ.doc?.scene.rigNode(el.id) ? el.id : null;
    DZ.rigSelectionSource = "art";
  }
  dzBuildInspector(el);
  dzPositionHandle();
  dzBuildLayers();
  if (DZ.rigMode) dzRigPanelSync();
  dzStyleSync(el);
  dzLayerToolsSync(el);
  dzPivotMark();
  // modo comentario: el dock ahora apunta SOLO a este elemento
  $("#dzPrompt").placeholder = `💬 Comentario sobre <${el.tagName.toLowerCase()}> — LOW edita SOLO ese elemento`;
}
function dzDeselect() {
  if (DZ.sel) { DZ.sel.classList.remove("dz-sel"); DZ.sel = null; }
  dzClearMulti();
  $("#dzProps").hidden = true; $("#dzEmpty").hidden = false;
  $("#dzHandle").hidden = true; $("#dzPin").hidden = true;
  const box = $("#dzSelBox"); if (box) box.hidden = true;
  const rot = $("#dzRotate"); if (rot) rot.hidden = true;
  const pv = $("#dzPivot"); if (pv) pv.hidden = true;
  dzBuildLayers();
  $("#dzPrompt").placeholder = "Pedile un cambio a LOW… ej: «hacé el título más grande y centralo» · o un comando: O, AR, MA, REFENT";
}
/* ubica el tirador de resize (esquina inferior-derecha) y el pin de comentario
   (esquina superior-izquierda) sobre el elemento seleccionado */
function dzPositionHandle() {
  const h = $("#dzHandle"), pin = $("#dzPin"), rot = $("#dzRotate"), box = $("#dzSelBox");
  h.hidden = true;                             // la caja PS reemplaza al tirador único
  if (!DZ.sel) { pin.hidden = true; if (rot) rot.hidden = true; if (box) box.hidden = true; return; }
  try {
    const cvRect = $("#dzCanvas").getBoundingClientRect();
    const pack = (DZ.multi || []).length > 1 ? DZ.multi.filter(n => n?.isConnected) : [DZ.sel];
    let left, top, width, height, angle = 0, topCenter, up = { x: 0, y: -1 };
    if (pack.length === 1) {
      const el = pack[0], lb = el.getBBox(), m = el.getScreenCTM();
      const point = (x, y) => {
        const p = el.ownerSVGElement.createSVGPoint(); p.x = x; p.y = y;
        return p.matrixTransform(m);
      };
      const p0 = point(lb.x, lb.y), px = point(lb.x + lb.width, lb.y), py = point(lb.x, lb.y + lb.height);
      const vx = { x: px.x - p0.x, y: px.y - p0.y }, vy = { x: py.x - p0.x, y: py.y - p0.y };
      left = p0.x - cvRect.left; top = p0.y - cvRect.top;
      width = Math.max(1, Math.hypot(vx.x, vx.y)); height = Math.max(1, Math.hypot(vy.x, vy.y));
      angle = Math.atan2(vx.y, vx.x) * 180 / Math.PI;
      topCenter = { x: p0.x + vx.x / 2, y: p0.y + vx.y / 2 };
      const vl = Math.max(1, Math.hypot(vy.x, vy.y)); up = { x: -vy.x / vl, y: -vy.y / vl };
    } else {
      const rects = pack.map(n => n.getBoundingClientRect());
      const l = Math.min(...rects.map(r => r.left)), t = Math.min(...rects.map(r => r.top));
      const r = Math.max(...rects.map(r => r.right)), b = Math.max(...rects.map(r => r.bottom));
      left = l - cvRect.left; top = t - cvRect.top; width = Math.max(1, r - l); height = Math.max(1, b - t);
      topCenter = { x: (l + r) / 2, y: t };
    }
    if (box) {
      box.style.left = left + "px"; box.style.top = top + "px";
      box.style.width = width + "px"; box.style.height = height + "px";
      box.style.transformOrigin = "0 0";
      box.style.transform = angle ? `rotate(${angle}deg)` : "none"; dzCursoresDeCaja(box, angle);   // la flecha gira con la forma
      box.hidden = false;
      const info = pack.length === 1 ? dzCornerInfo(pack[0]) : null;
      const widgets = [...document.querySelectorAll("#dzSelBox .dz-corner-widget")];
      if (info) {
        const pos = {
          tl:[info.r[0] / info.w * width, info.r[0] / info.h * height],
          tr:[width - info.r[1] / info.w * width, info.r[1] / info.h * height],
          br:[width - info.r[2] / info.w * width, height - info.r[2] / info.h * height],
          bl:[info.r[3] / info.w * width, height - info.r[3] / info.h * height]
        };
        widgets.forEach(w => { const p = pos[w.dataset.corner]; w.style.left = Math.max(12,Math.min(width-12,p[0])) + "px"; w.style.top = Math.max(12,Math.min(height-12,p[1])) + "px"; w.hidden = false; });
      } else widgets.forEach(w => { w.hidden = true; });
    }
    // El globo de comentario permanente era el botón de «tres puntos» que
    // ensuciaba cada selección. Los comentarios siguen en el panel contextual.
    pin.hidden = true;
    if (rot) {
      rot.style.left = (topCenter.x + up.x * 22 - cvRect.left) + "px";
      rot.style.top = (topCenter.y + up.y * 22 - cvRect.top) + "px";
      rot.hidden = false;
    }
  } catch (e) { pin.hidden = true; if (rot) rot.hidden = true; if (box) box.hidden = true; }
}

/* resize desde cualquiera de los 8 tiradores, anclado al tirador OPUESTO
   (transformación libre de Photoshop). hx,hy ∈ {-1,0,1}. */
function dzBoxHandleDown(e, hx, hy) {
  if (!DZ.sel) return;
  const selectedPack = (DZ.multi || []).filter(n => n?.isConnected);
  if (selectedPack.length > 1) return dzMultiScaleDown(e, hx, hy, selectedPack);
  e.preventDefault(); e.stopPropagation();
  const pointerId = e.pointerId;
  dzSnapshot();
  const el = DZ.sel;
  let lb = null; try { lb = el.getBBox(); } catch (err) { /* sin bbox */ }
  if (!lb) return;
  const inv = el.getScreenCTM().inverse();
  const local = ev => {
    const p = el.ownerSVGElement.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY;
    return p.matrixTransform(inv);
  };
  const start = local(e), geo = dzEscalaCapturar(el);   // se escala la GEOMETRIA, no el elemento: una transform escala tambien el trazo
  const w0 = Math.max(1, lb.width), h0 = Math.max(1, lb.height);
  const T = LOW.drawing.transforms;
  const consolidated = el.transform?.baseVal?.consolidate();
  const base = consolidated ? T.multiply(T.identity(), consolidated.matrix) : T.identity();
  // ancla LOCAL = tirador opuesto (si agarro la derecha, fijo la izquierda)
  const axL = hx > 0 ? lb.x : hx < 0 ? lb.x + lb.width : lb.x + lb.width / 2;
  const ayL = hy > 0 ? lb.y : hy < 0 ? lb.y + lb.height : lb.y + lb.height / 2;
  const anchorParent = T.point(base, { x:axL, y:ayL });
  const corner = hx !== 0 && hy !== 0;
  const move = (ev) => {
    if (ev.pointerId !== pointerId) return;
    const p = local(ev);
    const dx = (p.x - start.x) * hx, dy = (p.y - start.y) * hy;
    let kx = hx ? Math.max(0.05, (w0 + dx) / w0) : 1;
    let ky = hy ? Math.max(0.05, (h0 + dy) / h0) : 1;
    // esquina: proporcional por defecto; Shift = deformar libre
    if (corner && !ev.shiftKey) { const k = Math.max(kx, ky); kx = ky = k; }
    if (!dzEscalaGeometrica(el, geo, kx, ky, axL, ayL)) el.setAttribute("transform", T.attr(T.rigidScale(base, kx, ky, anchorParent)));
    dzPositionHandle();
  };
  const up = (ev) => {
    if (ev.pointerId !== pointerId) return;
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    dzBuildInspector(el); dzMarkDirty();
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
}

/* ══ rigging (pivotes ): fija el eje de rotación de un elemento/parte del
   cuerpo — el posado cutout de Toon Boom (peg pivots). El pivote se guarda
   en data-pivot y la rotación gira alrededor de él. ══ */
function dzPivotClick(e) {
  // A QUIÉN se le pone el pivote. Manda lo que está ELEGIDO —el hueso del panel
  // o la pieza de la mesa—, no lo que haya bajo el dedo: el pivote de un brazo
  // va en el hombro, y ahí abajo lo que hay es el torso. Antes se lo llevaba el
  // torso, y el brazo seguía girando por el medio como si el clic no hubiera
  // pasado. Con nada elegido se mantiene el comportamiento de siempre: la pieza
  // que está debajo.
  const elegido = (DZ.rigMode && dzRigSelectedNode()) || null;
  const p = dzToUser(e.clientX, e.clientY);
  if (elegido) {
    dzSnapshot();
    if (e.altKey) {
      DZ.doc.setRigPivot(elegido.id, null);
      dzRigNodeElement(elegido)?.removeAttribute("data-pivot");
      dzMarkDirty(); dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender();
      return dzSetStatus(`Pivote de «${elegido.id}» quitado — vuelve al centro`);
    }
    DZ.doc.setRigPivot(elegido.id, p);
    dzRigNodeElement(elegido)?.setAttribute("data-pivot", `${Math.round(p.x)} ${Math.round(p.y)}`);
    dzMarkDirty(); dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender();
    return dzSetStatus(`Pivote de «${elegido.id}» puesto acá · ahora gira desde este punto · Alt+clic lo quita`);
  }
  // Dentro del armado, un pivote pertenece al HUESO, no a la pieza SVG que
  // casualmente quedó debajo del lápiz. Crear nodos desde acá era la causa de
  // los pivotes duplicados y hacía imposible entender qué se estaba editando.
  if (DZ.rigMode) {
    return dzSetStatus("Elegí primero un hueso del alambre · después hacé clic donde debe articular");
  }
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const dentro = el && el.closest && el.closest("#dzCanvas svg:not(#dzRigOverlay)") && !el.closest("g.dz-onion");
  if (!dentro) {
    // Antes esto era un return mudo: el clic no hacía nada y no había forma de
    // saber por qué.
    return dzSetStatus("Ahí no hay ninguna pieza · elegí primero la pieza o el hueso, o hacé clic encima del dibujo");
  }
  let target = el;
  const grp = el.closest && el.closest('#dzCanvas svg > g:not(.dz-onion):not([data-low-art]), #dzCanvas svg > g[data-low-art] > g:not(.dz-onion)');   // en un .low el grupo vive en su plano
  if (grp && !e.altKey) target = grp;            // en un rig, la parte suele ser un grupo
  if (target.tagName.toLowerCase() === "svg") return;
  dzSnapshot();
  if (e.altKey && target.hasAttribute("data-pivot")) {
    const targetId = target.id;
    target.removeAttribute("data-pivot");
    if (DZ.doc && targetId && DZ.doc.scene.rigNode(targetId)) DZ.doc.setRigPivot(targetId, null);
    const live = targetId && $("#dzCanvas").querySelector(":scope > svg")?.querySelector("#" + CSS.escape(targetId));
    dzSelect(live || target); dzMarkDirty();
    dzSetStatus(" Pivote quitado — la rotación vuelve al centro");
    return;
  }
  const targetId = target.id;
  target.setAttribute("data-pivot", `${Math.round(p.x)} ${Math.round(p.y)}`);
  if (DZ.doc && targetId) { DZ.doc.ensureRigNode(targetId); DZ.doc.setRigPivot(targetId, p); }
  const live = targetId && $("#dzCanvas").querySelector(":scope > svg")?.querySelector("#" + CSS.escape(targetId));
  dzSelect(live || target); dzMarkDirty();
  if (DZ.rigMode) { dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender(); dzMeshOverlayRender(); }
  dzSetStatus(" Pivote fijado — rotá con la manija  y gira desde acá (hombro, codo, cadera…). Alt+clic lo quita.");
}
function dzPivotMark() {
  const m = $("#dzPivot");
  if (!m) return;
  const nodePivot = DZ.doc && DZ.sel?.id && DZ.doc.scene.rigNode(DZ.sel.id)?.pivot;
  const pv = DZ.sel && DZ.sel.getAttribute && DZ.sel.getAttribute("data-pivot");
  if ((!pv && !nodePivot) || !$("#dzCanvas").querySelector(":scope > svg")) { m.hidden = true; return; }
  const [px, py] = nodePivot ? [nodePivot.x, nodePivot.y] : pv.split(/[\s,]+/).map(Number);
  const sp = dzToScreen(px, py);
  m.style.left = sp.x + "px"; m.style.top = sp.y + "px";
  m.hidden = false;
}

/* rotación (manija  arriba de la selección): gira alrededor del PIVOTE si
   el elemento tiene uno (rig cutout) o del centro si no; Shift ajusta de a
   15°. Reemplaza SOLO el rotate() agregado por este mismo arrastre. */
function dzRotateDown(e) {
  if (!DZ.sel) return;
  const selectedPack = (DZ.multi || []).filter(n => n?.isConnected);
  if (selectedPack.length > 1) return dzMultiRotateDown(e, selectedPack);
  e.preventDefault(); e.stopPropagation();
  const pointerId = e.pointerId;
  dzSnapshot();
  const el = DZ.sel;
  let lb; try { lb = el.getBBox(); } catch (_) { return; }
  const c = { x: lb.x + lb.width / 2, y: lb.y + lb.height / 2 };
  let pivotUser = null;
  const pv = el.getAttribute("data-pivot");
  if (pv) {
    const [px, py] = pv.split(/[\s,]+/).map(Number);
    // data-pivot pertenece al lienzo/escena, no al sistema local del elemento.
    if (!isNaN(px) && !isNaN(py)) pivotUser = { x:px, y:py };
  }
  const T = LOW.drawing.transforms;
  const consolidated = el.transform?.baseVal?.consolidate();
  const base = consolidated ? T.multiply(T.identity(), consolidated.matrix) : T.identity();
  const originalTransform = el.getAttribute("transform");
  // El centro y el puntero se llevan al PADRE de la forma. Antes el ángulo se
  // medía en pantalla y se agregaba un rotate() en coordenadas locales: con
  // escala/rotación previa eso deformaba la pieza y hasta invertía el gesto.
  const parentCTM = el.parentElement?.getScreenCTM?.();
  if (!parentCTM) return;
  const invParent = parentCTM.inverse();
  let centerParent = T.point(base, c);
  if (pivotUser) {
    const rootPoint = el.ownerSVGElement.createSVGPoint();
    rootPoint.x = pivotUser.x; rootPoint.y = pivotUser.y;
    const rootScreen = rootPoint.matrixTransform(el.ownerSVGElement.getScreenCTM());
    centerParent = rootScreen.matrixTransform(invParent);
  }
  const centerScreenPoint = el.ownerSVGElement.createSVGPoint();
  centerScreenPoint.x = centerParent.x; centerScreenPoint.y = centerParent.y;
  const centerScreen = centerScreenPoint.matrixTransform(parentCTM);
  const startScreen = { x:e.clientX, y:e.clientY };
  const move = (ev) => {
    if (ev.pointerId !== pointerId) return;
    let deg = T.screenRotationDelta(startScreen, {x:ev.clientX,y:ev.clientY}, centerScreen, parentCTM);
    if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
    deg = Math.round(deg * 10) / 10;
    el.setAttribute("transform", T.attr(T.rigidRotate(base, deg, centerParent)));
    dzPositionHandle();
  };
  const up = (ev) => {
    if (ev.pointerId !== pointerId) return;
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    if (ev.type === "pointercancel") {
      if (originalTransform == null) el.removeAttribute("transform");
      else el.setAttribute("transform", originalTransform);
      dzPositionHandle();
      return;
    }
    dzMarkDirty(); dzBuildInspector(el);
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
}

/* botón "Diseño" de la barra: reabre el diseño actual, o crea un lienzo nuevo
   para que se vean las herramientas aunque no haya un SVG abierto todavía */
async function designEntry() {
  if (DZ.path) { $("#designView").hidden = false; return; }
  const r = await api.new_design();
  if (r && r.error) return sysMsg(" " + r.error);
  if (r && r.path) {
    try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
    await openDesign(r.path);
    await dzDocInit();
    await dzEnsureAnimationWorkspace();
    try { dzFitView(); } catch (e) { /* */ }
    dzSetStatus(" Página en blanco lista — dibujá con las herramientas de la izquierda o pedile un diseño a LOW abajo.  cambia el tamaño del lienzo.");
  }
}

/* convierte coordenadas de pantalla a unidades de usuario del SVG (respeta
   viewBox y el zoom CSS, porque usa la matriz real de pantalla) */
function dzToUser(clientX, clientY) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  const pt = svg.createSVGPoint(); pt.x = clientX; pt.y = clientY;
  return pt.matrixTransform(svg.getScreenCTM().inverse());
}

/* la inversa: de coordenadas del dibujo a píxeles de pantalla. Usa la misma
   matriz del SVG, así respeta zoom, paneo y rotación de la vista sin repetir
   esas cuentas a mano (que es donde siempre se descalibra). */
function dzFromUser(x, y) {
  const svg = $("#dzCanvas") && $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return null;
  const m = svg.getScreenCTM();
  if (!m) return null;
  const pt = svg.createSVGPoint(); pt.x = x; pt.y = y;
  return pt.matrixTransform(m);
}

/* mousedown en el lienzo: selecciona el elemento y prepara arrastre para mover */
/* paneles/UI flotante DENTRO de #dzCanvas: sus clics NO deben iniciar dibujo ni
   selección (antes el lienzo hacía preventDefault y se comía los inputs  "los
   valores del papel cebolla no cambian" + trazos fantasma) */
const DZ_UI_SEL = ".dz-onionpanel,.dz-zpanel,.dz-xsheet,.dz-tlgrid,.dz-disc," +
  ".dz-pendbg,.dz3d-gizmo,.dz3d-zbar,.dz3d-zhandle,.dz3d-rothandle,.dz-rulers," +
  ".dz-selbox,.dz-cam,.dz-rig-overlay,.dz-mesh-overlay,#dzCam,.bien2d,.dz-warp,#dzComposition3D";   // overlays de edición, bienvenida, jaula y Composición (capturar el puntero ahí le robaba el clic a su barra)
function dzOnUiPanel(e) {
  return e.target && e.target.closest && e.target.closest(DZ_UI_SEL);
}
function dzCapturePointer(e) {
  try { $("#dzCanvas")?.setPointerCapture?.(e.pointerId); } catch (_) { /* WebView sin captura */ }
}
function dzPointerDown(e) {
  if (dzOnUiPanel(e)) return;   // clic en un panel flotante: no seleccionar
  dzReleaseFocus();
  if (dzPanMaybe(e)) return;                           // espacio/botón medio: panear
  if (e.target.id === "dzHandle" || e.target.id === "dzRotate") return;   // tiradores propios
  if (e.target.closest && e.target.closest("#dzCam")) return;             // la cámara maneja lo suyo
  if (!["select", "direct"].includes(DZ.tool || "select")) return;   // otras: pointer events
  if (e.isPrimary === false) return;
  // PUNTERÍA: el navegador acierta sólo donde hay PINTURA, así que una forma
  // sin relleno no existe para el puntero en su interior y el clic caía en lo
  // de atrás. dzHitTest prueba la GEOMETRÍA de adelante hacia atrás. Ver
  // ui/drawing/hit-test.js.
  let el = (typeof dzHitTest === "function" && dzHitTest(e.clientX, e.clientY)) || e.target;
  if (!el || el === $("#dzCanvas") || el.tagName.toLowerCase() === "svg" || dzIsCanvasBackground(el)) { dzMarqueeStart(e); return; }
  if (el.closest && el.closest("g.dz-onion")) { dzDeselect(); return; }
  if (el.closest && el.closest("[data-locked]")) { dzDeselect(); return; }   // capa bloqueada 🔒
  // clic dentro de un grupo real (<g> guardado): seleccionar el GRUPO (como
  // Illustrator); doble clic entraría al hijo — acá con Shift+clic alcanza
  const grp = el.closest && el.closest('#dzCanvas svg > g:not(.dz-onion):not([data-low-art]), #dzCanvas svg > g[data-low-art] > g:not(.dz-onion)');   // en un .low el grupo vive en su plano
  if (grp && DZ.tool !== "direct") el = grp; el = dzAtomicArtwork(el); // generated brush marks stay together
  e.preventDefault();
  dzCapturePointer(e);
  const pointerId = e.pointerId;
  // Shift+clic: sumar/sacar de la selección múltiple (para agrupar/alinear/mover juntos)
  DZ.multi = DZ.multi || [];
  // En FK Shift+arrastrar pertenece al rig: rota la pieza sobre su pivote.
  const rigShiftRotate = !!(DZ.rigMode && DZ.rigSubmode === "fk" && el.id
    && DZ.doc?.scene.rigNode(el.id));
  const yaElegido = e.shiftKey && !rigShiftRotate && (DZ.multi.includes(el) || DZ.sel === el);   // Shift sobre lo elegido: arrastrar lo mueve en línea; un clic sin mover lo saca (como Illustrator)
  if (e.shiftKey && !rigShiftRotate && !yaElegido) {
    let pack = DZ.multi.length > 1 ? DZ.multi.slice() : (DZ.sel ? [DZ.sel] : []);
    const i = pack.indexOf(el);
    if (i >= 0) pack.splice(i, 1); else pack.push(el);
    pack = [...new Set(pack)].filter(n => n?.isConnected);
    DZ.multi = pack.length > 1 ? pack : [];
    if (pack.length) dzSelect(pack.includes(el) ? el : pack[pack.length - 1]); else dzDeselect();
    dzSetStatus(pack.length > 1 ? " " + pack.length + " elementos seleccionados — Ctrl+G agrupa, arrastrá para moverlos juntos" : "");
  }
  // clic normal sobre algo fuera de la multi  limpiarla
  if (DZ.multi.length && !DZ.multi.includes(el)) dzClearMulti();
  if (el !== DZ.sel) dzSelect(el);
  const start = dzToUser(e.clientX, e.clientY);
  let pack = (DZ.multi.length > 1 && DZ.multi.includes(el)) ? DZ.multi.slice() : [el];
  let bases = pack.map(n => ({ n, base: dzReadPos(n) }));
  let moved = false;
  // referencias de alineación: se calculan UNA vez al empezar el gesto (leer
  // getBoundingClientRect de todo el dibujo en cada pointermove arrastraría)
  const alignRefs = dzAlignRefs(pack);
  const alignBase = (() => {
    const bs = dzSelBounds(pack);
    return { x1: Math.min(...bs.map(b => b.x1)), y1: Math.min(...bs.map(b => b.y1)),
             x2: Math.max(...bs.map(b => b.x2)), y2: Math.max(...bs.map(b => b.y2)) };
  })();
  //  modo rig + pieza con nombre: el arrastre POSA (clave), no toca el dibujo.
  // Grabando (🎥): el arrastre ES la actuación — se muestrea con su tiempo real.
  let rigDrag = null;
  let rigFrame = dzRigCur();
  // En FK, arrastrar la pieza en la mesa POSA solo con la herramienta «Posar»
  // (o durante la grabación del titiritero); con «Seleccionar» el arrastre es
  // el normal (mover el arte, no crear clave).
  const rigRecNow = DZ.perf && DZ.perf.rec;
  if (DZ.rigMode && DZ.rigSubmode === "fk" && (DZ.rigTool === "pose" || rigRecNow) && pack.length === 1 && el.id) {
    const recNow = rigRecNow;
    rigFrame = recNow ? 1 + ((e.timeStamp || performance.now()) - recNow.t0) / 1000 * recNow.fps : dzRigCur();
    // La pieza de arte puede tener un id distinto del hueso (bindRigElement):
    // resolvemos el HUESO por elementId para posar la cadena correcta, no crear
    // un nodo fantasma con el id del <path>/<g>.
    const boneId = dzRigNodeIdOfElement(el.id) || el.id;
    const rigNode = DZ.doc && DZ.doc.scene.rigNode(boneId);
    const pv = rigNode?.pivot ? DZ.doc.scene.rigWorldPoint(rigNode.id, rigFrame, rigNode.pivot) : dzRigPivotOf(el);
    rigDrag = { id: boneId, pv,
                k0: dzRigLocalAt(boneId, rigFrame) || { x: 0, y: 0, r: 0, s: 1 },
                a0: Math.atan2(start.y - pv.y, start.x - pv.x) };
    if (recNow) { recNow.active = boneId; recNow.take[boneId] = recNow.take[boneId] || []; }
  }
  // ⏹ grabación armada: este arrastre ES la actuación — muestrear el gesto
  let rec = null;
  if (DZ.rec && DZ.rec.armed) {
    const path = dzElPath(el);
    if (path) {
      rec = { el, path, samples: [[0, 0, 0]], t0: e.timeStamp || performance.now(), last: [0, 0] };
      dzSetStatus("⏹ GRABANDO el movimiento… soltá para terminar");
    }
  }
  const move = (ev) => {
    if (ev.pointerId !== pointerId) return;
    const p = dzToUser(ev.clientX, ev.clientY);
    let dx = p.x - start.x, dy = p.y - start.y; if (ev.shiftKey && !rigDrag) [dx, dy] = LOW.drawing.selection.moverEnLinea(dx, dy);   // Shift: sobre su línea (0°/45°/90°), como Illustrator; en el rig Shift rota
    if (!moved && Math.abs(dx) + Math.abs(dy) < 1) return;
    if (!moved && !rigDrag) {
      dzSnapshot();                                    // primer movimiento real
      if (ev.altKey) {
        pack = dzDuplicatePackForDrag(pack);
        bases = pack.map(n => ({ n, base: dzReadPos(n) }));
        el = pack[pack.length - 1];
      }
    }
    moved = true;
    if (rigDrag) {
      let pose;
      if (ev.shiftKey) {                       // bastón del títere: rotar desde el pivote
        const a = Math.atan2(p.y - rigDrag.pv.y, p.x - rigDrag.pv.x);
        pose = { ...rigDrag.k0, r: (rigDrag.k0.r || 0) + (a - rigDrag.a0) * 180 / Math.PI };
      } else {
        const local = dzRigParentDelta(rigDrag.id, dx, dy, rigFrame);
        pose = { ...rigDrag.k0, x: rigDrag.k0.x + local.x, y: rigDrag.k0.y + local.y };
      }
      DZ.rigLivePose = { [rigDrag.id]: pose };
      dzRigApplyLive(rigFrame, DZ.rigLivePose);
      rigDrag.pose = pose;
      const rec = DZ.perf && DZ.perf.rec;
      if (rec) {
        rec.livePose = pose;
        rec.take[rigDrag.id].push({ t: ((ev.timeStamp || performance.now()) - rec.t0) / 1000,   // la hora del gesto, no la de atenderlo
          x: pose.x, y: pose.y, r: pose.r || 0,
          sx: pose.sx == null ? (pose.s == null ? 1 : pose.s) : pose.sx,
          sy: pose.sy == null ? (pose.s == null ? 1 : pose.s) : pose.sy });
      }
    } else {
      // GUÍAS DE ALINEACIÓN: si un borde o el centro de lo que arrastrás queda
      // casi a la altura del de otro objeto (o del lienzo), se imanta y se
      // dibuja la línea. Con Alt se ignora, para poder colocar algo libre.
      let ax = 0, ay = 0;
      if (!ev.altKey && !ev.shiftKey && alignRefs) {   // con Shift manda la línea: el imán de alineación la torcería
        const r = dzAlignAdjust(alignBase, alignRefs, dx, dy);
        ax = r.ax; ay = r.ay;
        dzAlignRender(r.lineas);
      } else dzAlignRender(null);
      bases.forEach(b => dzWritePos(b.n, b.base, dx + ax, dy + ay));
    }
    if (rec) { rec.last = [dx, dy]; rec.samples.push([dx, dy, (ev.timeStamp || performance.now()) - rec.t0]); }   // la hora del gesto
    dzPositionHandle();
  };
  const up = (ev) => {
    if (ev.pointerId !== pointerId) return;
    dzAlignClear();   // las guías de alineación viven solo durante el gesto
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    if (rigDrag && DZ.perf && DZ.perf.rec) {
      DZ.perf.rec.active = null; DZ.perf.rec.livePose = null; // vuelve al replay de su pista
    } else if (moved && rigDrag && rigDrag.pose) {
      if (DZ.rigAutoKey === false) {
        dzRigPanelSync();
        dzSetStatus(" Pose de prueba en F" + dzRigCur() + " · Enter clava, Esc descarta");
      } else {
        DZ.rigLivePose = null;
        dzRigSetKey(rigDrag.id, dzRigCur(), rigDrag.pose);
        dzSetStatus(" pose clavada en el cuadro " + dzRigCur() + " (Shift al arrastrar = rotar)");
      }
    }
    if (moved) { dzBuildInspector(el); if (!rigDrag) dzMarkDirty(); } else if (yaElegido) LOW.drawing.selection.sacarDeLaSeleccion(el);
    if (rec && moved) dzRecFinish(rec);
    else if (rec) { DZ.rec = { armed: true }; }        // no arrastró: sigue armada
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
}

function dzMultiRotateDown(e, pack) {
  e.preventDefault(); e.stopPropagation(); dzSnapshot();
  const pointerId=e.pointerId, rects=pack.map(n=>n.getBoundingClientRect());
  const sx=(Math.min(...rects.map(r=>r.left))+Math.max(...rects.map(r=>r.right)))/2;
  const sy=(Math.min(...rects.map(r=>r.top))+Math.max(...rects.map(r=>r.bottom)))/2;
  const T=LOW.drawing.transforms, startScreen={x:e.clientX,y:e.clientY};
  const bases=pack.map(n=>{
    const consolidated=n.transform?.baseVal?.consolidate();
    const base=consolidated?T.multiply(T.identity(),consolidated.matrix):T.identity();
    const parentCTM=n.parentElement?.getScreenCTM?.();
    if(!parentCTM)return null;
    const p=n.ownerSVGElement.createSVGPoint();p.x=sx;p.y=sy;
    return {n,base,center:p.matrixTransform(parentCTM.inverse()),parentCTM};
  }).filter(Boolean);
  const move=ev=>{
    if(ev.pointerId!==pointerId)return;
    bases.forEach(({n,base,center,parentCTM})=>{
      let deg=T.screenRotationDelta(startScreen,{x:ev.clientX,y:ev.clientY},{x:sx,y:sy},parentCTM);
      if(ev.shiftKey)deg=Math.round(deg/15)*15; deg=Math.round(deg*10)/10;
      n.setAttribute("transform",T.attr(T.rigidRotate(base,deg,center)));
    });
    dzPositionHandle();
  };
  const up=ev=>{if(ev.pointerId!==pointerId)return;document.removeEventListener("pointermove",move);document.removeEventListener("pointerup",up);document.removeEventListener("pointercancel",up);dzMarkDirty();dzBuildLayers();};
  document.addEventListener("pointermove",move);document.addEventListener("pointerup",up);document.addEventListener("pointercancel",up);
}

function dzMultiScaleDown(e, hx, hy, pack) {
  e.preventDefault(); e.stopPropagation(); dzSnapshot();
  const pointerId=e.pointerId, rects=pack.map(n=>n.getBoundingClientRect());
  const sr={left:Math.min(...rects.map(r=>r.left)),top:Math.min(...rects.map(r=>r.top)),
    right:Math.max(...rects.map(r=>r.right)),bottom:Math.max(...rects.map(r=>r.bottom))};
  const anchorScreen={x:hx>0?sr.left:hx<0?sr.right:(sr.left+sr.right)/2,
    y:hy>0?sr.top:hy<0?sr.bottom:(sr.top+sr.bottom)/2};
  const start={x:e.clientX,y:e.clientY}, w=Math.max(1,sr.right-sr.left), h=Math.max(1,sr.bottom-sr.top);
  const T=LOW.drawing.transforms;
  const bases=pack.map(n=>{
    const consolidated=n.transform?.baseVal?.consolidate();
    const base=consolidated?T.multiply(T.identity(),consolidated.matrix):T.identity();
    const parentCTM=n.parentElement?.getScreenCTM?.();
    if(!parentCTM)return null;
    const p=n.ownerSVGElement.createSVGPoint();p.x=anchorScreen.x;p.y=anchorScreen.y;
    return {n,base,anchor:p.matrixTransform(parentCTM.inverse()),geo:consolidated?null:dzEscalaCapturar(n)};
  }).filter(Boolean), corner=hx!==0&&hy!==0;
  const move=ev=>{
    if(ev.pointerId!==pointerId)return;
    let kx=hx?Math.max(.05,1+(ev.clientX-start.x)*hx/w):1;
    let ky=hy?Math.max(.05,1+(ev.clientY-start.y)*hy/h):1;
    if(corner&&!ev.shiftKey){const k=Math.max(kx,ky);kx=ky=k;}
    bases.forEach(({n,base,anchor,geo})=>{ if(!dzEscalaGeometrica(n,geo,kx,ky,anchor.x,anchor.y)) n.setAttribute("transform",T.attr(T.rigidScale(base,kx,ky,anchor))); });
    dzPositionHandle();
  };
  const up=ev=>{if(ev.pointerId!==pointerId)return;document.removeEventListener("pointermove",move);document.removeEventListener("pointerup",up);document.removeEventListener("pointercancel",up);dzMarkDirty();dzBuildLayers();};
  document.addEventListener("pointermove",move);document.addEventListener("pointerup",up);document.addEventListener("pointercancel",up);
}
function dzUniqueCloneIds(root) {
  const nodes = [root, ...root.querySelectorAll("[id]")];
  nodes.forEach(n => {
    if (!n.id) return;
    const base = n.id.replace(/_copia(?:_\d+)?$/, ""); let id = base + "_copia", i = 2;
    while (document.getElementById(id)) id = base + "_copia_" + i++;
    n.id = id;
  });
}
function dzDuplicatePackForDrag(pack) {
  const copies = pack.map(source => {
    const clone = source.cloneNode(true); dzUniqueCloneIds(clone);
    source.parentNode.insertBefore(clone, source.nextSibling); return clone;
  });
  dzClearMulti(); DZ.multi = copies.slice();
  dzSelect(copies[copies.length - 1]);
  dzSetStatus(" Copia creada · soltá para ubicarla");
  return copies;
}
function dzClearMulti() {
  (DZ.multi || []).forEach(n => n.classList && n.classList.remove("dz-msel"));
  DZ.multi = [];
  if (DZ.sel?.isConnected) DZ.sel.classList.add("dz-sel");
}

function dzIsCanvasBackground(el) {
  if (!el || el.tagName?.toLowerCase() !== "rect") return false;
  if (el.hasAttribute("data-low-page")) return true;
  const svg = el.parentElement;
  if (!svg || svg.tagName?.toLowerCase() !== "svg") return false;
  const vb = (svg.getAttribute("viewBox") || "").trim().split(/\s+/).map(Number);
  return vb.length === 4 && (+el.getAttribute("x") || 0) === vb[0] && (+el.getAttribute("y") || 0) === vb[1]
    && Math.abs((+el.getAttribute("width") || 0) - vb[2]) < .01
    && Math.abs((+el.getAttribute("height") || 0) - vb[3]) < .01;
}

/* ── selección por marquee (arrastrar un rectángulo en el fondo del lienzo) ──
   Como Illustrator: en cualquier dirección elige lo que su TRAZO toca. Shift
   suma; Alt elige sólo lo que queda entero adentro. Ver drawing/selection.js. */
function dzMarqueeStart(e) {
  e.preventDefault();
  const pointerId = e.pointerId;
  const cv = $("#dzCanvas");
  const cvRect = cv.getBoundingClientRect();
  const x0 = e.clientX, y0 = e.clientY;
  const box = document.createElement("div");
  box.className = "dz-marquee";
  cv.appendChild(box);
  let moved = false;
  const draw = (ev) => {
    if (ev.pointerId !== pointerId) return;
    const l = Math.min(x0, ev.clientX), t = Math.min(y0, ev.clientY);
    const w = Math.abs(ev.clientX - x0), h = Math.abs(ev.clientY - y0);
    box.style.left = (l - cvRect.left) + "px"; box.style.top = (t - cvRect.top) + "px";
    box.style.width = w + "px"; box.style.height = h + "px";
    if (w + h > 3) moved = true;
  };
  const up = (ev) => {
    if (ev.pointerId !== pointerId) return;
    document.removeEventListener("pointermove", draw);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    box.remove();
    if (ev.type === "pointercancel") return;
    if (!moved) { if (!ev.shiftKey) dzDeselect(); return; }   // clic simple  deseleccionar
    const mode = LOW.drawing.selection.marqueeMode(x0, ev.clientX, ev.altKey);
    dzMarqueeSelect(Math.min(x0, ev.clientX), Math.min(y0, ev.clientY),
                    Math.max(x0, ev.clientX), Math.max(y0, ev.clientY),
                    ev.shiftKey, mode);
  };
  document.addEventListener("pointermove", draw);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
}
function dzMarqueeSelect(l, t, r, b, additive, mode = "touching") {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  const direct = [...svg.children].filter(n => !n.hasAttribute("data-low-art"));
  const art = [...svg.querySelectorAll(':scope > g[data-low-art] > *')];
  const kids = [...direct, ...art].filter(n =>
    !DZ_SKIP_TAGS.includes(n.tagName.toLowerCase()) &&
    !(n.classList && (n.classList.contains("dz-onion") || n.classList.contains("dz-penui"))) &&
    !n.hasAttribute("data-locked") && n.getAttribute("display") !== "none" && !dzIsCanvasBackground(n));
  if (!additive) dzClearMulti();
  else if ((DZ.multi || []).length < 2 && DZ.sel?.isConnected) DZ.multi = [DZ.sel];
  DZ.multi = DZ.multi || [];
  kids.forEach(el => {
    let bb; try { bb = el.getBoundingClientRect(); } catch (e) { return; }
    if (!bb.width && !bb.height) return;
    const hit = LOW.drawing.selection.marqueeHit(bb,
      { left:l, top:t, right:r, bottom:b }, mode, el);   // con el elemento: toca su TRAZO, no su caja (como Illustrator)
    if (hit && !DZ.multi.includes(el)) DZ.multi.push(el);
  });
  DZ.multi = [...new Set(DZ.multi)].filter(n => n?.isConnected);
  if (DZ.multi.length > 1) {
    dzSelect(DZ.multi[DZ.multi.length - 1]);   // el "activo" es el último; la multi manda al mover
    dzSetStatus(" " + DZ.multi.length + " elemento(s) seleccionado(s) — Ctrl+G agrupa · Shift suma · Alt: sólo lo que queda entero adentro");
  } else if (DZ.multi.length === 1) {
    const only = DZ.multi[0]; DZ.multi = []; dzSelect(only); dzSetStatus("1 elemento seleccionado");
  } else { dzDeselect(); dzSetStatus("Nada en el rango"); }
}

/* Dos planos de arte por nivel: Color siempre debajo y Línea encima. */
function dzArtEnsure(svg) {
  if (!svg) return null;
  let colour = svg.querySelector(':scope > g[data-low-art="colour"]');
  let line = svg.querySelector(':scope > g[data-low-art="line"]');
  let changed = false;
  if (!colour) { colour = document.createElementNS("http://www.w3.org/2000/svg", "g"); colour.setAttribute("data-low-art", "colour"); colour.setAttribute("aria-label", "Color"); changed = true; }
  if (!line) { line = document.createElementNS("http://www.w3.org/2000/svg", "g"); line.setAttribute("data-low-art", "line"); line.setAttribute("aria-label", "Línea"); changed = true; }
  if (!colour.parentNode) svg.appendChild(colour);
  if (!line.parentNode) svg.appendChild(line);
  [...svg.children].filter(n => n !== colour && n !== line && !DZ_SKIP_TAGS.includes(n.tagName.toLowerCase())
    && !dzIsCanvasBackground(n) && !(n.classList?.contains("dz-onion") || n.classList?.contains("dz-penui")))
    .forEach(n => { line.appendChild(n); changed = true; });
  if (colour.nextSibling !== line) svg.insertBefore(colour, line);
  return { colour, line, changed };
}
function dzArtHost(svg, mode) {
  const arts = dzArtEnsure(svg); if (!arts) return svg;
  if (!mode && DZ.activeLayer?.isConnected && svg.contains(DZ.activeLayer) &&
      DZ.activeLayer.tagName?.toLowerCase() === "g") return DZ.activeLayer;
  return (mode || DZ.artMode || "line") === "colour" ? arts.colour : arts.line;
}
function dzArtAppend(svg, el, mode) { dzArtHost(svg, mode).appendChild(el); return el; }
function dzLayerOf(el) {
  if (!el?.closest) return null;
  return el.matches?.('g[data-low-layer],g[data-low-art]') ? el :
    el.closest('g[data-low-layer],g[data-low-art]');
}
function dzArtSetMode(mode) {
  DZ.artMode = mode === "colour" ? "colour" : "line";
  const arts = dzArtEnsure($("#dzCanvas").querySelector(":scope > svg"));
  DZ.activeLayer = DZ.artMode === "colour" ? arts?.colour : arts?.line;
  if (arts?.changed) { dzMarkDirty(); dzBuildLayers(); }
  dzToolOptsRender(); dzSetStatus(DZ.artMode === "line" ? "Plano Línea activo — el contorno queda arriba" : "Plano Color activo — pintás debajo del contorno");
}
function dzArtMoveSelection(mode) {
  const svg = $("#dzCanvas").querySelector(":scope > svg"), pack = DZ.multi?.length > 1 ? DZ.multi.slice() : (DZ.sel ? [DZ.sel] : []);
  if (!svg || !pack.length) return dzSetStatus("Seleccioná uno o más elementos primero");
  dzSnapshot(); const host = dzArtHost(svg, mode); pack.forEach(n => host.appendChild(n));
  DZ.artMode = mode; dzMarkDirty(); dzBuildLayers(); dzPositionHandle(); dzToolOptsRender();
  dzSetStatus(pack.length + (mode === "line" ? " elemento(s) movidos a Línea" : " elemento(s) movidos a Color (debajo del contorno)"));
}

/* posición base de un elemento según su tipo (para mover con el mouse) */
function dzReadPos(el) {
  const T=LOW.drawing.transforms, consolidated=el.transform?.baseVal?.consolidate();
  const base=consolidated?T.multiply(T.identity(),consolidated.matrix):T.identity();
  const root=el.ownerSVGElement?.getScreenCTM?.(), parent=el.parentElement?.getScreenCTM?.();
  let rootToParent=T.identity();
  if(root&&parent) rootToParent=T.multiply(parent.inverse(),root);
  return { mode:"matrix", base, rootToParent };
}
function dzWritePos(el, base, dx, dy) {
  const T=LOW.drawing.transforms;
  el.setAttribute("transform",T.attr(T.rigidTranslate(base.base,{x:dx,y:dy},base.rootToParent)));
}

/* Tirador de escala único para cualquier elemento. El gesto se mide en pantalla
   y se aplica como una matriz rígida en el padre; así una forma ya rotada sigue
   al puntero y nunca cambia su geometría interna. Shift habilita escala libre. */
function dzHandleDown(e) {
  if (!DZ.sel) return;
  e.preventDefault(); e.stopPropagation();
  dzCapturePointer(e);
  const pointerId = e.pointerId;
  dzSnapshot();
  const el = DZ.sel;
  const T = LOW.drawing.transforms;
  const originalTransform = el.getAttribute("transform");
  const consolidated = el.transform?.baseVal?.consolidate();
  const base = consolidated ? T.multiply(T.identity(), consolidated.matrix) : T.identity();
  const start = { x:e.clientX, y:e.clientY };
  const bb = el.getBoundingClientRect();
  const w0 = Math.max(1, bb.right - bb.left), h0 = Math.max(1, bb.bottom - bb.top);
  const parentCTM = el.parentElement?.getScreenCTM?.();
  if (!parentCTM) return;
  const ap = el.ownerSVGElement.createSVGPoint(); ap.x = bb.left; ap.y = bb.top;
  const anchorParent = ap.matrixTransform(parentCTM.inverse());
  const move = (ev) => {
    if (ev.pointerId !== pointerId) return;
    const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
    const deform = ev.shiftKey;
    let kx = Math.max(0.05, 1 + dx / w0), ky = Math.max(0.05, 1 + dy / h0);
    if (!deform) { const k = Math.max(0.05, Math.min(kx, ky)); kx = ky = k; }
    el.setAttribute("transform", T.attr(T.rigidScale(base, kx, ky, anchorParent)));
    dzPositionHandle();
  };
  const up = (ev) => {
    if (ev?.pointerId != null && ev.pointerId !== pointerId) return;
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    if (ev.type === "pointercancel") {
      if (originalTransform == null) el.removeAttribute("transform");
      else el.setAttribute("transform", originalTransform);
      dzPositionHandle();
      return;
    }
    dzBuildInspector(el); dzMarkDirty();
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
}

function dzDeleteSelected() {
  if (!DZ.sel && !(DZ.multi || []).length) return dzSetStatus("Elegí con la flecha lo que querés borrar");   // antes volvía callado: «apreté y no pasó nada»
  dzSnapshot();
  const activeWillDisappear = DZ.activeLayer &&
    ((DZ.multi || []).includes(DZ.activeLayer) || DZ.sel === DZ.activeLayer || DZ.sel?.contains?.(DZ.activeLayer));
  if ((DZ.multi || []).length > 1) { DZ.multi.forEach(n => n.remove()); DZ.multi = []; DZ.sel = null; }
  else if (DZ.sel) { DZ.sel.remove(); DZ.sel = null; }
  if (activeWillDisappear || !DZ.activeLayer?.isConnected) DZ.activeLayer = null;
  $("#dzHandle").hidden = true; $("#dzPin").hidden = true;
  const rot = $("#dzRotate"); if (rot) rot.hidden = true;
  $("#dzProps").hidden = true; $("#dzEmpty").hidden = false;
  dzMarkDirty(); dzBuildLayers();
}
function dzDeleteContext() {
  const rigNode = DZ.rigMode && DZ.rigSelectionSource === "rig" && dzRigSelectedNode();
  if (rigNode) {
    if (DZ.rigSubmode !== "build") {
      dzSetStatus(`«${rigNode.id}» es un hueso · pasá a Construir para eliminarlo sin borrar el dibujo`);
      return true;
    }
    dzRigRemoveSelected(); return true;
  }
  if (DZ.sel || (DZ.multi || []).length) {
    dzDeleteSelected(); return true;
  }
  return false;
}

/* ══ agrupar (Ctrl+G) / desagrupar (Ctrl+Shift+G): como Illustrator ══ */
function dzGroupSel(unwrap) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  if (unwrap) {
    const g = DZ.sel;
    if (!g || g.tagName.toLowerCase() !== "g") return dzSetStatus(" Seleccioná un grupo para desagrupar");
    dzSnapshot();
    const parent = g.parentNode;
    // si el grupo tiene transform, los hijos lo heredan individualmente
    const tr = g.getAttribute("transform");
    [...g.children].forEach(ch => {
      if (tr) ch.setAttribute("transform", tr + " " + (ch.getAttribute("transform") || ""));
      parent.insertBefore(ch, g);
    });
    g.remove(); DZ.sel = null;
    dzDeselect(); dzMarkDirty(); dzBuildLayers();
    dzSetStatus(" Desagrupado");
    return;
  }
  const pack = ((DZ.multi || []).length > 1 ? DZ.multi.slice() : (DZ.sel ? [DZ.sel] : []))
    .filter(n => n?.isConnected);
  if (pack.length < 2) return dzSetStatus(" Shift+clic para seleccionar varios elementos y agruparlos");
  const parents = [...new Set(pack.map(n => n.parentNode))];
  if (parents.length !== 1) return dzSetStatus("Mové los elementos a la misma capa antes de agruparlos");
  dzSnapshot();
  const g = document.createElementNS(SVGNS, "g");
  // el grupo nace donde está el elemento más al frente (mantiene el orden z)
  const parent = parents[0];
  const inDom = [...parent.children].filter(n => pack.includes(n));
  if (inDom.length < 2) return dzSetStatus("No encontré dos objetos agrupables en esta capa");
  parent.insertBefore(g, inDom[inDom.length - 1].nextSibling);
  inDom.forEach(n => { n.classList.remove("dz-msel"); g.appendChild(n); });
  // Una carpeta con nombre: un <g> anonimo en la lista es una fila muda que no
  // se puede buscar ni nombrar, y el panel se vuelve ilegible en cuanto hay
  // dos. Se numera segun cuantas carpetas haya ya, y el doble clic la renombra.
  if (!g.id) {
    const yaHay = svg.querySelectorAll('g[id^="grupo_"]').length;
    g.id = "grupo_" + (yaHay + 1);
  }
  DZ.multi = [];
  dzSelect(g); dzMarkDirty(); dzBuildLayers();
  dzSetStatus("Carpeta \u00ab" + g.id + "\u00bb con " + inDom.length +
    " elementos \u00b7 el tri\u00e1ngulo la pliega \u00b7 Ctrl+Shift+G desagrupa");
}

/* ══ importar imagen como referencia/calco (nivel de imagen de OpenToonz) ══ */
async function dzImportImage() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  const r = await api.import_ref_image();
  if (!r || r.cancel) return;
  if (r.error) return sysMsg(" " + r.error);
  dzSnapshot();
  const vb = (svg.getAttribute("viewBox") || "0 0 1080 1080").split(/\s+/).map(Number);
  const el = document.createElementNS(SVGNS, "image");
  el.setAttribute("href", r.data);
  const tam = await dzImagenTamano(r.data, vb);   // ui/drawing/imagenes.js: entera en la hoja, con su proporción y su ALTO
  el.setAttribute("x", tam.x); el.setAttribute("y", tam.y); el.setAttribute("width", tam.w); el.setAttribute("height", tam.h);
  el.setAttribute("preserveAspectRatio", "xMidYMid meet");
  el.setAttribute("opacity", "0.5");                 // media transparencia: para calcar
  dzArtAppend(svg, el);
  dzSelect(el); dzMarkDirty(); dzBuildLayers();
  dzSetStatus("📷 " + (r.name || "imagen") + " importada al 50% de opacidad para calcar — subile la opacidad en el panel si la querés sólida");
}

/* ── rasterizado (Promise sobre window.rasterizeSVG que usa __raster) ── */
function dzRasterize(svgText, maxPx) {
  return new Promise((resolve, reject) => {
    try { window.rasterizeSVG(svgText, maxPx || 1024); } catch (e) { return reject(e); }
    let n = 0;
    const t = setInterval(() => {
      const r = window.__raster;
      if (r && r !== "PENDING") {
        clearInterval(t);
        if (typeof r === "string" && r.startsWith("data:image")) resolve(r);
        else reject(new Error(typeof r === "string" ? r.replace(/^ERR:/, "") : "raster falló"));
      } else if (++n > 100) { clearInterval(t); reject(new Error("timeout rasterizando")); }
    }, 80);
  });
}

/* ── modal simple para pedir un texto dentro del estudio de diseño ── */
function dzPromptModal(title, ph, def) {
  return new Promise(resolve => {
    openModal(`<h2>${title}</h2>
      <textarea id="dzPrIn" class="cmp-field" rows="3" spellcheck="false" placeholder="${(ph || "").replace(/"/g, "&quot;")}">${String(def || "").replace(/&/g, "&amp;").replace(/</g, "&lt;")}</textarea>
      <div class="m-actions"><button class="ghost" id="dzPrX">Cancelar</button>
      <button class="primary" id="dzPrOk">Aceptar</button></div>`);
    setTimeout(() => { const i = $("#dzPrIn"); if (i) i.focus(); }, 30);
    $("#dzPrX").onclick = () => { closeModal(); resolve(null); };
    $("#dzPrOk").onclick = () => { const v = $("#dzPrIn").value.trim(); closeModal(); resolve(v); };
  });
}

/* ── Diálogos orgánicos (reemplazan a confirm()/alert() del navegador, que en
   pywebview salen como chrome del SO y rompen el diseño; el confirm() nativo
   además congela el renderer). Mismo lenguaje visual que dzPromptModal. ── */
/** Escape y el clic fuera cierran el modal por su cuenta, sin pasar por los
    botones: sin esto la promesa quedaba pendiente para siempre y el flujo que
    la esperaba se colgaba en silencio. Devuelve una funcion para soltar el
    vigia cuando el cierre SI viene de un boton. */
function dzModalDismiss(alCerrar) {
  const overlay = $("#overlay");
  if (!overlay) return () => {};
  const obs = new MutationObserver(() => { if (overlay.hidden) { obs.disconnect(); alCerrar(); } });
  obs.observe(overlay, { attributes: true, attributeFilter: ["hidden"] });
  return () => obs.disconnect();
}
function dzConfirmModal(mensaje, opts = {}) {
  const esc = s => String(s == null ? "" : s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const ok = opts.ok || "Aceptar", cancel = opts.cancel || "Cancelar";
  const primary = opts.danger ? "primary danger" : "primary";
  return new Promise(resolve => {
    openModal(`${opts.title ? `<h2>${esc(opts.title)}</h2>` : ""}
      <p class="m-msg">${esc(mensaje)}</p>
      <div class="m-actions"><button class="ghost" id="dzCfX">${esc(cancel)}</button>
      <button class="${primary}" id="dzCfOk">${esc(ok)}</button></div>`);
    setTimeout(() => { const b = $("#dzCfOk"); if (b) b.focus(); }, 30);
    const soltar = dzModalDismiss(() => resolve(false));
    $("#dzCfX").onclick = () => { soltar(); closeModal(); resolve(false); };
    $("#dzCfOk").onclick = () => { soltar(); closeModal(); resolve(true); };
  });
}

/* Aviso simple (reemplaza alert()): un solo botón, se puede esperar. */
function dzNotice(mensaje, title) {
  const esc = s => String(s == null ? "" : s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  return new Promise(resolve => {
    openModal(`${title ? `<h2>${esc(title)}</h2>` : ""}
      <p class="m-msg">${esc(mensaje)}</p>
      <div class="m-actions"><button class="primary" id="dzNoOk">Entendido</button></div>`);
    setTimeout(() => { const b = $("#dzNoOk"); if (b) b.focus(); }, 30);
    const soltar = dzModalDismiss(() => resolve());
    $("#dzNoOk").onclick = () => { soltar(); closeModal(); resolve(); };
  });
}

/* ── RECV-02 de la matriz ───────────────────────────────────────────────────
   Tras un cierre inesperado, el trabajo recuperable NO se carga ni se descarta
   en silencio: se ofrecen las tres salidas de la matriz —Recuperar, Comparar y
   Descartar— con la hora del punto y la última operación a la vista. Comparar
   muestra las dos versiones dibujadas, que es la única forma honesta de elegir.
   Cerrar el diálogo sin elegir CONSERVA el punto: cancelar no puede ser una
   manera silenciosa de perder trabajo.
   Devuelve "recover" | "discard" | "keep". */
function dzRecoveryDecide(path, discoSvg, recovery) {
  return new Promise(resolve => {
    const esc = t => String(t == null ? "" : t).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
    const meta = recovery.metadata || {};
    const cuando = new Date(recovery.savedAt || Date.now());
    const hora = isNaN(cuando) ? "hora desconocida" : cuando.toLocaleString();
    const kb = n => Math.max(1, Math.round((n || 0) / 1024)) + " KB";
    const detalle = [meta.op ? "última operación: " + meta.op : null,
      meta.frame ? "cuadro " + meta.frame : null,
      meta.tool ? "herramienta " + meta.tool : null].filter(Boolean).join(" · ");
    const nombre = dzDocumentTabName(path);
    let soltar = () => {};
    const terminar = valor => { soltar(); closeModal(); resolve(valor); };

    const acciones = `<div class="m-actions">
        <button class="ghost danger" id="dzRcDiscard">Descartar</button>
        <button class="ghost" id="dzRcCompare">Comparar</button>
        <button class="primary" id="dzRcRecover">Recuperar</button></div>`;

    const cablear = () => {
      soltar = dzModalDismiss(() => resolve("keep"));
      $("#dzRcRecover").onclick = () => terminar("recover");
      $("#dzRcDiscard").onclick = () => terminar("discard");
      const comparar = $("#dzRcCompare");
      if (comparar) comparar.onclick = () => { soltar(); pintarComparacion(); };
      const volver = $("#dzRcBack");
      if (volver) volver.onclick = () => { soltar(); pintarResumen(); };
    };

    const pintarResumen = () => {
      openModal(`<h2>Hay trabajo sin guardar</h2>
        <p class="m-msg">«${esc(nombre)}» tiene cambios que no llegaron al disco.
        Punto de recuperación del ${esc(hora)}${detalle ? " · " + esc(detalle) : ""}.</p>
        <p class="dz-rc-sizes">En disco ${esc(kb(discoSvg.length))} · recuperado ${esc(kb(recovery.content.length))}</p>
        ${acciones}`);
      cablear();
    };

    const pintarComparacion = () => {
      openModal(`<h2>Comparar versiones</h2>
        <div class="dz-rc-compare">
          <figure><figcaption>En disco · ${esc(kb(discoSvg.length))}</figcaption><div class="dz-rc-pane" id="dzRcDisk"></div></figure>
          <figure><figcaption>Recuperado · ${esc(hora)} · ${esc(kb(recovery.content.length))}</figcaption><div class="dz-rc-pane" id="dzRcMem"></div></figure>
        </div>
        <div class="m-actions">
          <button class="ghost" id="dzRcBack">Volver</button>
          <button class="ghost danger" id="dzRcDiscard">Descartar</button>
          <button class="primary" id="dzRcRecover">Recuperar</button></div>`);
      // Se dibujan de verdad las dos versiones: comparar tamaños no alcanza
      // para decidir cuál es el trabajo que uno quiere conservar.
      const pintar = (id, texto) => { const caja = $(id); if (caja) caja.innerHTML = texto; };
      pintar("#dzRcDisk", discoSvg);
      pintar("#dzRcMem", recovery.content);
      cablear();
    };

    pintarResumen();
  });
}

/* ── generar FONDO con IA y mandarlo al fondo del eje z ── */
async function dzGenBg() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return dzSetStatus("Abrí o creá un diseño primero");
  const prompt = await dzPromptModal("Generar fondo con IA",
    "describí el fondo (ej: cielo al atardecer con nubes suaves, estilo acuarela)");
  if (!prompt) return;
  dzSetStatus(" Generando fondo con IA…");
  const r = await api.gen_background(prompt, "1024x1024");
  if (!r || r.error) return dzSetStatus(" " + ((r && r.error) || "no se pudo generar el fondo"));
  dzSnapshot();
  const vb = (svg.getAttribute("viewBox") || "0 0 1080 1080").split(/\s+/).map(Number);
  const el = document.createElementNS(SVGNS, "image");
  el.setAttribute("href", r.data);
  el.setAttribute("x", vb[0]); el.setAttribute("y", vb[1]);
  el.setAttribute("width", vb[2]); el.setAttribute("height", vb[3]);
  el.setAttribute("preserveAspectRatio", "xMidYMid slice");
  el.setAttribute("data-bg", "1");
  svg.insertBefore(el, svg.firstChild);        // AL FONDO del eje z (detrás de todo)
  dzMarkDirty(); dzBuildLayers();
  dzSetStatus(" Fondo generado y enviado al fondo del lienzo (eje z)" +
              (r.used ? " · " + r.used : ""));
}

/* ── vectorizar: raster (imagen importada/generada)  trazos SVG editables ── */
async function dzVectorize() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return dzSetStatus("Abrí o creá un diseño primero");
  // usar la imagen seleccionada, o la primera <image> del lienzo
  let img = (DZ.sel && DZ.sel.tagName && DZ.sel.tagName.toLowerCase() === "image")
    ? DZ.sel : svg.querySelector("image");
  let href;
  if (img) {
    href = img.getAttribute("href") ||
      img.getAttributeNS("http://www.w3.org/1999/xlink", "href");
  } else {
    // no hay imagen en el lienzo  elegir un archivo (p.ej. el PNG que generó
    // el agente). Antes esto solo funcionaba con imágenes ya importadas.
    dzSetStatus("Elegí la imagen a vectorizar (el PNG generado, un boceto…)");
    const r = await api.import_ref_image();
    if (!r || r.cancel) return dzSetStatus("");
    if (r.error) return dzSetStatus(" " + r.error);
    href = r.data;
  }
  if (!href) return dzSetStatus("La imagen no tiene datos para vectorizar");
  openModal(`<h2>Calcar a vectores</h2>
    <div class="sub">Convierte la imagen en trazos SVG editables siguiendo sus
    líneas y colores. «Líneas» calca solo el trazo (tinta) — ideal para bocetos,
    line-art y dibujos complejos; «Color» arma formas planas por color, como un
    póster serigrafiado.</div>
    <div class="krow"><label>Modo</label>
      <select id="vzMode" class="langsel">
        <option value="contorno" selected>Contorno (animación) — trazos largos y unificados, sin puntitos</option>
        <option value="lineas">Líneas — sigue el trazo del dibujo (tinta)</option>
        <option value="color">Color — formas planas por color</option>
      </select>
      <label class="soc-l2">Detalle</label>
      <select id="vzDetail" class="langsel">
        <option value="low">Bajo (simple)</option>
        <option value="medium">Medio</option>
        <option value="high" selected>Alto (complejo)</option>
      </select></div>
    <div class="krow"><label>Fondo</label>
      <label class="agchk"><input type="checkbox" id="vzBg" checked>
        quitar el fondo antes de calcar (detecta el color de las esquinas,
        como la varita mágica de Photoshop)</label></div>
    <div class="krow"><label>Tolerancia</label>
      <input type="range" id="vzTol" min="4" max="96" value="32" style="flex:1"
        title="Cuánto puede variar el color del fondo para ser eliminado">
      <span class="dz-hint" id="vzTolLbl">32</span></div>
    <div class="krow"><label>Referencia</label>
      <label class="agchk"><input type="checkbox" id="vzKeep">
        conservar la imagen original debajo (semitransparente, para seguir
        calcando encima)</label></div>
    <div class="m-actions">
      <button class="ghost" id="mCancel">Cancelar</button>
      <button class="primary" id="vzGo">Calcar</button>
    </div>`);
  $("#mCancel").onclick = closeModal;
  $("#vzTol").oninput = e => { $("#vzTolLbl").textContent = e.target.value; };
  $("#vzGo").onclick = async () => {
    const mode = $("#vzMode").value, detail = $("#vzDetail").value;
    const rmBg = $("#vzBg").checked, tol = +$("#vzTol").value;
    const keep = $("#vzKeep").checked;
    closeModal();
    dzSetStatus(mode === "lineas"
      ? "🖋 Calcando las líneas del dibujo…"
      : "🖋 Calcando la imagen a formas de color…");
    const r = await api.vectorize_image(href, detail, mode, rmBg, tol);
    if (!r || r.error) return dzSetStatus(" " + ((r && r.error) || "no se pudo vectorizar"));
    let traced;
    try { traced = new DOMParser().parseFromString(r.svg, "image/svg+xml").querySelector("svg"); }
    catch (e) { return dzSetStatus(" el vectorizador devolvió SVG inválido"); }
    if (!traced) return dzSetStatus(" el vectorizador no devolvió SVG");
    const tw = parseFloat(traced.getAttribute("width")) || 512;
    const th = parseFloat(traced.getAttribute("height")) || 512;
    const vb = (svg.getAttribute("viewBox") || "0 0 1080 1080").split(/\s+/).map(Number);
    // si hay imagen fuente, calcar sobre su marco; si no (PNG generado), encajar
    // el calco en el lienzo manteniendo proporción
    let ix, iy, iw, ih;
    if (img) {
      ix = parseFloat(img.getAttribute("x")) || 0; iy = parseFloat(img.getAttribute("y")) || 0;
      iw = parseFloat(img.getAttribute("width")) || tw;
      ih = parseFloat(img.getAttribute("height")) || (iw * th / tw);
    } else {
      const k = Math.min((vb[2] || 1080) / tw, (vb[3] || 1080) / th);
      iw = tw * k; ih = th * k;
      ix = (vb[0] || 0) + ((vb[2] || 1080) - iw) / 2;
      iy = (vb[1] || 0) + ((vb[3] || 1080) - ih) / 2;
    }
    dzSnapshot();
    const g = document.createElementNS(SVGNS, "g");
    g.setAttribute("transform", `translate(${ix} ${iy}) scale(${iw / tw} ${ih / th})`);
    [...traced.childNodes].forEach(n => {
      if (n.nodeType === 1 && n.tagName.toLowerCase() !== "title")
        g.appendChild(document.importNode(n, true));
    });
    if (img) {
      img.parentNode.insertBefore(g, img.nextSibling);
      if (keep) img.setAttribute("opacity", "0.35");   // queda de referencia para calcar
      else img.remove();
    } else {
      svg.appendChild(g);
    }
    dzSelect(g); dzMarkDirty(); dzBuildLayers();
    const n = g.querySelectorAll("path").length;
    dzSetStatus(`🖋 Calco listo: ${n} trazo${n === 1 ? "" : "s"} editable${n === 1 ? "" : "s"}` +
      (keep ? " — la imagen quedó debajo como referencia" : " (reemplazó la imagen)"));
  };
}

/* ── coloreado inteligente / entintado con IA (FLUX Kontext / SiliconFlow) ── */
async function dzColorize() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return dzSetStatus("Abrí o creá un diseño primero");
  const style = await dzPromptModal("Coloreado inteligente (IA)",
    "estilo/paleta (opcional): ej 'colores planos estilo anime, piel cálida, sombreado suave'", "");
  if (style === null) return;
  dzSetStatus(" Rasterizando el lienzo…");
  let png;
  try { png = await dzRasterize(svg.outerHTML, 1280); }
  catch (e) { return dzSetStatus(" No pude rasterizar el lienzo: " + (e.message || e)); }
  dzSetStatus(" Coloreando con IA… (puede tardar)");
  const r = await api.ai_colorize(png, style);
  if (!r || r.error) return dzSetStatus(" " + ((r && r.error) || "no se pudo colorear"));
  dzSnapshot();
  const vb = (svg.getAttribute("viewBox") || "0 0 1080 1080").split(/\s+/).map(Number);
  const el = document.createElementNS(SVGNS, "image");
  el.setAttribute("href", r.data);
  el.setAttribute("x", vb[0]); el.setAttribute("y", vb[1]);
  el.setAttribute("width", vb[2]); el.setAttribute("height", vb[3]);
  el.setAttribute("preserveAspectRatio", "xMidYMid meet");
  el.setAttribute("data-colorized", "1");
  dzArtAppend(svg, el, "colour");             // capa nueva arriba del plano de color
  dzSelect(el); dzMarkDirty(); dzBuildLayers();
  dzSetStatus(" Coloreado con " + (r.used || "IA") +
              " — quedó como capa nueva arriba (movéla, bajale opacidad o borrala)");
}

/* ── paletas profesionales + armonías de color ── */
const DZ_PAL_PRESETS = {
  "Piel (skin tones)": ["#3B2219", "#6E4B3A", "#9C6B4E", "#C68A63", "#E3B18C", "#F3D3B5", "#FBE8D3"],
  "Flat UI": ["#1ABC9C", "#2ECC71", "#3498DB", "#9B59B6", "#34495E", "#F1C40F", "#E67E22", "#E74C3C"],
  "Pastel": ["#FFB5B5", "#FFD8A8", "#FFF3B0", "#C8E7C8", "#B5D8EB", "#D3C0EB", "#F5D0E8"],
  "Material": ["#F44336", "#E91E63", "#9C27B0", "#3F51B5", "#2196F3", "#009688", "#4CAF50", "#FFC107", "#FF9800"],
  "Cine (teal/orange)": ["#0B1A2A", "#123A4B", "#1E6F76", "#2AA198", "#E8A15A", "#D9722B", "#8C3B18"],
  "Tierra (earth)": ["#2E2A20", "#5B4636", "#8A6E4B", "#B49266", "#7A8B5A", "#4E6151", "#C9B79C"],
  "Neón": ["#0D0221", "#FF2A6D", "#FF6AC1", "#05D9E8", "#39FF14", "#F9F871", "#B967FF"],
  "Escala de grises": ["#111111", "#333333", "#555555", "#777777", "#999999", "#BBBBBB", "#DDDDDD", "#FFFFFF"],
};
function dzHexToHsl(hex) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || "");
  if (!m) return null;
  let r = parseInt(m[1], 16) / 255, g = parseInt(m[2], 16) / 255, b = parseInt(m[3], 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0, l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}
function dzHslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x]; else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
  const H = v => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return "#" + H(r) + H(g) + H(b);
}
function dzHarmonies(hex) {
  const hsl = dzHexToHsl(hex); if (!hsl) return [];
  const [h, s, l] = hsl;
  return [
    hex,
    dzHslToHex(h + 180, s, l),                        // complementario
    dzHslToHex(h + 30, s, l), dzHslToHex(h - 30, s, l), // análogos
    dzHslToHex(h + 120, s, l), dzHslToHex(h + 240, s, l), // tríada
    dzHslToHex(h, s, Math.min(0.92, l + 0.18)),        // tinte
    dzHslToHex(h, s, Math.max(0.08, l - 0.18)),        // sombra
  ];
}
function dzSwatchRow(colors) {
  return '<div class="dz-prow">' + colors.map(c =>
    `<span class="dz-psw" data-c="${c}" style="background:${c}" title="${c}"></span>`).join("") + "</div>";
}
function dzPalettePro() {
  const cur = ($("#dzPFill") && $("#dzPFill").value) || "#E5322D";
  let html = `<h2>Paletas profesionales</h2>
    <div class="sub">Clic en un color = agregarlo a la paleta del proyecto (y aplicarlo al relleno).</div>
    <h3 style="margin:10px 0 4px;font-size:12px">Armonías de tu relleno (${cur})</h3>
    ${dzSwatchRow(dzHarmonies(cur))}`;
  for (const [name, cols] of Object.entries(DZ_PAL_PRESETS)) {
    html += `<h3 style="margin:10px 0 4px;font-size:12px">${name}</h3>${dzSwatchRow(cols)}`;
  }
  html += `<div class="m-actions"><button class="ghost" id="dzPalX">Cerrar</button></div>`;
  openModal(html);
  document.querySelectorAll("#modal .dz-psw").forEach(sw => {
    sw.onclick = () => {
      const c = sw.dataset.c;
      const pal = dzPaletteLoad();
      if (!pal.includes(c)) { pal.push(c); dzPaletteSave(pal); dzPaletteRender(); }
      DZ.fillColor = c; if ($("#dzPFill")) $("#dzPFill").value = c;
      dzStyleApply("fill", c);
    };
  });
  $("#dzPalX").onclick = closeModal;
}

/* ══ panel de estilo (relleno/trazo/grosor/opacidad) + paleta del proyecto ══ */
function dzStyleApply(attr, val) {
  const pack = (DZ.multi || []).length > 1 ? DZ.multi : (DZ.sel ? [DZ.sel] : []);
  if (!pack.length) return false;
  dzSnapshot();
  pack.forEach(n => n.setAttribute(attr, val));
  dzMarkDirty(); dzBuildLayers();
  return true;
}
function dzStyleSync(el) {
  // reflejar el estilo del elemento seleccionado en el panel
  const f = $("#dzPFill"), st = $("#dzPStroke"), w = $("#dzDrawW"), op = $("#dzOpacity");
  if (!f) return;
  const cs = getComputedStyle(el);
  const fill = dzHex(el.getAttribute("fill") || cs.fill);
  const stroke = dzHex(el.getAttribute("stroke") || cs.stroke);
  if (fill) f.value = fill;
  if (stroke) st.value = stroke;
  const sw = parseFloat(el.getAttribute("stroke-width") || cs.strokeWidth);
  if (sw) w.value = Math.round(sw);
  const o = el.getAttribute("opacity");
  op.value = o === null ? 100 : Math.round(parseFloat(o) * 100);
  $("#dzOpacityLbl").textContent = op.value + "%";
}
function dzPaletteKey() { return "low.palette." + (S.ws || "global"); }
function dzPaletteLoad() {
  try { return JSON.parse(dzPrefsStorage().getItem(dzPaletteKey()) || "[]"); }
  catch (e) { return []; }
}
function dzPaletteSave(p) {
  try { dzPrefsStorage().setItem(dzPaletteKey(), JSON.stringify(p.slice(0, 24))); } catch (e) { /* */ }
}
function dzPaletteRender() {
  const box = $("#dzPalette");
  if (!box) return;
  // Con la escena abierta, el panel muestra la PALETA DE LA ESCENA: estilos
  // numerados que gobiernan el color de los dibujos. El tacho de colores de
  // antes sigue existiendo para cuando se edita un SVG suelto, sin animacion:
  // ahi no hay escena de la cual sacar una paleta.
  if (DZ.doc && LOW.animation && LOW.animation.PaletteView && dzPalMount()) return;
  const pal = dzPaletteLoad();
  box.innerHTML = "";
  pal.forEach((c, i) => {
    const s = document.createElement("span");
    s.className = "dz-sw"; s.style.background = c; s.title = c;
    s.onclick = (e) => {
      if (e.shiftKey) { DZ.drawColor = c; LOW.colorElegido.poner("ink", c); $("#dzPStroke").value = c; dzStyleApply("stroke", c); }
      else { DZ.fillColor = c; LOW.colorElegido.poner("paint", c); $("#dzPFill").value = c; dzStyleApply("fill", c); }
    };
    s.oncontextmenu = (e) => { e.preventDefault(); pal.splice(i, 1); dzPaletteSave(pal); dzPaletteRender(); };
    box.appendChild(s);
  });
  const add = document.createElement("span");
  add.className = "dz-sw dz-sw-add"; add.textContent = "+";
  add.title = "Guardar el relleno actual en la paleta del proyecto";
  add.onclick = () => {
    const c = $("#dzPFill").value;
    if (!pal.includes(c)) { pal.push(c); dzPaletteSave(pal); dzPaletteRender(); }
  };
  box.appendChild(add);
  // acceso a paletas profesionales + armonías de color
  const pro = document.createElement("span");
  pro.className = "dz-sw dz-sw-pro"; pro.textContent = "";
  pro.title = "Paletas profesionales y armonías de color";
  pro.onclick = dzPalettePro;
  box.appendChild(pro);
}
let DZ_RECOVERY_TIMER = null;
let DZ_DOC_TIMER = null;
function dzMarkDirty() {
  DZ.dirty = true;
  const tab = dzDocumentTabCurrent(); if (tab) { tab.dirty = true; dzDocumentTabsRender(); }
  // Toda edición del lienzo entra al DIBUJO del modelo. Antes solo se volcaba
  // al cambiar de frame: si dibujabas y guardabas sin moverte, ese trazo no
  // llegaba nunca al documento. Con retardo, para no serializar el SVG en cada
  // punto de un trazo.
  clearTimeout(DZ_DOC_TIMER); const deQuien = DZ.doc || null; DZ.docPendiente = deQuien;   // hay un cambio del LIENZO sin volcar, de ESTE documento: Deshacer lo vuelca antes
  DZ_DOC_TIMER = setTimeout(() => { if (DZ.doc && DZ.doc === deQuien) dzDocCommit(); }, 260);   // armado para OTRO documento (o sin ninguno) no vuelca sobre el actual: todo documento nuevo nacía «sin guardar» y con un «Dibujar» fantasma
  clearTimeout(DZ_RECOVERY_TIMER);
  DZ_RECOVERY_TIMER = setTimeout(() => {
    const svg = $("#dzCanvas")?.querySelector(":scope > svg");
    if (svg && DZ.path) window.LOW?.workspace?.recovery?.checkpoint(DZ.path, dzSerialize(svg), {
      frame: DZ.anim ? DZ.anim.idx + 1 : null, tool: DZ.tool || "select"
    });
  }, 320);
}

/* duplicar el elemento seleccionado (con un pequeño corrimiento para verlo) */
function dzDuplicate() {
  if (!DZ.sel) return dzSetStatus("Elegí con la flecha lo que querés duplicar");
  dzSnapshot();
  const c = DZ.sel.cloneNode(true);
  c.classList.remove("dz-sel");
  if (!c.getAttribute("class")) c.removeAttribute("class");
  DZ.sel.parentNode.insertBefore(c, DZ.sel.nextSibling);
  dzWritePos(c, dzReadPos(c), 20, 20);
  dzSelect(c); dzMarkDirty();
}

/* ══ herramientas de dibujo: lápiz , pincel 🖌 (presión de tableta), pluma 🖋 ══
   Usan Pointer Events: una tableta Huion (Windows Ink) manda pointerType "pen"
   con e.pressure real  el pincel modula el grosor con la presión. */
const SVGNS = "http://www.w3.org/2000/svg";
let DRAW = null;   // trazo a mano alzada en curso
let PEN = null;    // pluma vectorial en curso
let RULER = null;  // regla/hilo: {a:{x,y}, el:SVGLineElement|null, vp:[{x,y}]} puntos de fuga
// la guía con Shift (GUIDE_*, _showGuideLine, _hideGuideLine…): ui/drawing/guia-shift.js

// select/direct  "" para que gane el CSS (flecha negra / flecha blanca);
// nodes usa la flecha blanca también (edita puntos de vector)
// lápiz/pincel/pluma = cursor de PUNTO (la mano queda solo para navegar:
// espacio mantenido, botón medio y clic derecho)
const DZ_DOT_CURSOR = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 18 18'%3E%3Ccircle cx='9' cy='9' r='5.5' fill='none' stroke='%23111' stroke-width='1.4'/%3E%3Ccircle cx='9' cy='9' r='1.6' fill='%23111'/%3E%3C/svg%3E\") 9 9, crosshair";
const DZ_CURSORS = { select: "", direct: "", nodes: "", eraser: "cell",
                     dropper: "copy", bucket: "pointer", hand: "grab",
                     pencil: DZ_DOT_CURSOR, brush: DZ_DOT_CURSOR, pen: DZ_DOT_CURSOR,
                     pivot: "crosshair", ruler: "crosshair",
                      inflator: "cell", handler: "ew-resize", iron: "default",
                      pliers: "crosshair", magnet: "cell" };
const DZ_TOOL_CURSOR_ICONS = {
  pencil: "i-pencil", brush: "i-brush", pen: "i-pennib", eraser: "i-eraser",
  dropper: "i-dropper", bucket: "i-bucket", nodes: "i-nodes", ruler: "i-ruler",
  pivot: "i-pivot", inflator: "i-inflate", handler: "i-contour",
  iron: "i-iron", pliers: "i-cut", magnet: "i-magnet"
};

function dzToolCursorHide() {
  const cursor = $("#dzToolCursor");
  if (cursor) cursor.hidden = true;
}
function dzToolCursorMove(e) {
  const tool = DZ.tool || "select";
  const icon = DZ_TOOL_CURSOR_ICONS[tool];
  const cursor = $("#dzToolCursor"), cv = $("#dzCanvas");
  // En Pivotes el esqueleto es un overlay interactivo. Considerarlo un panel
  // ocultaba el cursor propio mientras el CSS también ocultaba el nativo:
  // resultado, el puntero desaparecía justo al intentar colocar el eje.
  const overRigPivot = tool === "pivot" && DZ.rigMode && e.target?.closest?.("#dzRigOverlay");
  if (!cursor || !cv || !icon || (dzOnUiPanel(e) && !overRigPivot)) { dzToolCursorHide(); return; }
  const rect = cv.getBoundingClientRect();
  cursor.style.left = (e.clientX - rect.left + cv.scrollLeft) + "px";
  cursor.style.top = (e.clientY - rect.top + cv.scrollTop) + "px";
  const pressure = e.pointerType === "pen" && e.pressure > 0 ? e.pressure : 1;
  const brushSize = tool === "brush" ? (DZ.drawW || 6) * pressure * (DZ.zoom || 1) :
                    tool === "pencil" ? Math.max(1, (DZ.drawW || 2) * .55 * (DZ.zoom || 1)) : 10;
  cursor.style.setProperty("--tool-size", Math.max(8, Math.min(18, brushSize)) + "px");
  cursor.dataset.tool = tool;
  const use = $("#dzToolCursorUse");
  if (use) { use.setAttribute("href", "#" + icon); use.setAttribute("xlink:href", "#" + icon); }
  cursor.hidden = false;
}
/* ══  Diagnóstico de tableta: registra el flujo REAL de pointer events
   (tipo · pointerId · pointerType · botones · presión · Δpx · Δms) en un panel
   en vivo, para ver qué emite la Huion de verdad en vez de suponerlo. ══ */
function dzPenDebugToggle() {
  DZ.penDebug = !DZ.penDebug;
  let panel = $("#dzPenDbg");
  if (!DZ.penDebug) {
    if (DZ._penDbgFn) {
      document.removeEventListener("pointerdown", DZ._penDbgFn, true);
      document.removeEventListener("pointermove", DZ._penDbgFn, true);
      document.removeEventListener("pointerup", DZ._penDbgFn, true);
      document.removeEventListener("pointercancel", DZ._penDbgFn, true);
      DZ._penDbgFn = null;
    }
    if (DZ._penDbgRawFn) {
      $("#dzCanvas").removeEventListener("pointerrawupdate", DZ._penDbgRawFn);
      DZ._penDbgRawFn = null;
    }
    if (panel) panel.remove();
    dzSetStatus(" Diagnóstico de tableta OFF");
    return;
  }
  panel = document.createElement("div");
  panel.id = "dzPenDbg"; panel.className = "dz-pendbg";
  panel.innerHTML = '<div class="dz-pendbg-h"> tableta — hacé UNA línea y sacá captura <span style="cursor:pointer;float:right;opacity:.7" title="Abrir diagnóstico completo en navegador" onclick="try{api.open_tablet_diag()}catch(e){}">🔗 externo</span></div><div id="dzPenDbgLog"></div>';
  $("#dzCanvas").appendChild(panel);
  const log = $("#dzPenDbgLog");
  let lastT = 0, lastX = 0, lastY = 0, cnt = { down: 0, move: 0, up: 0, cancel: 0, raw: 0 }, buf = [];
  const addRow = (text, color) => {
    const row = document.createElement("div"); row.textContent = text;
    if (color) row.style.color = color;
    log.appendChild(row);
    while (log.childElementCount > 50) log.firstChild.remove();
    $(".dz-pendbg-h").textContent = ` down:${cnt.down} move:${cnt.move} raw:${cnt.raw} up:${cnt.up} cancel:${cnt.cancel||0}`;
  };
  DZ._penDbgFn = (e) => {
    const cv = $("#dzCanvas");
    const onCanvas = cv.contains(e.target) || e.target === cv;
    const t = performance.now();
    const dt = lastT ? Math.round(t - lastT) : 0; lastT = t;
    const dx = Math.round(e.clientX - lastX), dy = Math.round(e.clientY - lastY);
    lastX = e.clientX; lastY = e.clientY;
    const k = e.type.replace("pointer", "");
    cnt[k] = (cnt[k] || 0) + 1;
    const co = (e.getCoalescedEvents && e.getCoalescedEvents().length) || 0;
    const pr = (e.pressure != null) ? e.pressure.toFixed(3) : "-";
    const onCv = onCanvas ? "" : "";
    const line = `${onCv} ${k.padEnd(5)} id${e.pointerId} ${e.pointerType[0]} btn:${e.button} btns:${e.buttons} pr:${pr} tw:${(e.tiltX||0).toFixed(1)} Δ${dx},${dy} ${dt}ms${co?(" c"+co):""}`;
    let color = null;
    if (k === "down") color = "#33B5E8";
    if (k === "up" || k === "cancel") { color = "#F0450E"; try { api.save_tablet_log && api.save_tablet_log(buf.join('\n')); } catch(e){} }
    if (!onCanvas) color = "#666";
    addRow(line, color);
    buf.push(line);
    if (buf.length % 50 === 0) { try { api.save_tablet_log && api.save_tablet_log(buf.join('\n')); } catch(e){} }
    try { api.log_js && api.log_js("[pen] " + line); } catch (err) { /* */ }
  };
  DZ._penDbgRawFn = (e) => {
    cnt.raw = (cnt.raw || 0) + 1;
    const pr = (e.pressure != null) ? e.pressure.toFixed(3) : "-";
    const line = ` raw     id${e.pointerId} ${e.pointerType[0]} btns:${e.buttons} pr:${pr} tw:${(e.tiltX||0).toFixed(1)}`;
    buf.push(line);
    if (buf.length % 50 === 0) { try { api.save_tablet_log && api.save_tablet_log(buf.join('\n')); } catch(e){} }
    addRow(line, "#FFA000");
  };
  document.addEventListener("pointerdown", DZ._penDbgFn, true);
  document.addEventListener("pointermove", DZ._penDbgFn, true);
  document.addEventListener("pointerup", DZ._penDbgFn, true);
  document.addEventListener("pointercancel", DZ._penDbgFn, true);
  $("#dzCanvas").addEventListener("pointerrawupdate", DZ._penDbgRawFn);
  dzSetStatus(" Diagnóstico ON — elegí Pincel, hacé UNA línea y mandame la captura del panel");
}

function dzSetTool(t) {
  if (t !== DZ.tool) dzVectorGestureCancel("tool-change");
  if (t !== "shape" && typeof dzFormaCancelar === "function") dzFormaCancelar("tool-change");
  if (DRAW_TRACK) _drawFinish();
  if (RULER && t !== "ruler") dzRulerClear();
  DZ.tool = t;
  document.querySelectorAll(".dz-toolbtn").forEach(b =>
    b.classList.toggle("active", b.dataset.tool === t));
  const cv = $("#dzCanvas");
  cv.style.cursor = (t in DZ_CURSORS) ? DZ_CURSORS[t] : "crosshair";
  cv.dataset.tool = t;          // el CSS decide el cursor de los hijos del svg
  cv.classList.toggle("tool-cursor-active", !!DZ_TOOL_CURSOR_ICONS[t]);
  dzToolCursorHide();
  if (PEN && t !== "pen") dzPenFinish(true);
  if (t !== "nodes") dzNodesClear();
  // el gotero/balde/nodos trabajan SOBRE la selección o eligiendo elemento: no deseleccionar
  // Las herramientas de edición vectorial trabajan sobre la selección actual.
  // Antes Inflador borraba la selección al activarse y después exigía una:
  // quedaba inutilizable por diseño. Conservamos la selección en toda la mesa.
  if (!["select", "direct", "nodes", "dropper", "bucket", "inflator", "handler",
        "iron", "pliers", "magnet"].includes(t)) dzDeselect();
  dzSbTool(); dzToolOptsRender();
  dz3dApplyToolClass();         // 🔒 solo el plano activo recibe eventos en modo dibujo
  // Si se elige una herramienta desde la barra principal mientras se arma el
  // rig, el overlay debe ceder el puntero. Antes el icono cambiaba pero los
  // agarres invisibles del esqueleto seguían capturando mouse/tableta.
  if (!DZ.rigToolSync && DZ.rigMode && (DZ.rigSubmode || "build") === "build") {
    const rigTool = ({ pencil:"draw", brush:"draw", pen:"draw", eraser:"draw",
      bucket:"draw", iron:"draw", magnet:"draw", pliers:"cut", pivot:"pivot" })[t];
    if (rigTool && DZ.rigTool !== rigTool) dzRigAdoptCanvasTool(rigTool);
  }
}
function dzSwapPaint() {
  const fill = DZ.fillColor || $("#dzPFill")?.value || "#E5322D";
  const stroke = DZ.drawColor || $("#dzPStroke")?.value || "#1a1a1a";
  DZ.fillColor = stroke; DZ.drawColor = fill; LOW.colorElegido.poner("ink", fill); LOW.colorElegido.poner("paint", stroke);
  if ($("#dzPFill")) $("#dzPFill").value = stroke;
  if ($("#dzPStroke")) $("#dzPStroke").value = fill;
  if ($("#toFill")) $("#toFill").value = stroke;
  if ($("#toColor")) $("#toColor").value = fill;
  const pack = (DZ.multi || []).length > 1 ? DZ.multi : (DZ.sel ? [DZ.sel] : []);
  if (pack.length) {
    dzSnapshot();
    pack.forEach(el => {
      const f = el.getAttribute("fill") || "none", s = el.getAttribute("stroke") || "none";
      el.setAttribute("fill", s); el.setAttribute("stroke", f);
    });
    dzMarkDirty(); dzBuildLayers(); dzStyleSync(DZ.sel);
  }
  dzSetStatus("Relleno y contorno intercambiados · Shift+X");
}
/* los clics del lienzo hacen preventDefault (para dibujar/arrastrar), y eso
   BLOQUEA el cambio de foco: si venías de escribir en el chat del dock, el
   foco quedaba preso en el textarea y los atajos "no andaban" (tipeabas al
   chat). Soltarlo explícitamente al tocar el lienzo. */
function dzReleaseFocus() {
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(a.tagName)) a.blur();
}

/* ── presión suavizada: buffer circular de las últimas N muestras.
   OpenToonz usa un track continuo con presión por punto (TThickPoint);
   en la web la presión puede fluctuar frame a frame  media móvil.
   Aplica curva gamma de sensibilidad (OpenToonz V_BrushPressureSensitivity). ── */

function dzCurrentBrush() {
  return window.LOW?.drawing?.brushes?.get?.(DZ.brushPreset || "") || null;
}


/* ═══════════════════════════════════════════════════════════════════════
   SISTEMA DE DIBUJO — v5 (v3.17.7)
   ═══════════════════════════════════════════════════════════════════════
   Un solo track activo. Sin máquinas de estado, sin stitching con timeout.
   Principio: acumular todos los puntos y renderizar. El post-procesado
   (Ramer-Douglas-Peucker + Catmull-Rom) limpia el ruido después.
   
   pointerdown con pointerType==="pen"  SIEMPRE inicia trazo.
   El navegador solo dispara pointerdown con contacto real (spec).
   La presión solo afecta el GROSOR del trazo, no si se dibuja o no.
   ═══════════════════════════════════════════════════════════════════════ */

function _dzDiag(msg, color) {
  const log = $("#dzPenDbgLog");
  if (log) {
    const row = document.createElement("div"); row.textContent = msg;
    if (color) row.style.color = color;
    log.appendChild(row);
    while (log.childElementCount > 60) log.firstChild.remove();
  }
  console.log("[LOW:draw]", msg);
}

let DRAW_TRACK = null;   // UN solo track: { pts, mode, el, pid, devType, _pbuf }
const DZPointerController = window.LOW?.input?.pointerController || null;

function _otDevType(e) {
  if (e.pointerType === "pen") return "pen";
  if (e.pointerType === "eraser") return "eraser";
  return "mouse";
}


function _drawAddPoint(track, x, y, pr, meta = null) {
  const q = { x, y, tiltX: meta?.tiltX || 0, tiltY: meta?.tiltY || 0 }; window.dzCircuito?.("punto", track, q, meta); x = q.x; y = q.y;   // imán de perspectiva, paralelas… (ui/drawing/circuito-trazo.js)
  const last = track.pts[track.pts.length - 1];
  if (track.stabilizer) {
    const stable = track.stabilizer.push({ x, y, pressure: pr || .03 });
    if (!stable) return false;
    x = stable.x; y = stable.y; pr = stable.pressure;
  }
  const dx = x - last[0], dy = y - last[1];
  const d2 = dx * dx + dy * dy;
  // Solo descartar puntos idénticos (mismo pixel). Todo lo demás se dibuja.
  if (d2 < 0.01) return false;
  track._horaMuestra = meta?.timeStamp ?? performance.now(); const smPr = dzSmoothPressure(pr, track);   // filtro por TIEMPO (ui/drawing/presion.js)
  
  ({ x, y } = dzGuiaShift(track, x, y));   // Shift: el primer tramo se pega a 15° (ui/drawing/guia-shift.js)
  
  track.pts.push([x, y, smPr, q.tiltX, q.tiltY, meta?.twist || 0, meta?.timeStamp || performance.now()]);
  if (track.mode !== "pencil" && !window.dzCircuito?.("vivo", track) && !(window.dzPincelVivo && window.dzPincelVivo(track))) {   // el pincel DE VERDAD mientras se dibuja (ui/drawing/pincel-vivo.js); si no, las rayitas
    const seg = document.createElementNS(SVGNS, "path");
    seg.setAttribute("d", `M ${last[0].toFixed(1)} ${last[1].toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)}`);
    seg.setAttribute("stroke-width", Math.max(0.3, (DZ.drawW || 6) * 2 * smPr).toFixed(1));
    track.el.appendChild(seg);
  }
  if (track.mode === "pencil") track.el.setAttribute("d", dzSmoothPath(track.pts));
  return true;
}

function _drawBeginTrack(e, svg) {
  const p = dzToUser(e.clientX, e.clientY);
  const pr = _otPressure(e);
  const dev = _otDevType(e);
  const track = {
    pts: [[p.x, p.y, pr, e.tiltX || 0, e.tiltY || 0, e.twist || 0, e.timeStamp || performance.now()]], mode: DZ.tool, el: null,
    pid: e.pointerId, devType: dev,
    _pbuf: [pr, pr, pr, pr, pr],
    startX: p.x, startY: p.y,
    shiftPressed: e.shiftKey,
    stabilizer: window.LOW?.drawing?.Stabilizer ? new LOW.drawing.Stabilizer({
      strength: Math.min(.72, Math.max(0, (DZ.smooth || 0) / 140)), pressureStrength: .28
    }) : null
  };
  if (track.stabilizer) track.stabilizer.push({ x: p.x, y: p.y, pressure: pr || .03 });
  if (DZ.tool === "pencil") {
    track.el = document.createElementNS(SVGNS, "path");
    track.el.setAttribute("fill", "none");
    track.el.setAttribute("stroke", DZ.drawColor || "#F0450E");
    track.el.setAttribute("stroke-width", DZ.drawW || 6);
    track.el.setAttribute("stroke-linecap", "round");
    track.el.setAttribute("stroke-linejoin", "round");
    dzStyleTag(track.el, "ink");            // el lapiz es LINEA
  } else {
    track.el = document.createElementNS(SVGNS, "g");
    track.el.setAttribute("data-low", "brush");
    track.el.setAttribute("stroke", DZ.drawColor || "#F0450E");
    track.el.setAttribute("fill", "none");
    track.el.setAttribute("stroke-linecap", "round");
    dzStyleTag(track.el, "ink");            // mientras se traza son segmentos
  }
  if ((DZ.drawOpacity || 1) < .999) track.el.setAttribute("opacity", DZ.drawOpacity.toFixed(2));
  dzArtAppend(svg, track.el);
  window.dzCircuito?.("inicio", track, e);   // enganche de AutoCAD, paralelas… (ui/drawing/circuito-trazo.js)
  return track;
}

function _drawCancel(reason = "cancel") {
  const t = DRAW_TRACK; DRAW_TRACK = null;
  if (!t) return;
  t.el?.remove(); window.dzPincelVivoFin?.(t); window.dzCircuito?.("cancelar", t, reason);
  _hideGuideLine();
  _dzDiag("× trazo cancelado: " + reason, "#F59E0B");
}

function _drawFinish() {
  if (!DRAW_TRACK) return;
  const t = DRAW_TRACK; window.dzCircuito?.("antes", t);   // forma rápida, enganche final, perspectiva: con el trazo todavía puesto
  DRAW_TRACK = null; window.dzPincelVivoFin?.(t);   // la vista en vivo se va: queda el trazo final
  try {
    if (DZPointerController && t.gestureToken != null && !DZPointerController.finish(t.gestureToken, t.pid)) {
      window.dzCircuito?.("cancelar", t, "gesto rechazado"); t.el?.remove(); _hideGuideLine(); return;
    }
    if (!window.dzCircuito?.("soltar", t)) _drawCommit(t);   // paralelas se queda con el trazo; si no, el de siempre
  } finally { window.dzCircuito?.("final", t); }
}

function _drawCommit(t) {
  if (t.pts.length === 1 && t.mode === "brush" && dzCurrentBrush()?.engine === "raster") t.pts.push(t.pts[0]); if (t.pts.length < 2) { if (t.el) t.el.remove(); return; }   // un TOQUE con un pincel raster deja UN sello (un árbol, una casa de una biblioteca); antes no dejaba nada
  const pts = t._sinRefinar ? t.pts : dzRefineStroke(t.pts);   // una forma rápida ya sale limpia
  let finalEl = t.el;
  if (t.mode === "pencil") {
    t.el.setAttribute("d", dzSmoothPath(pts));
  } else {
    const ribbon = dzBrushFinalElement(pts, DZ.drawColor || "#F0450E");
    if (ribbon) {
      if (t.el.hasAttribute("opacity")) ribbon.setAttribute("opacity", t.el.getAttribute("opacity"));
      dzStyleTagInkAsFill(ribbon);          // cinta RELLENA, pero color de LÍNEA
      t.el.replaceWith(ribbon); finalEl = ribbon;
    }
    else { t.el.remove(); finalEl = null; }
  }
  if (finalEl) { dzMirrorClone(finalEl); window.dzUnirPuntas?.(finalEl, t.mode, pts); }   // ui/drawing/unir-puntas.js
  _hideGuideLine();
  dzMarkDirty(); dzBuildLayers();
}

function dzDrawRaw(e) {
  if (!DRAW_TRACK || e.pointerId !== DRAW_TRACK.pid) return;
  // Si hay track activo, SIEMPRE procesar (la presión puede ser 0 en el primer frame)
  const pr = _otPressure(e);   // calibrada como el otro camino: leía e.pressure crudo (0,5 con el mouse, sin inicio/máximo)
  e.preventDefault();
  const p = dzToUser(e.clientX, e.clientY);
  _drawAddPoint(DRAW_TRACK, p.x, p.y, pr, e);
}

function dzDrawDown(e) {
  if (dzOnUiPanel(e)) return;   // clic en un panel flotante: no dibujar
  dzReleaseFocus();
  const tool = DZ.tool || "select";
  if (DZ.spaceDown || e.button === 1 || tool === "hand") return;
  if (e.target.closest && e.target.closest("#dzCam")) return;
  if (tool === "select" || tool === "direct") return;
  // ═══ 3D: si el clic es sobre un plano 3D, que lo maneje el handler 3D ═══
  if (DZ.d3 && e.target.closest && e.target.closest("#dz3dStage")) return;
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;

  // ═══ pointerdown SIEMPRE inicia trazo si es pen ═══
  _dzDiag("▼ down " + e.pointerType + " pr:" + (e.pressure != null ? e.pressure.toFixed(4) : "null") +
    " btn:" + e.button + " btns:" + e.buttons + " tool:" + tool, "#33B5E8");

  e.preventDefault(); e.stopPropagation();
  dzCapturePointer(e);
  if (tool === "pivot") { dzPivotClick(e); return; }
  if (tool === "nodes") { dzNodesClick(e); return; }
  if (tool === "dropper") { dzDropperPick(e); return; }
  if (tool === "bucket") { dzBucketApply(e); return; }
  if (tool === "eraser") { dzEraseStart(e); return; }
  if (tool === "ruler") { dzRulerDown(e); return; }
  if (tool === "shape") { dzFormaDown(e); return; }
  if (tool === "inflator") { dzInflatorDown(e); return; }
  if (tool === "handler") { dzHandlerDown(e); return; }
  if (tool === "iron") { dzIronDown(e); return; }
  if (tool === "pliers") { dzPliersDown(e); return; }
  if (tool === "magnet") { dzMagnetDown(e); return; }
  const p = dzToUser(e.clientX, e.clientY);
  if (DZ.tool === "pen") { dzPenDown(p); return; }

  // Finalizar cualquier track previo colgado
  if (DRAW_TRACK) _drawFinish();

  dzSnapshot();
  DRAW_TRACK = _drawBeginTrack(e, svg);
  if (DZPointerController) {
    DRAW_TRACK.gestureToken = DZPointerController.begin({
      owner: "drawing", pointerId: e.pointerId, cancel: _drawCancel
    });
  }
}

function dzDrawMove(e) {
  if (PEN && PEN.dragging) { dzPenDrag(dzToUser(e.clientX, e.clientY)); return; }
  if (PEN && !DRAW_TRACK) { dzPenHover(dzToUser(e.clientX, e.clientY)); return; }
  if (DZ.tool === "ruler" && RULER && RULER.a) { dzRulerMove(e); return; }
  if (dzFormaEnCurso()) { dzFormaMove(e); return; }
  if (DZ.tool === "inflator" && INFLATOR && INFLATOR.el) { dzInflatorMove(e); return; }
  if (DZ.tool === "iron" && IRON && IRON.active) { dzIronApply(e); return; }
  if (DZ.tool === "magnet" && MAGNET && MAGNET.active) { dzMagnetMove(e); return; }
  if (DZ.tool === "handler" && HANDLER && HANDLER.el) { dzHandlerGlobalMove(e); return; }
  if (!DRAW_TRACK) return;
  if (e.pointerId !== DRAW_TRACK.pid) return;

  // Actualizar el estado de Shift en el track
  if (DRAW_TRACK) {
    DRAW_TRACK.shiftPressed = e.shiftKey;
  }

  // ═══ Si hay DRAW_TRACK activo y mismo pointerId, SIEMPRE dibujar ═══
  // (la presión solo afecta el grosor, no si se dibuja)
  e.preventDefault();

  // Procesar eventos coalescidos (alta precisión)
  const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length)
    ? e.getCoalescedEvents() : [e];
  for (const ev of evs) {
    const p = dzToUser(ev.clientX, ev.clientY);
    const pr = _otPressure(ev);
    _drawAddPoint(DRAW_TRACK, p.x, p.y, pr, ev);
  }
}

function dzDrawUp(e) {
  if (dzFormaEnCurso()) { dzFormaUp(e); return; }
  if (PEN && PEN.dragging) { dzPenUp(); return; }
  if (INFLATOR && INFLATOR.el) { dzInflatorUp(e); return; }
  if (IRON && IRON.active) { dzIronUp(e); return; }
  if (MAGNET && MAGNET.active) { dzMagnetUp(e); return; }
  if (HANDLER && HANDLER.el) { dzHandlerUp(e); return; }
  if (!DRAW_TRACK) return;
  if (e && e.pointerId != null && e.pointerId !== DRAW_TRACK.pid
      && e.type !== "pointercancel" && e.type !== "lostpointercapture") return;
  _dzDiag("▲ up   id" + (e ? e.pointerId : "?") + " pts:" + (DRAW_TRACK ? DRAW_TRACK.pts.length : 0), "#F0450E");
  if (e && e.type === "pointerup" && e.clientX != null && DRAW_TRACK.stabilizer) LOW.drawing.cerrarEnElPuntero?.(DRAW_TRACK.pts, dzToUser(e.clientX, e.clientY), e.timeStamp);   // el trazo termina DONDE se levantó el lápiz (ui/drawing/stabilization.js)
  _drawFinish();
}
/* ══ post-procesado del trazo (como OpenToonz al soltar el lápiz):
   1) media móvil  mata el temblor del pulso;
   2) Ramer-Douglas-Peucker  deja SOLO los puntos que definen la forma;
   3) Catmull-Rom  curva bezier limpia por esos puntos.
   La intensidad la controla el deslizador «Suavizado» (0-100). ══ */
function dzMovingAvg(pts, win) {
  if (win < 1 || pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const sums = [0, 0, 0, 0, 0, 0, 0]; let n = 0;
    for (let j = Math.max(0, i - win); j <= Math.min(pts.length - 1, i + win); j++) {
      for (let channel = 0; channel < sums.length; channel++) sums[channel] += pts[j][channel] || (channel === 2 ? .5 : 0);
      n++;
    }
    out.push(sums.map(value => value / n));
  }
  out.push(pts[pts.length - 1]);
  return out;
}
function dzRDP(pts, eps) {
  if (pts.length < 3) return pts;
  const d2line = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L2 = dx * dx + dy * dy;
    if (!L2) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let imax = -1, dmax = 0;
    for (let i = a + 1; i < b; i++) {
      const d = d2line(pts[i], pts[a], pts[b]);
      if (d > dmax) { dmax = d; imax = i; }
    }
    if (dmax > eps && imax > 0) { keep[imax] = true; stack.push([a, imax], [imax, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function dzRefineStroke(pts) {
  const amt = DZ.smooth === undefined ? 40 : DZ.smooth;   // 0-100
  if (amt <= 0 || pts.length < 4) return pts;
  const sigma = LOW.drawing.sigmaDeSuavizado ? LOW.drawing.sigmaDeSuavizado(amt, DZ.zoom) : 0;   // por DISTANCIA (ui/drawing/stabilization.js): la media de ±2 PUNTOS aplastaba los detalles chicos al 58 %
  const eps = (amt / 100) * 3.5 / (DZ.zoom || 1);          // en unidades de usuario
  return dzRDP(window.LOW?.drawing?.suavizarPorDistancia ? LOW.drawing.suavizarPorDistancia(pts, sigma) : dzMovingAvg(pts, 2), eps);
}
/* cinta de ancho variable para el pincel: UN solo path relleno cuyo contorno
   sigue la presión (como los outline strokes vectoriales de OpenToonz).
   Puntas redondeadas + taper progresivo en los extremos. */
function dzBrushRibbon(pts, baseW, color) {
  if (pts.length < 2) return null;
  // ANCHO FIJO: el trazo sale del mismo grosor de punta a punta, sin escuchar
  // la presion ni adelgazar en los extremos. Es lo que hace falta para
  // entintar parejo —contornos, tipografia, tecnico— donde un trazo que
  // engorda y adelgaza segun como apoyaste el lapiz arruina el dibujo.
  const fijo = !!DZ.anchoFijo;
  const L = [], R = [];
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[Math.min(pts.length - 1, i + 1)];
    let tx = p1[0] - p0[0], ty = p1[1] - p0[1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len; ty /= len;
    // taper: entra suave (5 pts) y sale suave, como OpenToonz capStyle
    const tIn = Math.min(1, i / 5);
    const tOut = Math.min(1, (pts.length - 1 - i) / 5);
    const tip = tIn * tOut;
    const w = fijo ? baseW * 0.5
      : Math.max(0.2, baseW * (pts[i][2] || 0.5) * tip);
    L.push([pts[i][0] - ty * w, pts[i][1] + tx * w]);
    R.push([pts[i][0] + ty * w, pts[i][1] - tx * w]);
  }
  R.reverse();
  const side = (arr) => dzSmoothPath(arr).replace(/^M [\d.-]+ [\d.-]+ /, "");
  const d = dzSmoothPath(L) +
    ` L ${R[0][0].toFixed(1)} ${R[0][1].toFixed(1)} ` + side(R) + " Z";
  const el = document.createElementNS(SVGNS, "path");
  el.setAttribute("d", d);
  el.setAttribute("fill", color);
  // con grosor parejo las puntas se rematan redondas: sin el taper, un corte
  // recto deja el trazo con los extremos cuadrados y se nota el empalme
  if (fijo) {
    el.setAttribute("stroke", color);
    el.setAttribute("stroke-width", Math.max(0.2, baseW * 0.5) * 2);
    el.setAttribute("stroke-linejoin", "round");
    el.setAttribute("stroke-linecap", "round");
  } else el.setAttribute("stroke", "none");
  el.setAttribute("data-low", "brush");
  if (fijo) el.setAttribute("data-ancho", "fijo");
  return el;
}

/* suavizado Catmull-Rom convertido a bezier cúbicas: la curva pasa POR todos
   los puntos con continuidad C1 — trazos fieles y orgánicos */
/* la curva del trazo vive en el motor (ui/drawing/stroke-engine.js): ahí se le
   puso tope a las manijas, que hacían retroceder la curva con tramos desparejos */
function dzSmoothPath(pts) { return LOW.drawing.caminoSuave(pts); }

/* ══ pluma vectorial profesional (flecha blanca de Illustrator / pluma de
   OpenToonz): clic = esquina · clic y ARRASTRAR = curva con manijas visibles ·
   banda elástica de preview al mover el mouse · clic en el PRIMER punto
   cierra el trazado · Backspace borra el último punto · Enter termina ·
   Esc cancela. Las anclas y manijas se dibujan en una capa guía que jamás
   se guarda en el archivo. ══ */
function dzPenScale() {
  // tamaño de las guías en unidades de usuario, compensando el zoom
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  try { return 1 / (svg.getScreenCTM().a || 1); } catch (e) { return 1; }
}
function dzPenDown(p) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (PEN && PEN.anchors.length >= 2) {
    // clic sobre el PRIMER punto  cerrar el trazado (como Illustrator)
    const a0 = PEN.anchors[0], k = dzPenScale();
    if (Math.hypot(p.x - a0.x, p.y - a0.y) < 10 * k) {
      PEN.closed = true;
      dzPenFinish(false);
      return;
    }
  }
  if (!PEN) {
    dzSnapshot();                                      // Ctrl+Z deshace la pluma entera
    PEN = { anchors: [], el: document.createElementNS(SVGNS, "path"),
            guide: document.createElementNS(SVGNS, "g"), dragging: false, closed: false };
    PEN.el.setAttribute("fill", "none");
    PEN.el.setAttribute("stroke", DZ.drawColor || "#F0450E");
    PEN.el.setAttribute("stroke-width", DZ.drawW || 6);
    PEN.el.setAttribute("stroke-linecap", "round");
    PEN.el.setAttribute("stroke-linejoin", "round");
    PEN.guide.setAttribute("class", "dz-penui");       // capa guía: solo pantalla
    PEN.guide.setAttribute("pointer-events", "none");
    dzArtAppend(svg, PEN.el);
    svg.appendChild(PEN.guide);
    dzSetStatus("🖋 Pluma: clic = esquina · arrastrar = curva · clic en el 1er punto cierra · Backspace borra el último · Enter termina · Esc cancela");
  }
  PEN.anchors.push({ x: p.x, y: p.y, hx: p.x, hy: p.y });
  PEN.dragging = true;
  dzPenRender();
}
function dzPenDrag(p) {
  const a = PEN.anchors[PEN.anchors.length - 1];
  a.hx = p.x; a.hy = p.y;                              // la manija sigue el arrastre
  dzPenRender();
}
function dzPenUp() { if (PEN) { PEN.dragging = false; dzPenRender(); } }
function dzPenHover(p) {
  // banda elástica: preview del próximo segmento siguiendo el mouse
  if (!PEN || !PEN.anchors.length) return;
  PEN.hover = p;
  dzPenRender();
}
function dzPenBackspace() {
  if (!PEN) return;
  PEN.anchors.pop();
  if (!PEN.anchors.length) { dzPenFinish(true); return; }
  dzPenRender();
}
function dzPenPathD(A, closed) {
  let d = `M ${A[0].x.toFixed(1)} ${A[0].y.toFixed(1)}`;
  for (let i = 1; i < A.length; i++) {
    const prev = A[i - 1], cur = A[i];
    // manija de salida del anterior = su drag; de entrada de este = espejo del suyo
    const inx = 2 * cur.x - cur.hx, iny = 2 * cur.y - cur.hy;
    d += ` C ${prev.hx.toFixed(1)} ${prev.hy.toFixed(1)} ${inx.toFixed(1)} ${iny.toFixed(1)} ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}`;
  }
  if (closed && A.length >= 2) {
    const last = A[A.length - 1], a0 = A[0];
    const inx = 2 * a0.x - a0.hx, iny = 2 * a0.y - a0.hy;
    d += ` C ${last.hx.toFixed(1)} ${last.hy.toFixed(1)} ${inx.toFixed(1)} ${iny.toFixed(1)} ${a0.x.toFixed(1)} ${a0.y.toFixed(1)} Z`;
  }
  return d;
}
function dzPenRender() {
  if (!PEN || !PEN.anchors.length) return;
  const A = PEN.anchors;
  PEN.el.setAttribute("d", dzPenPathD(A, false));
  // ── capa guía: anclas ▪, manijas ─, banda elástica ┈ ──
  const k = dzPenScale();
  const g = PEN.guide;
  g.innerHTML = "";
  const mk = (tag, attrs) => {
    const n = document.createElementNS(SVGNS, tag);
    for (const [key, v] of Object.entries(attrs)) n.setAttribute(key, v);
    g.appendChild(n); return n;
  };
  // banda elástica hacia el mouse (cuando no estás arrastrando una manija):
  // sale con la tangente de la última manija y aterriza recto en el cursor
  if (PEN.hover && !PEN.dragging) {
    const last = A[A.length - 1], h = PEN.hover;
    mk("path", { d: `M ${last.x} ${last.y} C ${last.hx} ${last.hy} ${h.x} ${h.y} ${h.x} ${h.y}`,
                 fill: "none", stroke: "#33B5E8", "stroke-width": 1.2 * k,
                 "stroke-dasharray": `${4 * k} ${4 * k}`, opacity: 0.8 });
  }
  A.forEach((a, i) => {
    const hasHandle = Math.hypot(a.hx - a.x, a.hy - a.y) > 0.5;
    if (hasHandle) {
      const inx = 2 * a.x - a.hx, iny = 2 * a.y - a.hy;
      mk("line", { x1: inx, y1: iny, x2: a.hx, y2: a.hy,
                   stroke: "#33B5E8", "stroke-width": 1 * k, opacity: 0.85 });
      mk("circle", { cx: a.hx, cy: a.hy, r: 3 * k, fill: "#33B5E8" });
      mk("circle", { cx: inx, cy: iny, r: 3 * k, fill: "#33B5E8", opacity: 0.7 });
    }
    // el primer punto se agranda cuando el mouse está cerca (se puede cerrar)
    const near0 = i === 0 && PEN.hover && A.length >= 2 &&
      Math.hypot(PEN.hover.x - a.x, PEN.hover.y - a.y) < 10 * k;
    const s = (near0 ? 8 : 5) * k;
    mk("rect", { x: a.x - s / 2, y: a.y - s / 2, width: s, height: s,
                 fill: near0 ? "#33B5E8" : "#fff", stroke: "#33B5E8",
                 "stroke-width": 1.4 * k });
  });
}
function dzPenFinish(cancel) {
  if (!PEN) return;
  PEN.guide.remove();
  if (cancel || PEN.anchors.length < 2) {
    PEN.el.remove();
    if (!cancel && DZ.undo && DZ.undo.length) DZ.undo.pop();   // no dibujó nada
  } else {
    PEN.el.setAttribute("d", dzPenPathD(PEN.anchors, PEN.closed));
    if (PEN.closed && DZ.fillColor) PEN.el.setAttribute("fill", DZ.fillColor);
    dzMirrorClone(PEN.el);                             // 🔄 modo espejo
    dzMarkDirty(); dzBuildLayers();
    dzSetStatus(PEN.closed ? "🖋 Trazado cerrado (relleno con el color actual) — editalo con nodos (A)" :
                             "🖋 Trazado listo — editalo con nodos (A)");
    PEN = null;
    return;
  }
  PEN = null;
  dzSetStatus("");
}

/* ══ atajos de teclado configurables (Preferencias  del estudio) ══ */
const DZ_KEY_DEFAULTS = {
  select: "v", direct: "d", hand: "h", nodes: "a", pencil: "n", brush: "b", pen: "p",
  eraser: "e", dropper: "i", bucket: "g", camera: "c", pivot: "j",
  rect: "r", ellipse: "o", text: "t", line: "l",
  zoomin: "+", zoomout: "-", zoom100: "0", zoomfit: "f",
  rotl: "[", rotr: "]", mirror: "m",
  prevframe: ",", nextframe: ".", rigkey: "k",
  // La barra espaciadora queda reservada para la mano. Enter reproduce, y es
  // reasignable como cualquier otro atajo.
  play: "enter",
};
const DZ_KEY_LABELS = {
  select: "Seleccionar (flecha)", hand: "Mano (navegar)", nodes: "Nodos (flecha blanca)",
  pencil: "Lápiz", brush: "Pincel", pen: "Pluma vectorial", eraser: "Borrador",
  dropper: "Cuentagotas", bucket: "Balde de pintura", camera: "Cámara",
  pivot: "Pivote de rig", rect: "Rectángulo", ellipse: "Elipse",
  text: "Texto", line: "Línea", zoomin: "Acercar", zoomout: "Alejar",
  zoom100: "Zoom 100%", zoomfit: "Ajustar a pantalla", rotl: "Girar vista ",
  rotr: "Girar vista ", mirror: "Modo espejo", prevframe: "Cuadro anterior",
  nextframe: "Cuadro siguiente", rigkey: "Crear clave de rig",
  play: "Reproducir / parar",
};
function dzKeysLoad() {
  let saved = {};
  try { saved = JSON.parse(dzPrefsStorage().getItem("low.dzkeys") || "{}"); } catch (e) { /* */ }
  DZ.keymap = { ...DZ_KEY_DEFAULTS, ...saved };
  DZ.keyrev = {};
  for (const [act, k] of Object.entries(DZ.keymap)) if (k) DZ.keyrev[k] = act;
}
function dzKeysSave() {
  try { dzPrefsStorage().setItem("low.dzkeys", JSON.stringify(DZ.keymap)); } catch (e) { /* */ }
  dzKeysLoad();
}
function dzRunAction(act) {
  const TOOLS = ["select", "direct", "hand", "nodes", "pencil", "brush", "pen", "eraser",
                 "dropper", "bucket", "pivot", "ruler", "inflator", "handler", "iron", "pliers", "magnet"];
  if (TOOLS.includes(act)) return dzSetTool(act);
  if (act === "play") return dzPlayToggle();
  if (act === "camera") return dzCamToggle();
  if (act === "text") return dzAddShape("text");
  if (["rect", "ellipse", "circle", "poly", "star", "line"].includes(act)) return dzFormaElegir(act);
  if (act === "zoomin") return dzZoom(0.15);
  if (act === "zoomout") return dzZoom(-0.15);
  // Escena de animación: un archivo con TODO (dibujos, capas, timing, fps)
  if (act === "escena-guardar") return dzSceneSave(false);
  if (act === "escena-guardar-como") return dzSceneSave(true);
  if (act === "escena-abrir") return dzSceneOpen();
  if (act === "audio-cargar") return dzAudioCargar();
  if (act === "audio-quitar") return dzAudioQuitar();
  // Ventana: separar un panel a su propia ventana (segundo monitor)
  if (act && act.startsWith("win-")) {
    const kind = act.slice(4);
    if (kind === "info") return dzSetStatus(" Cada panel separado recuerda en qué monitor y con qué tamaño quedó");
    return dzDetachPanel(kind);
  }
  if (act === "ws-save") return dzWsSaveCurrent();
  if (act === "ws-duplicate") return dzWsDuplicateCurrent();
  if (act === "ws-lock") return dzWsSetLocked(!DZ.workspaceLocked);
  if (act === "ws-reset") return dzWsResetCurrent();
  if (act === "zoom100") { DZ.zoom = 1; DZ.panX = DZ.panY = 0; DZ.viewRot = 0; return dzApplyZoom(); }
  if (act === "zoomfit") return dzFitView();
  if (act === "rotl") return dzRotView(-15);
  if (act === "rotr") return dzRotView(15);
  if (act === "mirror") return dzMirrorToggle();
  if (act === "rigkey" && DZ.rigMode) {
    if (DZ.sel?.id && DZ.doc?.scene.rigNode(DZ.sel.id)) return dzRigSetKey(DZ.sel.id, dzRigCur(), dzRigLocalAt(DZ.sel.id, dzRigCur()));
    return dzRigKeyAll();
  }
  // un .low: manda el documento, haya o no reproducción montada (DZ.anim.frames está vacío)
  if (act === "prevframe" || act === "nextframe") return dzNavegar(act === "prevframe" ? "prev" : "next");
}
/*  Preferencias del estudio: reasignar atajos (clic en el campo y apretá la
   tecla nueva) + suavizado por defecto */
function dzPrefsModal() {
  dzKeysLoad();
  const rows = Object.keys(DZ_KEY_DEFAULTS).map(act =>
    `<div class="krow"><label>${DZ_KEY_LABELS[act] || act}</label>` +
    `<input class="dz-keycap" data-act="${act}" value="${(DZ.keymap[act] || "").toUpperCase()}" readonly ` +
    `placeholder="(sin atajo)" title="Clic y apretá la tecla nueva · Supr la borra"></div>`).join("");
  openModal(`<h2> Preferencias del estudio</h2>
    <div class="sub">Clic en un campo y apretá la tecla nueva (una letra, número o símbolo).
    Supr/Retroceso deja la acción sin atajo. Los atajos funcionan cuando no estás escribiendo texto.</div>
    ${rows}
    <div class="dz-style-row" style="margin-top:12px">
      <span class="dz-hint">Suavizado del lápiz/pincel</span>
      <input type="range" id="prefSmooth" min="0" max="100" value="${DZ.smooth === undefined ? 40 : DZ.smooth}">
      <span class="dz-hint" id="prefSmoothLbl">${DZ.smooth === undefined ? 40 : DZ.smooth}</span>
    </div>
    <div class="dz-style-row">
      <span class="dz-hint">Sensibilidad de presión (gamma)</span>
      <input type="range" id="prefGamma" min="20" max="200" value="${Math.round((DZ.pressureGamma || 0.85) * 100)}">
      <span class="dz-hint" id="prefGammaLbl">${(DZ.pressureGamma || 0.85).toFixed(2)}</span>
    </div>
    <div class="dz-style-row">
      <span class="dz-hint">Rango útil Huion/Wacom</span>
      <label class="dz-hint">inicio <input class="dz-win" id="prefPressureMin" type="number" min="0" max="0.95" step="0.01" value="${DZ.pressureMin || 0}"></label>
      <label class="dz-hint">máximo <input class="dz-win" id="prefPressureMax" type="number" min="0.05" max="1" step="0.01" value="${DZ.pressureMax || 1}"></label>
      <button class="ghost" id="prefTabletDiag">Diagnóstico</button>
    </div>
    <div class="m-actions">
      <button class="ghost" id="prefReset">Restaurar por defecto</button>
      <button class="primary" id="mCancel">Listo</button>
    </div>`);
  document.querySelectorAll(".dz-keycap").forEach(inp => {
    inp.onkeydown = (e) => {
      e.preventDefault(); e.stopPropagation();
      const act = inp.dataset.act;
      if (e.key === "Delete" || e.key === "Backspace") {
        DZ.keymap[act] = ""; inp.value = "";
      } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const k = e.key.toLowerCase();
        // si otra acción tenía esta tecla, se la saca (sin duplicados)
        for (const [a2, k2] of Object.entries(DZ.keymap))
          if (k2 === k && a2 !== act) {
            DZ.keymap[a2] = "";
            const otro = document.querySelector(`.dz-keycap[data-act="${a2}"]`);
            if (otro) otro.value = "";
          }
        DZ.keymap[act] = k; inp.value = k.toUpperCase();
      }
      dzKeysSave();
    };
    inp.onfocus = () => inp.select();
  });
  $("#prefSmooth").oninput = (e) => {
    DZ.smooth = +e.target.value;
    $("#prefSmoothLbl").textContent = e.target.value;
    const s = $("#dzSmooth"); if (s) { s.value = e.target.value; $("#dzSmoothLbl").textContent = e.target.value; }
    try { dzPrefsStorage().setItem("low.dzsmooth", String(DZ.smooth)); } catch (err) { /* */ }
  };
  $("#prefGamma").oninput = (e) => {
    DZ.pressureGamma = +e.target.value / 100;
    $("#prefGammaLbl").textContent = DZ.pressureGamma.toFixed(2);
    try { dzPrefsStorage().setItem("low.dzgamma", String(DZ.pressureGamma)); } catch (err) { /* */ }
  };
  const savePressureRange = () => {
    DZ.pressureMin = Math.max(0, Math.min(.95, +$("#prefPressureMin").value || 0));
    DZ.pressureMax = Math.max(DZ.pressureMin + .05, Math.min(1, +$("#prefPressureMax").value || 1));
    $("#prefPressureMin").value = DZ.pressureMin; $("#prefPressureMax").value = DZ.pressureMax;
    try { dzPrefsStorage().setItem("low.dzpressuremin", DZ.pressureMin); dzPrefsStorage().setItem("low.dzpressuremax", DZ.pressureMax); } catch (_) { /* noop */ }
  };
  $("#prefPressureMin").onchange = savePressureRange; $("#prefPressureMax").onchange = savePressureRange;
  $("#prefTabletDiag").onclick = () => api.open_tablet_diag();
  $("#prefReset").onclick = () => {
    DZ.keymap = { ...DZ_KEY_DEFAULTS };
    dzKeysSave();
    document.querySelectorAll(".dz-keycap").forEach(i2 =>
      i2.value = (DZ.keymap[i2.dataset.act] || "").toUpperCase());
  };
  $("#mCancel").onclick = closeModal;
}

// HERRAMIENTAS DE EDICIÓN: nodos, reglas y guías, borrador, cuentagotas, balde y regla: ui/app/herramientas-edicion.js
// HERRAMIENTAS VECTORIALES DE ESCULPIR: inflador, manejador de contorno, plancha, pinza e imán: ui/app/herramientas-esculpir.js
/* ═══════════════════════════════════════════════════════════════════════
   MESA GIRATORIA (disco de animación): dial en pantalla para rotar la
   vista como un animador tradicional. Se arrastra el disco para girar
   libremente la vista del lienzo.
   ═══════════════════════════════════════════════════════════════════════ */

function dzDiscToggle() { return window.LOW_MESA?.alternar(); }   // la mesa de animación vive en ui/drawing/mesa-de-luz.js

/* ══ animación: línea de tiempo + papel cebolla (cuadros _f001.svg…) ══ */
DZ.anim = null;   // {frames:[rutas], idx, playing, onion, cache:{}}
function dzIsPanelDetached(kind) {
  return !!(DZ.detached?.has(kind) || DZ.detachedAnimationPanels?.has(kind));
}
function dzTimelineReveal() {
  const panel = $("#dzTimeline");
  if (panel) panel.hidden = dzIsPanelDetached("timeline");
}

async function dzAnimToggle() {
  const bar = $("#dzTimeline");
  if (DZ.anim) {
    dzAnimStop(); bar.hidden = true; DZ.anim = null; dzOnionClear();
    dzXsSetVisible(false);
    $("#dzOnionPanel").hidden = true;
    $("#dzLevelStrip").hidden = true;
    $("#dzTlGrid").hidden = true;   // el grid de capas vive con la timeline
    dzAnimationDock(false);
    if (DZ.camMode) { dzCamToggle(); $("#dzCam").hidden = true; }   // apagar el modo ENTERO: dejaba la herramienta en «camera» y el encuadre agarrable, y un arrastre clavaba la cámara sin avisar
    return;
  }
  if (!DZ.path && !DZ.doc) return sysMsg("Abrí o creá un documento primero («Nuevo documento», 🖋, o un .svg del árbol).");
  if (DZ.path) {   // UN .low NO TIENE DZ.path: sus cuadros viven en el documento. Persistir, make_frame y releer el arbol es el camino viejo del .svg suelto; con una escena abierta hay que saltearlo o la Timeline NO SE ENCIENDE y el espacio de Animacion no muestra nada —«el panel de animacion no muestra nada», lo vio Mauro con un documento nuevo—.
    await dzPersist(); let r = await api.make_frame(DZ.path);
    if (r && r.error) return sysMsg(" " + r.error);
    if (r.path !== DZ.path) { try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ } await openDesign(r.path); }
  }
  DZ.anim = { frames: [], idx: 0, playing: false, onion: false, cache: {} };
  dzAnimationDock(true);
  $("#dzOnionPanel").hidden = true;
  $("#tlOnion").classList.remove("active");
  // cargar la escena (claves de cámara/dibujo, easing) que vive junto a los cuadros
  const sc = DZ.path ? await api.scene_get(DZ.path) : null;   // la escena de un .low ya esta en el documento
  DZ.scene = (sc && sc.scene) || {};
  DZ.sceneHistory = new LOW.animation.History(180);
  dzTimelineReveal();
  // Sala Timeline de OpenToonz: visor arriba, transporte y editor de niveles ×
  // fotogramas acoplado abajo. La X-sheet vertical es una vista alternativa.
  dzAnimSetView("timeline");
  await dzTimelineRefresh();
  dzOnionUpdate();
  dzCamOverlay();
}
async function dzTimelineRefresh() {
  // Modelo nuevo (LowDoc): la barra de chips es una VISTA del modelo, igual que
  // la timeline y la xsheet. Si ya hay documento, se renderiza desde él y las
  // tres vistas muestran exactamente lo mismo (una sola fuente de verdad).
  if (DZ.doc) { dzTlFramesRender(); return; }
  const r = await api.list_frames(DZ.path);
  DZ.anim.frames = (r && r.frames) || [];
  DZ.anim.idx = DZ.anim.frames.indexOf(DZ.path);
  const box = $("#tlFrames");
  box.innerHTML = "";
  DZ.anim.frames.forEach((f, i) => {
    const c = document.createElement("div");
    c.className = "tl-frame" + (i === DZ.anim.idx ? " cur" : "");
    c.innerHTML = '<span class="tl-n">' + (i + 1) + "</span>";
    c.title = f.split(/[\\/]/).pop();
    c.onclick = () => dzGoFrame(i);
    box.appendChild(c);
    dzThumbInto(c, f, i);       // miniatura async (no bloquea la barra)
  });
  $("#tlInfo").textContent = DZ.anim.frames.length + " cuadro(s)";
  dzTimelineBadges();
  dzSbFrame();
  dzXsRender();
  if (!$("#dzTlGrid").hidden) dzTlGridRender();   // timeline por capas al día
}
/* Barra de chips (#tlFrames) como VISTA del modelo LowDoc: un chip por frame
   del rango de la escena. Muestra el número de frame, el drawing expuesto en la
   capa activa (o vacío) y una miniatura directa del dibujo EN MEMORIA (sin ir a
   disco). Es la misma fuente de verdad que la timeline y la xsheet. */
function dzTlFramesRender() {
  const box = $("#tlFrames");
  if (!box || !DZ.doc) return;
  const doc = DZ.doc, sc = doc.scene;
  const rango = sc.playRange();
  const total = Math.max(rango.out, doc.frame, sc.lastFrame() || 1) + 6;
  box.innerHTML = "";
  for (let i = 1; i <= total; i++) {
    const c = document.createElement("div");
    c.className = "tl-frame" + (i === doc.frame ? " cur" : "");
    const dw = sc.drawingAt(doc.layerId, i);
    const num = dw ? dw.number : null;
    c.innerHTML = '<span class="tl-n">' + i + "</span>";
    c.title = "Frame " + i + (num != null ? " · drawing " + num : " · vacío");
    c.onclick = () => dzGoFrame(i - 1);
    box.appendChild(c);
    if (num != null) dzTlThumbFromDoc(c, i);
  }
  $("#tlInfo").textContent = LOW.animation.contadoresDeCuadro.texto(sc.lastFrame() || 1);   // no `total`: suma seis casilleros vacíos
  dzTimelineBadges();
  dzSbFrame();
  dzXsRender();
  if (!$("#dzTlGrid").hidden) dzTlGridRender();   // timeline por capas al día
}
/* miniatura de un chip desde el dibujo del modelo (SVG ya en memoria) */
function dzTlThumbFromDoc(chip, frame) {
  const doc = DZ.doc;
  const dw = doc.scene.drawingAt(doc.layerId, frame);
  if (!dw || !dw.content) return;
  const tmp = document.createElement("div"); tmp.innerHTML = dw.content;
  const svg = tmp.querySelector("svg");
  if (!svg) return;
  svg.removeAttribute("width"); svg.removeAttribute("height");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const th = document.createElement("div");
  th.className = "tl-thumb"; th.appendChild(svg);
  chip.insertBefore(th, chip.firstChild);
}
/* actualiza SOLO el chip activo y los badges (barato: se llama en cada cambio
   de frame, sin re-renderizar toda la barra) */
function dzTlFramesSync() {
  if (!DZ.doc) return;
  const box = $("#tlFrames");
  if (!box) return;
  box.querySelectorAll(".tl-frame").forEach((c, i) =>
    c.classList.toggle("cur", i + 1 === DZ.doc.frame));
  dzTimelineBadges();
}
/* miniatura del cuadro dentro del chip de la timeline (estilo X-sheet) */
async function dzThumbInto(chip, f, i) {
  let txt = DZ.anim && DZ.anim.cache[f];
  if (!txt) {
    if (i === DZ.anim.idx) {                        // el actual: lo que se ve en vivo
      const svg = $("#dzCanvas").querySelector(":scope > svg");
      if (svg) txt = dzSerialize(svg);
    } else {
      const r = await api.image_data(f);
      txt = r && r.svg;
    }
    if (DZ.anim && txt) DZ.anim.cache[f] = txt;
  }
  if (!txt || !chip.isConnected) return;
  const tmp = document.createElement("div"); tmp.innerHTML = txt;
  const svg = tmp.querySelector("svg");
  if (!svg) return;
  svg.removeAttribute("width"); svg.removeAttribute("height");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const th = document.createElement("div");
  th.className = "tl-thumb"; th.appendChild(svg);
  chip.insertBefore(th, chip.firstChild);
}

/* ══ insertar cuadro DESPUÉS del actual (⎀) — Shift: en blanco ══ */
async function dzFrameInsert(blank, suelto) {
  // Modelo nuevo: insertar una celda (vacía o copia del dibujo actual).
  if (DZ.doc) {
    const ly = DZ.doc.layer;
    if (!ly || ly.locked) return dzSetStatus("Capa bloqueada o sin capa activa");
    const f = DZ.doc.frame;
    // con el RITMO de la capa (a doses, el nuevo dura dos): ui/animation/ritmo.js
    // `suelto` lo pide quien cuenta CUADROS y no dibujos (insert_frames de la IA)
    if (!suelto) { const r = LOW.animation.ritmo.insertar(DZ.doc, !blank); if (r) dzSetStatus(LOW.animation.ritmo.aviso(r, f)); return; }
    const actual = ly.cellAt(f); DZ.doc.apply("insert", f + 1, 1); DZ.doc.goTo(f + 1); if (!blank && actual != null) DZ.doc.createBlankDrawing(true, actual);
    return;
  }
  if (!DZ.anim) return;
  await dzPersist();
  let content = null;
  if (blank) {
    // cuadro en blanco: conservar SOLO el fondo (el rect que cubre el lienzo)
    const svg = $("#dzCanvas").querySelector(":scope > svg");
    if (svg) {
      const c = svg.cloneNode(true);
      const vb = (c.getAttribute("viewBox") || "0 0 1080 1080").split(/\s+/).map(Number);
      const area = (vb[2] || 1) * (vb[3] || 1);
      [...c.children].forEach(n => {
        const t = n.tagName.toLowerCase();
        if (t === "defs" || t === "style") return;
        const isBg = t === "rect" &&
          ((+n.getAttribute("width") || 0) * (+n.getAttribute("height") || 0)) >= area * 0.9;
        if (!isBg) n.remove();
      });
      c.classList.remove("dz-sel");
      content = c.outerHTML;
    }
  }
  const r = await api.insert_frame(DZ.path, content);
  if (r && r.error) return sysMsg(" " + r.error);
  DZ.anim.cache = {};                                // los números se corrieron
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
  await openDesign(r.path);
  dzTimelineReveal();
  await dzTimelineRefresh();
  dzOnionUpdate();
}

// INTERCALADO: el cuadro intermedio, con IA y vectorial: ui/app/intercalado.js
// EXPORTAR LA ANIMACIÓN: GIF, secuencia PNG y spritesheet: ui/app/exportar-animacion.js
// CÁMARA Y ESCENA: encuadre, movimientos y su interacción: ui/app/camara.js
/* ── fotogramas clave de dibujo (🔑) + badges del X-sheet ── */
function dzKeyToggle() {
  if (!DZ.anim) return;
  DZ.scene = DZ.scene || {};
  const keys = DZ.scene.keys = DZ.scene.keys || [];
  const num = dzFrameNum(DZ.path);
  const i = keys.indexOf(num);
  if (i >= 0) { keys.splice(i, 1); dzSetStatus("Cuadro " + num + " ya no es clave"); }
  else { keys.push(num); keys.sort((a, b) => a - b); dzSetStatus("🔑 Cuadro " + num + " marcado como FOTOGRAMA CLAVE"); }
  dzSceneSave(); dzTimelineBadges();
}
function dzTimelineBadges() {
  if (!DZ.anim && !DZ.doc) return;
  // Modelo nuevo: los badges salen del modelo (cámara y rig), no de DZ.scene.
  if (DZ.doc) {
    const doc = DZ.doc, sc = doc.scene;
    const cams = (sc.camera && sc.camera.keys) || {};
    const rig = dzRigTracks();
    document.querySelectorAll("#tlFrames .tl-frame").forEach((c, i) => {
      c.querySelectorAll(".tl-key").forEach(n => n.remove());
      const num = i + 1;   // los chips del modelo son 1-based
      const hasRig = Object.keys(rig).some(id => rig[id] && rig[id][num]);
      let badge = (cams[num] ? "●" : "") + (hasRig ? "◇" : "");
      if (badge) {
        const b = document.createElement("span");
        b.className = "tl-key"; b.textContent = badge;
        c.appendChild(b);
      }
    });
    return;
  }
  const keys = (DZ.scene && DZ.scene.keys) || [];
  const cams = (DZ.scene && DZ.scene.cam) || {};
  document.querySelectorAll("#tlFrames .tl-frame").forEach((c, i) => {
    c.querySelectorAll(".tl-key").forEach(n => n.remove());
    const num = dzFrameNum(DZ.anim.frames[i]);
    const rig = dzRigTracks();
    const hasRig = Object.keys(rig).some(id => rig[id] && rig[id][num]);
    let badge = (keys.includes(num) ? "◆" : "") + (cams[num] ? "●" : "") + (hasRig ? "◇" : "");
    if (badge) {
      const b = document.createElement("span");
      b.className = "tl-key"; b.textContent = badge;
      c.appendChild(b);
    }
  });
}


/* ══ RIG: claves de transformación por PIEZA (pegs de Toon Boom / AE) ══════
   Vive en LowDoc.scene.rig; el formato DZ.scene.rig queda sólo como migración.
   La pose interpolada se
   aplica ENCIMA del dibujo (nunca se hornea en el archivo): el transform
   original se preserva en data-rigbase y se restaura al serializar. */
function dzRigCur() {
  if (DZ.doc) return DZ.doc.frame;
  return (DZ.anim && DZ.anim.frames[DZ.anim.idx]) ? dzFrameNum(DZ.anim.frames[DZ.anim.idx]) : 1;
}
function dzRigTracks() {
  const nodes = DZ.doc && DZ.doc.scene && DZ.doc.scene.rig && DZ.doc.scene.rig.nodes;
  if (nodes) return Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, node.keys || {}]));
  return (DZ.scene && DZ.scene.rig) || {};
}
function dzRigAt(id, num) {
  if (DZ.doc && DZ.doc.scene.rigNode(id)) return DZ.doc.scene.rigWorldPose(id, num);
  const trk = dzRigTracks()[id];
  if (!trk) return null;
  const ks = Object.keys(trk).map(Number).sort((a, b) => a - b);
  if (!ks.length) return null;
  if (trk[num]) return { ...trk[num] };
  if (num <= ks[0]) return { ...trk[ks[0]] };
  if (num >= ks[ks.length - 1]) return { ...trk[ks[ks.length - 1]] };
  let k1 = ks[0], k2 = ks[ks.length - 1];
  for (const k of ks) { if (k <= num) k1 = k; else { k2 = k; break; } }
  const t = (DZ_EASES[(DZ.scene && DZ.scene.ease) || "inout"] || DZ_EASES.inout)((num - k1) / (k2 - k1));
  const a = trk[k1], b = trk[k2];
  return { x: dzLerp(a.x, b.x, t), y: dzLerp(a.y, b.y, t),
           r: dzLerp(a.r || 0, b.r || 0, t), s: dzLerp(a.s == null ? 1 : a.s, b.s == null ? 1 : b.s, t) };
}
function dzRigLocalAt(id, num) {
  if (DZ.doc && DZ.doc.scene.rigNode(id)) return DZ.doc.scene.rigPose(id, num);
  return dzRigAt(id, num);
}
function dzRigPivotOf(el) {
  const node = DZ.doc && el.id && DZ.doc.scene.rigNode(el.id);
  if (node && node.pivot) return { x: node.pivot.x, y: node.pivot.y };
  const pv = el.getAttribute && el.getAttribute("data-pivot");
  if (pv) { const p = pv.split(/\s+/).map(Number); return { x: p[0], y: p[1] }; }
  try { const b = el.getBBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
  catch (e) { return { x: 0, y: 0 }; }
}
function dzRigChunk(el, k) {
  const pv = dzRigPivotOf(el), p = k || {};
  let t = "";
  if (p.x || p.y) t += `translate(${(+p.x || 0).toFixed(1)} ${(+p.y || 0).toFixed(1)}) `;
  if (p.r) t += `rotate(${(+p.r).toFixed(2)} ${pv.x.toFixed(1)} ${pv.y.toFixed(1)}) `;
  const sx = p.sx == null ? (p.s == null ? 1 : p.s) : p.sx;
  const sy = p.sy == null ? (p.s == null ? 1 : p.s) : p.sy;
  if (Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001)
    t += `translate(${pv.x.toFixed(1)} ${pv.y.toFixed(1)}) scale(${(+sx).toFixed(3)} ${(+sy).toFixed(3)}) translate(${(-pv.x).toFixed(1)} ${(-pv.y).toFixed(1)}) `;
  return t.trim();
}
function dzRigMatrixChunk(matrix) {
  if (!matrix || matrix.length !== 6) return "";
  const m = matrix.map(n => Math.abs(n) < 1e-9 ? 0 : Math.round(n * 100000) / 100000);
  const identity = Math.abs(m[0] - 1) < 1e-6 && !m[1] && !m[2] && Math.abs(m[3] - 1) < 1e-6 && !m[4] && !m[5];
  return identity ? "" : `matrix(${m.join(" ")})`;
}
function dzRigApplyTo(el, k) {
  if (!el.hasAttribute("data-rigbase")) el.setAttribute("data-rigbase", el.getAttribute("transform") || "");
  const base = el.getAttribute("data-rigbase"), chunk = dzRigChunk(el, k);
  if (chunk) el.setAttribute("transform", chunk + (base ? " " + base : ""));
  else if (base) el.setAttribute("transform", base); else el.removeAttribute("transform");
}
function dzRigApplyMatrix(el, matrix) {
  if (!el.hasAttribute("data-rigbase")) el.setAttribute("data-rigbase", el.getAttribute("transform") || "");
  const base = el.getAttribute("data-rigbase"), chunk = dzRigMatrixChunk(matrix);
  if (chunk) el.setAttribute("transform", chunk + (base ? " " + base : ""));
  else if (base) el.setAttribute("transform", base); else el.removeAttribute("transform");
}
function dzRigStrip(root) {
  (root || document).querySelectorAll("[data-rigbase]").forEach(n => {
    const b = n.getAttribute("data-rigbase");
    if (b) n.setAttribute("transform", b); else n.removeAttribute("transform");
    n.removeAttribute("data-rigbase");
  });
  // las variantes escondidas vuelven a estar: `dzCanvasInner` pasa por aca
  // antes de guardar, asi que el dibujo nunca queda con piezas ocultas.
  (root || document).querySelectorAll("[data-rig-var]").forEach(n => {
    n.style.display = n.getAttribute("data-rig-var") || "";
    n.removeAttribute("data-rig-var");
  });
  // y el doblez: se devuelve el `d` original de cada trazo deformado
  (root || document).querySelectorAll("[data-defbase]").forEach(n => {
    const d = n.getAttribute("data-defbase");
    if (d) n.setAttribute("d", d);
    n.removeAttribute("data-defbase");
  });
}
/** El elemento que le toca dibujar a una pieza en un cuadro, escondiendo las
 *  otras variantes. Sin variantes extra devuelve el de siempre y no toca nada:
 *  el 99% de las piezas tiene un solo dibujo y no paga ningun costo. */
function dzRigDibujoDe(node, num, svg) {
  const porDefecto = node.elementId || node.id;
  const sc = DZ.doc && DZ.doc.scene;
  if (!sc || !svg) return porDefecto;
  const slotId = "slot:" + node.id;
  const variantes = sc.rigVariants ? sc.rigVariants(slotId) : [];
  if (!variantes.length) return porDefecto;
  if (variantes.length < 2)
    return variantes[0].elementId || porDefecto;   // la unica manda, coincida o no
  const activo = sc.rigActiveAttachment(slotId, num);
  const elegido = (activo && activo.elementId) || porDefecto;
  for (const v of variantes) {
    const el = svg.querySelector("#" + CSS.escape(v.elementId));
    if (!el) continue;
    // se recuerda el display propio del dibujo para poder devolverselo: el rig
    // NUNCA hornea su vista dentro del dibujo guardado.
    if (!el.hasAttribute("data-rig-var")) el.setAttribute("data-rig-var", el.style.display || "");
    el.style.display = v.elementId === elegido ? "" : "none";
  }
  return elegido;
}

/** Cuantos nodos tiene el rig de la escena. */
function dzRigHayNodos() {
  return !!(DZ.doc && DZ.doc.scene.rig &&
    Object.keys(DZ.doc.scene.rig.nodes || {}).length);
}
function dzRigApplyLive(num, overrides = {}) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  dzRigStrip(svg);
  if (DZ.doc && DZ.doc.scene.rig) {
    const nodos = Object.values(DZ.doc.scene.rig.nodes);
    let hallados = 0;
    for (const node of nodos) {
      // Que dibujo va en este cuadro: una pieza puede tener varios (la mano
      // abierta, el puño) y las claves de sustitucion deciden cual se ve.
      const objetivo = dzRigDibujoDe(node, num, svg);
      const el = svg.querySelector("#" + CSS.escape(objetivo));
      if (el) {
        hallados++;
        // primero se dobla la geometria, despues se la ubica: la matriz del
        // hueso se aplica ENCIMA del dibujo ya deformado.
        const preview = DZ.rigDeformerPreview?.boneId === node.id && DZ.rigDeformerPreview?.frame === num
          ? DZ.rigDeformerPreview.points : null;
        const deformer = preview && DZ.doc.scene.rigDeformer?.(node.id);
        const doblez = preview && deformer
          ? LOW.animation.rigDeformador(deformer.rest, preview)
          : (DZ.doc.scene.rigDeformadorAt ? DZ.doc.scene.rigDeformadorAt(node.id, num) : null);
        if (doblez) dzDeformarElemento(el, doblez, svg);
        // Malla de deformación (nivel profesional): deforma el dibujo real por el
        // mismo camino que la curva; una malla en reposo devuelve null y no toca nada.
        const malla = DZ.doc.scene.rigMallaAt ? DZ.doc.scene.rigMallaAt(node.id, num, overrides) : null;
        if (malla) dzDeformarElemento(el, malla, svg);
        dzRigApplyMatrix(el, DZ.doc.scene.rigWorldMatrix(node.id, num, overrides));
      }
    }
    // Un cuadro donde el personaje no esta expuesto no tiene nada que posar, y
    // sin aviso parece que el rig "dejo de funcionar". Se dice en voz alta.
    if (DZ.rigMode && nodos.length && !hallados) {
      const hasArt = nodos.some(n => n.elementId || n.binding?.elementId);
      dzSetStatus(hasArt
        ? "F" + num + ": este cuadro no tiene al personaje · sostené su dibujo (↔ en la hoja de tiempos)"
        : "F" + num + ": animando sólo el esqueleto · las claves se conservarán al vincular un personaje");
    }
    dzPositionHandle(); dzRigOverlayRender(); return;
  }
  const rig = dzRigTracks();
  for (const id of Object.keys(rig)) {
    const el = svg.querySelector('[id="' + id.replace(/"/g, '') + '"]'), k = dzRigAt(id, num);
    if (el && k) dzRigApplyTo(el, k);
  }
  dzPositionHandle();
}
function dzRigSetKey(id, num, k) {
  if (DZ.doc) { DZ.doc.setRigKey(id, num, k); dzRigApplyLive(num); dzTimelineBadges(); dzRigPanelSync(); return; }
  DZ.scene = DZ.scene || {}; DZ.scene.rig = DZ.scene.rig || {}; DZ.scene.rig[id] = DZ.scene.rig[id] || {};
  DZ.scene.rig[id][num] = { x: +k.x || 0, y: +k.y || 0, r: +k.r || 0, s: k.s == null ? 1 : +k.s };
  dzSceneSave(); dzTimelineBadges(); dzRigPanelSync();
}
function dzRigDelKey(id, num) {
  if (DZ.doc) { DZ.doc.deleteRigKey(id, num); dzTimelineBadges(); dzRigApplyLive(dzRigCur()); dzRigPanelSync(); return; }
  const trk = dzRigTracks()[id]; if (!trk || !trk[num]) return;
  delete trk[num]; if (!Object.keys(trk).length) delete DZ.scene.rig[id];
  dzSceneSave(); dzTimelineBadges(); dzRigApplyLive(dzRigCur()); dzRigPanelSync();
}
function dzRigNodeElement(node) {
  const svg = $("#dzCanvas")?.querySelector(":scope > svg");
  return svg && node ? svg.querySelector("#" + CSS.escape(node.elementId || node.id)) : null;
}
/* Resuelve el id del HUESO a partir del id de una pieza de arte. El dibujo
   puede tener un id distinto del hueso (bindRigElement); esto evita posar un
   nodo fantasma con el id del <path>/<g> al arrastrar el arte en FK. */
function dzRigNodeIdOfElement(elementId) {
  if (!DZ.doc || !elementId) return null;
  const node = Object.values(DZ.doc.scene.rig.nodes).find(n => n.elementId === elementId);
  return node ? node.id : null;
}
function dzRigParentDelta(id, dx, dy, frame) {
  const node = DZ.doc && DZ.doc.scene.rigNode(id);
  if (!node?.parentId) return { x: dx, y: dy };
  const m = DZ.doc.scene.rigWorldMatrix(node.parentId, frame), det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-9) return { x: dx, y: dy };
  return { x: (m[3] * dx - m[2] * dy) / det, y: (-m[1] * dx + m[0] * dy) / det };
}
function dzRigSelectedNode() {
  if (!DZ.doc) return null;
  const id = DZ.rigSelectedId || (DZ.sel?.id &&
    (DZ.doc.scene.rigNode(DZ.sel.id)?.id || dzRigNodeIdOfElement(DZ.sel.id)));
  const node = DZ.doc.scene.rigNode(id) || null;
  // Seleccionar en la mesa algo que no es del rig borra la pieza elegida, y
  // esta bien que asi sea. Pero sumarle un dibujo a una pieza obliga a elegir
  // justamente un dibujo que todavia NO es del rig: para ese caso se recuerda
  // cual fue la ultima pieza.
  if (node) DZ.rigUltimaPieza = node.id;
  return node;
}
/** La pieza elegida, o la ultima que lo estuvo. Para acciones que necesitan la
 *  pieza aunque la mesa este apuntando a otro dibujo. */
function dzRigPiezaDestino() {
  return dzRigSelectedNode() ||
    (DZ.rigUltimaPieza && DZ.doc?.scene.rigNode(DZ.rigUltimaPieza)) || null;
}
function dzRigSelectNode(id) {
  const node = DZ.doc?.scene.rigNode(id); if (!node) return false;
  DZ.rigSelectedId = id;
  DZ.rigSelectionSource = "rig";
  const target = dzRigNodeElement(node);
  if (target) {
    // dzSelect también actualiza inspector/capas. El guard conserva la fuente
    // de selección como hueso en vez de reinterpretarla como clic sobre arte.
    DZ.rigSelectingNode = true;
    try { dzSelect(target); } finally { DZ.rigSelectingNode = false; }
    DZ.rigSelectedId = id; DZ.rigSelectionSource = "rig";
  }
  else {
    dzDeselect(); DZ.rigSelectedId = id; DZ.rigSelectionSource = "rig";
    dzRigPanelSync(); dzRigOverlayRender();
  }
  return true;
}
function dzRigIsPageElement(el, svg) {
  if (!el || el.tagName.toLowerCase() !== "rect") return false;
  const vb = String(svg?.getAttribute("viewBox") || "0 0 1080 1080").trim().split(/[ ,]+/).map(Number);
  const pageArea = Math.max(1, Math.abs((vb[2] || 1080) * (vb[3] || 1080)));
  const width = Math.abs(parseFloat(el.getAttribute("width")) || 0);
  const height = Math.abs(parseFloat(el.getAttribute("height")) || 0);
  const fill = String(el.getAttribute("fill") || "").trim().toLowerCase().replace(/\s+/g, "");
  const stroke = String(el.getAttribute("stroke") || "none").trim().toLowerCase();
  const white = ["white", "#fff", "#ffffff", "rgb(255,255,255)", "rgba(255,255,255,1)"].includes(fill);
  return width * height >= pageArea * .20 && white && ["", "none", "transparent"].includes(stroke);
}
function dzRigDrawableElements() {
  const svg = $("#dzCanvas")?.querySelector(":scope > svg"); if (!svg) return [];
  const usable = el => !DZ_SKIP_TAGS.includes(el.tagName.toLowerCase())
    && !el.classList?.contains("dz-onion") && !el.classList?.contains("dz-penui")
    && !dzRigIsPageElement(el, svg);
  // Línea, Color y las capas de usuario son contenedores editoriales, no
  // piezas del personaje. Vincular un hueso a uno de esos <g> hacía que un
  // hueso moviese todo el nivel y que los siguientes quedaran sin dibujo.
  const pieces = [];
  const walk = el => {
    if (!usable(el)) return;
    const tag = el.tagName.toLowerCase();
    const container = tag === "g" && (el.hasAttribute("data-low-art") || el.hasAttribute("data-low-layer"));
    if (container) { [...el.children].forEach(walk); return; }
    // Un grupo creado por el usuario sí es una pieza rígida canónica: sus
    // paths se mantienen juntos y reciben una sola matriz de hueso.
    pieces.push(el);
  };
  [...svg.children].forEach(walk);
  return pieces.filter((el, index, all) => !all.some((parent, i) => i !== index && parent.contains(el)));
}

/* Un lienzo nuevo debe quedar listo para animar desde el primer momento.
 * Mantiene el documento de dibujo, pero monta la Timeline y la X-sheet del
 * mismo LowDoc para que no haya que descubrir el botón de Animación a mano. */
async function dzEnsureAnimationWorkspace() {
  if (!DZ.path && !DZ.doc) return false;   // un .low no tiene DZ.path: es el caso de «Nuevo documento», justo el que esta funcion existe para atender
  if (!DZ.anim) await dzAnimToggle();
  if (!DZ.anim) return false;
  const W = LOW.workspace?.workspaces;
  const animationWs = W?.get?.("animation");
  if (animationWs) W.activate("animation", dzWsAplicar);
  // Un layout personalizado puede haber guardado la Timeline oculta. La
  // creación de un documento nuevo tiene una promesa más básica: siempre
  // deja visible al menos la Timeline (si estaba separada, sigue separada).
  dzAnimationDock(true);
  dzTimelineReveal();
  if (!dzIsPanelDetached("timeline")) $("#dzTimeline")?.removeAttribute("hidden");
  await dzTlMount();
  return true;
}
function dzRigPieceSpec(el, index, requestedId) {
  const svg = $("#dzCanvas")?.querySelector(":scope > svg");
  let id = String(requestedId || el.id || `pieza_${index + 1}`).trim().replace(/[^\w\-áéíóúñÁÉÍÓÚÑ]/g, "_");
  if (!id) id = `pieza_${index + 1}`;
  const occupied = svg?.querySelector("#" + CSS.escape(id));
  if (occupied && occupied !== el) id = dzUniqueId(id + "_");
  el.id = id;
  let pivot = { x: 0, y: 0 }, area = 0;
  try {
    const box = el.getBoundingClientRect();
    pivot = dzRigDefaultPivot(el);
    area = Math.max(1, box.width) * Math.max(1, box.height);
  } catch (_) { /* una pieza sin caja sigue siendo registrable */ }
  el.setAttribute("data-pivot", `${Math.round(pivot.x)} ${Math.round(pivot.y)}`);
  return { id, elementId: id, pivot, area, element: el };
}
function dzRigRegisterSpecs(specs, label) {
  if (!DZ.doc || !specs.length) return [];
  const activeId = specs[0].id;
  DZ.rigSelectedId = activeId;
  DZ.sel = specs[0].element;
  dzDocCommit();
  const ids = DZ.doc.ensureRigNodes(specs, label) || [];
  const active = $("#dzCanvas")?.querySelector(":scope > svg")?.querySelector("#" + CSS.escape(activeId));
  if (active) dzSelect(active);
  dzMarkDirty(); dzBuildLayers(); dzRigPanelSync(); dzRigOverlayRender();
  return ids;
}
function dzRigRegisterSelected() {
  if (!DZ.doc || !DZ.sel) return dzSetStatus("Seleccioná una pieza del personaje en la mesa");
  const chosen = (DZ.multi || []).length > 1 ? DZ.multi.slice() : [DZ.sel];
  const pieces = chosen.filter((el, index, all) => !all.some((parent, i) => i !== index && parent.contains(el)));
  const requested = $("#rigId").value.trim();
  const specs = pieces.map((el, index) => dzRigPieceSpec(el, index, index === 0 ? requested : ""));
  const ids = dzRigRegisterSpecs(specs, specs.length > 1 ? "Registrar piezas del rig" : "Registrar pieza del rig");
  dzRigSetMode("build");
  dzSetStatus(ids.length > 1
    ? `${ids.length} piezas registradas · elegí el padre de cada una o usá Preparar dibujo`
    : `Pieza «${ids[0]}» registrada · colocá su pivote y elegí el padre`);
  return ids[0] || null;
}
function dzRigPrepareDrawing() {
  if (!DZ.doc) return dzSetStatus("Abrí una animación antes de preparar el esqueleto");
  const pieces = dzRigDrawableElements();
  if (!pieces.length) return dzSetStatus("Dibujá o importá piezas separadas antes de preparar el esqueleto");
  // Registrar objetos sólo cataloga el arte. Los huesos y sus pivotes nacen al
  // dibujar el alambre; mezclar ambas cosas generaba un segundo esqueleto
  // invisible (un nodo y un pivote por cada forma del dibujo).
  dzSnapshot();
  const svg = $("#dzCanvas")?.querySelector(":scope > svg");
  const ids = pieces.map((el, index) => {
    let id = String(el.id || `pieza_${index + 1}`).trim().replace(/[^\w\-áéíóúñÁÉÍÓÚÑ]/g, "_");
    if (!id) id = `pieza_${index + 1}`;
    const occupied = svg?.querySelector("#" + CSS.escape(id));
    if (occupied && occupied !== el) id = dzUniqueId(id + "_");
    el.id = id;
    el.setAttribute("data-rig-piece", "1");
    return id;
  });
  const limpiados = DZ.doc.removeLegacyRigArtNodes?.(ids) || [];
  for (const id of limpiados) {
    svg?.querySelector("#" + CSS.escape(id))?.removeAttribute("data-pivot");
    if (DZ.rigSelectedId === id) DZ.rigSelectedId = null;
  }
  dzDocCommit();
  dzMarkDirty(); dzBuildLayers(); dzRigPanelSync(); dzRigOverlayRender();
  dzRigSetMode("build");
  dzSetStatus(`${ids.length} objetos listos${limpiados.length ? ` · ${limpiados.length} pivotes viejos limpiados` : ""} · ahora dibujá el alambre encima y tocá Repartir`);
  return ids;
}
function dzRigLibraryAdd(keyArg) {
  if(!DZ.doc)return dzSetStatus("Abrí una animación antes de colocar un esqueleto");
  const key=typeof keyArg==="string"&&keyArg ? keyArg : ($("#rigLibrary")?.value||"human_standard"), svg=$("#dzCanvas")?.querySelector(":scope > svg");
  if(!svg)return dzSetStatus("No hay lienzo donde colocar el esqueleto");
  const vb=svg.viewBox?.baseVal, width=(vb?.width||+svg.getAttribute("width")||1000), height=(vb?.height||+svg.getAttribute("height")||1000);
  const x=vb?.x||0,y=vb?.y||0, padX=width*.12,padY=height*.07, sobreElDibujo=(typeof dzRigCajaDelDibujo==="function")&&dzRigCajaDelDibujo(svg), caja=sobreElDibujo||{x:x+padX,y:y+padY,width:width-padX*2,height:height-padY*2};
  const prefix=`${key}_${Date.now().toString(36).slice(-5)}`;
  dzSnapshot();
  const ids=LOW.animation.rigLibrary.apply(DZ.doc,key,caja,prefix);   // el esqueleto se mide SOBRE el dibujo
  if(!ids.length)return dzSetStatus("No se pudo colocar esa plantilla");
  DZ.rigSelectedId=ids[0]; dzRigSetMode("build"); dzRigSetTool("edit");
  dzRigPanelSync(); dzRigOverlayRender(); dzTimelineBadges(); dzMarkDirty();
  dzSetStatus(`${ids.length} huesos colocados ${sobreElDibujo?"encima del dibujo":"en el centro de la hoja (no hay dibujo que medir)"} · ajustá articulaciones y tocá Repartir para pegarlos al personaje`);
}

// dzCharacterLibraryRead/Write: core/personajes-2d-disco.js (la biblioteca vive en disco desde la 3.44)
function dzCharacterLibraryRender(selectedId) {
  const select = $("#rigCharacterLibrary"); if (!select || !LOW.animation.characterLibrary) return;
  const list = dzCharacterLibraryRead();
  select.innerHTML = '<option value="">Mis personajes…</option>' + list.map(p =>
    `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
  if (selectedId && list.some(p => p.id === selectedId)) select.value = selectedId;
  const remove = $("#rigCharacterDelete"); if (remove) remove.disabled = !list.length;
}
async function dzCharacterSave() {
  if (!DZ.doc) return dzSetStatus("Abrí o creá un personaje primero");
  const current = $("#rigCharacterLibrary")?.value;
  const list = dzCharacterLibraryRead(), previous = list.find(p => p.id === current);
  const name = await dzPromptModal("Guardar personaje", "nombre", previous?.name || DZ.doc.scene.name || "Mi personaje");
  if (name == null || !name.trim()) return;
  try {
    const preset = LOW.animation.characterLibrary.capture(DZ.doc, dzCanvasInner(), name,
      previous?.id || `char_${Date.now().toString(36)}`);
    const next = list.filter(p => p.id !== preset.id); next.unshift(preset);
    dzCharacterLibraryWrite(next); dzCharacterLibraryRender(preset.id);
    dzSetStatus(`Personaje «${preset.name}» guardado · podés abrir una copia en cualquier lienzo`);
  } catch (err) { sysMsg(" No se pudo guardar el personaje: " + (err.message || err)); }
}
async function dzCharacterLoad() {
  const id = $("#rigCharacterLibrary")?.value;
  const preset = dzCharacterLibraryRead().find(p => p.id === id);
  if (!preset) return dzSetStatus("Elegí un personaje guardado primero");
  if ((DZ.dirty || DZ.doc?.dirty) && !(await dzConfirmModal(`¿Reemplazar el personaje actual por una copia de «${preset.name}»?`, { ok: "Reemplazar", danger: true }))) return;
  if (!DZ.doc) await dzDocInit();
  dzSnapshot();
  dzCanvasSet(preset.drawing); dzSyncCanvasDocument(true); DZ.doc.writeDrawing(dzCanvasInner());
  DZ.doc.replaceRig(preset.rig, `Cargar personaje «${preset.name}»`);
  DZ.rigSelectedId = Object.keys(DZ.doc.scene.rig.nodes || {})[0] || null;
  dzBuildLayers(); dzRigSetMode("build"); dzRigSetTool("edit");
  dzRigPanelSync(); dzRigOverlayRender(); dzTimelineBadges(); dzMarkDirty();
  dzSetStatus(`Copia editable de «${preset.name}» cargada · la plantilla guardada no cambia`);
}
async function dzCharacterDelete() {
  const id = $("#rigCharacterLibrary")?.value;
  const list = dzCharacterLibraryRead(), preset = list.find(p => p.id === id);
  if (!preset) return dzSetStatus("Elegí una plantilla para quitar");
  if (!(await dzConfirmModal(`¿Quitar «${preset.name}» de tu biblioteca? El personaje abierto no se borra.`, { ok: "Quitar", danger: true }))) return;
  dzCharacterLibraryWrite(list.filter(p => p.id !== id)); dzCharacterLibraryRender();
  dzSetStatus(`Plantilla «${preset.name}» quitada · el personaje abierto permanece`);
}
async function dzRigImportCharacter() {
  if (!DZ.doc) await dzDocInit();
  const svg=$("#dzCanvas")?.querySelector(":scope > svg");
  if (!DZ.doc || !svg) return dzSetStatus("Abrí un lienzo antes de importar el personaje");
  const r=await api.import_character_art();
  if(!r||r.cancel)return;
  if(r.error)return sysMsg(" " + r.error);
  dzSnapshot();
  const vb=svg.viewBox?.baseVal, vx=vb?.x||0, vy=vb?.y||0,
    vw=vb?.width||+svg.getAttribute("width")||1000, vh=vb?.height||+svg.getAttribute("height")||1000;
  const imported=[];
  if(r.svg){
    const parsed=new DOMParser().parseFromString(r.svg,"image/svg+xml");
    if(parsed.querySelector("parsererror"))return dzSetStatus("Ese SVG no se pudo leer");
    const source=parsed.documentElement, src=(source.getAttribute("viewBox")||`0 0 ${source.getAttribute("width")||vw} ${source.getAttribute("height")||vh}`).trim().split(/[ ,]+/).map(Number);
    const sx=src[2]||vw, sy=src[3]||vh, scale=Math.min(vw*.8/sx,vh*.8/sy),
      tx=vx+(vw-sx*scale)/2-src[0]*scale, ty=vy+(vh-sy*scale)/2-src[1]*scale;
    const structural=new Set(["defs","style","metadata","title","desc"]);
    const visible=[...source.children].filter(child=>!structural.has(child.tagName.toLowerCase()));
    // Illustrator suele envolver todos los objetos en un único grupo "Layer 1".
    // En ese caso importamos sus hijos como piezas independientes conservando
    // los atributos heredados del grupo mediante un wrapper por objeto.
    const illustratorLayer=visible.length===1&&visible[0].tagName.toLowerCase()==="g"&&
      [...visible[0].children].filter(child=>!structural.has(child.tagName.toLowerCase())).length>1?visible[0]:null;
    const pieces=illustratorLayer
      ? [...illustratorLayer.children].filter(child=>!structural.has(child.tagName.toLowerCase())).map(child=>({child,parent:illustratorLayer}))
      : visible.map(child=>({child,parent:null}));
    for(const child of [...source.children]){
      const tag=child.tagName.toLowerCase();
      if(structural.has(tag)){
        svg.insertBefore(document.importNode(child,true),svg.firstChild); continue;
      }
    }
    for(const piece of pieces){
      let el=document.importNode(piece.child,true);
      if(piece.parent){
        const wrapper=document.createElementNS(SVGNS,"g");
        for(const attr of [...piece.parent.attributes])if(attr.name!=="id")wrapper.setAttribute(attr.name,attr.value);
        wrapper.appendChild(el); if(piece.child.id)wrapper.id=piece.child.id; el=wrapper;
      }
      const old=el.getAttribute("transform")||"";
      el.setAttribute("transform",`translate(${tx} ${ty}) scale(${scale}) ${old}`.trim());
      if(!el.id)el.id=dzUniqueId("pieza_");
      el.setAttribute("data-rig-piece","1"); dzArtAppend(svg,el); imported.push(el);
    }
  }else if(r.data){
    const el=document.createElementNS(SVGNS,"image");
    el.id=dzUniqueId("personaje_"); el.setAttribute("href",r.data);
    el.setAttribute("x",vx+vw*.1);el.setAttribute("y",vy+vh*.1);
    el.setAttribute("width",vw*.8);el.setAttribute("height",vh*.8);
    el.setAttribute("preserveAspectRatio","xMidYMid meet");el.setAttribute("opacity","1");
    el.setAttribute("data-rig-piece","1");dzArtAppend(svg,el);imported.push(el);
  }
  if(!imported.length)return dzSetStatus("El archivo no contiene piezas importables");
  dzSelect(imported[0]); dzDocCommit(); dzMarkDirty(); dzBuildLayers(); dzRigSetMode("build"); dzRigPanelSync();
  dzSetStatus(r.kind==="raster"
    ? `Personaje importado como una pieza · colocá el esqueleto; para mover miembros por separado necesitás un SVG por piezas`
    : `${imported.length} piezas SVG importadas · colocá el esqueleto encima y tocá Repartir`);
  return imported;
}
function dzRigRemoveSelected() {
  const node = dzRigSelectedNode(); if (!node) return;
  if (DZ.rigSubmode !== "build") {
    dzSetStatus(`Pasá a Construir para eliminar «${node.id}» sin alterar una pose`); return;
  }
  if (DZ.rigGestureCancel) { const cancel=DZ.rigGestureCancel; DZ.rigGestureCancel=null; cancel(); }
  DZ.rigLivePose=null; DZ.rigIKPreview=null; DZ.rigBoneGeometryPreview=null;
  if (DZ.doc.removeRigNode(node.id)) {
    DZ.sel?.removeAttribute("data-pivot"); DZ.rigSelectedId = null; DZ.rigSelectionSource = null;
    if (DZ.rigUltimaPieza === node.id) DZ.rigUltimaPieza = null;
    dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender();
    dzTimelineBadges(); dzMarkDirty();
    dzSetStatus(`Hueso «${node.id}» eliminado; el dibujo permanece intacto`);
  }
}
async function dzRigClearAll() {
  if (!DZ.doc || !Object.keys(DZ.doc.scene.rig.nodes || {}).length)
    return dzSetStatus("No hay ningún esqueleto para eliminar");
  if (!(await dzConfirmModal("¿Eliminar todo el esqueleto? El dibujo queda intacto y podés deshacer con Ctrl+Z.", { ok: "Eliminar", danger: true }))) return;
  if (!DZ.doc.clearRig()) return;
  DZ.rigSelectedId = null; DZ.rigConstraintId = null; DZ.rigLivePose = null; DZ.rigIKPreview = null;
  DZ.rigSelectionSource = null;
  document.querySelectorAll("[data-pivot]").forEach(el => el.removeAttribute("data-pivot"));
  dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender(); dzTimelineBadges(); dzMarkDirty();
  dzSetStatus("Esqueleto eliminado · el dibujo permanece intacto · Ctrl+Z para recuperarlo");
}
/* Vincula la pieza SVG seleccionada en la mesa al hueso activo del esqueleto.
   Es el puente entre «Crear hueso» (cadena ósea) y el dibujo: sin esto el
   hueso se posa solo y no arrastra el arte. */
function dzRigBindSelection() {
  // Al elegir el dibujo la selección visual deja el overlay del hueso. Se usa
  // también la última pieza activa para que el flujo «hueso → dibujo →
  // Vincular» no pierda el destino justo en el último clic.
  const node = dzRigPiezaDestino();
  if (!node) return dzSetStatus("Elegí un hueso del esqueleto primero (clic en el overlay o en la lista)");
  const el = DZ.sel;
  if (!el || !el.id) return dzSetStatus("Seleccioná en la mesa la pieza del dibujo que querés vincular");
  if (!DZ.doc.bindRigElement(node.id, el.id)) return dzSetStatus("No pude vincular: revisá que el hueso y la pieza existan");
  dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender(); dzMarkDirty();
  dzSetStatus(`«${el.id}» quedó vinculada sólo al hueso «${node.id}» · probalo antes de animar`);
}
function dzRigUnbindSelection() {
  const node = dzRigPiezaDestino();
  if (!node) return dzSetStatus("Elegí el hueso cuyo dibujo querés soltar");
  const elementId = node.elementId || node.binding?.elementId;
  if (!elementId) return dzSetStatus(`El hueso «${node.id}» no tiene un dibujo vinculado`);
  if (!DZ.doc.unbindRigElement(node.id)) return dzSetStatus("No pude soltar el vínculo");
  dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender(); dzMarkDirty();
  dzSetStatus(`«${elementId}» quedó libre · el hueso «${node.id}» se conserva`);
}
function dzRigTogglePin() {
  const node = dzRigSelectedNode(); if (!node) return dzSetStatus("Elegí una pieza del esqueleto");
  DZ.doc.setRigPinned(node.id, !node.pinned); dzRigPanelSync(); dzRigOverlayRender();
}

/* Pivote automático proximal. Si ya hay un alambre, usa la articulación
   superior que cae dentro de la pieza; sin alambre usa el centro de su corte
   superior. El centro geométrico era correcto matemáticamente pero inútil para
   hombros, caderas y cuellos. */
function dzRigDefaultPivot(el) {
  let box;
  try { box = el.getBoundingClientRect(); } catch (_) { return { x: 0, y: 0 }; }
  const upper = { x: (box.left + box.right) / 2, y: box.top };
  const fallback = dzToUser(upper.x, upper.y);
  const bones = Object.values(DZ.doc?.scene?.rig?.bones || {});
  const margin = Math.max(8, Math.min(box.width, box.height) * .12);
  let best = null;
  for (const bone of bones) {
    const local = bone.head || bone.pivot; if (!local) continue;
    let user = local;
    try { user = DZ.doc.scene.rigWorldPoint(bone.id, dzRigCur(), local); } catch (_) { /* reposo */ }
    const screen = dzFromUser(user.x, user.y); if (!screen) continue;
    if (screen.x < box.left - margin || screen.x > box.right + margin ||
        screen.y < box.top - margin || screen.y > box.bottom + margin) continue;
    const dx = screen.x - upper.x, dy = screen.y - upper.y;
    // Se prioriza el corte superior y, en empate, el más cercano al eje medio.
    const score = Math.max(0, dy) * 1.35 + Math.abs(dx) * .45 + Math.hypot(dx, dy) * .25;
    if (!best || score < best.score) best = { score, point: user };
  }
  return best ? { x: best.point.x, y: best.point.y } : fallback;
}

function dzRigUpgradeLegacyPivots() {
  if (!DZ.doc) return 0;
  let changed = 0;
  for (const node of Object.values(DZ.doc.scene.rig.nodes || {})) {
    const el = dzRigNodeElement(node); if (!el || !node.pivot) continue;
    let center;
    try {
      const b = el.getBoundingClientRect(); center = dzToUser((b.left + b.right) / 2, (b.top + b.bottom) / 2);
    } catch (_) { continue; }
    // Solo migrar el viejo valor automático (centro exacto); jamás pisar un
    // pivote que el usuario haya colocado deliberadamente.
    if (Math.hypot(node.pivot.x - center.x, node.pivot.y - center.y) > 2) continue;
    const pivot = dzRigDefaultPivot(el);
    if (Math.hypot(pivot.x - node.pivot.x, pivot.y - node.pivot.y) < 2) continue;
    DZ.doc.setRigPivot(node.id, pivot);
    el.setAttribute("data-pivot", `${Math.round(pivot.x)} ${Math.round(pivot.y)}`);
    changed++;
  }
  if (changed) { dzMarkDirty(); dzRigApplyLive(dzRigCur()); }
  return changed;
}
function dzRigEnsureVisiblePivots() {
  if (!DZ.doc) return 0;
  let changed=0;
  for(const node of Object.values(DZ.doc.scene.rig.nodes||{})) {
    if(node.pivot) continue;
    const el=dzRigNodeElement(node);
    let p=node.head||null;
    if(!p&&el) { try { p=dzRigDefaultPivot(el); } catch(_){} }
    if(!p) continue;
    DZ.doc.setRigPivot(node.id,p);
    if(el) el.setAttribute("data-pivot",`${Math.round(p.x)} ${Math.round(p.y)}`);
    changed++;
  }
  return changed;
}
function dzRigRefreshToolButtons(tool) {
  ["select", "pose", "create", "edit", "draw", "cut", "pivot"].forEach(value => {
    const id = "#rigTool" + value[0].toUpperCase() + value.slice(1);
    $(id)?.classList.toggle("on", value === tool);
  });
  $("#rigBoneTool")?.classList.toggle("on", tool === "create");
}
function dzRigAdoptCanvasTool(tool) {
  DZ.rigTool = tool;
  DZ.rigBoneTool = false;
  DZ.rigBonePreview = null;
  dzRigRefreshToolButtons(tool);
  dzRigOverlayRender();
}
function dzRigSetTool(tool) {
  if (!["select", "pose", "create", "edit", "draw", "cut", "pivot"].includes(tool)) tool = "select";
  if (DZModeMachine) tool = DZModeMachine.setRigTool(tool).rig.tool;
  else if ((DZ.rigSubmode || "build") !== "build" && ["create", "edit", "draw", "cut", "pivot"].includes(tool)) tool = "pose";
  DZ.rigTool = tool;
  DZ.rigBoneTool = tool === "create";
  // Crear/elegir huesos usa cursor nativo visible. Un pincel activo antes
  // dejaba `cursor:none` aplicado sobre el overlay completo.
  if (!["draw", "cut", "pivot"].includes(tool)) {
    $("#dzCanvas")?.classList.remove("tool-cursor-active");
    $("#dzCanvas")?.style.removeProperty("cursor");
    dzToolCursorHide();
  }
  dzRigRefreshToolButtons(tool);
  // El alambre, su selección y su edición son herramientas propias del rig.
  // No dejamos la flecha general activa por debajo: si el overlay pierde un
  // evento, la mesa tampoco puede seleccionar ni mover el arte accidentalmente.
  const canvasTool = { select:"rigselect", pose:"rigpose", create:"rigbone",
    edit:"rigedit", draw:"pencil", cut:"pliers", pivot:"pivot" }[tool];
  if (canvasTool) {
    DZ.rigToolSync = true;
    try { dzSetTool(canvasTool); } finally { DZ.rigToolSync = false; }
  }
  const n = dzRigSelectedNode();
  const status = {
    create: "Alambre: arrastrá para crear huesos · esta herramienta nunca mueve el esqueleto existente",
    edit: "Editar alambre: arrastrá una articulación o una punta del esqueleto ya creado",
    draw: "Dibujar: el alambre queda visible como guía pero no captura la tableta",
    cut: "Cortes: tocá el trazo donde termina una pieza y empieza la articulación",
    pivot: n
      ? `Pivote de «${n.id}»: hacé clic donde articula · Alt+clic lo quita`
      : "Pivotes: elegí primero un hueso del alambre"
  }[tool];
  if (status) dzSetStatus(status);
  dzRigOverlayRender();
}
function dzRigSetMode(mode) {
  // Cambiar de estado es una barrera transaccional. Un pointerup pendiente de
  // Editar no puede atravesar hacia Animar y escribir head/tail/pivot después
  // del cambio de modo.
  if (DZ.rigGestureCancel) {
    const cancelPendingRigGesture = DZ.rigGestureCancel;
    DZ.rigGestureCancel = null;
    cancelPendingRigGesture();
  }
  DZ.rigBoneGeometryPreview = null;
  DZ.rigBuildPreview = null;
  if (DZ.rigTesting) {
    dzRigDiscardPreview();
    DZ.rigTesting = false;
    DZ.rigAutoKey = DZ.rigAutoKeyBeforeTest !== false;
    const auto = $("#rigAutoKey");
    if (auto) { auto.disabled = false; auto.checked = DZ.rigAutoKey; }
  }
  const modeState = DZModeMachine?.enterRig(mode);
  DZ.rigSubmode = modeState
    ? (modeState.rig.phase === "build" ? "build" : modeState.rig.solver)
    : (["build", "fk", "ik"].includes(mode) ? mode : "build");
  // al cambiar de modo, la herramienta vuelve a una coherente con ese modo:
  // build → seleccionar;  fk/ik → posar (para que arrastrar ya pose, sin pasos extra)
  if (DZ.rigSubmode === "build") dzRigSetTool("select");
  else dzRigSetTool(DZ.rigTool === "create" || DZ.rigTool === "select" ? "pose" : DZ.rigTool);
  const construyendo = DZ.rigSubmode === "build";
  const panel = $("#dzRigPanel");
  panel.dataset.mode = DZ.rigSubmode;
  panel.dataset.estado = construyendo ? "construir" : "animar";   // gobierna que secciones se ven
  $("#rigToolPose").disabled = construyendo;
  $("#rigToolCreate").disabled = !construyendo;
  $("#rigToolEdit").disabled = !construyendo;
  ["rigToolDraw", "rigToolCut", "rigToolPivot"].forEach(id => {
    const button = $("#" + id); if (button) button.disabled = !construyendo;
  });
  // Dos estados: Construir arma el muneco, Animar lo posa. Directa/Inversa son
  // dos formas de posar DENTRO de Animar, no un tercer modo hermano: mezclarlos
  // era lo que hacia imposible saber en que se estaba parado.
  $("#rigModeBuild").classList.toggle("on", construyendo);
  $("#rigModeTest")?.classList.remove("on");
  $("#rigModeAnim")?.classList.toggle("on", !construyendo);
  $("#rigModeFk").classList.toggle("on", DZ.rigSubmode === "fk");
  $("#rigModeIk").classList.toggle("on", DZ.rigSubmode === "ik");
  const gesto = $("#rigGesto");
  if (gesto) gesto.textContent = construyendo
    ? "Objetos → alambre → pivotes → repartir."
    : (DZ.rigSubmode === "ik"
      ? "Arrastrá el rombo para acomodar la cadena."
      : "Arrastrá la manija para rotar o la articulación para mover.");
  const hints = { build: "Registrar sólo identifica el dibujo. El alambre crea los huesos; Repartir los vincula. Cortes es opcional.",
    fk: "El pivote sólo se cambia en Construir. Sin Auto-clave, el gesto es una prueba: Enter la clava, Esc la descarta.",
    ik: "Elegí una cadena y arrastrá el rombo: los dos huesos se clavan en una sola operación." };
  $("#rigHint").textContent = hints[DZ.rigSubmode]; dzRigOverlayRender();
}

function dzRigEnterTest() {
  if (!DZ.doc) return dzSetStatus("Abrí una animación antes de probar el rig");
  const readiness = dzRigReadinessStatus();
  if (!readiness.readyToTest)
    return dzSetStatus("Todavía no hay un esqueleto válido para probar · colocá o dibujá huesos primero");
  dzRigDiscardPreview();
  DZ.rigAutoKeyBeforeTest = DZ.rigAutoKey;
  DZ.rigTesting = true;
  DZ.rigAutoKey = false;
  const state = DZModeMachine?.enterRig("test");
  DZ.rigSubmode = state?.rig?.solver || "fk";
  const panel = $("#dzRigPanel");
  panel.dataset.mode = DZ.rigSubmode;
  panel.dataset.estado = "probar";
  const auto = $("#rigAutoKey");
  if (auto) { auto.checked = false; auto.disabled = true; }
  $("#rigModeBuild").classList.remove("on");
  $("#rigModeTest").classList.add("on");
  $("#rigModeAnim").classList.remove("on");
  $("#rigModeFk").classList.toggle("on", DZ.rigSubmode === "fk");
  $("#rigModeIk").classList.toggle("on", DZ.rigSubmode === "ik");
  dzRigSetTool("pose");
  $("#rigGesto").textContent = "Mové el personaje libremente · Esc restaura · aquí nunca se crean claves.";
  $("#rigHint").textContent = readiness.readyToAnimate
    ? "Prueba segura: comprobá jerarquía, pivotes y piezas. Pasá a Animar cuando responda correctamente."
    : "El esqueleto se puede probar, pero todavía no tiene arte vinculado. Volvé a Construir y tocá Repartir.";
  dzRigOverlayRender(); dzRigPanelSync();
  dzSetStatus("Modo Probar · ninguna pose se guarda y Escape restaura el personaje");
}

function dzRigToggleBoneTool() {
  if (!DZ.doc) return dzSetStatus("Abrí una animación antes de crear huesos");
  dzRigSetMode("build");
  dzRigSetTool(DZ.rigTool === "create" ? "select" : "create");
  dzSetStatus(DZ.rigBoneTool
    ? "Crear hueso: arrastrá desde la articulación hasta la punta · empezá cerca de otra punta para encadenarlo"
    : "Herramienta de huesos desactivada");
}

function dzRigBoneId() {
  const bones = DZ.doc?.scene.rig.bones || {};
  let index = Object.keys(bones).length + 1, id = "hueso_" + index;
  while (bones[id]) id = "hueso_" + (++index);
  return id;
}

function dzRigNearestBoneTail(point, maxDistance = 18 / Math.max(.1, DZ.zoom || 1)) {
  let best = null;
  for (const bone of Object.values(DZ.doc?.scene.rig.bones || {})) {
    if (!bone.tail) continue;
    const tail = DZ.doc.scene.rigWorldPoint(bone.id, dzRigCur(), bone.tail);
    const distance = Math.hypot(tail.x - point.x, tail.y - point.y);
    if (distance <= maxDistance && (!best || distance < best.distance)) best = { bone, point: tail, distance };
  }
  return best;
}

function dzRigBoneCreateDrag(e, forced = null) {
  if (!DZ.doc || !DZ.rigBoneTool || DZ.rigSubmode !== "build") return;
  e.preventDefault(); e.stopPropagation();
  const overlay = $("#dzRigOverlay");
  try { overlay.setPointerCapture?.(e.pointerId); } catch (_) { /* WebView sin captura */ }
  const pointerId = e.pointerId, rawHead = forced?.head || dzToUser(e.clientX, e.clientY);
  const snap = forced?.parentId ? { bone: DZ.doc.scene.rigBone(forced.parentId), point: rawHead } :
    dzRigNearestBoneTail(rawHead);
  const head = snap?.point || rawHead, parentId = forced?.parentId || snap?.bone?.id || null;
  DZ.rigBonePreview = { head, tail: head, parentId };
  let gestureToken = null;
  const preview = ev => {
    if (ev.pointerId !== pointerId) return;
    DZ.rigBonePreview = { head, tail: dzToUser(ev.clientX, ev.clientY), parentId };
    dzRigOverlayRender();
  };
  const cleanup = () => {
    try { overlay.releasePointerCapture?.(e.pointerId); } catch (_) { /* */ }
    document.removeEventListener("pointermove", preview);
    document.removeEventListener("pointerup", finish);
    document.removeEventListener("pointercancel", cancel);
  };
  // Crea el hueso, lo selecciona y —si hay una pieza de arte debajo de la
  // articulación— la vincula al hueso de una vez. Así «Crear hueso» mueve el
  // dibujo sin un paso extra, como se espera de un esqueleto (Moho/Harmony).
  const commit = (tailPoint) => {
    const id = dzRigBoneId();
    DZ.doc.ensureRigBone(id, { name: id, parentId, head, pivot: head, tail: tailPoint });
    DZ.rigSelectedId = id;
    // El centro del hueso cae sobre la pieza que controla; la articulación
    // inicial suele estar justo entre torso/brazo y daba vínculos ambiguos.
    const samples = [
      { x: head.x + (tailPoint.x - head.x) * .55, y: head.y + (tailPoint.y - head.y) * .55 },
      { x: head.x + (tailPoint.x - head.x) * .78, y: head.y + (tailPoint.y - head.y) * .78 },
      head,
    ];
    const alreadyBound = new Set(Object.values(DZ.doc.scene.rig.nodes)
      .filter(n => n.id !== id && n.elementId).map(n => n.elementId));
    let artId = null;
    for (const sample of samples) {
      const client = dzFromUser(sample.x, sample.y); if (!client) continue;
      const art = dzRigArtAtPoint(client.x, client.y);
      if (!art || alreadyBound.has(art.id)) continue;
      // Una pieza sin nombre recibe nombre de PIEZA, no el del hueso: si adopta
      // "hueso_12" el dibujo y su esqueleto pasan a llamarse igual y no hay
      // forma de distinguirlos en la lista ni en el archivo.
      if (art && !art.id) art.id = dzUniqueId("pieza_");
      if (art && art.id && DZ.doc.bindRigElement(id, art.id)) artId = art.id;
      if (artId) break;
    }
    dzRigPanelSync(); dzRigOverlayRender(); dzTimelineBadges(); dzMarkDirty();
    dzSetStatus((parentId ? "Hueso «" + id + "» conectado a «" + parentId + "»" : "Hueso raíz «" + id + "» creado")
      + (artId ? " y vinculado a «" + artId + "»" : " · Vincular dibujo para que mueva el arte")
      + " · arrastrá desde su punta para continuar la cadena");
  };
  const finish = ev => {
    if (ev.pointerId !== pointerId) return; cleanup();
    const value = DZ.rigBonePreview; DZ.rigBonePreview = null;
    if (!value) { dzRigOverlayRender(); return; }
    // clic corto (sin arrastrar): crea un hueso de longitud mínima horizontal
    // en vez de no hacer nada — el usuario lo ve al instante y lo puede editar.
    let tail = value.tail;
    if (Math.hypot(tail.x - head.x, tail.y - head.y) < 4) tail = { x: head.x + 28, y: head.y };
    commit(tail);
  };
  const cancel = () => { cleanup(); dzRigFinishGesture(gestureToken); DZ.rigBonePreview = null; dzRigOverlayRender(); };
  gestureToken = dzRigTrackGesture(cancel);
  document.addEventListener("pointermove", preview);
  document.addEventListener("pointerup", finish);
  document.addEventListener("pointercancel", cancel);
}

function dzRigBoneGeometryDrag(e, node, handle) {
  if (!DZ.doc || DZ.rigSubmode !== "build" || !node?.head || !node?.tail) return;
  e.preventDefault(); e.stopPropagation(); dzRigSelectNode(node.id);
  const pointerId = e.pointerId, start = dzToUser(e.clientX, e.clientY);
  const nodes=DZ.doc.scene.rig.nodes;
  const original=Object.fromEntries(Object.values(nodes).filter(n=>n.head&&n.tail)
    .map(n=>[n.id,{head:{...n.head},tail:{...n.tail},parentId:n.parentId}]));
  let gestureToken = null;
  const descendants=(id,out=new Set())=>{for(const n of Object.values(nodes))if(n.parentId===id&&!out.has(n.id)){out.add(n.id);descendants(n.id,out);}return out;};
  const joined=(parent,child)=>{
    if(!parent||!child)return false;
    const length=Math.hypot(parent.tail.x-parent.head.x,parent.tail.y-parent.head.y);
    return Math.hypot(parent.tail.x-child.head.x,parent.tail.y-child.head.y)<=Math.max(8,length*.12);
  };
  const preview = ev => {
    if (ev.pointerId !== pointerId) return;
    const point = dzToUser(ev.clientX, ev.clientY);
    const updates={};
    if (handle === "tail") {
      updates[node.id]={head:{...original[node.id].head},tail:point};
      for(const child of Object.values(nodes).filter(n=>n.parentId===node.id&&original[n.id]&&joined(original[node.id],original[n.id])))
        updates[child.id]={head:point,tail:{...original[child.id].tail}};
    } else if(handle === "head") {
      updates[node.id]={head:point,tail:{...original[node.id].tail}};
      const parent=node.parentId&&original[node.parentId];
      if(parent&&joined(parent,original[node.id]))updates[node.parentId]={head:{...parent.head},tail:point};
    } else {
      const dx = point.x - start.x, dy = point.y - start.y;
      const moving=new Set([node.id,...descendants(node.id)]);
      for(const id of moving){const base=original[id];if(base)updates[id]={head:{x:base.head.x+dx,y:base.head.y+dy},tail:{x:base.tail.x+dx,y:base.tail.y+dy}};}
      const parent=node.parentId&&original[node.parentId];
      if(parent&&joined(parent,original[node.id]))updates[node.parentId]={head:{...parent.head},tail:{...updates[node.id].head}};
    }
    DZ.rigBoneGeometryPreview = updates;
    dzRigOverlayRender();
  };
  const cleanup = () => {
    document.removeEventListener("pointermove", preview);
    document.removeEventListener("pointerup", finish);
    document.removeEventListener("pointercancel", cancel);
  };
  const finish = ev => {
    if (ev.pointerId !== pointerId) return; cleanup();
    if (!dzRigFinishGesture(gestureToken)) return;
    const value = DZ.rigBoneGeometryPreview; DZ.rigBoneGeometryPreview = null;
    // Segunda validación en el punto de escritura. El gesto pudo empezar en
    // Construir y terminar después de pulsar Animar.
    if (DZ.rigSubmode !== "build" || DZ.rigTool !== "edit") {
      dzRigOverlayRender();
      return dzSetStatus("Edición cancelada · Animar conserva intacta la forma del esqueleto");
    }
    if (value && DZ.doc.setRigBoneGeometries(value, handle==="body"?"Mover rama del esqueleto":"Editar articulación")) {
      dzRigPanelSync(); dzRigOverlayRender(); dzMarkDirty();
      dzSetStatus(handle === "body" ? "Rama movida sin separar la jerarquía" : "Articulación actualizada sin abrir la cadena");
    } else dzRigOverlayRender();
  };
  const cancel = () => { cleanup(); dzRigFinishGesture(gestureToken); DZ.rigBoneGeometryPreview = null; dzRigOverlayRender(); };
  gestureToken = dzRigTrackGesture(cancel);
  document.addEventListener("pointermove", preview);
  document.addEventListener("pointerup", finish);
  document.addEventListener("pointercancel", cancel);
}

/* ══ FK sobre el overlay del esqueleto ═════════════════════════════════════
   En modo FK podés POSAR el hueso directamente desde el esqueleto:
   • arrastrar el cuerpo o la punta  → rota el hueso sobre su pivote;
   • arrastrar la articulación        → mueve el hueso (y sus hijos siguen).
   Antes el overlay sólo seleccionaba; ahora el gesto se vuelve clave de rig. */
function dzRigBoneFKDrag(e, node, mode) {
  if (!DZ.doc || DZ.rigSubmode !== "fk" || !node) return;
  e.preventDefault(); e.stopPropagation(); dzRigSelectNode(node.id);
  const pointerId = e.pointerId, frame = dzRigCur(), start = dzToUser(e.clientX, e.clientY);
  const pivot = node.pivot
    ? DZ.doc.scene.rigWorldPoint(node.id, frame, node.pivot)
    : (node.head ? DZ.doc.scene.rigWorldPoint(node.id, frame, node.head) : { x: 0, y: 0 });
  const k0 = dzRigLocalAt(node.id, frame) || { x: 0, y: 0, r: 0, sx: 1, sy: 1 };
  const a0 = Math.atan2(start.y - pivot.y, start.x - pivot.x);
  let tocaElTope = false;   // para poder explicar por que dejo de girar
  // El giro se ACUMULA: atan2 devuelve entre -180 y 180, asi que al cruzar esa
  // linea el angulo salta al otro extremo y el gesto no podia pasar de media
  // vuelta —parecia que el hueso hacia tope—. Se lleva la cuenta del recorrido
  // real para poder dar vueltas enteras.
  let aPrevio = a0, giroAcumulado = 0;
  let gestureToken = null;
  const move = (ev) => {
    if (ev.pointerId !== pointerId) return;
    const p = dzToUser(ev.clientX, ev.clientY), pose = { ...k0 };
    if (mode === "translate") {
      const local = dzRigParentDelta(node.id, p.x - start.x, p.y - start.y, frame);
      pose.x = (k0.x || 0) + local.x; pose.y = (k0.y || 0) + local.y;
    } else {
      const a = Math.atan2(p.y - pivot.y, p.x - pivot.x);
      // frenado EN VIVO contra los topes del hueso: si solo se clampeara al
      // soltar, el brazo pasaria de largo y despues pegaria un salto atras.
      // Sin tope (el rango completo) gira libre: tiene que poder dar la vuelta.
      let paso = a - aPrevio;
      if (paso > Math.PI) paso -= 2 * Math.PI;
      else if (paso < -Math.PI) paso += 2 * Math.PI;
      giroAcumulado += paso;
      aPrevio = a;
      const crudo = (k0.r || 0) + giroAcumulado * 180 / Math.PI;
      pose.r = LOW.animation.rigAplicarTope(node.limits, crudo);
      tocaElTope = Math.abs(pose.r - crudo) > 0.5;
    }
    DZ.rigLivePose = { [node.id]: pose };
    dzRigApplyLive(frame, DZ.rigLivePose);
  };
  const cleanup = () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", cancel);
  };
  const up = (ev) => {
    if (ev.pointerId !== pointerId) return; cleanup();
    if (!dzRigFinishGesture(gestureToken)) return;
    const pose = DZ.rigLivePose && DZ.rigLivePose[node.id];
    if (pose) {
      if (DZ.rigAutoKey === false) {
        dzRigPanelSync();
        dzSetStatus("Pose de prueba en F" + frame + " · Enter clava, Esc descarta");
        return;
      }
      DZ.rigLivePose = null;
      dzRigSetKey(node.id, frame, pose);
      // Si dejo de girar antes de donde lo llevabas, no es que se colgo: lo paro
      // su tope. Decirlo evita que parezca una falla del programa.
      dzSetStatus(tocaElTope
        ? "«" + node.id + "» llegó a su tope de giro (" + (node.limits?.min ?? -180) +
          "° a " + (node.limits?.max ?? 180) + "°) · se cambia en Construir"
        : "Hueso «" + node.id + "» posado en F" + frame + (mode === "translate" ? " (mover)" : " (rotar)"));
    } else {
      DZ.rigLivePose = null;
      dzRigApplyLive(frame); dzRigOverlayRender();
    }
  };
  const cancel = () => { cleanup(); dzRigFinishGesture(gestureToken); DZ.rigLivePose = null; dzRigApplyLive(frame); dzRigOverlayRender(); };
  gestureToken = dzRigTrackGesture(cancel);
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", cancel);
}

function dzRigBuildPivotDrag(e, node) {
  if (!DZ.doc || DZ.rigSubmode !== "build") return;
  e.preventDefault(); e.stopPropagation();
  const target = dzRigNodeElement(node); dzRigSelectNode(node.id);
  const pointerId = e.pointerId;
  let gestureToken = null;
  const preview = ev => {
    if (ev.pointerId !== pointerId) return;
    DZ.rigBuildPreview = { nodeId: node.id, pivot: dzToUser(ev.clientX, ev.clientY) };
    dzRigOverlayRender();
  };
  const finish = ev => {
    if (ev.pointerId !== pointerId) return;
    document.removeEventListener("pointermove", preview);
    document.removeEventListener("pointerup", finish);
    document.removeEventListener("pointercancel", cancel);
    if (!dzRigFinishGesture(gestureToken)) return;
    const value = DZ.rigBuildPreview; DZ.rigBuildPreview = null;
    if (DZ.rigSubmode !== "build" || !["pivot", "edit"].includes(DZ.rigTool)) {
      dzRigOverlayRender();
      return dzSetStatus("Pivote sin cambios · sólo se edita en Construir");
    }
    if (value?.nodeId === node.id) {
      DZ.doc.setRigPivot(node.id, value.pivot);
      target?.setAttribute("data-pivot", `${Math.round(value.pivot.x)} ${Math.round(value.pivot.y)}`);
      dzRigPanelSync(); dzRigOverlayRender(); dzMarkDirty();
      dzSetStatus(`Pivote de «${node.id}» colocado · ahora arrastrá su cuadrado al padre`);
    } else dzRigOverlayRender();
  };
  const cancel = () => {
    DZ.rigBuildPreview = null;
    document.removeEventListener("pointermove", preview);
    document.removeEventListener("pointerup", finish);
    document.removeEventListener("pointercancel", cancel);
    dzRigFinishGesture(gestureToken);
    dzRigOverlayRender();
  };
  gestureToken = dzRigTrackGesture(cancel);
  document.addEventListener("pointermove", preview);
  document.addEventListener("pointerup", finish);
  document.addEventListener("pointercancel", cancel);
}

function dzRigBuildLinkDrag(e, node) {
  if (!DZ.doc || DZ.rigSubmode !== "build") return;
  e.preventDefault(); e.stopPropagation();
  const pointerId = e.pointerId;
  let gestureToken = null;
  const pointer = ev => ({ x: ev.clientX, y: ev.clientY });
  DZ.rigLinkPreview = { childId: node.id, pointer: pointer(e) };
  const preview = ev => {
    if (ev.pointerId !== pointerId) return;
    DZ.rigLinkPreview = { childId: node.id, pointer: pointer(ev) }; dzRigOverlayRender();
  };
  const cleanup = () => {
    document.removeEventListener("pointermove", preview);
    document.removeEventListener("pointerup", finish);
    document.removeEventListener("pointercancel", cancel);
  };
  const finish = ev => {
    if (ev.pointerId !== pointerId) return; cleanup();
    if (!dzRigFinishGesture(gestureToken)) return;
    const hit = document.elementsFromPoint(ev.clientX, ev.clientY)
      .find(el => el.classList?.contains("dz-rig-joint") && el.dataset.id !== node.id);
    DZ.rigLinkPreview = null;
    const parentId = hit?.dataset.id || null;
    const changed = DZ.doc.setRigParent(node.id, parentId);
    if (changed === false && parentId) dzSetStatus("Ese vínculo formaría un ciclo y no se aplicó");
    else dzSetStatus(parentId ? `«${node.id}» vinculada a «${parentId}»` : `«${node.id}» quedó sin padre`);
    dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender(); dzMarkDirty();
  };
  const cancel = () => { cleanup(); dzRigFinishGesture(gestureToken); DZ.rigLinkPreview = null; dzRigOverlayRender(); };
  gestureToken = dzRigTrackGesture(cancel);
  document.addEventListener("pointermove", preview);
  document.addEventListener("pointerup", finish);
  document.addEventListener("pointercancel", cancel);
}
function dzRigKeyAll() {
  if (!DZ.doc) return;
  const poses = Object.fromEntries(Object.keys(DZ.doc.scene.rig.nodes).map(id => [id, DZ.doc.scene.rigPose(id, dzRigCur())]));
  if (DZ.doc.setRigPoseKeys(poses, dzRigCur(), "Clave global del rig")) {
    dzRigApplyLive(dzRigCur()); dzTimelineBadges(); dzRigPanelSync(); dzSetStatus(`Pose global clavada en F${dzRigCur()}`);
  }
}
function dzRigResetPose() {
  const node = dzRigSelectedNode(); if (!node) return;
  DZ.doc.setRigKey(node.id, dzRigCur(), { x: 0, y: 0, r: 0, sx: 1, sy: 1 });
  dzRigApplyLive(dzRigCur()); dzRigPanelSync();
}
/* pose de prueba (auto-clave OFF): Enter la clava, Esc la descarta */
function dzRigCommitPreview() {
  if (DZ.rigTesting) return false;
  const frame = dzRigCur();
  if (DZ.rigIKPreview && DZ.doc) {
    const p = DZ.rigIKPreview; DZ.rigIKPreview = null;
    const ok = DZ.doc.setRigIKTarget(p.constraintId, frame, p.target);
    dzRigApplyLive(frame); dzTimelineBadges(); dzRigPanelSync(); dzRigOverlayRender();
    return ok;
  }
  if (DZ.rigLivePose) {
    const poses = DZ.rigLivePose; DZ.rigLivePose = null;
    DZ.doc.setRigPoseKeys(poses, frame, "Clave de pose");
    dzRigApplyLive(frame); dzTimelineBadges(); dzRigPanelSync(); dzRigOverlayRender();
    return true;
  }
  return false;
}
function dzRigDiscardPreview() {
  const had = !!(DZ.rigLivePose || DZ.rigIKPreview);
  DZ.rigLivePose = null; DZ.rigIKPreview = null;
  if (had) { dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender(); }
  return had;
}
function dzRigCreateIK() {
  if (!DZ.doc) return;
  const id = DZ.doc.createRigIK($("#rigIkRoot").value, $("#rigIkMid").value, $("#rigIkEnd").value);
  if (!id) return dzSetStatus("IK necesita una cadena consecutiva con tres pivotes: hombro → codo → extremo");
  DZ.rigConstraintId = id; dzRigSetMode("ik"); dzRigPanelSync(); dzRigOverlayRender();
  dzSetStatus("Cadena IK creada · arrastrá el rombo verde para posar");
}
function dzRigDeleteIK() {
  if (!DZ.doc || !DZ.rigConstraintId) return;
  DZ.doc.deleteRigConstraint(DZ.rigConstraintId); DZ.rigConstraintId = null; dzRigPanelSync(); dzRigOverlayRender();
}
function dzRigFlipIK() {
  if (!DZ.doc || !DZ.rigConstraintId) return;
  const c = DZ.doc.scene.rigConstraint(DZ.rigConstraintId); if (!c) return;
  DZ.doc.setRigIKBend(c.id, c.bend === -1 ? 1 : -1);
  const target = DZ.doc.scene.rigTargetAt(c.id, dzRigCur()); if (target) DZ.doc.setRigIKTarget(c.id, dzRigCur(), target);
  dzRigApplyLive(dzRigCur()); dzRigPanelSync();
}
/** Si el extremo quedo lejos del objetivo, POR QUE. Sin esto el brazo se queda
 *  corto y no hay forma de saber si falta alcance o lo frena un tope. */
function dzRigIKPorQueNoLlega(constraintId, target) {
  const sc = DZ.doc && DZ.doc.scene, c = sc && sc.rigConstraint(constraintId);
  if (!c || !target) return null;
  const root = sc.rigNode(c.rootId), mid = sc.rigNode(c.midId), end = sc.rigNode(c.effectorId);
  if (!root || !mid || !end || !root.pivot || !mid.pivot || !end.pivot) return null;
  const frame = dzRigCur();
  const donde = sc.rigWorldPoint(end.id, frame, end.pivot);
  const error = Math.hypot(donde.x - target.x, donde.y - target.y);
  if (error <= 2) return null;                       // llego: nada que explicar

  const l1 = Math.hypot(mid.pivot.x - root.pivot.x, mid.pivot.y - root.pivot.y);
  const l2 = Math.hypot(end.pivot.x - mid.pivot.x, end.pivot.y - mid.pivot.y);
  const base = sc.rigWorldPoint(root.id, frame, root.pivot);
  const dist = Math.hypot(target.x - base.x, target.y - base.y);
  if (dist > l1 + l2 + 1)
    return `El objetivo est\u00e1 m\u00e1s lejos de lo que da el brazo (${Math.round(dist)} px ` +
      `contra ${Math.round(l1 + l2)} de alcance) \u00b7 se estir\u00f3 todo lo que pudo`;

  // esta al alcance y aun asi no llega: lo frena un tope
  const pegado = [root, mid].find(n => {
    const r = sc.rigPose(n.id, frame).r;
    return Math.abs(r - (n.limits?.min ?? -180)) < 0.5 || Math.abs(r - (n.limits?.max ?? 180)) < 0.5;
  });
  if (pegado)
    return `El tope de \u00ab${pegado.id}\u00bb no lo deja llegar \u00b7 prob\u00e1 ` +
      `«Invertir» o ampli\u00e1 su l\u00edmite`;
  return `Qued\u00f3 a ${Math.round(error)} px del objetivo`;
}

/** El pole efectivo de una cadena: el que el animador ya definió, o el que LOW
 *  ofrece del lado por el que la cadena YA dobla. Aceptar la oferta no mueve
 *  nada; por eso puede mostrarse sin haber escrito todavía en el documento. */
function dzRigPolePoint(c, frame) {
  const sc = DZ.doc && DZ.doc.scene;
  if (!sc || !c) return null;
  const guardado = sc.rigPoleAt(c.id, frame);
  if (guardado) return guardado;
  const root = sc.rigNode(c.rootId), mid = sc.rigNode(c.midId), end = sc.rigNode(c.effectorId);
  if (!root?.pivot || !mid?.pivot || !end?.pivot) return null;
  return LOW.rigging.input.suggestedPole({
    root: sc.rigWorldPoint(c.rootId, frame, root.pivot),
    joint: sc.rigWorldPoint(c.midId, frame, mid.pivot),
    effector: sc.rigWorldPoint(c.effectorId, frame, end.pivot) });
}

/** Arrastrar el pole mueve la articulación en vivo, pero no escribe nada hasta
 *  soltar: Escape o perder el contacto de la tableta dejan la cadena como
 *  estaba, igual que el resto de los gestos del rig. */
function dzRigPoleDrag(e, constraintId) {
  if (!DZ.doc) return;
  e.preventDefault(); e.stopPropagation();
  const pointerId = e.pointerId;
  let gestureToken = null;
  const preview = ev => {
    if (ev.pointerId !== pointerId) return;
    const pole = dzToUser(ev.clientX, ev.clientY), num = dzRigCur();
    const solved = DZ.doc.scene.rigSolveIK(constraintId, num,
      DZ.doc.scene.rigTargetAt(constraintId, num), pole);
    if (!solved) return;
    DZ.rigPolePreview = { constraintId, pole };
    dzRigApplyLive(num, solved.poses);
  };
  const cleanup = () => {
    document.removeEventListener("pointermove", preview);
    document.removeEventListener("pointerup", finish);
    document.removeEventListener("pointercancel", cancel);
  };
  const cancel = () => { cleanup(); dzRigFinishGesture(gestureToken); DZ.rigPolePreview = null; dzRigApplyLive(dzRigCur()); };
  const finish = ev => {
    if (ev.pointerId !== pointerId) return; cleanup();
    if (!dzRigFinishGesture(gestureToken)) return;
    const value = DZ.rigPolePreview;
    DZ.rigPolePreview = null;
    if (value && DZ.doc.setRigIKPole(constraintId, dzRigCur(), value.pole)) {
      dzRigApplyLive(dzRigCur()); dzTimelineBadges(); dzRigPanelSync();
      dzSetStatus(`Pole clavado en F${dzRigCur()} · la articulación lo sigue`);
    } else dzRigApplyLive(dzRigCur());
  };
  gestureToken = dzRigTrackGesture(cancel);
  document.addEventListener("pointermove", preview);
  document.addEventListener("pointerup", finish);
  document.addEventListener("pointercancel", cancel);
}

/** Emparejar: el objetivo IK viaja a donde la cadena ya está en FK. Después de
 *  esto se puede posar por IK sin que el dibujo pegue un salto. */
function dzRigMatchIK() {
  if (!DZ.doc || !DZ.rigConstraintId) return dzSetStatus("Elegí una cadena IK primero");
  if (!DZ.doc.matchRigIK(DZ.rigConstraintId, dzRigCur()))
    return dzSetStatus("La cadena no tiene los tres pivotes necesarios");
  dzRigApplyLive(dzRigCur()); dzTimelineBadges(); dzRigPanelSync(); dzRigOverlayRender();
  dzSetStatus(`Objetivo IK emparejado con la pose de F${dzRigCur()}`);
}

/** Clavar o soltar el apoyo de la cadena activa en el cuadro actual. Clavar no
 *  mueve nada; a partir de ahí, mover el cuerpo deja de arrastrar el pie. */
function dzRigTogglePin() {
  if (!DZ.doc || !DZ.rigConstraintId) return dzSetStatus("Elegí una cadena IK primero");
  const frame = dzRigCur(), clavado = DZ.doc.scene.rigPinnedAt(DZ.rigConstraintId, frame);
  if (!DZ.doc.setRigPin(DZ.rigConstraintId, frame, !clavado))
    return dzSetStatus("La cadena no admite apoyo en este cuadro");
  dzRigApplyLive(frame); dzTimelineBadges(); dzRigPanelSync(); dzRigOverlayRender();
  dzSetStatus(clavado ? `Apoyo suelto desde F${frame}` : `Apoyo clavado en F${frame} · el cuerpo ya no lo arrastra`);
}

/** El camino inverso: hornear la pose del cuadro y apagar la cadena, para
 *  seguir a mano desde donde quedó. */
function dzRigMatchFK() {
  if (!DZ.doc || !DZ.rigConstraintId) return dzSetStatus("Elegí una cadena IK primero");
  if (!DZ.doc.matchRigFK(DZ.rigConstraintId, dzRigCur()))
    return dzSetStatus("No hay pose que pasar a FK en este cuadro");
  dzRigApplyLive(dzRigCur()); dzTimelineBadges(); dzRigPanelSync(); dzRigOverlayRender();
  dzSetStatus(`Cadena en FK desde F${dzRigCur()} · la pose quedó clavada`);
}

function dzRigIKDrag(e, constraintId) {
  if (!DZ.doc) return;
  e.preventDefault(); e.stopPropagation(); const pointerId = e.pointerId;
  let gestureToken = null;
  const preview = ev => {
    if (ev.pointerId !== pointerId) return;
    const target = dzToUser(ev.clientX, ev.clientY), solved = DZ.doc.scene.rigSolveIK(constraintId, dzRigCur(), target);
    if (!solved) return;
    DZ.rigIKPreview = { constraintId, target: solved.target, poses: solved.poses }; dzRigApplyLive(dzRigCur(), solved.poses);
  };
  const cleanup = () => {
    document.removeEventListener("pointermove", preview);
    document.removeEventListener("pointerup", finish);
    document.removeEventListener("pointercancel", cancel);
  };
  const cancel = () => { cleanup(); dzRigFinishGesture(gestureToken); DZ.rigIKPreview = null; dzRigApplyLive(dzRigCur()); };
  const finish = ev => {
    if (ev.pointerId !== pointerId) return; cleanup();
    if (!dzRigFinishGesture(gestureToken)) return;
    const value = DZ.rigIKPreview;
    if (value && DZ.rigAutoKey === false) {
      dzSetStatus(`Objetivo IK de prueba en F${dzRigCur()} · Enter clava, Esc descarta`);
      return;
    }
    DZ.rigIKPreview = null;
    if (value && DZ.doc.setRigIKTarget(constraintId, dzRigCur(), value.target)) {
      dzRigApplyLive(dzRigCur()); dzTimelineBadges(); dzRigPanelSync();
      dzSetStatus(dzRigIKPorQueNoLlega(constraintId, value.target) ||
        `Pose IK clavada en F${dzRigCur()}`);
    }
  };
  gestureToken = dzRigTrackGesture(cancel);
  document.addEventListener("pointermove", preview); document.addEventListener("pointerup", finish); document.addEventListener("pointercancel", cancel);
}
// LIPSYNC POR AMPLITUD y diales de cara, manos y ojos: ui/app/lipsync-y-diales.js
// RIG: el esqueleto sobre el dibujo, el esquema y el panel: ui/app/rig-vista.js
/* ══ TUTORIAL DEL RIG ═══════════════════════════════════════════════════════
   El sistema no se explica solo: piezas y huesos son la MISMA entidad, y la
   jerarquía se arma en la mesa y no en la línea de tiempo como en Harmony u
   OpenToonz. Esto vive dentro del programa (Ayuda → Cómo se riggea un
   personaje) porque un tutorial que hay que ir a buscar afuera no se lee. */
/** Arrastrar un punto de la curva doblа la pieza y deja la clave en el cuadro.
 *  El punto se guarda en el espacio del DIBUJO —no en el de la pantalla—, o el
 *  doblez saldria torcido en cuanto la pieza tuviera rotacion. */
function dzRigDeformadorDrag(e, node, indice) {
  if (!DZ.doc) return;
  e.preventDefault(); e.stopPropagation();
  dzRigSelectNode(node.id);
  const frame = dzRigCur(), pointerId = e.pointerId;
  const sc = DZ.doc.scene;
  const partida = sc.rigDeformerAt(node.id, frame);
  if (!partida) return;
  let ultimo = null, gestureToken = null;
  const mover = ev => {
    if (ev.pointerId !== pointerId) return;
    const enUsuario = dzToUser(ev.clientX, ev.clientY);
    const local = sc.rigLocalPoint(node.id, frame, enUsuario);
    ultimo = partida.map((q, i) => i === indice ? { x: local.x, y: local.y } : q);
    DZ.rigDeformerPreview = { boneId: node.id, frame, points: ultimo };
    dzRigApplyLive(frame); dzRigOverlayRender();
  };
  const cleanup = () => {
    document.removeEventListener("pointermove", mover);
    document.removeEventListener("pointerup", soltar);
    document.removeEventListener("pointercancel", cancelar);
  };
  const soltar = ev => {
    if (ev.pointerId !== pointerId) return;
    cleanup();
    if (!dzRigFinishGesture(gestureToken)) return;
    DZ.rigDeformerPreview = null;
    if (!ultimo) return;
    DZ.doc.setRigDeformerKey(node.id, frame, ultimo);
    dzRigApplyLive(frame); dzRigOverlayRender();
    dzRigPanelSync(); dzMarkDirty();
    dzSetStatus("\u00ab" + node.id + "\u00bb doblada en F" + frame +
      " \u00b7 punto " + (indice + 1) + " de " + partida.length);
  };
  const cancelar = () => {
    cleanup(); dzRigFinishGesture(gestureToken); DZ.rigDeformerPreview = null;
    dzRigApplyLive(frame); dzRigOverlayRender();
  };
  gestureToken = dzRigTrackGesture(cancelar);
  document.addEventListener("pointermove", mover);
  document.addEventListener("pointerup", soltar);
  document.addEventListener("pointercancel", cancelar);
}

/** La curva de reposo que le corresponde a una pieza: su eje largo, con tres
 *  puntos. Es la que hace que doblar "para arriba" doble como uno espera. */
function dzDeformadorCurvaDe(el) {
  let caja = null;
  try { caja = el.getBBox(); } catch (_) { return null; }
  if (!caja || (!caja.width && !caja.height)) return null;
  const cx = caja.x + caja.width / 2, cy = caja.y + caja.height / 2;
  return caja.width >= caja.height
    ? [{ x: caja.x, y: cy }, { x: cx, y: cy }, { x: caja.x + caja.width, y: cy }]
    : [{ x: cx, y: caja.y }, { x: cx, y: cy }, { x: cx, y: caja.y + caja.height }];
}

/** Le da a la pieza elegida una curva para doblarse. Convierte sus formas a
 *  trazos —un rect no se puede doblar— y deja eso guardado en el dibujo, no
 *  como un efecto pasajero: si no, al cambiar de cuadro volveria el rect. */
function dzRigDoblarCrear() {
  const node = dzRigPiezaDestino();
  if (!node || !DZ.doc) return dzSetStatus("Eleg\u00ed primero la pieza que quer\u00e9s doblar");
  if (DZ.doc.scene.rigDeformer(node.id))
    return dzSetStatus("\u00ab" + node.id + "\u00bb ya tiene una curva \u00b7 arrastr\u00e1 sus puntos en la mesa");
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  const el = svg && svg.querySelector("#" + CSS.escape(node.elementId || node.id));
  if (!el) return dzSetStatus("No encuentro el dibujo de \u00ab" + node.id + "\u00bb en la mesa");

  // 1 · a trazos, y que quede en el dibujo
  const formas = el.tagName.toLowerCase() === "g"
    ? [...el.querySelectorAll("rect,circle,ellipse,line,polyline,polygon")]
    : (el.tagName.toLowerCase() === "path" ? [] : [el]);
  let convertidas = 0;
  for (const forma of formas) if (dzFormaConvertir(forma)) convertidas++;
  if (convertidas) { dzDocCommit(); dzBuildLayers && dzBuildLayers(); }

  // 2 · la curva de reposo, por el eje largo de la pieza
  const objetivo = svg.querySelector("#" + CSS.escape(node.elementId || node.id));
  const reposo = dzDeformadorCurvaDe(objetivo);
  if (!reposo) return dzSetStatus("Esa pieza no tiene forma medible para doblar");
  if (!DZ.doc.createRigDeformer(node.id, reposo))
    return dzSetStatus("No se pudo crear la curva");

  DZ.rigDoblando = true;
  dzRigApplyLive(dzRigCur()); dzRigOverlayRender(); dzRigPanelSync(); dzMarkDirty();
  dzSetStatus("\u00ab" + node.id + "\u00bb ya se puede doblar" +
    (convertidas ? " (" + convertidas + " forma" + (convertidas > 1 ? "s" : "") + " pas\u00f3 a trazo)" : "") +
    " \u00b7 arrastr\u00e1 los puntos verdes de su curva");
}

/** El panel dice si la pieza es rigida, si tiene curva y si este cuadro la
 *  dobla: los tres estados que cambian lo que hacen los botones. */
function dzRigDoblarSync() {
  const eti = $("#rigDefEstado"), pista = $("#rigDefHint");
  if (!eti) return;
  const node = dzRigSelectedNode(), sc = DZ.doc && DZ.doc.scene;
  if (!node || !sc) { eti.textContent = "sin pieza";
    if (pista) pista.textContent = "Elegí una pieza para darle una curva.";
    return; }
  const d = sc.rigDeformer(node.id);
  if (!d) { eti.textContent = "rígida";
    if (pista) pista.textContent = "Una pieza rígida sólo rota. Con curva, se dobla: para el pelo, una cola o una manga.";
    return; }
  const f = dzRigCur(), claves = Object.keys(d.keys || {}).map(Number).sort((a, b) => a - b);
  eti.textContent = claves.length ? "curva · " + claves.length + (claves.length > 1 ? " claves" : " clave") : "curva";
  if (pista) pista.textContent = d.keys[f]
    ? "F" + f + " tiene su propio doblez · arrastrá los puntos verdes para cambiarlo."
    : "Arrastrá los puntos verdes en la mesa y el doblez queda clavado en F" + f + ".";
}

function dzRigDoblarQuitar() {
  const node = dzRigPiezaDestino();
  if (!node || !DZ.doc) return;
  if (!DZ.doc.removeRigDeformer(node.id))
    return dzSetStatus("Esa pieza no tiene curva para sacar");
  // el dibujo vuelve a su forma: los trazos ya no se reescriben
  dzRigStrip($("#dzCanvas").querySelector(":scope > svg"));
  dzRigApplyLive(dzRigCur()); dzRigOverlayRender(); dzRigPanelSync(); dzMarkDirty();
  dzSetStatus("\u00ab" + node.id + "\u00bb vuelve a ser r\u00edgida \u00b7 el dibujo queda como estaba");
}

function dzRigDoblarLimpiar() {
  const node = dzRigPiezaDestino();
  if (!node || !DZ.doc) return;
  const f = dzRigCur();
  if (!DZ.doc.deleteRigDeformerKey(node.id, f))
    return dzSetStatus("En F" + f + " no hay ning\u00fan doblez clavado");
  dzRigApplyLive(f); dzRigOverlayRender(); dzRigPanelSync(); dzMarkDirty();
  dzSetStatus("F" + f + " ya no dobla a \u00ab" + node.id + "\u00bb");
}

/* == EXPORTAR DESDE EL MODELO NUEVO =========================================
   El export recorria `DZ.anim.frames`, la lista de archivos del modelo viejo.
   En una escena de LowDoc esa lista esta vacia, asi que el dialogo de exportar
   ni siquiera abria. Aca se arma cada cuadro desde la escena. */

/** Proyecta las transformaciones canónicas de Composición sobre el SVG de un
 *  Level para un frame concreto. El export no depende del frame abierto ni de
 *  atributos DOM que hayan quedado de una visita anterior. */
function dzCompositionDrawingTexto(content, layerId, frame) {
  if (!content || !DZ.doc?.scene?.composition?.planes) return content || "";
  const box = document.createElement("div");
  box.innerHTML = `<svg xmlns="${SVGNS}">${content}</svg>`;
  const svg = box.querySelector("svg"), planes = DZ.doc.scene.composition.planes;
  dzCompositionElements(svg).forEach((el, index) => {
    const explicit = el.getAttribute("data-comp-plane") || el.id;
    const plane = Object.values(planes).find(candidate => candidate && (
      (explicit && candidate.id === explicit) ||
      (candidate.source?.layerId === layerId && candidate.source?.childIndex === index) ||
      (explicit && candidate.source?.elementId === explicit)));
    if (!plane) return;
    const value = DZ.doc.scene.compositionTransformAt(plane.id, frame) || plane.transform || {};
    const attrs = { "data-z": value.z || 0, "data-comp-x": value.x || 0,
      "data-comp-y": value.y || 0, "data-comp-rz": value.rotationZ || 0,
      "data-comp-sx": value.scaleX ?? 1, "data-comp-sy": value.scaleY ?? 1 };
    for (const [name, number] of Object.entries(attrs)) {
      const neutral = name === "data-comp-sx" || name === "data-comp-sy" ? 1 : 0;
      if (Math.abs(number - neutral) > 1e-6) el.setAttribute(name, number); else el.removeAttribute(name);
    }
  });
  return svg.innerHTML;
}

/** El SVG completo de un cuadro: todas las capas compuestas, con la resolucion
 *  de la escena y la hoja de la paleta —sin ella los colores por paleta salen
 *  en negro—. Devuelve "" si el cuadro esta vacio. */
function dzCuadroSvgTexto(frame) {
  const sc = DZ.doc && DZ.doc.scene;
  if (!sc) return "";
  const partes = [];
  for (const ly of sc.layers) {
    if (ly.visible === false) continue;
    const dw = sc.drawingAt(ly.id, frame);
    if (dw && dw.content) partes.push(dzCompositionDrawingTexto(dw.content, ly.id, frame));
  }
  if (!partes.length) return "";
  const w = sc.width || 1920, h = sc.height || 1080;
  // la hoja de la paleta viaja adentro: el PNG se rasteriza aparte del documento
  const viva = $("#dzCanvas")?.querySelector(":scope > svg > style.dz-palcss");
  const estilos = viva ? viva.outerHTML : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" ` +
         `viewBox="0 0 ${w} ${h}">${estilos}${partes.join("")}</svg>`;
}

/** Los cuadros que entran en el export: el tramo activo de la escena. */
function dzExportCuadros() {
  const sc = DZ.doc && DZ.doc.scene;
  if (!sc) return [];
  const r = sc.playRange();
  const salida = [];
  for (let f = r.in; f <= r.out; f++) salida.push(f);
  return salida;
}

// XML PARA PREMIERE: la animación y su audio, en sincro: ui/app/exportar-premiere.js
// PRINCIPIOS DE ANIMACIÓN AUTOMATIZABLES: ui/app/principios-animacion.js
// RIG DIBUJANDO EL ALAMBRE: ui/app/rig-alambre.js
// ARCOS: la trayectoria de una pieza: ui/app/arcos.js
// TRAMO ACTIVO DE LA LÍNEA DE TIEMPO y COPIAR Y PEGAR UN CUADRO: ui/app/tramo-y-portapapeles.js
// DEFORMADOR: aplicar la curva al dibujo: ui/app/deformador.js
// DIBUJOS DE UNA PIEZA: sustitución de dibujo: ui/app/sustitucion-dibujos.js
// EDITOR DE CURVAS: ui/app/editor-curvas.js
// PERSONAJE DE EJEMPLO y tutorial del rig: ui/app/personaje-ejemplo.js
// ACTUACIÓN, animación de elementos, titiritero y caminata: ui/app/actuacion.js
// DIORAMA: compositing sin nodos: ui/app/diorama.js
// MENÚS: acciones del menú y el menú Ventana: ui/app/menus-y-ventana.js
// BARRA DE ESTADO, OPCIONES DE LA HERRAMIENTA Y DIVISOR DEL INSPECTOR: ui/app/barra-estado-y-opciones.js
// X-SHEET: planilla de exposición vertical: ui/app/xsheet.js
/* ══ TIMELINE POR CAPAS × cuadros (estilo Toon Boom) ═══════════════════════
   Filas = capas (por id, unidas entre cuadros); columnas = cuadros. La celda
   se marca si esa capa existe en ese cuadro. La profundidad Z de cada capa es
   la MISMA data-z que usa el diorama/multiplano (coherente). ══ */
function dzTlGridToggle() {
  if (!DZ.anim) { dzAnimToggle(); return; }
  dzAnimSetView("timeline");
}
async function dzTlFrameSvgs() {
  const out = [];
  for (let i = 0; i < DZ.anim.frames.length; i++) {
    const f = DZ.anim.frames[i];
    let txt = DZ.anim.cache[f];
    if (!txt) {
      if (i === DZ.anim.idx) { const s = $("#dzCanvas").querySelector(":scope > svg"); txt = s ? dzSerialize(s) : ""; }
      else { const r = await api.image_data(f); txt = (r && r.svg) || ""; }
      if (txt) DZ.anim.cache[f] = txt;
    }
    out.push(txt);
  }
  return out;
}
function dzTlKeysOf(svgText) {
  const set = new Set();
  const doc = new DOMParser().parseFromString(svgText || "<svg/>", "image/svg+xml");
  const s = doc.querySelector("svg");
  if (s) [...s.children].forEach(n => {
    const t = n.tagName.toLowerCase();
    if (DZ_SKIP_TAGS.includes(t)) return;
    const cls = (n.getAttribute && n.getAttribute("class")) || "";
    if (/dz-onion|dz-penui/.test(cls)) return;
    set.add(n.id ? "#" + n.id : "(sin nombre)");
  });
  return set;
}
async function dzTlGridRender() {
  const g = $("#dzTlGrid");
  if (!g || g.hidden || !DZ.anim) return;
  // LA VISTA CANÓNICA ES LA DUEÑA del hueco. El adaptador de abajo quedó para
  // el .svg suelto y le pide los SVG al puente con `await`: al volver PISABA la
  // timeline que dzTlMount ya había dibujado —#dzTlgRows con filas viejas, sin
  // `.tl2`, sin «+ Capa» y sin capas—. Mirar DZ.tlView antes del await no
  // alcanza: en el arranque todavía es null y la carrera se decide después.
  if (DZ.doc) { const recien = !DZ.tlView; if (recien) await dzTlMount();   // dzTlMount ya la pinta: pintarla otra vez era rearmarla dos veces
    if (DZ.tlView) { if (!recien) DZ.tlView.render(); await dzPublishAnimationPanelState([], [], 0); } return; }
  const svgs = await dzTlFrameSvgs();
  const perFrame = svgs.map(dzTlKeysOf);
  const order = [];
  perFrame.forEach(set => set.forEach(k => { if (!order.includes(k)) order.push(k); }));
  order.reverse();   // al frente arriba (como Illustrator/PS)
  const cur = DZ.anim.idx;
  const keys = (DZ.scene && DZ.scene.keys) || [];   // fotogramas clave de dibujo
  const cams = (DZ.scene && DZ.scene.cam) || {};    // claves de cámara
  const fnum = i => dzFrameNum(DZ.anim.frames[i]);
  const selection = DZ.timelineSelection;
  const selected = i => !!selection && i >= selection.from && i <= selection.to;
  // OpenToonz muestra una regla de tiempo útil aunque la escena todavía tenga
  // pocos dibujos. Las celdas futuras se crean con doble clic.
  const requestedOut = Math.max(0, parseInt($("#tlOut").value || "0", 10));
  const displayCount = Math.max(48, DZ.anim.frames.length, requestedOut);
  const displayFrames = Array.from({ length: displayCount }, (_, i) => DZ.anim.frames[i] || null);
  // ── encabezado: números de cuadro (cada 5 resaltado) + marcas 🔑/🎬 + playhead ──
  // El TRAMO ACTIVO: de que cuadro a que cuadro se anima. Lo de afuera se
  // atenua y no se reproduce, como la zona activa de Toon Boom / OpenToonz.
  const tramo = dzRangoActual(displayCount);
  $("#dzTlgCols").innerHTML = displayFrames.map((f, i) => {
    const n = i + 1, mj = (n % 5 === 0), num = f ? fnum(i) : null;
    const mark = (num && keys.includes(num) ? "<i class='k'></i>" : "") + (num && cams[num] ? "<i class='c'></i>" : "");
    const fuera = n < tramo.in || n > tramo.out;
    const mango = n === tramo.in ? "<i class='mg in' data-borde='in' title='Primer cuadro del tramo — arrastrá'></i>"
      : (n === tramo.out ? "<i class='mg out' data-borde='out' title='Último cuadro del tramo — arrastrá'></i>" : "");
    return `<span class="dz-tlg-col${i === cur ? " cur" : ""}${selected(i) ? " selected" : ""}${mj ? " mj" : ""}` +
           `${fuera ? " fuera" : ""}" data-i="${i}">` +
           `${mj || i === cur ? n : ""}${mark}${mango}</span>`;
  }).join("");
  $("#dzTlgCols").querySelectorAll(".mg").forEach(m =>
    m.onpointerdown = e => dzRangoDrag(e, m.dataset.borde));
  $("#dzTlgCols").ondblclick = e => {
    if (e.target.closest(".mg")) return;      // doble clic en la manija: no
    dzRangoTodo();
  };
  const liveSvg = $("#dzCanvas").querySelector(":scope > svg");
  const rows = $("#dzTlgRows");
  rows.innerHTML = "";
  order.forEach(key => {
    const row = document.createElement("div");
    row.className = "dz-tlg-row";
    const id = key.startsWith("#") ? key.slice(1) : null;
    const liveEl = id && liveSvg ? liveSvg.querySelector("#" + CSS.escape(id)) : null;
    const z = liveEl ? (parseFloat(liveEl.getAttribute("data-z")) || 0) : 0;
    const hidden = liveEl && liveEl.getAttribute("display") === "none";
    const locked = liveEl && liveEl.hasAttribute("data-locked");
    // panel izquierdo de la capa (columna, como OpenToonz):  · 🔒 · nombre · Z
    const head = document.createElement("div");
    head.className = "dz-tlg-lhead";
    head.innerHTML =
      `<span class="dz-eye eye" title="${hidden ? "Mostrar" : "Ocultar"}">${hidden ? "◌" : ""}</span>` +
      `<span class="dz-eye lock" title="${locked ? "Desbloquear" : "Bloquear"}" style="opacity:${locked ? 1 : .4}">${locked ? "🔒" : "🔓"}</span>` +
      `<span class="dz-tlg-name" title="${key}">${key}</span>` +
      `<input class="dz-tlg-z" type="number" step="10" value="${z}" title="Profundidad Z — la misma de la cámara multiplano"${liveEl ? "" : " disabled"}>`;
    head.querySelector(".eye").onclick = () => {
      if (!liveEl) return; dzSnapshot();
      hidden ? liveEl.removeAttribute("display") : liveEl.setAttribute("display", "none");
      dzMarkDirty(); dzBuildLayers(); dzTlGridRender();
    };
    head.querySelector(".lock").onclick = () => {
      if (!liveEl) return; dzSnapshot();
      locked ? liveEl.removeAttribute("data-locked") : liveEl.setAttribute("data-locked", "1");
      dzMarkDirty(); dzBuildLayers(); dzTlGridRender();
    };
    head.querySelector(".dz-tlg-z").onchange = (e) => {
      if (!liveEl) return; dzSnapshot();
      const v = Math.max(-60, Math.min(400, Math.round(+e.target.value || 0)));
      if (v === 0) liveEl.removeAttribute("data-z"); else liveEl.setAttribute("data-z", v);
      dzMarkDirty(); dzBuildLayers();
      if (DZ.d3) dz3dBuild();
      dzZPanelRender();
    };
    row.appendChild(head);
    // celdas: EXPOSICIÓN estilo OpenToonz — inicio de toma sólido, sostenidos
    // con línea de continuación; clic navega al cuadro
    const cells = document.createElement("div");
    cells.className = "dz-tlg-cells";
    displayFrames.forEach((unused, i) => {
      const set = perFrame[i] || new Set();
      const on = set.has(key), prevOn = i > 0 && (perFrame[i - 1] || new Set()).has(key);
      const c = document.createElement("span");
      c.className = "dz-tlg-cell" +
        (on ? (prevOn ? " held" : " start") : "") + (i === cur ? " cur" : "") +
        (selected(i) ? " selected" : "") +
        (i + 1 < tramo.in || i + 1 > tramo.out ? " fuera" : "");
      c.dataset.i = i;
      c.onclick = e => dzTimelineCellActivate(i, false, e);
      c.ondblclick = e => dzTimelineCellActivate(i, true, e);
      c.oncontextmenu = e => dzTimelineContextMenu(e, i);
      cells.appendChild(c);
    });
    row.appendChild(cells);
    rows.appendChild(row);
  });
  // ── fila de CÁMARA (track propio, como OpenToonz) ──
  const camRow = document.createElement("div");
  camRow.className = "dz-tlg-row cam";
  camRow.innerHTML = `<div class="dz-tlg-lhead"><span class="dz-eye">🎬</span>` +
    `<span class="dz-tlg-name">Cámara</span></div>`;
  const camCells = document.createElement("div");
  camCells.className = "dz-tlg-cells";
  displayFrames.forEach((f, i) => {
    const has = !!(f && cams[fnum(i)]);
    const c = document.createElement("span");
    c.className = "dz-tlg-cell cam" + (has ? " key" : "") + (i === cur ? " cur" : "") +
      (selected(i) ? " selected" : "");
    c.dataset.i = i;
    c.onclick = e => dzTimelineCellActivate(i, false, e);
    c.ondblclick = e => dzTimelineCellActivate(i, true, e);
    c.oncontextmenu = e => dzTimelineContextMenu(e, i);
    camCells.appendChild(c);
  });
  camRow.appendChild(camCells);
  rows.appendChild(camRow);
  $("#dzTlgCols").querySelectorAll(".dz-tlg-col").forEach(c =>
    { c.onclick = e => dzTimelineCellActivate(+c.dataset.i, false, e);
      c.ondblclick = e => dzTimelineCellActivate(+c.dataset.i, true, e);
      c.oncontextmenu = e => dzTimelineContextMenu(e, +c.dataset.i); });
  dzPublishAnimationPanelState(perFrame, order, displayCount);
}

function dzTimelineContextMenu(e, index) {
  dzTimelineCellActivate(index, false, e);
  const command = (action, payload = {}) => () => window.lowAnimationPanelCommand?.({ action, payload:{ index, ...payload } });
  showCtxMenu(e, [
    { icon:"＋", label:"Nuevo dibujo", action:command("new-drawing") },
    { icon:"□", label:"Cuadro vacío", action:command("add-blank") },
    { icon:"⧉", label:"Duplicar exposición", action:command("add") },
    "separator",
    { icon:"✂", label:"Cortar celdas", shortcut:"Ctrl+X", action:command("cut-cells") },
    { icon:"▤", label:"Copiar celdas", shortcut:"Ctrl+C", action:command("copy-cells") },
    { icon:"▥", label:"Pegar celdas", shortcut:"Ctrl+V", action:command("paste-cells") },
    { icon:"∅", label:"Vaciar exposición", action:command("clear-cells") },
    "separator",
    { icon:"2", label:"Trabajar en doses", action:command("step-2") },
    { icon:"↔", label:"Extender exposición", action:command("longer-exposure") },
    { icon:"⇄", label:"Invertir selección", action:command("reverse-cells") },
    { icon:"⌁", label:"Ida y vuelta", action:command("swing-cells") },
    "separator",
    { icon:"⌫", label:"Eliminar cuadros", shortcut:"Supr", action:command("delete") }
  ]);
}

function dzAnimationPanelExtras(state) {
  const audio = DZ.doc && DZ.doc.audio;
  const cellSelection = DZ.doc && DZ.doc.cellSelection;
  const selection = cellSelection ? { anchor: Math.max(0, cellSelection.anchorFrame - 1),
    from: Math.max(0, cellSelection.from - 1), to: Math.max(0, cellSelection.to - 1) } :
    (DZ.timelineSelection || null);
  const current = Math.max(0, Math.min((state.frames || []).length - 1, +state.current || 0));
  const currentFrame = (state.frames || [])[current] || {};
  return Object.assign(state, {
    loop: !DZ.anim || DZ.anim.loop !== false,
    rangeIn: Math.max(1, parseInt($("#tlIn")?.value || "1", 10)),
    rangeOut: Math.max(0, parseInt($("#tlOut")?.value || "0", 10)),
    onion: !!(DZ.anim && DZ.anim.onion),
    onionFixed: [...(dzOnionCfgActual().fixed || [])],
    cameraMode: !!DZ.camMode,
    currentKey: !!currentFrame.key,
    currentCamera: !!currentFrame.camera,
    recording: !!DZ.rec,
    puppeteering: !!(DZ.pup && (DZ.pup.recording || DZ.pup.counting)),
    moving: !!DZ.moveT,
    selection: selection ? { anchor: selection.anchor, from: selection.from, to: selection.to } : null,
    audio: audio ? { name: audio.name || "Audio", muted: !!audio.muted,
      volume: audio.volume == null ? 1 : audio.volume, offset: audio.offset || 0 } : null
  });
}

async function dzPublishAnimationPanelState(perFrame, levels, displayCount) {
  if (!api || (!DZ.anim && !DZ.doc)) return;
  if (DZ.doc && DZ.doc.scene) {
    const doc = DZ.doc, scene = doc.scene, last = Math.max(1, scene.lastFrame());
    const rigNodes = Object.values((scene.rig && scene.rig.nodes) || {});
    const total = Math.max(48, displayCount || 0, last + 24);
    const frames = Array.from({ length: total }, (_, i) => ({ index: i, number: i + 1,
      exists: i < last, name: "F" + (i + 1), key: rigNodes.some(node => node.keys && node.keys[i + 1]),
      camera: !!(scene.camera && scene.camera.keys && scene.camera.keys[i + 1]) }));
    const state = dzAnimationPanelExtras({ frames, levels: scene.layers.map((ly) => ly.name),
      current: Math.max(0, doc.frame - 1), playing: !!(DZ.playback && DZ.playback.playing),
      fps: Math.max(1, +(scene.fps || $("#tlFps").value || 12)),
      exposures: scene.layers.map((ly) => frames.map((f) => ly.cellAt(f.number) != null)) });
    DZ.animationPanelState = state;
    try { await api.animation_panel_state(state); } catch (err) { /* ventana auxiliar opcional */ }
    return;
  }
  const cams = (DZ.scene && DZ.scene.cam) || {};
  const keys = (DZ.scene && DZ.scene.keys) || [];
  const timelineCore = window.LOW && LOW.animation && LOW.animation.timeline;
  if (timelineCore) {
    const playbackIndex = DZ.anim.playing && Number.isInteger(DZ.anim.previewIdx) ? DZ.anim.previewIdx : DZ.anim.idx;
    const state = dzAnimationPanelExtras(timelineCore.buildPanelState({ frames: DZ.anim.frames, levels,
      current: playbackIndex, playing: DZ.anim.playing,
      fps: Math.max(1, +($("#tlFps").value || 12)), perFrame,
      camera: cams, keys, displayCount }));
    DZ.animationPanelState = state;
    try { await api.animation_panel_state(state); } catch (err) { /* ventana auxiliar opcional */ }
    return;
  }
  const frames = Array.from({ length: displayCount }, (_, i) => ({
    index: i,
    number: i + 1,
    exists: i < DZ.anim.frames.length,
    name: DZ.anim.frames[i] ? DZ.anim.frames[i].split(/[\\/]/).pop() : "",
    key: i < DZ.anim.frames.length && keys.includes(dzFrameNum(DZ.anim.frames[i])),
    camera: i < DZ.anim.frames.length && !!cams[dzFrameNum(DZ.anim.frames[i])]
  }));
  const playbackIndex = DZ.anim.playing && Number.isInteger(DZ.anim.previewIdx) ? DZ.anim.previewIdx : DZ.anim.idx;
  const state = dzAnimationPanelExtras({
    frames, levels, current: playbackIndex, playing: !!DZ.anim.playing,
    fps: Math.max(1, +($("#tlFps").value || 12)),
    exposures: (levels || []).map(level => frames.map((f, i) =>
      !!(f.exists && perFrame[i] && perFrame[i].has(level))))
  });
  DZ.animationPanelState = state;
  try { await api.animation_panel_state(state); } catch (err) { /* ventana auxiliar opcional */ }
}

function dzPushAnimationPanelPlayback(index, playing) {
  if (!api || !DZ.animationPanelState) return;
  const now = performance.now();
  if (playing && now - (DZ.animationPanelPushAt || 0) < 60) return;
  DZ.animationPanelPushAt = now;
  const state = { ...DZ.animationPanelState, current: index, playing: !!playing };
  DZ.animationPanelState = state;
  api.animation_panel_state(state).catch(() => {});
}

// PANELES SEPARADOS (segundo monitor): ui/app/paneles-separados.js
/* ══ 🔄 modo espejo: lápiz/pincel/pluma dibujan también reflejados sobre el
   eje vertical del lienzo — para personajes y diseños simétricos ══ */
function dzMirrorToggle() {
  DZ.mirror = !DZ.mirror;
  const b = $("#dzMirror"); if (b) b.classList.toggle("active", DZ.mirror);
  dzMirrorGuideRender();
  dzSetStatus(DZ.mirror ?
    "🔄 Modo espejo ACTIVADO: cada trazo se duplica reflejado (eje vertical del lienzo)" :
    "🔄 Modo espejo desactivado");
}
/* El eje de simetría tiene que VERSE. Sin la línea, el modo espejo era
   adivinanza: recién al soltar el trazo se descubría dónde caía el centro y con
   qué quedaba alineado el reflejo. La guía es UI de pantalla (clase dz-penui):
   no entra en el documento, ni en el export, ni en la exposición del cuadro.
   Doble trazo (claro debajo, punteado encima) para que se lea igual sobre fondo
   blanco que sobre uno negro, y stroke sin escalar para que no engorde al zoom. */
function dzMirrorGuideRender() {
  const svg = $("#dzCanvas")?.querySelector(":scope > svg");
  if (!svg) return;
  svg.querySelector(":scope > g.dz-mirror-guide")?.remove();
  if (!DZ.mirror) return;
  const vb = dzVB();
  const x = vb[0] + vb[2] / 2, y1 = vb[1], y2 = vb[1] + vb[3];
  const g = document.createElementNS(SVGNS, "g");
  g.setAttribute("class", "dz-penui dz-mirror-guide");
  g.setAttribute("pointer-events", "none");
  g.innerHTML =
    `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="#fff" stroke-opacity=".55"` +
    ` stroke-width="3" vector-effect="non-scaling-stroke"/>` +
    `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="#e0553f" stroke-opacity=".95"` +
    ` stroke-width="1" stroke-dasharray="8 6" vector-effect="non-scaling-stroke"/>`;
  svg.appendChild(g);
}
function dzMirrorClone(el) {
  if (!DZ.mirror || !el || !el.parentNode) return null;
  const vb = dzVB();
  const c = el.cloneNode(true);
  const own = el.getAttribute("transform") || "";
  c.setAttribute("transform",
    `translate(${(2 * (vb[0] + vb[2] / 2)).toFixed(1)} 0) scale(-1 1)` + (own ? " " + own : ""));
  el.parentNode.insertBefore(c, el.nextSibling);
  return c;
}

/* ──  fotograma clave con IA: describís el movimiento, el modelo dibuja la pose ── */
function dzAIKeyModal() {
  if (!DZ.anim) {
    dzAnimToggle().then(() => {
      if (DZ.anim) dzAIKeyModal();
      else dzSetStatus("Abrí o creá un diseño antes de generar una secuencia IA");
    });
    return;
  }
  openModal(`<h2> Secuencia de fotogramas con IA</h2>
    <div class="sub">El modelo parte del cuadro actual y genera una secuencia progresiva.
    Cada resultado se incorpora inmediatamente a la Timeline y sirve de referencia para el siguiente.</div>
    <textarea id="aiKeyTxt" class="cmp-field" rows="3" spellcheck="false"
      placeholder="ej: «el personaje levanta el brazo derecho y mira hacia arriba», «la pelota toca el piso y se aplasta»"></textarea>
    <div class="dz-ai-seq-options">
      <label>Cantidad de frames
        <input id="aiKeyCount" class="cmp-field" type="number" min="1" max="24" value="6">
      </label>
      <label><input id="aiKeyMark" type="checkbox" checked> marcar el último como fotograma clave</label>
    </div>
    <div class="m-actions">
      <button class="ghost" id="mCancel">Cancelar</button>
      <button class="primary" id="aiKeyGo"> Generar e incorporar</button>
    </div>`);
  $("#mCancel").onclick = closeModal;
  $("#aiKeyGo").onclick = async () => {
    const txt = $("#aiKeyTxt").value.trim();
    const count = Math.max(1, Math.min(24, +$("#aiKeyCount").value || 1));
    const markLast = $("#aiKeyMark").checked;
    closeModal();
    if (!txt) return;
    await dzPersist();
    let currentPath = DZ.path;
    const generated = [];
    for (let i = 0; i < count; i++) {
      dzSetStatus(`IA generando frame ${i + 1}/${count}…`);
      const stepPrompt = `${txt}\nEste es el paso ${i + 1} de ${count} de la secuencia. ` +
        `Avanzá solo una fracción natural del movimiento; mantené continuidad exacta con el frame anterior` +
        (i === count - 1 ? " y completá la acción en este frame final." : ". No completes todavía la acción final.");
      const r = await api.ai_keyframe(currentPath, stepPrompt);
      if (r && r.error) {
        dzSetStatus(`La IA se detuvo en ${i}/${count}: ${r.error}`);
        break;
      }
      if (!r || !r.path) break;
      currentPath = r.path;
      generated.push(r.path);
    }
    if (!generated.length) return;
    DZ.anim.cache = {};
    DZ.scene = DZ.scene || {}; DZ.scene.keys = DZ.scene.keys || [];
    const num = dzFrameNum(currentPath);
    if (markLast && !DZ.scene.keys.includes(num)) {
      DZ.scene.keys.push(num); DZ.scene.keys.sort((a, b) => a - b);
    }
    dzSceneSave();
    try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
    await openDesign(currentPath);
    dzTimelineReveal();
    await dzTimelineRefresh();
    dzOnionUpdate();
    dzAnimSetView("timeline");
    dzSetStatus(`${generated.length} frame(s) generados por IA e incorporados a la Timeline · último: ${num}`);
  };
}

/* reproducir: precarga los cuadros y los cicla a 12 fps */
function dzSetPlayButton(playing) {
  const button = $("#tlPlay");
  if (!button) return;
  button.innerHTML = `<svg class="ico ico-fill"><use href="#${playing ? "i-pause" : "i-play"}"/></svg>`;
  button.title = playing ? "Pausar" : "Reproducir";
}
async function dzPlayToggle() {
  // Desde la migración a Scene/Document, la reproducción profesional vive en
  // Playback. El transporte superior debe manejar el mismo estado que X-sheet
  // y Timeline; el reproductor de SVG sueltos queda solo para escenas legacy.
  if (DZ.doc) {
    if (!DZ.playback) await dzTlMount();
    if (DZ.playback) {
      if (!DZ.playback.playing) dzDocCommit();
      dzPlaybackBindUI(); DZ.playback.toggle(); return;
    }
  }
  return dzAnimPlay();
}

function dzPlaybackBindUI() {
  if (!DZ.playback || DZ.playbackUiBound === DZ.playback) return;
  if (DZ.playbackUiUnsub) DZ.playbackUiUnsub();
  DZ.playbackUiBound = DZ.playback;
  DZ.playbackUiUnsub = DZ.playback.subscribe((playback) => {
    dzSetPlayButton(playback.playing);
    const index = Math.max(0, (playback.doc ? playback.doc.frame : 1) - 1);
    dzPlaybackHead(index);
    dzPushAnimationPanelPlayback(index, playback.playing);
  });
  dzSetPlayButton(DZ.playback.playing);
}
async function dzAnimPlay() {
  if (!DZ.anim) return;
  if (DZ.anim.playing) return dzAnimStop();
  await dzPersist();
  const cv = $("#dzCanvas");
  for (const f of DZ.anim.frames) {
    if (!DZ.anim.cache[f]) {
      const r = await api.image_data(f);
      if (r && r.svg) DZ.anim.cache[f] = r.svg;
    }
  }
  dzOnionClear();
  $("#dzCam").hidden = true;                     // el encuadre no se dibuja: SE VE por él
  DZ.anim.playing = true;
  DZ.anim.previewIdx = DZ.anim.idx;
  dzSetPlayButton(true);
  dzTlGridRender();
  const [lo, hi] = dzPlayRange();                // rango In/Out (0-based, inclusive)
  const loop = DZ.anim.loop !== false;
  let i = (DZ.anim.idx >= lo && DZ.anim.idx <= hi) ? DZ.anim.idx : lo;
  const fps = Math.max(1, Math.min(60, +($("#tlFps") && $("#tlFps").value) || 12));
  const throughCam = dzHasCam();                 // hay claves de cámara  play POR cámara
  DZ.anim.timer = setInterval(() => {
    if (i >= hi) {                               // llegó al final del rango
      if (!loop) { dzAnimStop(); return; }
      i = lo;
    } else i++;
    let svgTxt = DZ.anim.cache[DZ.anim.frames[i]];
    if (svgTxt && throughCam) {
      svgTxt = dzRigView(svgTxt, dzFrameNum(DZ.anim.frames[i]));
      svgTxt = dzCamView(svgTxt, dzCamAt(dzFrameNum(DZ.anim.frames[i])));
    }
    if (svgTxt) {
      const old = cv.querySelector(":scope > svg");
      const tmp = document.createElement("div"); tmp.innerHTML = svgTxt;
      const ns = tmp.querySelector("svg");
      if (old && ns) { if (!ns.getAttribute("width") || throughCam) ns.style.width = old.style.width || "min(80vw, 900px)"; old.replaceWith(ns); dzApplyZoom(); }
    }
    document.querySelectorAll("#tlFrames .tl-frame").forEach((c, k) => c.classList.toggle("cur", k === i));
    DZ.anim.previewIdx = i;
    dzPlaybackHead(i);
    dzPushAnimationPanelPlayback(i, true);
  }, 1000 / fps);
}

function dzPlaybackHead(index) {
  document.querySelectorAll(".dz-tlg-col[data-i], .dz-tlg-cell[data-i]").forEach(el =>
    el.classList.toggle("cur", +el.dataset.i === index));
  document.querySelectorAll(".dz-xs-row").forEach((row, i) => row.classList.toggle("cur", i === index));
  const status = $("#sbFrame");
  if (!status) return;
  const total = DZ.doc ? (DZ.doc.scene.lastFrame() || 1) : (DZ.anim ? DZ.anim.frames.length : 1);
  status.textContent = `cuadro ${index + 1}/${total}`;
}
/* rango de reproducción/export [lo,hi] 0-based inclusive, según In/Out de la
   barra (In 1-based; Out 1-based, 0 = hasta el final), clamp a los cuadros */
function dzPlayRange() {
  const n = DZ.anim ? DZ.anim.frames.length : 1;
  let lo = (+($("#tlIn") && $("#tlIn").value) || 1) - 1;
  let out = +($("#tlOut") && $("#tlOut").value) || 0;
  let hi = out > 0 ? out - 1 : n - 1;
  lo = Math.max(0, Math.min(lo, n - 1));
  hi = Math.max(lo, Math.min(hi, n - 1));
  return [lo, hi];
}
function dzAnimStopIf() { if (DZ.anim && DZ.anim.playing) dzAnimStop(); }
function dzAnimStop() {
  if (!DZ.anim || !DZ.anim.playing) return;
  clearInterval(DZ.anim.timer);
  DZ.anim.playing = false;
  delete DZ.anim.previewIdx;
  dzSetPlayButton(false);
  dzPushAnimationPanelPlayback(DZ.anim.idx, false);
  dzTlGridRender();
  dzGoFrame(DZ.anim.idx);   // volver al cuadro editable real
}

// ESPACIO 3D (visor del multiplano): ui/app/espacio-3d.js
// PANEL DE CAPAS: ui/app/capas.js
// PANELES ACOPLADOS: chat plegable, sacar paneles, tira de dibujos, storyboard y editor de funciones: ui/app/paneles-acoplados.js
/* ══ TIMELINE NUEVA (sobre el modelo) ═══════════════════════════════════
   Se monta en el mismo cajón que la vieja. Las dos vistas —planilla vertical y
   timeline horizontal— leen el MISMO documento, así que lo que cambiás en una
   aparece en la otra sin sincronizar nada a mano. */
/* ══ AUDIO DE LA ESCENA ═════════════════════════════════════════════════
   Lo mínimo para animar con sonido: ver la onda frame a frame, escucharla
   sincronizada y encontrar la sílaba arrastrando. Los picos se guardan con la
   escena, así la onda sigue estando aunque el archivo no esté a mano. */
function dzAudioTrack() {
  if (!DZ.doc) return null;
  if (!DZ.doc.audio && LOW.animation.AudioTrack) {
    DZ.doc.audio = new LOW.animation.AudioTrack(DZ.doc);
  }
  return DZ.doc.audio || null;
}

function dzAudioWire() {
  const inp = $("#dzAudioFile");
  if (!inp || inp.dataset.wired) return;
  inp.dataset.wired = "1";
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    inp.value = "";
    if (!f) return;
    const track = dzAudioTrack();
    if (!track) return;
    try {
      dzSetStatus(" Analizando el audio…");
      await track.load(await f.arrayBuffer(), f.name);
      DZ.doc.touch();
      if (DZ.tlView) { DZ.tlView.audio = track; DZ.tlView.render(); }
      if (DZ.playback) DZ.playback.audio = track;
      dzSetStatus(" Audio cargado: " + f.name + " · " + track.peaks.length + " frames de onda");
    } catch (err) {
      sysMsg(" No pude leer ese audio: " + (err.message || err));
    }
  };
}

function dzAudioCargar() {
  dzAudioWire();
  const inp = $("#dzAudioFile");
  if (inp) inp.click();
}

function dzAudioQuitar() {
  const track = DZ.doc && DZ.doc.audio;
  if (!track) return;
  track.stop();
  DZ.doc.audio = null;
  if (DZ.tlView) { DZ.tlView.audio = null; DZ.tlView.render(); }
  if (DZ.playback) DZ.playback.audio = null;
  DZ.doc.touch();
  dzSetStatus(" Audio quitado");
}

async function dzTlMount() {
  const host = $("#dzTlgRows");
  if (!host || !LOW.animation.TimelineView) return;
  await dzDocInit();
  if (!DZ.playback) {
    DZ.playback = new LOW.animation.Playback(DZ.doc);
    DZ.playback.subscribe(() => {
      if (DZ.xsView) DZ.xsView.render();
      if (DZ.tlView) DZ.tlView.render();
    });
  } else DZ.playback.setDoc(DZ.doc);
  dzPlaybackBindUI();
  if (!DZ.tlView) DZ.tlView = new LOW.animation.TimelineView(host, DZ.doc);
  else DZ.tlView.setDoc(DZ.doc, { sinPintar: true });   // se pinta una vez, al final
  DZ.tlView.playback = DZ.playback;
  DZ.tlView.audio = (DZ.doc && DZ.doc.audio) || null;
  DZ.tlView.onionEnabled = !!DZ.onionOn;
  DZ.tlView.toggleOnion = () => {
    DZ.onionOn = !DZ.onionOn;
    if (DZ.anim) DZ.anim.onion = DZ.onionOn;
    $("#tlOnion")?.classList.toggle("active", DZ.onionOn);
    dzOnion2Render(); dzOnionRender();
    DZ.tlView.onionEnabled = DZ.onionOn; DZ.tlView.render();
  };
  DZ.tlView.openOnion = () => {
    if (dzIsPanelDetached("onion")) return dzSetStatus("La mesa de luz está separada en otra ventana");
    DZ.onionOn = true; if (DZ.anim) DZ.anim.onion = true;
    dzOnionPanelSet(true); dzOnion2Render(); dzOnionRender();
  };
  DZ.tlView.loadAudio = dzAudioCargar;
  DZ.tlView.status = (message) => dzSetStatus(" " + message);
  // el encabezado de la vieja sobra: la nueva trae su propia regla de frames
  const head = document.querySelector("#dzTlGrid .dz-tlg-head");
  if (head) head.hidden = true;
  const cols = $("#dzTlgCols");
  if (cols) cols.innerHTML = "";
  DZ.tlView.render();
}

/* ══ GUARDAR Y ABRIR LA ESCENA ══════════════════════════════════════════
   La escena entera (niveles, dibujos, capas, exposiciones, fps, rango) va a UN
   archivo `.lowscene`. Antes cada frame era un .svg suelto y no había dónde
   guardar el timing: los holds y el rango se perdían al cerrar.

   El autoguardado local es la red de seguridad: si LOW se cierra mal, al
   reabrir se ofrece lo último. */
const DZ_SCENE_KEY = "low.scene.autosave";
function dzSceneRecoveryIdentity(doc = DZ.doc, tab = dzDocumentTabCurrent()) {
  const store = window.LOW?.workspace?.sceneRecovery;
  return store?.identity?.({
    path: doc?.path || tab?.path || DZ.path || "",
    sceneId: doc?.scene?.id || tab?.runtime?.doc?.scene?.id || ""
  }) || "";
}
function dzSceneRecoveryClear(doc = DZ.doc, tab = dzDocumentTabCurrent()) {
  const store = window.LOW?.workspace?.sceneRecovery;
  const identities = new Set([dzSceneRecoveryIdentity(doc, tab), tab?.recoveryIdentity].filter(Boolean));
  identities.forEach(identity => store?.clear?.(identity));
  if (tab) tab.recoveryIdentity = null;
}

/** Descarta por completo el documento activo y todo estado visual asociado.
 *  Es deliberadamente más fuerte que ocultar el módulo: un documento nuevo no
 *  puede heredar rig, cámara, selección, historial ni recuperación del anterior. */
function dzDocumentReset() {
  dzSceneRecoveryClear(DZ.doc, dzDocumentTabCurrent());
  if (DZ.anim?.playing) dzAnimStop();
  if (DZ.perf?.rec) dzPerfRecEnd(false);
  dzMocapResetSession({ closePanel: true });
  if (DZ.doc?.listeners?.clear) DZ.doc.listeners.clear();
  ["xsView", "tlView", "lsView", "palView"].forEach((key) => {
    try { DZ[key]?.dispose?.(); } catch (_) { /* la limpieza no debe bloquear */ }
    DZ[key] = null;
  });
  if (DZ.playbackUiUnsub) { DZ.playbackUiUnsub(); DZ.playbackUiUnsub = null; }
  if (DZ.playback?.stop) DZ.playback.stop();
  DZ.playback = null;
  DZ.doc = null;
  DZ.anim = null;
  DZ.scene = {};
  DZ.sel = null;
  DZ.multi = [];
  DZ.rigMode = false;
  DZ.rigSubmode = "build";
  DZ.rigNodeId = null;
  DZ.rigSelectedId = null;
  DZ.rigSelectionSource = null;
  DZ.rigConstraintId = null;
  DZ.rigLivePose = null;
  DZ.rigIKPreview = null;
  DZ.rigBoneTool = false;
  DZ.path = null;
  DZ.dirty = false;
  DZ.onionOn = false;
  $("#dzRigPanel")?.setAttribute("hidden", "");
  $("#dzRigOverlay")?.setAttribute("hidden", "");
  if ($("#dzRigOverlay")) $("#dzRigOverlay").innerHTML = "";
  $("#dzRigBtn")?.classList.remove("active");
  $("#tlRigOpen")?.classList.remove("active");
  $("#dzTimeline")?.setAttribute("hidden", "");
  $("#dzXs")?.setAttribute("hidden", "");
  dzDeselect();
}

// VIDEO DE REFERENCIA / MOTION CAPTURE: ui/app/video-referencia.js

async function dzDocumentMayDiscard(action) {
  const dirty = !!(DZ.doc?.dirty || DZ.dirty);
  return !dirty || await dzConfirmModal(`Hay cambios sin guardar. ¿${action} sin guardarlos?`, { ok: "Descartar", danger: true });
}

async function dzDocumentNew() {
  // Un documento nuevo nace siendo un archivo `.low` (ui/animation/escena-nueva.js).
  // Antes esto escribia un `diseno_<fecha>.svg` suelto y la escena se quedaba en
  // memoria: en el workspace de Mauro habia 157 SVG —138 en blanco— y CERO .low.
  return dzEscenaNueva();
}

async function dzDocumentClose() {
  if (!DZ.path && !DZ.doc) return false;
  if (!(await dzDocumentMayDiscard("Cerrar el documento"))) return false;
  dzDocumentReset();
  window.dzVolverAlEstudio ? dzVolverAlEstudio() : ($("#designView").hidden = true);   // cerrar el dibujo te deja en el ESTUDIO 2D con su invitación, no en la pantalla de código e IA
  $("#dzTitle").textContent = "Sin documento";
  if (RULER) dzRulerClear();
  return true;
}

async function dzDocumentTrash() {
  const target = DZ.doc?.path || DZ.path;
  if (!target) return sysMsg(" Este documento todavía no tiene un archivo para borrar.");
  const name = String(target).split(/[\\/]/).pop();
  if (!(await dzConfirmModal(`¿Mover «${name}» a la papelera del proyecto? Podrás recuperarlo desde .low-trash.`, { ok: "Mover a la papelera", danger: true }))) return false;
  const r = await api.trash_design(target);
  if (!r || r.error) return sysMsg(" No pude moverlo a la papelera: " + ((r && r.error) || "error desconocido"));
  dzDocumentReset();
  $("#designView").hidden = true;
  $("#dzTitle").textContent = "Sin documento";
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (_) { /* evento del backend alcanza */ }
  sysMsg(" Documento movido a la papelera del proyecto.");
  return true;
}

/* ── SAVE-03 / SAVE-04 de la matriz de regresion ────────────────────────────
   El puente devuelve un OBJETO tambien cuando la escritura falla
   ({error, path, recoverable}) — y todo objeto es truthy. Los guardados que
   preguntaban `if (r)` o `if (r && r.path)` daban por escrito lo que nunca se
   escribio: marcaban el documento limpio, BORRABAN el punto de recuperacion y
   anunciaban exito. Un disco lleno se llevaba el trabajo en silencio.
   Un guardado es exitoso solo si trae `path` y no trae `error`. */
function dzSaveOk(r) { return !!(r && r.path && !r.error); }
function dzSaveError(r, err) {
  if (err) return err.message || String(err);
  return (r && r.error) || "no se pudo escribir en disco";
}
/** Deja el documento como lo que es: sin guardar. Conserva el punto de
    recuperacion y lo dice, en vez de anunciar un exito que no ocurrio. */
function dzSaveFallo(que, detalle) {
  DZ.dirty = true;
  if (DZ.doc) DZ.doc.dirty = true;
  const tab = dzDocumentTabCurrent();
  if (tab) { tab.dirty = true; dzDocumentTabsRender(); }
  setStatus("⚠ sin guardar: " + detalle);
  sysMsg("⚠ " + que + " NO se guardó: " + detalle +
    ". La versión anterior en disco sigue intacta y el punto de recuperación se " +
    "conserva — reintentá o usá Guardar como.");
  return false;
}

async function dzSceneSave(comoNuevo) {
  if (!DZ.doc) return false;
  dzDocCommit();                      // lo que esté en el lienzo, adentro
  const json = JSON.stringify(DZ.doc.toJSON(), null, 1);
  // La extension de LOW es .low. Las .lowscene de antes se siguen abriendo
  // —§14: una version nueva no rompe documentos anteriores—; lo que cambia es
  // con que nombre se ofrece guardar. El marcador de formato DENTRO del JSON
  // sigue siendo "lowscene": eso no es la extension, es el contenido, y lo lee
  // tambien el punto de recuperacion.
  const nombre = (DZ.doc.scene.name || "escena").replace(/[^\w\-.]+/g, "_") + ".low";
  const doc = DZ.doc, tab = dzDocumentTabCurrent();   // el resultado es de ESTE documento: mientras el disco contesta se puede cambiar de solapa
  const recoveryBefore = dzSceneRecoveryIdentity(doc, tab);
  try {
    const r = await api.save_file(comoNuevo ? "" : (DZ.doc.path || ""), json, nombre);
    if (dzSaveOk(r)) {
      doc.path = r.path;
      doc.dirty = false;
      if (DZ.doc === doc) DZ.dirty = false;
      if (tab) { tab.path = r.path; tab.name = dzDocumentTabName(r.path, r.name || tab.name); tab.dirty = false; dzDocumentTabsRender(); }
      window.LOW?.workspace?.sceneRecovery?.clear?.(recoveryBefore);
      dzSceneRecoveryClear(doc, tab);
      dzSetStatus(" Escena guardada: " + (r.name || r.path));
      return true;
    }
    if (r && r.error) {
      doc.dirty = true;
      sysMsg(" Guardado incompleto: " + r.error +
        ". La versión guardada anterior sigue intacta. Podés reintentar o usar Guardar como.");
    }
  } catch (err) { sysMsg(" No pude guardar la escena: " + (err.message || err)); }
  return false;
}

/** Abre una escena. Sin argumento pregunta con el diálogo; con una ruta la abre
 *  directo — es el camino del doble clic en un .low. Es UNA sola
 *  implementación a propósito: dos caminos que abren escenas se desincronizan
 *  en cuanto uno de los dos cambia. */
async function dzSceneOpen(ruta, leido) {   // leido: lo ya leído (el rescate de la pantalla inicial). Lo del disco pasa por dzEscenaConRescate: si quedaron cambios sin guardar, pregunta (workspace/rescate-escena.js)
  try {
    const crudo = leido || (ruta && /\.pdf$/i.test(ruta) ? { path: ruta, pdf: true } : LOW.imagen?.es(ruta) ? { path: ruta, imagen: true } : ruta ? await api.open_file(ruta) : await api.open_dialog("documento")); const ajeno = LOW.pdf?.abrirSiEsPdf?.(crudo); if (ajeno) return ajeno; const r = leido || await (window.dzEscenaConRescate || (x => x))(crudo);   // un PDF no es un .low: lo abre el editor PDF (pdf-editor.js)
    if (!r || r.error) { if (r && r.error) dzNotice("No pude abrir el documento: " + r.error); return false; }   // en el ESTUDIO: sysMsg escribe en el chat de IA, que desde el 2D no se ve
    if (!r.content) return false;
    const doc = LOW.animation.LowDoc.fromJSON(r.content); if (!$("#dzWorkspaces")?.children.length) dzWsInit();   // las pestañas de espacios las montaba openDesign, y esto no pasa por ahi
    const existing = r.path && dzDocumentTabFind(r.path);
    if (existing) return dzDocumentTabActivate(existing.id);
    dzDocumentTabPrepareNew();
    doc.path = r.path || null;
    dzDocUse(doc);
    $("#designView").hidden = false;
    $("#dzTitle").textContent = r.name || doc.scene.name || "Documento de animación";
    dzDocumentTabRegister(r.path || doc.path || `scene:${Date.now()}`, r.name || doc.scene.name || "Documento de animación");
    requestAnimationFrame(() => dzFitView()); { const W = LOW.workspace?.workspaces, ws = W?.get?.(W.activeId); if (!DZ.anim && ws?.panels?.some(p => p.id === "timeline" && !p.hidden)) W.activate(ws.id, window.dzWsAplicar); }   // si el espacio ACTIVO pide la línea de tiempo, se enciende: por Abrir/rescate quedaba la barra de transporte sola, sin capas. No se cambia de espacio: quien está en Dibujo, sigue en Dibujo
    dzSetStatus(" Escena abierta: " + (r.name || r.path)); if (r.rescatado) window.dzEscenaRescatadaMarcar?.(doc);
    return true;
  } catch (err) { dzNotice("No pude abrir el documento: " + (err.message || err)); }
  return false;
}

/** Pone un documento en uso y reengancha todo lo que depende de él. */
function dzDocUse(doc) {
  DZ.doc = doc; dzHojaDeDibujoAsegurar(doc.scene); DZ.dirty = !!doc.dirty; DZ.docPendiente = null;   // sin hoja de dibujo, el lienzo escribe en un overlay oculto y el commit siguiente VACIA el documento. Y lo «sin guardar» es el del DOCUMENTO: abrir desde la pantalla vacía arrastraba el DZ.dirty del lienzo anterior y cerrar preguntaba por cambios inexistentes
  if (!DZ.history) DZ.history = new LOW.core.HistoryManager({ limit: 180 });
  else DZ.history.clear();
  doc.setHistory(DZ.history); DZ.onionOn = true;   // papel cebolla PRENDIDO al abrir, como al crear: cerrar o cambiar de solapa lo apagaba y abrir desde Recientes/Abrir no lo volvía a prender, así que no andaba NADA (relativo, fijos, faders). Reporte de Mauro, LOW 3.3.0
  if (DZ.playback) DZ.playback.setDoc(doc);
  if (DZ.xsView) DZ.xsView.setDoc(doc);
  if (DZ.tlView) { DZ.tlView.setDoc(doc); DZ.tlView.onionEnabled = true; }
  if (DZ.lsView) DZ.lsView.setDoc(doc);
  if (DZ.colab) dzColabVigilar();
  doc.subscribe((d, motivo) => {
    if (DZ.doc !== d) return;
    if (motivo === "frame") {
      const selectedId = DZ.sel && DZ.sel.id, dw = d.drawing;
      dzCanvasSet(dw ? dw.content : ""); dzOnionRender();
      const hasRig = Object.keys((d.scene.rig && d.scene.rig.nodes) || {}).length > 0;
      if (hasRig) {
        dzRigApplyLive(d.frame);
        const selected = selectedId && $("#dzCanvas")?.querySelector(":scope > svg")?.querySelector("#" + CSS.escape(selectedId));
        if (DZ.rigMode && selected) dzSelect(selected); else if (DZ.rigMode) dzRigPanelSync();
      }
    }
    else if (motivo === "onion") dzOnionRender();
    else if (motivo === "document") dzSyncCanvasDocument(); else if (motivo === "composition") dzCompositionAplicar?.();
  });
  const d = doc.drawing;
  dzCanvasSet(d ? d.content : "");
  dzSyncCanvasDocument(true);
  dzOnionRender();
  dzOnion2Render();
  dzSyncTransportFromDoc();   // fps y rango In/Out del archivo, a los controles
  if (Object.keys((doc.scene.rig && doc.scene.rig.nodes) || {}).length) dzRigApplyLive(doc.frame);
}

/** Refleja fps y rango In/Out del documento en los controles de transporte.
 *  Sin esto, abrir una escena dejaba los controles con los valores por defecto
 *  aunque el archivo guardara otros. */
function dzSyncTransportFromDoc() {
  if (!DZ.doc) return;
  const sc = DZ.doc.scene;
  if ($("#tlFps")) $("#tlFps").value = sc.fps || 12;
  if ($("#tlIn")) $("#tlIn").value = sc.range.in || 1;
  if ($("#tlOut")) $("#tlOut").value = sc.range.out || 0;
}

/** Autoguardado de la escena, por si LOW se cierra mal. */
function dzSceneAutosave(doc = DZ.doc, tab = dzDocumentTabCurrent()) {
  if (!doc) return false;
  const store = window.LOW?.workspace?.sceneRecovery;
  const identity = dzSceneRecoveryIdentity(doc, tab);
  if (!store || !identity) return false;
  const saved = store.saveNow(identity, doc.toJSON(), {
    path: doc.path || tab?.path || null, sceneId: doc.scene?.id || null,
    name: doc.scene?.name || tab?.name || "Escena", frame: doc.frame || 1
  });
  if (saved && tab) tab.recoveryIdentity = identity;
  return saved;
}
setInterval(() => { if (DZ.doc && DZ.doc.dirty) dzSceneAutosave(); }, 8000);

/** ¿Hay una escena sin guardar de la sesión anterior? */
function dzSceneRecovered() {
  const store = window.LOW?.workspace?.sceneRecovery;
  const identity = dzSceneRecoveryIdentity(null, dzDocumentTabCurrent());
  if (!store || !identity) return null;
  let record = store.get(identity);
  if (!record && DZ.documentTabs.length <= 1) record = store.migrateLegacy(identity);
  return record?.content || null;
}

// PANEL DE PAPEL CEBOLLA: ui/app/papel-cebolla.js
/* ══ DOCUMENTO DE ANIMACIÓN sobre el modelo nuevo ════════════════════════
   Puente entre el modelo (animation/) y la pantalla. Convive con la animación
   vieja de archivos por frame: si hay una escena legacy abierta se MIGRA, así
   nada se pierde y a partir de ahí ya se pueden hacer holds.
   Ver docs/2D_REDESIGN.md — fase 3. */
DZ.doc = null;      // LowDoc
DZ.xsView = null;   // XsheetView
DZ.palView = null;  // PaletteView
DZ.palStyle = null; // numero del estilo con el que se dibuja
DZ.palTarget = "ink"; // Línea o pintura: destino explícito del Color Studio
DZ.palStyles = { ink: null, paint: null }; // estilos independientes, como ink & paint tradicional

/* == PALETA: el color como referencia =====================================
   El trazo no guarda un color, guarda el NUMERO de un estilo, y el color lo
   resuelve una hoja de estilos que se inyecta en el SVG. Asi cambiar un color
   recolorea todo lo que lo usa -en todos los dibujos, expuestos o no- sin
   recorrer nada, y el color literal queda igual en el archivo como respaldo
   para abrirlo en cualquier visor. */

/** El estilo con el que se esta dibujando. */
function dzPalActual(papel = DZ.palTarget || "ink") {
  if (!DZ.doc || !LOW.animation.palette) return null;
  const pal = DZ.doc.palette;
  if (!pal) return null;
  const role = papel === "paint" ? "paint" : "ink";
  let st = DZ.palStyles?.[role] != null ? pal.byIndex(DZ.palStyles[role]) : null;
  // primera vez: se engancha al estilo que ya tiene el color del lapiz, para
  // que empezar a usar la paleta no cambie de color lo que estabas dibujando
  if (!st) st = pal.byColor(role === "paint" ? DZ.fillColor : DZ.drawColor) ||
                pal.styles[role === "paint" ? 2 : 0] || pal.styles[0] || null;
  if (!DZ.palStyles) DZ.palStyles = { ink: null, paint: null };
  DZ.palStyles[role] = st ? st.index : null;
  DZ.palStyle = st ? st.index : null;
  return st;
}

/** Marca un elemento nuevo con el estilo activo. `papel` es "ink" (la linea) o
 *  "paint" (el relleno): el lapiz y la pluma son linea, el pincel de LOW es una
 *  cinta rellena. */
/** El trazo terminado del pincel es una cinta RELLENA, pero conceptualmente es
    LÍNEA: tiene que salir del color de tinta configurado, igual que el lápiz.
    Etiquetarlo con el PAPEL "paint" lo ataba al estilo «Relleno» —blanco por
    defecto— y la hoja de la paleta lo impone con !important, así que le ganaba
    al fill del propio trazo: el pincel dibujaba blanco sobre papel blanco y
    parecía que no dibujaba. Acá se separan las dos cosas que estaban mezcladas:
    QUÉ estilo manda (el de tinta) y en QUÉ atributo se aplica (el relleno). */
function dzStyleTagInkAsFill(el) {
  const st = dzPalActual("ink");
  if (!el || !el.setAttribute || !st || !st.index) return el;
  el.setAttribute(LOW.animation.palette.ATTR.paint, String(st.index));
  return el;
}
function dzStyleTag(el, papel) {
  if (!el || !el.setAttribute) return el;
  const st = dzPalActual(papel);
  if (!st || !st.index) return el;
  const A = LOW.animation.palette.ATTR;
  el.setAttribute(papel === "paint" ? A.paint : A.ink, String(st.index));
  return el;
}

/** Inyecta (o actualiza) la hoja de la paleta dentro del SVG del lienzo. */
function dzPalCssRender() {
  const cv = $("#dzCanvas");
  const svg = cv && cv.querySelector(":scope > svg");
  if (!svg || !DZ.doc || !LOW.animation.palette) return;
  const pal = DZ.doc.palette;
  const css = pal ? LOW.animation.palette.css(pal) : "";
  let el = svg.querySelector(":scope > style.dz-palcss");
  if (!css) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElementNS(SVGNS, "style");
    el.setAttribute("class", "dz-palcss");
    svg.insertBefore(el, svg.firstChild);
  }
  if (el.textContent !== css) el.textContent = css;
}

/** Muestra la paleta de la escena en su panel. */
function dzPalMount() {
  const host = $("#dzPalette");
  if (!host || !LOW.animation.PaletteView || !DZ.doc) return false;
  if (!DZ.palView) {
    const pal = DZ.doc.palette;
    const inkInitial = DZ.palStyles.ink || pal?.byColor(DZ.drawColor)?.index || pal?.styles[0]?.index;
    const paintInitial = DZ.palStyles.paint || pal?.byColor(DZ.fillColor)?.index || pal?.styles[2]?.index || inkInitial;
    DZ.palStyles = { ink: inkInitial || null, paint: paintInitial || null };
    DZ.palView = new LOW.animation.PaletteView(host, DZ.doc, {
      current: DZ.palTarget === "paint" ? paintInitial : inkInitial,
      target: DZ.palTarget,
      currents: DZ.palStyles,
      // elegir un estilo cambia con que se dibuja: el color del lapiz sigue al
      // estilo activo, asi el resto del editor no se entera de nada
      onPick: (st, target = "ink") => {
        DZ.palStyle = st.index;
        DZ.palTarget = target;
        DZ.palStyles[target === "paint" ? "paint" : "ink"] = st.index;
        if (target === "paint") {
          DZ.fillColor = st.color;
          if ($("#dzPFill")) $("#dzPFill").value = st.color;
        } else {
          DZ.drawColor = st.color;
          if ($("#dzPStroke")) $("#dzPStroke").value = st.color;
        }
        dzSetStatus(` ${target === "paint" ? "Pintura" : "Línea"} · Estilo ${st.index} — ${st.name || ""}`);
      },
    });
  } else DZ.palView.setDoc(DZ.doc);
  const st = dzPalActual(DZ.palTarget);
  if (st) DZ.palView.current = st.index;
  DZ.palView.render();
  return true;
}

/** Contenido dibujable del lienzo (lo de adentro del <svg>, sin el <svg>). */

function dzCanvasSet(contenido) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return false;
  svg.innerHTML = contenido || "";
  dzCompositionApplyToCanvas();
  dzPalCssRender();          // el innerHTML se llevo la hoja de la paleta
  dzMirrorGuideRender();     // ...y tambien la guia del eje de simetria
  // Cambiar de Drawing sólo reemplaza el contenido interior. La raíz conserva
  // exactamente la resolución canónica de la escena.
  dzSyncCanvasDocument();
  dzDeselect && dzDeselect();
  dzBuildLayers && dzBuildLayers();
  return true;
}

/** Guarda lo que hay en el lienzo dentro del dibujo actual del documento. */
function dzDocCommit() {
  DZ.docPendiente = false; if (!DZ.doc) return;
  if (DZPointerController?.owns('vector:corners')) DZPointerController.cancel('document-commit');
  DZ.doc.writeDrawing(dzCanvasInner()); if (!DZ.path && !DZ.doc.dirty) { DZ.dirty = false; const t = dzDocumentTabCurrent(); if (t?.dirty) { t.dirty = false; dzDocumentTabsRender(); } }   // con un .low, lo «sin guardar» lo decide el DOCUMENTO: organizar un cuadro vacío al reproducir marcaba el lienzo y cerrar preguntaba por cambios inexistentes
}

/** Abre el frame `f`: guarda lo actual y muestra el dibujo que corresponde. */
function dzDocGoTo(f) {
  if (!DZ.doc) return;
  dzDocCommit();
  DZ.doc.goTo(f);
  const d = DZ.doc.drawing;
  dzCanvasSet(d ? d.content : "");
  dzOnionRender();
}

/** Papel cebolla sobre DIBUJOS: pide al modelo qué mostrar y lo pinta. */
function dzOnionRender() {
  document.querySelectorAll("#dzCanvas svg g.dz-onion").forEach((n) => n.remove());
  if (!DZ.doc || !DZ.onionOn) return;
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  const cfg = { ...LOW.animation.onion.DEFAULTS, ...(DZ.doc.onionCfg || {}) };
  const capas = LOW.animation.onion.resolve(DZ.doc.scene, DZ.doc.layerId, DZ.doc.frame, cfg);
  for (const c of capas) {
    const g = document.createElementNS(SVGNS, "g");
    g.setAttribute("class", "dz-onion");
    g.setAttribute("opacity", String(c.opacity));
    g.setAttribute("pointer-events", "none");
    g.innerHTML = c.drawing.content || "";
    // el fantasma se tine entero, asi que NO puede seguir referenciando la
    // paleta: la hoja de estilos le impondria su color y el papel cebolla
    // dejaria de distinguir el pasado del futuro
    g.querySelectorAll("[data-stk],[data-fil]").forEach((n) => {
      n.removeAttribute("data-stk"); n.removeAttribute("data-fil");
    });
    dzOnionStripPage(g, svg.getAttribute("viewBox"));
    // teñir: todo el fantasma del color de su lado del tiempo
    g.querySelectorAll("*").forEach((n) => {
      if (cfg.linesOnly && n.getAttribute("fill") && n.getAttribute("fill") !== "none") n.setAttribute("fill", "none");
      else if (n.getAttribute("fill") && n.getAttribute("fill") !== "none") n.setAttribute("fill", c.color);
      if (n.getAttribute("stroke") && n.getAttribute("stroke") !== "none") n.setAttribute("stroke", c.color);
    });
    svg.insertBefore(g, svg.firstChild);
  }
}

/** Arranca (o migra) el documento de animación. */
async function dzDocInit() {
  const A = LOW.animation;
  if (!A || !A.LowDoc) return null;
  if (DZ.doc) return DZ.doc;
  const root = $("#dzCanvas")?.querySelector(":scope > svg");
  const openedSize = dzSvgDocumentSize(root);
  let recoveredDocument = false;
  // migrar desde la animación vieja si la hay
  if (DZ.anim && DZ.anim.frames && DZ.anim.frames.length) {
    const contents = {};
    for (const ruta of DZ.anim.frames) {
      if (DZ.anim.cache[ruta]) { contents[ruta] = dzInnerOf(DZ.anim.cache[ruta]); continue; }
      try { const r = await api.image_data(ruta); if (r && r.svg) contents[ruta] = dzInnerOf(r.svg); }
      catch (_) { /* un frame ilegible no puede frenar la migración */ }
    }
    DZ.doc = A.LowDoc.fromLegacy(DZ.anim.frames, contents, DZ.scene?.fps || 12, DZ.path);
    dzSetStatus(" Escena migrada al modelo nuevo: " + DZ.doc.scene.levels[0].drawings.length + " dibujos");
  } else {
    // ¿quedó una escena sin guardar de la sesión anterior?
    const rec = dzSceneRecovered();
    const tieneAlgo = rec && (rec.scene.levels || []).some(
      (l) => (l.drawings || []).some((d) => d.content && d.content.length > 40));
    if (tieneAlgo && !/[?&]mock=1/.test(location.search) && await dzConfirmModal(
        "LOW encontró una escena de animación que no llegó a guardarse. ¿La recuperás?", { ok: "Recuperar" })) {
      try {
        DZ.doc = A.LowDoc.fromJSON(rec);
        recoveredDocument = true;
        dzSetStatus(" Escena recuperada");
      } catch (_) { DZ.doc = new A.LowDoc(); }
    } else {
      DZ.doc = new A.LowDoc();
      DZ.doc.writeDrawing(dzCanvasInner());   // lo que ya estaba dibujado es el dibujo 1
    }
  }
  if (!recoveredDocument) DZ.doc.scene.setSize(openedSize.width, openedSize.height);
  if (DZ.scene && DZ.scene.rig && !Object.keys(DZ.doc.scene.rig.nodes).length) {
    DZ.doc.scene.rig = new A.Scene({ rig: DZ.scene.rig }).rig;
    DZ.doc.dirty = true;
  }
  DZ.onionOn = true;
  // UNA sola pila de historial para todo el editor: así Ctrl+Z deshace lo
  // último que hiciste, sea un trazo o un cambio de timing, en el orden real.
  if (!DZ.history) DZ.history = new LOW.core.HistoryManager({ limit: 180 });
  DZ.doc.setHistory(DZ.history);
  DZ.doc.subscribe((doc, motivo) => {
    if (DZ.doc !== doc) return;
    if (motivo === "frame") {
      const selectedId = DZ.sel && DZ.sel.id;
      const drawing = doc.drawing;
      dzCanvasSet(drawing ? drawing.content : "");
      dzOnionRender();
      dzTlFramesSync();          // la barra de chips sigue al modelo
      if (DZ.arcoOn) dzArcoRender();
      dzMocapSync();
      const hasRig = Object.keys((doc.scene.rig && doc.scene.rig.nodes) || {}).length > 0;
      if (hasRig) {
        dzRigApplyLive(doc.frame);
        const selected = selectedId && $("#dzCanvas").querySelector(":scope > svg")?.querySelector("#" + CSS.escape(selectedId));
        if (DZ.rigMode && selected) dzSelect(selected); else if (DZ.rigMode) dzRigPanelSync();
      }
    } else if (motivo === "onion") dzOnionRender();
    else if (motivo === "document") dzSyncCanvasDocument(); else if (motivo === "composition") dzCompositionAplicar?.();
  });
  // la paleta gobierna el color por hoja de estilos: cada cambio se ve al
  // instante en el lienzo, sin recorrer los dibujos
  DZ.doc.subscribe((doc, motivo) => {
    if (DZ.doc !== doc) return;
    if (motivo === "palette" || (motivo === "content" && DZ.palView)) dzPalCssRender();
  });
  dzPalCssRender();
  dzMocapWire();
  if (DZ.doc.mocap && DZ.doc.mocap.source) {
    const st = $("#mocapStatus");
    if (st) st.textContent = DZ.doc.mocap.source.name + " · fuente desconectada: importala otra vez para previsualizar";
  }
  dzPaletteRender();          // el panel pasa a mostrar la paleta de la escena
  dzSyncCanvasDocument();
  dzSyncTransportFromDoc();   // fps y rango del archivo, a los controles
  if (Object.keys((DZ.doc.scene.rig && DZ.doc.scene.rig.nodes) || {}).length) dzRigApplyLive(DZ.doc.frame);
  return DZ.doc;
}

/** Extrae el interior de un <svg> serializado. */
function dzInnerOf(texto) {
  const tmp = document.createElement("div");
  tmp.innerHTML = texto || "";
  const s = tmp.querySelector("svg");
  return s ? s.innerHTML : "";
}

/** Muestra la X-sheet nueva en su panel. */
async function dzXsMount() {
  const host = $("#dzXsRows");
  if (!host || !LOW.animation.XsheetView) return;
  await dzDocInit();
  if (!DZ.playback) {
    DZ.playback = new LOW.animation.Playback(DZ.doc);
    // el transporte se redibuja al reproducir/parar para reflejar el estado
    DZ.playback.subscribe(() => { if (DZ.xsView) DZ.xsView.render(); });
  } else DZ.playback.setDoc(DZ.doc);
  dzPlaybackBindUI();
  if (!DZ.xsView) DZ.xsView = new LOW.animation.XsheetView(host, DZ.doc);
  else DZ.xsView.setDoc(DZ.doc, { sinPintar: true });   // se pinta una vez, al final
  DZ.xsView.playback = DZ.playback;
  dzAudioWire();
  if (DZ.doc.audio) {
    DZ.playback.audio = DZ.doc.audio;
    if (DZ.tlView) DZ.tlView.audio = DZ.doc.audio;
  }
  // sacar el foco de cualquier campo de texto: si quedó en el chat, los atajos
  // de una tecla (espacio, flechas, punto y coma) no llegan nunca
  if (typeof dzReleaseFocus === "function") dzReleaseFocus();
  dzLsMount();
  // atajos de animación: navegar por frames y por DIBUJOS, timing y celdas
  LOW.animation.shortcuts.wire(() => DZ.doc, () => DZ.playback, {
    getSelection: () => DZ.doc && DZ.doc.cellSelection,
    // Copiar y pegar un DIBUJO vive en un solo lugar: acá se lo presta a los
    // atajos, en vez de tener una segunda implementación escuchando aparte que
    // ganaba o perdía según si la X-sheet estaba montada.
    copiarDibujo: () => dzCuadroCopiar(),
    pegarDibujo: () => dzCuadroPegar(),
    hayDibujoCopiado: () => !!DZ.clipCuadro,
    deleteScene: () => dzDeleteContext(),
    status: (m) => dzSetStatus(" " + m),
    toggleOnion: () => { DZ.onionOn = !DZ.onionOn; dzOnion2Render(); dzOnionRender(); },
  });
  DZ.xsView.render();
}

// WORKSPACES: un layout por etapa del proceso: ui/app/workspaces.js
// GUÍAS DE ALINEACIÓN DINÁMICAS (estilo Illustrator): ui/app/guias-alineacion.js
/* ── 🧬 Variaciones: el agente evoluciona el diseño y elegís con un clic.
   Cría selectiva de diseños — elegí una y volvé a evolucionar desde ella. ── */
async function dzVariations() {
  if (!DZ.path) return dzSetStatus("Variaciones requiere un SVG abierto; todavía no admite documentos .low.");
  if (DZ.busy) return;
  DZ.busy = true;
  dzSetStatus("🧬 Generando variaciones del diseño (4 direcciones en paralelo)…");
  try {
    // mandar el estado ACTUAL del lienzo (con tus últimos toques, aún sin guardar)
    const svg = $("#dzCanvas").querySelector(":scope > svg");
    const r = await api.design_variations(DZ.path, svg ? dzSerialize(svg) : "");
    const vs = (r && r.variants) || [];
    if (r && r.error) { dzSetStatus(" " + r.error); return; }
    if (!vs.length) { dzSetStatus(" No salieron variaciones válidas — probá de nuevo (o cambiá de modelo)."); return; }
    openModal(`<h2>🧬 Variaciones</h2>
      <div class="sub">Clic en una para reemplazar el diseño — después podés volver a 🧬 y evolucionar desde ella. (Nada se guarda hasta que toques .)</div>
      <div class="var-grid">` +
      vs.map((v, i) => `<div class="var-cell" data-i="${i}"><div class="var-tag">${v.dir}</div>${v.svg}</div>`).join("") +
      `</div><div class="m-actions"><button class="ghost" id="mCancel">Cerrar</button></div>`);
    document.querySelectorAll(".var-cell").forEach(c => c.onclick = () => {
      const v = vs[+c.dataset.i];
      $("#dzCodeArea").value = v.svg;
      dzApplyCode();
      closeModal();
      dzSetStatus("🧬 Aplicada la variación «" + v.dir + "» —  para guardarla, o 🧬 para seguir evolucionando.");
    });
    $("#mCancel").onclick = closeModal;
    dzSetStatus("");
  } catch (e) {
    dzSetStatus(" " + (e.message || e));
  } finally {
    DZ.busy = false;
  }
}

/* ── open code design: ver/editar el SVG como código, lado a lado ── */
function dzToggleCode() {
  const panel = $("#dzCode");
  if (panel.hidden) {
    const svg = $("#dzCanvas").querySelector(":scope > svg");
    $("#dzCodeArea").value = svg ? dzSerialize(svg) : "";
    panel.hidden = false;
  } else {
    panel.hidden = true;
  }
}
/* reemplaza el svg del lienzo por otro (texto), conservando tirador/pin */
function dzApplySvgText(txt, options = {}) {
  const cv = $("#dzCanvas");
  const handle = $("#dzHandle");
  const old = cv.querySelector(":scope > svg");
  const tmp = document.createElement("div"); tmp.innerHTML = txt;
  const nsvg = tmp.querySelector("svg");
  if (!nsvg) { sysMsg(" El código no tiene un <svg> válido."); return false; }
  if (old) old.remove();
  cv.insertBefore(nsvg, handle);
  const wanted = options.documentSize || (DZ.doc?.scene ? {
    width: DZ.doc.scene.width, height: DZ.doc.scene.height
  } : null);
  dzNormalizeSvgDocument(nsvg, wanted);
  DZ.sel = null; DZ.multi = []; dzNodesClear();
  $("#dzProps").hidden = true; $("#dzEmpty").hidden = false; handle.hidden = true;
  dzApplyZoom(); dzMarkDirty(); dzBuildLayers();
  if (DZ.anim) dzOnionUpdate();
  if (DZ.d3) dz3dBuild();   // en espacio 3D: reflejar el svg nuevo (undo/redo/código)
  return true;
}
function dzApplyCode() {
  const txt = $("#dzCodeArea").value.trim();
  if (!txt) return;
  dzSnapshot();
  dzApplySvgText(txt);
}

/* ── deshacer/rehacer (Ctrl+Z / Ctrl+Y): fotos del SVG antes de cada cambio ── */
function dzSnapshot() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  // Con un .low la historia es la del DOCUMENTO: el volcado del cambio apila «Dibujar». La foto del SVG era una SEGUNDA entrada por trazo y deshacerla restauraba un lienzo viejo sin las otras capas (vista vacía al 2º Ctrl+Z, medido en la app real). Se vuelca lo pendiente, que es el «antes».
  if (DZ.doc) { clearTimeout(DZ_DOC_TIMER); if (DZ.docPendiente === DZ.doc) dzDocCommit(); return; }
  if (!DZ.history) DZ.history = new LOW.core.HistoryManager({ limit: 180 });
  DZ.history.push({ label: "Editar dibujo", domain: "drawing", before: dzSerialize(svg), after: null,
    capture: () => { const current = $("#dzCanvas").querySelector(":scope > svg"); return current ? dzSerialize(current) : null; },
    apply: (_direction, value) => { if (value) dzApplySvgText(value); } });
  DZ.undo = DZ.history.undoStack; DZ.redo = DZ.history.redoStack;
}
function dzUndo() {
  clearTimeout(DZ_DOC_TIMER); if (DZ.doc && DZ.docPendiente === DZ.doc) dzDocCommit();   // lo pendiente (260 ms) entra ANTES de deshacer: cancelarlo perdía el último trazo y el Ctrl+Z se llevaba el anterior. SÓLO lo pendiente: volcar siempre apilaba una entrada fantasma con dibujos no canónicos (importados, generados) y el Ctrl+Z parecía muerto
  if (!DZ.history || !DZ.history.undo()) { setStatus("(nada para deshacer)"); return; }
  clearTimeout(DZ_DOC_TIMER); DZ.docPendiente = false; DZ.undo = DZ.history.undoStack; DZ.redo = DZ.history.redoStack;   // el repintado del deshacer NO es un cambio del usuario: volcarlo vaciaba el Rehacer
  const sig = DZ.history.redoStack[DZ.history.redoStack.length - 1];
  setStatus("↩ deshecho" + (sig && sig.label ? ": " + sig.label.toLowerCase() : ""));
}
function dzRedo() {
  clearTimeout(DZ_DOC_TIMER); if (DZ.doc && DZ.docPendiente === DZ.doc) dzDocCommit();   // un cambio pendiente es un cambio nuevo: invalida el rehacer, no se pierde
  if (!DZ.history || !DZ.history.redo()) return;
  clearTimeout(DZ_DOC_TIMER); DZ.docPendiente = false; DZ.undo = DZ.history.undoStack; DZ.redo = DZ.history.redoStack;   // ídem
  setStatus("↪ rehecho");
}
/* serializa el svg sin las marcas de la UI (clase de selección) */
function dzSerialize(svg) {
  const c = svg.cloneNode(true);
  dzRigStrip(c);            // restaurar transform original: la pose vive en la escena
  c.querySelectorAll("g.dz-onion").forEach(n => n.remove());   // papel cebolla: solo UI
  c.querySelectorAll("g.dz-penui").forEach(n => n.remove());   // guías de la pluma: solo UI
  c.querySelectorAll("g.dz-vp-guides,[data-low='ruler-guide']").forEach(n => n.remove()); // guías de regla
  c.querySelectorAll(".dz-sel").forEach(n => n.classList.remove("dz-sel"));
  c.querySelectorAll(".dz-msel").forEach(n => n.classList.remove("dz-msel"));
  c.querySelectorAll("[class='']").forEach(n => n.removeAttribute("class"));
  c.style.removeProperty("transform");
  ["width", "height", "max-width", "max-height", "aspect-ratio"].forEach((p) => c.style.removeProperty(p));
  if (!c.getAttribute("style")) c.removeAttribute("style");   // no dejar style="" vacío
  return c.outerHTML;
}

/* ── chat del diseño: pedirle una corrección al agente sin salir del editor ── */
function dzSetStatus(txt) {
  const el = $("#dzStatus");
  const sb = $("#sbHint");
  if (sb) sb.textContent = txt || ""; DZ.aviso = txt || "";   // lo último que se dijo: el atajo no lo pisa con su cartel genérico
  if (!txt) { el.hidden = true; el.textContent = ""; return; }
  el.hidden = false; el.textContent = txt;
}
async function designPrompt() {
  const ta = $("#dzPrompt");
  const text = ta.value.trim();
  if (!text || !DZ.path || DZ.busy) return;
  ta.value = "";
  DZ.busy = true;
  const tag = DZ.sel ? DZ.sel.tagName.toLowerCase() : null;
  dzSetStatus(tag ? `✍ LOW edita el <${tag}>…` : "✍ LOW está ajustando el diseño…");
  userMsg(" " + (tag ? `[${tag}] ` : "") + text); persist("user", "(diseño) " + text);
  try {
    let msg;
    if (DZ.sel) {
      // MODO COMENTARIO/PIN: el cambio aplica SOLO al elemento marcado. Le paso el
      // código exacto del elemento como ancla para que edit_file sea preciso.
      const exact = dzElementCode(DZ.sel);
      msg = "Estás editando el SVG «" + DZ.path + "» en el editor de diseño de LOW. " +
        "El usuario dejó un comentario sobre UN elemento puntual. Modificá SOLO ese elemento " +
        "(no toques el resto del SVG) con edit_file, usando este fragmento exacto como old_text:\n" +
        "```\n" + exact + "\n```\n" +
        "Comentario del usuario: " + text +
        "\nMantené el viewBox y que quede dentro del lienzo. Confirmá en una línea qué cambiaste.";
    } else {
      msg = "Estás editando el SVG «" + DZ.path + "» abierto en el editor de diseño de LOW. " +
        "Aplicá SOLO este cambio con edit_file (mantené el viewBox y todo dentro del lienzo, " +
        "prolijo y alineado): " + text +
        "\nConfirmá en una línea qué cambiaste.";
    }
    const r = await api.send_chat(msg, "", "xml", null);
    const reply = (r && (r.full || r.text)) || "";
    dzSetStatus(reply ? reply.slice(0, 300) : (r && r.status) || "Listo.");
  } catch (e) {
    dzSetStatus(" " + (e.message || e));
  } finally {
    DZ.busy = false;
  }
}

/* código exacto de un elemento (sin marcas de UI) para anclar el edit_file */
function dzElementCode(el) {
  const c = el.cloneNode(true);
  c.classList.remove("dz-sel");
  if (!c.getAttribute("class")) c.removeAttribute("class");
  return c.outerHTML;
}

const dzGet = (el, attr, cssProp) => el.getAttribute(attr) ||
  (cssProp ? getComputedStyle(el)[cssProp] : "") || "";

function dzField(label, id, value, type) {
  const v = (value == null ? "" : String(value)).replace(/"/g, "&quot;");
  return `<div class="dz-field"><label>${label}</label>` +
    `<input id="${id}" type="${type || "text"}" value="${v}"></div>`;
}

// aplicar un atributo (o quitarlo si queda vacío) al elemento seleccionado
function dzSet(el, attr, val) {
  if (val === "" || val == null) el.removeAttribute(attr);
  else el.setAttribute(attr, val);
}
// normaliza un color SVG (nombre/hex/rgb) a #rrggbb para el <input type=color>
function dzHex(c) {
  c = (c || "").trim();
  if (!c || /^(none|transparent|currentcolor|inherit)$/i.test(c)) return null;
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  if (/^#[0-9a-f]{3}$/i.test(c)) return "#" + c.slice(1).split("").map(x => x + x).join("");
  const rgb = c.match(/^rgba?\(\s*([\d.]+)(?:\s*,|\s+)\s*([\d.]+)(?:\s*,|\s+)\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (rgb) {
    if (rgb[4] && (rgb[4] === "0" || rgb[4] === "0%")) return null;
    const byte = n => Math.max(0, Math.min(255, Math.round(+n))).toString(16).padStart(2, "0");
    return "#" + byte(rgb[1]) + byte(rgb[2]) + byte(rgb[3]);
  }
  try {
    const cx = document.createElement("canvas").getContext("2d");
    cx.fillStyle = "#010203"; cx.fillStyle = c;
    if (cx.fillStyle === "#010203" && c.toLowerCase() !== "#010203") return null;
    if (/^#[0-9a-f]{6}$/i.test(cx.fillStyle)) return cx.fillStyle;
    if (/^#[0-9a-f]{3}$/i.test(cx.fillStyle)) return "#" + cx.fillStyle.slice(1).split("").map(x => x + x).join("");
  } catch (e) { /* */ }
  return null;
}

async function dzSave() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg || !DZ.path) return;
  const txt = dzSerialize(svg);
  let r = null, err = null;
  try { r = await api.save_file(DZ.path, txt); } catch (e) { err = e; }
  if (!r && !err) return;                       // el diálogo se canceló: no hay nada que decir
  if (!dzSaveOk(r)) return dzSaveFallo("El diseño", dzSaveError(r, err));
  DZ.dirty = false;
  const tab = dzDocumentTabCurrent(); if (tab) { tab.dirty = false; tab.content = txt; dzDocumentTabsRender(); }
  // el punto de recuperación se borra SOLO cuando el disco confirmó
  window.LOW?.workspace?.recovery?.clear(DZ.path);
  setStatus(" " + (r.name || "diseño guardado")); sysMsg(" Diseño guardado: " + (r.name || DZ.path));
}

/* ── Herramientas del agente (qué puede hacer solo) ── */
function modalTools() {
  const rows = (S.agentTools || []).map(t =>
    `<div class="listrow"><span class="lr-name">${t.name}</span>` +
    `<span class="lr-desc">${(t.desc || "").replace(/</g, "&lt;")}</span></div>`).join("");
  openModal(`<h2>Herramientas del agente</h2>
    <div class="sub">Lo que LOW puede hacer por su cuenta cuando le pedís algo. No hay filtros ocultos.</div>
    ${rows || '<div class="sub">—</div>'}
    <div class="m-actions"><button class="primary" id="mCancel">Cerrar</button></div>`);
  $("#mCancel").onclick = closeModal;
}

/* ── Plantillas de órdenes: un clic las carga en el input ── */
const TEMPLATES = [
  ["Crear una app web", "Creá una app web completa en un solo archivo HTML (con CSS y JS embebidos) que "],
  ["Explicar el código", "Explicá qué hace el código del editor, paso a paso y en criollo."],
  ["Encontrar bugs", "Revisá el código del editor y encontrá bugs o casos borde que fallen. Listalos."],
  ["Escribir tests", "Escribí tests para el código del editor y corrélos para verificar que pasan."],
  ["Refactorizar", "Refactorizá el código del editor para que sea más legible, sin cambiar su comportamiento."],
  ["Documentar", "Agregá comentarios y docstrings claros al código del editor."],
  ["Juego en HTML", "Hacé un juego simple jugable en un solo archivo HTML (canvas + JS), sin dependencias."],
];
/* ── Rutinas: órdenes reutilizables (predefinidas + guardadas por el usuario) ──
   Clic  ejecuta al instante · clic en el nombre la carga en el input para editar */
function modalRoutines() {
  const user = (S.routines || []).map((r, i) =>
    `<div class="listrow"><span class="lr-name rt-fill" data-p="${esc(r.prompt)}">${esc(r.name)}</span>` +
    `<span class="lr-desc">${esc(r.prompt).slice(0, 70)}…</span>` +
    `<div class="rt-actions"><span class="rt-run" data-p="${esc(r.prompt)}"> ejecutar</span>` +
    `<span class="rt-del" data-n="${esc(r.name)}">✕</span></div></div>`).join("");
  const built = TEMPLATES.map(t =>
    `<div class="listrow"><span class="lr-name rt-fill" data-p="${esc(t[1])}">${esc(t[0])}</span>` +
    `<span class="lr-desc">${esc(t[1]).slice(0, 70)}…</span>` +
    `<div class="rt-actions"><span class="rt-run" data-p="${esc(t[1])}"> ejecutar</span></div></div>`).join("");
  openModal(`<h2>Rutinas</h2>
    <div class="sub">Órdenes reutilizables. <b> ejecutar</b> la manda ya; el nombre la carga en el input.</div>
    ${user ? '<div class="rt-group">Tuyas</div>' + user : ''}
    <div class="rt-group">Predefinidas</div>${built}
    <div class="rt-save">
      <input id="rtName" class="cmp-field" placeholder="Nombre de la rutina" spellcheck="false">
      <button class="ghost" id="rtSaveBtn"> Guardar la orden que está en el input</button>
    </div>
    <div class="m-actions"><button class="primary" id="mCancel">Cerrar</button></div>`);
  const fill = p => { $("#inp").value = p; closeModal(); $("#inp").focus(); };
  const runp = p => { closeModal(); $("#inp").value = p; send(); };
  document.querySelectorAll("#modal .rt-fill").forEach(e => e.onclick = () => fill(e.dataset.p));
  document.querySelectorAll("#modal .rt-run").forEach(e => e.onclick = () => runp(e.dataset.p));
  document.querySelectorAll("#modal .rt-del").forEach(e => e.onclick = async () => {
    const st = await api.delete_routine(e.dataset.n); S.routines = st.routines; modalRoutines();
  });
  $("#rtSaveBtn").onclick = async () => {
    const name = $("#rtName").value.trim();
    const prompt = $("#inp").value.trim();
    if (!name) { $("#rtName").focus(); return; }
    if (!prompt) { sysMsg("Escribí primero la orden en el cuadro de texto, después guardala como rutina."); return; }
    const st = await api.save_routine(name, prompt);
    S.routines = st.routines; modalRoutines();
  };
  $("#mCancel").onclick = closeModal;
}

/* ── Servidores SSH (alias para ssh_exec / scp_upload / /ssh) ── */
function modalServers() {
  const esc = v => (v == null ? "" : String(v)).replace(/"/g, "&quot;");
  const hosts = (S.sshHosts || []).map(h => ({ ...h }));   // copia editable
  openModal(`<h2>Servidores SSH</h2>
    <div class="sub">Guardá servidores para que el agente los use por alias
    (ssh_exec / scp_upload) o con <b>/ssh &lt;alias&gt; &lt;comando&gt;</b>.
    «clave» = ruta a tu clave privada (opcional si usás el agente SSH).</div>
    <div id="srvList"></div>
    <button class="ghost" id="srvAdd" style="margin-top:8px"> Agregar servidor</button>
    <div class="m-actions">
      <button class="ghost" id="mCancel">Cancelar</button>
      <button class="primary" id="mSave">Guardar</button>
    </div>`);
  const render = () => {
    const box = $("#srvList");
    box.innerHTML = "";
    if (!hosts.length) { box.innerHTML = '<div class="sub">Todavía no hay servidores.</div>'; return; }
    hosts.forEach((h, i) => {
      const row = document.createElement("div");
      row.className = "srv-row";
      row.innerHTML =
        `<input data-k="name" placeholder="alias" value="${esc(h.name)}" spellcheck="false">` +
        `<input data-k="user" placeholder="usuario" value="${esc(h.user)}" spellcheck="false">` +
        `<input data-k="host" placeholder="ip o dominio" value="${esc(h.host)}" spellcheck="false">` +
        `<input data-k="port" placeholder="22" value="${esc(h.port)}" class="srv-port" spellcheck="false">` +
        `<input data-k="key" placeholder="ruta clave (opcional)" value="${esc(h.key)}" spellcheck="false">` +
        `<button class="srv-del" title="Quitar">✕</button>`;
      row.querySelectorAll("input").forEach(inp => {
        inp.oninput = () => { hosts[i][inp.dataset.k] = inp.value; };
      });
      row.querySelector(".srv-del").onclick = () => { hosts.splice(i, 1); render(); };
      box.appendChild(row);
    });
  };
  render();
  $("#srvAdd").onclick = () => { hosts.push({ name: "", user: "", host: "", port: "", key: "" }); render(); };
  $("#mCancel").onclick = closeModal;
  $("#mSave").onclick = async () => {
    const r = await api.save_ssh_hosts(
      hosts.filter(h => (h.name || "").trim() && (h.host || "").trim()));
    S.sshHosts = r.ssh_hosts;
    closeModal();
    sysMsg(` ${S.sshHosts.length} servidor(es) SSH guardado(s). Usalos por alias con ssh_exec o /ssh.`);
  };
}

/* ── Historial de conversaciones (clickeable  restaurar) ── */
async function modalHistory() {
  const files = await api.history();
  const rows = files.length ? files.map(f =>
    `<div class="listrow hist" data-id="${f.id}"><span class="lr-name">${f.id}</span>` +
    `<span class="lr-desc">${(f.first || "").replace(/</g, "&lt;")}</span></div>`).join("")
    : '<div class="sub">Todavía no hay conversaciones guardadas.</div>';
  openModal(`<h2>Historial de conversaciones</h2>
    <div class="sub">Un clic restaura la conversación en el chat.</div>
    ${rows}
    <div class="m-actions"><button class="primary" id="mCancel">Cerrar</button></div>`);
  document.querySelectorAll("#modal .hist").forEach(el => {
    el.onclick = () => { closeModal(); resume(el.dataset.id); };
  });
  $("#mCancel").onclick = closeModal;
}

/* ── barra de estado ── */
function updateLnCol() {
  const c = cm.getCursor();
  $("#lncol").textContent = `Ln ${c.line + 1}, Col ${c.ch + 1}`;
}
