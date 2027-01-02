/* ══════════════════════════════════════════════════════════════════════════
   PESO Y AIRE: CÓMO SE MUEVE UNA COSA SEGÚN LO QUE PESA

   Pedido de Mauro (31-dic-2026): que la animación «sea y se vea humana, no
   artificial»; el problema de la hecha con IA es que «no entiende el peso de las
   cosas ni cómo el aire y el espacio influyen en el movimiento».

   El peso no se ve en el dibujo: se ve en el ESPACIADO. Una bocha y una pelota
   de playa del mismo tamaño se dibujan igual; la bocha acelera hasta el piso y
   casi no rebota, la de playa enseguida deja de acelerar y el viento la lleva.
   Este archivo calcula ese espaciado: dónde está el objeto en cada cuadro.

   Es la referencia, no la animación. Exagerar, sostener una pose o adelantar un
   contacto lo decide quien anima; por eso devuelve posiciones sueltas, una por
   cuadro, y no toca ningún dibujo. Es puro: sin pantalla ni documento.

   QUÉ TIENE EN CUENTA: gravedad, resistencia del aire (crece con el cuadrado de
   la velocidad RELATIVA al viento), empuje del aire (por eso flota un globo),
   rebote, y en el piso patinar hasta agarrar y rodar. QUÉ NO: el efecto del giro
   en el aire (la comba de una pelota), el techo y las paredes; el planeo y el giro de una hoja o una
   pluma, que dependen de cómo se inclinan. Acá caen derecho, a su velocidad.

   UNIDADES: por dentro, metros, kilos y segundos. Por fuera, píxeles: `escala`
   es cuántos píxeles son un metro, y sale de la altura del personaje. Importa:
   lo mismo dibujado gigante tiene que caer más lento en la pantalla. La `y`
   crece hacia abajo, como en la hoja.

   @module animation/peso
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const animation = LOW.animation = LOW.animation || {};

  const GRAVEDAD = 9.81, AIRE = 1.2;             // m/s² y kg/m³, a nivel del mar
  const PASOS = 1536;                            // pasos de cálculo por segundo, al menos
  const QUIETO = 0.12;                           // m/s: debajo de esto ya no rebota

  /* masa en kg (el globo, con el aire de adentro), radio en m, cd = cuánto frena
     su forma, rebote de 0 a 1, roce = agarre contra el piso, rodadura = cuánto la
     frena rodar (sin ese dato no rueda: se arrastra), maciza = cuesta menos
     hacerla girar que a una hueca. Valores aproximados. */
  const COSAS = {
    bocha:   { nombre: "Bola de bowling", masa: 6, radio: .108, cd: .47, rebote: .12, roce: .2, rodadura: .01, maciza: true },
    piedra:  { nombre: "Piedra", masa: 1, radio: .045, cd: .8, rebote: .15, roce: .6 },
    basquet: { nombre: "Pelota de básquet", masa: .62, radio: .12, cd: .5, rebote: .76, roce: .6, rodadura: .015 },
    tenis:   { nombre: "Pelota de tenis", masa: .058, radio: .0335, cd: .55, rebote: .74, roce: .6, rodadura: .03 },
    playa:   { nombre: "Pelota de playa", masa: .1, radio: .2, cd: .47, rebote: .6, roce: .5, rodadura: .03 },
    globo:   { nombre: "Globo con aire", masa: .0172, radio: .14, cd: .47, rebote: .4, roce: .5, rodadura: .05 },
    papel:   { nombre: "Bollo de papel", masa: .005, radio: .035, cd: .6, rebote: .2, roce: .5, rodadura: .15, maciza: true },
    pluma:   { nombre: "Pluma", masa: .0005, radio: .03, cd: 1.2, rebote: 0, roce: .5 },
  };

  const num = (v, def, min, max) => { const n = Number(v); return v == null || v === "" || !Number.isFinite(n) ? def : Math.max(min, Math.min(max, n)); };
  function cosa(c) {
    const b = typeof c === "string" ? COSAS[c] : c;
    if (!b) throw Error("No sé qué cosa es: " + c);
    return { masa: num(b.masa, 1, 1e-6, 1e6), radio: num(b.radio, .1, 1e-4, 100), cd: num(b.cd, .47, 0, 3),
      rebote: num(b.rebote, .5, 0, .98), roce: num(b.roce, .5, 0, 5),
      rodadura: b.rodadura == null ? null : num(b.rodadura, .02, 0, 1), giro: b.maciza ? 2 / 5 : 2 / 3 };
  }

  /** Lo que importa del aire para esta cosa. `aire` 0 = vacío, 1 = normal. */
  function medio(c, aire) {
    const rho = AIRE * aire;
    const volumen = 4 / 3 * Math.PI * c.radio ** 3, area = Math.PI * c.radio ** 2;
    // al acelerar arrastra también aire: la mitad del que desplaza (esfera)
    const inercia = c.masa + rho * volumen / 2;
    return { g: GRAVEDAD * (c.masa - rho * volumen) / inercia, k: rho * c.cd * area / 2 / inercia, giro: c.giro * c.masa / inercia };
  }
  /** A qué velocidad deja de acelerar al caer (m/s; negativa si sube sola). */
  function velocidadLimite(quien, aire = 1) {
    const { g, k } = medio(cosa(quien), num(aire, 1, 0, 100));
    return k ? Math.sign(g) * Math.sqrt(Math.abs(g) / k) : Infinity;
  }
  /** Píxeles por metro, sabiendo cuánto mide el personaje dibujado. */
  const escalaDe = (altoEnPixeles, altoEnMetros = 1.7) => num(altoEnPixeles, 0, 0, 1e7) / num(altoEnMetros, 1.7, .001, 1e5);

  /** Dónde está el CENTRO del objeto en cada cuadro.
   *  desde {x, y} y piso en píxeles; velocidad {x, y} y viento {x, y} en m/s
   *  (la y negativa sube); cada = 2 para doses.
   *  → [{ cuadro, x, y, vx, vy, contacto, toques }]; vx, vy en m/s. `toques` son
   *  los golpes contra el piso desde el cuadro anterior de la lista, cada uno
   *  { cuadro, x, y, golpe } con el instante exacto (cuadro 5,3) y la fuerza en
   *  m/s: casi nunca caen justo en un cuadro, y el contacto se dibuja EN el piso. */
  function trayectoria(quien, op = {}) {
    const c = cosa(quien), escala = num(op.escala, 200, 1e-3, 1e6), fps = num(op.fps, 24, 1, 240);
    const cuadros = Math.round(num(op.cuadros, 24, 1, 20000)), cada = Math.round(num(op.cada, 1, 1, 24));
    const { g, k, giro } = medio(c, num(op.aire, 1, 0, 100));
    const v = op.velocidad || {}, w = op.viento || {}, d = op.desde || {};
    const wx = num(w.x, 0, -200, 200), wy = num(w.y, 0, -200, 200);
    const piso = op.piso == null ? Infinity : num(op.piso, 0, -1e9, 1e9) / escala - c.radio;
    let x = num(d.x, 0, -1e9, 1e9) / escala, y = Math.min(piso, num(d.y, 0, -1e9, 1e9) / escala);
    let vx = num(v.x, 0, -1e3, 1e3), vy = num(v.y, 0, -1e3, 1e3), toques = [];
    let apoyado = y >= piso && vy === 0;         // arranca quieto en el piso: no es un golpe
    let vg = 0;                                  // a qué velocidad pasa la superficie por el giro
    const pasos = Math.max(64, Math.ceil(PASOS / fps)), dt = 1 / fps / pasos;
    const acel = (ux, uy) => { const rx = ux - wx, ry = uy - wy, s = k * Math.hypot(rx, ry); return [-s * rx, g - s * ry]; };
    /** Avanza h segundos (punto medio). El frenado nunca puede dar vuelta la velocidad. */
    const avanzar = (h) => {
      const freno = k * Math.hypot(vx - wx, vy - wy) * h;
      if (freno > .5) {                          // papel en un vendaval: solución estable
        const f = 1 / (1 + freno); const nx = wx + (vx - wx) * f, ny = wy + (vy - wy) * f + g * h * f;
        x += (vx + nx) / 2 * h; y += (vy + ny) / 2 * h; vx = nx; vy = ny; return;
      }
      const [ax, ay] = acel(vx, vy), mx = vx + ax * h / 2, my = vy + ay * h / 2, [bx, by] = acel(mx, my);
      x += mx * h; y += my * h; vx += bx * h; vy += by * h;
    };
    /** El piso agarra: como mucho `maximo`, y nunca más de lo que hace falta para
     *  que ruede. Por eso una pelota no se clava: conserva 3/5 si es hueca. */
    const agarrar = (maximo) => {
      if (c.rodadura == null) { vx -= Math.sign(vx) * Math.min(Math.abs(vx), maximo); return; }
      const patina = vx - vg, j = Math.sign(patina) * Math.min(Math.abs(patina) * giro / (1 + giro), maximo);
      vx -= j; vg += j / giro;
    };
    const frenar = (u, cuanto) => u - Math.sign(u) * Math.min(Math.abs(u), cuanto);
    /** h segundos apoyado, con el viento empujando. false si el viento lo levanta. */
    const porElPiso = (h) => {
      const freno = k * Math.hypot(vx - wx, wy), peso = g + freno * wy;
      if (peso < 0) return false;
      const antes = vx;
      vx = wx + (vx - wx) / (1 + freno * h);
      agarrar(c.roce * peso * h);
      if (c.rodadura != null) { const f = c.rodadura * peso * h / (1 + giro); vx = frenar(vx, f); vg = frenar(vg, f); }
      x += (antes + vx) / 2 * h; y = piso; vy = 0;
      return true;
    };
    const salida = [];
    const anotar = (n) => { salida.push({ cuadro: n + 1, x: x * escala, y: y * escala, vx, vy, contacto: toques.length > 0, toques }); toques = []; };
    anotar(0);
    for (let n = 1; n < cuadros; n++) {
      for (let s = 0; s < pasos; s++) {
        if (apoyado) { if (porElPiso(dt)) continue; apoyado = false; }
        const yAntes = y, vAntes = vy;
        const xAntes = x, uAntes = vx;
        avanzar(dt);
        if (y < piso || vy <= 0) continue;
        // tocó: se vuelve al instante justo del golpe, rebota y sigue con el resto
        // Buscar el cruce al BAJAR. Interpolar entre los extremos da
        // instante cero si despega y vuelve dentro del mismo paso, y el
        // roce se aplica al revés. Usar el mismo avance, también con viento.
        let desde = 0, parte = 1;
        if (yAntes === piso && vAntes >= 0) parte = 0;
        else for (let i = 0; i < 24; i++) {
          const mitad = (desde + parte) / 2;
          x = xAntes; y = yAntes; vx = uAntes; vy = vAntes;
          avanzar(dt * mitad);
          if (y >= piso && vy > 0) parte = mitad; else desde = mitad;
        }
        x = xAntes; y = yAntes; vx = uAntes; vy = vAntes;
        avanzar(dt * parte);
        y = piso;
        toques.push({ cuadro: n + (s + parte) / pasos, x: x * escala, y: y * escala, golpe: vy });
        agarrar(c.roce * (1 + c.rebote) * vy);
        if (vy * c.rebote < QUIETO) { apoyado = true; vy = 0; porElPiso(dt * (1 - parte)); continue; }
        vy = -vy * c.rebote;
        avanzar(dt * (1 - parte)); if (y > piso) y = piso;
      }
      if (n % cada === 0) anotar(n);
    }
    return salida;
  }

  animation.peso = { GRAVEDAD, AIRE, COSAS, velocidadLimite, escalaDe, trayectoria };
})(typeof window !== "undefined" ? window : globalThis);
