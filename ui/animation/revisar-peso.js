/* ══════════════════════════════════════════════════════════════════════════
   REVISAR EL PESO: DÓNDE FLOTA, FRENA O SALTA LO DIBUJADO

   Mira por dónde pasa UN punto marcado a mano (la cadera, el centro de la
   pelota), dibujo por dibujo, y pregunta donde el movimiento no se explica con
   el peso. No mira la silueta: estirar un brazo no es moverse.

   PREGUNTA, NO CORRIGE. Flotar puede ser a propósito, así que cada aviso es una
   pregunta y se puede descartar. No lee ni escribe el documento.

   MEJOR CALLAR QUE MOLESTAR. Una mano nunca pone el punto exacto. Se supone que
   le erra hasta `temblor` píxeles (3 si no se dice), se calcula cuánto puede
   ensuciar eso cada medida y sólo se avisa si lo raro lo supera con holgura.
   Callar no es aprobar: si con esos dibujos tampoco se habría notado un
   movimiento mal hecho, se dice que no alcanza para saberlo.

   EL AIRE VA ENTRE DOS CONTACTOS. Lo de antes del primero puede ser la agachada
   y lo de después del último la recuperación: no se miran, salvo que se diga que
   arranca o que termina en el aire.

   SIN ESCALA. Que la caída acelere no depende de cuántos píxeles son un metro.
   La escala sale como dato, nunca como error.

   @module animation/revisar-peso
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const animation = LOW.animation = LOW.animation || {};
  const MINIMO = 5;            // dibujos en el aire para poder opinar
  const HOLGURA = 4;           // cuántas veces el error de la mano tiene que superar
  const LIVIANO = 8;           // m/s de velocidad límite: por debajo, manda el aire

  /** Ajusta y = Σ c_i·f_i(t). → { c, cov (sin σ²), resto } o null. */
  function ajustar(ts, ys, bases) {
    const n = bases.length, F = ts.map((t) => bases.map((f) => f(t)));
    const M = Array.from({ length: n }, (_, i) => [
      ...Array.from({ length: n }, (_, j) => F.reduce((s, f) => s + f[i] * f[j], 0)),
      ...Array.from({ length: n }, (_, j) => +(i === j))]);
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
      if (Math.abs(M[p][i]) < 1e-12) return null;
      [M[i], M[p]] = [M[p], M[i]];
      const d = M[i][i]; M[i] = M[i].map((v) => v / d);
      for (let r = 0; r < n; r++) if (r !== i) { const k = M[r][i]; M[r] = M[r].map((v, j) => v - k * M[i][j]); }
    }
    const cov = M.map((f) => f.slice(n));
    const b = bases.map((_, i) => F.reduce((s, f, q) => s + f[i] * ys[q], 0));
    const c = cov.map((f) => f.reduce((s, v, j) => s + v * b[j], 0));
    const resto = ys.reduce((s, y, q) => s + (y - F[q].reduce((a, v, j) => a + v * c[j], 0)) ** 2, 0);
    return { c, cov, resto };
  }
  /** Valor y error de una combinación lineal de los coeficientes. */
  const combinar = (a, w, sd) => ({ v: w.reduce((s, k, i) => s + k * a.c[i], 0),
    e: sd * Math.sqrt(Math.max(0, w.reduce((s, k, i) => s + k * w.reduce((q, m, j) => q + m * a.cov[i][j], 0), 0))) });
  const CUADRATICA = [() => 1, (t) => t, (t) => t * t], CUBICA = [...CUADRATICA, (t) => t ** 3], CUARTA = [...CUBICA, (t) => t ** 4];

  /** ¿La segunda explicación es claramente mejor, más allá del pulso? */
  const mejora = (simple, otra, sd) => simple.resto - otra.resto > (HOLGURA + 1) ** 2 * sd * sd;

  /** Los dibujos de un tramo, con el tiempo en segundos y centrado. */
  const conTiempo = (ps, fps) => { const m = (ps[0].cuadro + ps[ps.length - 1].cuadro) / 2; return ps.map((p) => (p.cuadro - m) / fps); };

  /** ¿Va siempre a la misma velocidad? */
  function parejo(ps, fps, sd, temblor) {
    const ts = conTiempo(ps, fps), T = ts[ts.length - 1] - ts[0], a = ajustar(ts, ps.map((p) => p.y), CUADRATICA);
    if (!a || Math.abs(ps[ps.length - 1].y - ps[0].y) < 10 * temblor) return false;
    const c = ps.length > 4 && ajustar(ts, ps.map((p) => p.y), CUBICA);
    if (c && mejora(a, c, sd)) return false;     // arranca y frena: en promedio es pareja, pero no lo es
    const ac = combinar(a, [0, 0, 2], sd);
    return (Math.abs(ac.v) + HOLGURA * ac.e) * T < .3 * Math.abs(a.c[1]);
  }
  /** ¿Cae y pierde velocidad antes de tocar? */
  function frena(ps, fps, sd) {
    const ts = conTiempo(ps, fps), a = ajustar(ts, ps.map((p) => p.y), CUBICA);
    if (!a) return false;
    const vel = (t) => [0, 1, 2 * t, 3 * t * t], ini = ts[0], fin = ts[ts.length - 1];
    let tp = ini, max = -Infinity;
    for (let i = 0; i <= 40; i++) { const t = ini + (fin - ini) * i / 40, v = combinar(a, vel(t), 0).v; if (v > max) { max = v; tp = t; } }
    if (max <= 0) return false;
    const w = vel(tp).map((x, i) => x - vel(fin)[i]), cae = combinar(a, w, sd);
    return cae.v > .35 * max && cae.v > HOLGURA * cae.e;
  }
  /** Sube y baja: cuántas veces más fuerte lo tira para abajo en una mitad. */
  function mitades(ps, fps, sd) {
    const ts = conTiempo(ps, fps), ys = ps.map((p) => p.y); let mejor = null;
    for (let i = 0; i <= 80; i++) {
      const t0 = ts[0] + (ts[ts.length - 1] - ts[0]) * i / 80;
      if (ts.filter((t) => t < t0).length < 3 || ts.filter((t) => t > t0).length < 3) continue;
      const a = ajustar(ts, ys, [() => 1, (t) => (t < t0 ? (t - t0) ** 2 / 2 : 0), (t) => (t >= t0 ? (t - t0) ** 2 / 2 : 0)]);
      if (a && (!mejor || a.resto < mejor.resto)) mejor = a;
    }
    const pareja = ajustar(ts, ys, CUADRATICA);
    if (!mejor || !pareja || !mejora(pareja, mejor, sd)) return null;   // subir y bajar igual ya lo explica
    const s = combinar(mejor, [0, 1, 0], sd), b = combinar(mejor, [0, 0, 1], sd);
    if (s.v <= 0 || b.v <= 0) return null;
    const l = Math.log(s.v / b.v), e = Math.hypot(s.e / s.v, b.e / b.v);
    return Math.abs(l) > Math.log(2) + HOLGURA * e ? { veces: Math.exp(Math.abs(l)), subida: l > 0 } : null;
  }
  /** Sube y baja, pero el tirón hacia abajo no es parejo: arriba casi no hay
   *  («flota») o está todo arriba y los costados van derecho («parejo»). */
  function forma(ps, fps, sd) {
    if (ps.length < 7) return null;
    const ts = conTiempo(ps, fps), ys = ps.map((p) => p.y), q = ajustar(ts, ys, CUADRATICA), c = ajustar(ts, ys, CUARTA);
    if (!q || !c || !(q.c[2] > 0) || !mejora(q, c, sd)) return null;
    const tira = (t) => combinar(c, [0, 0, 2, 6 * t, 12 * t * t], 0).v / (2 * q.c[2]), fin = ts[ts.length - 1];
    const arriba = Math.max(-fin * .6, Math.min(fin * .6, -q.c[1] / (2 * q.c[2])));
    if (tira(arriba) < .5) return "flota";
    return tira(-fin) < .3 && tira(fin) < .3 ? "parejo" : null;
  }
  /** Baja, se da vuelta de golpe y sube: en el aire eso no pasa, tocó algo. */
  function toque(ps, temblor) {
    let mejor = null;
    for (let i = 2; i < ps.length - 2; i++) {
      const y = ps[i].y; if (y < ps[i - 1].y || y < ps[i + 1].y) continue;
      if (ps[i - 1].y - ps[i - 2].y <= temblor || ps[i + 1].y - ps[i + 2].y <= temblor) continue;   // un dibujo corrido vuelve al camino; un bote sigue subiendo
      const cae = y - ps[i - 2].y, sube = y - ps[i + 2].y;
      if (Math.min(cae, sube) > 6 * temblor && (!mejor || cae + sube > mejor.fuerza)) mejor = { cuadro: ps[i].cuadro, fuerza: cae + sube };
    }
    return mejor;
  }
  /** Qué tiene de raro un tramo de aire, o null. */
  function rareza(t, fps, sd, temblor, despues) {
    const alto = t.reduce((m, p, i) => (p.y < t[m].y ? i : m), 0), baja = t.slice(alto), sube = t.slice(0, alto + 1), entero = { desde: t[0].cuadro, hasta: t[t.length - 1].cuadro };
    if (despues && baja.length >= MINIMO && frena(baja, fps, sd)) return { tipo: "frena", desde: baja[0].cuadro, hasta: entero.hasta };
    for (const parte of [sube, baja]) if (parte.length >= MINIMO && parejo(parte, fps, sd, temblor)) return { tipo: "parejo", desde: parte[0].cuadro, hasta: parte[parte.length - 1].cuadro };
    if (alto < 2 || alto > t.length - 3) return null;
    const m = mitades(t, fps, sd); if (m) return { tipo: "mitades", ...entero, ...m };
    const f = forma(t, fps, sd); return f && { tipo: f, ...entero };
  }
  /** Con estos mismos cuadros y esta altura, ¿se habría notado uno mal hecho?
   *  Se prueban los errores de verdad: ir parejo y, si sube y baja, quedarse
   *  arriba un cuarto del tiempo. Con el pulso un poco peor, para no prometer. */
  function alcanza(t, fps, sd, temblor, despues) {
    const ys = t.map((p) => p.y), min = Math.min(...ys), alto = ys.indexOf(min), a = t[0].cuadro, b = t[t.length - 1].cuadro, sale = ys[0] - min, llega = ys[ys.length - 1] - min;
    const va = (y) => !!rareza(t.map((p) => ({ cuadro: p.cuadro, x: p.x, y: y((p.cuadro - a) / (b - a)) })), fps, sd * 1.4, temblor, despues);
    if (alto < 2 || alto > t.length - 3) return va((u) => ys[0] + (ys[ys.length - 1] - ys[0]) * u);
    const h = Math.max(sale, llega);
    return va((u) => h * Math.abs(2 * u - 1)) && va((u) => h * (Math.max(0, Math.abs(2 * u - 1) - .25) / .75) ** 2);
  }
  /** Un dibujo solo fuera del camino que marcan los demás. */
  function salto(ps, fps, sd) {
    if (ps.length < 7) return null;
    const ts = conTiempo(ps, fps); let peor = null;
    for (let i = 1; i < ps.length - 1; i++) {
      const otros = ps.filter((_, j) => j !== i), to = ts.filter((_, j) => j !== i), w = CUBICA.map((f) => f(ts[i]));
      let lejos = 0, margen = 0;
      for (const eje of ["x", "y"]) {
        const ys = otros.map((p) => p[eje]), a = ajustar(to, ys, CUBICA); if (!a) return null;
        const r = combinar(a, w, 1), propio = Math.max(sd, Math.sqrt(a.resto / Math.max(1, ys.length - 4)));
        const d = Math.abs(ps[i][eje] - r.v), m = propio * Math.hypot(1, r.e);
        if (d / m > lejos) { lejos = d / m; margen = d; }
      }
      if (lejos > 7 && (!peor || lejos > peor.lejos)) peor = { lejos, cuadro: ps[i].cuadro, pixeles: margen };
    }
    return peor;
  }

  const TEXTOS = {
    parejo: "Va siempre a la misma velocidad en el aire. ¿Es algo que flota?",
    frena: "Frena antes de llegar al piso. ¿Algo lo sostiene?",
    flota: "Se queda arriba más de lo que da la caída. ¿Es a propósito?",
    toque: "¿Acá toca el piso? No está marcado.",
    mitades: "Tarda muy distinto en subir que en bajar. ¿Lo buscaste así?",
    rebote: "Rebota más alto de lo que cayó. ¿Algo lo empuja?",
    salto: "Este dibujo se sale del camino de los demás. ¿Es a propósito?",
  };

  /** puntos: [{ cuadro, x, y }], uno por DIBUJO (el cuadro en que aparece).
   *  contactos: cuadros en que toca el piso. Ese dibujo se usa para partir los
   *  tramos y saber dónde está el piso, no para medir: suele correrse a propósito.
   *  cosa: clave de peso.COSAS, o { liviana: true }; sin eso se la supone pesada.
   *  arrancaEnAire, terminaEnAire: lo de antes del primer contacto, o de después
   *  del último, también es aire (la pelota que se suelta).
   *  → tres respuestas por tramo: avisos [{ tipo, desde, hasta, texto }] pregunta;
   *  callados [{ desde, hasta, motivo }] no se puede saber; y en tramos [{ desde,
   *  hasta, pixelesPorMetro, bien }] `bien` es que se miró y no hay nada raro. */
  function revisar(puntos, op = {}) {
    const fps = Number(op.fps) > 0 ? Number(op.fps) : 24, temblor = Number(op.temblor) >= 0 && op.temblor != null ? Math.max(.5, Number(op.temblor)) : 3;
    const vistos = new Set();
    const ps = (puntos || []).filter((p) => p && [p.cuadro, p.x, p.y].every(Number.isFinite)).sort((a, b) => a.cuadro - b.cuadro)
      .filter((p) => !vistos.has(p.cuadro) && vistos.add(p.cuadro));
    const toca = new Set(op.contactos || []);
    const liviana = !!op.cosa && (op.cosa.liviana === true || (op.cosa.liviana == null && Math.abs(animation.peso.velocidadLimite(op.cosa)) < LIVIANO));
    const sdMano = Math.hypot(temblor / Math.sqrt(3), .3);
    const avisos = [], callados = [], tramos = [], arcos = [];
    const avisar = (tipo, desde, hasta, mas) => avisos.push({ tipo, desde, hasta, texto: TEXTOS[tipo], ...mas });
    let aire = [], antes = null;
    const cerrar = (despues) => {
      const t = aire; aire = [];
      // el piso es lo más bajo: si el dibujo de al lado está más abajo que el contacto
      // marcado, el golpe fue ahí (se marcó un cuadro corrido) y ése no es aire
      if (antes && t.length && t[0].y > antes.y) t.shift();
      if (despues && t.length && t[t.length - 1].y > despues.y) t.pop();
      if (!t.length) return;
      const desde = t[0].cuadro, hasta = t[t.length - 1].cuadro;
      if (!antes && !despues && !(op.arrancaEnAire && op.terminaEnAire)) { callados.push({ desde, hasta, motivo: "Marcá en qué dibujo toca el piso." }); return; }
      if (!antes && !op.arrancaEnAire) { callados.push({ desde, hasta, motivo: "Es antes del primer contacto: si ya está en el aire, decilo." }); return; }
      if (!despues && !op.terminaEnAire) { callados.push({ desde, hasta, motivo: "Es después del último contacto: si sigue en el aire, decilo." }); return; }
      const sinMarcar = toque(t, temblor); if (sinMarcar) { avisar("toque", sinMarcar.cuadro, sinMarcar.cuadro); return; }
      if (t.length < MINIMO) { callados.push({ desde, hasta, motivo: "Hay pocos dibujos en el aire para saberlo." }); return; }
      const ts = conTiempo(t, fps), libre = t.length > 7 && ajustar(ts, t.map((p) => p.y), CUARTA);
      // si la mano tembló más de lo supuesto, se le cree al dibujo y se avisa menos;
      // se mide contra la curva más libre: con otra, una pausa arriba parecía temblor
      const sd = Math.max(sdMano, libre ? Math.sqrt(libre.resto / (t.length - 5)) : 0);
      const q = ajustar(ts, t.map((p) => p.y), CUADRATICA);
      if (!q) return;
      const ac = combinar(q, [0, 0, 2], sd), firme = ac.v > HOLGURA * ac.e;
      const tramo = { desde, hasta, pixelesPorMetro: firme && !liviana ? ac.v / animation.peso.GRAVEDAD : null, bien: false }; tramos.push(tramo);
      arcos.push({ t, q, ac, firme, antes, despues, desde, hasta, sd });
      const s = salto(t, fps, sdMano); if (s) { avisar("salto", s.cuadro, s.cuadro, { pixeles: s.pixeles }); return; }
      if (liviana) { callados.push({ desde, hasta, motivo: "Es liviano: lo lleva el aire y puede flotar." }); return; }
      const r = rareza(t, fps, sd, temblor, despues);
      if (r) { avisar(r.tipo, r.desde, r.hasta, r.veces && { veces: r.veces, subida: r.subida }); return; }
      tramo.bien = alcanza(t, fps, sd, temblor, despues);
      if (!tramo.bien) callados.push({ desde, hasta, motivo: "Con estos dibujos no alcanza para saberlo." });
    };
    for (const p of ps) { if (toca.has(p.cuadro)) { cerrar(p); antes = p; } else aire.push(p); }
    cerrar(null);
    // rebote: la altura de la que venía sale de la velocidad con que llega, así
    // una pelota TIRADA contra el piso puede rebotar alto sin que nadie avise
    for (let i = 1; i < arcos.length; i++) {
      const a = arcos[i - 1], b = arcos[i]; if (!b.antes || a.despues !== b.antes || !a.firme) continue;
      const piso = b.antes.y, min = Math.max(1, a.ac.v - HOLGURA * a.ac.e);
      const tFin = (a.t[a.t.length - 1].cuadro - a.t[0].cuadro) / 2 / fps, tToque = tFin + (b.antes.cuadro - a.hasta) / fps;
      const v = combinar(a.q, [0, 1, 2 * tToque], a.sd), venia = Math.max(piso - Math.min(...a.t.map((p) => p.y)), (Math.abs(v.v) + HOLGURA * v.e) ** 2 / 2 / min);
      const llega = piso - Math.min(...b.t.map((p) => p.y));
      if (llega > venia * 1.05 + 3 * temblor) avisar("rebote", b.desde, b.hasta, { venia, llega });
    }
    return { avisos, callados, tramos };
  }

  animation.revisarPeso = { revisar, MINIMO, TEXTOS };
})(typeof window !== "undefined" ? window : globalThis);
