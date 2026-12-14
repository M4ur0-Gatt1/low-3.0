/* LOS AGENTES EXTERNOS POR MCP, DEL LADO DE LA INTERFAZ (v3.66). CDP :9223 + mock :8791.

   El servidor (mcp_servidor.py) se prueba aparte, con un cliente de verdad
   (tools/check_mcp_servidor.py). Acá se prueba lo que hace LOW con cada
   llamada: LOW.mcp.recibir({id, nombre, args}) → api.mcp_resultado(id, r).

   1. Con LOW recién abierto (sin hoja de dibujo todavía), lo que dibuja el
      agente QUEDA: antes iba a la hoja oculta de rotoscopía y el volcado con
      retardo lo borraba 260 ms después, con un «Dibujar» de más.
   2. Cada acción es UN paso de Ctrl+Z, con «Agente:» en el nombre; deshacer
      y rehacer por MCP andan.
   3. El SVG de afuera se limpia: ni <script>, ni on*, ni url(), ni <image>,
      ni href; y nada de eso se ejecuta.
   4. exponer sostiene el dibujo en la X-sheet; ver_cuadro devuelve un PNG con
      el dibujo (no una hoja en blanco).
   5. storyboard_agregar, configurar_escena, planilla (leer y marcar).
   6. Errores claros: capa inexistente, capa bitmap, herramienta desconocida.
   7. Las llamadas se atienden de a una, en orden.
   8. Archivo → «Conectar agentes de IA (MCP)…» abre el panel; Activar muestra
      el comando de Claude Code y el JSON de Claude Desktop. */
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const base = process.argv[3] || "http://127.0.0.1:8791/ui/";

