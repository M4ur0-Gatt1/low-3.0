/* ══ PANEL DE CAPAS: lista de elementos, reordenar (z), mostrar/ocultar ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

const DZ_SKIP_TAGS = ["defs", "title", "desc", "style", "metadata", "lineargradient",
                      "radialgradient", "filter", "clippath", "mask", "symbol"];
function dzLayerLabel(el) {
  if (el.getAttribute("data-low-art") === "line") return "Línea";
  if (el.getAttribute("data-low-art") === "colour") return "Color";
  const t = el.tagName.toLowerCase();
  if (t === "text" || t === "tspan") return "T «" + (el.textContent || "").trim().slice(0, 16) + "»";
  if (el.id) return t + " #" + el.id;
  const f = el.getAttribute("fill");
  return t + (f && f !== "none" ? " · " + f : "");
}
/* Panel de capas por COLUMNAS estilo Toon Boom: visibilidad · candado ·
   color · nombre (con jerarquía padre/hijo) · opacidad · profundidad Z.
   La profundidad Z es la superposición del multiplano (parallax/diorama). */
function dzBuildLayers() {
  const box = $("#dzLayers");
  if (!box) return;
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) { box.innerHTML = ""; return; }
  // Todo objeto pertenece a una capa real. Los SVG anteriores que todavía
  // tenían formas sueltas se organizan bajo Línea/Color al abrir el panel.
  if (!svg.querySelector(':scope > g[data-low-art]')) {
    const organized = dzArtEnsure(svg);
    if (organized?.changed) dzMarkDirty();
  }
  const kids = [...svg.children].filter(n => !DZ_SKIP_TAGS.includes(n.tagName.toLowerCase())
    && !(n.classList && (n.classList.contains("dz-onion") || n.classList.contains("dz-penui"))));
  if (!kids.length) { box.innerHTML = ""; return; }
  box.innerHTML =
    '<div class="dz-layers-h" title="Arrastrá para reordenar · Alt+soltar para agrupar · doble clic para renombrar">CAPAS <span class="dz-layers-count">' + kids.length + '</span></div>' +
    '<div class="dz-lay-head"><span title="Visible"></span><span title="Bloquear">🔒</span>' +
    '<span></span><span class="dz-lh-name">Nombre</span>' +
    '<span class="dz-lh-op" title="Opacidad %">OP</span>' +
    '<span class="dz-lh-z" title="Profundidad Z (superposición/multiplano)">Z</span></div>';
  // en DOM el último dibuja arriba  mostramos al frente primero (como Illustrator)
  // La jerarquía baja hasta el fondo: antes se mostraba UN solo nivel, asi que
  // un grupo dentro de un grupo desaparecia de la lista y no habia forma de
  // llegar a lo que tenia adentro.
  const MAX_HONDO = 8;   // tope de cortesia: una anidacion mas honda no se lee
  const bajar = (nodos, nivel) => {
    [...nodos].reverse().forEach(el => {
      box.appendChild(dzLayerRow(el, nivel));
      if (el.tagName.toLowerCase() !== "g") return;
      if (el.hasAttribute("data-collapsed")) return;     // plegado: no se abre
      if (nivel >= MAX_HONDO) return;
      const sub = [...el.children].filter(n => !DZ_SKIP_TAGS.includes(n.tagName.toLowerCase()));
      if (sub.length) bajar(sub, nivel + 1);
    });
  };
  bajar(kids, 0);
  dzZPanelRender();   // el diorama refleja los cambios de capas al instante
}

