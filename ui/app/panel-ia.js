/* ══ PANEL DE IA: solapas, árbol, ejecutar, chat, comandos, propuestas de cambios, comparar modelos, proveedores y redes ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ── tabs ── */
function curTab() { return S.tabs.find(t => t.id === S.cur); }

function newTab() {
  S.untitled++;
  const name = S.untitled === 1 ? "sin título" : `sin título ${S.untitled}`;
  addTab("*untitled" + S.untitled, name, "// Nuevo archivo\n", "python");
}

function addTab(id, name, content, lang) {
  const ex = S.tabs.find(t => t.id === id);
  if (ex) return switchTab(id);
  const doc = CodeMirror.Doc(content, CM_MODE[lang] || "python");
  S.tabs.push({ id, name, doc, modified: false, path: id.startsWith("*") ? null : id, lang });
  switchTab(id);
}

function switchTab(id) {
  S.cur = id;
  const t = curTab();
  S.loading = true;
  cm.swapDoc(t.doc);
  S.loading = false;
  applyEditorMode();   // respeta el idioma forzado; en "auto" detecta por extensión
  document.title = "LOW — " + t.name;
  renderTabs(); renderTree(); updateLnCol();
  cm.focus();
}

async function closeTab(id) {
  const t = S.tabs.find(x => x.id === id);
  if (!t) return;
  if (t.modified && !(await dzConfirmModal(`${t.name} tiene cambios sin guardar. ¿Cerrar igual?`, { ok: "Cerrar igual", danger: true }))) return;
  S.tabs = S.tabs.filter(x => x.id !== id);
  if (S.cur === id) {
    if (S.tabs.length) switchTab(S.tabs[S.tabs.length - 1].id);
    else { S.cur = null; newTab(); }
  } else renderTabs();
}

function renderTabs() {
  const bar = $("#tabs");
  bar.innerHTML = "";
  for (const t of S.tabs) {
    const el = document.createElement("div");
    el.className = "tab" + (t.id === S.cur ? " active" : "");
    const nm = document.createElement("span");
    nm.textContent = t.name;
    el.appendChild(nm);
    if (t.modified) { const d = document.createElement("span"); d.className = "mdot"; el.appendChild(d); }
    const x = document.createElement("span");
    x.className = "x"; x.textContent = "✕"; x.title = "Cerrar";
    x.onclick = e => { e.stopPropagation(); closeTab(t.id); };
    el.appendChild(x);
    el.onclick = () => switchTab(t.id);
    el.onauxclick = e => { if (e.button === 1) closeTab(t.id); };
    bar.appendChild(el);
  }
  //  archivo nuevo, siempre al final de las solapas
  const plus = document.createElement("div");
  plus.className = "tab tab-plus"; plus.title = "Archivo nuevo (Ctrl+N)";
  plus.textContent = "+";
  plus.onclick = () => newTab();
  bar.appendChild(plus);
}

/* ── árbol ── */
function renderTree() {
  const box = $("#tree");
  box.innerHTML = "";
  if (!S.tree || !S.tree.length) {
    box.innerHTML = '<div class="tree-empty">Abrí una carpeta con el ícono de carpeta del menú superior</div>';
    return;
  }
  const walk = (items, depth) => {
    for (const it of items) {
      const el = document.createElement("div");
      el.className = "titem";
      el.style.paddingLeft = (8 + depth * 14) + "px";
      if (it.dir) {
        const open = S.expanded.has(it.path);
        el.textContent = (open ? " " : " ") + it.name;
        el.onclick = () => {
          open ? S.expanded.delete(it.path) : S.expanded.add(it.path);
          renderTree();
        };
        box.appendChild(el);
        if (open && it.children) walk(it.children, depth + 1);
      } else {
        el.textContent = it.name;
        const tab = S.tabs.find(t => t.path === it.path);
        if (tab && t_active(tab)) el.classList.add("active");
        if (tab && tab.modified) { const d = document.createElement("span"); d.className = "mdot"; el.appendChild(d); }
        el.onclick = () => openFile(it.path);
        box.appendChild(el);
      }
    }
  };
  walk(S.tree, 0);
}
const t_active = t => t.id === S.cur;

async function pickWs() {
  const r = await api.pick_ws();
  if (!r) return;
  S.ws = r.ws; S.tree = r.tree;
  S.expanded = new Set();
  $("#projName").textContent = r.ws.split(/[\\/]/).pop().toUpperCase();
  $("#branch").textContent = r.branch ? "⑂ " + r.branch : "";
  renderTree();
  sysMsg(" Workspace: " + r.ws); persist("system", " Workspace: " + r.ws);
}

async function openFile(path, range) {
  if (SVG_RE.test(path)) return openDesign(path);  // vectores  entorno de diseño
  if (IMG_RE.test(path)) return openImage(path);   // imágenes  visor, no al editor
  if (DOC_RE.test(path)) {                          // .docx/.pdf  su app (Word…)
    const r = await api.open_external(path);
    if (r && r.error) sysMsg(" No pude abrirlo: " + r.error);
    return;
  }
  const r = await api.open_file(path);
  if (r.error) return sysMsg(" " + r.error);
  const existed = S.tabs.find(t => t.id === r.path);
  addTab(r.path, r.name, r.content, r.lang);
  // si el tab ya existía, su doc quedó desactualizado: refrescar con lo nuevo
  if (existed && existed.doc.getValue() !== r.content) {
    S.loading = true; existed.doc.setValue(r.content); S.loading = false;
  }
  if (range) highlightRange(range[0], range[1]);
}

/* resalta en vivo el rango de líneas que acaba de tocar el agente y hace scroll */
function highlightRange(start, end) {
  try {
    cm.operation(() => {
      for (let ln = start; ln <= end && ln < cm.lineCount(); ln++)
        cm.addLineClass(ln, "background", "cm-edited");
    });
    cm.scrollIntoView({ line: start, ch: 0 }, 120);
    cm.setCursor({ line: start, ch: 0 });
    setTimeout(() => cm.operation(() => {
      for (let ln = start; ln <= end && ln < cm.lineCount(); ln++)
        cm.removeLineClass(ln, "background", "cm-edited");
    }), 2200);
  } catch (e) { /* fuera de rango: sin drama */ }
}

