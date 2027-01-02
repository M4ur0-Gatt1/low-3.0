/* ══ HERRAMIENTAS DE EDICIÓN: nodos, reglas y guías, borrador, cuentagotas, balde y regla ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ nodos (A): editar los puntos de un trazado, como la flecha blanca
   de Illustrator. Normaliza el path a comandos ABSOLUTOS y muestra un
   tirador por ancla; arrastrar mueve el punto (las manijas C lo siguen). ══ */
function dzToScreen(x, y) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  const cv = $("#dzCanvas").getBoundingClientRect();
  const pt = svg.createSVGPoint(); pt.x = x; pt.y = y;
  const sp = pt.matrixTransform(svg.getScreenCTM());
  return { x: sp.x - cv.left, y: sp.y - cv.top };
}

/* ══ REGLAS + GUÍAS + CUADRÍCULA (2D) ═══════════════════════════════════════
   Reglas en los 4 bordes (Ctrl+R) en unidades del lienzo, guías arrastrables
   desde las reglas (como Photoshop) y cuadrícula de referencia. Todo es ayuda
   de vista: NO se guarda en el .svg. ══ */
function dzNiceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, raw))));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
function dzRulersToggle() {
  DZ.rulers = !DZ.rulers;
  $("#dzRulers").hidden = !DZ.rulers;
  $("#dzRulersBtn") && $("#dzRulersBtn").classList.toggle("active", DZ.rulers);
  if (DZ.rulers) dzRulersRender();
  dzSetStatus(DZ.rulers ? "Reglas activas — arrastrá desde una regla para crear una guía (Ctrl+R oculta)" : "");
}
function dzGridToggle() {
  DZ.grid = !DZ.grid;
  $("#dzGrid2d").hidden = !DZ.grid;
  $("#dzGridBtn") && $("#dzGridBtn").classList.toggle("active", DZ.grid);
  if (DZ.grid) dzRulersRender();
}
function dzGuidesToggle() {
  DZ.guidesOn = DZ.guidesOn === false ? true : (DZ.guidesOn === undefined ? true : !DZ.guidesOn);
  $("#dzGuides").hidden = !DZ.guidesOn;
  $("#dzGuidesBtn") && $("#dzGuidesBtn").classList.toggle("active", DZ.guidesOn);
}
function dzRulersRender() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  const cv = $("#dzCanvas").getBoundingClientRect();
  const o = dzToScreen(0, 0);
  const scale = Math.abs(dzToScreen(1, 0).x - o.x) || 1;   // px por unidad (rot=0)
  const step = dzNiceStep(64 / scale);
  if (DZ.rulers) {
    // eje X (arriba y abajo)
    const uL = dzToUser(cv.left, cv.top).x, uR = dzToUser(cv.right, cv.top).x;
    let a = Math.min(uL, uR), b = Math.max(uL, uR), hx = "";
    for (let t = Math.ceil(a / step) * step; t <= b; t += step) {
      const sx = dzToScreen(t, 0).x;
      hx += `<span class="dz-tk" style="left:${sx.toFixed(1)}px"><i>${Math.round(t)}</i></span>`;
      const sxm = dzToScreen(t + step / 2, 0).x;
      hx += `<span class="dz-tk mn" style="left:${sxm.toFixed(1)}px"></span>`;
    }
    $("#dzRlTop").innerHTML = hx; $("#dzRlBottom").innerHTML = hx;
    // eje Y (izquierda y derecha)
    const uT = dzToUser(cv.left, cv.top).y, uB = dzToUser(cv.left, cv.bottom).y;
    let c = Math.min(uT, uB), d = Math.max(uT, uB), hy = "";
    for (let t = Math.ceil(c / step) * step; t <= d; t += step) {
      const sy = dzToScreen(0, t).y;
      hy += `<span class="dz-tk v" style="top:${sy.toFixed(1)}px"><i>${Math.round(t)}</i></span>`;
      const sym = dzToScreen(0, t + step / 2).y;
      hy += `<span class="dz-tk v mn" style="top:${sym.toFixed(1)}px"></span>`;
    }
    $("#dzRlLeft").innerHTML = hy; $("#dzRlRight").innerHTML = hy;
  }
  if (DZ.grid) {
    const g = $("#dzGrid2d");
    const cell = step * scale;
    g.style.backgroundSize = `${cell}px ${cell}px, ${cell}px ${cell}px, ${cell * 5}px ${cell * 5}px, ${cell * 5}px ${cell * 5}px`;
    g.style.backgroundPosition = `${o.x}px ${o.y}px`;
  }
  dzGuidesRender();
}
function dzGuidesRender() {
  const box = $("#dzGuides");
  if (!box) return;
  const guides = DZ.guides || [];
  box.innerHTML = "";
  guides.forEach((g, i) => {
    const line = document.createElement("div");
    if (g.axis === "h") {
      const y = dzToScreen(0, g.u).y;
      line.className = "dz-guide h"; line.style.top = y.toFixed(1) + "px";
    } else {
      const x = dzToScreen(g.u, 0).x;
      line.className = "dz-guide v"; line.style.left = x.toFixed(1) + "px";
    }
    line.dataset.i = i;
    line.onpointerdown = (e) => dzGuideDrag(e, i);
    box.appendChild(line);
  });
}
/* arrastrar una guía existente; soltarla sobre una regla la elimina */
function dzGuideDrag(e, i) {
  e.preventDefault(); e.stopPropagation();
  const g = DZ.guides[i];
  const move = (ev) => {
    const p = dzToUser(ev.clientX, ev.clientY);
    g.u = g.axis === "h" ? p.y : p.x;
    dzGuidesRender();
  };
  const up = (ev) => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    const cv = $("#dzCanvas").getBoundingClientRect();
    const rx = ev.clientX - cv.left, ry = ev.clientY - cv.top;
    if (rx < 20 || ry < 20 || rx > cv.width - 20 || ry > cv.height - 20) {
      DZ.guides.splice(i, 1);   // soltada sobre una regla  borrar
    }
    dzGuidesRender();
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
}
/* crear una guía arrastrando desde una regla */
function dzRulerPull(e, axis) {
  e.preventDefault();
  if (DZ.guidesOn === false) dzGuidesToggle();
  DZ.guides = DZ.guides || [];
  const p0 = dzToUser(e.clientX, e.clientY);
  DZ.guides.push({ axis, u: axis === "h" ? p0.y : p0.x });
  const i = DZ.guides.length - 1;
  dzGuidesRender();
  dzGuideDrag(e, i);
}
/* parsea un atributo d a comandos absolutos: [{c:"M",n:[x,y]},{c:"C",n:[...]}] */

