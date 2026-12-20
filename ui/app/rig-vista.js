/* ══ RIG: el esqueleto sobre el dibujo, el esquema y el panel ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ MALLA Y PESOS: los niveles 2 y 3 de la tabla de deformación (§4.3) ══════
   Rígido ya estaba: una pieza sigue a un hueso entera. Estos dos niveles son
   los que permiten que una pieza se DOBLE:

     flexi-binding  cada vértice sigue a los huesos que tiene cerca (por
                    distancia al segmento del hueso, no a su origen)
     pesos          esa influencia se corrige a mano, vértice por vértice

   El overlay es propio y no toca el del esqueleto: aquel es un renderer
   cacheado del que dependen varios recorridos, y meterle un modo más era
   arriesgar el armado del rig para agregar una herramienta de pintura.
   ═══════════════════════════════════════════════════════════════════════ */
function dzRigOverlayRender() {
  const overlay = $("#dzRigOverlay"), doc = DZ.doc;
  const empty = !overlay || !DZ.rigMode || !doc ||
      (!Object.keys(doc.scene.rig.nodes).length && !DZ.rigBoneTool);
  if (empty) {
    if (overlay) {
      overlay.setAttribute("hidden", ""); overlay.innerHTML = "";
      overlay.classList.remove("bone-create", "rig-pass-through"); overlay.onpointerdown = null;
      overlay.__rigCache = null;
    } return;
  }
  const selectedId = DZ.rigSelectedId || DZ.sel?.id;
  const num = dzRigCur();
  // signature estructural: si cambia (nodos/selección/modo/herramienta) se
  // reconstruye; si no (p. ej. solo se mueve la pose), se actualizan posiciones
  // sin destruir el DOM → sin flicker y sin perder el gesto en curso.
  const sig = JSON.stringify({
    n: Object.values(doc.scene.rig.nodes).map(n=>[n.id,n.role,n.control?.shape]).sort(), s: selectedId,
    m: DZ.rigSubmode || "build", t: DZ.rigTool || "select",
    c: Object.keys(doc.scene.rig.constraints || {}).sort()
  });
  const rebuild = overlay.__rigCache?.sig !== sig;
  overlay.removeAttribute("hidden");
  overlay.dataset.mode = DZ.rigSubmode || "build";
  overlay.dataset.tool = DZ.rigTool || "select";
  overlay.classList.toggle("bone-create", !!DZ.rigBoneTool && DZ.rigSubmode === "build");
  // Pivote necesita recibir el evento sobre las articulaciones visibles. La
  // versión anterior lo ponía en pass-through y anulaba toda la herramienta.
  overlay.classList.toggle("rig-pass-through", ["draw", "cut"].includes(DZ.rigTool));
  overlay.onpointerdown = e => {
    if (!DZ.rigBoneTool) return;
    // Los joints/tips manejan su propio pointerdown (encadenar/editar) y hacen
    // stopPropagation. Si llega hasta acá es área libre: crear un hueso nuevo.
    // (la línea decorativa .dz-rig-bone ya no intercepta: pointer-events:none)
    if (e.target === overlay || e.target.classList?.contains("dz-rig-bone") ||
        e.target.classList?.contains("dz-rig-label")) dzRigBoneCreateDrag(e);
  };
  const cv = $("#dzCanvas").getBoundingClientRect();
  overlay.setAttribute("viewBox", `0 0 ${Math.max(1, cv.width)} ${Math.max(1, cv.height)}`);
  // Escala real de una unidad del documento en pantalla. La geometría visible
  // del rig la sigue; los hits invisibles quedan en píxeles y siguen cómodos.
  const unit0 = dzFromUser(0, 0), unit1 = dzFromUser(1, 0);
  const rigViewScale = unit0 && unit1 ? Math.hypot(unit1.x - unit0.x, unit1.y - unit0.y) : (DZ.zoom || 1);
  const live = DZ.rigLivePose || DZ.rigIKPreview?.poses || {};
  const point = id => {
    const node = doc.scene.rigNode(id); if (!node?.pivot) return null;
    const geometry = DZ.rigBoneGeometryPreview?.[id] ||
      (DZ.rigBoneGeometryPreview?.id === id ? DZ.rigBoneGeometryPreview : null);
    const localPivot = geometry?.head || (DZ.rigBuildPreview?.nodeId === id ? DZ.rigBuildPreview.pivot : node.pivot);
    const p = doc.scene.rigWorldPoint(id, num, localPivot, live), s = dzFromUser(p.x, p.y);
    return s && { x: s.x - cv.left, y: s.y - cv.top };
  };
  const tailPoint = node => {
    const geometry = DZ.rigBoneGeometryPreview?.[node.id] ||
      (DZ.rigBoneGeometryPreview?.id === node.id ? DZ.rigBoneGeometryPreview : null);
    const localTail = geometry?.tail || node.tail; if (!localTail) return null;
    const p = doc.scene.rigWorldPoint(node.id, num, localTail, live), s = dzFromUser(p.x, p.y);
    return s && { x: s.x - cv.left, y: s.y - cv.top, user: p };
  };
  const ns = "http://www.w3.org/2000/svg";
  if (rebuild) { overlay.innerHTML = ""; overlay.__rigCache = { sig, els: new Map() }; }
  const els = overlay.__rigCache.els, used = new Set();
  const get = (key, tag, attrs, cls) => {
    used.add(key);
    let el = els.get(key);
    if (!el) { el = document.createElementNS(ns, tag); els.set(key, el); overlay.appendChild(el); }
    if (cls !== undefined) el.setAttribute("class", cls);
    if (attrs) Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
  };
  const posable = DZ.rigTool === "pose";   // FK/IK: sin «Posar», el clic solo selecciona
  // para descongestionar la mesa: quién es familia directa del seleccionado
  const selNode = selectedId ? doc.scene.rigNode(selectedId) : null;
  const muchos = Object.keys(doc.scene.rig.nodes).length > 8;
  for (const node of Object.values(doc.scene.rig.nodes)) {
    const isControl = node.role === "control";
    let a = point(node.id), b = tailPoint(node);
    if (!b && node.parentId) { a = point(node.parentId); b = point(node.id); }
    if (!a || !b) continue;
    const dx=b.x-a.x,dy=b.y-a.y,len=Math.max(1,Math.hypot(dx,dy)),nx=-dy/len,ny=dx/len;
    const metrics = LOW.rigging.input.visualMetrics(rigViewScale, isControl);
    const headW=metrics.headWidth,tipW=metrics.tipWidth;
    const bonePath=`M${a.x+nx*headW} ${a.y+ny*headW} L${b.x+nx*tipW} ${b.y+ny*tipW} `+
      `L${b.x-nx*tipW} ${b.y-ny*tipW} L${a.x-nx*headW} ${a.y-ny*headW} Z`;
    get("bs:" + node.id, "path", { d:bonePath,"data-id":node.id },
      "dz-rig-bone-shape" + (isControl ? " controller" : "") + (selectedId === node.id ? " active" : ""));
    const hit = get("bh:" + node.id, "line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, "data-id": node.id }, "dz-rig-bone-hit");
    const esHueso = !!node.tail;
    hit.onpointerdown = e => {
      const action = LOW.rigging.input.pointerAction({ phase:DZ.rigSubmode, tool:DZ.rigTool,
        target:"body", isBone:esHueso, parentId:node.parentId, pinned:node.pinned, role:node.role });
      if (action === "create") return dzRigBoneCreateDrag(e);
      if (action === "edit-body") return dzRigBoneGeometryDrag(e, node, "body");
      if (action === "rotate") return dzRigBoneFKDrag(e, node, "rotate");
      e.preventDefault(); e.stopPropagation(); dzRigSelectNode(node.id);
    };
  }
  for (const node of Object.values(doc.scene.rig.nodes)) {
    const isControl = node.role === "control";
    const p = point(node.id); if (!p) continue;
    const jointHandler = e => {
      const action = LOW.rigging.input.pointerAction({ phase:DZ.rigSubmode, tool:DZ.rigTool,
        target:"joint", isBone:!!node.tail, parentId:node.parentId, pinned:node.pinned,
        role:node.role, altKey:e.altKey });
      if (action === "create") return dzRigBoneCreateDrag(e);
      if (action === "pivot") return dzRigBuildPivotDrag(e, node);
      if (action === "edit-head") return dzRigBoneGeometryDrag(e, node, "head");
      if (action === "translate") return dzRigBoneFKDrag(e, node, "translate");
      if (action === "locked-child") {
        e.preventDefault(); e.stopPropagation(); dzRigSelectNode(node.id);
        return dzSetStatus("Articulación bloqueada a su padre · arrastrá el hueso o su punta para rotarlo");
      }
      e.preventDefault(); e.stopPropagation(); dzRigSelectNode(node.id);
    };
    // Con muchas piezas registradas la mesa se llena de puntos y no se ve el
    // dibujo. Los que no son el seleccionado ni su familia directa se atenúan:
    // siguen ahí y se siguen pudiendo agarrar (el área invisible no cambia),
    // pero dejan ver el personaje.
    const cerca = !selNode || node.id === selectedId || node.parentId === selectedId
      || selNode.parentId === node.id
      || (node.parentId && node.parentId === selNode.parentId);
    const tenue = muchos && !cerca && !node.pinned;
    const metrics = LOW.rigging.input.visualMetrics(rigViewScale, isControl);
    const joint = get("jt:" + node.id, "circle",
      { cx: p.x, cy: p.y, r: node.pinned ? metrics.rootRadius : (tenue ? Math.max(1, metrics.jointRadius * .6) : metrics.jointRadius), "data-id": node.id },
      "dz-rig-joint" + (node.pinned ? " root" : "") + (selectedId === node.id ? " selected" : "")
        + (isControl ? " controller" : "") + (tenue && !isControl ? " dim" : ""));
    joint.onpointerdown = jointHandler;
    if (isControl) {
      const shape=node.control?.shape||"ring";
      let control;
      const cr=metrics.controlRadius;
      if(shape==="pin") control=get("ct:"+node.id,"path",{d:`M${p.x} ${p.y-cr}L${p.x+cr} ${p.y}L${p.x} ${p.y+cr}L${p.x-cr} ${p.y}Z`,"data-id":node.id},"dz-rig-controller pin"+(selectedId===node.id?" selected":""));
      else if(shape==="slider") control=get("ct:"+node.id,"rect",{x:p.x-cr*1.18,y:p.y-cr*.64,width:cr*2.36,height:cr*1.28,rx:cr*.64,"data-id":node.id},"dz-rig-controller slider"+(selectedId===node.id?" selected":""));
      else control=get("ct:"+node.id,"circle",{cx:p.x,cy:p.y,r:cr,"data-id":node.id},"dz-rig-controller ring"+(selectedId===node.id?" selected":""));
      control.onpointerdown=jointHandler;
    }
    // área de agarre invisible más grande: los huesos de 5px eran difíciles de
    // atrapar con el lápiz; esto mantiene el aspecto denso pero facilita el gesto.
    const jointHit = get("jh:" + node.id, "circle", { cx: p.x, cy: p.y, r: 12, "data-id": node.id }, "dz-rig-hit");
    jointHit.onpointerdown = jointHandler;
    const tp = tailPoint(node);
    if (tp) {
      const tipHandler = e => {
        const action = LOW.rigging.input.pointerAction({ phase:DZ.rigSubmode, tool:DZ.rigTool,
          target:"tip", isBone:true, parentId:node.parentId, pinned:node.pinned,
          role:node.role, boneTool:DZ.rigBoneTool });
        if (action === "create-from-tip") return dzRigBoneCreateDrag(e, { head: tp.user, parentId: node.id });
        if (action === "rotate") return dzRigBoneFKDrag(e, node, "rotate");
        if (action === "edit-tail") return dzRigBoneGeometryDrag(e, node, "tail");
        // cualquier otro modo/herramienta: la punta al menos selecciona el hueso
        e.preventDefault(); e.stopPropagation(); dzRigSelectNode(node.id);
      };
      const tip = get("tp:" + node.id, "circle", { cx: tp.x, cy: tp.y, r: metrics.tipRadius, "data-id": node.id }, "dz-rig-bone-tip"+(isControl?" controller":""));
      tip.onpointerdown = tipHandler;
      const tipHit = get("th:" + node.id, "circle", { cx: tp.x, cy: tp.y, r: 11, "data-id": node.id }, "dz-rig-hit");
      tipHit.onpointerdown = tipHandler;
    }
    // MANIJA DE ROTACIÓN de una pieza: sale del pivote hacia el propio dibujo,
    // así se agarra la pieza y gira hacia donde uno la lleva. Sin esto, una
    // pieza sin padre no se podía rotar en la mesa y una con padre giraba al
    // revés, porque el único asidero era la línea que va hacia el padre.
    if (!node.tail && DZ.rigSubmode === "fk") {
      const arte = dzRigNodeElement(node);
      let dir = null;
      if (arte) {
        try {
          const caja = arte.getBoundingClientRect();
          const centro = { x: caja.left + caja.width / 2 - cv.left, y: caja.top + caja.height / 2 - cv.top };
          const v = { x: centro.x - p.x, y: centro.y - p.y };
          const largo = Math.hypot(v.x, v.y);
          // pivote en el centro del dibujo: la manija sale hacia el lado más largo
          dir = largo > 6 ? { x: v.x / largo, y: v.y / largo } : { x: 1, y: 0 };
        } catch (_) { dir = { x: 1, y: 0 }; }
      }
      if (dir) {
        const L = 46;
        const hx = p.x + dir.x * L, hy = p.y + dir.y * L;
        get("ra:" + node.id, "line", { x1: p.x, y1: p.y, x2: hx, y2: hy }, "dz-rig-rot-arm");
        const mango = get("rm:" + node.id, "circle", { cx: hx, cy: hy, r: 6, "data-id": node.id },
          "dz-rig-rot-handle" + (selectedId === node.id ? " selected" : ""));
        const mangoHit = get("rz:" + node.id, "circle", { cx: hx, cy: hy, r: 13, "data-id": node.id }, "dz-rig-hit");
        const rotar = e => {
          if (!posable) { e.preventDefault(); e.stopPropagation(); return dzRigSelectNode(node.id); }
          return dzRigBoneFKDrag(e, node, "rotate");
        };
        mango.onpointerdown = rotar;
        mangoHit.onpointerdown = rotar;
      }
    }
    // CURVA DEL DEFORMADOR: los puntos con los que se dobla la pieza. Viven en
    // el espacio del dibujo, asi que hay que pasarlos por la matriz del hueso
    // para dibujarlos donde el ojo los espera.
    const curva = DZ.rigDeformerPreview?.boneId === node.id && DZ.rigDeformerPreview?.frame === num
      ? DZ.rigDeformerPreview.points
      : (doc.scene.rigDeformerAt ? doc.scene.rigDeformerAt(node.id, num) : null);
    if (curva && curva.length > 1) {
      const enPantalla = curva.map(q => {
        const w = doc.scene.rigWorldPoint(node.id, num, q, live), s = dzFromUser(w.x, w.y);
        return s && { x: s.x - cv.left, y: s.y - cv.top };
      });
      if (enPantalla.every(Boolean)) {
        get("dc:" + node.id, "polyline",
          { points: enPantalla.map(q => q.x + "," + q.y).join(" ") }, "dz-rig-def-curva");
        enPantalla.forEach((q, i) => {
          const extremo = i === 0 || i === enPantalla.length - 1;
          get("dp:" + node.id + ":" + i, "circle", { cx: q.x, cy: q.y, r: extremo ? 4.5 : 5.5,
            "data-id": node.id }, "dz-rig-def-punto" + (extremo ? " extremo" : ""));
          const hit = get("dh:" + node.id + ":" + i, "circle",
            { cx: q.x, cy: q.y, r: 12, "data-id": node.id, "data-def": i }, "dz-rig-hit dz-rig-def-hit");
          hit.onpointerdown = e => dzRigDeformadorDrag(e, node, i);
        });
      }
    }
    if (selectedId === node.id || isControl) {
      const label = get("lb:" + node.id, "text", { x: p.x + 9, y: p.y - 8 }, "dz-rig-label");
      label.textContent = node.control?.label || node.name || node.id;
    }
  }
  if (DZ.rigBonePreview) {
    const hs = dzFromUser(DZ.rigBonePreview.head.x, DZ.rigBonePreview.head.y);
    const ts = dzFromUser(DZ.rigBonePreview.tail.x, DZ.rigBonePreview.tail.y);
    if (hs && ts) get("pb", "line", { x1: hs.x - cv.left, y1: hs.y - cv.top,
      x2: ts.x - cv.left, y2: ts.y - cv.top }, "dz-rig-bone-preview");
  }
  const selected = selectedId && doc.scene.rigNode(selectedId), selectedPoint = selected && point(selected.id);
  if (DZ.rigSubmode === "build" && selectedPoint) {
    const hx = selectedPoint.x + 28, hy = selectedPoint.y - 28;
    get("la", "line", { x1: selectedPoint.x, y1: selectedPoint.y, x2: hx, y2: hy }, "dz-rig-link-arm");
    const handle = get("lh", "rect", { x: hx - 5, y: hy - 5, width: 10, height: 10, rx: 1,
      "data-id": selected.id }, "dz-rig-link-handle");
    handle.onpointerdown = e => dzRigBuildLinkDrag(e, selected);
    if (DZ.rigLinkPreview?.childId === selected.id) {
      const p = DZ.rigLinkPreview.pointer;
      get("lp", "line", { x1: selectedPoint.x, y1: selectedPoint.y, x2: p.x - cv.left, y2: p.y - cv.top }, "dz-rig-link-preview");
    }
  }
  // ARCO: por donde pasa la pieza a lo largo del tramo. Un movimiento biologico
  // no viaja en linea recta, y sin ver la trayectoria no hay forma de saber si
  // la que hiciste es un arco o una escalera de tramos rectos.
  if (DZ.rigArco && selected) dzRigArcoDibujar(get, selected, cv, num);
  for (const c of Object.values(doc.scene.rig.constraints || {})) {
    const raw = DZ.rigIKPreview?.constraintId === c.id ? DZ.rigIKPreview.target : doc.scene.rigTargetAt(c.id, num); if (!raw) continue;
    const s = dzFromUser(raw.x, raw.y); if (!s) continue; const x = s.x - cv.left, y = s.y - cv.top;
    const target = get("ik:" + c.id, "path", { d: `M${x} ${y - 8}L${x + 8} ${y}L${x} ${y + 8}L${x - 8} ${y}Z`, "data-constraint": c.id },
      "dz-rig-target" + (DZ.rigConstraintId === c.id ? " active" : "")
        + (doc.scene.rigPinnedAt(c.id, num) ? " clavado" : ""));
    target.onpointerdown = e => { DZ.rigConstraintId = c.id; dzRigIKDrag(e, c.id); };
  }
  // POLE: adónde mira el codo o la rodilla. Se dibuja SOLO para la cadena
  // activa —una mesa con un pole por miembro es ilegible— y la línea punteada
  // hace visible a qué articulación manda.
  const cadenaActiva = DZ.rigConstraintId && doc.scene.rigConstraint(DZ.rigConstraintId);
  if (cadenaActiva && cadenaActiva.type === "ik2") {
    const preview = DZ.rigPolePreview?.constraintId === cadenaActiva.id ? DZ.rigPolePreview.pole : null;
    const pole = preview || dzRigPolePoint(cadenaActiva, num);
    const s = pole && dzFromUser(pole.x, pole.y), joint = point(cadenaActiva.midId);
    if (s && joint) {
      const x = s.x - cv.left, y = s.y - cv.top;
      get("pole-line:" + cadenaActiva.id, "line", { x1: joint.x, y1: joint.y, x2: x, y2: y }, "dz-rig-pole-line");
      // El pole SUGERIDO se distingue del guardado: uno es una oferta, el otro
      // una decisión del animador que ya vive en el archivo.
      const guardado = !!preview || !!doc.scene.rigPoleAt(cadenaActiva.id, num);
      const handle = get("pole:" + cadenaActiva.id, "circle",
        { cx: x, cy: y, r: 7, "data-constraint": cadenaActiva.id },
        "dz-rig-pole" + (guardado ? "" : " sugerido"));
      handle.onpointerdown = e => dzRigPoleDrag(e, cadenaActiva.id);
    }
  }
  for (const [key, el] of els) if (!used.has(key)) { el.remove(); els.delete(key); }
}
function dzRigReadinessStatus() {
  const artIds = dzRigDrawableElements().map(el => el.id).filter(Boolean);
  const report = LOW.animation.rigReadiness(DZ.doc?.scene?.rig || {}, artIds);
  const access = LOW.animation.rigModeAccess(report);
  const box = $("#rigReadiness");
  const testButton = $("#rigModeTest"), animateButton = $("#rigModeAnim");
  // Probar/Animar dependen de la jerarquía ósea, no de que ya exista arte.
  // Errores de slots o vínculos se informan, pero no secuestran el esqueleto.
  if (testButton) testButton.disabled = !access.test;
  if (animateButton) animateButton.disabled = !access.animate;
  if (!box) return report;
  const presentation = LOW.animation.rigWorkflowStatus(report, artIds.length);
  box.dataset.state = presentation.state;
  box.querySelector("b").textContent = presentation.title;
  box.querySelector("span").textContent = presentation.detail;
  return { ...report, readyToTest: access.test, readyToAnimate: access.animate,
    structuralErrors: access.structuralErrors };
}

/* Schematic básico: grafo de nodos del esqueleto (padre→hijo), coloreado por rol.
   El layout lo decide LOW.rigging.schematicLayout (puro, testeado); acá sólo se pinta. */
function dzRigSchematicRender(nodes, current) {
  const host = $("#rigSchematic"); if (!host) return;
  nodes = nodes || (DZ.doc ? Object.values(DZ.doc.scene.rig.nodes) : []);
  if (!nodes.length || !LOW.rigging || !LOW.rigging.schematicLayout) { host.innerHTML = ""; host.hidden = true; return; }
  host.hidden = false;
  if (current === undefined) current = dzRigSelectedNode();
  const L = LOW.rigging.schematicLayout(nodes.map(n => ({ id: n.id, name: n.name || n.id, parentId: n.parentId, role: n.role })));
  const byId = Object.fromEntries(L.nodes.map(n => [n.id, n]));
  const esc = s => String(s == null ? "" : s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const parts = [];
  L.edges.forEach(e => {
    const a = byId[e.from], b = byId[e.to]; if (!a || !b) return;
    const my = (a.y + b.y) / 2;
    parts.push(`<path class="rig-sch-edge" d="M${a.x} ${a.y} C ${a.x} ${my}, ${b.x} ${my}, ${b.x} ${b.y}"/>`);
  });
  L.nodes.forEach(n => {
    const on = current && current.id === n.id;
    const full = n.name || n.id, label = full.length > 13 ? full.slice(0, 12) + "…" : full;
    parts.push(
      `<g class="rig-sch-node role-${n.role}${on ? " on" : ""}" data-id="${esc(n.id)}" transform="translate(${n.x} ${n.y})" tabindex="0" role="listitem" aria-label="${esc(full)}">` +
      `<circle r="11"/><text class="rig-sch-label" y="27" text-anchor="middle">${esc(label)}</text><title>${esc(full)}</title></g>`
    );
  });
  host.innerHTML = `<svg class="rig-sch-svg" viewBox="0 0 ${L.width} ${L.height}" preserveAspectRatio="xMidYMin meet" role="list" aria-label="Esquema del esqueleto">${parts.join("")}</svg>`;
  // Interacción: click = seleccionar · arrastrar un nodo sobre otro = reparentar (jerarquía).
  // El reparentado usa el comando real DZ.doc.setRigParent (guarda de ciclos incluida);
  // canReparent sólo decide el resaltado del destino válido antes de soltar.
  let drag = null;
  const clearHints = () => host.querySelectorAll(".drop-ok,.drag-src").forEach(n => n.classList.remove("drop-ok", "drag-src"));
  const nodeIdAt = (cx, cy) => { const el = document.elementFromPoint(cx, cy); const g = el && el.closest && el.closest(".rig-sch-node"); return g ? g.getAttribute("data-id") : null; };
  host.querySelectorAll(".rig-sch-node").forEach(g => {
    const id = g.getAttribute("data-id");
    g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); dzRigSelectNode(id); } });
    g.addEventListener("pointerdown", e => {
      if (e.button != null && e.button !== 0) return;
      drag = { id, x0: e.clientX, y0: e.clientY, moved: false };
      g.classList.add("drag-src"); try { g.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    });
    g.addEventListener("pointermove", e => {
      if (!drag || drag.id !== id) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
      drag.moved = true; host.classList.add("reparenting");
      host.querySelectorAll(".rig-sch-node.drop-ok").forEach(n => n.classList.remove("drop-ok"));
      const over = nodeIdAt(e.clientX, e.clientY);
      if (over && over !== drag.id && LOW.rigging.canReparent(nodes, drag.id, over)) {
        const t = [...host.querySelectorAll(".rig-sch-node")].find(n => n.getAttribute("data-id") === over);
        if (t) t.classList.add("drop-ok");
      }
    });
    g.addEventListener("pointerup", e => {
      if (!drag || drag.id !== id) return;
      const wasDrag = drag.moved, dragId = drag.id;
      try { g.releasePointerCapture(e.pointerId); } catch (_) {}
      host.classList.remove("reparenting"); clearHints(); drag = null;
      if (!wasDrag) { dzRigSelectNode(dragId); return; }
      if (!DZ.doc) return;
      const over = nodeIdAt(e.clientX, e.clientY);
      if (over && LOW.rigging.canReparent(nodes, dragId, over)) { DZ.doc.setRigParent(dragId, over); dzRigSelectNode(dragId); }
      else if (!over && LOW.rigging.canReparent(nodes, dragId, null)) { DZ.doc.setRigParent(dragId, null); dzRigSelectNode(dragId); }
    });
    g.addEventListener("pointercancel", () => { host.classList.remove("reparenting"); clearHints(); drag = null; });
  });
}

