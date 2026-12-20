/* ══ LIPSYNC POR AMPLITUD y diales de cara, manos y ojos ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ LIPSYNC POR AMPLITUD ═══════════════════════════════════════════════════
   Lo que hace: reparte las bocas de la pieza según cuánta voz hay en cada
   cuadro. Lo que NO hace: distinguir fonemas — para eso hace falta
   reconocimiento del habla, y LOW no lo tiene. Se dice así en el panel, porque
   prometer sincronización de fonemas y entregar amplitud es peor que no tenerlo.
   Deja claves de sustitución comunes, corregibles desde la X-sheet.
   ═══════════════════════════════════════════════════════════════════════ */
function dzLipFormas() {
  const nodo = dzRigSelectedNode(), sc = DZ.doc && DZ.doc.scene;
  if (!nodo || !sc) return { slotId: null, variantes: [] };
  const slotId = dzRigSlotDe(nodo);
  return { slotId, variantes: slotId ? sc.rigVariants(slotId) : [] };
}
function dzLipPanelSync() {
  const caja = $("#rigLipFormas"), estado = $("#rigLipEstado");
  if (!caja) return;
  const { variantes } = dzLipFormas();
  const pista = DZ.doc && DZ.doc.audio;
  caja.innerHTML = "";
  variantes.forEach((v, i) => {
    const chip = document.createElement("span");
    chip.className = "rig2-lip-forma";
    chip.textContent = (i + 1) + ". " + (v.name || v.elementId);
    chip.title = i === 0 ? "La primera es la boca cerrada (silencio)"
      : i === variantes.length - 1 ? "La última es la boca más abierta" : "";
    caja.appendChild(chip);
  });
  if (!variantes.length) caja.innerHTML = '<span class="rig2-lip-vacio">Elegí la pieza de la boca: sus dibujos son las formas, de cerrada a abierta.</span>';
  if (estado) estado.textContent = !pista ? "sin audio"
    : variantes.length < 2 ? "faltan bocas"
    : `${variantes.length} bocas · ${pista.name || "audio"}`;
  const listo = !!pista && variantes.length >= 2;
  ["rigLipGen", "rigLipClear"].forEach((k) => { const b = $("#" + k); if (b) b.disabled = !listo; });
}
function dzLipRango() {
  const inEl = $("#tlIn"), outEl = $("#tlOut");
  const desde = Math.max(1, +(inEl && inEl.value) || 1);
  const pedido = +(outEl && outEl.value) || 0;
  const ultimo = (DZ.doc && DZ.doc.scene.lastFrame()) || desde;
  return { desde, hasta: pedido > 0 ? Math.max(desde, pedido) : Math.max(desde, ultimo) };
}
function dzLipGenerar() {
  const { slotId, variantes } = dzLipFormas();
  const pista = DZ.doc && DZ.doc.audio;
  if (!slotId || variantes.length < 2) return dzSetStatus("Elegí la pieza de la boca, con dos dibujos o más");
  if (!pista) return dzSetStatus("Cargá el audio de la toma antes de sincronizar");
  const fps = Math.max(1, +$("#tlFps").value || DZ.doc.scene.fps || 24);
  let picos = pista.peaks && pista.peaks.length ? pista.peaks : null;
  if (!picos && pista.buffer) picos = LOW.animation.lipsyncPicosDeBuffer(pista.buffer, fps);
  if (!picos || !picos.length) return dzSetStatus("El audio no tiene análisis todavía: volvé a cargarlo");
  const { desde, hasta } = dzLipRango();
  // el desfase del audio se respeta: si va corrido, la boca va corrida igual
  const off = Math.round(pista.offset || 0);
  const corridos = off ? Array.from({ length: picos.length + Math.max(0, off) },
    (_, i) => picos[i - off] || 0) : picos;
  const r = LOW.animation.lipsyncPorAmplitud(corridos, variantes.map((v) => v.id), {
    umbral: (+$("#rigLipUmbral").value || 8) / 100,
    sosten: +$("#rigLipSosten").value || 2, desde, hasta,
  });
  if (!r.cambios) return dzSetStatus("El audio está en silencio en ese tramo: no hay nada que sincronizar");
  const puestas = DZ.doc.applyLipsync(slotId, r.keys, "Lipsync de la toma");
  dzRigApplyLive(dzRigCur()); dzRigPanelSync();
  if (DZ.xsView) DZ.xsView.render();
  dzSetStatus(`Lipsync: ${puestas} cambios de boca entre F${desde} y F${hasta} · ` +
    "corregí lo que haga falta desde la X-sheet · Ctrl+Z lo saca entero");
}
function dzLipBorrar() {
  const { slotId } = dzLipFormas();
  const { desde, hasta } = dzLipRango();
  if (!slotId || !DZ.doc || !DZ.doc.clearRigSwitchRange(slotId, desde, hasta))
    return dzSetStatus("No había claves de boca en ese tramo");
  dzRigApplyLive(dzRigCur()); dzRigPanelSync();
  if (DZ.xsView) DZ.xsView.render();
  dzSetStatus(`Claves de boca borradas entre F${desde} y F${hasta}`);
}

