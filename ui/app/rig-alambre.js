/* ══ RIG DIBUJANDO EL ALAMBRE ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* == RIG DIBUJANDO EL ALAMBRE ==============================================
   El camino corto para armar un muñeco: dibujás el monigote de alambre encima
   del personaje —hueso por hueso, como quien traza un esqueleto— y después el
   programa reparte el dibujo entre esos huesos.

   Antes había que ir pieza por pieza: elegirla, ponerle el pivote, decirle de
   quién cuelga y vincularla. Con veinte piezas eso son ochenta pasos, y por eso
   armar un personaje no se podía. Acá el alambre YA dice todo eso: dónde están
   las articulaciones, de quién cuelga cada parte y qué pedazo del dibujo le
   toca a cada hueso. */

/** Distancia de un punto al segmento de un hueso. */
function dzDistanciaASegmento(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const largo2 = vx * vx + vy * vy;
  if (largo2 < 1e-9) return Math.hypot(px - ax, py - ay);
  let u = ((px - ax) * vx + (py - ay) * vy) / largo2;
  u = Math.max(0, Math.min(1, u));
  return Math.hypot(px - (ax + vx * u), py - (ay + vy * u));
}

/** Los puntos con los que se mide una pieza: el centro y las esquinas de su
 *  caja. Con el centro solo, una pieza larga y torcida —un brazo en diagonal—
 *  puede quedar más cerca del hueso equivocado. */
function dzPuntosDeMuestra(el) {
  let b = null;
  try { b = el.getBBox(); } catch (_) { return []; }
  if (!b || (!b.width && !b.height)) return [];
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const locales = [
    { x: cx, y: cy },
    { x: b.x + b.width * 0.25, y: b.y + b.height * 0.25 },
    { x: b.x + b.width * 0.75, y: b.y + b.height * 0.25 },
    { x: b.x + b.width * 0.25, y: b.y + b.height * 0.75 },
    { x: b.x + b.width * 0.75, y: b.y + b.height * 0.75 },
  ];
  // getBBox() devuelve coordenadas LOCALES. Los huesos viven en el sistema de
  // la raíz SVG; comparar ambos sin convertir hacía que una pieza agrupada,
  // escalada o girada se repartiera al hueso equivocado. getCTM incluye toda
  // la cadena de grupos pero no el zoom CSS de la interfaz.
  const root = el.ownerSVGElement, matrix = el.getCTM?.();
  if (!root || !matrix) return locales;
  return locales.map(p => {
    const point = root.createSVGPoint(); point.x = p.x; point.y = p.y;
    const world = point.matrixTransform(matrix);
    return { x:world.x, y:world.y };
  });
}

/** Reparte el dibujo entre los huesos ya dibujados: cada pieza va al hueso que
 *  le pasa más cerca. Es la operación que convierte un alambre en un rig. */