/* ══ borrador (E): arrastrá por encima y borra trazos/formas ENTEROS ══ */
function dzEraseStart(e) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  dzSnapshot();
  let erased = 0;
  const eraseAt = (x, y) => {
    const el = document.elementFromPoint(x, y);
    if (!el || !el.closest || el.closest("g.dz-onion")) return;
    if (el.closest("[data-locked]")) return;           // capa bloqueada 🔒
    const inSvg = el.closest("#dzCanvas svg");
    if (!inSvg || el === svg) return;
    const t = el.tagName.toLowerCase();
    if (!["path", "line", "circle", "rect", "ellipse", "polygon", "polyline", "text", "tspan", "image"].includes(t)) return;
    // los trazos de pincel viven en un <g data-low=brush>: borrar el grupo entero
    let target = el.closest('g[data-low="brush"]') || (t === "tspan" ? el.closest("text") : el);
    // no borrar el rect de fondo (cubre casi todo el lienzo)
    if (t === "rect") {
      const vb = (svg.getAttribute("viewBox") || "0 0 1080 1080").split(/\s+/).map(Number);
      const area = (+el.getAttribute("width") || 0) * (+el.getAttribute("height") || 0);
      if (area >= (vb[2] || 1) * (vb[3] || 1) * 0.9) return;
    }
    if (target === DZ.sel) dzDeselect();
    target.remove(); erased++;
  };
  eraseAt(e.clientX, e.clientY);
  const move = (ev) => eraseAt(ev.clientX, ev.clientY);
  const up = () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    if (erased) { dzMarkDirty(); dzBuildLayers(); dzSetStatus("◪ Borré " + erased + " elemento(s)"); }
    else if (DZ.undo && DZ.undo.length) DZ.undo.pop();   // no borró nada: snapshot de más
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
}

