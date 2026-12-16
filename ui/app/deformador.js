/* ══ DEFORMADOR: aplicar la curva al dibujo ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* == DEFORMADOR: aplicar la curva al dibujo =================================
   Doblar no es transformar: hay que REESCRIBIR la geometria, punto por punto.
   El original se guarda en `data-defbase` y `dzRigStrip` lo devuelve, asi que
   el doblez nunca se hornea dentro del dibujo guardado — igual que las poses. */

/** El `d` exacto de una forma simple. Se convierte al crear el deformador:
 *  un rect no se puede doblar, un trazo si. */
function dzFormaAPath(el) {
  const n = (a) => +(el.getAttribute(a) || 0);
  switch (el.tagName.toLowerCase()) {
    case "path": return el.getAttribute("d") || "";
    case "line": return `M${n("x1")} ${n("y1")} L${n("x2")} ${n("y2")}`;
    case "polyline": case "polygon": {
      const pts = (el.getAttribute("points") || "").trim().split(/[\s,]+/).map(Number);
      if (pts.length < 4) return "";
      let d = `M${pts[0]} ${pts[1]}`;
      for (let i = 2; i < pts.length - 1; i += 2) d += ` L${pts[i]} ${pts[i + 1]}`;
      return d + (el.tagName.toLowerCase() === "polygon" ? " Z" : "");
    }
    case "circle": {
      const cx = n("cx"), cy = n("cy"), r = n("r");
      return `M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;
    }
    case "ellipse": {
      const cx = n("cx"), cy = n("cy"), rx = n("rx"), ry = n("ry");
      return `M${cx - rx} ${cy} A${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
    }
    case "rect": {
      const x = n("x"), y = n("y"), w = n("width"), h = n("height");
      let rx = el.hasAttribute("rx") ? n("rx") : 0, ry = el.hasAttribute("ry") ? n("ry") : rx;
      rx = Math.min(rx || ry, w / 2); ry = Math.min(ry || rx, h / 2);
      if (!rx && !ry) return `M${x} ${y} H${x + w} V${y + h} H${x} Z`;
      return `M${x + rx} ${y} H${x + w - rx} A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}` +
        ` V${y + h - ry} A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}` +
        ` H${x + rx} A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}` +
        ` V${y + ry} A${rx} ${ry} 0 0 1 ${x + rx} ${y} Z`;
    }
    default: return "";
  }
}

/** Reemplaza una forma por un <path> equivalente, conservando todo lo demas.
 *  Devuelve el path nuevo, o el mismo elemento si ya era path. */
function dzFormaConvertir(el) {
  if (el.tagName.toLowerCase() === "path") return el;
  const d = dzFormaAPath(el);
  if (!d) return null;
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  for (const a of el.attributes)
    if (!["x", "y", "width", "height", "rx", "ry", "cx", "cy", "r",
          "x1", "y1", "x2", "y2", "points"].includes(a.name))
      path.setAttribute(a.name, a.value);
  path.setAttribute("d", d);
  el.replaceWith(path);
  return path;
}

/** Los subpaths de un `d`, cada uno con sus puntos ya aplanados. Se muestrea
 *  con getPointAtLength: lo resuelve el navegador, que sabe leer cualquier
 *  comando —arcos incluidos— mejor que un parser hecho a mano. */
function dzPathAPuntos(d, svg) {
  const tramos = [];
  const partes = String(d).split(/(?=[Mm])/).filter(s => s.trim());
  const medidor = document.createElementNS("http://www.w3.org/2000/svg", "path");
  medidor.style.display = "none";
  svg.appendChild(medidor);
  try {
    for (const parte of partes) {
      medidor.setAttribute("d", parte);
      let largo = 0;
      try { largo = medidor.getTotalLength(); } catch (_) { continue; }
      if (!(largo > 0)) {
        const m = parte.match(/-?[\d.]+/g);
        if (m && m.length >= 2) tramos.push({ pts: [{ x: +m[0], y: +m[1] }], cerrado: false });
        continue;
      }
      // un punto cada ~3 px: por debajo de eso el doblez ya no se ve mejor y
      // el `d` se vuelve enorme
      const n = Math.max(2, Math.min(600, Math.ceil(largo / 3)));
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const q = medidor.getPointAtLength(largo * i / n);
        pts.push({ x: q.x, y: q.y });
      }
      const cerrado = /[Zz]\s*$/.test(parte.trim());
      if (cerrado && pts.length > 1) pts.pop();       // el cierre lo pone la Z
      tramos.push({ pts, cerrado });
    }
  } finally { medidor.remove(); }
  return tramos;
}

function dzPuntosAPath(tramos) {
  const r = (v) => Math.round(v * 100) / 100;
  return tramos.map(({ pts, cerrado }) => {
    if (!pts.length) return "";
    let d = "M" + r(pts[0].x) + " " + r(pts[0].y);
    for (let i = 1; i < pts.length; i++) d += "L" + r(pts[i].x) + " " + r(pts[i].y);
    return d + (cerrado ? "Z" : "");
  }).filter(Boolean).join("");
}

/** Doblа un elemento (o los dibujables de un grupo) con el mapeador dado. */
function dzDeformarElemento(el, mapeador, svg) {
  if (!el || !mapeador) return 0;
  const hijos = el.tagName.toLowerCase() === "g"
    ? [...el.querySelectorAll("path,rect,circle,ellipse,line,polyline,polygon")]
    : [el];
  let tocados = 0;
  for (const hijo of hijos) {
    if (hijo.tagName.toLowerCase() !== "path") continue;   // ya se convirtio al crear
    if (!hijo.hasAttribute("data-defbase")) hijo.setAttribute("data-defbase", hijo.getAttribute("d") || "");
    const base = hijo.getAttribute("data-defbase");
    if (!base) continue;
    const tramos = dzPathAPuntos(base, svg);
    for (const tramo of tramos) tramo.pts = tramo.pts.map(q => mapeador.punto(q));
    hijo.setAttribute("d", dzPuntosAPath(tramos));
    tocados++;
  }
  return tocados;
}
