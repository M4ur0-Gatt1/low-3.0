/* ══ DIORAMA: compositing sin nodos ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ 🎭 DIORAMA: compositing sin nodos ═══════════════════════════════════
   En vez del mapa de nodos de Harmony/OpenToonz, una vista LATERAL física
   del multiplano (el diorama de la cámara multiplano de Disney): la cámara
   a la izquierda, el plano de acción en el medio, el fondo a la derecha, y
   cada capa es una tarjeta que arrastrás en profundidad. El grafo ya existe
   en la escena (orden = compositing, grupos = jerarquía, data-z = plano) —
   esto solo lo hace tangible. ══ */
const DZ_Z_MIN = -60, DZ_Z_MAX = 400;
function dzZToX(z, W) {
  // -60 (pegado a cámara) … 0 (acción) … 400 (fondo)  posición en el riel
  return ((z - DZ_Z_MIN) / (DZ_Z_MAX - DZ_Z_MIN)) * (W - 46) + 6;
}
function dzXToZ(x, W) {
  const z = ((x - 6) / (W - 46)) * (DZ_Z_MAX - DZ_Z_MIN) + DZ_Z_MIN;
  return Math.max(DZ_Z_MIN, Math.min(DZ_Z_MAX, Math.round(z)));
}
function dzZPanelToggle() {
  const p = $("#dzZPanel");
  p.hidden = !p.hidden;
  $("#dzZBtn").classList.toggle("active", !p.hidden);
  if (!p.hidden) dzZPanelRender();
}
function dzZPanelRender() {
  const rail = $("#dzZRail");
  if (!rail || $("#dzZPanel").hidden) return;
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) { rail.innerHTML = ""; return; }
  const W = rail.clientWidth || 260;
  rail.innerHTML = `<div class="dz-zaction" style="left:${dzZToX(0, W)}px" title="Plano de acción (z = 0)"></div>`;
  const kids = dzCompositionElements(svg);
  const exact = $("#dzZExact"), selectedIndex = kids.indexOf(DZ.sel);
  if (exact) { exact.disabled = selectedIndex < 0; exact.value = selectedIndex < 0 ? 0 : (parseFloat(DZ.sel.getAttribute("data-z")) || 0); }
  kids.forEach((el, i) => {
    const z = Math.max(DZ_Z_MIN, Math.min(DZ_Z_MAX, parseFloat(el.getAttribute("data-z")) || 0));
    const card = document.createElement("div");
    card.className = "dz-zcard" + (el === DZ.sel ? " sel" : "");
    card.style.left = dzZToX(z, W) + "px";
    card.style.top = (6 + (i % 5) * 13) + "px";        // escalonadas para leerlas
    const name = el.id || dzLayerLabel(el);
    card.innerHTML = `<span class="dz-zname">${name.slice(0, 12)}</span><span class="dz-zz">${z}</span>`;
    card.title = name + " · z=" + z + " — arrastrá: izquierda acerca, derecha aleja";
    card.onmousedown = (e) => {
      e.preventDefault(); e.stopPropagation();
      const ref = dzCompositionPlaneRef(el, i);
      const canonical = DZ.doc?.scene?.compositionTransformAt?.(ref.id, DZ.doc.frame);
      const before = canonical || { z };
      if (!DZ.doc) dzSnapshot();
      const railR = rail.getBoundingClientRect();
      const move = (ev) => {
        const zNew = dzXToZ(ev.clientX - railR.left, W);
        if (zNew === 0) el.removeAttribute("data-z");   // 0 = plano de acción, sin attr
        else el.setAttribute("data-z", zNew);
        card.style.left = dzZToX(zNew, W) + "px";
        card.querySelector(".dz-zz").textContent = zNew;
      };
      const up = () => {
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", up);
        const afterZ = parseFloat(el.getAttribute("data-z")) || 0;
        if (DZ.doc?.setCompositionTransform) {
          DZ.doc.setCompositionTransform(ref.id, { ...before, z: afterZ }, {
            frame: DZ.compositionAutoKey ? DZ.doc.frame : null,
            source: ref.source,
            label: "Mover plano en profundidad"
          });
          DZ.dirty = true;
        } else dzMarkDirty();
        if (DZ.sel === el) dzBuildInspector(el);        // sincronizar el campo Z
        dzSetStatus("🎭 «" + name.slice(0, 20) + "» a z=" + (el.getAttribute("data-z") || 0) +
                    " — mové la cámara (🎬) y mirá el parallax en ");
      };
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", up);
    };
    card.onclick = (e) => { e.stopPropagation(); if (!el.hasAttribute("data-locked")) dzSelect(el); };
    rail.appendChild(card);
  });
}