/* ══ cuentagotas (I) y balde (G) ══ */
function dzDropperPick(e) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  // elementsFromPoint permite saltar manijas, guías, el papel y los grupos
  // estructurales. elementFromPoint a secas solía devolver uno de esos y el
  // cuentagotas parecía decorativo aunque el evento sí llegaba.
  const el = document.elementsFromPoint(e.clientX, e.clientY).find(n =>
    n !== svg && svg.contains(n) && n.tagName &&
    !DZ_SKIP_TAGS.includes(n.tagName.toLowerCase()) &&
    !n.matches?.('[data-low-art],.dz-onion,.dz-penui,[data-dz3d]') &&
    !n.closest?.('.dz-onion,.dz-penui,[data-dz3d]') && !dzIsCanvasBackground(n));
  if (!el) return dzSetStatus("💧 No hay color muestreable en ese punto");
  const cs = getComputedStyle(el);
  // El estilo de la paleta puede haber cambiado desde que se escribió el SVG.
  const fill = dzHex(cs.fill || el.getAttribute("fill"));
  const cinta = el.getAttribute("data-low") === "brush" || el.hasAttribute("data-low-brush-color");
  // La cinta se dibuja con fill, pero su color también es la tinta del pincel.
  const stroke = dzHex(cs.stroke || el.getAttribute("stroke")) || (cinta ? fill : null);
  if (!fill && !stroke) return dzSetStatus("💧 Ese elemento no tiene relleno ni trazo visible");
  if (fill) DZ.fillColor = fill;
  if (stroke) { DZ.drawColor = stroke; LOW.colorElegido.poner("ink", stroke); }
  // Una línea no tiene relleno: su trazo también pasa a ser el color de
  // relleno activo para que el color copiado sirva inmediatamente en formas.
  if (!fill && stroke) DZ.fillColor = stroke;
  LOW.colorElegido.poner("paint", DZ.fillColor);
  const sw = parseFloat(el.getAttribute("stroke-width") || cs.strokeWidth);
  if (Number.isFinite(sw) && sw > 0) DZ.drawW = Math.max(1, Math.round(sw));
  const sync = (id, value) => { const i = $(id); if (i && value) i.value = value; };
  sync("#dzPFill", DZ.fillColor); sync("#dzPStroke", DZ.drawColor);
  sync("#toFill", DZ.fillColor); sync("#toColor", DZ.drawColor);
  if ($("#dzDrawW")) $("#dzDrawW").value = DZ.drawW;
  if ($("#toW")) $("#toW").value = DZ.drawW;
  dzPaletteRemember(fill || stroke);
  dzSetStatus("💧 Color copiado: " + (fill || stroke) + (stroke && fill ? " · contorno " + stroke : ""));
}

function dzPaletteRemember(color) {
  if (!color) return;
  const palette = dzPaletteLoad().filter(c => String(c).toLowerCase() !== color.toLowerCase());
  palette.unshift(color); dzPaletteSave(palette); dzPaletteRender();
}
/* ══ Balde (G): COLOR POR ZONA, no por coordenada =========================
   La geometría vive en Color Art, el contorno en Line Art y cada zona recibe
   una identidad estable. Al propagar, LOW compara forma+tamaño+trayectoria; si
   hay dos regiones posibles no adivina: omite ese dibujo y lo informa. */