/* ── visor de imágenes / SVG dentro de LOW (reusa el panel de artefactos) ── */
async function openImage(path, alsoChat) {
  const r = await api.image_data(path);
  if (!r || r.error) return sysMsg(" No pude abrir la imagen: " + ((r && r.error) || path));
  const name = r.name || path.split(/[\\/]/).pop();
  // renderizar centrada sobre fondo tipo lienzo, con la imagen escalada al panel
  const html = '<body style="margin:0;height:100vh;display:flex;align-items:center;' +
    'justify-content:center;background:#141416;background-image:' +
    'linear-gradient(45deg,#1c1c1f 25%,transparent 25%),linear-gradient(-45deg,#1c1c1f 25%,transparent 25%),' +
    'linear-gradient(45deg,transparent 75%,#1c1c1f 75%),linear-gradient(-45deg,transparent 75%,#1c1c1f 75%);' +
    'background-size:20px 20px;background-position:0 0,0 10px,10px -10px,-10px 0">' +
    '<img src="' + r.data_url + '" style="max-width:100%;max-height:100vh;object-fit:contain;' +
    'box-shadow:0 4px 30px rgba(0,0,0,.5)"></body>';
  addArtifact(name, html, path);
  showArtifacts();
  if (alsoChat) chatImage(r.data_url, name);
}

/* ── galería: navegar con ‹ › entre todas las imágenes del proyecto ── */
function treeImages() {
  const out = [];
  const walk = (items) => (items || []).forEach(it => {
    if (it.dir) walk(it.children);
    else if (IMG_RE.test(it.name) || SVG_RE.test(it.name)) out.push(it.path);
  });
  walk(S.tree);
  return out;
}
async function galleryNav(dir) {
  const imgs = treeImages();
  if (!imgs.length) return setStatus("(no hay imágenes en el proyecto)");
  const cur = (S.artifacts || [])[S.artIdx];
  let i = cur ? imgs.indexOf(cur.path) : -1;
  i = i === -1 ? 0 : (i + dir + imgs.length) % imgs.length;
  const p = imgs[i];
  setStatus(` ${i + 1}/${imgs.length}`);
  if (SVG_RE.test(p)) { closeArtifacts(); await openDesign(p); }
  else await openImage(p);
}

async function openDialog() {
  const r = await api.open_dialog();
  if (r && !r.error) addTab(r.path, r.name, r.content, r.lang);
}

async function save() {
  const t = curTab();
  if (!t) return;
  const r = await api.save_file(t.path, cm.getValue());
  if (!r) return;
  if (!dzSaveOk(r)) {
    t.modified = true; renderTabs();
    setStatus("⚠ sin guardar: " + dzSaveError(r));
    return sysMsg("⚠ No se guardó «" + (t.name || t.path) + "»: " + dzSaveError(r) +
      ". El archivo anterior en disco sigue intacto.");
  }
  t.path = r.path; t.name = r.name; t.id = t.id.startsWith("*") ? r.path : t.id;
  if (S.cur.startsWith("*")) S.cur = t.id;
  t.modified = false;
  document.title = "LOW — " + t.name;
  renderTabs(); renderTree();
  setStatus(" " + r.name);
}

/* ── ejecutar ── */
async function run() {
  const code = cm.getValue().trim();
  $("#term").classList.remove("closed");
  $("#termTog").innerHTML = icoUse("i-chev-d");
  if (!code || code === "// Nuevo archivo") {
    termLine("(no hay código para ejecutar en el editor)");
    return;
  }
  const t = curTab();
  try {
    if (esHtml(t)) {
      // HTML no se "ejecuta": se renderiza EN VIVO adentro de LOW (artefacto)
      const name = t && t.name ? t.name : "vista previa.html";
      addArtifact(name, cm.getValue(), t && t.path ? t.path : "");
      showArtifacts();
      termLine(" Artefacto renderizado dentro de LOW (botón  para el navegador)", "t-ok");
      setStatus(" Vista previa en vivo");
      return;
    }
    const lang = effectiveLang();
    termLine("➜ run " + lang, "t-ok");
    setStatus(" Ejecutando…");
    const t0 = performance.now();
    const r = await api.run_code(code, lang);
    const seg = ((performance.now() - t0) / 1000).toFixed(1);
    if (r.error) termLine(" " + r.error, "t-err");
    else {
      if (r.stdout) termLine(r.stdout.replace(/\n$/, ""));
      if (r.stderr) termLine(r.stderr.replace(/\n$/, ""), "t-err");
      if (!r.stdout && !r.stderr) termLine("(sin salida)");
      termLine(`── exit ${r.returncode ?? "?"} · ${seg}s ──`,
               r.returncode === 0 ? "t-ok" : "t-err");
    }
    setStatus("Listo");
  } catch (e) {
    termLine(" Ejecutar falló: " + (e.message || e), "t-err");
    reportErr("run: " + (e.message || e));
    setStatus("Error");
  }
}

function termLine(txt, cls) {
  const out = $("#termOut");
  const d = document.createElement("div");
  if (cls) d.className = cls;
  d.textContent = txt;
  out.appendChild(d);
  out.scrollTop = out.scrollHeight;
}

/* ── chat ── */
/* scrollMsgs / resetMsgs viven en ai/chat-scroll.js (autoscroll inteligente) */
function setStatus(t) { $("#status").textContent = t; }

/* contador en vivo mientras el modelo trabaja — así no parece congelado
   (los razonadores como glm-5.2 pueden pensar 30-60s antes del primer token) */
function startThinking() {
  S.thinkT0 = Date.now();
  clearInterval(S.thinkTimer);
  const tick = () => {
    const s = Math.round((Date.now() - S.thinkT0) / 1000);
    setStatus(` Pensando… ${s}s` + (s > 20 ? " (los modelos que razonan tardan más)" : ""));
  };
  tick();
  S.thinkTimer = setInterval(tick, 1000);
}
function stopThinking() { clearInterval(S.thinkTimer); S.thinkTimer = null; }
function persist(role, content, sid) { api && api.persist(role, content, sid || null); }

function userMsg(text, imgDataUrl) {
  const d = document.createElement("div");
  d.className = "m-user";
  if (imgDataUrl) {
    const img = document.createElement("img");
    img.className = "m-user-img"; img.src = imgDataUrl;
    d.appendChild(img);
  }
  if (text) {
    const t = document.createElement("div");
    t.textContent = text;
    d.appendChild(t);
  }
  $("#msgs").appendChild(d); scrollMsgs(true);
}

/* ── imagen adjunta (visión): diálogo, pegado desde portapapeles, preview ── */
async function attachImageDialog() {
  const img = await api.pick_image();
  if (!img) return;
  if (img.error) { sysMsg(" " + img.error); return; }
  setAttachedImage(img);
}

