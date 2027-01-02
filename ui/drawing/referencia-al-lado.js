/* ════════════════════════════════════════════════════════════════════════
   PANTALLA DIVIDIDA: LA REFERENCIA AL LADO DEL DIBUJO

   Pedido de Mauro (ene-2027): «dividir una pantalla en dos para poder copiar
   una referencia sin calcarla». Importar imagen la pone DEBAJO del dibujo, al
   50 %, para calcar. Acá la imagen queda en su propia mitad: se mira y se
   copia a ojo.

   La imagen NO entra al documento: no se guarda en el .low, no se exporta y
   no aparece en las capas. Dura lo que dura LOW abierto.

   Tiene su propio acercamiento, separado del de la hoja, y se puede espejar o
   pasar a grises (los dos trucos de siempre para ver proporción y valores).

   @module drawing/referencia-al-lado
   ════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = (global.LOW = global.LOW || {});
  const doc = global.document, MIN = 180, CLAVE = "low.referencia.lado";
  const D = () => (typeof DZ !== "undefined" ? DZ : null);
  const mesa = () => doc.getElementById("dzCanvas");
  const avisar = (t) => { if (typeof global.dzSetStatus === "function") global.dzSetStatus(t); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const E = { abierta: false, zoom: 1, x: 0, y: 0, espejo: false, grises: false, ajustada: true, lado: "izquierda", parte: .5, nombre: "" };
  try { const g = JSON.parse(global.localStorage.getItem(CLAVE) || "{}");
    if (g.lado === "derecha") E.lado = g.lado;
    if (g.parte > .1 && g.parte < .9) E.parte = g.parte; } catch (_) { /* sin almacenamiento */ }
  const recordar = () => { try { global.localStorage.setItem(CLAVE, JSON.stringify({ lado: E.lado, parte: E.parte })); } catch (_) { /* idem */ } };

  let panel = null, divisor = null, area = null, img = null, antes = null;

  function armar() {
    if (panel) return;
    panel = doc.createElement("section");
    panel.id = "dzReferencia"; panel.className = "dz-referencia"; panel.setAttribute("aria-label", "Referencia");
    panel.innerHTML = `<header><strong>Referencia</strong><span class="ref-nombre"></span>
      <button type="button" data-ref="cargar" title="Elegir otra imagen">Cambiar</button>
      <button type="button" data-ref="ajustar" title="Ver la imagen entera (doble clic)">Ajustar</button>
      <button type="button" data-ref="espejo" aria-pressed="false" title="Ver la referencia espejada">Espejar</button>
      <button type="button" data-ref="grises" aria-pressed="false" title="Ver la referencia en grises, para comparar los valores">Grises</button>
      <button type="button" data-ref="lado" title="Pasar la referencia al otro lado">Cambiar de lado</button>
      <button type="button" data-ref="cerrar" aria-label="Cerrar la referencia" title="Cerrar la referencia">×</button></header>
      <div class="ref-area"><img alt="" draggable="false" hidden>
        <div class="ref-vacia"><button type="button" data-ref="cargar">Elegir una imagen</button><p>o arrastrala hasta acá</p></div></div>`;
    divisor = doc.createElement("div");
    divisor.className = "dz-ref-divisor"; divisor.title = "Arrastrá para repartir el espacio · doble clic: mitad y mitad";
    area = panel.querySelector(".ref-area"); img = area.querySelector("img");
    panel.addEventListener("click", (e) => {
      const b = e.target.closest("[data-ref]"); if (!b) return;
      b.blur();                                   // que la barra espaciadora siga siendo la mano
      ({ cargar, ajustar, cerrar, lado: cambiarLado,
        espejo: () => { E.espejo = !E.espejo; pintar(); },
        grises: () => { E.grises = !E.grises; pintar(); } })[b.dataset.ref]();
    });
    // moverla: con cualquier puntero, sin tocar la herramienta de dibujo
    let agarre = null;
    area.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button") || img.hidden) return;
      e.preventDefault(); area.setPointerCapture(e.pointerId);
      agarre = { id: e.pointerId, x: e.clientX - E.x, y: e.clientY - E.y };
    });
    area.addEventListener("pointermove", (e) => {
      if (!agarre || e.pointerId !== agarre.id) return;
      E.x = e.clientX - agarre.x; E.y = e.clientY - agarre.y; E.ajustada = false; pintar();
    });
    for (const t of ["pointerup", "pointercancel"]) area.addEventListener(t, () => { agarre = null; });
    area.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) ajustar(); });
    area.addEventListener("wheel", (e) => {
      e.preventDefault(); e.stopPropagation();
      if (img.hidden) return;
      const r = area.getBoundingClientRect(), px = e.clientX - r.left - r.width / 2, py = e.clientY - r.top - r.height / 2;
      const z = clamp(E.zoom * Math.exp(-clamp(e.deltaY, -240, 240) * .0015), .02, 40), k = z / E.zoom;
      E.x = px - (px - E.x) * k; E.y = py - (py - E.y) * k; E.zoom = z; E.ajustada = false; pintar();
    }, { passive: false });
    panel.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); });
    panel.addEventListener("drop", (e) => {
      e.preventDefault(); e.stopPropagation();
      const f = [...(e.dataTransfer?.files || [])].find((x) => /^image\//.test(x.type));
      if (!f) return avisar("Eso no es una imagen");
      const l = new FileReader();
      l.onload = () => poner(l.result, f.name); l.onerror = () => avisar("No pude leer esa imagen");
      l.readAsDataURL(f);
    });
    divisor.addEventListener("pointerdown", (e) => {
      e.preventDefault(); divisor.setPointerCapture(e.pointerId);
      const total = panel.offsetWidth + mesa().offsetWidth, r = panel.getBoundingClientRect();
      const mover = (ev) => {
        const w = E.lado === "derecha" ? r.right - ev.clientX : ev.clientX - r.left;
        E.parte = clamp(w / total, MIN / total, 1 - MIN / total); repartir();
      };
      const fin = () => { divisor.removeEventListener("pointermove", mover); recordar(); };
      divisor.addEventListener("pointermove", mover);
      divisor.addEventListener("pointerup", fin, { once: true }); divisor.addEventListener("pointercancel", fin, { once: true });
    });
    divisor.addEventListener("dblclick", () => { E.parte = .5; repartir(); recordar(); });
    if (global.ResizeObserver) new ResizeObserver(() => { if (E.ajustada) ajustar(); }).observe(area);
  }

  /** La hoja y la referencia se reparten el lugar en proporción: si se achica
   *  la ventana o se abre un panel, las dos ceden. */
  function repartir() {
    panel.style.flexGrow = String(E.parte * 100);
    mesa().style.flexGrow = E.abierta ? String((1 - E.parte) * 100) : "";
  }
  function ubicar() {
    if (E.lado === "derecha") mesa().after(divisor, panel); else mesa().before(panel, divisor);
  }
  function pintar() {
    img.style.transform = `translate(-50%, -50%) translate(${E.x}px, ${E.y}px) scale(${E.espejo ? -E.zoom : E.zoom}, ${E.zoom})`;
    img.style.filter = E.grises ? "grayscale(1)" : "";
    for (const k of ["espejo", "grises"]) { const b = panel.querySelector(`[data-ref="${k}"]`); b.classList.toggle("on", E[k]); b.setAttribute("aria-pressed", String(E[k])); }
    const n = panel.querySelector(".ref-nombre"); n.textContent = E.nombre; n.title = E.nombre;
  }
  function ajustar() {
    E.x = 0; E.y = 0; E.ajustada = true;
    if (img.naturalWidth && area.clientWidth > 20 && area.clientHeight > 20)
      E.zoom = Math.min((area.clientWidth - 16) / img.naturalWidth, (area.clientHeight - 16) / img.naturalHeight);
    pintar();
  }
  async function poner(src, nombre) {
    const prueba = new Image(); prueba.src = src;
    try { await prueba.decode(); } catch (_) { avisar("No pude abrir esa imagen como referencia"); return false; }
    abrir();
    img.src = src; try { await img.decode(); } catch (_) { /* ya se decodificó recién */ }
    img.hidden = false; panel.querySelector(".ref-vacia").hidden = true;
    E.nombre = nombre || ""; ajustar();
    avisar("Referencia al lado: rueda para acercar, arrastrar para mover. No se guarda en el dibujo");
    return true;
  }
  async function cargar() {
    let r = null;
    try { r = await api.import_ref_image(); } catch (_) { r = { error: "no pude abrir el diálogo" }; }
    if (!r || r.cancel) return false;
    if (r.error) { avisar(r.error); return false; }
    return poner(r.data, r.name);
  }

  const encuadrar = () => global.requestAnimationFrame(() => { try { global.dzFitView?.(); } catch (_) { /* sin hoja */ } });
  function abrir() {
    if (E.abierta || !mesa()) return;
    armar();
    const d = D(); antes = d ? { zoom: d.zoom, panX: d.panX, panY: d.panY, viewRot: d.viewRot } : null;
    E.abierta = true; ubicar(); repartir(); pintar();
    encuadrar();                                  // la hoja entera en la mitad que le quedó
  }
  function cerrar() {
    if (!E.abierta) return;
    E.abierta = false; panel.remove(); divisor.remove(); mesa().style.flexGrow = "";
    const d = D();
    if (d && antes) { Object.assign(d, antes); global.requestAnimationFrame(() => global.dzApplyZoom?.()); }   // la vista que tenía
    antes = null;
  }
  function cambiarLado() { E.lado = E.lado === "derecha" ? "izquierda" : "derecha"; ubicar(); repartir(); recordar(); }
  const alternar = () => (E.abierta ? cerrar() : abrir());

  function enganchar() {
    const orig = global.dzMenuAction;
    if (typeof orig !== "function" || orig.__referencia) return;
    const f = function (act) { if (act === "referencia-lado") return alternar(); return orig.apply(this, arguments); };
    Object.assign(f, orig); f.__referencia = true; global.dzMenuAction = f;
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", () => setTimeout(enganchar, 0), { once: true });
  else setTimeout(enganchar, 0);

  LOW.referenciaAlLado = { abrir, cerrar, alternar, poner, cargar, ajustar, estado: () => ({ ...E }) };
})(window);