function dzColoringPrefs() {
  if (!DZ.coloringPrefs) {
    let saved = {};
    try { saved = JSON.parse(dzPrefsStorage().getItem("low.coloring.v1") || "{}"); } catch (_) { /* */ }
    DZ.coloringPrefs = LOW.animation.coloring.normalizeSettings(saved);
  }
  return DZ.coloringPrefs;
}
function dzColoringPrefsSet(key, value) {
  DZ.coloringPrefs = LOW.animation.coloring.normalizeSettings({ ...dzColoringPrefs(), [key]: value });
  try { dzPrefsStorage().setItem("low.coloring.v1", JSON.stringify(DZ.coloringPrefs)); } catch (_) { /* */ }
  return DZ.coloringPrefs;
}
function dzFillZoneAtPoint(e, svg) {
  const stack = document.elementsFromPoint(e.clientX, e.clientY);
  for (const node of stack) {
    if (!svg.contains(node) || !node.matches) continue;
    const fill = node.matches('[data-low-zone],[data-low="fill"]') ? node :
      node.closest('[data-low-zone],[data-low="fill"]');
    if (fill && svg.contains(fill) && !fill.closest(".dz-onion,.dz-penui")) return fill;
  }
  return null;
}
function dzFillFindZone(root, zoneId) {
  if (!zoneId) return null;
  return [...root.querySelectorAll("[data-low-zone]")].find((n) => n.getAttribute("data-low-zone") === zoneId) || null;
}
function dzFillRemoveZone(root, zoneId) {
  let count = 0;
  [...root.querySelectorAll("[data-low-zone]")].forEach((n) => {
    if (n.getAttribute("data-low-zone") === zoneId) { n.remove(); count++; }
  });
  return count;
}
function dzFillRoot(content, vb) {
  const root = document.createElementNS(SVGNS, "svg");
  root.setAttribute("xmlns", SVGNS); root.setAttribute("viewBox", vb.join(" "));
  root.setAttribute("width", vb[2]); root.setAttribute("height", vb[3]);
  root.innerHTML = content || "";
  return root;
}
function dzFillRegionSet(imgData, w, h, gap) {
  const px = imgData.data, total = w * h, raw = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4, alpha = px[p + 3], lum = .2126 * px[p] + .7152 * px[p + 1] + .0722 * px[p + 2];
    if (alpha > 10 && lum < 245) raw[i] = 1;
  }
  let blocked = raw;
  const radius = Math.ceil(Math.max(0, Math.min(10 * w / 720, gap || 0)) / 2);
  if (radius) {
    blocked = new Uint8Array(raw);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (raw[y * w + x]) {
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h) blocked[yy * w + xx] = 1;
      }
    }
  }
  const labels = new Int32Array(total), queue = new Int32Array(total), all = [];
  for (let i = 0; i < total; i++) if (blocked[i]) labels[i] = -1;
  let next = 0;
  for (let seed = 0; seed < total; seed++) {
    if (labels[seed]) continue;
    const label = ++next; let head = 0, tail = 0, count = 0, sx = 0, sy = 0;
    let minX = w, minY = h, maxX = -1, maxY = -1, edge = false;
    labels[seed] = label; queue[tail++] = seed;
    while (head < tail) {
      const at = queue[head++], x = at % w, y = (at / w) | 0;
      count++; sx += x; sy += y; edge = edge || x === 0 || y === 0 || x === w - 1 || y === h - 1;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      const push = (n) => { if (!labels[n]) { labels[n] = label; queue[tail++] = n; } };
      if (x > 0) push(at - 1); if (x + 1 < w) push(at + 1);
      if (y > 0) push(at - w); if (y + 1 < h) push(at + w);
    }
    all.push({ label, count, sx, sy, minX, minY, maxX, maxY, edge });
  }
  const grid = dzColoringPrefs().grid, candidates = all.filter((r) => !r.edge && r.count > 12 && r.count < total * .9);
  const byLabel = new Map(candidates.map((r) => [r.label, r]));
  for (const r of candidates) r.signature = new Array(grid * grid).fill(0);
  for (let i = 0; i < total; i++) {
    const r = byLabel.get(labels[i]); if (!r) continue;
    const x = i % w, y = (i / w) | 0, bw = r.maxX - r.minX + 1, bh = r.maxY - r.minY + 1;
    const gx = Math.min(grid - 1, Math.floor((x - r.minX) / bw * grid));
    const gy = Math.min(grid - 1, Math.floor((y - r.minY) / bh * grid));
    r.signature[gy * grid + gx]++;
  }
  for (const r of candidates) {
    const bw = r.maxX - r.minX + 1, bh = r.maxY - r.minY + 1;
    for (let gy = 0; gy < grid; gy++) for (let gx = 0; gx < grid; gx++) {
      const x0 = Math.floor(gx * bw / grid), x1 = Math.floor((gx + 1) * bw / grid);
      const y0 = Math.floor(gy * bh / grid), y1 = Math.floor((gy + 1) * bh / grid);
      r.signature[gy * grid + gx] /= Math.max(1, (x1 - x0) * (y1 - y0));
    }
    Object.assign(r, {
      area: r.count / total,
      centroid: { x: (r.sx / r.count + .5) / w, y: (r.sy / r.count + .5) / h },
      bbox: { x: r.minX / w, y: r.minY / h, w: bw / w, h: bh / h },
      aspect: bw / bh,
    });
  }
  return { labels, regions: candidates, components: all.map((r) => ({
    label: r.label, count: r.count, edge: r.edge,
    bbox: { x: r.minX, y: r.minY, w: r.maxX - r.minX + 1, h: r.maxY - r.minY + 1 }
  })) };
}
function dzFillNearestRegion(labels, regions, w, h, x, y) {
  const allowed = new Set(regions.map((r) => r.label));
  for (let radius = 0; radius <= Math.max(5, Math.round(w / 144)); radius++) for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const label = labels[yy * w + xx];
      if (allowed.has(label)) return regions.find((r) => r.label === label) || null;
    }
  return null;
}
async function dzFillAnalyze(root, vb, point, gap) {
  const clean = dzFillPrepareSvg(root, vb), durl = await dzRasterize(clean.outerHTML, dzFillResolucion(vb));   // ~1 px por unidad (era 720: las zonas chicas desaparecían)
  const img = new Image();
  await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = durl; });
  const canvas = document.createElement("canvas"); canvas.width = img.width; canvas.height = img.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true }); ctx.drawImage(img, 0, 0);
  const set = dzFillRegionSet(ctx.getImageData(0, 0, img.width, img.height), img.width, img.height, (gap || 0) * img.width / 720);   // «Hueco» en la misma distancia del dibujo que a 720
  let region = null;
  if (point) {
    const x = Math.max(0, Math.min(img.width - 1, Math.round((point.x - vb[0]) / vb[2] * (img.width - 1))));
    const y = Math.max(0, Math.min(img.height - 1, Math.round((point.y - vb[1]) / vb[3] * (img.height - 1))));
    region = dzFillNearestRegion(set.labels, set.regions, img.width, img.height, x, y);
  }
  return { ...set, width: img.width, height: img.height, region, gapPx: Math.ceil(Math.min(10, gap || 0) * img.width / 720 / 2) };
}
function dzFillMask(analysis, region) {
  const mask = new Uint8Array(analysis.labels.length), label = region && region.label;
  for (let i = 0; i < mask.length; i++) if (analysis.labels[i] === label) mask[i] = 1;
  return mask;
}
function dzFillStyleIndex(color) {
  if (!DZ.doc || !DZ.doc.palette) return null;
  const pal = DZ.doc.palette;
  let style = pal.byColor(color);
  if (!style) style = DZ.doc.addStyle(color, `Relleno ${pal.nextIndex()}`);
  return style && style.index;
}
function dzFillPut(root, analysis, region, vb, zoneId, color, styleIndex, mode) {
  const exact = dzFillFindZone(root, zoneId);
  if (mode === "unpainted" && exact) return false;
  const arts = dzArtEnsure(root);
  if (exact) {
    exact.setAttribute("fill", color);
    if (styleIndex) exact.setAttribute(LOW.animation.palette.ATTR.paint, String(styleIndex));
    exact.setAttribute("data-low", "fill"); arts.colour.appendChild(exact);
    return true;
  }
  const d = dzFillPathData(analysis, region, vb); if (!d) return false;
  const path = document.createElementNS(SVGNS, "path");
  path.setAttribute("d", d); path.setAttribute("fill", color); path.setAttribute("fill-rule", "evenodd");
  path.setAttribute("data-low", "fill"); path.setAttribute("data-low-zone", zoneId);
  if (styleIndex) path.setAttribute(LOW.animation.palette.ATTR.paint, String(styleIndex));
  arts.colour.appendChild(path);
  return true;
}
function dzColoringReportShow() {
  const report = DZ.lastColorReport; if (!report) return;
  const rows = (report.skipped || []).map((item) => `<li><button class="ghost colour-report-frame" data-frame="${item.frame || ""}">Cuadro ${item.frame || "—"} · dibujo ${item.number}</button> <span>${item.reason === "ambiguous" ? "zona ambigua" : item.reason === "low-confidence" ? "coincidencia débil" : "sin zona compatible"}</span></li>`).join("");
  openModal(`<h2>Informe de coloreo</h2><p>${report.changed} dibujo(s) actualizados. ${report.skipped.length} omitidos para evitar errores.</p>${rows ? `<ul>${rows}</ul>` : "<p>No hubo cuadros dudosos.</p>"}<div class="m-actions"><button class="primary" id="colourReportOk">Cerrar</button></div>`);
  $("#colourReportOk").onclick = closeModal;
  document.querySelectorAll(".colour-report-frame[data-frame]").forEach((button) => {
    button.onclick = () => {
      const frame = Number(button.dataset.frame); closeModal();
      if (frame > 0 && DZ.doc) dzDocGoTo(frame);
    };
  });
}
async function dzBucketApply(e) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg || DZ.coloringBusy) return;
  const coloring = LOW.animation.coloring, prefs = dzColoringPrefs(), vb = dzVB();
  const p = dzToUser(e.clientX, e.clientY);
  const existing = dzFillZoneAtPoint(e, svg);
  if (prefs.mode === "unpainted" && existing) return dzSetStatus("🪣 La zona ya tiene color · usá Pintar o Recolorear");
  if ((prefs.mode === "repaint" || prefs.mode === "unpaint") && !existing)
    return dzSetStatus("🪣 No hay un relleno en ese punto");
  const beforeCanvas = dzCanvasInner();
  let applied = false;
  DZ.coloringBusy = true;
  try {
    if (DZ.doc) { clearTimeout(DZ_DOC_TIMER); dzDocCommit(); }
    else dzSnapshot();
    const zoneId = existing?.getAttribute("data-low-zone") || coloring.zoneId();
    const targets = DZ.doc ? coloring.scopeTargets(DZ.doc, prefs.scope) : [];
    const currentNumber = DZ.doc?.drawing?.number;
    const changes = [], skipped = [];
    if (prefs.mode === "unpaint") {
      if (existing && !existing.getAttribute("data-low-zone")) existing.remove();
      else dzFillRemoveZone(svg, zoneId);
      if (DZ.doc?.drawing) changes.push({ levelId: DZ.doc.level.id, number: currentNumber, content: dzCanvasInner() });
      for (const item of targets) {
        if (item.number === currentNumber) continue;
        const root = dzFillRoot(item.drawing.content, vb);
        if (dzFillRemoveZone(root, zoneId)) changes.push({ levelId: item.levelId, number: item.number, content: root.innerHTML });
      }
      const changed = DZ.doc ? DZ.doc.applyDrawingContents(changes, "Borrar color de zona") : 1;
      applied = true;
      if (!DZ.doc) dzMarkDirty(); else DZ.dirty = true;
      DZ.lastColorReport = { changed, skipped: [] }; dzBuildLayers();
      return dzSetStatus(`🪣 Color eliminado en ${changed || 1} dibujo(s)`);
    }
    dzSetStatus("🪣 Analizando la zona y su movimiento…");
    const source = await dzFillAnalyze(svg, vb, p, prefs.gap);
    DZ.lastColorDebug = { point: { x: p.x, y: p.y }, width: source.width, height: source.height,
      candidates: source.regions.length, picked: source.region ? source.region.bbox : null };
    if (!source.region) return dzSetStatus("🪣 La zona no está cerrada · aumentá Cerrar hueco o corregí el contorno");
    const color = e.shiftKey ? (DZ.drawColor || "#1a1a1a") : (DZ.fillColor || "#F0450E");
    const styleIndex = dzFillStyleIndex(color);
    if (existing && !existing.getAttribute("data-low-zone")) existing.setAttribute("data-low-zone", zoneId);
    dzFillPut(svg, source, source.region, vb, zoneId, color, styleIndex, prefs.mode);
    if (DZ.doc?.drawing) changes.push({ levelId: DZ.doc.level.id, number: currentNumber, content: dzCanvasInner() });
    const sourceIndex = targets.findIndex((item) => item.number === currentNumber);
    const sequences = sourceIndex < 0 ? [targets] :
      [targets.slice(sourceIndex + 1), targets.slice(0, sourceIndex).reverse()];
    const totalTargets = sequences.reduce((sum, list) => sum + list.length, 0);
    let propagated = 0, visited = 0;
    // Se sigue hacia adelante y hacia atrás por separado. Mezclar ambos lados
    // en una sola caminata hacía que una pose anterior contaminara la
    // predicción de la pose siguiente.
    for (const sequence of sequences) {
      let reference = source.region, velocity = { x: 0, y: 0 };
      for (const item of sequence) {
        visited++;
        const root = dzFillRoot(item.drawing.content, vb), exact = dzFillFindZone(root, zoneId);
        dzSetStatus(`🪣 Siguiendo zona ${visited}/${totalTargets} · dibujo ${item.number}`);
        if (exact) {
          if (prefs.mode !== "unpainted") {
            dzFillPut(root, null, null, vb, zoneId, color, styleIndex, prefs.mode);
            changes.push({ levelId: item.levelId, number: item.number, content: root.innerHTML }); propagated++;
          }
          continue;
        }
        let analysis;
        try { analysis = await dzFillAnalyze(root, vb, null, prefs.gap); }
        catch (_) { skipped.push({ number: item.number, frame: item.frame, reason: "raster-error" }); continue; }
        const predicted = { x: reference.centroid.x + velocity.x, y: reference.centroid.y + velocity.y };
        const match = coloring.matchRegion(reference, analysis.regions, { ...prefs, predicted });
        if (!match.accepted) { skipped.push({ number: item.number, frame: item.frame, reason: match.reason, confidence: match.confidence }); continue; }
        const previous = reference.centroid;
        if (dzFillPut(root, analysis, match.candidate, vb, zoneId, color, styleIndex, prefs.mode)) {
          changes.push({ levelId: item.levelId, number: item.number, content: root.innerHTML }); propagated++;
        }
        reference = match.candidate;
        velocity = { x: reference.centroid.x - previous.x, y: reference.centroid.y - previous.y };
      }
    }
    const changed = DZ.doc ? DZ.doc.applyDrawingContents(changes, "Colorear zona en varios dibujos") : 1;
    applied = true;
    if (!DZ.doc) dzMarkDirty(); else DZ.dirty = true;
    DZ.lastColorReport = { changed, propagated, skipped, zoneId };
    dzPalCssRender(); dzBuildLayers();
    dzSetStatus(`🪣 ${changed || 1} dibujo(s) coloreados${skipped.length ? ` · ${skipped.length} omitidos por seguridad (Informe)` : " · sin conflictos"}`);
    dzToolOptsRender();
  } catch (err) {
    console.error("LOW coloring", err);
    if (!applied) dzCanvasSet(beforeCanvas);
    dzSetStatus("🪣 No se pudo completar el coloreo · no se modificaron los otros dibujos");
  } finally { DZ.coloringBusy = false; }
}
/* traza los bordes de la máscara en lazos cerrados (borde exterior + huecos) */
function dzTraceMaskJS(mask, w, h) {
  const get = (x, y) => (x >= 0 && y >= 0 && x < w && y < h) ? mask[y * w + x] : 0;
  const adj = new Map();
  const add = (a, b) => {
    let l = adj.get(a); if (!l) { l = []; adj.set(a, l); } l.push(b);
    let m = adj.get(b); if (!m) { m = []; adj.set(b, m); } m.push(a);
  };
  const K = (x, y) => x * (h + 2) + y;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!mask[y * w + x]) continue;
    if (!get(x, y - 1)) add(K(x, y), K(x + 1, y));
    if (!get(x, y + 1)) add(K(x, y + 1), K(x + 1, y + 1));
    if (!get(x - 1, y)) add(K(x, y), K(x, y + 1));
    if (!get(x + 1, y)) add(K(x + 1, y), K(x + 1, y + 1));
  }
  const px = k => Math.floor(k / (h + 2)), py = k => k % (h + 2);
  const used = new Set();
  const ek = (a, b) => a < b ? a + "_" + b : b + "_" + a;
  const loops = [];
  for (const start of adj.keys()) {
    for (const first of adj.get(start)) {
      if (used.has(ek(start, first))) continue;
      used.add(ek(start, first));
      const loop = [start, first]; let prev = start, cur = first, guard = 0;
      while (cur !== start && guard++ < 200000) {
        const nbrs = adj.get(cur) || [];
        let nb = null;
        for (const cd of nbrs) if (cd !== prev && !used.has(ek(cur, cd))) { nb = cd; break; }
        if (nb === null) for (const cd of nbrs) if (!used.has(ek(cur, cd))) { nb = cd; break; }
        if (nb === null) break;
        used.add(ek(cur, nb)); loop.push(nb); prev = cur; cur = nb;
      }
      if (loop.length >= 8) loops.push(loop.map(k => [px(k), py(k)]));
    }
  }
  return loops;
}

