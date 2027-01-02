/* ══ EL CIRCUITO DEL TRAZO (CAMINO_ESTABILIDAD §3.1) ══
   Antes, cada función del trazo (paralelas, AutoCAD, perspectiva, forma rápida)
   se metía reemplazando a las de app.js por una envoltura propia: el orden lo
   decidía el orden de los <script>, y una envoltura que no llamaba a la de
   adentro se salteaba a las demás (con Paralelas prendidas, la guía de
   perspectiva quedaba en pantalla al soltar).

   Ahora app.js llama a las etapas por su nombre y cada módulo se anota en la
   que le toca, con su prioridad (la más baja corre primero):

     inicio(track, e)      recién armado el trazo (ya está en el dibujo)
     punto(track, p, meta) cada muestra, antes del estabilizador; p = {x, y, tiltX, tiltY}
                           se puede cambiar; meta es el evento del lápiz, o null
     vivo(track)           la vista mientras se dibuja: el primero que devuelve true se la queda
     antes(track)          al soltar, con DRAW_TRACK todavía puesto: ajustar los puntos
     soltar(track)         el primero que devuelve true hace el trazo final (si nadie, app.js)
     final(track)          siempre, haya salido bien o no
     cancelar(track, por)  el trazo se descarta

   Uso:   LOW.drawing.circuitoTrazo.registrar("antes", "autocad", fn, { prioridad: 20 })
   app.js corre una etapa con  dzCircuito("antes", track). */
(function (global) {
  "use strict";
  const ETAPAS = ["inicio", "punto", "vivo", "antes", "soltar", "final", "cancelar"];
  const EXCLUSIVAS = new Set(["vivo", "soltar"]);
  const anotados = Object.fromEntries(ETAPAS.map((e) => [e, []]));
  let orden = 0;

  function registrar(etapa, nombre, fn, opciones = {}) {
    if (!anotados[etapa]) throw new Error("[circuito del trazo] etapa desconocida: " + etapa);
    if (typeof fn !== "function") throw new Error("[circuito del trazo] " + nombre + ": falta la función");
    const lista = anotados[etapa].filter((h) => h.nombre !== nombre);   // anotarse dos veces reemplaza
    lista.push({ nombre: String(nombre), fn, prioridad: Number(opciones.prioridad) || 0, orden: orden++ });
    lista.sort((a, b) => a.prioridad - b.prioridad || a.orden - b.orden);
    anotados[etapa] = lista;
    return () => quitar(etapa, nombre);
  }
  function quitar(etapa, nombre) {
    if (anotados[etapa]) anotados[etapa] = anotados[etapa].filter((h) => h.nombre !== nombre);
  }
  /** Corre una etapa. En «vivo» y «soltar» corta en el primero que devuelve true. */
  function correr(etapa, ...args) {
    const lista = anotados[etapa];
    if (!lista) return false;
    let alguno = false;
    for (const h of lista) {
      let r;
      try { r = h.fn(...args); } catch (err) { console.warn("[circuito del trazo] " + etapa + " · " + h.nombre, err); continue; }
      if (r === true) { alguno = true; if (EXCLUSIVAS.has(etapa)) break; }
    }
    return alguno;
  }
  function lista(etapa) { return (anotados[etapa] || []).map((h) => h.nombre); }
  /** Los puntos para el trazo final: refinados, salvo que una etapa pida dejarlos como están. */
  function refinar(track) {
    if (track._sinRefinar || typeof global.dzRefineStroke !== "function") return track.pts;
    return global.dzRefineStroke(track.pts);
  }

  global.dzCircuito = correr;
  global.LOW = global.LOW || {};
  global.LOW.drawing = global.LOW.drawing || {};
  global.LOW.drawing.circuitoTrazo = { ETAPAS, registrar, quitar, correr, lista, refinar };
})(typeof window !== "undefined" ? window : globalThis);