function dzRigPanelSync() {
  if ($("#dzRigPanel").hidden) return;
  dzMeshPanelSync();          // malla y pesos siguen a la pieza seleccionada
  dzSmartPanelSync();         // y las acciones, al hueso conductor
  dzDialPanelSync();          // y los diales, al cuadro actual
  dzLipPanelSync();           // y el lipsync, a las bocas de la pieza
  const el = DZ.sel, num = dzRigCur(), nodes = DZ.doc ? Object.values(DZ.doc.scene.rig.nodes) : [], current = dzRigSelectedNode();
  $("#rigId").value = current?.id || (el && el.id) || ""; $("#rigCount").textContent = nodes.length; $("#rigFrame").textContent = "F" + num;
  const detected = dzRigDrawableElements().length;
  if ($("#rigObjectCount")) $("#rigObjectCount").textContent = detected + (detected === 1 ? " detectado" : " detectados");
  dzRigReadinessStatus();
  const k = (current && dzRigLocalAt(current.id, num)) || { x: 0, y: 0, r: 0, sx: 1, sy: 1 };
  $("#rigX").value = Math.round(k.x); $("#rigY").value = Math.round(k.y); $("#rigR").value = Math.round(k.r * 10) / 10;
  $("#rigSX").value = Math.round((k.sx == null ? (k.s == null ? 1 : k.s) : k.sx) * 100) / 100;
  $("#rigSY").value = Math.round((k.sy == null ? (k.s == null ? 1 : k.s) : k.sy) * 100) / 100;
  $("#rigMin").value = current?.limits?.min ?? -180; $("#rigMax").value = current?.limits?.max ?? 180;
  const etiquetaTope = document.querySelector(".rig2-limits > span");
  if (etiquetaTope) etiquetaTope.textContent =
    LOW.animation.rigSinTope(current?.limits) ? "Tope de giro · sin tope" : "Tope de giro";
  dzRigCurvaRender();
  dzRigVarsRender();
  dzRigDoblarSync();
  const quePieza = $("#rigPrincipiosQue");
  if (quePieza) { const n = dzRigPiezaDestino(); quePieza.textContent = n ? n.id : "—"; }
  $("#rigPin").classList.toggle("on", !!current?.pinned); $("#rigPin").textContent = current?.pinned ? "Raíz fijada" : "Fijar raíz";
  const parent = $("#rigParent"); parent.innerHTML = '<option value="">— sin padre —</option>';
  nodes.filter(n => !current || n.id !== current.id).forEach(n => { const o = document.createElement("option"); o.value = n.id; o.textContent = n.id; o.selected = !!current && current.parentId === n.id; parent.appendChild(o); });
  parent.disabled = !current;
  const tree = $("#rigTree"); tree.innerHTML = "";
  const drawBranch = (node, depth) => {
    const row = document.createElement("div"); row.className = "rig2-node" + (!node.parentId ? " root" : "") + (current?.id === node.id ? " on" : "");
    row.style.paddingLeft = (6 + depth * 14) + "px"; row.innerHTML = `<i></i><span></span><small>${node.pinned ? "fija" : ""}</small>`;
    row.querySelector("span").textContent = node.id; row.onclick = () => dzRigSelectNode(node.id);
    tree.appendChild(row); nodes.filter(n => n.parentId === node.id).forEach(child => drawBranch(child, depth + 1));
  };
  nodes.filter(n => !n.parentId || !DZ.doc.scene.rigNode(n.parentId)).forEach(n => drawBranch(n, 0));
  dzRigSchematicRender(nodes, current);
  const chips = $("#rigChips"); chips.innerHTML = ""; const trk = (current && dzRigTracks()[current.id]) || {};
  Object.keys(trk).map(Number).sort((a, b) => a - b).forEach(n => {
    const c = document.createElement("span"); c.className = "dz-chip" + (n === num ? " on" : ""); c.textContent = " " + n;
    c.title = "Ir a F" + n + " · Alt+clic: borrar"; c.onclick = e => { if (e.altKey) dzRigDelKey(current.id, n); else if (DZ.doc) DZ.doc.goTo(n); };
    chips.appendChild(c);
  });
  ["rigIkRoot", "rigIkMid", "rigIkEnd"].forEach(id => {
    const select = $("#" + id), old = select.value; select.innerHTML = '<option value="">— elegir —</option>';
    nodes.forEach(n => { const o = document.createElement("option"); o.value = n.id; o.textContent = n.id; select.appendChild(o); });
    if ([...select.options].some(o => o.value === old)) select.value = old;
  });
  if (current) {
    $("#rigIkEnd").value = current.id; const mid = current.parentId && DZ.doc.scene.rigNode(current.parentId), root = mid?.parentId && DZ.doc.scene.rigNode(mid.parentId);
    if (mid) $("#rigIkMid").value = mid.id; if (root) $("#rigIkRoot").value = root.id;
  }
  const constraints = Object.values(DZ.doc?.scene.rig.constraints || {}), cs = $("#rigConstraint"); cs.innerHTML = '<option value="">— ninguna —</option>';
  constraints.forEach(c => { const o = document.createElement("option"); o.value = c.id; o.textContent = `${c.rootId} → ${c.effectorId}`; cs.appendChild(o); });
  if (!DZ.rigConstraintId && constraints[0]) DZ.rigConstraintId = constraints[0].id;
  if (constraints.some(c => c.id === DZ.rigConstraintId)) cs.value = DZ.rigConstraintId; else DZ.rigConstraintId = null;
  const active = DZ.rigConstraintId && DZ.doc.scene.rigConstraint(DZ.rigConstraintId), target = active && DZ.doc.scene.rigTargetAt(active.id, num);
  const clavada = active && DZ.doc.scene.rigPinnedAt(active.id, num);
  $("#rigIkStatus").textContent = active ? (clavada ? "activa · apoyo clavado" : "activa") : "sin cadena";
  $("#rigTarget").textContent = target ? `${Math.round(target.x)}, ${Math.round(target.y)}` : "—";
  // El botón dice lo que va a HACER, no el estado: así no hay que adivinar.
  const pin = $("#rigIkPin");
  if (pin) { pin.textContent = clavada ? "Soltar apoyo" : "Clavar apoyo"; pin.classList.toggle("on", !!clavada); pin.disabled = !active; }
}
function dzRigReadPanel() {
  const lectura = { x: +$("#rigX").value || 0, y: +$("#rigY").value || 0, r: +$("#rigR").value || 0,
    sx: +$("#rigSX").value || 1, sy: +$("#rigSY").value || 1 };
  // ESTIRAR Y ENCOGER CON VOLUMEN: el eje que no tocaste compensa al que si,
  // para que la pieza se deforme en vez de inflarse.
  if (DZ.rigVolumen) {
    const node = dzRigSelectedNode();
    const previo = node ? (dzRigLocalAt(node.id, dzRigCur()) || { sx: 1, sy: 1 }) : { sx: 1, sy: 1 };
    const cambioX = Math.abs(lectura.sx - (previo.sx == null ? 1 : previo.sx)) > 1e-6;
    const cambioY = Math.abs(lectura.sy - (previo.sy == null ? 1 : previo.sy)) > 1e-6;
    if (cambioX && !cambioY && Math.abs(lectura.sx) > 1e-6) lectura.sy = 1 / lectura.sx;
    else if (cambioY && !cambioX && Math.abs(lectura.sy) > 1e-6) lectura.sx = 1 / lectura.sy;
  }
  return lectura;
}
function dzRigToggle() {
  if (!DZ.anim && !DZ.doc) { sysMsg("Abrí una animación antes de armar el esqueleto."); return; }
  if (!DZ.rigMode) DZ.rigPreviousCanvasTool = /^rig/.test(DZ.tool || "") ? "select" : (DZ.tool || "select");
  DZ.rigMode = !DZ.rigMode; $("#dzRigBtn").classList.toggle("active", DZ.rigMode); $("#tlRigOpen")?.classList.toggle("active", DZ.rigMode); $("#dzRigPanel").hidden = !DZ.rigMode;
  $("#dzRigOverlay").toggleAttribute("hidden", !DZ.rigMode);
  if (DZ.rigMode) {
    const repaired=dzRigEnsureVisiblePivots();
    dzRigSetMode("build"); dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender();
    dzSetStatus(repaired ? `${repaired} pivote(s) recuperado(s) · Construir listo para armar la jerarquía` : "Esqueleto cut-out: Construir → elegí un punto y arrastrá el vínculo al padre");
  }
  else {
    DZModeMachine?.exitRig();
    DZ.rigBoneTool = false; DZ.rigLivePose = null; DZ.rigIKPreview = null;
    $("#rigBoneTool")?.classList.remove("on");
    const ovl = $("#dzRigOverlay");
    ovl.classList.remove("bone-create"); ovl.innerHTML = ""; ovl.__rigCache = null;
    dzSetTool(DZ.rigPreviousCanvasTool || "select");
  }
}
