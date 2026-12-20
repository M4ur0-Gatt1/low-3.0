/* ══ PRINCIPIOS DE ANIMACIÓN AUTOMATIZABLES ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* == PRINCIPIOS DE ANIMACION AUTOMATIZABLES =================================
   Cuatro de los doce se pueden calcular; el resto es criterio y no hay boton
   que lo reemplace. Estos operan sobre las claves que ya pusiste: ninguno
   inventa poses, todos transforman las tuyas. */

/** Los descendientes de una pieza, con su profundidad (hijo 1, nieto 2...). */
function dzRigDescendientes(nodeId) {
  const sc = DZ.doc && DZ.doc.scene;
  if (!sc) return [];
  const salida = [];
  const bajar = (padre, nivel) => {
    for (const n of Object.values(sc.rig.nodes)) {
      if (n.parentId !== padre) continue;
      salida.push({ id: n.id, nivel });
      bajar(n.id, nivel + 1);
    }
  };
  bajar(nodeId, 1);
  return salida;
}

/** ACCION COMPLEMENTARIA Y SUPERPUESTA (5): las partes que cuelgan llegan
 *  TARDE. Se corren las claves de cada descendiente tantos cuadros como su
 *  profundidad, y la cadena deja de moverse en bloque como un robot. */
function dzPrincipioDesfase(cuadros) {
  const node = dzRigPiezaDestino();
  if (!node || !DZ.doc) return dzSetStatus("Eleg\u00ed la pieza de la que cuelga la cadena");
  const paso = Math.max(1, Math.round(cuadros || 1));
  const hijos = dzRigDescendientes(node.id);
  if (!hijos.length) return dzSetStatus("\u00ab" + node.id + "\u00bb no tiene piezas colgando");
  const sc = DZ.doc.scene;
  let movidas = 0;
  for (const { id, nivel } of hijos) {
    const claves = sc.rigNode(id).keys || {};
    const nums = Object.keys(claves).map(Number).filter(Number.isFinite).sort((a, b) => b - a);
    if (!nums.length) continue;
    const copia = {};
    for (const f of nums) copia[f + paso * nivel] = JSON.parse(JSON.stringify(claves[f]));
    DZ.doc.replaceRigKeys(id, copia, "Desfasar la cadena");
    movidas += nums.length;
  }
  dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzTimelineBadges?.(); dzMarkDirty();
  dzSetStatus("Cadena de \u00ab" + node.id + "\u00bb desfasada " + paso + " cuadro" +
    (paso > 1 ? "s" : "") + " por nivel \u00b7 " + movidas + " claves corridas");
}

/** POSE A POSE / BLOCKING (4): todas las claves del tramo pasan a escalon, para
 *  mirar solo las poses sin que la interpolacion las disimule. Volver a suave
 *  las devuelve. */
function dzPrincipioBlocking(prender) {
  const node = dzRigPiezaDestino();
  if (!node || !DZ.doc) return dzSetStatus("Eleg\u00ed una pieza");
  const claves = DZ.doc.scene.rigNode(node.id).keys || {};
  const nums = Object.keys(claves).map(Number).filter(Number.isFinite);
  if (!nums.length) return dzSetStatus("\u00ab" + node.id + "\u00bb no tiene claves todav\u00eda");
  for (const f of nums) {
    const actual = dzRigEaseDe(DZ.doc.scene.rigNode(node.id), f);
    actual.hold = !!prender;
    if (prender) { actual.eo = [1/3, 1/3]; actual.ei = [2/3, 2/3]; }
    DZ.doc.setRigKeyEase(node.id, f, actual);
  }
  dzRigApplyLive(dzRigCur()); dzRigCurvaRender?.(); dzMarkDirty();
  dzSetStatus(prender
    ? "\u00ab" + node.id + "\u00bb en bloques: " + nums.length + " poses secas, sin intermedios"
    : "\u00ab" + node.id + "\u00bb vuelve a interpolar entre poses");
}

/** EXAGERACION (10): amplifica lo que ya animaste. Cada clave se aleja mas de
 *  la pose de reposo; con un factor menor a 1, se acerca (suaviza la actuacion). */
function dzPrincipioExagerar(factor) {
  const node = dzRigPiezaDestino();
  if (!node || !DZ.doc) return dzSetStatus("Eleg\u00ed una pieza");
  const sc = DZ.doc.scene, nodo = sc.rigNode(node.id);
  const claves = nodo.keys || {};
  const nums = Object.keys(claves).map(Number).filter(Number.isFinite);
  if (nums.length < 1) return dzSetStatus("\u00ab" + node.id + "\u00bb no tiene claves para exagerar");
  const k = Number(factor) || 1.25;
  const base = nodo.rest || { x: 0, y: 0, r: 0, sx: 1, sy: 1 };
  const copia = {};
  for (const f of nums) {
    const c = claves[f];
    copia[f] = { ...JSON.parse(JSON.stringify(c)),
      x: (base.x || 0) + ((c.x || 0) - (base.x || 0)) * k,
      y: (base.y || 0) + ((c.y || 0) - (base.y || 0)) * k,
      r: (base.r || 0) + ((c.r || 0) - (base.r || 0)) * k };
  }
  DZ.doc.replaceRigKeys(node.id, copia, k >= 1 ? "Exagerar" : "Suavizar la actuaci\u00f3n");
  dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzMarkDirty();
  dzSetStatus("\u00ab" + node.id + "\u00bb " + (k >= 1 ? "exagerada" : "suavizada") +
    " \u00d7" + k.toFixed(2) + " sobre su reposo \u00b7 " + nums.length + " claves");
}

/** ESTIRAR Y ENCOGER CON VOLUMEN (1): al escalar un eje, el otro compensa, asi
 *  la masa no cambia. Sin esto, estirar infla la pieza en vez de deformarla. */
function dzPrincipioVolumen() {
  DZ.rigVolumen = !DZ.rigVolumen;
  $("#rigVolumen")?.classList.toggle("on", DZ.rigVolumen);
  dzSetStatus(DZ.rigVolumen
    ? "Volumen conservado: al estirar un eje, el otro se encoge solo"
    : "Volumen libre: cada eje se escala por su cuenta");
}