function onPasteImage(e) {
  const items = (e.clipboardData && e.clipboardData.items) || [];
  for (const it of items) {
    if (it.type && it.type.startsWith("image/")) {
      e.preventDefault();
      const file = it.getAsFile();
      const reader = new FileReader();
      reader.onload = () => {
        const [, mime, data] = /^data:(.+?);base64,(.+)$/.exec(reader.result) || [];
        if (data) setAttachedImage({ data, mime: mime || "image/png", name: "pegada.png" });
      };
      reader.readAsDataURL(file);
      return;
    }
  }
}

function setAttachedImage(img) {
  S.attachedImage = img;
  $("#imgPreviewThumb").src = `data:${img.mime};base64,${img.data}`;
  $("#imgPreviewName").textContent = img.name || "imagen";
  $("#imgPreview").hidden = false;
}

function clearAttachedImage() {
  S.attachedImage = null;
  $("#imgPreview").hidden = true;
  $("#imgPreviewThumb").src = "";
}

/* miniatura clickeable en el chat de una imagen que generó/abrió el agente */
function chatImage(dataUrl, name) {
  const d = document.createElement("div");
  d.className = "m-img";
  const img = document.createElement("img");
  img.src = dataUrl; img.title = name + " — clic para verla en grande";
  img.onclick = () => { addArtifact(name, imgHtml(dataUrl), name); showArtifacts(); };
  const cap = document.createElement("div");
  cap.className = "m-img-cap"; cap.textContent = " " + name;
  d.appendChild(img); d.appendChild(cap);
  $("#msgs").appendChild(d); scrollMsgs();
}
function imgHtml(dataUrl) {
  return '<body style="margin:0;height:100vh;display:flex;align-items:center;' +
    'justify-content:center;background:#141416"><img src="' + dataUrl +
    '" style="max-width:100%;max-height:100vh;object-fit:contain"></body>';
}

function agentMsg(text) {
  const w = document.createElement("div");
  w.className = "m-agent";
  const h = document.createElement("div");
  h.className = "m-head";
  h.innerHTML = '<div class="m-ava"></div>';
  const who = document.createElement("span");
  who.className = "m-who";
  who.textContent = "LOW · " + ($("#selProv").value || "?") + " · " + ($("#selModel").value || "?");
  h.appendChild(who);
  const b = document.createElement("div");
  b.className = "m-txt"; if (window.LOW.chatFlow) window.LOW.chatFlow.fill(b, text); else b.textContent = text;
  w.appendChild(h); w.appendChild(b);
  $("#msgs").appendChild(w); scrollMsgs();
  return w;
}

function sysMsg(text) {
  const d = document.createElement("div");
  // sin prefijo fijo: los mensajes ya traen su propio marcador (…) cuando
  // corresponde — duplicarlo con un icono genérico solo sumaba ruido visual
  d.className = "m-sys"; d.textContent = text;
  $("#msgs").appendChild(d); scrollMsgs();
  return d;
}

/* burbuja de "pensamiento" del modelo (reasoning_content en vivo, colapsable) */
function thinkMsg() {
  const w = document.createElement("div");
  w.className = "m-think";
  w.innerHTML = '<div class="think-head"> Pensando… <span class="think-toggle">ocultar</span></div>' +
                '<div class="think-body"></div>';
  const tog = w.querySelector(".think-toggle");
  tog.onclick = () => {
    w.classList.toggle("collapsed");
    tog.textContent = w.classList.contains("collapsed") ? "mostrar" : "ocultar";
  };
  $("#msgs").appendChild(w); scrollMsgs();
  return w;
}

/* tarjeta Plan: se crea con el primer tool call del turno */
function toolStep(desc, res) {
  if (!S.plan) {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = '<div class="card-h">Actividad <span class="n">…</span>' +
      '<div class="prog"><div></div></div></div><div class="card-b"></div>';
    $("#msgs").appendChild(card);
    S.plan = { card, steps: 0 };
  }
  const body = S.plan.card.querySelector(".card-b");
  const d = document.createElement("div");
  d.className = "step";
  const short = (res || "").split("\n")[0].slice(0, 70);
  const ok = !/^\s*/.test(res || "");
  d.innerHTML = `<span class="ck"></span> <span class="fn"></span> <span></span>`;
  const ck = d.querySelector(".ck");
  ck.textContent = ok ? "✓" : "✗";
  if (!ok) ck.style.color = "var(--red)";
  d.children[1].textContent = desc;        // texto amigable ( Leyendo X,  …)
  d.children[2].textContent = short;
  body.appendChild(d);
  S.plan.steps++;
  S.plan.card.querySelector(".prog > div").style.width = Math.min(100, S.plan.steps * 12) + "%";
  scrollMsgs();
}

function planDone() {
  clearWorkingOn();
  if (!S.plan) return;
  S.plan.card.querySelector(".card-h .n").textContent = `✓ ${S.plan.steps} paso${S.plan.steps === 1 ? "" : "s"}`;
  S.plan.card.querySelector(".prog > div").style.width = "100%";
  S.plan = null;
}

/* indicador en vivo de en qué archivo/acción está el agente ahora mismo.
   El texto lo pinta el heartbeat (elapsed + esta acción); acá solo lo guardamos. */
function setWorkingOn(text) {
  S.lastAction = text;
  const el = $("#workingOn");
  if (el && S.busy) el.hidden = false;
}
function clearWorkingOn() {
  S.lastAction = "";
  const el = $("#workingOn");
  el.hidden = true;
  el.textContent = "";
}

