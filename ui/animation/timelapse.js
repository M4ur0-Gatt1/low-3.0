/* ══════════════════════════════════════════════════════════════════════════
   TIMELAPSE: GRABAR EL PROCESO (como en Clip Studio Paint)

   Pedido de Mauro (ene-2027): «quiero la función timelapse para grabar el
   proceso como en Clip Studio Paint».

   Archivo → Timelapse (grabar el proceso)… prende la grabación de ESTE
   documento. Desde ahí, cada cambio del dibujo deja un cuadro: el lienzo solo,
   sin paneles ni papel cebolla, y sin importar el zoom. Al exportar se elige
   duración (15, 30, 60 s o todo), tamaño y proporción, y sale un MP4.

   CÓMO NO MOLESTA AL DIBUJAR. No se engancha al trazo: mira la `revision` de
   la escena, que sube con cada cambio y no al navegar, y la pila de Rehacer
   (deshacer un trazo no sube la revisión).
   El cuadro se saca con el lápiz LEVANTADO y la máquina libre, y cuanto más
   cuesta uno, más espera el siguiente y más larga tiene que ser la pausa: en
   una escena pesada hay menos cuadros, no más demora. Medido: 20 a 60 ms con 300
   trazos, 170 ms con 1500, medio segundo con 5000.

   Los cuadros van al disco (timelapse.py); el .low lleva `scene.timelapse`, que
   es sólo el id y si está prendido. Si el disco falla, se deja de grabar y se
   dice: el dibujo no se entera.

   @module animation/timelapse
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LADO = 1280, CALIDAD = 0.88;
  const MIRAR = 250, QUIETO = 180;          // ms entre miradas; ms desde que se levantó el lápiz
  const SIEMPRE = "low.timelapse.siempre";  // «grabar siempre los documentos nuevos»

  const dz = () => (typeof DZ !== "undefined" ? DZ : null);
  const doc = () => dz()?.doc || null;
  const puente = () => { try { return typeof api !== "undefined" && api ? api : null; } catch (_) { return null; } };
  const avisar = (t) => { if (typeof global.dzSetStatus === "function") global.dzSetStatus(t); };
  const sePuede = () => typeof puente()?.timelapse_cuadro === "function";

  /** Lo que no viaja en el archivo: por documento abierto. */
  const marca = (d) => d.scene.revision + ":" + (d.history?.redoStack.length || 0);
  const estados = new WeakMap();
  function estado(d) {
    let e = estados.get(d);
    if (!e) { e = { marca: marca(d), ultimo: "", n: null, fallas: 0, roto: "" }; estados.set(d, e); }
    return e;
  }
  const graba = (d) => !!(d && d.scene.timelapse && d.scene.timelapse.grabando && !estado(d).roto);

  let apretado = false, soltado = 0, libre = 0, pausa = QUIETO, enCurso = null, pedido = false;

  /* ── sacar un cuadro ───────────────────────────────────────────────────── */
  async function rasterizar(svg) {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const img = new Image();
      await new Promise((ok, mal) => { img.onload = ok; img.onerror = () => mal(Error("no se pudo dibujar el cuadro")); img.src = url; });
      const w = img.naturalWidth || 1920, h = img.naturalHeight || 1080, k = Math.min(1, LADO / Math.max(w, h));
      const c = document.createElement("canvas");
      c.width = Math.max(2, Math.round(w * k)); c.height = Math.max(2, Math.round(h * k));
      const x = c.getContext("2d", { willReadFrequently: true });   // se lee enseguida: en la placa tarda el doble
      x.fillStyle = "#ffffff"; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", CALIDAD));
      if (!blob) throw Error("no se pudo dibujar el cuadro");
      return await new Promise((ok, mal) => { const f = new FileReader();
        f.onload = () => ok(String(f.result).split(",")[1]); f.onerror = () => mal(f.error); f.readAsDataURL(blob); });
    } finally { URL.revokeObjectURL(url); }
  }

  async function sacar(d) {
    const e = estado(d), desde = performance.now();
    e.marca = marca(d);
    try {
      const jpeg = await rasterizar(global.dzExportCuadroSvg(d.frame, false));
      const costo = performance.now() - desde;
      libre = performance.now() + Math.min(60000, costo * (costo < 150 ? 3 : 6));
      pausa = costo < 150 ? QUIETO : Math.min(2000, costo * 4);
      if (jpeg === e.ultimo) return;
      const r = await puente().timelapse_cuadro(d.scene.timelapse.id, d.path || null, jpeg);
      if (!r || r.error) throw Error((r && r.error) || "el programa no contestó");
      // otro id: el documento se guardó con otro nombre y se llevó su copia
      if (d.scene.timelapse) d.scene.timelapse.id = r.id;
      e.ultimo = jpeg; e.n = r.n; e.fallas = 0;
    } catch (err) {
      libre = performance.now() + 1000;
      e.marca = "";                          // ese cambio sigue sin grabarse: se reintenta
      if (++e.fallas >= 3) {
        e.roto = (err && err.message) || String(err);
        avisar("El timelapse dejó de grabar: " + e.roto + ". Tu dibujo no se tocó.");
      }
    } finally {
      pintarLuz();
    }
  }
  /** De a uno, siempre: quien llega mientras se saca otro, espera a ese. */
  function capturar(d) {
    const antes = enCurso || Promise.resolve();
    const este = antes.then(() => sacar(d)).finally(() => { if (enCurso === este) enCurso = null; });
    enCurso = este;
    return este;
  }

  function mirar() {
    const d = doc();
    pintarLuz();
    if (!graba(d) || pedido || enCurso || marca(d) === estado(d).marca) return;
    const ahora = performance.now();
    // quien dibuja sin parar no hace pausas: pasados 3 s alcanza con levantar el lápiz
    const espera = ahora - libre > 3000 ? QUIETO : pausa;
    if (apretado || ahora < libre || ahora - soltado < espera || typeof global.dzExportCuadroSvg !== "function") return;
    pedido = true;
    const ya = () => { pedido = false; if (!apretado && doc() === d && graba(d)) capturar(d); };
    if (global.requestIdleCallback) global.requestIdleCallback(ya, { timeout: 1000 }); else setTimeout(ya, 0);
  }

  /* ── prender, apagar, borrar ───────────────────────────────────────────── */
  const idNuevo = () => "tl_" + [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

  /** El .low tiene que recordar el cambio: queda «sin guardar» como con cualquier otro. */
  function recordar(d) {
    d.touch();
    estado(d).marca = marca(d);
    if (typeof global.dzMarkDirty === "function") global.dzMarkDirty();
  }
  async function prender(d, callado) {
    if (!d || !sePuede()) return false;
    const e = estado(d);
    e.roto = ""; e.fallas = 0;
    d.scene.timelapse = { id: d.scene.timelapse?.id || idNuevo(), grabando: true };
    if (!callado) recordar(d);
    await capturar(d);                       // de dónde se parte
    if (!callado && !e.roto) avisar("Grabando el proceso · Archivo → Timelapse para exportar el video");
    return !e.roto;
  }
  function apagar(d) {
    if (!d?.scene.timelapse) return;
    d.scene.timelapse.grabando = false;
    estado(d).roto = "";
    recordar(d); pintarLuz();
    avisar("Timelapse en pausa: lo grabado queda guardado");
  }
  async function borrar(d) {
    const t = d.scene.timelapse;
    if (!t) return;
    if (enCurso) await enCurso;
    const r = await puente().timelapse_borrar(t.id);
    if (r && r.error) return avisar("No pude borrar la grabación: " + r.error);
    d.scene.timelapse = null;
    Object.assign(estado(d), { ultimo: "", n: 0, roto: "" });
    recordar(d); pintarLuz();
    avisar("Grabación borrada");
  }

  async function exportar(d, op) {
    const a = puente();
    // lo último que se dibujó tiene que estar en el video
    if (graba(d) && marca(d) !== estado(d).marca) await capturar(d);
    else if (enCurso) await enCurso;
    const e = await a.pick_export_target(d.path || null, "timelapse", d.scene.name || "dibujo");
    if (!e || e.cancel) return { cancel: true };
    if (e.error) return e;
    avisar("Armando el video del proceso…");
    const r = await a.timelapse_exportar(d.scene.timelapse.id, e.path, op.segundos, op.lado, op.proporcion);
    avisar(r.error ? "No pude armar el video: " + r.error : "Timelapse exportado: " + r.path);
    return r;
  }

  /* ── la luz roja: sólo mientras graba ──────────────────────────────────── */
  function pintarLuz() {
    const d = doc(), roto = !!(d && d.scene.timelapse?.grabando && estado(d).roto), ver = graba(d) || roto;
    let b = document.getElementById("dzTimelapseLuz");
    if (!b) {
      const titulo = ver && document.getElementById("dzTitle");
      if (!titulo) return;
      b = document.createElement("button");
      b.id = "dzTimelapseLuz"; b.type = "button"; b.className = "dz-tl-luz";
      b.title = "Se está grabando el proceso de este documento: clic para pausar o exportar";
      b.onclick = () => { b.blur(); ventana(); };
      titulo.before(b);
    }
    if (b.hidden === ver) b.hidden = !ver;
    const texto = roto ? "Timelapse detenido" : "Timelapse";
    if (ver && b.textContent !== texto) b.textContent = texto;
    b.classList.toggle("roto", roto);
  }

  /* ── la ventana ────────────────────────────────────────────────────────── */
  const op = { segundos: 30, lado: 1280, proporcion: "original" };
  const lista = (id, opciones, actual) => `<select id="${id}">` + opciones.map(([v, t]) =>
    `<option value="${v}"${String(v) === String(actual) ? " selected" : ""}>${t}</option>`).join("") + "</select>";

  async function ventana() {
    const d = doc();
    if (!d) return avisar("Abrí o creá un documento para grabar su proceso");
    if (!sePuede()) return avisar("El timelapse necesita el programa LOW instalado: acá no hay dónde guardar los cuadros");
    if (enCurso) await enCurso;
    let hay = { n: 0, bytes: 0 };
    if (d.scene.timelapse) {
      const r = await puente().timelapse_abrir(d.scene.timelapse.id, d.path || null);
      if (r && !r.error) { hay = r; if (d.scene.timelapse) d.scene.timelapse.id = r.id; }
    }
    if (doc() !== d) return;
    const on = graba(d), roto = estado(d).roto, mb = (hay.bytes / 1048576).toFixed(1).replace(".", ",");
    global.openModal(`<div class="dz-tl-ventana"><h2>Timelapse</h2>
      <div class="sub">Graba cómo se va haciendo el dibujo y arma un video acelerado.</div>
      <div class="dz-tl-estado${on ? " on" : ""}"><b>${on ? "Grabando" : roto ? "Detenido" : hay.n ? "En pausa" : "Sin grabar"}</b>
        <span>${hay.n === 1 ? "1 cuadro" : hay.n + " cuadros"}</span><span>${mb} MB</span>
        <button class="${on ? "ghost" : "primary"}" id="tlGrabar">${on ? "Pausar" : hay.n ? "Seguir grabando" : "Empezar a grabar"}</button></div>
      <p class="m-msg dz-tl-error" id="tlError"${roto ? "" : " hidden"}></p>
      <label class="dz-tl-siempre"><input type="checkbox" id="tlSiempre"${siempre() ? " checked" : ""}> <span>Grabar siempre los documentos nuevos</span></label>
      <div class="dz-tl-opciones">
        <label><span>Duración</span>${lista("tlDura", [[15, "15 segundos"], [30, "30 segundos"], [60, "60 segundos"], ["todo", "Todo"]], op.segundos ?? "todo")}</label>
        <label><span>Tamaño</span>${lista("tlLado", [[1280, "1280 px"], [1080, "1080 px"], [720, "720 px"]], op.lado)}</label>
        <label><span>Proporción</span>${lista("tlProp", [["original", "Original"], ["16:9", "16:9"], ["4:3", "4:3"], ["1:1", "1:1"], ["4:5", "4:5"], ["9:16", "9:16"]], op.proporcion)}</label>
      </div>
      <div class="sub">La grabación queda en esta computadora: no viaja adentro del documento.</div>
      <div class="m-actions"><button class="ghost" id="tlBorrar"${hay.n ? "" : " disabled"}>Borrar grabación…</button>
        <button class="ghost" id="mCancel">Cerrar</button>
        <button class="primary" id="tlExportar"${hay.n ? "" : " disabled"}>Exportar video…</button></div></div>`);
    const $ = (id) => document.getElementById(id);
    if (roto) $("tlError").textContent = roto;
    $("mCancel").onclick = global.closeModal;
    $("tlSiempre").onchange = (ev) => { try { localStorage.setItem(SIEMPRE, ev.target.checked ? "1" : "0"); } catch (_) { /* sin lugar: vale por ahora */ } };
    $("tlDura").onchange = (ev) => { op.segundos = ev.target.value === "todo" ? null : +ev.target.value; };
    $("tlLado").onchange = (ev) => { op.lado = +ev.target.value; };
    $("tlProp").onchange = (ev) => { op.proporcion = ev.target.value; };
    $("tlGrabar").onclick = async () => {
      if (on) { apagar(d); global.closeModal(); return; }
      $("tlGrabar").disabled = true;
      if (await prender(d)) global.closeModal(); else ventana();
    };
    $("tlBorrar").onclick = async () => {
      const si = await global.dzConfirmModal("Se borran los cuadros grabados de este documento y no se pueden recuperar. El dibujo no cambia.",
        { title: "Borrar la grabación", ok: "Borrar", danger: true });
      if (si) await borrar(d);
      ventana();
    };
    $("tlExportar").onclick = async () => {
      const b = $("tlExportar"), error = $("tlError");
      b.disabled = true; b.textContent = "Armando el video…"; error.hidden = true;
      let r;
      try { r = await exportar(d, op); } catch (err) { r = { error: (err && err.message) || String(err) }; }
      if (!b.isConnected) return;            // se cerró la ventana: queda el aviso de la barra
      if (!r.error && !r.cancel) return global.closeModal();
      b.disabled = false; b.textContent = "Exportar video…";
      if (r.error) { error.textContent = r.error; error.hidden = false; }
    };
  }

  /* ── enganches, sin tocar app.js ───────────────────────────────────────── */
  function siempre() { try { return localStorage.getItem(SIEMPRE) === "1"; } catch (_) { return false; } }

  const nueva = global.dzEscenaNueva;
  if (typeof nueva === "function") global.dzEscenaNueva = async function () {
    const r = await nueva.apply(this, arguments);
    // callado: un documento recién nacido no puede aparecer «sin guardar»
    if (r && siempre()) prender(doc(), true);
    return r;
  };

  const suelta = () => { apretado = false; soltado = performance.now(); };
  global.addEventListener("pointerdown", () => { apretado = true; }, true);
  global.addEventListener("pointerup", suelta, true);
  global.addEventListener("pointercancel", suelta, true);
  global.addEventListener("blur", suelta);
  setInterval(mirar, MIRAR);

  global.LOW = global.LOW || {};
  global.LOW.timelapse = { ventana, prender, apagar, borrar, exportar, graba, estado };
})(typeof window !== "undefined" ? window : globalThis);
