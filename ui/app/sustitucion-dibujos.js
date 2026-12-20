/* ══ DIBUJOS DE UNA PIEZA: sustitución de dibujo ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* == DIBUJOS DE UNA PIEZA (sustitucion de dibujo) ===========================
   Una mano no rota: se cambia por otra mano. Lo mismo el pie o la boca en la
   sincronia labial. Aca una pieza puede tener varios dibujos y una clave por
   cuadro decide cual se ve. El dibujo NO se interpola: vale desde su clave
   hasta la siguiente. */
function dzRigSlotDe(node) { return node ? "slot:" + node.id : null; }

function dzRigVarsRender() {
  const caja = $("#rigVars");
  if (!caja) return;
  const node = dzRigSelectedNode(), sc = DZ.doc && DZ.doc.scene;
  const frame = dzRigCur();
  const eti = $("#rigVarFrame"); if (eti) eti.textContent = "F" + frame;
  caja.innerHTML = "";
  if (!node || !sc) {
    caja.innerHTML = '<div class="vacio">Eleg\u00ed una pieza para ver sus dibujos.</div>';
    return;
  }
  const slotId = dzRigSlotDe(node), variantes = sc.rigVariants(slotId);
  if (!variantes.length) {
    caja.innerHTML = '<div class="vacio">Esta pieza todav\u00eda no tiene dibujo vinculado.</div>';
    return;
  }
  const activo = sc.rigActiveAttachment(slotId, frame);
  const sw = sc.rigSwitch(slotId), claveAca = sw && sw.keys[frame];
  for (const v of variantes) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "rig2-var" + (activo && activo.id === v.id ? " activo" : "") +
      (claveAca === v.id ? " elegido" : "");
    const pt = document.createElement("span"); pt.className = "pt"; b.appendChild(pt);
    const nom = document.createElement("span"); nom.textContent = v.name || v.elementId;
    b.appendChild(nom);
    const marca = document.createElement("span"); marca.className = "clv";
    marca.textContent = claveAca === v.id ? "clave ac\u00e1" : (activo && activo.id === v.id ? "se ve" : "");
    b.appendChild(marca);
    b.title = "Mostrar \u00ab" + (v.name || v.elementId) + "\u00bb desde F" + frame;
    b.onclick = () => dzRigVarUsar(v.id);
    caja.appendChild(b);
  }
  const pista = $("#rigVarHint");
  if (pista) pista.textContent = variantes.length < 2
    ? "Dibuj\u00e1 otra versi\u00f3n en la mesa, seleccionala y toc\u00e1 Sumar dibujo."
    : "Un clic cambia el dibujo desde este cuadro en adelante, hasta el pr\u00f3ximo cambio.";
}

function dzRigVarUsar(attachmentId) {
  const node = dzRigSelectedNode();
  if (!node || !DZ.doc) return;
  const slotId = dzRigSlotDe(node), frame = dzRigCur();
  if (!DZ.doc.setRigSwitchKey(slotId, frame, attachmentId)) return dzRigVarsRender();
  const a = DZ.doc.scene.rigAttachment(attachmentId);
  dzRigApplyLive(frame); dzRigVarsRender(); dzTimelineBadges(); dzMarkDirty();
  dzSetStatus("Desde F" + frame + ", \u00ab" + node.id + "\u00bb muestra \u00ab" +
    ((a && (a.name || a.elementId)) || attachmentId) + "\u00bb");
}

function dzRigVarAdd() {
  const node = dzRigPiezaDestino();
  if (!node || !DZ.doc) return dzSetStatus("Eleg\u00ed primero la pieza del esqueleto");
  const el = DZ.sel;
  if (!el || !el.id) return dzSetStatus(
    "Seleccion\u00e1 en la mesa el dibujo que quer\u00e9s sumar como otra versi\u00f3n de \u00ab" + node.id + "\u00bb");
  if (el.id === (node.elementId || node.id))
    return dzSetStatus("Ese ya es el dibujo de la pieza \u00b7 seleccion\u00e1 la otra versi\u00f3n");
  const id = DZ.doc.addRigVariant(node.id, el.id, el.id);
  if (!id) return dzSetStatus("No se pudo sumar ese dibujo");
  // la mesa quedo apuntando al dibujo nuevo, que no es una pieza: se vuelve a
  // la pieza para que el panel muestre sus dibujos y se pueda elegir cual va
  dzRigSelectNode(node.id);
  dzRigVarsRender(); dzRigApplyLive(dzRigCur()); dzMarkDirty();
  dzSetStatus("\u00ab" + el.id + "\u00bb sumado a \u00ab" + node.id +
    "\u00bb \u00b7 toc\u00e1lo en la lista para mostrarlo desde un cuadro");
}

function dzRigVarDel() {
  const node = dzRigSelectedNode(), sc = DZ.doc && DZ.doc.scene;
  if (!node || !sc) return;
  const slotId = dzRigSlotDe(node), frame = dzRigCur();
  const activo = sc.rigActiveAttachment(slotId, frame);
  if (!activo) return dzSetStatus("No hay ning\u00fan dibujo elegido");
  if (sc.rigVariants(slotId).length < 2)
    return dzSetStatus("Es el \u00fanico dibujo de la pieza: no se puede quitar");
  const nombre = activo.name || activo.elementId;
  if (!DZ.doc.removeRigVariant(activo.id)) return dzSetStatus("No se pudo quitar ese dibujo");
  dzRigVarsRender(); dzRigApplyLive(frame); dzMarkDirty();
  dzSetStatus("El dibujo «" + nombre + "» salió de las versiones de «" +
    node.id + "» · el dibujo sigue en la mesa");
}

function dzRigVarClear() {
  const node = dzRigSelectedNode();
  if (!node || !DZ.doc) return;
  const frame = dzRigCur();
  if (!DZ.doc.deleteRigSwitchKey(dzRigSlotDe(node), frame))
    return dzSetStatus("En F" + frame + " no hay ning\u00fan cambio de dibujo para borrar");
  dzRigApplyLive(frame); dzRigVarsRender(); dzTimelineBadges(); dzMarkDirty();
  dzSetStatus("F" + frame + " ya no cambia el dibujo de \u00ab" + node.id +
    "\u00bb \u00b7 sigue el del cambio anterior");
}