/* ══ Regla / Hilo tensado (R): herramienta de línea recta interactiva.
   Clic = punto A  banda elástica hasta el cursor.
   Shift = snapping a 15° (múltiplos de 15°).
   Clic en punto B = crea la línea y reinicia desde B (trazado continuo).
   Escape = cancela la línea en curso.
   Clic derecho = fija un PUNTO DE FUGA (). Si hay al menos uno, al hacer
   clic en A la línea se tensa automáticamente hacia el punto de fuga más
   cercano (como el hilo de OpenToonz). Doble clic en punto de fuga lo borra. ══ */
function dzRulerDown(e) {
  const p = dzToUser(e.clientX, e.clientY);

  // Clic derecho  punto de fuga
  if (e.button === 2) {
    e.preventDefault();
    if (!RULER) RULER = { a: null, el: null, vp: [] };
    // ¿doble clic sobre punto de fuga existente?  borrarlo
    const R = 12 / (DZ.zoom || 1); if (window.dzPerspectivaQuitarVP?.(p, R)) return;   // radio en unidades de usuario; los de la escena viven en drawing/perspectiva.js
    for (let i = RULER.vp.length - 1; i >= 0; i--) {
      const v = RULER.vp[i];
      if (Math.hypot(p.x - v.x, p.y - v.y) < R) {
        RULER.vp.splice(i, 1);
        dzRulerRenderVP();
        if (RULER.vp.length === 0 && !RULER.a) { dzRulerClear(); }
        return;
      }
    }
    if (!window.dzPerspectivaAgregarVP?.(p)) RULER.vp.push({ x: p.x, y: p.y });   // con un .low el punto va a la ESCENA y se guarda
    dzRulerRenderVP();
    return;
  }

  // Clic izquierdo normal
  if (!RULER || !RULER.a) {
    // Primer punto
    if (!RULER) RULER = { a: null, el: null, vp: [] };
    RULER.a = p;
    // preview elástico
    const svg = $("#dzCanvas").querySelector(":scope > svg");
    if (svg && !RULER.el) {
      RULER.el = document.createElementNS(SVGNS, "line");
      RULER.el.setAttribute("stroke", DZ.drawColor || "#F0450E");
      RULER.el.setAttribute("stroke-width", DZ.drawW || 4);
      RULER.el.setAttribute("stroke-linecap", "round");
      RULER.el.setAttribute("stroke-dasharray", "6 4");
      RULER.el.setAttribute("opacity", "0.7");
      RULER.el.setAttribute("data-low", "ruler-guide"); RULER.el.setAttribute("class", "dz-penui");   // guía de pantalla: sin esto el plano Línea la adoptaba y la banda punteada quedaba GUARDADA en el dibujo
      svg.appendChild(RULER.el);
    }
    dzRulerUpdateElastic(p);
  } else {
    // Segundo punto  crear línea definitiva
    dzSnapshot();
    let bp = p;
    // snapping a punto de fuga si hay
    if ((RULER.vp.length > 0 || window.dzPerspectivaVPs?.().length) && !e.shiftKey) {
      bp = dzRulerSnapVP(p);
    }
    // snapping a 15° si Shift
    if (e.shiftKey) {
      bp = dzRulerSnapAngle(RULER.a, p);
    }
    const svg = $("#dzCanvas").querySelector(":scope > svg");
    if (svg) {
      const ln = document.createElementNS(SVGNS, "line");
      ln.setAttribute("x1", RULER.a.x); ln.setAttribute("y1", RULER.a.y);
      ln.setAttribute("x2", bp.x); ln.setAttribute("y2", bp.y);
      ln.setAttribute("stroke", DZ.drawColor || "#F0450E");
      ln.setAttribute("stroke-width", DZ.drawW || 4);
      ln.setAttribute("stroke-linecap", "round");
      dzArtAppend(svg, ln, "line"); if (typeof dzStyleTag === "function") dzStyleTag(ln, "ink");   // en un .low va al plano Línea y con su estilo: suelta en el svg se perdía al guardar
      dzMirrorClone(ln);
    }
    dzMarkDirty(); dzBuildLayers();
    // continuar desde B (trazado continuo como la pluma de OpenToonz)
    RULER.a = bp;
    dzRulerUpdateElastic(bp);
  }
}

