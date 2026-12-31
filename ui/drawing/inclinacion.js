/* ══════════════════════════════════════════════════════════════════════════
   LA INCLINACIÓN DEL LÁPIZ, Y QUE EL TRAZO GUARDE TODO LO QUE HIZO LA MANO

   Pedido de Mauro (31-dic-2026): «que reconozca la inclinación del lápiz,
   copiemos Procreate y Clip Studio Paint… profesional en serio».

   LOW ya recibía la inclinación, pero sólo engordaba el trazo hasta un 65 %: no
   sabía HACIA DÓNDE estaba acostado el lápiz. Un lápiz de verdad acostado apoya
   el costado de la mina: la marca es larga en la dirección en que se inclina y
   angosta en la otra. Por eso sombrear de costado cubre mucho y, girando el
   movimiento, el mismo lápiz da una línea fina. Eso lo hace el motor
   (brush-engine-pro.js, `lapiz` y los `tilt…`). Acá se cuida lo que le llega:

   1. SIN TEMBLOR. La tableta informa grados enteros que saltan. Se filtra por
      tiempo, y como VECTOR: promediar 359° y 1° tiene que dar 0°, no 180°.
   2. DESDE EL PRIMER PUNTO. Algunas tabletas mandan el apoyo sin inclinación y
      recién después la informan: el trazo arrancaba parado y se acostaba solo.
   3. NADA SE PIERDE AL SOLTAR. El trazo se simplificaba mirando sólo su FORMA:
      de una línea recta quedaban las dos puntas, y lo que la mano apretó o
      acostó en el medio desaparecía al levantar el lápiz. Ahora también se
      conserva un punto donde cambia la presión o la inclinación.

   @module drawing/inclinacion
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const drawing = LOW.drawing = LOW.drawing || {};
  const TAU_MS = 25, RAD = Math.PI / 180;
  const PASO_PRESION = .035, PASO_INCLINACION = 4;      // lo que tiene que cambiar para guardar un punto: ancho apenas visible, y grados

  /** [tiltX, tiltY] del evento, filtrada con lo que ya venía en el trazo. */
  function filtrar(track, meta) {
    const tx = Number(meta && meta.tiltX) || 0, ty = Number(meta && meta.tiltY) || 0;
    if (!track) return [tx, ty];
    const t = Number.isFinite(meta && meta.timeStamp) ? meta.timeStamp : 0;
    // en tangentes: es donde la mina toca la hoja, un vector que sí se promedia
    const v = [Math.tan(Math.max(-85, Math.min(85, tx)) * RAD), Math.tan(Math.max(-85, Math.min(85, ty)) * RAD)];
    const s = track._incl;
    if (!s || (!s.hubo && (tx || ty))) {
      track._incl = { v, t, hubo: !!(tx || ty) };
      if (s) for (const p of track.pts) { p[3] = tx; p[4] = ty; }      // el apoyo vino sin inclinación: era ésta
      return [tx, ty];
    }
    const a = 1 - Math.exp(-Math.max(0, t - s.t) / TAU_MS);
    s.v[0] += (v[0] - s.v[0]) * a; s.v[1] += (v[1] - s.v[1]) * a; s.t = t;
    return [Math.atan(s.v[0]) / RAD, Math.atan(s.v[1]) / RAD];
  }

  /** Simplifica la forma como siempre y además conserva los puntos donde la mano
   *  cambió: presión (canal 2) o inclinación (3 y 4), contra una recta entre los
   *  que quedan, medida por distancia recorrida. */
  function simplificar(pts, eps, simplificarForma) {
    const forma = simplificarForma(pts, eps);
    if (forma.length === pts.length || pts.length < 3) return forma;
    const s = [0];
    for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const queda = new Uint8Array(pts.length), enForma = new Set(forma), pila = [];
    let ultimo = -1;
    pts.forEach((p, i) => { if (!enForma.has(p)) return; queda[i] = 1; if (ultimo >= 0) pila.push([ultimo, i]); ultimo = i; });
    while (pila.length) {
      const [i, j] = pila.pop(), largo = s[j] - s[i];
      if (j - i < 2 || !(largo > 0)) continue;
      let peor = 1, cual = -1;
      for (let k = i + 1; k < j; k++) {
        const t = (s[k] - s[i]) / largo, dif = (c) => Math.abs((pts[k][c] || 0) - ((pts[i][c] || 0) + ((pts[j][c] || 0) - (pts[i][c] || 0)) * t));
        const d = Math.max(dif(2) / PASO_PRESION, dif(3) / PASO_INCLINACION, dif(4) / PASO_INCLINACION);
        if (d > peor) { peor = d; cual = k; }
      }
      if (cual > 0) { queda[cual] = 1; pila.push([i, cual], [cual, j]); }
    }
    if (queda.reduce((a, b) => a + b, 0) === forma.length) return forma;
    // Los agregados dicen CÓMO iba la mano, no por dónde: van sobre la curva ya
    // limpia. En su lugar crudo traían de vuelta el temblor que se acababa de sacar.
    const total = s[s.length - 1], curva = (drawing.puntosDeCurva && forma.length > 2 ? drawing.puntosDeCurva(forma, Math.max(.5, total / 600)) : forma);
    const salida = []; let c = 0;
    for (let i = 0; i < pts.length;) {
      let j = i + 1; while (j < pts.length && !enForma.has(pts[j])) j++;
      salida.push(pts[i]); if (j >= pts.length) break;
      const tramo = [curva[c]]; while (curva[c] !== pts[j] && c < curva.length - 1) tramo.push(curva[++c]);
      const l = [0]; for (let n = 1; n < tramo.length; n++) l.push(l[n - 1] + Math.hypot(tramo[n][0] - tramo[n - 1][0], tramo[n][1] - tramo[n - 1][1]));
      for (let k = i + 1, n = 1; k < j; k++) if (queda[k]) {
        const d = (s[k] - s[i]) / (s[j] - s[i] || 1) * l[l.length - 1]; while (n < l.length - 1 && l[n] < d) n++;
        const a = tramo[n - 1], b = tramo[n], u = Math.max(0, Math.min(1, (d - l[n - 1]) / (l[n] - l[n - 1] || 1)));
        salida.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, ...pts[k].slice(2)]);
      }
      i = j;
    }
    return salida;
  }

  drawing.inclinacion = { filtrar, simplificar };

  // ── lo que usa app.js: el punto que entra y el trazo que se cierra ──
  const punto = global._drawAddPoint;
  if (typeof punto === "function") global._drawAddPoint = function (track, x, y, pr, meta) {
    if (!meta || !track) return punto(track, x, y, pr, meta);
    if (!track._incl) filtrar(track, { tiltX: track.pts[0][3], tiltY: track.pts[0][4], timeStamp: track.pts[0][6] });
    const [tiltX, tiltY] = filtrar(track, meta);
    return punto(track, x, y, pr, { tiltX, tiltY, twist: meta.twist, timeStamp: meta.timeStamp });
  };
  // el grano y la punta se preparan al ELEGIR el pincel: el primer trazo no los espera
  const elegir = global.dzBrushSelect;
  if (typeof elegir === "function") global.dzBrushSelect = function (b) {
    const r = elegir.apply(this, arguments), bm = drawing.bitmap;
    if (b && b.engine === "raster" && bm) setTimeout(() => { try {
      bm.punta(b);
      if (bm.GRANOS.has(b.texture) && b.texture !== "dry") { bm.grano(b.texture, Math.max(0, Math.min(1, b.textureStrength ?? .6)), (b.seed || 1) >>> 0); if (b.tiltGrain > 0) bm.granoAcostado(b); }
    } catch (_) { /* se preparan al dibujar */ } }, 0);
    return r;
  };
  const forma = global.dzRDP;
  if (typeof forma === "function") global.dzRDP = (pts, eps) => ((typeof DZ !== "undefined" && DZ.tool) === "brush" ? simplificar(pts, eps, forma) : forma(pts, eps));   // la herramienta Lápiz es de ancho parejo: ahí sólo cuenta la forma
})(typeof window !== "undefined" ? window : globalThis);
