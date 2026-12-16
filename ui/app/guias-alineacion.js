/* ══ GUÍAS DE ALINEACIÓN DINÁMICAS (estilo Illustrator) ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ GUÍAS DE ALINEACIÓN DINÁMICAS (estilo Illustrator) ══════════════════
   Mientras arrastrás, si un borde o el centro de lo que movés queda casi a la
   altura del de otro objeto, se imanta y aparece la línea de alineación. Es
   distinto de las guías fijas (las que se tiran de la regla): estas viven solo
   durante el gesto y salen de los objetos mismos. */
const DZ_ALIGN_PX = 6;          // tolerancia EN PANTALLA: no cambia con el zoom
DZ.alignLines = [];

/** Referencias de alineación de todo lo que NO se está moviendo: bordes y
 *  centro de cada objeto, más los bordes y el centro del lienzo. */
function dzAlignRefs(excluir) {
  const svg = $("#dzCanvas") && $("#dzCanvas").querySelector(":scope > svg");
  if (!svg) return { xs: [], ys: [] };
  const fuera = new Set(excluir || []);
  const xs = [], ys = [];
  const vb = (svg.getAttribute("viewBox") || "0 0 1080 1080").split(/\s+/).map(Number);
  // el lienzo también alinea (bordes y centro), como la mesa de trabajo de Illustrator
  xs.push({ v: vb[0], tipo: "lienzo" }, { v: vb[0] + vb[2] / 2, tipo: "lienzo" },
          { v: vb[0] + vb[2], tipo: "lienzo" });
  ys.push({ v: vb[1], tipo: "lienzo" }, { v: vb[1] + vb[3] / 2, tipo: "lienzo" },
          { v: vb[1] + vb[3], tipo: "lienzo" });
  for (const n of svg.children) {
    if (fuera.has(n) || DZ_SKIP_TAGS.includes(n.tagName.toLowerCase())) continue;
    if (n.classList && (n.classList.contains("dz-onion") || n.classList.contains("dz-penui"))) continue;
    if (n.getAttribute("display") === "none") continue;
    const b = n.getBoundingClientRect();
    if (!b.width && !b.height) continue;
    const p1 = dzToUser(b.left, b.top), p2 = dzToUser(b.right, b.bottom);
    xs.push({ v: p1.x, tipo: "obj", y1: p1.y, y2: p2.y },
            { v: (p1.x + p2.x) / 2, tipo: "obj", y1: p1.y, y2: p2.y },
            { v: p2.x, tipo: "obj", y1: p1.y, y2: p2.y });
    ys.push({ v: p1.y, tipo: "obj", x1: p1.x, x2: p2.x },
            { v: (p1.y + p2.y) / 2, tipo: "obj", x1: p1.x, x2: p2.x },
            { v: p2.y, tipo: "obj", x1: p1.x, x2: p2.x });
  }
  return { xs, ys };
}

/** Corrige (dx,dy) para que la selección quede alineada con algo. Devuelve el
 *  ajuste y las líneas a dibujar. La tolerancia se mide en PÍXELES de pantalla
 *  para que imantar cueste lo mismo con cualquier zoom. */
function dzAlignAdjust(bounds, refs, dx, dy) {
  const tol = DZ_ALIGN_PX / (DZ.zoom || 1);
  const lineas = [];
  let ax = 0, ay = 0, mejorX = tol, mejorY = tol;
  const bordesX = [bounds.x1 + dx, (bounds.x1 + bounds.x2) / 2 + dx, bounds.x2 + dx];
  const bordesY = [bounds.y1 + dy, (bounds.y1 + bounds.y2) / 2 + dy, bounds.y2 + dy];
  for (const b of bordesX) for (const r of refs.xs) {
    const d = Math.abs(r.v - b);
    if (d < mejorX) { mejorX = d; ax = r.v - b; }
  }
  for (const b of bordesY) for (const r of refs.ys) {
    const d = Math.abs(r.v - b);
    if (d < mejorY) { mejorY = d; ay = r.v - b; }
  }
  // recalcular con el ajuste puesto, para dibujar solo las que quedaron exactas
  for (const b of bordesX) for (const r of refs.xs) {
    if (Math.abs(r.v - (b + ax)) < 0.01) {
      const y1 = Math.min(r.y1 ?? bounds.y1 + dy + ay, bounds.y1 + dy + ay);
      const y2 = Math.max(r.y2 ?? bounds.y2 + dy + ay, bounds.y2 + dy + ay);
      lineas.push({ axis: "v", v: r.v, a: y1, b: y2 });
    }
  }
  for (const b of bordesY) for (const r of refs.ys) {
    if (Math.abs(r.v - (b + ay)) < 0.01) {
      const x1 = Math.min(r.x1 ?? bounds.x1 + dx + ax, bounds.x1 + dx + ax);
      const x2 = Math.max(r.x2 ?? bounds.x2 + dx + ax, bounds.x2 + dx + ax);
      lineas.push({ axis: "h", v: r.v, a: x1, b: x2 });
    }
  }
  return { ax, ay, lineas };
}

/** Dibuja las líneas de alineación del gesto en curso. */
function dzAlignRender(lineas) {
  let box = $("#dzAlignLayer");
  if (!box) {
    box = document.createElement("div");
    box.id = "dzAlignLayer";
    box.className = "dz-alignlines";
    $("#dzCanvas").appendChild(box);
  }
  if (!lineas || !lineas.length) { box.innerHTML = ""; return; }
  const svg = $("#dzCanvas").querySelector(":scope > svg");
  const cv = $("#dzCanvas").getBoundingClientRect();
  const vistos = new Set();
  box.innerHTML = lineas.map(L => {
    const clave = L.axis + ":" + Math.round(L.v * 10);
    if (vistos.has(clave)) return "";
    vistos.add(clave);
    // de coordenadas de usuario a píxeles de pantalla, con el mismo camino que
    // usa el resto del editor (respeta zoom, paneo y rotación de vista)
    const p1 = dzFromUser(L.axis === "v" ? L.v : L.a, L.axis === "v" ? L.a : L.v);
    const p2 = dzFromUser(L.axis === "v" ? L.v : L.b, L.axis === "v" ? L.b : L.v);
    if (!p1 || !p2) return "";
    const x1 = p1.x - cv.left, y1 = p1.y - cv.top, x2 = p2.x - cv.left, y2 = p2.y - cv.top;
    const largo = Math.hypot(x2 - x1, y2 - y1);
    const ang = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
    return `<i style="left:${x1}px;top:${y1}px;width:${largo}px;transform:rotate(${ang}deg)"></i>`;
  }).join("");
  void svg;
}

function dzAlignClear() {
  const box = $("#dzAlignLayer");
  if (box) box.innerHTML = "";
  DZ.alignLines = [];
}