function dzRulerMove(e) {
  const p = dzToUser(e.clientX, e.clientY);
  if (!RULER || !RULER.a) return;
  let bp = p;
  if ((RULER.vp.length > 0 || window.dzPerspectivaVPs?.().length) && !e.shiftKey) {
    bp = dzRulerSnapVP(p);
  }
  if (e.shiftKey) {
    bp = dzRulerSnapAngle(RULER.a, p);
  }
  dzRulerUpdateElastic(bp);
}

function dzRulerUpdateElastic(p) {
  if (!RULER || !RULER.el || !RULER.a) return;
  RULER.el.setAttribute("x1", RULER.a.x);
  RULER.el.setAttribute("y1", RULER.a.y);
  RULER.el.setAttribute("x2", p.x);
  RULER.el.setAttribute("y2", p.y);
}

function dzRulerSnapAngle(a, p) {
  const dx = p.x - a.x, dy = p.y - a.y;
  const ang = Math.atan2(dy, dx);
  const snap = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12); // 15° = π/12
  const dist = Math.hypot(dx, dy);
  return { x: a.x + dist * Math.cos(snap), y: a.y + dist * Math.sin(snap) };
}

function dzRulerSnapVP(p) {
  // la línea va HACIA el punto de fuga más alineado, no termina en él: se proyecta el cursor
  // sobre la recta A→punto (antes devolvía el punto mismo y toda línea acababa en el horizonte)
  const vps = (RULER ? RULER.vp : []).concat(window.dzPerspectivaVPs ? dzPerspectivaVPs() : []);
  if (!RULER || !RULER.a || !vps.length) return p;
  const a = RULER.a, dx = p.x - a.x, dy = p.y - a.y, L = Math.hypot(dx, dy) || 1; let best = null, bestC = -1;
  for (const v of vps) { const ux = v.x - a.x, uy = v.y - a.y, n = Math.hypot(ux, uy); if (n < 1e-6) continue;
    const c = Math.abs(dx * ux + dy * uy) / (L * n); if (c > bestC) { bestC = c; best = { ux: ux / n, uy: uy / n }; } }
  if (!best) return p; const t = dx * best.ux + dy * best.uy; return { x: a.x + t * best.ux, y: a.y + t * best.uy };
}