function dzRigRepartirDibujo() {
  if (!DZ.doc) return dzSetStatus("Abr\u00ed una animaci\u00f3n primero");
  const sc = DZ.doc.scene; if (typeof dzRigAlambreDerivar === "function") dzRigAlambreDerivar(DZ.doc);
  const huesos = Object.values(sc.rig.nodes).filter(n => n.head && n.tail);
  if (!huesos.length) return dzSetStatus(
    "Primero dibuj\u00e1 el alambre: Construir \u2192 Crear hueso, y arrastr\u00e1 desde cada articulaci\u00f3n");

  // Se lee la mesa, pero la mesa puede estar a medio repintar —crear huesos
  // dispara un repintado— y entonces la busqueda no encontraria nada y el
  // reparto fallaria en silencio. Si el dibujo tiene contenido y la mesa no,
  // se la pone al dia antes de mirar.
  const svg = $("#dzCanvas")?.querySelector(":scope > svg");
  const delDibujo = DZ.doc.drawing?.content || "";
  if (svg && !dzCompositionElements(svg).length && delDibujo) dzCanvasSet(delDibujo);

  const piezas = dzRigDrawableElements();
  if (!piezas.length) return dzSetStatus(delDibujo
    ? "El dibujo tiene contenido pero la mesa está vacía · cambiá de cuadro y volvé"
    : "No encuentro piezas de dibujo en la mesa");

  // Los vínculos existentes no se pisan. Cada hueso rígido recibe una sola
  // pieza: asignar varias al mismo hueso reemplazaba silenciosamente las
  // anteriores y después sólo se movía la última.
  const tomados = new Set(Object.values(sc.rig.nodes).map(n => n.elementId).filter(Boolean));
  const huesosTomados = new Set(huesos.filter(n => n.elementId).map(n => n.id));
  // el largo del alambre da la escala: una pieza más lejos que eso no es del
  // muñeco (un fondo, una nota al margen) y se deja afuera
  const largoTotal = huesos.reduce((s, n) =>
    s + Math.hypot(n.tail.x - n.head.x, n.tail.y - n.head.y), 0);
  const alcance = Math.max(40, (largoTotal / huesos.length) * 1.6);

  let asignadas = 0; const lejos = [];    // con nombre: <<quedaron 3>> no dice cual
  const reparto = [];
  const candidatos = [];
  for (const el of piezas) {
    if (!el.id) el.id = dzUniqueId("pieza_");
    if (tomados.has(el.id)) continue;
    const muestras = dzPuntosDeMuestra(el);
    if (!muestras.length) continue;
    let mejorD = Infinity;
    for (const n of huesos) {
      if (huesosTomados.has(n.id)) continue;
      // se suma la distancia de todas las muestras: gana el hueso que le pasa
      // más cerca en conjunto, no el que roza una esquina
      let suma = 0;
      for (const m of muestras)
        suma += dzDistanciaASegmento(m.x, m.y, n.head.x, n.head.y, n.tail.x, n.tail.y);
      const d = suma / muestras.length;
      mejorD = Math.min(mejorD, d);
      if (d <= alcance) candidatos.push({ el, hueso:n, distancia:d });
    }
    if (mejorD > alcance) { lejos.push(el.id); continue; }
  }

  // Emparejamiento voraz global: primero se asegura la pareja más clara de
  // toda la figura; luego se retiran esa pieza y ese hueso. Es más estable que
  // decidir pieza por pieza según el orden del SVG.
  candidatos.sort((a, b) => a.distancia - b.distancia);
  for (const par of candidatos) {
    if (tomados.has(par.el.id) || huesosTomados.has(par.hueso.id)) continue;
    if (!DZ.doc.bindRigElement(par.hueso.id, par.el.id)) continue;
    tomados.add(par.el.id); huesosTomados.add(par.hueso.id); asignadas++;
    reparto.push(par.el.id + " \u2192 " + par.hueso.id);
  }

  dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender(); dzMarkDirty();
  if (!asignadas) return dzSetStatus(lejos.length
    ? "Ninguna pieza cay\u00f3 cerca del alambre \u00b7 mov\u00e9 los huesos encima del personaje (Construir \u2192 Editar) y volv\u00e9 a Repartir"
    : "Todas las piezas ya ten\u00edan hueso");
  dzSetStatus(asignadas + (asignadas === 1 ? " pieza repartida" : " piezas repartidas") +
    " entre " + huesos.length + " huesos, sin reemplazar vínculos" +
    (lejos.length ? " \u00b7 sin hueso: " + lejos.slice(0, 3).join(", ") + (lejos.length > 3 ? " y " + (lejos.length - 3) + " m\u00e1s" : "") + " \u00b7 acercales un hueso, o eleg\u00ed la pieza y el hueso y toc\u00e1 Vincular" : "") +
    " \u00b7 pas\u00e1 a Probar antes de animar");
  return reparto;
}

/** Pincel de ancho fijo: el trazo sale parejo de punta a punta. */
function dzAnchoFijoToggle() {
  DZ.anchoFijo = !DZ.anchoFijo;
  $("#dzAnchoFijo")?.classList.toggle("on", DZ.anchoFijo); $("#dzAnchoFijo")?.setAttribute("aria-pressed",String(DZ.anchoFijo));
  try { dzPrefsStorage().setItem("low.anchoFijo", DZ.anchoFijo ? "1" : "0"); } catch (_) { /* sin storage */ }
  dzSetStatus(DZ.anchoFijo
    ? "Pincel de ancho fijo: el trazo sale parejo, sin seguir la presi\u00f3n"
    : "Pincel sensible a la presi\u00f3n: el trazo engorda y adelgaza con el l\u00e1piz");
}
