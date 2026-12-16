/* ══ EXPORTAR LA ANIMACIÓN: GIF, secuencia PNG y spritesheet ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══  exportar la animación: GIF / secuencia PNG / spritesheet ══ */
function dzSvgToPng(svgText, maxPx) {
  return new Promise((resolve) => {
    let s = svgText;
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
    img.onload = () => {
      try {
        const w = img.naturalWidth || 512, h = img.naturalHeight || 512;
        const scale = Math.min(1, (maxPx || 1080) / Math.max(w, h));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/png"));
      } catch (e) { resolve(null); }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}
/** Atajo directo al XML para Premiere, desde el menú Animación y al lado del
 *  audio, que es donde lo busca el que quiere sincronizar. Estaba sólo dentro
 *  del modal de exportar y no lo encontraba nadie: ni el menú ni el botón de la
 *  timeline lo nombraban. */
async function dzExportPremiereDirecto() {
  if (!DZ.doc) return dzSetStatus("Abrí una animación para exportar el XML");
  const cuadros = dzExportCuadros();
  if (!cuadros.length) return dzSetStatus("No hay cuadros para exportar");
  const pista = DZ.doc.audio;
  // Se puede exportar sin audio —queda una secuencia lista para montar— pero
  // hay que decirlo ANTES, no después: el que viene a «sincronizar» y no cargó
  // el audio se lleva un XML mudo sin enterarse.
  if (!pista || !pista.buffer) {
    const sigue = await dzConfirmModal(
      "La escena no tiene audio cargado, así que el XML va a salir sólo con los cuadros. " +
      "Para que Premiere lo reciba ya sincronizado, cargá el audio primero desde " +
      "Animación → Cargar audio.",
      { title: "Exportar sin audio", ok: "Exportar igual", cancel: "Cancelar" });
    if (!sigue) return;
  }
  return dzDoExport("premiere");
}

function dzExportModal() {
  // El modelo nuevo no llena DZ.anim.frames: preguntarle a la escena.
  const cuadros = DZ.doc ? dzExportCuadros() : null;
  const cuantos = cuadros ? cuadros.length : (DZ.anim ? DZ.anim.frames.length : 0);
  if (!cuantos) return dzSetStatus("No hay cuadros para exportar");
  const tramo = cuadros && cuadros.length
    ? ` (F${cuadros[0]} a F${cuadros.at(-1)})` : "";
  openModal(`<h2> Exportar animación</h2>
    <div class="sub">${cuantos} ${cuantos === 1 ? "cuadro" : "cuadros"}${tramo} a ${$("#tlFps").value || 12} fps.<br><span>Al elegir el formato, elegís dónde guardarlo.</span><br>
      ${DZ.doc && DZ.doc.audio ? "Audio: <b>" + (DZ.doc.audio.name || "cargado") + "</b>  el XML sale sincronizado." : "Sin audio cargado: el XML saldrá solo con los cuadros."}</div>
    <div class="m-actions" style="flex-wrap:wrap">${DZ.doc ? '<button class="ghost" id="mPrev" title="Mirala acá antes de exportar: el tramo, por la cámara y con el audio">▶ Vista previa</button>' : ""}
      <button class="primary" data-x="mp4">Video MP4</button>
      <button class="ghost" data-x="gif">GIF animado</button>
      <button class="ghost" data-x="png">Secuencia PNG</button>
      <button class="ghost" data-x="sheet">Spritesheet</button>
      <button class="ghost" data-x="premiere" title="Cuadros + audio + XML: se importa en Premiere, Resolve o Final Cut ya sincronizado">XML para Premiere</button>
      <button class="ghost" id="mCancel">Cancelar</button>
    </div>`);
  $("#mCancel").onclick = closeModal; if ($("#mPrev")) $("#mPrev").onclick = () => dzVistaPreviaExport();
  document.querySelectorAll("#modal [data-x]").forEach(b => b.onclick = () => { closeModal(); dzDoExport(b.dataset.x); });
}
async function dzDoExport(kind) {
  await dzPersist(); const destino = await dzDestinoExport(kind, DZ); if (!destino) return;   // se elige dónde ANTES de rasterizar (destino-export.js)
  // Escena del modelo nuevo: los cuadros salen de la escena, no de una lista
  // de archivos en disco que ya no se llena.
  if (DZ.doc) return dzDoExportDoc(kind, destino);
  const [lo, hi] = dzPlayRange();                // exporta solo el rango In/Out
  const frames = DZ.anim.frames.slice(lo, hi + 1);
  dzSetStatus(" Rasterizando " + frames.length + " cuadros…");
  const pngs = [];
  const throughCam = dzHasCam();                 // hay claves de cámara  sale POR cámara
  for (let i = 0; i < frames.length; i++) {
    let txt = DZ.anim.cache[frames[i]];
    if (!txt) {
      const r = await api.image_data(frames[i]);
      txt = r && r.svg;
      if (txt) DZ.anim.cache[frames[i]] = txt;
    }
    if (!txt) continue;
    txt = dzRigView(txt, dzFrameNum(frames[i]));
    if (throughCam) txt = dzCamView(txt, dzCamAt(dzFrameNum(frames[i])));
    const du = await dzSvgToPng(txt, kind === "sheet" ? 512 : kind === "gif" ? 1080 : kind === "whatsapp" ? 720 : Math.max(DZ.doc?.scene?.width || 1080, DZ.doc?.scene?.height || 1080));   // MP4/PNG/Premiere a la resolución del DOCUMENTO (salía 1080×608 de un 1920×1080); el GIF, topeado para compartir
    if (du) pngs.push(du);
    dzSetStatus(` Rasterizando${throughCam ? " por cámara 🎬" : ""}… ${i + 1}/${frames.length}`);
  }
  if (!pngs.length) return dzSetStatus(" No pude rasterizar ningún cuadro");
  if (kind === "sheet") {
    // grilla ~cuadrada compuesta acá mismo en un canvas
    const imgs = await Promise.all(pngs.map(du => new Promise(res => {
      const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = du;
    })));
    const ok = imgs.filter(Boolean);
    const cols = Math.ceil(Math.sqrt(ok.length));
    const rows = Math.ceil(ok.length / cols);
    const fw = ok[0].naturalWidth, fh = ok[0].naturalHeight;
    const c = document.createElement("canvas"); c.width = cols * fw; c.height = rows * fh;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
    ok.forEach((im, i) => ctx.drawImage(im, (i % cols) * fw, Math.floor(i / cols) * fh, fw, fh));
    const r = await api.export_anim(dzRutaDeSalida(DZ), [c.toDataURL("image/png")], 12, "sheet", destino.path, destino.nombre);
    dzSetStatus(r && r.error ? " " + r.error : " Spritesheet exportado (" + cols + "×" + rows + ")  " + ((r && r.path) || "export/"));
  } else {
    const fps = Math.max(1, Math.min(60, +$("#tlFps").value || 12));
    const label = { mp4: " Codificando MP4 con ffmpeg…", webm: " Codificando WebM…", whatsapp: " Armando el video para WhatsApp…",
                    gif: " Armando el GIF…" }[kind] || " Guardando la secuencia…";
    dzSetStatus(label);
    const r = await api.export_anim(dzRutaDeSalida(DZ), pngs, fps, kind, destino.path, destino.nombre);
    const done = { mp4: " (MP4 a " + fps + " fps)", webm: " (WebM a " + fps + " fps)", whatsapp: " (para WhatsApp: " + ((r && r.segundos) || "?") + " s en bucle)",
                   gif: " (GIF a " + fps + " fps)" }[kind] || " (" + pngs.length + " PNGs)";
    dzSetStatus(r && r.error ? " " + r.error : " Exportado  " + ((r && r.path) || "export/") + done + dzExportAvisoFaltantes(pngs.length, frames.length));
  }
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
}
/* auto-guardado: los trazos del cuadro persisten SOLOS al cambiar de cuadro,
   reproducir, duplicar o hablar con el agente (flujo OpenToonz, sin diálogos) */
async function dzPersist() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg || !DZ.path || !DZ.dirty) return;
  const txt = dzSerialize(svg);
  let r = null, err = null;
  try { r = await api.save_file(DZ.path, txt); } catch (e) { err = e; }
  if (!dzSaveOk(r)) {
    // Un auto-guardado que falla es MAS grave que uno manual: nadie lo esta
    // mirando. Se conserva el trabajo en el punto de recuperacion y el
    // documento sigue sucio, en vez de darlo por guardado.
    window.LOW?.workspace?.recovery?.saveNow(DZ.path, txt, { op: "auto-guardado fallido" });
    return dzSaveFallo("El auto-guardado", dzSaveError(r, err));
  }
  DZ.dirty = false;
  const tab = dzDocumentTabCurrent(); if (tab) { tab.dirty = false; tab.content = txt; dzDocumentTabsRender(); }
  window.LOW?.workspace?.recovery?.clear(DZ.path);
  if (DZ.anim) DZ.anim.cache[DZ.path] = txt;   // la cache/miniatura ve lo nuevo
  setStatus(" auto-guardado");
}

async function dzGoFrame(i) {
  // Con documento abierto, navegar es del DOCUMENTO. Antes esto exigía dos
  // cosas del modo viejo —que existiera `DZ.anim` y que su lista de archivos
  // tuviera el cuadro— y `DZ.anim.frames` queda vacía a propósito cuando hay
  // documento (ver dzTimelineRefresh). Resultado: los clicks en los chips de
  // la barra de cuadros no movían nada. La lista de archivos sólo manda en el
  // modo viejo, sin documento.
  if (DZ.doc) {
    dzDocCommit();               // lo que esté en el lienzo, adentro
    if (DZ.anim) DZ.anim.idx = i;   // la barra vieja queda en sync visual
    DZ.doc.goTo(i + 1);          // 1-based; el subscribe repinta canvas + onion
    dzTimelineReveal();
    if (DZ.rigMode) { dzRigApplyLive(dzRigCur()); dzRigPanelSync(); }
    dzCamOverlay();
    return;
  }
  if (!DZ.anim || !DZ.anim.frames[i]) return;
  await dzPersist();                             // el papel cebolla necesita el disco al día
  await openDesign(DZ.anim.frames[i]);
  // openDesign no conoce la animación: restaurar la barra y el estado
  DZ.anim.idx = i;
  dzTimelineReveal();
  await dzTimelineRefresh();
  dzOnionUpdate();
  if (DZ.rigMode) { dzRigApplyLive(dzRigCur()); dzRigPanelSync(); }
  dzCamOverlay();
}
async function dzFrameAdd() {
  // Modelo nuevo: un frame más es un dibujo nuevo expuesto al final.
  if (DZ.doc) {
    const ly = DZ.doc.layer, lv = DZ.doc.level;
    if (!ly || !lv) return dzSetStatus("No hay capa/nivel activo");
    if (ly.locked) return dzSetStatus("La capa está bloqueada");
    dzDocCommit();
    const f = (DZ.doc.scene.lastFrame() || 0) + 1;
    // EN RIG, un cuadro nuevo SOSTIENE el mismo dibujo. Un muneco riggeado se
    // anima con poses, no redibujandolo: si aca crearamos un dibujo vacio, el
    // personaje desapareceria del cuadro nuevo y el rig se quedaria sin nada
    // que mover. Era el motivo por el que "agregar cuadros" rompia el rig.
    if (DZ.rigMode && dzRigHayNodos()) {
      const actual = ly.cellAt(DZ.doc.frame);
      if (actual != null) {
        DZ.doc.setCell(f, actual);
        DZ.doc.goTo(f);
        dzSetStatus("F" + f + ": el personaje sigue expuesto · posalo y queda la clave");
        return;
      }
    }
    const src = ly.cellAt(DZ.doc.frame); DZ.doc.goTo(f);   // «dibujar sobre la copia»: el dibujo nuevo NACE con lo del cuadro actual (en un .low nacía VACÍO: sólo se veía el fantasma de cebolla y no había nada que mover para la pose siguiente)
    const dw = (src != null && DZ.doc.createBlankDrawing(true, src)) || DZ.doc.createBlankDrawing(false), n = dw && dw.number;
    if (!dw) return dzSetStatus("No pude crear el dibujo del frame " + f);
    dzSetStatus(" Drawing " + n + " expuesto en el frame " + f + (src != null ? " · es una copia del anterior: movelo o dibujá encima" : ""));
    return;
  }
  if (!DZ.anim) return;
  await dzPersist();
  const r = await api.dup_frame(DZ.path);
  if (r && r.error) return sysMsg(" " + r.error);
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
  await openDesign(r.path);
  dzTimelineReveal();
  await dzTimelineRefresh();
  dzOnionUpdate();
}
/* papel cebolla estilo OpenToonz: cuadros fantasma con TINTE (rojos = los
   anteriores, verde = el siguiente), opacidad decreciente, dibujados ENCIMA
   (sin su fondo) para que se vean sobre cualquier lienzo. No editable. */
function dzOnionClear() {
  document.querySelectorAll("#dzCanvas svg g.dz-onion").forEach(n => n.remove());
}
/* Los SVG históricos de LOW guardan una capa blanca de página como un rect.
   Al teñir un fantasma esa página se convertía en una placa roja/verde. Se
   elimina solo de la COPIA usada por papel cebolla: el dibujo real no cambia. */
function dzOnionStripPage(root, viewBox) {
  if (!root) return;
  const vb = String(viewBox || "0 0 1080 1080").trim().split(/[ ,]+/).map(Number);
  const pageArea = Math.max(1, Math.abs((vb[2] || 1080) * (vb[3] || 1080)));
  root.querySelectorAll("rect").forEach((rect) => {
    const width = Math.abs(parseFloat(rect.getAttribute("width")) || 0);
    const height = Math.abs(parseFloat(rect.getAttribute("height")) || 0);
    const fill = String(rect.getAttribute("fill") || "").trim().toLowerCase().replace(/\s+/g, "");
    const stroke = String(rect.getAttribute("stroke") || "none").trim().toLowerCase();
    const white = fill === "white" || fill === "#fff" || fill === "#ffffff"
      || fill === "rgb(255,255,255)" || fill === "rgba(255,255,255,1)";
    const pageLike = width * height >= pageArea * .20;
    if (pageLike && white && (stroke === "" || stroke === "none" || stroke === "transparent")) rect.remove();
  });
}
function dzOnionGhost(svgText, tintId, rgb, opacity) {
  const tmp = document.createElement("div"); tmp.innerHTML = svgText;
  const psvg = tmp.querySelector("svg");
  if (!psvg) return null;
  // sacarle el fondo al fantasma: un rect que cubre ~todo el lienzo tapa el
  // cuadro actual — solo queremos las líneas/formas (como niveles de OpenToonz)
  dzOnionStripPage(psvg, psvg.getAttribute("viewBox"));
  const g = document.createElementNS(SVGNS, "g");
  g.setAttribute("class", "dz-onion");
  g.setAttribute("opacity", String(opacity));
  g.setAttribute("pointer-events", "none");
  // tinte duotono via filtro (vive DENTRO del grupo  se va con él al guardar)
  const f = document.createElementNS(SVGNS, "filter");
  f.setAttribute("id", tintId);
  f.innerHTML = `<feColorMatrix type="matrix" values="0.25 0.25 0.25 0 ${rgb[0]}  0.25 0.25 0.25 0 ${rgb[1]}  0.25 0.25 0.25 0 ${rgb[2]}  0 0 0 1 0"/>`;
  g.appendChild(f);
  const inner = document.createElementNS(SVGNS, "g");
  inner.setAttribute("filter", `url(#${tintId})`);
  [...psvg.children].forEach(n => inner.appendChild(n));
  g.appendChild(inner);
  return g;
}
/* configuración del papel cebolla (panel 🗂 flotante): cuadros antes/después,
   colores de tinte y opacidad — persistente entre sesiones */
function dzOnionCfg() {
  if (!DZ.onionCfg) {
    let saved = {};
    try { saved = JSON.parse(dzPrefsStorage().getItem("fidel.dzonion") || "{}"); } catch (e) { /* */ }
    DZ.onionCfg = { before: 2, after: 1, alpha: 38,
                    colorB: "#8c0000", colorA: "#00731a", ...saved };
  }
  return DZ.onionCfg;
}
function dzOnionCfgSave() {
  try { dzPrefsStorage().setItem("fidel.dzonion", JSON.stringify(DZ.onionCfg)); } catch (e) { /* */ }
}
function dzHexToRgbF(hex) {
  const n = parseInt((dzHex(hex) || "#888888").slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
let ONION_RUN = 0;   // token anti-carrera: navegar rápido no duplica fantasmas
async function dzOnionUpdate() {
  const run = ++ONION_RUN; if (DZ.doc) return dzOnionRender();   // con documento de escena manda SU papel cebolla: este camino viejo borraba TODOS los fantasmas (los del documento también) y sólo pintaba los suyos; al abrir una escena dejaba la mesa sin cebolla (LOW 3.3.0)
  dzOnionClear();
  if (!DZ.anim || !DZ.anim.onion) return;
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  const cfg = dzOnionCfg();
  const rgbB = dzHexToRgbF(cfg.colorB), rgbA = dzHexToRgbF(cfg.colorA);
  const base = (cfg.alpha || 38) / 100;
  const jobs = [];
  for (let k = 1; k <= (cfg.before || 0); k++)   // anteriores, cada vez más tenues
    if (DZ.anim.frames[DZ.anim.idx - k])
      jobs.push({ f: DZ.anim.frames[DZ.anim.idx - k], rgb: rgbB, op: base / k, id: "dzTintP" + k });
  for (let k = 1; k <= (cfg.after || 0); k++)    // siguientes
    if (DZ.anim.frames[DZ.anim.idx + k])
      jobs.push({ f: DZ.anim.frames[DZ.anim.idx + k], rgb: rgbA, op: base * 0.8 / k, id: "dzTintN" + k });
  for (const j of jobs) {
    const r = await api.image_data(j.f);
    if (run !== ONION_RUN) return;              // vino una pasada más nueva: abortar
    if (!r || !r.svg) continue;
    const g = dzOnionGhost(r.svg, j.id, j.rgb, j.op);
    if (g) svg.appendChild(g);                  // ENCIMA del cuadro actual
  }
}