/* dibuja los puntos de fuga como círculos semitransparentes */
function dzRulerRenderVP() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  // limpiar capa de guías de VP
  let g = svg.querySelector("g.dz-vp-guides");
  if (g) g.remove();
  if (!RULER || !RULER.vp.length) return;
  g = document.createElementNS(SVGNS, "g");
  g.setAttribute("class", "dz-vp-guides dz-penui");   // guía de pantalla: sin dz-penui dzCanvasInner la GUARDABA en el dibujo del .low
  g.setAttribute("data-low", "vp-guide");
  const R = 7 / (DZ.zoom || 1);
  RULER.vp.forEach(vp => {
    const c = document.createElementNS(SVGNS, "circle");
    c.setAttribute("cx", vp.x); c.setAttribute("cy", vp.y);
    c.setAttribute("r", R);
    c.setAttribute("fill", "none");
    c.setAttribute("stroke", "#FF6B6B");
    c.setAttribute("stroke-width", 2 / (DZ.zoom || 1));
    c.setAttribute("stroke-dasharray", "3 2");
    g.appendChild(c);
    // cruz
    const cr = R * 1.8;
    const l1 = document.createElementNS(SVGNS, "line");
    l1.setAttribute("x1", vp.x - cr); l1.setAttribute("y1", vp.y);
    l1.setAttribute("x2", vp.x + cr); l1.setAttribute("y2", vp.y);
    l1.setAttribute("stroke", "#FF6B6B");
    l1.setAttribute("stroke-width", 1.2 / (DZ.zoom || 1));
    l1.setAttribute("opacity", "0.6");
    g.appendChild(l1);
    const l2 = document.createElementNS(SVGNS, "line");
    l2.setAttribute("x1", vp.x); l2.setAttribute("y1", vp.y - cr);
    l2.setAttribute("x2", vp.x); l2.setAttribute("y2", vp.y + cr);
    l2.setAttribute("stroke", "#FF6B6B");
    l2.setAttribute("stroke-width", 1.2 / (DZ.zoom || 1));
    l2.setAttribute("opacity", "0.6");
    g.appendChild(l2);
  });
  svg.appendChild(g);
}

function dzRulerClear() {
  if (RULER && RULER.el) { RULER.el.remove(); }
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (svg) { const g = svg.querySelector("g.dz-vp-guides"); if (g) g.remove(); }
  RULER = null;
}
