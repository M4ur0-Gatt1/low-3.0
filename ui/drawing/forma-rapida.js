/* ══════════════════════════════════════════════════════════════════════════
   FORMA RÁPIDA: UN CÍRCULO A MANO + SHIFT AL SOLTAR = UN CÍRCULO PERFECTO

   Pedido de Mauro (oct-2026, LOW 3.13): «tenía un atajo para dibujar un
   círculo manteniendo Alt o Shift al cerrar un pseudo círculo con la tableta;
   esa función no me está andando». En el 2D no existía —estaba la herramienta
   Formas, que se arrastra—; acá se hace con el lápiz y el pincel, como la
   QuickShape de Procreate, pero con una tecla en vez de esperar:

     · se dibuja un círculo a mano, más o menos cerrado, y al LEVANTAR el lápiz
       se tiene apretada
         Shift → queda un círculo perfecto (centro y radio del que dibujaste);
         Alt   → queda la elipse que mejor ajusta (con su inclinación);
     · un trazo ABIERTO con Shift al soltar → queda una recta.

   La vuelta no tiene que cerrar justo: alcanza con dar unas tres cuartas
   partes, y pasarse del principio tampoco importa. Antes se miraba sólo si las
   dos puntas quedaban cerca, y un círculo apenas abierto (o pasado de vuelta)
   terminaba hecho una RECTA (reporte de Mauro, ene-2027). Y la tecla vale
   aunque se suelte un instante antes que el lápiz.

   Sin tecla no se toca nada: lo dibujado es del que dibuja. La forma sale con
   la herramienta en uso (lápiz o pincel, con su grosor) y empieza donde
   empezó el trazo y en el mismo sentido, así el pincel afina donde uno
   esperaba. Ctrl+Z la saca entera (es el mismo paso que el trazo).

   Se anota en la etapa «antes» del circuito del trazo (circuito-trazo.js):
   corre justo antes de que el trazo se suavice y se convierta en tinta, y
   cambia sus puntos.

   @module drawing/forma-rapida
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const DOS_PI = Math.PI * 2;

  /* Las teclas al soltar: del evento del puntero (la tableta las trae), y
     del teclado por las dudas (algunos controladores no las pasan). */
  const teclado = { shift: false, alt: false };
  const soltada = { shift: -Infinity, alt: -Infinity };   // cuándo se soltó cada tecla
  const GRACIA = 350;                                     // ms entre soltar la tecla y el lápiz
  let alSoltar = { shift: false, alt: false, t: 0 };
  const anotar = (e) => { alSoltar = { shift: !!e.shiftKey, alt: !!e.altKey, t: performance.now() }; };
  document.addEventListener("pointerup", anotar, true);
  document.addEventListener("pointercancel", anotar, true);
  const tecla = (e) => {
    const k = e.key === "Shift" ? "shift" : e.key === "Alt" ? "alt" : null;
    if (!k) return;
    if (teclado[k] && e.type === "keyup") soltada[k] = performance.now();
    teclado[k] = e.type === "keydown";
  };
  document.addEventListener("keydown", tecla, true);
  document.addEventListener("keyup", tecla, true);
  global.addEventListener("blur", () => { teclado.shift = teclado.alt = false; });
  /** `desde`: cuándo empezó el trazo. Una tecla soltada antes de eso no era para él. */
  function teclas(desde = Infinity) {
    const ya = performance.now(), reciente = ya - alSoltar.t < 400;
    const hay = (k) => (reciente && alSoltar[k]) || teclado[k] || (soltada[k] >= desde && ya - soltada[k] < GRACIA);
    const shift = hay("shift"), alt = hay("alt");
    return { shift, alt };
  }

  /* ── geometría ─────────────────────────────────────────────────────────── */
  const largo = (pts) => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; };
  /** Puntos parejos a lo largo del trazo: si no, donde la mano fue lenta hay
   *  más muestras y el centro se corre para ese lado. */
  function parejo(pts, n) {
    const L = largo(pts); if (!L) return pts.map((p) => [p[0], p[1]]);
    const out = [[pts[0][0], pts[0][1]]]; let i = 1, hecho = 0, previo = pts[0];
    for (let k = 1; k < n; k++) {
      const meta = L * k / (n - 1);
      while (i < pts.length) {
        const seg = Math.hypot(pts[i][0] - previo[0], pts[i][1] - previo[1]);
        if (hecho + seg >= meta) { const f = seg ? (meta - hecho) / seg : 0; out.push([previo[0] + (pts[i][0] - previo[0]) * f, previo[1] + (pts[i][1] - previo[1]) * f]); break; }
        hecho += seg; previo = pts[i]; i++;
      }
    }
    return out;
  }
  const mediana = (v) => { const s = v.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : .5; };

  const medidas = (pts) => {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return { w: x1 - x0, h: y1 - y0, tam: Math.max(x1 - x0, y1 - y0), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2,
      hueco: Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) };
  };
  /** Cuánto giró la mano alrededor del centro, punto por punto (con signo; una
   *  vuelta = 2π). Se mide en proporción al ancho y al alto: así una elipse
   *  chata gira igual que un círculo. */
  function giro(pts, m = medidas(pts)) {
    const kx = m.w || 1, ky = m.h || 1, out = [0];
    let previo = Math.atan2((pts[0][1] - m.cy) / ky, (pts[0][0] - m.cx) / kx), total = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = Math.atan2((pts[i][1] - m.cy) / ky, (pts[i][0] - m.cx) / kx);
      let d = a - previo; if (d > Math.PI) d -= DOS_PI; else if (d < -Math.PI) d += DOS_PI;
      total += d; previo = a; out.push(total);
    }
    return out;
  }
  const cierraJusto = (pts, m) => m.hueco < Math.max(m.tam * .3, 8) && largo(pts) > m.tam * 2.2;

  /** ¿Es un lazo? Que cierre cerca de donde empezó, o que la mano haya girado
   *  al menos unas tres cuartas partes de la vuelta siempre para el mismo lado
   *  (un garabato va y viene: el giro se compensa). */
  const VUELTA_MINIMA = DOS_PI * .72;
  function detectarLazo(pts) {
    const m = medidas(pts);
    if (!(m.tam > 4)) return null;
    if (cierraJusto(pts, m)) return ajuste(parejo(pts, 96));
    if (Math.min(m.w, m.h) < m.tam * .2) return null;
    const curva = ajusteAbierto(pts);
    // El centro de la caja se corre hacia el arco que sí se dibujó. Medir
    // el giro en los ejes de la elipse evita cerrar media vuelta en diagonal.
    let g;
    if (curva.ajustada) {
      const { cx, cy, a, b, ang } = curva, c = Math.cos(ang), s = Math.sin(ang);
      const local = pts.map(([x, y]) => [(x - cx) * c + (y - cy) * s, (y - cy) * c - (x - cx) * s]);
      g = giro(local, { cx: 0, cy: 0, w: a, h: b });
    } else {
      // Sin ajuste fiable, una media elipse apenas ocupa π/4 del
      // rectángulo definido por la cuerda y la máxima distancia a ella.
      // Comparar áreas evita que el resultado dependa de la inclinación.
      const [x0, y0] = pts[0], [x1, y1] = pts[pts.length - 1];
      let areaDoble = 0, caja = 0;
      for (let i = 1; i < pts.length; i++) {
        const x = pts[i][0] - x0, y = pts[i][1] - y0;
        areaDoble += (pts[i - 1][0] - x0) * y - (pts[i - 1][1] - y0) * x;
        caja = Math.max(caja, Math.abs((x1 - x0) * y - (y1 - y0) * x));
      }
      if (Math.abs(areaDoble) < 2 * caja) return null;
      g = giro(pts, m);
    }
    const total = Math.abs(g[g.length - 1]);
    let ida = 0; for (let i = 1; i < g.length; i++) ida += Math.abs(g[i] - g[i - 1]);
    return total >= VUELTA_MINIMA && total > ida * .85 ? curva : null;
  }
  const esLazo = (pts) => !!detectarLazo(pts);

  /** Resuelve A·x = b (chico, con pivoteo). null si no tiene solución. */
  function resolver(A, b) {
    const n = b.length, M = A.map((f, i) => [...f, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
      if (Math.abs(M[p][c]) < 1e-10) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let i = 0; i < n; i++) if (i !== c) { const f = M[i][c] / M[c][c]; for (let j = c; j <= n; j++) M[i][j] -= f * M[c][j]; }
    }
    return M.map((f, i) => f[n] / f[i]);
  }
  const minimos = (filas, n) => {   // cada fila: [coeficientes…, resultado]
    const A = Array.from({ length: n }, () => Array(n).fill(0)), b = Array(n).fill(0);
    for (const f of filas) for (let i = 0; i < n; i++) { b[i] += f[i] * f[n]; for (let j = 0; j < n; j++) A[i][j] += f[i] * f[j]; }
    return resolver(A, b);
  };

  /** El ajuste de una vuelta ABIERTA o pasada. El promedio de los puntos no
   *  sirve de centro (se corre hacia donde hay trazo): se busca la curva que
   *  pasa por ellos. Si no da algo razonable, queda el ajuste de siempre. */
  function ajusteAbierto(pts) {
    const m = medidas(pts), g = giro(pts, m);
    const fin = g.findIndex((a) => Math.abs(a) >= DOS_PI);          // lo que se pasó de la vuelta no cuenta dos veces
    const muestras = parejo(fin > 5 ? pts.slice(0, fin + 1) : pts, 96);
    const base = ajuste(muestras), k = m.tam / 2;
    const q = muestras.map(([x, y]) => [(x - m.cx) / k, (y - m.cy) / k]);
    const razonable = (x, y, a, b) => [x, y, a, b].every(Number.isFinite) &&
      Math.hypot(x - m.cx, y - m.cy) < m.tam * .6 && Math.min(a, b) > m.tam * .08 && Math.max(a, b) < m.tam * .9;
    const out = { ...base };
    const c = minimos(q.map(([x, y]) => [x, y, 1, x * x + y * y]), 3);
    if (c) {
      const x = m.cx + c[0] / 2 * k, y = m.cy + c[1] / 2 * k, r = Math.sqrt(c[2] + (c[0] * c[0] + c[1] * c[1]) / 4) * k;
      if (razonable(x, y, r, r)) out.circulo = { cx: x, cy: y, r };
    }
    const e = minimos(q.map(([x, y]) => [x * x, x * y, y * y, x, y, 1]), 5);
    if (e) {
      const [A, B, C, D, E] = e, det = 4 * A * C - B * B;
      if (det > 0) {
        const x = (B * E - 2 * C * D) / det, y = (B * D - 2 * A * E) / det;
        const F = 1 + A * x * x + B * x * y + C * y * y;
        const t = (A + C) / 2, d = Math.hypot((A - C) / 2, B / 2), a = Math.sqrt(F / (t - d)) * k, b = Math.sqrt(F / (t + d)) * k;
        if (razonable(m.cx + x * k, m.cy + y * k, a, b))
          Object.assign(out, { ajustada: true, cx: m.cx + x * k, cy: m.cy + y * k, a, b, ang: .5 * Math.atan2(B, A - C) + Math.PI / 2 });
      }
    }
    return out;
  }

  /** Centro y ejes del lazo: la elipse que mejor ajusta (componentes
   *  principales). Para el círculo se usa el radio medio. */
  function ajuste(muestras) {
    const n = muestras.length;
    const cx = muestras.reduce((s, p) => s + p[0], 0) / n, cy = muestras.reduce((s, p) => s + p[1], 0) / n;
    let sxx = 0, syy = 0, sxy = 0;
    for (const [x, y] of muestras) { sxx += (x - cx) ** 2; syy += (y - cy) ** 2; sxy += (x - cx) * (y - cy); }
    sxx /= n; syy /= n; sxy /= n;
    const t = (sxx + syy) / 2, d = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy ** 2);
    const l1 = t + d, l2 = Math.max(0, t - d);
    const ang = .5 * Math.atan2(2 * sxy, sxx - syy);
    // los semiejes por mínimos cuadrados de (u/a)² + (v/b)² = 1 en los ejes
    // principales. La varianza (a ≈ √2σ) subestimaba el eje largo: con puntos
    // parejos a lo LARGO del trazo, las puntas del eje mayor tienen menos.
    let a = Math.sqrt(2 * l1), b = Math.sqrt(2 * l2);
    const c = Math.cos(ang), s = Math.sin(ang);
    let u4 = 0, v4 = 0, uv = 0, u2 = 0, v2 = 0;
    for (const [x, y] of muestras) {
      const u = (x - cx) * c + (y - cy) * s, v = -(x - cx) * s + (y - cy) * c;
      const uu = u * u, vv = v * v;
      u4 += uu * uu; v4 += vv * vv; uv += uu * vv; u2 += uu; v2 += vv;
    }
    const det = u4 * v4 - uv * uv;
    if (Math.abs(det) > 1e-9) {
      const A = (u2 * v4 - v2 * uv) / det, B = (v2 * u4 - u2 * uv) / det;
      if (A > 0 && B > 0) { a = 1 / Math.sqrt(A); b = 1 / Math.sqrt(B); }
    }
    const r = muestras.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / n;
    return { cx, cy, a, b, ang, r };
  }

  /** Los puntos de la forma, con el formato de un trazo: [x, y, presión, …]. */
  function puntosDeLazo(original, g, circulo) {
    const pr = mediana(original.map((p) => p[2] == null ? .5 : p[2]));
    const muestra = original[0], t0 = muestra[6] || performance.now();
    // empieza donde empezó la mano, y gira en el mismo sentido
    let area = 0;
    for (let i = 1; i < original.length; i++) area += original[i - 1][0] * original[i][1] - original[i][0] * original[i - 1][1];
    const sentido = area >= 0 ? 1 : -1;
    const cos = Math.cos(g.ang), sin = Math.sin(g.ang);
    const rx = circulo ? g.r : g.a, ry = circulo ? g.r : g.b;
    const dx = original[0][0] - g.cx, dy = original[0][1] - g.cy;
    const inicio = circulo ? Math.atan2(dy, dx) : Math.atan2((-sin * dx + cos * dy) / (ry || 1), (cos * dx + sin * dy) / (rx || 1));
    const n = Math.max(48, Math.min(160, Math.round(DOS_PI * Math.max(rx, ry) / 6)));
    const out = [];
    for (let k = 0; k <= n; k++) {
      const t = inicio + sentido * DOS_PI * k / n;
      const ex = Math.cos(t) * rx, ey = Math.sin(t) * ry;
      const x = circulo ? g.cx + ex : g.cx + ex * cos - ey * sin;
      const y = circulo ? g.cy + ey : g.cy + ex * sin + ey * cos;
      out.push([x, y, pr, muestra[3] || 0, muestra[4] || 0, muestra[5] || 0, t0 + k]);
    }
    return out;
  }
  function puntosDeRecta(original) {
    const pr = mediana(original.map((p) => p[2] == null ? .5 : p[2]));
    const a = original[0], z = original[original.length - 1], t0 = a[6] || performance.now();
    const n = Math.max(2, Math.min(40, Math.round(Math.hypot(z[0] - a[0], z[1] - a[1]) / 20)));
    return Array.from({ length: n + 1 }, (_, k) => [a[0] + (z[0] - a[0]) * k / n, a[1] + (z[1] - a[1]) * k / n, pr, a[3] || 0, a[4] || 0, a[5] || 0, t0 + k]);
  }

  /** Decide y cambia los puntos del trazo. Devuelve qué hizo, o null. */
  function ajustarTrazo(track, mods) {
    if (!track || !Array.isArray(track.pts) || track.pts.length < 6) return null;
    if (track.mode !== "pencil" && track.mode !== "brush") return null;
    if (!mods.shift && !mods.alt) return null;
    const pts = track.pts;
    let g = detectarLazo(pts);
    if (g) {
      const circulo = mods.shift && !mods.alt;
      if (circulo && g.circulo) g = { ...g, ...g.circulo };
      track.pts = puntosDeLazo(pts, g, circulo);
      track.formaRapida = circulo ? "círculo" : "elipse";
      return track.formaRapida;
    }
    if (mods.shift && !mods.alt) { track.pts = puntosDeRecta(pts); track.formaRapida = "recta"; return "recta"; }
    return null;
  }

  /* La forma ya sale limpia y pareja: NO pasa por el suavizado del trazo a
     mano. Medido en la app real: a zoom 29 % el suavizado (dzRefineStroke,
     con Ramer-Douglas-Peucker) dejaba 18 de los 89 puntos de la elipse, y la
     curva rehecha con tan pocos quedaba con bultos — se veía «a mano» otra
     vez. Se lo saltea sólo mientras se termina una forma rápida. */
  function anotarEnElCircuito() {
    const ct = global.LOW?.drawing?.circuitoTrazo;
    if (!ct) return false;
    // en el circuito del trazo (ui/drawing/circuito-trazo.js), sin envolver
    // nada: primero de todos al soltar, así el enganche y la perspectiva
    // trabajan sobre la forma ya ajustada (como antes)
    ct.registrar("antes", "forma-rapida", (t) => {
      if (ajustarTrazo(t, teclas(t && t.pts && t.pts[0] ? t.pts[0][6] : undefined))) t._sinRefinar = true;   // circuitoTrazo.refinar la deja como está
    }, { prioridad: 0 });
    ct.registrar("final", "forma-rapida", (t) => {
      const hecho = t && t._sinRefinar && t.formaRapida;
      if (hecho && typeof global.dzSetStatus === "function") {
        global.dzSetStatus(hecho === "círculo" ? "◯ Círculo perfecto (Shift al soltar) · Alt al soltar deja la elipse · Ctrl+Z lo deshace"
          : hecho === "elipse" ? "⬭ Elipse ajustada (Alt al soltar) · Shift al soltar deja un círculo · Ctrl+Z lo deshace"
          : "╱ Recta (Shift al soltar un trazo abierto) · Ctrl+Z la deshace");
      }
    }, { prioridad: 20 });
    return true;
  }

  global.LOW = global.LOW || {};
  global.LOW.drawing = global.LOW.drawing || {};
  global.LOW.drawing.formaRapida = { ajustarTrazo, esLazo, ajuste, parejo };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", anotarEnElCircuito, { once: true });
  else anotarEnElCircuito();
})(window);