/* ══ CONTROLES: los diales de cara, manos y ojos (§4.3, último nivel) ═══════
   Un dial con nombre que el animador mueve y que conduce acciones. Por dentro
   es un canal más (`controls/<id>`), así que hereda claves por cuadro, curvas
   en el Function Editor y la posibilidad de conducir un Smart Bone, sin
   inventar un subsistema paralelo para la cara.
   ═══════════════════════════════════════════════════════════════════════ */
function dzDialSeleccionado() {
  const marcado = $("#rigDialLista")?.querySelector(".rig2-dial.sel");
  return marcado ? marcado.dataset.id : null;
}
async function dzDialNuevo() {
  if (!DZ.doc) return dzSetStatus("Abrí una animación para crear controles");
  const nombre = await dzPromptModal("Control nuevo",
    "nombre del dial — ej. «boca abierta», «ceja izquierda»", "boca abierta");
  if (nombre == null) return dzSetStatus("Control no creado");
  const limpio = String(nombre).trim();
  if (!limpio) return dzSetStatus("El control necesita un nombre");
  const id = limpio.toLowerCase().replace(/\s+/g, "_").replace(/[^\w-]/g, "");
  if (!id) return dzSetStatus("Ese nombre no deja un identificador utilizable");
  if (!DZ.doc.createRigControl(id, { name: limpio, min: 0, max: 1, default: 0 }))
    return dzSetStatus("Ya existe un control con ese nombre");
  dzDialPanelSync(id);
  dzSetStatus("Control «" + limpio + "» creado · movelo y deja clave en el cuadro actual");
}
function dzDialQuitar() {
  const id = dzDialSeleccionado();
  if (!id || !DZ.doc || !DZ.doc.removeRigControl(id)) return dzSetStatus("Elegí un control");
  dzDialPanelSync();
  dzSetStatus("Control quitado · las acciones que conducía quedaron sin conductor");
}
function dzDialPanelSync(seleccionar) {
  const host = $("#rigDialLista"), estado = $("#rigDialEstado");
  if (!host) return;
  const controles = (DZ.doc && DZ.doc.scene.rig.controls) || {};
  const ids = Object.keys(controles);
  const previo = seleccionar || dzDialSeleccionado();
  const num = dzRigCur();
  host.innerHTML = "";
  for (const id of ids) {
    const c = controles[id];
    const fila = document.createElement("div");
    fila.className = "rig2-dial" + (id === previo ? " sel" : "");
    fila.dataset.id = id;
    const valor = DZ.doc.scene.rigControlValue(id, num);
    fila.innerHTML = `<span class="rig2-dial-nombre"></span>
      <input type="range" min="${c.min}" max="${c.max}" step="0.01" value="${valor}">
      <output>${Math.round(valor * 100) / 100}</output>`;
    fila.querySelector(".rig2-dial-nombre").textContent = c.name || id;
    const rango = fila.querySelector("input");
    // arrastrar previsualiza; al soltar queda UNA clave, no cien
    rango.oninput = () => {
      fila.querySelector("output").textContent = Math.round(+rango.value * 100) / 100;
      const canal = DZ.doc.scene.rigChannel(LOW.animation.rigControlPath(id));
      if (canal) canal.keys[Math.max(1, Math.round(num))] = +rango.value;
      dzRigApplyLive(num);
    };
    rango.onchange = () => {
      DZ.doc.setRigControlValue(id, num, +rango.value);
      dzRigApplyLive(num); dzRigOverlayRender();
      dzSetStatus("Clave del control «" + (c.name || id) + "» en el cuadro " + num);
    };
    fila.onpointerdown = (e) => {
      if (e.target.tagName === "INPUT") return;
      host.querySelectorAll(".rig2-dial").forEach((n) => n.classList.remove("sel"));
      fila.classList.add("sel");
    };
    host.appendChild(fila);
  }
  if (estado) estado.textContent = !ids.length ? "sin controles"
    : `${ids.length} ${ids.length === 1 ? "control" : "controles"}`;
  const quitar = $("#rigDialRemove");
  if (quitar) quitar.disabled = !dzDialSeleccionado();
  const nuevo = $("#rigDialNew");
  if (nuevo) nuevo.disabled = !DZ.doc;
}

/* ══ SMART BONES: acciones conducidas por ángulo (§4.3, nivel avanzado) ══════
   El artista dobla el codo, acomoda el brazo UNA vez y lo graba. A partir de
   ahí la corrección se aplica sola, dosificada por el ángulo real del codo, en
   toda la animación. Sin esto hay que arreglar lo mismo cuadro por cuadro.
   ═══════════════════════════════════════════════════════════════════════ */