async function send() {
  const inp = $("#inp");
  const msg = inp.value.trim();
  const img = S.attachedImage;
  if ((!msg && !img) || (S.busy && (window.LOW.chatFlow?.blocked() ?? true))) return;
  inp.value = "";
  if (msg.startsWith("/")) return command(msg);
  const sid = S.chatId;   // charla de ESTE turno: si cambiás de solapa mientras
                          // el agente trabaja, la respuesta se guarda en la suya
  userMsg(msg, img ? `data:${img.mime};base64,${img.data}` : null);
  persist("user", msg || "(imagen adjunta)", sid);
  clearAttachedImage();
  const p = S.providers.find(x => x.name === $("#selProv").value);
  if (!p || (!p.has_key && p.name !== "custom" && !p.name.startsWith("custom_"))) {
    agentMsg("Configura la API key () para empezar");
    return;
  }
  startThinking();
  setBusy(true);
  window.LOW.Workbench?.start();
  S.plan = null;
  try {
    const r = await api.send_chat(msg, cm.getValue(), effectiveLang(), img);
    window.LOW.Workbench?.finish(!!r?.error);
    stopThinking();
    planDone();
    // si vino por streaming, la burbuja ya se armó con los eventos agent_*
    if (r && r.streamed) persist("LOW", r.full || "", sid); else if (r && r.text) { agentMsg(r.text); persist("LOW", r.text, sid); }
    window.LOW.chatFlow?.after(r, msg, img);
    if (r && r.status) setStatus(r.status);
  } catch (e) {
    stopThinking();
    planDone();
    S.streamEl = null; S.thinkEl = null;
    if (window.LOW.chatFlow) window.LOW.chatFlow.fail(e, msg, img); else agentMsg(" Falló la llamada: " + (e.message || e));
    if (window.LOW.chatFlow) { try { api.log_js("send_chat: " + (e.message || e)); } catch (_) { /* sin puente */ } } else reportErr("send_chat: " + (e.message || e));
    window.LOW.Workbench?.finish(true);
    setStatus("Error");
  } finally {
    setBusy(false);
    loadChatTabs().catch(() => {});
  }
}

/* botón enviar ⇄ detener mientras el agente trabaja */
function setBusy(b) {
  S.busy = b;
  const btn = $("#btnSend");
  btn.innerHTML = icoUse(b ? "i-stop" : "i-arrow");
  btn.title = b ? "Detener" : "Enviar";
  if (b) startHeartbeat(); else stopHeartbeat();
}

/* ── heartbeat: latido en vivo durante TODO el turno, para que nunca parezca
   colgado (aunque el modelo esté pensando en silencio entre tool-calls) ── */
function startHeartbeat() {
  S.turnStart = Date.now(); S.lastAction = "";
  clearInterval(S.hbTimer);
  const tick = () => {
    const s = Math.round((Date.now() - S.turnStart) / 1000);
    const el = $("#workingOn");
    if (el) {
      el.hidden = false;
      el.textContent = `⏳ Trabajando ${s}s` + (S.lastAction ? " · " + S.lastAction : "…");
    }
    if (S.plan) {
      const n = S.plan.card.querySelector(".card-h .n");
      if (n) n.textContent = `${S.plan.steps} paso${S.plan.steps === 1 ? "" : "s"} · ${s}s`;
    }
  };
  tick();
  S.hbTimer = setInterval(tick, 1000);
}
function stopHeartbeat() {
  clearInterval(S.hbTimer); S.hbTimer = null;
  const el = $("#workingOn"); if (el) { el.hidden = true; el.textContent = ""; }
}
function cancelRequest() {
  api.cancel();
  stopThinking();
  setStatus(" Deteniendo…");
}

/* ── comandos slash ── */
async function command(msg) {
  const c = msg.slice(1).trim();
  const [cmd, ...rest] = c.split(/\s+/);
  const arg = rest.join(" ");
  if (cmd === "run") return run();
  if (cmd === "compare" && !arg) return modalCompare();
  if (cmd === "compare") return compare(arg.split(/\s+/), "", "");
  if (cmd === "history") return history_();
  if (cmd === "resume" && arg) return resume(arg);
  if (cmd === "undo") {
    const r = await api.undo_turn();
    sysMsg(r.msg);
    if (r.tree) { S.tree = r.tree; renderTree(); }
    return;
  }
  if (cmd === "ranking" || cmd === "leaderboard") return showLeaderboard();
  const r = await api.command(cmd, arg, c);
  if (!r) return;
  if (r.open) addTab(r.open.path, r.open.name, r.open.content, r.open.lang);
  if (r.msgs) for (const m of r.msgs) { sysMsg(m.content); persist("system", m.content); }
}

async function history_() {
  const files = await api.history();
  if (!files.length) return sysMsg("Sin historial");
  for (const f of files) sysMsg(` ${f.id}: ${f.first}`);
  sysMsg(" /resume <id> para restaurar");
}

async function resume(sid) {
  const msgs = await api.resume(sid);
  if (msgs.error) return sysMsg(" " + msgs.error);
  S.chatId = sid;
  resetMsgs();
  for (const m of msgs) {
    if (m.role === "user") userMsg(m.content);
    else if (m.role === "LOW") agentMsg(m.content);
    else sysMsg(m.content);
  }
  sysMsg(` Restaurada (${msgs.length} msgs)`);
  renderChatTabs();
}

async function newChat() {
  const id = await api.new_session();
  if (id) S.chatId = id;
  resetMsgs();
  sysMsg("Nueva conversación");
  await loadChatTabs();
}

/* ── solapas de conversaciones: navegar entre chats como pestañas ── */
async function loadChatTabs() {
  try { S.chats = await api.history(); } catch (e) { S.chats = []; }
  renderChatTabs();
}

function renderChatTabs() {
  const bar = $("#chatTabs");
  if (!bar) return;
  // asegurar que la conversación activa aparezca aunque todavía no esté guardada
  const items = (S.chats || []).slice();
  if (S.chatId && !items.some(c => c.id === S.chatId))
    items.unshift({ id: S.chatId, first: "Nueva conversación", n: 0 });
  const wrap = $("#chatTabsWrap");
  if (wrap) wrap.hidden = items.length === 0;
  bar.innerHTML = "";
  let activeEl = null;
  for (const c of items) {
    const el = document.createElement("div");
    el.className = "ctab" + (c.id === S.chatId ? " active" : "");
    const label = (c.first && c.first !== "(vacía)") ? c.first : "Nueva conversación";
    el.title = label + (c.n ? `  ·  ${c.n} msgs` : "");
    const t = document.createElement("span");
    t.className = "ctab-t";
    t.textContent = label;   // el ancho lo maneja el CSS (se encoge + ellipsis)
    el.appendChild(t);
    el.onclick = () => switchChat(c.id);
    // botón cerrar (✕) — no dispara el switchChat del contenedor
    const cx = document.createElement("span");
    cx.className = "cx"; cx.textContent = "✕"; cx.title = "Cerrar conversación";
    cx.onclick = (e) => { e.stopPropagation(); closeChat(c.id, label); };
    el.appendChild(cx);
    bar.appendChild(el);
    if (c.id === S.chatId) activeEl = el;
  }
  if (activeEl) activeEl.scrollIntoView({ inline: "nearest", block: "nearest" });
  updateChatNav();
}

