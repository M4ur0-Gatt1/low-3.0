/* ══ INTERCALADO: el cuadro intermedio, con IA y vectorial ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ 🪄 intercalado: genera el cuadro intermedio entre el actual y el
   siguiente interpolando los elementos que coinciden (por orden y tipo):
   posición, tamaño, colores, opacidad, transform y trazados compatibles ══ */
function dzLerp(a, b, t) { return a + (b - a) * t; }
function dzLerpColor(a, b, t) {
  const pa = dzHex(a), pb = dzHex(b);
  if (!pa || !pb) return t < 0.5 ? a : b;
  const na = parseInt(pa.slice(1), 16), nb = parseInt(pb.slice(1), 16);
  const r = Math.round(dzLerp(na >> 16, nb >> 16, t));
  const g = Math.round(dzLerp((na >> 8) & 255, (nb >> 8) & 255, t));
  const bl = Math.round(dzLerp(na & 255, nb & 255, t));
  return "#" + ((r << 16) | (g << 8) | bl).toString(16).padStart(6, "0");
}
/* interpola dos strings numéricos con la MISMA estructura (d de path, points,
   transform): si los no-números difieren, devuelve null */
function dzLerpNums(a, b, t) {
  const rx = /-?[\d.]+(?:e-?\d+)?/g;
  if (a.replace(rx, "#") !== b.replace(rx, "#")) return null;
  const nb = (b.match(rx) || []).map(Number);
  let i = 0;
  return a.replace(rx, (m) => {
    const v = dzLerp(parseFloat(m), nb[i++], t);
    return String(Math.round(v * 100) / 100);
  });
}
const DZ_TWEEN_NUM = ["x", "y", "cx", "cy", "r", "rx", "ry", "width", "height",
                      "x1", "y1", "x2", "y2", "font-size", "stroke-width", "opacity"];
const DZ_TWEEN_COL = ["fill", "stroke"];
const DZ_TWEEN_STR = ["d", "points", "transform"];
/* ── INBETWEEN VECTORIAL (morphing de contornos, estilo Toon Boom) ──────────
   Re-muestrea un path `d` en N puntos equiespaciados por longitud (funciona en
   paths desconectados del DOM) para poder MORPHEAR dos dibujos DISTINTOS: sin
   esto, la interpolación solo servía entre trazados de estructura idéntica. */
function dzSamplePathD(d, N) {
  const p = document.createElementNS(SVGNS, "path");
  p.setAttribute("d", d);
  let L; try { L = p.getTotalLength(); } catch (e) { return null; }
  if (!L) return null;
  const out = [];
  for (let i = 0; i < N; i++) {
    const pt = p.getPointAtLength(L * i / (N - 1));
    out.push([pt.x, pt.y]);
  }
  return out;
}
/* morphea el atributo d de AB en el instante t re-muestreando ambos a N puntos.
   Corrige el sentido del recorrido (si está invertido, la interpolación cruzaría
   fea) quedándose con la orientación de menor distancia total. */
function dzMorphD(da, db, t, N) {
  N = N || 64;
  const pa = dzSamplePathD(da, N), pb = dzSamplePathD(db, N);
  if (!pa || !pb) return null;
  const dist = (A, B) => { let s = 0; for (let i = 0; i < N; i++) s += Math.hypot(A[i][0] - B[i][0], A[i][1] - B[i][1]); return s; };
  const pbRev = [...pb].reverse();
  const B = dist(pa, pb) <= dist(pa, pbRev) ? pb : pbRev;
  const pts = [];
  for (let i = 0; i < N; i++)
    pts.push([Math.round(dzLerp(pa[i][0], B[i][0], t) * 100) / 100,
              Math.round(dzLerp(pa[i][1], B[i][1], t) * 100) / 100]);
  return dzSmoothPath(pts);
}
function dzTweenEl(a, b, t) {
  const out = a.cloneNode(true);
  DZ_TWEEN_NUM.forEach(k => {
    const va = a.getAttribute(k), vb = b.getAttribute(k);
    if (va !== null && vb !== null && va !== vb)
      out.setAttribute(k, String(Math.round(dzLerp(parseFloat(va), parseFloat(vb), t) * 100) / 100));
  });
  DZ_TWEEN_COL.forEach(k => {
    const va = a.getAttribute(k), vb = b.getAttribute(k);
    if (va && vb && va !== vb) out.setAttribute(k, dzLerpColor(va, vb, t));
  });
  DZ_TWEEN_STR.forEach(k => { const va = a.getAttribute(k), vb = b.getAttribute(k);
    if (k === "transform" && (va || vb) && va !== vb && typeof dzTweenTransform === "function") return out.setAttribute(k, dzTweenTransform(va, vb, t));   // lo movido con la flecha deja un matrix(…) y la clave anterior no tiene transform: ver animation/interpolar-transform.js
    if (va && vb && va !== vb) {
      let v = dzLerpNums(va, vb, t);
      // estructura distinta + es un path  MORPH real por re-muestreo (inbetween)
      if (!v && k === "d") v = dzMorphD(va, vb, t);
      if (v) out.setAttribute(k, v);
    }
  });
  // recursivo en hijos que coinciden (grupos, brush)
  const ka = [...out.children], kb = [...b.children];
  for (let i = 0; i < Math.min(ka.length, kb.length); i++)
    if (ka[i].tagName === kb[i].tagName)
      ka[i].replaceWith(dzTweenEl(ka[i], kb[i], t));
  return out;
}
/* construye el SVG interpolado entre el cuadro actual (A) y el siguiente (B)
   en el instante t (0..1). Devuelve {svg, matched} o null. */
