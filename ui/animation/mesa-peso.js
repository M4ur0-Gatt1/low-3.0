/* ══════════════════════════════════════════════════════════════════════════
   REVISAR EL PESO: LA VENTANA

   Animación → Revisar el peso. Se dice qué es (un personaje, una pelota…), se
   marca UN punto en cada dibujo —la cadera, el centro— y dónde toca el piso, y
   revisar-peso.js pregunta donde el movimiento no se explica con el peso.

   POCOS CLICS. Un clic en la hoja marca el punto y pasa al dibujo siguiente. El
   piso se pinta arrastrando sobre la tira, un tramo de una vez; con Shift, el
   mismo clic marca punto y piso. En una pelota los centros y los toques se
   proponen solos, porque ahí la silueta sí es el cuerpo.

   NO TOCA EL DIBUJO. Las marcas viven mientras el documento está abierto: no se
   guardan y no salen en la exportación. Son de cada DIBUJO, no del cuadro: al
   cambiar el ritmo siguen en su lugar. Mientras se marca, Ctrl+Z deshace marcas
   y Suprimir saca el punto; el dibujo tiene su propio Deshacer y no se toca.

   SE REVISA LO QUE SE VE AL REPRODUCIR. El punto se guarda en el dibujo, y para
   revisarlo se lo lleva por el movimiento de la capa en cada cuadro.

   @module animation/mesa-peso
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const animation = LOW.animation = LOW.animation || {};
  const NS = "http://www.w3.org/2000/svg";
  const dz = () => (typeof DZ !== "undefined" ? DZ : null), documento = () => dz()?.doc || null;
  const avisar = (t) => { if (typeof global.dzSetStatus === "function") global.dzSetStatus(t); };

  const porDoc = new WeakMap();
  let abierto = false, marcando = true, panel = null, pintando = null, lugar = null, llevando = null, seguro = false;

  /** Las marcas de la capa actual. */
  function marcas(doc) {
    let m = porDoc.get(doc); if (!m) porDoc.set(doc, m = new Map());
    let c = m.get(doc.layerId);
    if (!c) m.set(doc.layerId, c = { cosa: "personaje", puntos: new Map(), piso: new Set(), descartados: new Set(), arranca: false, termina: false, sombra: false, pila: [], rehacer: [] });
    return c;
  }
  /** Los dibujos de la capa en el orden en que se ven: [{ cuadro, numero }]. */
  function dibujos(doc) {
    const ly = doc && doc.layer, out = []; if (!ly) return out;
    let antes = null;
    for (let f = 1, n = ly.lastFrame(); f <= n; f++) { const v = ly.cellAt(f); if (v && v !== antes) out.push({ cuadro: f, numero: v }); antes = v; }
    return out;
  }
  /** Lo que se ve en cada momento: un paso por dibujo, y uno por cuadro si un dibujo
   *  sostenido (4 cuadros o más) se mueve con la capa. `clave` nombra el paso para
   *  el piso: el dibujo y, en un sostenido que se mueve, cuánto lleva puesto. */
  function pasos(doc, lista = dibujos(doc)) {
    const ly = doc.layer, out = [];
    lista.forEach((d) => {
      // Un hueco hasta el dibujo siguiente no prolonga la exposición.
      const duracion = ly.holdLength(d.cuadro);
      const hasta = d.cuadro + (duracion < 4 ? 1 : duracion);
      let antes = null;
      for (let f = d.cuadro; f < hasta; f++) {
        const m = doc.scene.matrizCapa ? doc.scene.matrizCapa(ly.id, f) : null, s = m ? m.join() : "";
        if (f > d.cuadro && s === antes) continue;
        antes = s; out.push({ cuadro: f, numero: d.numero, clave: f === d.cuadro ? String(d.numero) : d.numero + "+" + (f - d.cuadro), matriz: m });
      }
    });
    return out;
  }
  const visto = (p, m) => (m ? { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] } : { x: p.x, y: p.y });

  /* ── deshacer marcas: una pila propia, aparte de la del dibujo ─────────────── */
  const copia = (m, cuadro) => ({ cosa: m.cosa, puntos: new Map(m.puntos), piso: new Set(m.piso), arranca: m.arranca, termina: m.termina, sombra: m.sombra, cuadro });
  function anotar(m) { m.pila.push(copia(m, documento().frame)); if (m.pila.length > 200) m.pila.shift(); m.rehacer = []; }
  function volver(de, a, texto) {
    const doc = documento(), m = marcas(doc), v = m[de].pop();
    if (!v) { avisar(texto); return; }
    m[a].push(copia(m, doc.frame)); const { cuadro, ...resto } = v; Object.assign(m, resto);
    if (doc.frame !== cuadro) doc.goTo(cuadro); pintar();
  }
  function quitar() {
    const doc = documento(), m = marcas(doc), lista = dibujos(doc), d = lista[actual(doc, lista)];
    if (!d || !m.puntos.has(d.numero)) { avisar("Este dibujo no tiene punto marcado · para borrar el dibujo, apagá «Marcar el punto»"); return; }
    anotar(m); m.puntos.delete(d.numero); pintar(); avisar("Punto quitado · Ctrl+Z lo devuelve");
  }
  function actual(doc, lista) {
    if (doc.layer?.cellAt(doc.frame) == null) return -1;
    let k = -1; for (let i = 0; i < lista.length; i++) if (lista[i].cuadro <= doc.frame) k = i;
    return k;
  }

  // La tira, el clic con Shift y la huella usan el mismo paso del sostenido.
  function claveActual(doc, dibujo) {
    const tramo = pasos(doc, [dibujo]);
    return tramo[actual(doc, tramo)].clave;
  }

  /* ── proponer: el centro de cada dibujo y los toques ──────────────────────── */
  function centros(doc, lista) {
    const hoja = document.querySelector("#dzCanvas > svg"), svg = document.createElementNS(NS, "svg"), out = new Map();
    svg.setAttribute("viewBox", hoja?.getAttribute("viewBox") || "0 0 1920 1080"); svg.style.cssText = "position:absolute;left:-9999px;width:100px;height:100px;visibility:hidden";
    document.body.appendChild(svg);
    try {
      for (const { numero } of lista) {
        if (out.has(numero)) continue;
        const d = doc.level && doc.level.byNumber(numero); if (!d || !d.content) continue;
        const g = document.createElementNS(NS, "g"); g.innerHTML = d.content; svg.appendChild(g);
        const b = g.getBBox(); g.remove();
        if (b.width || b.height) out.set(numero, { x: b.x + b.width / 2, y: b.y + b.height / 2, arriba: b.y, abajo: b.y + b.height });
      }
    } catch (_) { /* lo que no se pudo medir queda para marcar a mano */ } finally { svg.remove(); }
    return out;
  }
  /** Dónde toca algo que cae: los puntos más bajos de cada ida y vuelta. */
  function toques(ps) {
    const out = new Set(), min = 6; if (ps.length < 3) return out;
    const bajo = Math.max(...ps.map((p) => p.y));
    for (let i = 0; i < ps.length; i++) {
      const y = ps[i].y; let a = i - 1, b = i + 1;
      while (a >= 0 && y - ps[a].y < min && ps[a].y <= y) a--;
      while (b < ps.length && y - ps[b].y < min && ps[b].y <= y) b++;
      const viene = a < 0 ? i > 0 && bajo - y < min : ps[a].y < y, sigue = b >= ps.length ? bajo - y < min : ps[b].y < y;
      const cima = (i === 0 || ps[i - 1].y <= y) && (i === ps.length - 1 || ps[i + 1].y <= y || bajo - y < min);
      if (viene && sigue && cima && (a >= 0 || b < ps.length)) out.add(ps[i].clave);
    }
    return out;
  }
  /** Completa los que faltan. Lo marcado a mano sólo se cambia si se lo piden. */
  function proponer(todos) {
    const doc = documento(); if (!doc) return;
    const m = marcas(doc), lista = dibujos(doc);
    const cs = centros(doc, lista), v = [...cs.values()], ancho = (f) => Math.max(...v.map(f)) - Math.min(...v.map(f));
    anotar(m);
    for (const [n, p] of cs) if (todos === true || !m.puntos.has(n)) m.puntos.set(n, { x: p.x, y: p.y });
    // la sombra o el fondo estiran la caja: todas terminan en el mismo borde
    m.sombra = m.cosa !== "personaje" && v.length > 4 && ancho((p) => p.arriba) > 30 && ancho((p) => p.abajo) < .15 * ancho((p) => p.arriba);
    if (m.cosa !== "personaje") {
      if (todos === true || !m.piso.size) m.piso = toques(pasos(doc).filter((d) => m.puntos.has(d.numero)).map((d) => ({ ...visto(m.puntos.get(d.numero), d.matriz), clave: d.clave })));
      m.arranca = m.termina = true;
    }
    avisar(m.cosa === "personaje" ? "Puse el punto en el centro de cada dibujo: en un personaje es sólo un comienzo, llevalo a la cadera" : "Puse el punto en el centro de cada dibujo · corregí el que no esté bien"); pintar();
  }

  /* ── revisar ──────────────────────────────────────────────────────────────── */
  function resultado(doc) {
    const m = marcas(doc), ps = pasos(doc).filter((d) => m.puntos.has(d.numero)).map((d) => ({ cuadro: d.cuadro, clave: d.clave, ...visto(m.puntos.get(d.numero), d.matriz) }));
    const r = animation.revisarPeso.revisar(ps, { fps: doc.scene.fps, cosa: m.cosa, contactos: ps.filter((p) => m.piso.has(p.clave)).map((p) => p.cuadro), arrancaEnAire: m.arranca, terminaEnAire: m.termina });
    const num = (c) => ps.find((p) => p.cuadro === c)?.clave;
    for (const a of r.avisos) a.clave = [a.tipo, num(a.desde), num(a.hasta)].join(":");
    let rig = false; try { rig = typeof dzRigTracks === "function" && Object.keys(dzRigTracks()).length > 0; } catch (_) { /* sin rig */ }
    if (rig && ps.length) r.callados.push({ desde: ps[0].cuadro, hasta: ps[ps.length - 1].cuadro, motivo: "Lo que mueven los huesos del rig no entra en la cuenta." });
    return { ps, ...r };
  }

  /* ── el panel ─────────────────────────────────────────────────────────────── */
  function armarPanel() {
    if (panel) return panel;
    panel = document.createElement("section");
    panel.className = "dz-mesapeso"; panel.id = "dzMesaPeso"; panel.hidden = true; panel.setAttribute("aria-label", "Revisar el peso");
    const cosas = Object.entries(animation.peso.COSAS).map(([k, c]) => `<option value="${k}">${c.nombre}</option>`).join("");
    panel.innerHTML = `
      <header title="Arrastrá para correr la ventana"><b>Revisar el peso</b><button type="button" data-a="cerrar" aria-label="Cerrar" title="Cerrar (Esc)">×</button></header>
      <div class="mp-fila"><label>Qué es <select data-c="cosa"><option value="personaje">Un personaje</option>${cosas}</select></label>
        <button type="button" data-a="proponer" title="Pone el punto en el centro de cada dibujo. En una pelota, también dónde toca">Proponer</button></div>
      <button type="button" class="mp-marcar" data-a="marcar" title="Clic en la hoja: marca el punto y pasa al dibujo siguiente. Con Shift, además marca que toca el piso"></button>
      <div class="mp-tira" role="group" aria-label="Dibujos: arriba el punto, abajo el piso"></div>
      <p class="mp-ayuda">Arrastrá sobre la fila de abajo para marcar dónde toca el piso. Ctrl+Z deshace la marca; el botón Deshacer, el dibujo.</p>
      <div class="mp-fila"><label><input type="checkbox" data-c="arranca"> Arranca en el aire</label><label><input type="checkbox" data-c="termina"> Termina en el aire</label></div>
      <div class="mp-lista" aria-live="polite"></div>`;
    panel.addEventListener("click", alClic);
    panel.addEventListener("change", (e) => {
      const k = e.target.dataset.c, doc = documento(); if (!k || !doc) return;
      const m = marcas(doc); anotar(m); m[k] = k === "cosa" ? e.target.value : e.target.checked;
      if (k === "cosa" && m.cosa !== "personaje" && !m.puntos.size) proponer(); else pintar();
      e.target.blur();
    });
    // la ventana se corre: a veces tapa justo lo que hay que marcar
    panel.querySelector("header").addEventListener("pointerdown", (e) => {
      if (e.target.closest("button") || e.button) return;
      const r = panel.getBoundingClientRect(); llevando = { x: e.clientX - r.left, y: e.clientY - r.top }; e.preventDefault();
    });
    const tira = panel.querySelector(".mp-tira");
    tira.addEventListener("pointerdown", (e) => {
      const c = e.target.closest("[data-piso]"), doc = documento(); if (!c || !doc || e.button) return;
      anotar(marcas(doc)); pintando = { valor: !marcas(doc).piso.has(c.dataset.piso) }; piso(c.dataset.piso); e.preventDefault();
    });
    global.addEventListener("pointermove", (e) => {
      if (llevando) { lugar = { x: e.clientX - llevando.x, y: e.clientY - llevando.y }; ubicar(); return; }
      if (!pintando) return;
      const c = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-piso]"); if (c && panel.contains(c)) piso(c.dataset.piso);
    });
    global.addEventListener("pointerup", () => { pintando = llevando = null; });
    global.addEventListener("pointercancel", () => { pintando = llevando = null; });
    document.querySelector("#designView").appendChild(panel);
    return panel;
  }
  function piso(n) {
    const m = marcas(documento()); if (m.piso.has(n) === pintando.valor) return;
    if (pintando.valor) m.piso.add(n); else m.piso.delete(n); pintar();
  }
  function alClic(e) {
    const b = e.target.closest("button"), doc = documento(); if (!b || !doc) return;
    const m = marcas(doc), a = b.dataset.a; if (a !== "proponer") seguro = false;
    if (b.dataset.piso) { if (e.detail === 0) { anotar(m); pintando = { valor: !m.piso.has(b.dataset.piso) }; piso(b.dataset.piso); pintando = null; } return; }   // con el teclado
    if (b.dataset.ir) doc.goTo(+b.dataset.ir);
    else if (b.dataset.descartar) m.descartados.add(b.dataset.descartar);
    else if (a === "cerrar") return cerrar();
    else if (a === "proponer") {
      const faltan = dibujos(doc).some((d) => !m.puntos.has(d.numero));
      if (faltan) return proponer();
      if (seguro) { seguro = false; return proponer(true); }
      seguro = true; pintar(); avisar("Todos tienen su punto: otro clic los reemplaza por el centro del dibujo"); return;
    }
    else if (a === "marcar") marcando = !marcando;
    else if (a === "devolver") m.descartados.clear();
    if (e.detail) b.blur();                       // que las teclas vuelvan a la mesa
    pintar();
  }
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const rango = (a) => (a.desde === a.hasta ? `Cuadro ${a.desde}` : `Cuadros ${a.desde} a ${a.hasta}`);

  /** Arriba a la derecha de la mesa, o donde la dejó la persona, sin salirse. */
  function ubicar() {
    const c = document.querySelector("#dzCanvas").getBoundingClientRect(), w = panel.offsetWidth;
    const x = lugar ? lugar.x : c.right - w - 10, y = lugar ? lugar.y : c.top + 10;
    panel.style.left = Math.round(Math.max(4, Math.min(innerWidth - w - 4, x))) + "px"; panel.style.top = Math.round(Math.max(4, Math.min(innerHeight - 60, y))) + "px";
    panel.style.maxHeight = Math.max(200, Math.round(lugar ? innerHeight - Math.max(4, y) - 8 : c.height - 20)) + "px";
  }
  function pintar() {
    huella();
    const doc = documento(); if (!panel || !abierto) return;
    if (!doc || !doc.layer) { cerrar(); return; }
    const m = marcas(doc), lista = pasos(doc), k = actual(doc, lista), r = resultado(doc);
    panel.querySelector('[data-a="proponer"]').textContent = seguro ? "¿Reemplazar todos?" : "Proponer";
    panel.querySelector('[data-c="cosa"]').value = m.cosa;
    for (const c of ["arranca", "termina"]) panel.querySelector(`[data-c="${c}"]`).checked = m[c];
    const faltan = new Set(lista.filter((d) => !m.puntos.has(d.numero)).map((d) => d.numero)).size, bm = panel.querySelector(".mp-marcar");
    bm.classList.toggle("on", marcando); bm.setAttribute("aria-pressed", String(marcando));
    bm.textContent = marcando ? (faltan ? `Clic en la hoja: ${m.cosa === "personaje" ? "la cadera" : "el centro"} · faltan ${faltan}` : "Clic en la hoja: corregir el punto") : "Marcar el punto";
    document.querySelector("#dzCanvas").classList.toggle("marcando-peso", marcando);
    const vistos = r.avisos.filter((a) => !m.descartados.has(a.clave)), en = (c) => vistos.some((a) => c >= a.desde && c <= a.hasta);
    const tira = panel.querySelector(".mp-tira"), foco = tira.contains(document.activeElement) ? document.activeElement.dataset : null;
    tira.innerHTML = lista.map((d, i) => `<span class="mp-celda${i === k ? " aca" : ""}${en(d.cuadro) ? " raro" : ""}">
      <button type="button" data-ir="${d.cuadro}" class="${m.puntos.has(d.numero) ? "con" : ""}" title="Dibujo del cuadro ${d.cuadro}" aria-label="Ir al cuadro ${d.cuadro}${m.puntos.has(d.numero) ? ", con punto" : ", sin punto"}">${d.cuadro}</button>
      <button type="button" data-piso="${d.clave}" class="${m.piso.has(d.clave) ? "con" : ""}" aria-pressed="${m.piso.has(d.clave)}" aria-label="Toca el piso en el cuadro ${d.cuadro}"></button></span>`).join("");
    if (foco) tira.querySelector(foco.ir ? `[data-ir="${foco.ir}"]` : `[data-piso="${foco.piso}"]`)?.focus();
    const aca = tira.children[k]; if (aca && !pintando) { const x = aca.offsetLeft; if (x < tira.scrollLeft || x > tira.scrollLeft + tira.clientWidth - 30) tira.scrollLeft = x - tira.clientWidth / 2; }
    const bien = r.tramos.filter((t) => t.sinRarezas), fila = (clase, a, texto, extra = "") => `<div class="mp-item ${clase}"><button type="button" data-ir="${a.desde}">${rango(a)}</button><span>${esc(texto)}</span>${extra}</div>`;
    panel.querySelector(".mp-lista").innerHTML = (r.ps.length ? "" : `<p class="mp-ayuda">Marcá el mismo punto en cada dibujo y dónde toca el piso.</p>`) +
      (m.sombra ? `<p class="mp-ojo">¿El dibujo tiene sombra o fondo? Los centros salieron corridos: corregilos con un clic en la hoja.</p>` : "") +
      (lista.some((d) => d.matriz) && r.ps.length ? `<p class="mp-ayuda">Reviso el recorrido con el movimiento de la capa, como se ve al reproducir.</p>` : "") +
      vistos.map((a) => fila("pregunta", a, a.texto, `<button type="button" data-descartar="${a.clave}" aria-label="Descartar este aviso" title="Es a propósito">×</button>`)).join("") +
      bien.map((t) => fila("visto", t, "No vi nada raro en la caída.")).join("") +
      (r.ps.length ? r.callados.map((c) => fila("callado", c, "Sin revisar. " + c.motivo)).join("") : "") +
      (m.descartados.size ? `<button type="button" class="mp-devolver" data-a="devolver">Volver a mostrar los descartados</button>` : "");
    ubicar();
  }

  /* ── la huella en la hoja: adentro de un .dz-onion, que nunca se guarda ───── */
  function huella() {
    const svg = document.querySelector("#dzCanvas > svg"), doc = documento(); if (!svg) return;
    svg.querySelectorAll(":scope > g.dz-peso").forEach((n) => n.remove());
    if (!abierto || !doc || !doc.layer || dz().playback?.playing) return;
    const m = marcas(doc), lista = dibujos(doc), k = actual(doc, lista), ps = lista.map((d, i) => ({ ...d, i, p: m.puntos.get(d.numero) })).filter((d) => d.p); if (!ps.length) return;
    const e = 1 / (Math.sqrt(Math.abs(svg.getScreenCTM()?.a ** 2 + svg.getScreenCTM()?.b ** 2)) || 1), g = document.createElementNS(NS, "g"), n = (v) => +v.toFixed(2);
    g.setAttribute("class", "dz-onion dz-peso"); g.setAttribute("pointer-events", "none");
    g.innerHTML = `<polyline points="${ps.map((d) => n(d.p.x) + "," + n(d.p.y)).join(" ")}" fill="none" stroke="#2B7FFF" stroke-width="${n(1.5 * e)}" opacity=".7"/>` + ps.map(({ p, i, numero }) =>
      `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n((i === k ? 6 : 3.5) * e)}" fill="${i === k ? "#F0450E" : "#2B7FFF"}" stroke="#fff" stroke-width="${n(e)}"/>` +
      (m.piso.has(i === k ? claveActual(doc, lista[k]) : String(numero)) ? `<path d="M${n(p.x - 8 * e)} ${n(p.y + 10 * e)}h${n(16 * e)}" stroke="${i === k ? "#F0450E" : "#2B7FFF"}" stroke-width="${n(3 * e)}"/>` : "")).join("");
    svg.appendChild(g);
  }

  /* ── abrir, cerrar y el clic en la hoja ───────────────────────────────────── */
  function abrir() {
    const doc = documento();
    if (!doc || !doc.layer || !dibujos(doc).length) { avisar("Revisar el peso: esta capa no tiene dibujos"); return false; }
    if (dz().playback?.playing) dz().playback.stop();
    animation.calzar?.cerrar?.(true);
    abierto = true; marcando = true; armarPanel().hidden = false; pintar();
    avisar("Revisar el peso · elegí qué es y marcá el mismo punto en cada dibujo"); return true;
  }
  function cerrar() {
    if (!abierto) return false;
    abierto = false; if (panel) panel.hidden = true;
    document.querySelector("#dzCanvas")?.classList.remove("marcando-peso"); huella(); return true;
  }
  const alternar = () => (abierto ? cerrar() : abrir());
  global.addEventListener("pointerdown", (e) => {
    const d = dz(), lienzo = document.querySelector("#dzCanvas");
    if (!abierto || !marcando || !lienzo || !lienzo.contains(e.target) || e.button === 1) return;
    if (d.spaceDown || d.tool === "hand" || e.target.closest(".dz-disc,.dz-onionpanel")) return;
    e.preventDefault(); e.stopImmediatePropagation(); if (e.button) return;
    const doc = documento(), t = document.querySelector("#dzCanvas > svg")?.getScreenCTM(), lista = dibujos(doc), k = actual(doc, lista);
    if (!t || k < 0) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(t.inverse()), m = marcas(doc); anotar(m); seguro = m.sombra = false; const nuevo = !m.puntos.has(lista[k].numero);
    m.puntos.set(lista[k].numero, { x: p.x, y: p.y }); if (e.shiftKey) m.piso.add(claveActual(doc, lista[k]));
    if (nuevo && lista[k + 1]) doc.goTo(lista[k + 1].cuadro);          // corregir uno ya marcado no avanza
    pintar();
  }, true);
  global.addEventListener("keydown", (e) => { if (abierto && e.key === "Escape") { cerrar(); e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  // en captura y antes que app.js: con «marcar» encendido estas teclas son de las marcas
  global.addEventListener("keydown", (e) => {
    if (!abierto || !marcando || e.altKey || e.target.closest?.("input:not([type=checkbox]), textarea, [contenteditable=true]")) return;
    const ctrl = e.ctrlKey || e.metaKey, t = e.key.toLowerCase();
    if (ctrl && t === "z" && !e.shiftKey) volver("pila", "rehacer", "No quedan marcas por deshacer · para deshacer el dibujo, apagá «Marcar el punto»");
    else if (ctrl && (t === "y" || t === "z")) volver("rehacer", "pila", "No hay marcas por rehacer");
    else if (!ctrl && (e.key === "Delete" || e.key === "Backspace")) quitar();
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  global.addEventListener("resize", pintar);

  function enganchar() {
    const cebolla = global.dzOnionRender, menu = global.dzMenuAction;
    if (typeof cebolla === "function") global.dzOnionRender = Object.assign(function () {
      const r = cebolla.apply(this, arguments); if (abierto) { try { if (dz().playback?.playing) huella(); else pintar(); } catch (_) { /* no puede tumbar la mesa */ } } return r; }, cebolla);
    if (typeof menu === "function") global.dzMenuAction = Object.assign(function (act) { return act === "revisar-peso" ? alternar() : menu.apply(this, arguments); }, menu);
  }
  animation.mesaPeso = { abrir, cerrar, alternar, proponer, toques, dibujos, pasos, resultado: () => resultado(documento()), abierto: () => abierto };
  global.dzRevisarPeso = alternar;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", enganchar, { once: true }); else enganchar();
})(window);