/* flechas ‹ ›: solo cuando las solapas no entran ni encogidas */
function updateChatNav() {
  const strip = $("#chatTabs"), l = $("#ctabLeft"), r = $("#ctabRight");
  if (!strip || !l || !r) return;
  const overflow = strip.scrollWidth > strip.clientWidth + 2;
  l.hidden = r.hidden = !overflow;
  if (overflow) {
    l.disabled = strip.scrollLeft <= 1;
    r.disabled = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1;
  }
}

async function switchChat(id) {
  if (!id || id === S.chatId) return;
  await resume(id);
}

async function closeChat(id, label) {
  if (!id) return;
  const r = await api.delete_session(id);
  if (r && r.error) return sysMsg(" No pude cerrar la conversación: " + r.error);
  S.chats = (r && r.chats) || [];
  // si cerré la que estaba abierta, el backend arrancó una nueva  limpiar chat
  if (r && r.was_active) {
    S.chatId = r.session_id;
    resetMsgs();
    sysMsg(`Cerré «${label || id}». Conversación nueva.`);
  }
  renderChatTabs();
}

/* ── manejadores de tamaño: arrastrar para agrandar/achicar paneles ── */
function makeColSplitter(el, target, side, key) {
  if (!el || !target) return;
  el.addEventListener("mousedown", e => {
    e.preventDefault();
    const x0 = e.clientX, w0 = target.getBoundingClientRect().width;
    el.classList.add("dragging"); document.body.style.cursor = "col-resize";
    const move = ev => {
      const w = side === "left" ? w0 + (ev.clientX - x0) : w0 - (ev.clientX - x0);
      target.style.width = Math.max(140, Math.min(760, w)) + "px";
      cm && cm.refresh();
    };
    const up = () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      el.classList.remove("dragging"); document.body.style.cursor = "";
      try { localStorage.setItem(key, target.style.width); } catch (e) { /* */ }
      updateChatNav();
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  });
}
function makeRowSplitter(el, target, key) {
  if (!el || !target) return;
  el.addEventListener("mousedown", e => {
    e.preventDefault();
    const y0 = e.clientY, h0 = target.getBoundingClientRect().height;
    el.classList.add("dragging"); document.body.style.cursor = "row-resize";
    const move = ev => {
      const h = h0 - (ev.clientY - y0);   // el terminal está abajo: arrastrar arriba agranda
      target.style.height = Math.max(40, Math.min(560, h)) + "px";
      cm && cm.refresh();
    };
    const up = () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      el.classList.remove("dragging"); document.body.style.cursor = "";
      try { localStorage.setItem(key, target.style.height); } catch (e) { /* */ }
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  });
}
function restorePanelSizes() {
  try {
    const tw = localStorage.getItem("low.tree.w"); if (tw) $("#treewrap").style.width = tw;
    const aw = localStorage.getItem("low.agent.w"); if (aw) $("#agentPanel").style.width = aw;
    const th = localStorage.getItem("low.term.h"); if (th) $("#termOut").style.height = th;
  } catch (e) { /* */ }
}
function initSplitters() {
  makeColSplitter($("#splitTree"), $("#treewrap"), "left", "low.tree.w");
  makeColSplitter($("#splitAgent"), $("#agentPanel"), "right", "low.agent.w");
  makeRowSplitter($("#splitTerm"), $("#termOut"), "low.term.h");
}

/* ── tabla de posiciones histórica de los desafíos ── */
async function showLeaderboard() {
  const r = await api.leaderboard();
  if (!r.n_desafios) return sysMsg("Todavía no hay desafíos guardados — corré uno con ⚖");
  let txt = `🏆 Tabla de posiciones (${r.n_desafios} desafíos)\n`;
  r.tabla.slice(0, 10).forEach((d, i) => {
    txt += `${i + 1}. ${d.model} — ${d.wins} victorias · ${d.tasa}% funciona · ${d.lat_prom}ms prom\n`;
  });
  sysMsg(txt.trimEnd());
}

/* ── propuesta de cambios ── */
async function propose(code) {
  const old = cm.getValue();
  if (code.trim() === old.trim()) return;
  const st = await api.diff_stats(old, code);
  S.loading = true;
  cm.setValue(code);
  S.loading = false;
  for (const [a, b] of st.ranges)
    for (let i = a; i < b && i < cm.lineCount(); i++)
      cm.addLineClass(i, "background", "agent-line");
  S.pending = { old, tid: S.cur };
  const t = curTab();
  if (t) { t.modified = true; renderTabs(); renderTree(); }

  const card = document.createElement("div");
  card.className = "card";
  const row = document.createElement("div");
  row.className = "chg-row";
  row.innerHTML = '<span class="pen"></span><span class="file"></span>' +
    `<span class="plus">+${st.adds}</span><span class="minus">−${st.dels}</span>` +
    '<span class="flex1"></span><span class="verdiff">Ver diff</span>';
  row.querySelector(".file").textContent = t ? t.name : "editor";
  row.querySelector(".verdiff").onclick = () => showDiff(old, code, t ? t.name : "editor");
  const btns = document.createElement("div");
  btns.className = "chg-btns";
  const ok = document.createElement("button");
  ok.className = "ok"; ok.textContent = "Aceptar";
  const no = document.createElement("button");
  no.className = "no"; no.textContent = "Rechazar";
  const done = msg => { ok.disabled = no.disabled = true; setStatus(msg); };
  ok.onclick = () => { clearAgentLines(); S.pending = null; done(" Cambios aceptados"); };
  no.onclick = () => {
    if (S.pending) {
      if (S.cur === S.pending.tid) { S.loading = true; cm.setValue(S.pending.old); S.loading = false; }
      else {
        const tt = S.tabs.find(x => x.id === S.pending.tid);
        if (tt) tt.doc.setValue(S.pending.old);
      }
      S.pending = null;
    }
    clearAgentLines(); done("↩ Cambios rechazados");
  };
  btns.appendChild(ok); btns.appendChild(no);
  card.appendChild(row); card.appendChild(btns);
  $("#msgs").appendChild(card); scrollMsgs();
}

function clearAgentLines() {
  for (let i = 0; i < cm.lineCount(); i++) cm.removeLineClass(i, "background", "agent-line");
}