async function main() {
  const target = await (await fetch(endpoint + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0; const pending = new Map(), errores = [];
  ws.onmessage = (event) => { const m = JSON.parse(event.data);
    if (m.method === "Runtime.exceptionThrown") errores.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (!m.id || !pending.has(m.id)) return; const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result); };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); reject(Error("CDP sin respuesta: " + method)); }, 60000);
    pending.set(n, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const mal = (m, d) => { throw Error("REGRESIÓN: " + m + " :: " + JSON.stringify(d)); };
  const clic = async (sel) => {
    const r = await ev(`(()=>{ const n = document.querySelector(${JSON.stringify(sel)}); if (!n) return null; n.scrollIntoView({ block: "center" }); const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (!r) mal("no está en la pantalla: " + sel, {});
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
    await w(250);
  };
  /** Una llamada como la manda main.py; devuelve lo que vuelve por api.mcp_resultado. */
  const llamar = (nombre, args = {}) => ev(`(async()=>{ const id = "c" + Math.random().toString(36).slice(2);
    LOW.mcp.recibir({ id, nombre: ${JSON.stringify(nombre)}, args: ${JSON.stringify(args)} });
    for (let i = 0; i < 400; i++) { await new Promise(r => setTimeout(r, 25)); const r = (window.__mcpResultados || {})[id]; if (r) return r; }
    return { error: "sin respuesta" }; })()`);
  const textoDe = (r) => (r && r.content && r.content[0] && r.content[0].text) || "";

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: base + "index.html?mock=1" });
    for (let i = 0; i < 90; i++) { if (await ev('document.readyState==="complete"&&!!(window.LOW&&LOW.mcp)&&typeof dzMenuAction==="function"').catch(() => false)) break; await w(400); }
    await ev(`(()=>{ try{localStorage.clear()}catch(e){} window.__xss = 0; return true; })()`);

    // 1. recién abierto: lo dibujado queda
    let r = await llamar("nueva_capa", { nombre: "Agente" });
    if (r.error) mal("nueva_capa falló", r);
    r = await llamar("dibujar", { capa: "Agente", cuadro: 1,
      svg: '<circle cx="960" cy="540" r="220" fill="none" stroke="#e0301e" stroke-width="40"/>' +
           '<rect x="10" y="10" width="50" height="50" onclick="window.__xss=1" fill="url(#x)" style="fill:red"/>' +
           '<script>window.__xss=2</script><image href="x" onerror="window.__xss=3"/><a href="javascript:window.__xss=4"><path d="M0 0L9 9"/></a>' +
           '<text x="960" y="900" font-size="80">Señal — ok</text>' });
    if (r.error || !/Se descartó/.test(textoDe(r))) mal("dibujar no avisó lo descartado", r);
    await w(800);    // más que el volcado con retardo (260 ms)
    const s1 = await ev(`(()=>{ const ly = DZ.doc.scene.layers.find(l => l.name === "Agente"); const d = DZ.doc.scene.drawingAt(ly.id, 1);
      return { contenido: d ? d.content : "", pila: DZ.history.undoStack.map(e => e.label), lienzo: dzCanvasInner() }; })()`);
    if (!/<circle/.test(s1.contenido)) mal("lo que dibujó el agente se borró (el volcado escribió un lienzo vacío encima)", s1);
    if (s1.pila.includes("Dibujar")) mal("quedó un «Dibujar» fantasma en el historial", s1.pila);
    if (!/<circle/.test(s1.lienzo)) mal("el lienzo no muestra lo que dibujó el agente", s1);

    // 3. el SVG de afuera, limpio
    if (/script|onclick|onerror|url\(|<image|<a[\s>]|href|style=/i.test(s1.contenido)) mal("pasó algo prohibido al dibujo", s1.contenido);
    if (!/Señal — ok/.test(s1.contenido)) mal("el texto con acentos no quedó", s1.contenido);
    if (await ev("window.__xss")) mal("se ejecutó código del SVG", await ev("window.__xss"));

    // 2. un paso de Ctrl+Z por acción
    if (s1.pila.join("|") !== "Agente: nueva capa «Agente»|Agente: dibujar en «Agente» cuadro 1") mal("cada acción no es un paso de Ctrl+Z", s1.pila);

    // 4. exponer y mirar
    r = await llamar("exponer", { capa: "Agente", desde: 1, hasta: 8, dibujo: 1 });
    if (r.error) mal("exponer falló", r);
    const celdas = await ev(`DZ.doc.scene.layers.find(l => l.name === "Agente").cells.slice(0, 8)`);
    if (celdas.join() !== "1,1,1,1,1,1,1,1") mal("exponer no sostuvo el dibujo", celdas);
    r = await llamar("ver_cuadro", { cuadro: 5, ancho: 320 });
    const img = r.content && r.content[0];
    if (!img || img.type !== "image" || img.mimeType !== "image/png") mal("ver_cuadro no devolvió un PNG", r);
    const tinta = await ev(`(async()=>{ const im = new Image(); im.src = "data:image/png;base64,${img.data}"; await im.decode();
      const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const x = c.getContext("2d"); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data; let rojo = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 110 && d[i + 2] < 110) rojo++;
      return { w: im.width, h: im.height, rojo }; })()`);
    if (tinta.w !== 320 || tinta.h !== 180 || tinta.rojo < 200) mal("el cuadro 5 no muestra el círculo rojo", tinta);

    // 2b. deshacer / rehacer por MCP
    r = await llamar("deshacer", { pasos: 1 });
    let n = await ev(`DZ.doc.scene.layers.find(l => l.name === "Agente").cells.filter(c => c != null).length`);
    if (n !== 1) mal("deshacer no se llevó la exposición entera", { n, r });
    await llamar("deshacer", { pasos: 1, rehacer: true });
    n = await ev(`DZ.doc.scene.layers.find(l => l.name === "Agente").cells.filter(c => c != null).length`);
    if (n !== 8) mal("rehacer no la devolvió", { n });

    // 5. escena, storyboard y planilla
    r = await llamar("configurar_escena", { fps: 12, cuadros: 48 });
    const esc = await ev(`({ fps: DZ.doc.scene.fps, out: DZ.doc.scene.playRange().out })`);
    if (esc.fps !== 12 || esc.out !== 48) mal("configurar_escena no cambió fps y largo", { esc, r });
    r = await llamar("storyboard_agregar", { paneles: [{ nombre: "1A", accion: "Entra", duracion: 24 }, { nombre: "1B", dialogo: "¡Hola!" }] });
    const sb = await ev(`DZ.doc.scene.storyboard.boards.map(b => [b.name, b.action, b.dialogue, b.duration].join("/"))`);
    if (sb.join("|") !== "1A/Entra//24|1B//¡Hola!/24") mal("storyboard_agregar no armó los paneles", sb);
    r = await llamar("planilla", { accion: "leer" });
    if (!/no tiene planilla/.test(textoDe(r))) mal("sin planilla, leer no lo dice", r);
    await ev(`DZ.doc.setProduccion({ etapas: [{ id: "pre", nombre: "Preproducción", pasos: [{ id: "guion", texto: "Guion" }] }] }); true`);
    r = await llamar("planilla", { accion: "marcar", paso: "guion", estado: "hecho", nota: "lo escribió el agente" });
    const paso = await ev(`DZ.doc.scene.produccion.etapas[0].pasos[0]`);
    if (paso.estado !== "hecho" || paso.nota !== "lo escribió el agente" || !paso.fecha) mal("planilla marcar no tildó el paso", { paso, r });
    const est = JSON.parse(textoDe(await llamar("estado_documento")));
    if (est.escena.fps !== 12 || est.storyboard.paneles !== 2 || est.planilla[0].hechos !== 1
        || !est.capas.find((c) => c.nombre === "Agente" && c.celdas[0].hasta === 8)) mal("estado_documento no refleja el documento", est);

    // 6. errores claros
    r = await llamar("dibujar", { capa: "No existe", svg: "<circle r='3'/>" });
    if (!/no hay una capa «No existe»/.test(r.error || "")) mal("capa inexistente sin error claro", r);
    await ev(`DZ.doc.addLayer("Pintura", "raster"); true`);
    r = await llamar("dibujar", { capa: "Pintura", svg: "<circle r='3'/>" });
    if (!/bitmap/.test(r.error || "")) mal("dibujar en una capa bitmap no avisó", r);
    r = await llamar("borrar_todo", {});
    if (!/desconocida/.test(r.error || "")) mal("una herramienta desconocida no dio error", r);
    r = await llamar("dibujar", { capa: "Agente", svg: "<foreignObject><div>x</div></foreignObject>" });
    if (!/ningún elemento dibujable/.test(r.error || "")) mal("un SVG sin nada permitido no dio error", r);

    // 7. de a una, en orden
    const orden = await ev(`(async()=>{ const ids = ["o1", "o2", "o3"];
      LOW.mcp.recibir({ id: "o1", nombre: "ir_a_cuadro", args: { cuadro: 3 } });
      LOW.mcp.recibir({ id: "o2", nombre: "ir_a_cuadro", args: { cuadro: 7 } });
      LOW.mcp.recibir({ id: "o3", nombre: "estado_documento", args: {} });
      for (let i = 0; i < 200 && !ids.every(k => (window.__mcpResultados || {})[k]); i++) await new Promise(r => setTimeout(r, 25));
      return JSON.parse(window.__mcpResultados.o3.content[0].text).cuadro_actual; })()`);
    if (orden !== 7) mal("las llamadas no se atendieron en orden", { orden });

    // 8. el panel, desde el menú con el mouse
    await clic('.dz-menu[data-menu="archivo"]');
    await clic('.dz-menu[data-menu="archivo"] [data-act="mcp-agentes"]');
    await w(300);
    if (!(await ev(`!!document.querySelector('#mcpPanel:not([hidden]) [data-mcp="activar"]')`))) mal("Archivo → Conectar agentes no abrió el panel", {});
    await clic('#mcpPanel [data-mcp="activar"]');
    await w(400);
    const panel = await ev(`({ txt: document.querySelector("#mcpPanel .mcp-cuerpo").innerText, registro: document.querySelectorAll("#mcpPanel .mcp-registro > div").length })`);
    if (!/claude mcp add --transport http low http:\/\/127\.0\.0\.1:47142\/mcp --header "Authorization: Bearer clave-de-prueba"/.test(panel.txt)) mal("el panel no muestra el comando de Claude Code", panel);
    if (!/"--mcp-stdio"/.test(panel.txt)) mal("el panel no muestra el JSON de Claude Desktop", panel);
    if (panel.registro < 5) mal("el panel no muestra lo que hizo el agente", panel);
    await clic('#mcpPanel [data-mcp="desactivar"]');
    await w(300);
    if (!(await ev(`!!document.querySelector('#mcpPanel [data-mcp="activar"]') && !window.__mcpActivo`))) mal("Desactivar no apagó", {});
    await clic('#mcpPanel [data-mcp="cerrar"]');
    if (!(await ev(`document.querySelector("#mcpPanel").hidden`))) mal("el panel no se cerró", {});

    const errB = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    if (errB.length) mal("errores en la página", errB);
    console.log("E2E agentes MCP OK " + JSON.stringify({ tinta: tinta.rojo, pasos: s1.pila.length, paneles: sb.length }));
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
