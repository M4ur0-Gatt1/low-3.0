/* ══ EDITOR DE CURVAS ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* == EDITOR DE CURVAS =======================================================
   El timing de un tramo, aparte de las poses. Se edita el tramo donde estas
   parado: la manija de SALIDA de la clave anterior y la de ENTRADA de la
   siguiente, igual que un cubic-bezier. Cambiar la curva no toca ni una pose:
   lo unico que cambia es CUANDO pasa lo que ya esta clavado. */
const DZ_EASE_PRESETS = {
  recta: { eo: [1 / 3, 1 / 3], ei: [2 / 3, 2 / 3] },
  suave: { eo: [0.65, 0], ei: [0.35, 1] },
  lento: { eo: [0.6, 0], ei: [0.85, 0.6] },
  frena: { eo: [0.15, 0.4], ei: [0.4, 1] },
  hold:  { eo: [1 / 3, 1 / 3], ei: [2 / 3, 2 / 3], hold: true }
};

/** El tramo que contiene el cuadro actual: la clave de la que se sale y a la
 *  que se llega. null si la pieza no tiene dos claves que lo abracen. */
function dzRigTramo() {
  const node = dzRigSelectedNode();
  if (!node || !DZ.doc) return null;
  const nums = Object.keys(node.keys || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (nums.length < 2) return null;
  const f = dzRigCur();
  let a = null, b = null;
  for (const k of nums) { if (k <= f) a = k; else { b = k; break; } }
  if (a == null) { a = nums[0]; b = nums[1]; }
  else if (b == null) { a = nums[nums.length - 2]; b = nums[nums.length - 1]; }
  return { node, a, b, f: Math.max(a, Math.min(b, f)) };
}

function dzRigEaseDe(node, frame) {
  const e = (node.keys[frame] || {}).ease || {};
  const nx = (m, dx, dy) => Array.isArray(m) && m.length === 2 ? [+m[0], +m[1]] : [dx, dy];
  return { eo: nx(e.eo, 1 / 3, 1 / 3), ei: nx(e.ei, 2 / 3, 2 / 3), hold: !!e.hold };
}

function dzRigCurvaRender() {
  const svg = $("#rigCurva"), quien = $("#rigEaseWho"), pista = $("#rigEaseHint");
  if (!svg) return;
  const tramo = dzRigTramo();
  svg.innerHTML = "";
  const ns = "http://www.w3.org/2000/svg";
  const nodo = (tag, attrs, cls) => {
    const e = document.createElementNS(ns, tag);
    for (const k of Object.keys(attrs)) e.setAttribute(k, attrs[k]);
    if (cls) e.setAttribute("class", cls);
    svg.appendChild(e); return e;
  };

  if (!tramo) {
    if (quien) quien.textContent = "sin claves";
    nodo("rect", { x: 0, y: 0, width: 100, height: 100 }, "ec-marco");
    const txt = nodo("text", { x: 50, y: 54 }, "ec-vacio");
    txt.textContent = "hacen falta dos claves";
    if (pista) pista.textContent = "Pone al menos dos claves en esta pieza y el tramo aparece aca.";
    document.querySelectorAll(".rig2-ease button").forEach(b => b.classList.remove("on"));
    return;
  }

  const node = tramo.node, a = tramo.a, b = tramo.b, f = tramo.f;
  if (quien) quien.textContent = "F" + a + " \u2192 F" + b;
  const ea = dzRigEaseDe(node, a), eb = dzRigEaseDe(node, b);
  // el lienzo va de (0,100) abajo-izquierda a (100,0) arriba-derecha
  const X = v => v * 100, Y = v => 100 - v * 100;
  const p1 = { x: X(ea.eo[0]), y: Y(ea.eo[1]) }, p2 = { x: X(eb.ei[0]), y: Y(eb.ei[1]) };

  nodo("rect", { x: 0, y: 0, width: 100, height: 100 }, "ec-marco");
  nodo("line", { x1: 0, y1: 100, x2: 100, y2: 0 }, "ec-recta");
  if (b > a) {
    const px = X((f - a) / (b - a));
    nodo("line", { x1: px, y1: -8, x2: px, y2: 108 }, "ec-ahora");
  }

  if (ea.hold) {
    nodo("path", { d: "M0 100 L100 100 L100 0" }, "ec-curva");
    if (pista) pista.textContent = "Escalon: la pose se sostiene entera y salta recien en la clave siguiente.";
  } else {
    nodo("line", { x1: 0, y1: 100, x2: p1.x, y2: p1.y }, "ec-brazo");
    nodo("line", { x1: 100, y1: 0, x2: p2.x, y2: p2.y }, "ec-brazo");
    nodo("path", { d: "M0 100 C" + p1.x + " " + p1.y + " " + p2.x + " " + p2.y + " 100 0" }, "ec-curva");
    nodo("circle", { cx: 0, cy: 100, r: 3 }, "ec-ancla");
    nodo("circle", { cx: 100, cy: 0, r: 3 }, "ec-ancla");
    [["eo", p1, a], ["ei", p2, b]].forEach(par => {
      const cual = par[0], punto = par[1], frame = par[2];
      nodo("circle", { cx: punto.x, cy: punto.y, r: 4.5 }, "ec-manija");
      const hit = nodo("circle", { cx: punto.x, cy: punto.y, r: 11 }, "ec-hit");
      hit.onpointerdown = ev => dzRigCurvaDrag(ev, frame, cual);
    });
    if (pista) pista.textContent = "Arrastra las manijas para cambiar el timing sin tocar las poses.";
  }

  // CARTA DE TIEMPOS: donde cae cada cuadro intermedio dentro del recorrido.
  // Es el arco del TIMING, la reglita de toda la vida: marcas amontonadas =
  // ahi va lento, marcas separadas = ahi va rapido. La curva de arriba dice la
  // misma verdad, pero esto se lee de un vistazo y en cuadros reales.
  nodo("line", { x1: 0, y1: 122, x2: 100, y2: 122 }, "ec-carta-eje");
  const easeT = LOW.animation.rigEaseT;
  for (let f = a; f <= b; f++) {
    const avance = (b > a) ? (f - a) / (b - a) : 0;
    const donde = ea.hold ? (f >= b ? 1 : 0) : easeT(avance, node.keys[a]?.ease, node.keys[b]?.ease);
    const x = Math.max(0, Math.min(1, donde)) * 100;
    const extremo = f === a || f === b;
    nodo("line", { x1: x, y1: extremo ? 114 : 117, x2: x, y2: extremo ? 130 : 127 },
      "ec-carta-m" + (extremo ? " extremo" : "") + (f === tramo.f ? " ahora" : ""));
  }
  const leyenda = nodo("text", { x: 50, y: 141 }, "ec-carta-txt");
  leyenda.textContent = (b - a + 1) + " cuadros \u00b7 juntas = lento";

  const cual = ea.hold ? "hold" : dzRigPresetDe(ea, eb);
  document.querySelectorAll(".rig2-ease button").forEach(x => x.classList.toggle("on", x.dataset.ease === cual));
}

/** Que preset coincide con las manijas actuales, si alguno. */
function dzRigPresetDe(ea, eb) {
  const cerca = (u, v) => Math.abs(u - v) < 0.02;
  for (const nombre of Object.keys(DZ_EASE_PRESETS)) {
    const v = DZ_EASE_PRESETS[nombre];
    if (v.hold) continue;
    if (cerca(ea.eo[0], v.eo[0]) && cerca(ea.eo[1], v.eo[1]) &&
        cerca(eb.ei[0], v.ei[0]) && cerca(eb.ei[1], v.ei[1])) return nombre;
  }
  return null;
}

function dzRigCurvaDrag(e, frame, cual) {
  e.preventDefault(); e.stopPropagation();
  const svg = $("#rigCurva"), node = dzRigSelectedNode();
  if (!svg || !node) return;
  const pointerId = e.pointerId;
  const punto = ev => {                       // pantalla -> 0..1 del lienzo
    // getScreenCTM y no una regla de tres sobre la caja: el viewBox se ajusta
    // con preserveAspectRatio, asi que sobran margenes que la regla ignora.
    const m = svg.getScreenCTM();
    let vx, vy;
    if (m) {
      const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
      const local = pt.matrixTransform(m.inverse()); vx = local.x; vy = local.y;
    } else {
      const caja = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
      vx = vb.x + (ev.clientX - caja.left) / caja.width * vb.width;
      vy = vb.y + (ev.clientY - caja.top) / caja.height * vb.height;
    }
    // x se queda dentro del tramo o la curva deja de ser funcion del tiempo;
    // y puede pasarse de 0..1: eso es el rebote, y es deseable.
    return [Math.max(0, Math.min(1, vx / 100)),
            Math.max(-0.6, Math.min(1.6, (100 - vy) / 100))];
  };
  const mover = ev => {
    if (ev.pointerId !== pointerId) return;
    const actual = dzRigEaseDe(node, frame);
    actual[cual] = punto(ev);
    DZ.doc.setRigKeyEase(node.id, frame, actual);
    dzRigCurvaRender(); dzRigApplyLive(dzRigCur());
  };
  const soltar = ev => {
    if (ev.pointerId !== pointerId) return;
    document.removeEventListener("pointermove", mover);
    document.removeEventListener("pointerup", soltar);
    const v = dzRigEaseDe(node, frame)[cual];
    dzSetStatus("Curva de \u00ab" + node.id + "\u00bb en F" + frame + ": " +
      (cual === "eo" ? "salida" : "entrada") + " " + v[0].toFixed(2) + ", " + v[1].toFixed(2));
    dzMarkDirty();
  };
  document.addEventListener("pointermove", mover);
  document.addEventListener("pointerup", soltar);
}

function dzRigEasePreset(nombre) {
  const tramo = dzRigTramo();
  if (!tramo) return dzSetStatus("Pone dos claves en esta pieza para tener un tramo que curvar");
  const v = DZ_EASE_PRESETS[nombre];
  if (!v) return;
  const node = tramo.node, a = tramo.a, b = tramo.b;
  const ea = dzRigEaseDe(node, a); ea.eo = v.eo; ea.hold = !!v.hold;
  const eb = dzRigEaseDe(node, b); eb.ei = v.ei;
  DZ.doc.setRigKeyEase(node.id, a, ea);
  DZ.doc.setRigKeyEase(node.id, b, eb);
  dzRigCurvaRender(); dzRigApplyLive(dzRigCur()); dzMarkDirty();
  const comoSuena = { recta: "velocidad pareja", suave: "arranca y termina despacio",
    lento: "arranca despacio", frena: "llega despacio", hold: "sostiene y salta" };
  dzSetStatus("F" + a + " \u2192 F" + b + " de \u00ab" + node.id + "\u00bb: " + comoSuena[nombre]);
}