/* ── diff lado a lado (antes / después) ── */
function esc(s) {
  // escapa también comillas: esc() se usa dentro de atributos title="…"
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function showDiff(oldTxt, newTxt, name) {
  // LCS por líneas para marcar agregados/borrados/iguales
  const a = oldTxt.split("\n"), b = newTxt.split("\n");
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = m - 1; i >= 0; i--)
    for (let j = n - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const rows = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) { rows.push(["=", a[i]]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { rows.push(["-", a[i]]); i++; }
    else { rows.push(["+", b[j]]); j++; }
  }
  while (i < m) rows.push(["-", a[i++]]);
  while (j < n) rows.push(["+", b[j++]]);
  const body = rows.map(([k, ln]) =>
    `<div class="dl ${k === '+' ? 'dl-add' : k === '-' ? 'dl-del' : ''}">` +
    `<span class="dg">${k === '=' ? ' ' : k}</span>${esc(ln) || "&nbsp;"}</div>`).join("");
  openModal(`<h2>Diff · ${esc(name)}</h2>
    <div class="diffbox">${body}</div>
    <div class="m-actions"><button class="primary" id="mCancel">Cerrar</button></div>`);
  $("#mCancel").onclick = closeModal;
}

/* ── comparar modelos: desafío de código verificado ── */
const DEF_TASK = "Escribe un programa Python que imprima los primeros 10 numeros primos en una sola linea separados por coma.";
const DEF_EXP = "2, 3, 5, 7, 11, 13, 17, 19, 23, 29";

function modalCompare() {

  openModal(`
    <h2>Desafío de código</h2>
    <div class="sub">La misma consigna a cada modelo. LOW compila, ejecuta y verifica
    la salida: gana el código que funciona, no el más rápido.</div>
    <textarea id="cmpTask" class="cmp-field" rows="3" spellcheck="false"></textarea>
    <input id="cmpExp" class="cmp-field" spellcheck="false"
           placeholder="Salida esperada (opcional — si la dejás vacía solo se verifica que corra)">
    ${rows}
    <div class="m-actions">
      <button class="ghost" id="mCancel">Cancelar</button>
      <button class="primary" id="mGo">Competir</button>
    </div>`);
  $("#cmpTask").value = DEF_TASK;
  $("#cmpExp").value = DEF_EXP;
  $("#mCancel").onclick = closeModal;
  $("#mGo").onclick = () => {
    const sel = [...document.querySelectorAll('#modal input[type="checkbox"]:checked')].map(i => i.dataset.p);
    const task = $("#cmpTask").value.trim();
    const exp = $("#cmpExp").value.trim();
    closeModal();
    if (sel.length) compare(sel, task, exp);
  };
}

async function compare(models, task, expected) {
  await api.compare(task || "", expected || "", models);  // resultados via eventos 'sys'
}

/* ── config de APIs ── */
function modalKeys() {
  const rows = window.LOW.ProviderSettings.render(S.providers);
  openModal(`
    <h2>API Keys</h2>
    <div class="sub" id="cfgPath"></div>
    ${rows}
    <h2 style="margin-top:16px">Instrucciones del agente</h2>
    <div class="sub">El system prompt completo que recibe el modelo — LOW no
    agrega nada más, ni filtros ni instrucciones ocultas. Vacío = usar el de fábrica.</div>
    <textarea id="sysP" class="cmp-field" rows="4" spellcheck="false"></textarea>
    <h2 style="margin-top:16px">Límites del agente</h2>
    <div class="sub">LOW no le pone techo al trabajo salvo lo que elijas acá (y el
    de la API). Subilos para tareas grandes; el único freno duro es que el agente
    deje de avanzar.</div>
    <div class="agrow"><label>Pasos por tramo</label>
      <input id="agSteps" type="number" min="1" spellcheck="false"></div>
    <div class="agrow"><label>Tramos automáticos</label>
      <input id="agConts" type="number" min="1" spellcheck="false"></div>
    <div class="agrow"><label>Turnos que recuerda</label>
      <input id="agMem" type="number" min="1" spellcheck="false"></div>
    <div class="agrow"><label>Verificar ejecución</label>
      <label class="agchk"><input id="agVerify" type="checkbox"> corre el código y, si falla en runtime, pide corrección (no solo que compile)</label></div>
    <div class="agrow"><label>Revisar diseño (SVG)</label>
      <label class="agchk"><input id="agDesign" type="checkbox"> rasteriza el SVG y lo revisa con visión para que no dibuje a ciegas</label></div>
    <h2 style="margin-top:16px">Redes Sociales</h2>
    <div class="sub">Conectá tus cuentas DESDE ACÁ: al tocar Conectar se abre tu
    navegador, autorizás en la plataforma y el permiso vuelve solo a LOW por un
    callback local — los tokens quedan cifrados en tu máquina. Necesitás una app
    propia en cada plataforma (Canva Developers, Meta for Developers, LinkedIn
    Developers, X Developer Portal, TikTok Developers) con esta Redirect URI
    registrada: <b id="socRedir">…</b></div>
    <div id="socRows" class="sub">Cargando…</div>
    <h2 style="margin-top:16px">Identidad de marca</h2>
    <div class="sub">Brand Profile compacto (JSON): tono, palabras prohibidas
    (banned), hashtags (tags), paleta, fuentes, CTAs. El agente valida TODO lo
    que publica contra esto — se guarda con el botón Guardar de abajo.</div>
    <textarea id="brandJson" class="cmp-field" rows="6" spellcheck="false"></textarea>
    <div class="m-actions">
      <button class="ghost" id="mCancel">Cancelar</button>
      <button class="primary" id="mSave">Guardar</button>
    </div>`);
  api.config_path().then(p => { $("#cfgPath").textContent = "Se guardan en " + p; });
  window.LOW.ProviderSettings.bind((name, settings) => api.check_provider(name, settings));
  renderSocialCfg(true);
  $("#sysP").value = S.sysPrompt || "";
  $("#sysP").placeholder = S.defaultSp || "";
  $("#agSteps").value = S.agent.max_steps ?? 40;
  $("#agConts").value = S.agent.max_continuations ?? 25;
  $("#agMem").value = S.agent.memory_turns ?? 24;
  $("#agVerify").checked = S.agent.verify_runtime !== false;   // default: activado
  $("#agDesign").checked = S.agent.verify_design === true;     // default: apagado (opt-in)
  $("#mCancel").onclick = closeModal;
  $("#mSave").onclick = async () => {
    let keys;
    try { keys = window.LOW.ProviderSettings.collect(); }
    catch (error) { alert(error.message); return; }
    S.sysPrompt = $("#sysP").value.trim();
    await api.save_system_prompt(S.sysPrompt);
    const bj = $("#brandJson").value.trim();
    if (bj) {
      try {
        JSON.parse(bj);           // valida antes de mandar
        const rb = await api.social_save_brand(bj);
        if (rb && rb.error) sysMsg(" Marca: " + rb.error);
      } catch (e) {
        sysMsg(" El Brand Profile no es JSON válido — no se guardó (" + e.message + ")");
      }
    }
    S.agent = await api.save_agent_config($("#agSteps").value, $("#agConts").value, $("#agMem").value, $("#agVerify").checked, $("#agDesign").checked);
    const st = await api.save_keys(keys);
    S.providers = st.providers;
    // refrescar el dropdown con los nombres visibles (incluyendo media)
    const allNames = st.providers.map(p => p.media_only ? p.name + " (media)" : p.name);
    const curProv = (st.providers.find(p => p.name === st.provider) || {}).media_only
      ? st.provider + " (media)" : st.provider;
    fillSelect($("#selProv"), allNames, curProv);
    fillSelect($("#selModel"), st.models, st.model);
    updApis(st);
    closeModal();
    sysMsg(" Configuración guardada");
  };
}

/* ──   Redes Sociales: conexiones OAuth desde LOW ── */
async function renderSocialCfg(firstLoad) {
  const st = await api.social_state();
  if (!$("#socRows")) return;                       // el modal ya se cerró
  if (st && st.error) { $("#socRows").textContent = " " + st.error; return; }
  $("#socRedir").textContent = st.redirect_uri || "";
  $("#socRows").innerHTML = (st.platforms || []).map(p => p.connected
    ? `<div class="krow soc-row" data-k="${p.key}"><label>${p.label}</label>
         <span class="soc-st" title="${esc(p.handle || "")}"> ${esc(p.handle || "conectado")}</span>
         <button class="ghost soc-off" data-k="${p.key}">Desconectar</button></div>`
    : `<div class="krow soc-row" data-k="${p.key}"><label>${p.label}</label>
         <input class="soc-id" placeholder="Client ID${p.has_app ? " (ya guardado)" : ""}" spellcheck="false">
         <input class="soc-sec" type="password" placeholder="Client Secret (si tu app usa)" spellcheck="false">
         <button class="primary soc-on" data-k="${p.key}">Conectar</button></div>`
  ).join("") || "Módulo social no disponible.";
  document.querySelectorAll("#socRows .soc-on").forEach(b => b.onclick = async () => {
    const row = b.closest(".soc-row");
    b.disabled = true; b.textContent = "Autorizá en el navegador…";
    const r = await api.social_connect(b.dataset.k,
      row.querySelector(".soc-id").value.trim(),
      row.querySelector(".soc-sec").value.trim());
    if (r && r.error) {
      sysMsg(" " + b.dataset.k + ": " + r.error);
      b.disabled = false; b.textContent = "Conectar";
    } else {
      sysMsg(" Cuenta conectada" + (r.handle ? ": " + r.handle : "") +
             (r.warning ? " ·  " + r.warning : ""));
      renderSocialCfg(false);
    }
  });
  document.querySelectorAll("#socRows .soc-off").forEach(b => b.onclick = async () => {
    await api.social_disconnect(b.dataset.k);
    sysMsg("Cuenta de " + b.dataset.k + " desconectada (token eliminado)");
    renderSocialCfg(false);
  });
  // el brand solo se carga al abrir, para no pisar lo que el usuario esté editando
  if (firstLoad && $("#brandJson"))
    $("#brandJson").value = JSON.stringify(st.brand || {}, null, 2);
}

/* ── Redes sociales: panel del módulo (nuevo post, cola, templates) ── */
async function modalSocial() {
  openModal(`<h2>Redes sociales</h2><div class="sub">Cargando…</div>`);
  const st = await api.social_state();
  if ($("#overlay").hidden) return;                 // lo cerraron mientras cargaba
  if (st && st.error) {
    openModal(`<h2>Redes sociales</h2><div class="sub">${esc(st.error)}</div>
      <div class="m-actions"><button class="primary" id="mCancel">Cerrar</button></div>`);
    $("#mCancel").onclick = closeModal;
    return;
  }
  const nets = (st.platforms || []).filter(p => p.key !== "canva");
  const conn = nets.filter(p => p.connected);
  const canva = (st.platforms || []).find(p => p.key === "canva");
  const chips = (st.platforms || []).map(p =>
    `<span class="soc-chip${p.connected ? " on" : ""}" title="${esc(p.handle || (p.connected ? "conectada" : "sin conectar — Cuentas y marca"))}">${esc(p.label)}</span>`).join("");
  const tplOpts = ['<option value="">Sin template (solo texto)</option>']
    .concat((st.templates || []).map(t =>
      `<option value="${t.id}">${esc(t.name || t.canva_template_id)}${t.format ? " · " + esc(t.format) : ""}</option>`)).join("");
  const netOpts = conn.length
    ? conn.map(p => `<option value="${p.key}">${esc(p.label)}</option>`).join("")
    : '<option value="">Sin cuentas conectadas</option>';
  // estado  [ícono del set, etiqueta]
  const ST = { draft: ["i-pencil", "borrador"], validated: ["i-check", "validado"],
               rendering: ["i-image", "render"], ready: ["i-artifact", "listo"],
               scheduled: ["i-clock", "programado"], publishing: ["i-send", "publicando"],
               published: ["i-check", "publicado"], failed: ["i-x", "falló"] };
  const rows = (st.queue || []).map(q => {
    const [ico, lbl] = ST[q.status] || ["i-file", q.status];
    return `<div class="q-row st-${q.status}">
      <span class="q-st" title="${esc(q.error || lbl)}">${icoUse(ico)} ${lbl}</span>
      <span class="q-net">${esc(q.network)}</span>
      <span class="q-cap" title="${esc(q.caption)}">${esc(q.caption) || "(sin texto)"}</span>
      <span class="q-when">${esc((q.published_at || q.scheduled_at || "").replace("T", " ").slice(0, 16))}</span>
      ${q.status === "published" || q.status === "publishing" ? ""
        : `<button class="ibtn q-go" data-id="${q.id}" title="Validar contra la marca, renderizar y publicar ya">${icoUse("i-play")}</button>`}
      ${q.status === "publishing" ? ""
        : `<button class="ibtn q-del" data-id="${q.id}" title="Quitar de la cola">${icoUse("i-x")}</button>`}
    </div>`;
  }).join("") || '<div class="sub">La cola está vacía — creá tu primer post arriba.</div>';
  openModal(`
    <h2>Redes sociales</h2>
    <div class="sub">El autopiloto de LOW: encolás el post, el agente lo valida
    contra tu marca, lo renderiza con Canva (si elegís template) y lo publica
    solo — ya o a la hora programada.</div>
    <div class="soc-chips">${chips}
      <div class="flex1"></div>
      <button class="ghost soc-btn" id="socCfg" title="Conectar cuentas (OAuth) y editar la identidad de marca">${icoUse("i-gear")} Cuentas y marca</button>
      ${canva && canva.connected ? `<button class="ghost soc-btn" id="socSync" title="Traer los Brand Templates de tu Canva">${icoUse("i-routine")} Templates</button>` : ""}
    </div>
    <h2 style="margin-top:14px">Nuevo post</h2>
    <div class="krow"><label>Red</label><select id="socNet" class="langsel">${netOpts}</select>
      <label class="soc-l2">Template</label><select id="socTpl" class="langsel">${tplOpts}</select></div>
    <textarea id="socCopy" class="cmp-field" rows="3" spellcheck="false"
      placeholder="¿Qué querés publicar? El agente lo adapta al tono de tu marca y a los límites de la red."></textarea>
    <div class="krow"><label>Programar</label><input type="datetime-local" id="socWhen">
      <button class="ghost soc-btn" id="socQueue" title="Queda en la cola y sale solo a la hora elegida">${icoUse("i-clock")} Programar</button>
      <div class="flex1"></div>
      <button class="primary soc-btn" id="socNow" title="Validar, renderizar y publicar ahora mismo">${icoUse("i-send")} Publicar ya</button></div>
    <h2 style="margin-top:14px">Cola de contenido</h2>
    <div id="socQ">${rows}</div>
    <div class="m-actions">
      <button class="ghost soc-btn" id="socRefresh">${icoUse("i-routine")} Actualizar</button>
      <button class="primary" id="mCancel">Cerrar</button>
    </div>`);
  $("#mCancel").onclick = closeModal;
  $("#socRefresh").onclick = modalSocial;
  $("#socCfg").onclick = () => { closeModal(); modalKeys(); };
  const sync = $("#socSync");
  if (sync) sync.onclick = async () => {
    sync.disabled = true; sync.textContent = "Sincronizando…";
    const r = await api.social_sync_templates();
    if (r && r.error) sysMsg("Templates: " + r.error);
    else sysMsg(`${(r.templates || []).length} template(s) de Canva sincronizados`);
    modalSocial();
  };
  const newPost = async (publishNow) => {
    const net = $("#socNet").value;
    const copy = $("#socCopy").value.trim();
    const tpl = $("#socTpl").value;
    const when = $("#socWhen").value;
    if (!net) return sysMsg("Conectá una cuenta primero (Cuentas y marca)");
    if (!copy) return sysMsg("Escribí el contenido del post");
    if (!publishNow && !when) return sysMsg("Elegí fecha y hora para programarlo");
    const btn = $(publishNow ? "#socNow" : "#socQueue");
    const prev = btn.innerHTML;
    btn.disabled = true; btn.textContent = publishNow ? "Publicando…" : "Encolando…";
    const r = await api.social_enqueue(net, copy, tpl,
      publishNow ? "" : new Date(when).toISOString());
    if (r && r.error) {
      sysMsg(r.error);
      btn.disabled = false; btn.innerHTML = prev;
      return;
    }
    if (publishNow) {
      const p = await api.social_publish_now(r.qid);
      if (p && p.error) sysMsg(p.error);
    } else {
      sysMsg(`Post #${r.qid} programado para ${when.replace("T", " ")} — sale solo`);
    }
    modalSocial();
  };
  $("#socNow").onclick = () => newPost(true);
  $("#socQueue").onclick = () => newPost(false);
  document.querySelectorAll("#socQ .q-go").forEach(b => b.onclick = async () => {
    b.disabled = true;
    const p = await api.social_publish_now(b.dataset.id);
    if (p && p.error) sysMsg(p.error);
    modalSocial();
  });
  document.querySelectorAll("#socQ .q-del").forEach(b => b.onclick = async () => {
    const r = await api.social_queue_delete(b.dataset.id);
    if (r && r.error) sysMsg(r.error);
    modalSocial();
  });
}

function openModal(html) { $("#modal").innerHTML = html; $("#overlay").hidden = false; }
function closeModal() { $("#overlay").hidden = true; }

/* ── buscador de modelos: filtra en vivo entre TODOS los del proveedor ── */
function modalModelSearch() {
  const opts = [...$("#selModel").options].map(o => o.value)
    .filter(v => v && v !== "(configura la key)");
  if (!opts.length) return sysMsg("No hay modelos para buscar — configurá la API key del proveedor ().");
  const cur = $("#selModel").value;
  openModal(`<h2>Buscar modelo</h2>
    <div class="sub">Proveedor: <b>${$("#selProv").value}</b> · ${opts.length} modelos disponibles</div>
    <input id="mq" class="cmp-field" placeholder="Escribí para filtrar (ej: qwen, vl, deepseek, 32b)…" autocomplete="off" spellcheck="false">
    <div id="mlist" class="mlist"></div>
    <div class="m-actions"><button class="ghost" id="mCancel">Cerrar</button></div>`);
  const render = (q) => {
    q = (q || "").toLowerCase().trim();
    const terms = q.split(/\s+/).filter(Boolean);
    const list = $("#mlist"); list.innerHTML = "";
    const filtered = opts.filter(v => terms.every(t => v.toLowerCase().includes(t)));
    if (!filtered.length) { list.innerHTML = '<div class="sub">Sin coincidencias.</div>'; return; }
    for (const v of filtered.slice(0, 300)) {
      const el = document.createElement("div");
      el.className = "mrow" + (v === cur ? " cur" : "");
      el.textContent = v;
      el.title = v;
      el.onclick = () => {
        $("#selModel").value = v; api.set_model(v); closeModal();
        sysMsg("Modelo  " + v);
      };
      list.appendChild(el);
    }
    if (filtered.length > 300)
      list.insertAdjacentHTML("beforeend", `<div class="sub">…y ${filtered.length - 300} más — afiná el filtro.</div>`);
  };
  render("");
  const q = $("#mq"); q.oninput = () => render(q.value); q.focus();
  $("#mCancel").onclick = closeModal;
}