function dzLayerRow(el, depth) {
  // Un grupo es carpeta a CUALQUIER profundidad: antes solo contaba en el
  // primer nivel, y los grupos anidados no tenian con que plegarse.
  const isGroup = el.tagName.toLowerCase() === "g"
    && [...el.children].some(n => !DZ_SKIP_TAGS.includes(n.tagName.toLowerCase()));
  const row = document.createElement("div");
  row.className = "dz-lay-row" + (el === DZ.sel ? " sel" : "") +
    (el === DZ.activeLayer ? " active-layer" : "") + (depth ? " child" : "") +
    (el.hasAttribute("data-low-art") ? " art-root" : "");
  row.dataset.nivel = String(depth);   // la sangria dice de quien cuelga
  row.draggable = true;   // reordenar y emparentar valen a cualquier profundidad
  //  visibilidad
  const hidden = el.getAttribute("display") === "none";
  const eye = document.createElement("span");
  eye.className = "dz-eye dz-ojo"; eye.innerHTML = '<svg class="ico" aria-hidden="true"><use href="#' + (hidden ? "i-eye-off" : "i-eye") + '"/></svg>';   // antes, visible = span VACÍO de 18×0 px: no se veía ni se podía tocar
  eye.title = hidden ? "Mostrar" : "Ocultar";
  if (!hidden) eye.style.opacity = ".55";
  eye.onclick = (e) => { e.stopPropagation(); dzSnapshot();
    hidden ? el.removeAttribute("display") : el.setAttribute("display", "none");
    dzMarkDirty(); dzBuildLayers(); };
  // 🔒 candado
  const locked = el.hasAttribute("data-locked");
  const lock = document.createElement("span");
  lock.className = "dz-eye"; lock.textContent = locked ? "🔒" : "🔓";
  lock.title = locked ? "Desbloquear" : "Bloquear";
  lock.style.opacity = locked ? "1" : "0.4";
  lock.onclick = (e) => { e.stopPropagation(); dzSnapshot();
    if (locked) el.removeAttribute("data-locked"); else el.setAttribute("data-locked", "1");
    if (!locked && el === DZ.sel) dzDeselect();
    dzMarkDirty(); dzBuildLayers(); };
  // ▦ color / disclosure de grupo
  const chip = document.createElement("span");
  if (isGroup) {
    const plegado = el.hasAttribute("data-collapsed");
    chip.className = "dz-lay-disc" + (plegado ? " plegado" : "");
    // el triangulo estaba VACIO: la carpeta se podia plegar pero no habia nada
    // que tocar, asi que en la practica no se podian esconder los subelementos
    chip.textContent = plegado ? "\u25b8" : "\u25be";
    const cuantos = [...el.children].filter(n => !DZ_SKIP_TAGS.includes(n.tagName.toLowerCase())).length;
    chip.title = (plegado ? "Desplegar" : "Plegar") + " la carpeta (" + cuantos +
      (cuantos === 1 ? " elemento)" : " elementos)");
    chip.onclick = (e) => { e.stopPropagation();
      if (plegado) el.removeAttribute("data-collapsed");
      else el.setAttribute("data-collapsed", "1");
      dzBuildLayers(); };
  } else {
    chip.className = "dz-chipcolor";
    const f = el.getAttribute("fill"), st = el.getAttribute("stroke");
    chip.style.background = (f && f !== "none" ? f : st && st !== "none" ? st : "transparent");
  }
  // nombre (indentado si es hijo)
  const lbl = document.createElement("span");
  lbl.className = "dz-layer-t";
  lbl.style.paddingLeft = (depth * 12) + "px";
  lbl.textContent = el.hasAttribute("data-low-art") ? dzLayerLabel(el) : (el.id ? el.id : dzLayerLabel(el));
  lbl.ondblclick = async (e) => {
    e.stopPropagation();
    const name = await dzPromptModal("Nombre de la capa", "para vos y para el rig", el.id || "");
    if (name === null) return;
    dzSnapshot();
    const clean = name.trim().replace(/[^\w\-áéíóúñÁÉÍÓÚÑ]/g, "_");
    if (clean) el.id = clean; else el.removeAttribute("id");
    dzMarkDirty(); dzBuildLayers();
  };
  // opacidad (columna Toon Boom)
  const op = document.createElement("input");
  op.className = "dz-lay-op"; op.type = "number"; op.min = 0; op.max = 100;
  const curOp = el.getAttribute("opacity");
  op.value = curOp == null ? 100 : Math.round(parseFloat(curOp) * 100);
  op.title = "Opacidad %";
  op.onclick = (e) => e.stopPropagation();
  op.onchange = (e) => { dzSnapshot();
    const v = Math.max(0, Math.min(100, +e.target.value || 0));
    if (v >= 100) el.removeAttribute("opacity"); else el.setAttribute("opacity", (v / 100).toFixed(2));
    dzMarkDirty(); };
  // profundidad Z (superposición / multiplano)
  const z = document.createElement("input");
  z.className = "dz-lay-z"; z.type = "number"; z.step = 10;
  z.value = parseFloat(el.getAttribute("data-z")) || 0;
  z.title = "Profundidad Z: negativo = cerca de cámara, 0 = plano de acción, positivo = fondo";
  z.onclick = (e) => e.stopPropagation();
  z.onchange = (e) => { dzSnapshot();
    const v = Math.max(-60, Math.min(400, Math.round(+e.target.value || 0)));
    if (v === 0) el.removeAttribute("data-z"); else el.setAttribute("data-z", v);
    dzMarkDirty(); dzBuildLayers(); };
  row.append(eye, lock, chip, lbl, op, z);
  row.onclick = () => {
    if (el.hasAttribute("data-locked")) return;
    DZ.activeLayer = el.tagName.toLowerCase() === "g" ? el : dzLayerOf(el);
    dzSelect(el);
    if (DZ.activeLayer) dzSetStatus("Capa activa: «" + (DZ.activeLayer.id || dzLayerLabel(DZ.activeLayer)) + "»");
  };
  row.oncontextmenu = e => {
    const oculto = el.getAttribute("display") === "none", bloqueado = el.hasAttribute("data-locked");
    if (!bloqueado) dzSelect(el);
    const renombrar = async () => {
      const nombre = await dzPromptModal("Nombre de la capa", "nombre", el.id || "capa");
      if (!nombre || nombre.trim() === (el.id || "")) return;
      dzSnapshot(); el.id = dzUniqueId(nombre.trim()); dzMarkDirty(); dzBuildLayers();
    };
    showCtxMenu(e, [
      { icon:oculto ? "◉" : "○", label:oculto ? "Mostrar" : "Ocultar", action:() => eye.click() },
      { icon:bloqueado ? "◇" : "▣", label:bloqueado ? "Desbloquear" : "Bloquear", action:() => lock.click() },
      { icon:"◇", label:"Renombrar…", action:renombrar },
      "separator",
      { icon:"⧉", label:"Duplicar capa", shortcut:"Ctrl+D", disabled:bloqueado, action:dzDuplicate },
      { icon:isGroup ? "⌁" : "▣", label:isGroup ? "Desagrupar" : "Agrupar selección", shortcut:isGroup ? "Ctrl+Shift+G" : "Ctrl+G", disabled:bloqueado, action:() => dzGroupSel(isGroup) },
      { icon:"╱", label:"Mover a Línea", disabled:bloqueado || el.hasAttribute("data-low-art"), action:() => dzArtMoveSelection("line") },
      { icon:"●", label:"Mover a Color", disabled:bloqueado || el.hasAttribute("data-low-art"), action:() => dzArtMoveSelection("colour") },
      { icon:"↑", label:"Subir", disabled:bloqueado, action:() => dzLayerMove(1) },
      { icon:"↓", label:"Bajar", disabled:bloqueado, action:() => dzLayerMove(-1) },
      { icon:"⇣", label:"Combinar hacia abajo", disabled:bloqueado, action:dzLayerMergeDown },
      "separator",
      { icon:"⌫", label:"Eliminar capa", shortcut:"Supr", disabled:bloqueado, action:dzDeleteSelected }
    ]);
  };
  {
    row.ondragstart = (e) => { DZ.dragLayer = el; e.dataTransfer.effectAllowed = "move"; };
    row.ondragover = (e) => { e.preventDefault(); row.classList.add("dz-dropover"); };
    row.ondragleave = () => row.classList.remove("dz-dropover");
    row.ondrop = (e) => {
      e.preventDefault(); row.classList.remove("dz-dropover");
      const src = DZ.dragLayer; DZ.dragLayer = null;
      if (!src || src === el || el.contains(src) || src.contains(el)) return;
      dzSnapshot();
      if (e.altKey) {
        if (el.tagName.toLowerCase() === "g") {
          el.appendChild(src);
          dzSetStatus(" «" + (src.id || src.tagName) + "» ahora es parte de «" + (el.id || "grupo") + "» — rota y se mueve con él");
        } else {
          const g = document.createElementNS(SVGNS, "g");
          el.parentNode.insertBefore(g, el);
          g.appendChild(el); g.appendChild(src);
          dzSetStatus(" Grupo nuevo con ambos — nombralo con doble clic (Ctrl+Shift+G desagrupa)");
        }
      } else {
        el.parentNode.insertBefore(src, el.nextSibling);
      }
      dzMarkDirty(); dzBuildLayers(); dzPositionHandle();
    };
  }
  return row;
}

