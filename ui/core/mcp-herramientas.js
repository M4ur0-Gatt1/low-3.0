/* ═══════════════════════════════════════════════════════════════════════════
   AGENTES EXTERNOS POR MCP: LAS HERRAMIENTAS, DEL LADO DE LA INTERFAZ

   Pedido de Mauro (dic-2026): que LOW se pueda manejar desde Claude u otro
   agente por MCP —«armá el animatic con estas viñetas», «dibujá un círculo en
   el cuadro 12»—. Ningún programa de animación 2D lo ofrece.

   El servidor (mcp_servidor.py) recibe la llamada y main.py la manda acá con
   LOW.mcp.recibir({id, nombre, args}); el resultado vuelve por
   api.mcp_resultado(id, resultado). Reglas:
     · Una llamada a la vez, en orden: dos agentes no se pisan.
     · Cada acción que cambia el documento es UN paso de Ctrl+Z (una
       transacción del historial), con «Agente:» en el nombre: la persona ve
       qué hizo el agente y lo deshace como cualquier otra cosa.
     · `dibujar` recibe SVG de afuera: se reconstruye elemento por elemento
       con una lista cerrada de etiquetas y atributos. Nada de scripts,
       eventos, enlaces, imágenes ni url(): el lienzo es parte de la ventana
       que tiene el puente con Python.
     · Sólo el documento: ni archivos, ni comandos, ni red.

   Archivo → «Conectar agentes de IA (MCP)…» abre el panel para prenderlo y
   copiar cómo se conecta Claude Code o Claude Desktop.

   @module core/mcp-herramientas
   ═══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const dz = () => (typeof DZ !== "undefined" ? DZ : null);
  const puente = () => (typeof api !== "undefined" ? api : global.pywebview && global.pywebview.api);
  const estado = (t) => { if (typeof global.dzSetStatus === "function") global.dzSetStatus(t); };
  const texto = (t) => ({ content: [{ type: "text", text: typeof t === "string" ? t : JSON.stringify(t, null, 1) }] });
  class ErrorMCP extends Error {}
  const falla = (m) => { throw new ErrorMCP(m); };
  const entero = (v, def, min, max) => {
    const n = v == null || v === "" ? def : Math.round(Number(v));
    if (!Number.isFinite(n)) return def;
    return Math.max(min, Math.min(max, n));
  };

  async function documento() {
    const D = dz();
    if (!D) falla("LOW todavía no terminó de arrancar");
    if (!D.doc && typeof global.dzDocInit === "function") await global.dzDocInit();
    if (!D.doc) falla("no hay un documento de animación abierto en LOW");
    /* Sin hoja de dibujo, el primer <svg> del lienzo es una hoja OCULTA (la de
       rotoscopía): el dibujo del agente iba a parar ahí, y el volcado con
       retardo escribía ese lienzo vacío encima del documento. Medido en modo
       de prueba: el círculo dibujado desaparecía 260 ms después, con un
       «Dibujar» de más en el historial (ver escena-nueva.js). */
    const cv = document.querySelector("#dzCanvas"), primera = cv && cv.querySelector(":scope > svg");
    if (cv && typeof global.dzHojaDeDibujoAsegurar === "function" && global.dzHojaDeDibujoAsegurar(D.doc.scene) !== primera
        && typeof global.dzCanvasSet === "function") {
      const dw = D.doc.drawing;
      global.dzCanvasSet(dw ? dw.content : "");
    }
    return D.doc;
  }
  /** La capa por id o por nombre (sin importar mayúsculas). */
  function capa(doc, ref) {
    if (ref == null || ref === "") return doc.layer || falla("el documento no tiene capas: creá una con nueva_capa");
    const r = String(ref), layers = doc.scene.layers;
    const ly = layers.find((l) => l.id === r) || layers.find((l) => l.name === r)
      || layers.find((l) => l.name.toLowerCase() === r.toLowerCase());
    return ly || falla("no hay una capa «" + r + "». Capas: " + layers.map((l) => l.name + " (" + l.id + ")").join(", "));
  }
  /** Volcar lo que la persona dibujó y todavía no entró al documento (260 ms). */
  function volcarPendiente() {
    const D = dz();
    if (D && D.doc && D.docPendiente === D.doc && typeof global.dzDocCommit === "function") {
      try { global.dzDocCommit(); } catch (_) { /* sigue igual */ }
    }
  }
  /** Una acción del agente = un paso de Ctrl+Z. */
  async function enUnPaso(etiqueta, fn) {
    const D = dz(), h = D && D.history;
    volcarPendiente();
    if (!h || h.transaction) return fn();
    h.begin("Agente: " + etiqueta);
    try { return await fn(); }
    finally {
      h.commit();
      if (D) { D.undo = h.undoStack; D.redo = h.redoStack; }
    }
  }

  /* ── el SVG que llega de afuera, reconstruido con lo permitido ─────────── */
  const ETIQUETAS = new Set(["g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan"]);
  const ATRIBUTOS = new Set(["d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "points",
    "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset",
    "stroke-miterlimit", "opacity", "fill-opacity", "stroke-opacity", "fill-rule", "clip-rule", "transform",
    "font-size", "font-family", "font-weight", "font-style", "text-anchor", "dominant-baseline", "letter-spacing",
    "dx", "dy", "rotate", "vector-effect", "paint-order"]);
  const NS = "http://www.w3.org/2000/svg";
  const VALOR_PROHIBIDO = /url\s*\(|javascript:|expression\s*\(|[<>]|&#|\\/i;
  function limpiarSvg(fuente) {
    const s = String(fuente || "");
    if (s.length > 2000000) falla("el SVG es demasiado grande (más de 2 MB)");
    const docx = new DOMParser().parseFromString('<svg xmlns="' + NS + '">' + s + "</svg>", "image/svg+xml");
    if (docx.getElementsByTagName("parsererror").length) falla("el SVG no se pudo leer: revisá que esté bien cerrado");
    const salida = document.createElementNS(NS, "g"), descartado = new Set();
    let cuenta = 0;
    const copiar = (orig, destino) => {
      for (const n of orig.childNodes) {
        if (n.nodeType === 3) { if (destino.localName === "text" || destino.localName === "tspan") destino.appendChild(document.createTextNode(n.nodeValue)); continue; }
        if (n.nodeType !== 1) continue;
        const nombre = n.localName;
        if (n.namespaceURI !== NS || !ETIQUETAS.has(nombre)) { descartado.add("<" + nombre + ">"); continue; }
        if (++cuenta > 20000) falla("demasiados elementos (más de 20.000)");
        const el = document.createElementNS(NS, nombre);
        for (const a of n.attributes) {
          const k = a.name.toLowerCase();
          if (!ATRIBUTOS.has(k) || a.namespaceURI) { descartado.add(a.name); continue; }
          if (VALOR_PROHIBIDO.test(a.value) || a.value.length > 500000) { descartado.add(a.name + "=…"); continue; }
          el.setAttribute(k, a.value);
        }
        copiar(n, el);
        destino.appendChild(el);
      }
    };
    copiar(docx.documentElement, salida);
    if (!cuenta) falla("no llegó ningún elemento dibujable (path, rect, circle, ellipse, line, polyline, polygon, text)");
    return { nodos: [...salida.childNodes], cuenta, descartado: [...descartado] };
  }

  /** El contenido de un dibujo con los nodos agregados al plano pedido. */
  function contenidoCon(contenido, nodos, plano, reemplazar) {
    const hoja = document.createElementNS(NS, "g");
    hoja.innerHTML = contenido || "";
    const buscar = (k) => [...hoja.children].find((c) => c.getAttribute("data-low-art") === k);
    for (const k of ["colour", "line"]) if (!buscar(k)) {
      const g = document.createElementNS(NS, "g"); g.setAttribute("data-low-art", k);
      if (k === "colour") hoja.insertBefore(g, hoja.firstChild); else hoja.appendChild(g);
    }
    const destino = buscar(plano === "color" ? "colour" : "line");
    if (reemplazar) destino.replaceChildren();
    for (const n of nodos) destino.appendChild(n);
    return hoja.innerHTML;
  }

  /* ── las herramientas ─────────────────────────────────────────────────── */
  const H = {};

  H.estado_documento = async () => {
    const doc = await documento(), sc = doc.scene, D = dz();
    const capas = sc.layers.map((l) => {
      const lv = sc.level(l.levelId), expuestos = [];
      let tramo = null;
      for (let f = 1; f <= l.cells.length; f++) {
        const n = l.cellAt(f);
        if (tramo && n === tramo.dibujo && f === tramo.hasta + 1) { tramo.hasta = f; continue; }
        if (n != null) { tramo = { desde: f, hasta: f, dibujo: n }; expuestos.push(tramo); } else tramo = null;
      }
      return { id: l.id, nombre: l.name, tipo: lv && lv.type === "raster" ? "bitmap" : (lv ? lv.type : "?"),
        visible: l.visible, bloqueada: l.locked, grupo: l.grupo || undefined,
        dibujos: lv ? lv.numbers() : [], celdas: expuestos.slice(0, 400) };
    });
    const rango = sc.playRange();
    const prod = sc.produccion;
    return texto({
      archivo: D && D.path || null, sin_guardar: !!(D && D.dirty),
      escena: { ancho: sc.width, alto: sc.height, fps: sc.fps, cuadros: rango.out, tramo: [rango.in, rango.out] },
      cuadro_actual: doc.frame, capa_actual: doc.layer ? doc.layer.name : null, capas,
      storyboard: { paneles: (sc.storyboard && sc.storyboard.boards || []).length },
      rig: Object.keys((sc.rig && sc.rig.nodes) || {}).length > 0,
      planilla: prod ? prod.etapas.map((e) => ({ etapa: e.nombre,
        hechos: e.pasos.filter((p) => p.estado === "hecho").length, pasos: e.pasos.length })) : null,
      deshacer: D && D.history ? (D.history.undoStack.at(-1) || {}).label || null : null,
    });
  };

  H.ver_cuadro = async (a) => {
    const doc = await documento(), sc = doc.scene;
    const f = entero(a.cuadro, doc.frame, 1, 100000), ancho = entero(a.ancho, 768, 64, 2048);
    if (typeof global.dzExportCuadroSvg !== "function") falla("esta versión de LOW no sabe armar el cuadro");
    volcarPendiente();
    const txt = global.dzExportCuadroSvgListo ? await global.dzExportCuadroSvgListo(f, false) : global.dzExportCuadroSvg(f, false);
    const alto = Math.max(1, Math.round(ancho * sc.height / sc.width));
    const url = URL.createObjectURL(new Blob([txt || global.dzExportCuadroEnBlanco?.(sc) || "<svg xmlns='" + NS + "'/>"], { type: "image/svg+xml" }));
    try {
      const img = new Image(); img.src = url; await img.decode();
      const cv = document.createElement("canvas"); cv.width = ancho; cv.height = alto;
      const cx = cv.getContext("2d");
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, ancho, alto);
      cx.drawImage(img, 0, 0, ancho, alto);
      const data = cv.toDataURL("image/png").split(",")[1];
      return { content: [{ type: "image", data, mimeType: "image/png" },
        { type: "text", text: "Cuadro " + f + " (" + sc.width + "×" + sc.height + " px en la escena; imagen de " + ancho + "×" + alto + ")" }] };
    } finally { URL.revokeObjectURL(url); }
  };

  H.ir_a_cuadro = async (a) => {
    const doc = await documento();
    if (a.capa != null) doc.selectLayer(capa(doc, a.capa).id);
    doc.goTo(entero(a.cuadro, 1, 1, 100000));
    return texto("En el cuadro " + doc.frame + (doc.layer ? ", capa «" + doc.layer.name + "»" : ""));
  };

  H.nueva_capa = async (a) => {
    const doc = await documento();
    const nombre = String(a.nombre || "").slice(0, 80) || "Capa del agente";
    return enUnPaso("nueva capa «" + nombre + "»", () => {
      const ly = doc.addLayer(nombre, a.tipo === "bitmap" ? "raster" : undefined);
      return texto({ id: ly.id, nombre: ly.name });
    });
  };

  H.dibujar = async (a) => {
    const doc = await documento();
    const ly = capa(doc, a.capa);
    const lv = doc.scene.level(ly.levelId);
    if (!lv || lv.type === "raster") falla("«" + ly.name + "» es una capa bitmap: dibujar con SVG va en una capa vector");
    if (ly.locked) falla("la capa «" + ly.name + "» está bloqueada");
    const { nodos, cuenta, descartado } = limpiarSvg(a.svg);
    const f = entero(a.cuadro, doc.frame, 1, 100000);
    return enUnPaso("dibujar en «" + ly.name + "» cuadro " + f, () => {
      if (doc.layerId !== ly.id) doc.selectLayer(ly.id);
      if (doc.frame !== f) doc.goTo(f);
      const previo = doc.drawing ? doc.drawing.content : "";
      const nuevo = contenidoCon(previo, nodos, a.plano, !!a.reemplazar);
      doc.writeDrawing(nuevo, { label: "Dibujar" });
      doc.emit("frame");                               // el lienzo muestra el dibujo nuevo
      const msg = cuenta + " elemento(s) en «" + ly.name + "», cuadro " + f + ", dibujo " + doc.cell;
      return texto(descartado.length ? msg + ". Se descartó (no permitido): " + descartado.slice(0, 20).join(", ") : msg);
    });
  };

  H.exponer = async (a) => {
    const doc = await documento();
    const ly = capa(doc, a.capa);
    const desde = entero(a.desde, 1, 1, 100000), hasta = entero(a.hasta, desde, desde, desde + 10000);
    const n = entero(a.dibujo, 0, 0, 1000000);
    const lv = doc.scene.level(ly.levelId);
    if (n && lv && !lv.byNumber(n)) falla("la capa «" + ly.name + "» no tiene el dibujo " + n + ". Tiene: " + lv.numbers().join(", "));
    return enUnPaso((n ? "exponer el dibujo " + n : "vaciar celdas") + " en " + desde + "–" + hasta, () => {
      for (let f = desde; f <= hasta; f++) doc.setCell(f, n || null, ly.id);
      return texto("«" + ly.name + "»: cuadros " + desde + " a " + hasta + (n ? " con el dibujo " + n : " vacíos"));
    });
  };

  H.configurar_escena = async (a) => {
    const doc = await documento(), sc = doc.scene, hecho = [];
    return enUnPaso("configurar la escena", () => {
      if (a.ancho != null || a.alto != null) {
        doc.setSize(entero(a.ancho, sc.width, 16, 8192), entero(a.alto, sc.height, 16, 8192));
        hecho.push("tamaño " + sc.width + "×" + sc.height);
      }
      if (a.fps != null) {
        const fps = entero(a.fps, sc.fps, 1, 120), D = dz();
        if (D && D.playback && typeof D.playback.setFps === "function") D.playback.setFps(fps);
        else { sc.fps = fps; doc.touch(); }
        hecho.push(sc.fps + " fps");
      }
      if (a.cuadros != null) { doc.setPlaybackRange(1, entero(a.cuadros, 1, 1, 100000)); hecho.push(sc.playRange().out + " cuadros"); }
      return texto(hecho.length ? "Escena: " + hecho.join(", ") : "No se pidió ningún cambio");
    });
  };

  H.storyboard_agregar = async (a) => {
    const doc = await documento();
    const paneles = (Array.isArray(a.paneles) ? a.paneles : []).slice(0, 200).map((p) => ({
      name: String(p && p.nombre || "").slice(0, 200), action: String(p && p.accion || "").slice(0, 4000),
      dialogue: String(p && p.dialogo || "").slice(0, 4000), notes: String(p && p.notas || "").slice(0, 4000),
      duration: entero(p && p.duracion, 24, 1, 100000) }));
    if (!paneles.length) falla("no llegó ningún panel");
    return enUnPaso("agregar " + paneles.length + " panel(es) al storyboard", () => {
      doc.addStoryboardBoards(paneles, "Agente: paneles");
      return texto("Storyboard: " + doc.scene.storyboard.boards.length + " paneles en total");
    });
  };

  H.planilla = async (a) => {
    const doc = await documento(), prod = doc.scene.produccion;
    if (a.accion === "leer") {
      if (!prod) return texto("El documento no tiene planilla de producción (se crea desde Ventana → Planilla de producción…)");
      return texto(prod.etapas.map((e) => ({ etapa: e.nombre, pasos: e.pasos.map((p) => ({ id: p.id, paso: p.texto, estado: p.estado,
        nota: p.nota || undefined, quien: p.quien || undefined })) })));
    }
    if (a.accion !== "marcar") falla("accion: leer o marcar");
    if (!prod) falla("el documento no tiene planilla de producción");
    const nuevo = JSON.parse(JSON.stringify(prod));
    const paso = nuevo.etapas.flatMap((e) => e.pasos).find((p) => p.id === a.paso);
    if (!paso) falla("no hay un paso «" + a.paso + "»: usá accion=leer para ver los ids");
    if (a.estado) {
      if (!["pendiente", "en-curso", "hecho"].includes(a.estado)) falla("estado: pendiente, en-curso o hecho");
      paso.estado = a.estado;
      if (a.estado === "hecho") paso.fecha = new Date().toISOString().slice(0, 10); else delete paso.fecha;
    }
    if (a.nota != null) paso.nota = String(a.nota).slice(0, 2000);
    doc.setProduccion(nuevo, { label: "Agente: planilla «" + paso.texto + "»" });
    return texto("«" + paso.texto + "»: " + paso.estado);
  };

  H.deshacer = async (a) => {
    await documento();
    const n = entero(a.pasos, 1, 1, 50), fn = a.rehacer ? global.dzRedo : global.dzUndo;
    if (typeof fn !== "function") falla("esta versión de LOW no expone deshacer");
    const D = dz(), antes = D.history ? D.history.undoStack.length : 0;
    for (let i = 0; i < n; i++) fn();
    const despues = D.history ? D.history.undoStack.length : 0;
    return texto((a.rehacer ? "Rehechos " : "Deshechos ") + Math.abs(despues - antes) + " paso(s)");
  };

  /* ── la cola: una llamada a la vez ────────────────────────────────────── */
  let cola = Promise.resolve();
  const registro = [];
  function recibir(llamada) {
    const { id, nombre, args } = llamada || {};
    cola = cola.then(async () => {
      let r;
      try {
        const fn = Object.prototype.hasOwnProperty.call(H, nombre) ? H[nombre] : null;
        if (!fn) falla("herramienta desconocida: " + nombre);
        estado("Agente externo (MCP): " + nombre.replace(/_/g, " ") + "…");
        r = await fn(args && typeof args === "object" ? args : {});
        registro.push({ cuando: new Date().toLocaleTimeString(), nombre, ok: true });
        estado("Agente externo (MCP): " + nombre.replace(/_/g, " ") + " ✓");
      } catch (e) {
        r = { error: e instanceof ErrorMCP ? e.message : "falló: " + (e && e.message || e) };
        registro.push({ cuando: new Date().toLocaleTimeString(), nombre, ok: false, error: r.error });
        estado("Agente externo (MCP): " + nombre + " — " + r.error);
      }
      if (registro.length > 50) registro.shift();
      pintarRegistro();
      try { await puente().mcp_resultado(id, r); } catch (_) { /* el servidor ya no espera */ }
    });
    return true;
  }

  /* ── el panel: prender, apagar y cómo se conecta ──────────────────────── */
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  let panel = null;
  function comandos(e) {
    const claude = `claude mcp add --transport http low ${e.url} --header "Authorization: Bearer ${e.clave}"`;
    const cmd = e.congelado ? e.exe : (e.exe || "python");
    const args = e.congelado ? ["--mcp-stdio"] : [e.script, "--mcp-stdio"];
    const desktop = JSON.stringify({ mcpServers: { low: { command: cmd, args } } }, null, 2);
    return { claude, desktop };
  }
  async function pintar() {
    if (!panel) return;
    const cuerpo = panel.querySelector(".mcp-cuerpo");
    let e;
    try { e = await puente().mcp_estado(); } catch (err) { e = { activo: false, error: String(err) }; }
    if (!e.activo) {
      cuerpo.innerHTML = `<p>Con esto, un agente de IA como <b>Claude Code</b> o <b>Claude Desktop</b> puede manejar el documento abierto:
        ver los cuadros, crear capas, dibujar, exponer en la X-sheet, armar el storyboard y tildar la planilla.</p>
        <ul><li>Sólo desde esta computadora, y con una clave que LOW genera.</li>
        <li>Sólo el documento: el agente no puede tocar archivos ni ejecutar nada.</li>
        <li>Cada cosa que hace el agente es un paso de Ctrl+Z, con «Agente:» en el nombre.</li></ul>
        ${e.safe_mode ? '<p class="mcp-aviso">En modo seguro LOW no acepta agentes externos.</p>' : ""}
        ${e.error ? '<p class="mcp-aviso">' + esc(e.error) + "</p>" : ""}
        <div class="mcp-botones"><button class="primary" data-mcp="activar" ${e.safe_mode ? "disabled" : ""}>Activar</button></div>`;
      return;
    }
    const c = comandos(e);
    cuerpo.innerHTML = `<p class="mcp-ok">● Activo en <code>${esc(e.url)}</code></p>
      <h4>Claude Code</h4><p>En una terminal:</p>
      <pre class="mcp-codigo" data-copiar="claude">${esc(c.claude)}</pre>
      <h4>Claude Desktop (y otros por stdio)</h4><p>En <code>claude_desktop_config.json</code>:</p>
      <pre class="mcp-codigo" data-copiar="desktop">${esc(c.desktop)}</pre>
      <p class="mcp-nota">La clave da acceso a tu documento: no la compartas. «Cambiar la clave» invalida la anterior.</p>
      <div class="mcp-botones"><button data-mcp="copiar-claude">Copiar el de Claude Code</button>
        <button data-mcp="copiar-desktop">Copiar el de Desktop</button>
        <button data-mcp="renovar">Cambiar la clave</button><button class="peligro" data-mcp="desactivar">Desactivar</button></div>
      <h4>Lo último que hizo un agente</h4><div class="mcp-registro"></div>`;
    panel._comandos = c;
    pintarRegistro();
  }
  function pintarRegistro() {
    const r = panel && panel.querySelector(".mcp-registro");
    if (!r) return;
    r.innerHTML = registro.length ? registro.slice(-12).reverse().map((x) =>
      `<div class="${x.ok ? "" : "mal"}">${esc(x.cuando)} · ${esc(x.nombre)}${x.ok ? "" : " — " + esc(x.error)}</div>`).join("")
      : "<div class='nada'>Todavía nada.</div>";
  }
  async function alClic(ev) {
    const b = ev.target.closest("[data-mcp]");
    if (!b || b.disabled) return;
    const a = b.dataset.mcp, P = puente();
    if (a === "cerrar") { panel.hidden = true; return; }
    if (a === "activar" || a === "desactivar" || a === "renovar") {
      b.disabled = true;
      const r = await P.mcp_activar(a !== "desactivar", a === "renovar");
      if (r && r.error) estado("MCP: " + r.error);
      return pintar();
    }
    if (a === "copiar-claude" || a === "copiar-desktop") {
      const t = panel._comandos && panel._comandos[a === "copiar-claude" ? "claude" : "desktop"];
      try { await navigator.clipboard.writeText(t); estado("Copiado"); } catch (_) { estado("No pude copiar: seleccioná el texto y Ctrl+C"); }
    }
  }
  function abrirPanel() {
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "mcpPanel"; panel.className = "mcp-panel";
      panel.innerHTML = `<div class="mcp-cab"><b>Conectar agentes de IA (MCP)</b><button data-mcp="cerrar" title="Cerrar">✕</button></div><div class="mcp-cuerpo"></div>`;
      panel.addEventListener("click", alClic);
      panel.addEventListener("keydown", (e) => { if (e.key === "Escape") panel.hidden = true; e.stopPropagation(); });
      document.body.appendChild(panel);
    }
    panel.hidden = false;
    pintar();
  }

  let ultimo = 0;
  for (const tipo of ["mousedown", "click"]) document.addEventListener(tipo, (ev) => {
    if (!(ev.target && ev.target.closest && ev.target.closest('[data-act="mcp-agentes"]')) || Date.now() - ultimo < 600) return;
    ultimo = Date.now();
    abrirPanel();
  }, true);

  const raiz = (global.LOW = global.LOW || {});
  raiz.mcp = { recibir, herramientas: H, abrirPanel, _limpiarSvg: limpiarSvg, registro };
})(window);
