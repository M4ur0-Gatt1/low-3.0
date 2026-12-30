/* ══ ARNÉS DE PRUEBAS — mock del puente pywebview ══
   Permite abrir la UI completa de LOW en un navegador común para probar y
   verificar (a mano o automatizado) sin la app Python:

     cd low && python -m http.server 8791
     → http://localhost:8791/ui/index.html?mock=1

   SOLO se activa con ?mock=1 en la URL: la app real (pywebview) jamás pasa
   query params, así que este archivo es inerte en producción.
   Cualquier método no listado devuelve una promesa vacía ({}). */
(function () {
  if (!new URLSearchParams(location.search).has("mock")) return;
  // `?mock=1` es una opción explícita de pruebas: debe reemplazar incluso el
  // contenedor vacío que algunos navegadores embebidos inyectan antes de cargar.

  // diseño de muestra: dos capas <g> con profundidad + una capa SUELTA
  // (el <path> superior) para poder probar el flujo "capa suelta" del 3D
  const SAMPLE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080" preserveAspectRatio="xMidYMid meet">' +
    '<rect width="1920" height="1080" fill="#ffffff"/>' +                          // fondo real, como los diseños de LOW
    '<g data-low="plano"><circle cx="510" cy="620" r="150" fill="#F0450E"/>' +
    '<rect x="300" y="760" width="480" height="40" fill="#171716"/></g>' +
    '<g data-low="plano" data-z="140"><rect x="330" y="330" width="420" height="260" fill="#33B5E8" opacity="0.85"/></g>' +
    '<path d="M 200 200 L 400 260 L 340 380 Z" fill="#F0A030"/>' +
    '</svg>';

  const STATE = {
    version: "mock", zoom: 1.0, theme: "dark",
    ws: "C:\\mock\\proyecto", branch: "", session_id: "mock",
    providers: [{ name: "mock", has_key: true }], provider: "mock",
    model: "mock-1", models: ["mock-1"], langs: ["python"], apis: 1,
    tree: [], routines: [], agent: {}, ssh_hosts: [], chain: [],
  };

  const impl = {
    log_js: m => console.log("[js→py]", m),
    // Importar capas (PSD/ORA): una prueba pone en window.__importCapas lo que
    // devolvería el backend (capas_archivo.py); sin eso, «cancelado».
    import_capas: async () => (window.__importCapas ? window.__importCapas() : { cancel: true }),
    // Editor PDF: una prueba pone el PDF en window.__pdfAbrir; lo guardado
    // queda en window.__pdfGuardado (base64) para verificarlo.
    imagen_abrir: async (ruta) => (window.__imagenAbrir ? window.__imagenAbrir(ruta) : { error: "no existe " + ruta }),
    pdf_abrir: async (ruta) => (window.__pdfAbrir ? window.__pdfAbrir(ruta) : { cancel: true }),
    pdf_guardar: async (ruta, data) => { window.__pdfGuardado = { ruta, data }; return { ok: true, name: String(ruta).split(/[\\/]/).pop(), path: ruta }; },
    // Imprimir: el diálogo de Windows no existe acá; se cuenta el pedido.
    archivos_pendientes: async () => { const r = window.__pendientes || []; window.__pendientes = []; return r; },
    editor_ia: async (modo, d) => {
      (window.__editorIa = window.__editorIa || []).push({ modo, d });
      if (window.__editorIaRespuesta) return window.__editorIaRespuesta(modo, d);
      if (modo === "explicar") return { ok: true, modelo: "mock-1", texto: "Suma dos números y devuelve el resultado." };
      if (modo === "arreglar") return { ok: true, modelo: "mock-1", codigo: d.archivo.replace("prin(", "print("), texto: "faltaba la t de print" };
      return { ok: true, modelo: "mock-1", costo: 0.0012, ms: 900, codigo: d.seleccion.toUpperCase() };
    },
    open_dialog: async (tipo) => { (window.__dialogos = window.__dialogos || []).push(tipo || null); return window.__abrirDialogo ? window.__abrirDialogo(tipo) : null; },
    mcp_estado: async () => window.__mcpActivo
      ? { activo: true, url: "http://127.0.0.1:47142/mcp", clave: "clave-de-prueba", puerto: 47142, exe: "C:\\LOW\\LOW.exe", congelado: true, script: "" }
      : { activo: false, safe_mode: false },
    mcp_activar: async (activo) => { window.__mcpActivo = !!activo; return window.pywebview.api.mcp_estado(); },
    mcp_resultado: async (id, r) => { (window.__mcpResultados = window.__mcpResultados || {})[id] = r; return { ok: true }; },
    pdf_imprimir: async (o) => { window.__pdfImpreso = (window.__pdfImpreso || 0) + 1; (window.__impresiones = window.__impresiones || []).push(o || null);
      if (o) { const { paginas, nombre, ...g } = o; window.__impGuardada = g; }
      if (o && o.impresora === ":pdf") return window.__pdfDestino === null ? { ok: false, cancel: true } : { ok: true, path: window.__pdfDestino || "C:/Planos/" + o.nombre + ".pdf", name: o.nombre + ".pdf" };
      return { ok: true }; },
    impresoras: async () => ({ lista: ["RICOH MP C2594exJ PCL 6", "RICOH MP C2004ex PCL 6", "KONICA MINOLTA C3080/C3070PS"], predeterminada: "RICOH MP C2004ex PCL 6", guardada: window.__impGuardada || {} }),
    impresora_preferencias: async (n) => { (window.__prefsImpresora = window.__prefsImpresora || []).push(n); return { ok: true }; },
    pdf_guardar_como: async (nombre, data) => { window.__pdfGuardado = { ruta: nombre, data }; return { ok: true, name: nombre, path: "C:/mock/" + nombre }; },
    // Dónde guardar lo exportado: el mock no tiene diálogo nativo. Una prueba
    // lo decide con window.__destinoExport; sin eso, {} = export/ como siempre.
    pick_export_target: async (path, kind, nombre) =>
      (window.__destinoExport ? window.__destinoExport(path, kind, nombre) : {}),
    export_premiere: async (path, frames, xml, wav, name) => {
      window.__premiere = { path, frames: (frames || []).length, xml, wav: !!wav, name };
      return { path: "C:\\mock\\export\\" + name + "_premiere", name: name + ".xml",
        frames: (frames || []).length, audio: !!wav };
    },
    crash_report: async (data) => {
      // el mock imita la lista blanca del puente: si el informe filtra algo
      // privado, la prueba tiene que poder verlo
      const permitidos = ["motivo", "error", "origen", "version", "sistema", "gpu",
        "escena", "ultimoComando", "herramienta", "cuandoUI"];
      const limpio = {}; permitidos.forEach(k => { if (data && data[k] != null) limpio[k] = data[k]; });
      window.__ultimoInforme = { enviado: data, guardado: limpio };
      return { path: "C:\\mock\\fallos\\fallo-mock.json", name: "fallo-mock.json", campos: Object.keys(limpio).sort() };
    },
    // La bitácora de la prueba maestra (§15). El mock la deja a la vista para
    // que el recorrido pueda comprobar QUE SE ESCRIBE y con qué forma: sin eso
    // el instrumento podría medir bien y no guardar nada.
    session_log: async (data) => {
      window.__ultimaBitacora = data;
      return { path: "C:\mock\sesiones\prueba15-mock.json",
        name: "prueba15-mock.json", carpeta: "C:\mock\sesiones" };
    },
    // paneles separados: el mock guarda el buzón en memoria y deja ver los
    // comandos, para poder probar el flujo sin ventanas nativas
    __panels: {},
    panel_state: async (kind, state) => { const M = impl.__panels;
      if (state) { M[kind] = state; return state; } return M[kind] || {}; },
    panel_command: async (kind, action, payload) => {
      window.lowPanelCommand && window.lowPanelCommand({ kind, action, payload }); return { ok: true }; },
    open_panel: async kind => { (window.__opened = window.__opened || []).push(kind); return { ok: true, mock: true }; },
    panel_closed: async () => ({ ok: true }),
    get_state: async () => {
      const seguro = new URLSearchParams(location.search).has("safe");
      const base = seguro ? { ...STATE, safe_mode: true, ws: null, branch: "", tree: [] } : { ...STATE };
      // Doble clic en un .low: el puente real entrega el archivo UNA sola vez y
      // despues lo limpia, para que un refresco no lo reabra encima del trabajo.
      base.open_file = STATE.__abrir || window.__abrirAlIniciar || null; window.__abrirAlIniciar = null;
      STATE.__abrir = null;
      return base;
    },
    // Mismo contrato que el puente: {path, name, content} o {error}
    open_file: async (path) => (window.__lowFiles || {})[path]
      || { error: "no existe " + path },
    enter_safe_mode: async () => ({ ok: true }),
    // BIBLIOTECAS DE PINCELES (brush_import.py en la app real): en memoria
    __pinceles: {},
    brush_libraries: async () => {
      try { Object.assign(impl.__pinceles, JSON.parse(sessionStorage.getItem("mock.pinceles.propios") || "{}")); } catch (_) { /* sin almacén */ }
      return { libraries: Object.values(impl.__pinceles).map((l) => ({ id: l.id, name: l.name, format: l.format, count: l.brushes.length, own: !!l.own })) };
    },
    brush_library: async (id) => impl.__pinceles[id] || { error: "no existe " + id },
    remove_brush_library: async (id) => { const ok = !!impl.__pinceles[id]; delete impl.__pinceles[id]; return { ok }; },
    // Mis pinceles: en la app real es un archivo; acá sobrevive a recargar la página (sessionStorage)
    save_own_brush_library: async (lib) => {
      if (!/^[a-z0-9-]{1,80}$/.test(lib && lib.id || "")) return { error: "biblioteca inválida" };
      const reg = { id: lib.id, name: lib.name || "Mis pinceles", format: "propia", own: true, brushes: (lib.brushes || []).filter((p) => p && p.name) };
      impl.__pinceles[lib.id] = reg; impl.__guardadas = (impl.__guardadas || 0) + 1;
      try { const t = JSON.parse(sessionStorage.getItem("mock.pinceles.propios") || "{}"); t[lib.id] = reg; sessionStorage.setItem("mock.pinceles.propios", JSON.stringify(t)); } catch (_) { /* sin almacén */ }
      return { id: reg.id, name: reg.name, count: reg.brushes.length };
    },
    export_brush_library: async (id) => impl.__pinceles[id] ? (impl.__exportada = JSON.parse(JSON.stringify(impl.__pinceles[id])), { path: "C:\mock\\" + id + ".lowbrush", count: impl.__pinceles[id].brushes.length }) : { error: "no existe " + id },
    // ESTUDIO 3D en archivos (almacen3d.py en la app real): acá sobrevive a recargar
    // la página (sessionStorage). Una prueba simula un disco lleno con
    // window.__est3dFalla = "No queda espacio en el disco".
    est3d_leer: async (nombre) => {
      if (!/^(biblioteca|autoguardado)$/.test(nombre)) return { error: "nombre desconocido: " + nombre };
      // un disco lento (una biblioteca de 27 MB tarda unos 2 s en la app real); sobrevive a recargar
      const demora = +(sessionStorage.getItem("mock.est3d.demora") || 0);
      if (demora) await new Promise((r) => setTimeout(r, demora));
      try { const v = sessionStorage.getItem("mock.est3d." + nombre); return { json: v == null ? null : v }; } catch (e) { return { error: String(e) }; }
    },
    est3d_guardar: async (nombre, texto) => {
      if (!/^(biblioteca|autoguardado)$/.test(nombre)) return { error: "nombre desconocido: " + nombre };
      if (window.__est3dFalla) return { error: window.__est3dFalla };
      try { JSON.parse(texto); } catch (e) { return { error: "no es JSON válido" }; }
      try { sessionStorage.setItem("mock.est3d." + nombre, texto); impl.__est3dGuardados = (impl.__est3dGuardados || 0) + 1; return { ok: true, bytes: texto.length }; }
      catch (e) { return { error: String(e) }; }
    },
    // el rescate ante caídas en «disco» (sessionStorage, sobrevive a recargar).
    // `mock.rescate.navegador` = como una app sin el puente: el rescate se queda
    // en el navegador (las pruebas del tope del navegador)
    rescate_leer_todo: async () => {
      if (sessionStorage.getItem("mock.rescate.navegador")) return { sinApp: true, error: "sin disco (mock)" };
      const demora = +(sessionStorage.getItem("mock.rescate.demora") || 0);   // un disco lento
      if (demora) await new Promise((r) => setTimeout(r, demora));
      const registros = {};
      for (const k of Object.keys(sessionStorage)) if (k.indexOf("mock.rescate.d.") === 0) registros[k.slice(15)] = sessionStorage.getItem(k);
      return { registros, rotos: 0 };
    },
    rescate_guardar: async (clave, texto) => {
      if (window.__est3dFalla) return { error: window.__est3dFalla };
      try { sessionStorage.setItem("mock.rescate.d." + clave, texto); return { ok: true, bytes: texto.length }; } catch (e) { return { error: String(e) }; }
    },
    rescate_borrar: async (clave) => { try { sessionStorage.removeItem("mock.rescate.d." + clave); return { ok: true }; } catch (e) { return { error: String(e) }; } },
    obra2d_leer: async (nombre) => {
      if (nombre !== "personajes2d") return { error: "nombre desconocido: " + nombre };
      const demora = +(sessionStorage.getItem("mock.obra2d.demora") || 0);
      if (demora) await new Promise((r) => setTimeout(r, demora));
      try { const v = sessionStorage.getItem("mock.obra2d." + nombre); return { json: v == null ? null : v }; } catch (e) { return { error: String(e) }; }
    },
    obra2d_guardar: async (nombre, texto) => {
      if (nombre !== "personajes2d") return { error: "nombre desconocido: " + nombre };
      if (window.__est3dFalla) return { error: window.__est3dFalla };
      try { JSON.parse(texto); } catch (e) { return { error: "no es JSON válido" }; }
      try { sessionStorage.setItem("mock.obra2d." + nombre, texto); return { ok: true, bytes: texto.length }; } catch (e) { return { error: String(e) }; }
    },
    est3d_borrar: async (nombre) => { try { sessionStorage.removeItem("mock.est3d." + nombre); return { ok: true }; } catch (e) { return { error: String(e) }; } },
    pick_image: async () => window.__mockImagen || null,
    history: async () => [],
    ollama_models: async () => [],
    refresh_tree: async () => ({ tree: [] }),
    new_design: async () => ({ path: "C:\\mock\\rig-test.svg" }),
    // Guarda la escena escrita, no sólo la llamada: así un recorrido puede
    // comprobar QUE se escribió el `.low` y con qué adentro.
    new_scene: async (content) => {
      const escritas = (window.__lowEscenas = window.__lowEscenas || []);
      const path = "C:\\mock\\escena_" + (escritas.length + 1) + ".low";
      const name = path.split("\\").pop();
      escritas.push({ path, name, content });
      (window.__lowFiles = window.__lowFiles || {})[path] = { path, name, content };
      return { path, name };
    },
    save_design: async () => ({ ok: true }),
    // DEL GUION AL STORYBOARD (guion_archivo.py en la app real): una prueba
    // pone el archivo en window.__guionArchivo y la respuesta de la IA en
    // window.__guionIA; sin ella, como sin proveedor configurado
    abrir_guion: async () => window.__guionArchivo || { cancel: true },
    guion_tecnico: async (texto, opciones) => {
      (window.__guionPedidos = window.__guionPedidos || []).push({ texto, opciones });
      return window.__guionIA || { error: "No hay proveedor de IA activo: configurá una API key" };
    },
    // EL EDITOR DE GUIONES (guion_archivo.py en la app real): una prueba pone
    // el archivo a abrir en window.__guionEditorArchivo; lo guardado queda en
    // window.__guionGuardados (ruta, texto y nombre sugerido)
    editor_guion_abrir: async () => window.__guionEditorArchivo || { cancel: true },
    editor_guion_guardar: async (ruta, texto, nombre) => {
      const path = ruta || "C:\\mock\\" + nombre;
      (window.__guionGuardados = window.__guionGuardados || []).push({ ruta, texto, nombre, path });
      return { path, name: path.split("\\").pop(), bytes: texto.length };
    },
    // EL EDITOR DE DOCUMENTOS (documento_archivo.py en la app real): una prueba
    // pone lo que se abre en window.__documentoArchivo; lo guardado queda en
    // window.__documentosGuardados (ruta, html, página, nombre y formato)
    documento_abrir: async (ruta) => (ruta && window.__documentoPorRuta ? window.__documentoPorRuta(ruta) : window.__documentoArchivo) || { cancel: true },
    documento_guardar: async (ruta, html, pagina, nombre, formato) => {
      const path = ruta || "C:\\mock\\" + nombre;
      (window.__documentosGuardados = window.__documentosGuardados || []).push({ ruta, html, pagina, nombre, formato, path });
      return { path, name: path.split("\\").pop(), bytes: html.length };
    },
    // EL EDITOR DE PLANILLAS (planilla_archivo.py en la app real): lo que se abre
    // en window.__planillaArchivo; lo guardado queda en window.__planillasGuardadas.
    // window.__planillaRespuesta (una vez) contesta otra cosa: {cambiado}, {sin_base}, {error}
    planilla_abrir: async (ruta) => window.__planillaArchivo || { cancel: true },
    planilla_guardar: async (ruta, libro, nombre, formato, opciones) => {
      const path = ruta || "C:\\mock\\" + nombre, otra = window.__planillaRespuesta;
      (window.__planillasGuardadas = window.__planillasGuardadas || []).push({ ruta, libro: JSON.parse(JSON.stringify(libro)), nombre, formato, opciones, path });
      if (otra) { window.__planillaRespuesta = null; return otra; }
      return { path, name: path.split("\\").pop(), bytes: 1, huella: "h" + window.__planillasGuardadas.length };
    },
    save_binary: async (b64, nombre) => {
      (window.__binarios = window.__binarios || []).push({ nombre, b64 });
      return { path: "C:\\mock\\" + nombre, name: nombre, bytes: Math.floor((b64 || "").length * 3 / 4) };
    },
    image_data: async path => ({ svg: SAMPLE_SVG, name: path || "mock.svg" }),
  };
  const noop = async () => ({});
  window.pywebview = { api: new Proxy(impl, {
    get: (t, k) => (k in t ? t[k] : noop),
  }) };
  window.__MOCK__ = true;
  // app.js registra su listener al parsear; disparar recién con la página cargada
  const fire = () => window.dispatchEvent(new Event("pywebviewready"));
  if (document.readyState === "complete") setTimeout(fire, 0);
  else window.addEventListener("load", () => setTimeout(fire, 0));
})();