/* ── acciones del panel de capas (estilo Photoshop) ── */
function dzLayerNew() {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return;
  dzSnapshot();
  const g = document.createElementNS(SVGNS, "g");
  g.id = dzUniqueId("capa");
  g.setAttribute("data-low-layer", "1");
  const host = DZ.activeLayer?.hasAttribute?.("data-low-layer") && DZ.activeLayer.parentNode
    ? DZ.activeLayer.parentNode : dzArtHost(svg);
  host.appendChild(g);                                  // arriba de su plano
  DZ.activeLayer = g;
  dzMarkDirty(); dzBuildLayers(); dzSelect(g);
  dzSetStatus("Capa nueva «" + g.id + "» al frente — dibujá o pegá adentro");
}
function dzUniqueId(base) {
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  let i = 1, id;
  do { id = base + i++; } while (svg && svg.querySelector("#" + CSS.escape(id)));
  return id;
}
/* combinar la capa activa con la de ABAJO (menor z-order) en un solo grupo */
function dzLayerMergeDown() {
  const el = DZ.sel; if (!el) return;
  const below = el.previousElementSibling;
  if (!below || DZ_SKIP_TAGS.includes(below.tagName.toLowerCase()))
    return dzSetStatus("No hay capa debajo para combinar");
  dzSnapshot();
  const g = document.createElementNS(SVGNS, "g");
  g.id = dzUniqueId("combinada");
  below.parentNode.insertBefore(g, below);
  g.appendChild(below); g.appendChild(el);             // debajo primero, activa encima
  dzMarkDirty(); dzBuildLayers(); dzSelect(g);
  dzSetStatus("Capas combinadas en «" + g.id + "»");
}
/* subir (+1, al frente) o bajar (-1, atrás) la capa activa en el orden de dibujo */
function dzLayerMove(dir) {
  const el = DZ.activeLayer?.isConnected && DZ.activeLayer.hasAttribute?.("data-low-layer")
    ? DZ.activeLayer : DZ.sel;
  if (!el || el.hasAttribute?.("data-low-art")) return dzSetStatus("Elegí una capa para reordenarla");
  dzSnapshot();
  let moved = false;
  if (dir > 0 && el.nextElementSibling) {
    el.parentNode.insertBefore(el, el.nextElementSibling.nextElementSibling);
    moved = true;
  } else if (dir < 0 && el.previousElementSibling) {
    el.parentNode.insertBefore(el, el.previousElementSibling);
    moved = true;
  }
  if (!moved) return dzSetStatus(dir > 0 ? "La capa ya está al frente" : "La capa ya está al fondo");
  dzMarkDirty(); dzBuildLayers(); dzPositionHandle();
  dzSetStatus(dir > 0 ? "Capa subida al frente" : "Capa bajada al fondo");
}
/* modo de fusión (mix-blend-mode) de la capa activa — la superposición de PS */
function dzLayerBlend(mode) {
  const el = DZ.sel; if (!el) return;
  dzSnapshot();
  const st = (el.getAttribute("style") || "").replace(/mix-blend-mode:[^;]+;?/g, "").trim();
  el.setAttribute("style", (st ? st + ";" : "") + (mode && mode !== "normal" ? "mix-blend-mode:" + mode : ""));
  if (!el.getAttribute("style")) el.removeAttribute("style");
  dzMarkDirty();
}
function dzLayerOpacity(v, commit) {
  const el = DZ.sel; if (!el) return;
  if (commit) dzSnapshot();
  const o = Math.max(0, Math.min(100, +v || 0));
  if (o >= 100) el.removeAttribute("opacity"); else el.setAttribute("opacity", (o / 100).toFixed(2));
  $("#dzLayOpacityLbl").textContent = o + "%";
  if (commit) { dzMarkDirty(); dzBuildLayers(); }
}
/* refleja fusión y opacidad de la capa activa en el panel */
function dzLayerToolsSync(el) {
  const bl = $("#dzBlend"), op = $("#dzLayOpacity"), lbl = $("#dzLayOpacityLbl");
  if (!bl || !el) return;
  const m = /mix-blend-mode:\s*([a-z-]+)/.exec(el.getAttribute("style") || "");
  bl.value = m ? m[1] : "normal";
  const o = el.getAttribute("opacity");
  const pct = o == null ? 100 : Math.round(parseFloat(o) * 100);
  op.value = pct; if (lbl) lbl.textContent = pct + "%";
  dzCompositorSync(el);
}

function dzLayersToggle() {
  const insp = $("#dzInspector");
  if (!insp) return;
  const hidden = insp.style.display === "none";
  insp.style.display = hidden ? "" : "none";
  dzSetStatus(hidden ? "" : "Panel de capas oculto (F7 para mostrarlo)");
}

/* ── alinear el elemento seleccionado respecto del lienzo (viewBox) ── */