function dzTweenBuild(svgA, svgB, t) {
  const ca = [...svgA.children].filter(n => !DZ_SKIP_TAGS.includes(n.tagName.toLowerCase())
    && !(n.classList && n.classList.contains("dz-onion")));
  const cb = [...svgB.children].filter(n => !DZ_SKIP_TAGS.includes(n.tagName.toLowerCase()));
  const mid = svgA.cloneNode(false);
  [...svgA.children].forEach(n => {
    if (DZ_SKIP_TAGS.includes(n.tagName.toLowerCase())) mid.appendChild(n.cloneNode(true));
  });
  // emparejar AB: primero por id (aunque cambie el orden), luego por posición
  const usedB = new Set();
  const partner = (a, i) => {
    if (a.id) {
      const byId = cb.find((n, j) => !usedB.has(j) && n.id === a.id && n.tagName === a.tagName);
      if (byId) { usedB.add(cb.indexOf(byId)); return byId; }
    }
    if (cb[i] && !usedB.has(i) && cb[i].tagName === a.tagName) { usedB.add(i); return cb[i]; }
    return null;
  };
  let matched = 0;
  for (let i = 0; i < ca.length; i++) {
    const b = partner(ca[i], i);
    if (b) { mid.appendChild(dzTweenEl(ca[i], b, t)); matched++; }
    else mid.appendChild(ca[i].cloneNode(true));    // sin par: queda como en A
  }
  mid.classList.remove("dz-sel");
  return { svg: mid.outerHTML.replace(/ class=""/g, ""), matched };
}
/* 🪄 modal: cuántos intermedios y con qué curva (interpolación de OpenToonz) */
function dzTweenModal() {
  if (!DZ.doc && !DZ.anim) return;
  // con el modelo, dzTweenRun verifica él mismo si hay un dibujo siguiente
  if (!DZ.doc && !DZ.anim.frames[DZ.anim.idx + 1])
    return sysMsg("🪄 No hay cuadro siguiente — el intercalado va ENTRE dos cuadros (pará en el primero de los dos)");
  openModal(`<h2>🪄 Intercalar (inbetween)</h2>
    <div class="sub">Genera los cuadros intermedios entre ESTE dibujo y el siguiente.
    Interpola posición, tamaño y color, y MORPHEA los contornos aunque sean dibujos
    distintos (re-muestreo estilo Toon Boom). Emparejá las capas por nombre (mismo
    id en los dos cuadros) para que morpheen los trazos correctos.</div>
    <div class="dz-style-row">
      <span class="dz-hint">Cantidad</span>
      <input type="number" id="twN" class="dz-win" value="1" min="1" max="8">
      <span class="dz-hint">Curva</span>
      <select id="twEase" class="langsel">
        <option value="linear">Lineal (ritmo parejo)</option>
        <option value="in">Ease in (arranca lento)</option>
        <option value="out">Ease out (frena suave)</option>
        <option value="inout" selected>Ease in-out (natural)</option>
      </select>
    </div>
    <div class="m-actions">
      <button class="ghost" id="mCancel">Cancelar</button>
      <button class="primary" id="twGo">🪄 Intercalar</button>
    </div>`);
  $("#mCancel").onclick = closeModal;
  $("#twGo").onclick = () => {
    const n = Math.max(1, Math.min(8, +$("#twN").value || 1));
    const ease = $("#twEase").value;
    closeModal();
    dzTweenRun(n, ease);
  };
}
async function dzTweenRun(n, ease) {
  // Modelo nuevo: intercalar crea dibujos intermedios EN MEMORIA y los expone
  // entre el dibujo actual y el siguiente distinto, sin tocar el disco. Todo
  // queda en UNA sola entrada de historial (Ctrl+Z revierte el intercalado).
  if (DZ.doc) {
    dzDocCommit();
    const doc = DZ.doc, sc = doc.scene, ly = doc.layer, lv = doc.level;
    if (!ly || !lv || ly.locked) return dzSetStatus("Capa bloqueada o sin capa activa");
    const f0 = doc.frame;
    const dwA = sc.drawingAt(doc.layerId, f0);
    if (!dwA) return dzSetStatus("El frame actual está vacío: no hay de dónde intercalar");
    let f1 = null, dwB = null;
    for (let f = f0 + 1; f <= (sc.lastFrame() || 1) + 1; f++) {
      const d = sc.drawingAt(doc.layerId, f);
      if (d && d !== dwA) { f1 = f; dwB = d; break; }
    }
    if (!dwB || f1 == null)
      return dzSetStatus("🪄 No hay cuadro siguiente — el intercalado va ENTRE dos cuadros (pará en el primero de los dos)");
    const vb = dzVB();
    const wrap = (content) => {
      const tmp = document.createElement("div");
      tmp.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(" ")}">${content}</svg>`;
      return tmp.querySelector("svg");
    };
    const svgA = wrap(dwA.content), svgB = wrap(dwB.content);
    const fn = DZ_EASES[ease] || DZ_EASES.inout;
    // generar TODOS los intermedios primero, sin tocar la capa: si falla, no
    // queda una celda vacía a medias.
    const mids = [];
    let matched = 0;
    for (let k = 0; k < n; k++) {
      const t = fn((k + 1) / (n + 1));
      const b = dzTweenBuild(svgA, svgB, t);
      if (!b) break;
      matched = b.matched;
      const tmp2 = document.createElement("div"); tmp2.innerHTML = b.svg;
      const midSvg = tmp2.querySelector("svg");
      mids.push(midSvg ? midSvg.innerHTML : "");
    }
    if (!mids.length) return dzSetStatus(" No pude generar los intermedios");
    doc.history.begin("Intercalar");
    doc.apply("insert", f1, mids.length);          // corre el dibujo B hacia adelante
    const creados = [];
    mids.forEach((inner, k) => {
      const num = lv.nextNumber();
      lv.addDrawing(num, inner);
      creados.push({ num, content: inner });
      doc.setCell(f1 + k, num);
    });
    // los dibujos creados también entran al historial: Ctrl+Z no puede dejar
    // dibujos huérfanos en el nivel (revierte celdas Y material juntos).
    if (doc.history && creados.length) {
      const docRef = doc, lvId = lv.id;
      doc.history.push({
        label: "Crear dibujos intermedios", domain: "anim", before: null, after: creados,
        apply: (dir) => {
          const l = docRef.scene.level(lvId);
          if (!l) return;
          if (dir === "undo") creados.forEach((c) => l.removeDrawing(c.num));
          else creados.forEach((c) => l.addDrawing(c.num, c.content));
          docRef.emit("level");
        },
      });
    }
    doc.history.commit();
    doc.goTo(f1 + mids.length);
    dzTlFramesRender();
    dzOnionRender();
    dzSetStatus("🪄 " + mids.length + " cuadro(s) intermedio(s) creados (" + matched +
      " elementos interpolados, curva " + ease + "). El papel cebolla te muestra el arco.");
    return;
  }
  await dzPersist();
  const next = DZ.anim.frames[DZ.anim.idx + 1];
  const svgA = $("#dzCanvas").querySelector(":scope > svg");
  const rb = await api.image_data(next);
  if (!svgA || !rb || !rb.svg) return sysMsg(" No pude leer los dos cuadros");
  const tmp = document.createElement("div"); tmp.innerHTML = rb.svg;
  const svgB = tmp.querySelector("svg");
  if (!svgB) return sysMsg(" El cuadro siguiente no tiene SVG válido");
  const fn = DZ_EASES[ease] || DZ_EASES.inout;
  // insertar en orden INVERSO: cada insert va justo después del cuadro actual,
  // así el último insertado (t más chico) queda primero
  let matched = 0, made = 0;
  dzSetStatus("🪄 Generando " + n + " intermedio(s)…");
  for (let k = n; k >= 1; k--) {
    const t = fn(k / (n + 1));
    const b = dzTweenBuild(svgA, svgB, t);
    if (!b) break;
    matched = b.matched;
    const r = await api.insert_frame(DZ.path, b.svg);
    if (r && r.error) return dzSetStatus(" " + r.error);
    made++;
  }
  DZ.anim.cache = {};
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
  await dzTimelineRefresh();
  dzOnionUpdate();
  dzTimelineBadges();
  dzSetStatus("🪄 " + made + " cuadro(s) intermedio(s) creados (" + matched +
    " elementos interpolados, curva " + ease + "). El papel cebolla te muestra cómo quedó el arco.");
}
