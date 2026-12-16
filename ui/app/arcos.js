/* ══ ARCOS: la trayectoria de una pieza ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* == ARCOS: la trayectoria de una pieza ====================================
   El septimo principio. Los movimientos vivos describen curvas, no rectas, y
   la unica forma de corregir un arco es verlo: se dibuja por donde pasa el
   pivote de la pieza en cada cuadro del tramo, con los cuadros clave marcados.

   Los puntos muy juntos son cuadros lentos y los separados, rapidos: el mismo
   dibujo cuenta el arco Y el espaciado. */

/** Los puntos por donde pasa una pieza, cuadro a cuadro, en el tramo activo. */

function dzRigArcoPuntos(nodeId) {
  const sc = DZ.doc && DZ.doc.scene, node = sc && sc.rigNode(nodeId);
  if (!node) return [];
  const r = sc.playRange();
  // Se sigue el EXTREMO de la pieza, no su pivote: el pivote de un brazo es el
  // hombro y no se mueve cuando el brazo rota — el arco lo describe la punta.
  let ancla = node.tail;
  if (!ancla) {
    const hijo = Object.values(sc.rig.nodes).find(n => n.parentId === node.id && n.pivot);
    ancla = hijo ? hijo.pivot : null;
  }
  if (!ancla) {
    const svg = $("#dzCanvas")?.querySelector(":scope > svg");
    const el = svg && svg.querySelector("#" + CSS.escape(node.elementId || node.id));
    try { const b = el && el.getBBox();
      if (b) ancla = { x: b.x + b.width / 2, y: b.y + b.height / 2 }; } catch (_) { /* sin caja */ }
  }
  if (!ancla) ancla = node.pivot || node.head || { x: 0, y: 0 };
  const claves = new Set(Object.keys(node.keys || {}).map(Number));
  const salida = [];
  for (let f = r.in; f <= r.out; f++) {
    const w = sc.rigWorldPoint(nodeId, f, ancla);
    salida.push({ f, x: w.x, y: w.y, clave: claves.has(f) });
  }
  return salida;
}

function dzRigArcoDibujar(get, node, cv, num) {
  const puntos = dzRigArcoPuntos(node.id);
  if (puntos.length < 2) return;
  const enPantalla = puntos.map(q => {
    const s = dzFromUser(q.x, q.y);
    return s && { ...q, sx: s.x - cv.left, sy: s.y - cv.top };
  }).filter(Boolean);
  if (enPantalla.length < 2) return;
  // ¿se movio de verdad? un pivote quieto no tiene arco que mostrar
  const dx = Math.max(...enPantalla.map(q => q.sx)) - Math.min(...enPantalla.map(q => q.sx));
  const dy = Math.max(...enPantalla.map(q => q.sy)) - Math.min(...enPantalla.map(q => q.sy));
  if (dx < 2 && dy < 2) return;

  get("arco", "polyline", { points: enPantalla.map(q => q.sx + "," + q.sy).join(" ") }, "dz-rig-arco");
  for (const q of enPantalla) {
    get("arcp:" + q.f, "circle", { cx: q.sx, cy: q.sy, r: q.clave ? 3.6 : 2 },
      "dz-rig-arco-p" + (q.clave ? " clave" : "") + (q.f === num ? " ahora" : ""));
  }
}

/** Prende o apaga la trayectoria. */
function dzRigArcoToggle() {
  DZ.rigArco = !DZ.rigArco;
  $("#rigArco")?.classList.toggle("on", DZ.rigArco);
  dzRigOverlayRender();
  const node = dzRigSelectedNode();
  dzSetStatus(!DZ.rigArco ? "Arco oculto"
    : (node ? "Arco de \u00ab" + node.id + "\u00bb \u00b7 los puntos juntos son cuadros lentos, los separados r\u00e1pidos"
            : "Eleg\u00ed una pieza para ver su arco"));
}

/** Cuanto se aparta la trayectoria de una curva suave: sirve para saber si el
 *  arco quedo quebrado antes y despues de suavizarlo. */
function dzRigArcoQuiebre(nodeId) {
  const puntos = dzRigArcoPuntos(nodeId);
  if (puntos.length < 3) return 0;
  let suma = 0;
  for (let i = 1; i < puntos.length - 1; i++) {
    const a = puntos[i - 1], b = puntos[i], c = puntos[i + 1];
    // distancia del punto del medio a la recta entre sus vecinos
    const vx = c.x - a.x, vy = c.y - a.y, largo = Math.hypot(vx, vy) || 1;
    suma += Math.abs((b.x - a.x) * vy - (b.y - a.y) * vx) / largo;
  }
  return +(suma / (puntos.length - 2)).toFixed(2);
}
