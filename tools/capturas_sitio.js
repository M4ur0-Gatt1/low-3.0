/* CAPTURAS DEL SITIO (sitio/img/). Saca fotos reales de LOW en modo prueba.

   Uso:
     python tools/servidor_mock.py 8795          (desde la raíz del repo)
     node tools/capturas_sitio.js [puerto-mock] [solo-esta[,y-esta]]

   Abre Edge (o Chrome) sin ventana con CDP, carga ui/index.html?mock=1, arma
   una escena de ejemplo con las mismas herramientas que usa un agente por MCP
   (LOW.mcp.herramientas: el dibujo lo hace el motor de LOW) y fotografía cada
   pantalla. Nada se retoca: lo que sale es lo que LOW muestra. */
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const PUERTO_MOCK = Number(process.argv[2] || 8795);
const SOLO = require.main === module ? (process.argv[3] || "").split(",").filter(Boolean) : [];
const SALIDA = path.join(__dirname, "..", "sitio", "img");
const PAGINA = `http://127.0.0.1:${PUERTO_MOCK}/ui/index.html?mock=1`;
const NAVEGADORES = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
];

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function cerrarNavegador(nav, perfil) {
  // Edge abre varios procesos: en Windows hay que cerrar el árbol entero, si no quedan vivos.
  try { if (process.platform === "win32") require("child_process").execFileSync("taskkill", ["/PID", String(nav.pid), "/T", "/F"], { stdio: "ignore" }); else nav.kill(); } catch (_) {}
  try { fs.rmSync(perfil, { recursive: true, force: true }); } catch (_) {}
}

/** El presupuesto de «La pelota roja» que se ve en el editor de planillas. */
function planilla() {
  const B = { b: true, fondo: "#1F2A37", color: "#FFFFFF" }, P = '"$"\\ #,##0';
  const estilos = [{}, { b: true, tam: 16 }, B, { nf: P }, { b: true, nf: P, fondo: "#FFE9DF" }, { b: true, fondo: "#FFE9DF" }];
  const filas = [["Guion y storyboard", 3, 180000], ["Animación", 12, 210000], ["Fondos y color", 6, 175000], ["Sonido y música", 4, 160000], ["Edición y exportación", 2, 150000]];
  const celdas = [{ r: 0, c: 0, v: "La pelota roja · Presupuesto", s: 1 }];
  ["Rubro", "Días", "Precio por día", "Total"].forEach((v, c) => celdas.push({ r: 2, c, v, s: 2 }));
  filas.forEach(([a, d, p], i) => { const r = 3 + i; celdas.push({ r, c: 0, v: a }, { r, c: 1, v: d }, { r, c: 2, v: p, s: 3 }, { r, c: 3, f: `B${r + 1}*C${r + 1}`, v: d * p, s: 3 }); });
  celdas.push({ r: 8, c: 0, v: "Total", s: 5 }, { r: 8, c: 1, f: "SUM(B4:B8)", v: 27, s: 5 }, { r: 8, c: 2, s: 5 }, { r: 8, c: 3, f: "SUM(D4:D8)", v: 0, s: 4 });
  const hoja = (nombre, celdas) => ({ nombre, celdas, estado: "visible", cols: [[0, 0, { w: 230 }], [1, 1, { w: 70 }], [2, 3, { w: 130 }]], filas: [], uniones: [], congelar: [0, 0], cuad: true, zoom: 100, ancho: 64, alto: 20, filtros: [], tablas: [], cond: [], comentarios: [], ops: [] });
  return { name: "presupuesto.xlsx", path: "C:/Proyectos/La pelota roja/presupuesto.xlsx", formato: "xlsx", libro: { activa: 0, d1904: false, nombres: [], estilos, hojas: [hoja("Presupuesto", celdas), hoja("Rodaje", []), hoja("Gastos", [])] } };
}

async function conectar(PUERTO_CDP = 9239) {
  const exe = NAVEGADORES.find((p) => fs.existsSync(p));
  if (!exe) throw Error("no encontré Edge ni Chrome");
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "low-capturas-"));
  const nav = spawn(exe, ["--headless=new", `--remote-debugging-port=${PUERTO_CDP}`, `--user-data-dir=${perfil}`,
    "--no-first-run", "--hide-scrollbars", "--force-device-scale-factor=1", "about:blank"], { stdio: "ignore" });
  for (let i = 0; i < 50; i++) {
    try { await (await fetch(`http://127.0.0.1:${PUERTO_CDP}/json/version`)).json(); break; } catch (_) { await espera(200); }
  }
  const t = await (await fetch(`http://127.0.0.1:${PUERTO_CDP}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = mal; });
  let id = 0; const pend = new Map(); const errores = [];
  const obj = {};
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method && obj.alEvento) obj.alEvento(m);
    if (m.method === "Runtime.exceptionThrown") errores.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.mal(Error(JSON.stringify(m.error))) : p.ok(m.result); }
  };
  const send = (method, params = {}) => new Promise((ok, mal) => { const n = ++id; pend.set(n, { ok, mal }); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: `(async()=>{${expr}})()`, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await send("Runtime.enable"); await send("Page.enable");
  return Object.assign(obj, { send, ev, errores, cerrar: () => { try { ws.close(); } catch (_) {} cerrarNavegador(nav, perfil); } });
}

async function tamano(c, ancho, alto, movil = false) {
  await c.send("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile: movil });
}

async function foto(c, nombre, recorte) {
  if (SOLO.length && !SOLO.includes(nombre)) return;
  await espera(700);
  const params = { format: "png" };
  if (recorte) params.clip = { ...recorte, scale: 1 };
  const r = await c.send("Page.captureScreenshot", params);
  fs.writeFileSync(path.join(SALIDA, nombre + ".png"), Buffer.from(r.data, "base64"));
  console.log("  ✓", nombre);
  if (SOLO.length && SOLO.splice(SOLO.indexOf(nombre), 1) && !SOLO.length) { c.cerrar(); process.exit(0); }   // ya están las pedidas: no hace falta recorrer el resto
}

async function cargar(c) {
  await c.send("Page.navigate", { url: PAGINA });
  for (let i = 0; i < 80; i++) {
    await espera(250);
    try { if (await c.ev(`return !!(window.LOW && LOW.mcp && window.dzMenuAction && document.readyState === "complete")`)) break; } catch (_) {}
  }
  await espera(1200);
}

/** La referencia de la pantalla dividida: un florero dibujado acá. */
const FLORERO = '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1100"><rect width="900" height="1100" fill="#efe4cf"/><rect y="820" width="900" height="280" fill="#b9814f"/><ellipse cx="450" cy="870" rx="250" ry="38" fill="#7a5232" opacity=".55"/><path d="M330 480 C 230 560 220 800 330 860 H 570 C 680 800 670 560 570 480 Z" fill="#3d6f8e"/><path d="M330 480 C 260 560 250 790 345 850 C 300 760 300 590 380 480 Z" fill="#6fa3c0"/><rect x="355" y="400" width="190" height="90" rx="22" fill="#3d6f8e"/><ellipse cx="450" cy="402" rx="95" ry="20" fill="#20394a"/><path d="M450 400 C 440 280 400 230 360 170" stroke="#4c6b52" stroke-width="12" fill="none"/><path d="M455 400 C 470 300 520 240 560 210" stroke="#4c6b52" stroke-width="12" fill="none"/><circle cx="350" cy="155" r="62" fill="#e8432b"/><circle cx="350" cy="155" r="22" fill="#f2c14e"/><circle cx="575" cy="200" r="52" fill="#f2a541"/><circle cx="575" cy="200" r="18" fill="#7a3a1c"/></svg>';

/* La escena de ejemplo: un paisaje y una pelota que rebota en 16 cuadros. */
const ESCENA = `
  const H = LOW.mcp.herramientas;
  await H.estado_documento();
  await H.configurar_escena({ cuadros: 16 });
  await H.dibujar({ capa: "Capa 1", cuadro: 1, svg: '<rect x="0" y="0" width="1920" height="1080" fill="#f3ead8"/><circle cx="1500" cy="260" r="120" fill="#f2a541"/><path d="M0 760 C 300 700 600 820 960 760 S 1600 700 1920 760 L1920 1080 L0 1080 Z" fill="#6b8f71"/><path d="M0 860 C 400 820 800 900 1200 850 S 1700 820 1920 860 L1920 1080 L0 1080 Z" fill="#4c6b52"/><path d="M0 900 L1920 900" stroke="#2d3b30" stroke-width="6" fill="none"/>' });
  await H.exponer({ capa: "Capa 1", desde: 1, hasta: 16, dibujo: 1 });
  await H.nueva_capa({ nombre: "Pelota" });
  const N = 16;
  for (let f = 1; f <= N; f++) {
    // dos botes: cada uno es una parábola; el segundo, más bajo
    const t = (f - 1) / (N - 1), x = 260 + t * 1400;
    const fase = (t * 2) % 1, alto = t < 0.5 ? 560 : 340;
    const sube = 4 * fase * (1 - fase);
    const piso = f === 1 || f === 9 || f === 16;
    const rx = piso ? 98 : (sube < 0.35 ? 66 : 74), ry = piso ? 54 : (sube < 0.35 ? 92 : 78);
    const cy = piso ? 900 - ry : 900 - 80 - sube * alto;
    await H.dibujar({ capa: "Pelota", cuadro: f, svg: '<ellipse cx="' + x + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="#e8432b" stroke="#1b1b1b" stroke-width="6"/><ellipse cx="' + (x - 22) + '" cy="' + (cy - 24) + '" rx="18" ry="12" fill="#ffffff" opacity="0.7"/>' });
  }
  await H.ir_a_cuadro({ cuadro: 6, capa: "Pelota" });
  return "ok";`;

const GUION = `Title: La pelota roja
Credit: escrito por
Author: Estudio LOW

INT. TALLER DE ANIMACIÓN - NOCHE

Una mesa de luz encendida. Papeles por todos lados. LUCÍA (30), lápiz detrás de la oreja, mira una pelota roja dibujada en la hoja.

LUCÍA
(en voz baja)
Dale. Saltá.

La pelota no se mueve. Lucía da vuelta la hoja. Dibuja otra pelota, un poco más arriba.

TOMÁS (O.S.)
¿Todavía con eso?

TOMÁS (40) asoma por la puerta con dos mates.

LUCÍA
Le falta peso. Cae como un globo.

TOMÁS
Aplastala cuando toca el piso. Y estirala antes.

Lucía sonríe. Pasa las hojas con el pulgar: la pelota cae, se aplasta, vuelve a subir.

CORTE A:

EXT. TERRAZA DEL TALLER - AMANECER

La ciudad todavía duerme. Lucía tira una pelota roja de verdad contra el piso y la mira rebotar.

LUCÍA
Así. Exactamente así.
`;

const DOCUMENTO = `<p class="doc-titulo">La pelota roja</p><p class="doc-subtitulo">Plan de producción</p>
<p>Cortometraje de animación 2D. Dos escenas, <b>diez planos</b> y <span style="background-color: #ffff00">31 segundos</span> de pantalla.</p>
<h2>Etapas</h2>
<table style="border-collapse: collapse; width: 100%"><colgroup><col style="width: 40%"><col style="width: 35%"><col style="width: 25%"></colgroup><tbody>
<tr><td style="background-color: #F0450E"><b><span style="color: #ffffff">Etapa</span></b></td><td style="background-color: #F0450E"><b><span style="color: #ffffff">Quién</span></b></td><td style="background-color: #F0450E"><b><span style="color: #ffffff">Semanas</span></b></td></tr>
<tr><td>Guion y storyboard</td><td>Lucía</td><td>1 y 2</td></tr><tr><td>Animática</td><td>Lucía y Tomás</td><td>3</td></tr>
<tr><td>Animación</td><td>Tomás</td><td>4 a 7</td></tr><tr><td>Color y sonido</td><td>Lucía</td><td>8</td></tr></tbody></table>
<h2>Notas de dirección</h2>
<ul><li>La pelota tiene que sentirse <i>pesada</i>.</li><li>Aplasta al tocar el piso y estira antes.</li><li>El rojo, siempre el mismo: <span style="color: #C00000"><b>#C00000</b></span>.</li></ul>`;

const CODIGO = `"""Renombra los cuadros exportados por LOW: cuadro_0001.png, cuadro_0002.png..."""
import os

def renombrar(carpeta, prefijo="cuadro"):
    archivos = sorted(f for f in os.listdir(carpeta) if f.endswith(".png"))
    for n, nombre in enumerate(archivos, start=1):
        nuevo = f"{prefijo}_{n:04d}.png"
        os.rename(os.path.join(carpeta, nombre), os.path.join(carpeta, nuevo))
    return len(archivos)

if __name__ == "__main__":
    print(renombrar("export"), "cuadros renombrados")
`;
const CODIGO_NUEVO = `def renombrar(carpeta, prefijo="cuadro"):
    if not os.path.isdir(carpeta):
        raise FileNotFoundError(f"No existe la carpeta: {carpeta}")
    archivos = sorted(f for f in os.listdir(carpeta) if f.endswith(".png"))
    for n, nombre in enumerate(archivos, start=1):
        nuevo = f"{prefijo}_{n:04d}.png"
        try:
            os.rename(os.path.join(carpeta, nombre), os.path.join(carpeta, nuevo))
        except OSError as e:
            print(f"No pude renombrar {nombre}: {e}")
    return len(archivos)
`;

module.exports = { conectar, tamano, foto, cargar, ESCENA, GUION, CODIGO, CODIGO_NUEVO, espera };

async function main() {
  fs.mkdirSync(SALIDA, { recursive: true });
  const c = await conectar();
  try {
    await tamano(c, 1440, 900);
    await cargar(c);
    await foto(c, "bienvenida");
    await c.ev(`document.querySelector('.bien2d-primario').click(); return 1`);
    await espera(1500);
    console.log("  escena:", await c.ev(ESCENA));
    await foto(c, "estudio-2d");
    await c.ev(`dzMenuAction("calzar"); return 1`);
    await foto(c, "calzar");
    await c.ev(`LOW.animation.calzar.cerrar(); return 1`);
    // revisar el peso: la pelota, con su punto en cada dibujo
    await c.ev(`DZ.doc.selectLayer(DZ.doc.scene.layers.find((l) => l.name === "Pelota").id); dzMenuAction("revisar-peso"); return 1`);
    await c.ev(`const s = document.querySelector('#dzMesaPeso [data-c="cosa"]'); s.value = [...s.options].find((o) => /básquet/.test(o.textContent)).value;
      // Elegir la pelota ya propone los centros. Un clic más pediría reemplazarlos.
      s.dispatchEvent(new Event("change", { bubbles: true }));
      const r = LOW.animation.mesaPeso.resultado();
      if (r.ps.length !== 16 || !r.avisos.some(a => a.tipo === "gravedad" && a.desde === 10 && a.hasta === 15))
        throw Error("La pelota del tutorial no muestra la comparación entre los dos botes");
      return 1`);
    await foto(c, "revisar-peso");
    await c.ev(`document.querySelector('#dzMesaPeso [data-a="cerrar"]').click(); return 1`);
    // la referencia al lado
    await c.ev(`return await LOW.referenciaAlLado.poner("data:image/svg+xml;base64," + btoa(${JSON.stringify(FLORERO)}), "florero.png")`);
    await foto(c, "pantalla-dividida");
    await c.ev(`LOW.referenciaAlLado.cerrar(); return 1`);
    // textura de papel: se elige una para verla en la hoja (sin el paisaje, que la tapa), y se cancela
    await c.ev(`const d = DZ.doc; d.setLayerProperty(d.scene.layers.find((l) => l.name === "Capa 1").id, "visible", false); dzMenuAction("papel"); document.querySelector('[data-papel="antiguo"]').click(); return 1`);
    await foto(c, "textura-papel");
    await c.ev(`document.querySelector("#mCancel").click(); const d = DZ.doc; d.setLayerProperty(d.scene.layers.find((l) => l.name === "Capa 1").id, "visible", true); return 1`);
    // timelapse: el disco es de mentira (acá no hay programa que guarde los cuadros)
    await c.ev(`let n = 46; api.timelapse_cuadro = async (id) => ({ id, n: ++n }); api.timelapse_abrir = async (id) => ({ id, n, bytes: 3984588 });
      await LOW.timelapse.prender(DZ.doc); await LOW.timelapse.ventana(); return 1`);
    await foto(c, "timelapse", { x: 400, y: 260, width: 640, height: 380 });
    await c.ev(`closeModal(); DZ.doc.scene.timelapse = null; return 1`);
    // guion
    await c.ev(`LOW.editorGuion.cargarTexto(${JSON.stringify(GUION)}, "la-pelota-roja.fountain"); return 1`);
    await foto(c, "editor-guion");
    await c.ev(`LOW.editorGuion.ponerVista && LOW.editorGuion.ponerVista("paginas"); return 1`);
    await foto(c, "editor-guion-paginas");
    await c.ev(`LOW.editorGuion.ponerVista && LOW.editorGuion.ponerVista("escribir"); LOW.editorGuion.alStoryboard(); return 1`);
    await espera(1500);
    await foto(c, "guion-tecnico");
    await c.ev(`const b=[...document.querySelectorAll("button")].find(x=>x.offsetParent && x.textContent.trim()==="Crear storyboard"); b && b.click(); return !!b`);
    await espera(800);
    await c.ev(`for (const b of [...document.querySelectorAll("button")].filter(x=>x.offsetParent && x.textContent.trim()==="×")) b.click(); LOW.editorGuion.cerrar(); return 1`);
    await c.ev(`if (document.querySelector("#dzStoryboard")?.hidden !== false) dzMenuAction("storyboard"); return 1`);
    await foto(c, "storyboard");
    await c.ev(`dzMenuAction("storyboard"); return 1`);
    // editor de documentos
    await c.ev(`LOW.editorDocumento.cargar({ name: "plan-de-produccion.docx", path: "C:/Proyectos/La pelota roja/plan-de-produccion.docx", formato: "docx", html: ${JSON.stringify(DOCUMENTO)} }); return 1`);
    await foto(c, "editor-documentos");
    await c.ev(`LOW.editorDocumento.cerrar(); return 1`);
    // editor de planillas
    await c.ev(`LOW.editorPlanilla.abrir(); await LOW.editorPlanilla.estado.listo; await LOW.editorPlanilla.cargar(${JSON.stringify(planilla())}); return 1`);
    await espera(400);
    await foto(c, "editor-planillas");
    await c.ev(`LOW.editorPlanilla.cerrar(); return 1`);
    // editor PDF: un PDF armado acá con pdf-lib (la misma biblioteca que usa LOW)
    await c.ev(`
      await new Promise((ok, mal) => { const s = document.createElement("script"); s.src = "vendor/pdf/pdf-lib.min.js"; s.onload = ok; s.onerror = mal; document.head.appendChild(s); });
      const L = PDFLib, d = await L.PDFDocument.create();
      const f = await d.embedFont(L.StandardFonts.Helvetica), fb = await d.embedFont(L.StandardFonts.HelveticaBold);
      for (let n = 1; n <= 3; n++) {
        const p = d.addPage([595, 842]);
        p.drawRectangle({ x: 0, y: 772, width: 595, height: 70, color: L.rgb(0.94, 0.3, 0.11) });
        p.drawText("LA PELOTA ROJA", { x: 40, y: 800, size: 22, font: fb, color: L.rgb(1, 1, 1) });
        p.drawText("Plan de rodaje - hoja " + n + " de 3", { x: 40, y: 782, size: 11, font: f, color: L.rgb(1, 1, 1) });
        const filas = [["Plano", "Escena", "Tipo", "Seg."], ["1.1", "Taller - noche", "Plano general", "9,5"], ["1.2", "Taller - noche", "Primer plano", "1,5"],
          ["1.3", "Taller - noche", "Plano medio", "7"], ["1.4", "Taller - noche", "Primer plano", "1,5"], ["1.5", "Taller - noche", "Plano medio", "3,5"],
          ["2.1", "Terraza - amanecer", "Plano general", "6"], ["2.2", "Terraza - amanecer", "Plano detalle", "2"]];
        filas.forEach((r, i) => { const y = 720 - i * 28;
          if (i === 0) p.drawRectangle({ x: 40, y: y - 8, width: 515, height: 26, color: L.rgb(0.13, 0.13, 0.13) });
          else p.drawLine({ start: { x: 40, y: y - 8 }, end: { x: 555, y: y - 8 }, thickness: 0.6, color: L.rgb(0.75, 0.75, 0.75) });
          [40, 110, 280, 470].forEach((x, k) => p.drawText(r[k], { x: x + 8, y, size: 11, font: i ? f : fb, color: i ? L.rgb(0.1, 0.1, 0.1) : L.rgb(1, 1, 1) })); });
        p.drawText("Notas de dirección", { x: 40, y: 450, size: 14, font: fb });
        p.drawText("La pelota tiene que sentirse pesada: aplasta al tocar el piso y estira antes.", { x: 40, y: 425, size: 11, font: f });
        p.drawText("Revisar el timing del segundo bote con la animática.", { x: 40, y: 407, size: 11, font: f });
        p.drawEllipse({ x: 300, y: 250, xScale: 70, yScale: 58, color: L.rgb(0.91, 0.26, 0.17), borderColor: L.rgb(0.1, 0.1, 0.1), borderWidth: 3 });
        p.drawRectangle({ x: 40, y: 170, width: 515, height: 10, color: L.rgb(0.42, 0.56, 0.44) });
      }
      const b = await d.save();
      await LOW.pdf.editor.abrirBytes(b, "plan-de-rodaje.pdf", "C:/Proyectos/La pelota roja/plan-de-rodaje.pdf");
      return 1`);
    await espera(2500);
    await c.ev(`const b = [...document.querySelectorAll("button")].find(x => x.offsetParent && x.textContent.trim() === "Página"); b && b.click(); return !!b`);
    await foto(c, "editor-pdf");
    await c.ev(`api.impresoras = async () => ({ lista: ["Impresora de la oficina", "Plotter A1"], predeterminada: "Impresora de la oficina", guardada: {} });
      if (window.pywebview && pywebview.api) pywebview.api.impresoras = api.impresoras;
      LOW.pdf.editor.imprimir(); return 1`);
    await espera(1500);
    await foto(c, "imprimir");
    await c.ev(`document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      const x = [...document.querySelectorAll("button")].find(b => b.offsetParent && /Cancelar/.test(b.textContent)); x && x.click(); return 1`);
    await espera(500);
    await c.ev(`LOW.pdf.editor.cerrar && LOW.pdf.editor.cerrar(); return 1`);
    // exportar
    await c.ev(`dzMenuAction("storyboard"); return 1`);
    await c.ev(`const b = document.getElementById("tlExport"); b && b.click(); return !!b`);
    await espera(1000);
    await foto(c, "exportar");
    await c.ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      const x = [...document.querySelectorAll("button")].find(b => b.offsetParent && /^(Cancelar|Cerrar|×|✕)$/.test(b.textContent.trim()) && b.closest("[class*=export], [id*=xport], .modal, dialog")); x && x.click(); return 1`);
    // MCP
    await c.ev(`window.__mcpActivo = true; LOW.mcp.abrirPanel(); return 1`);
    await espera(1000);
    await foto(c, "mcp");
    await c.ev(`const p = document.querySelector("#mcpPanel, .mcp-panel"); if (p) p.hidden = true; document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return 1`);
    // planilla de producción
    await c.ev(`const sb = document.querySelector("#dzStoryboard"); if (sb && !sb.hidden) dzMenuAction("storyboard"); LOW.produccion && LOW.produccion.abrir(); return 1`);
    await espera(1000);
    await c.ev(`const b = [...document.querySelectorAll("button")].find(x => x.offsetParent && /Empezar con la guía/.test(x.textContent)); b && b.click(); return !!b`);
    await espera(1000);
    await foto(c, "planilla");
    await c.ev(`document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return 1`);
    // rigging: el personaje de ejemplo que trae LOW
    await cargar(c);
    await c.ev(`localStorage.clear(); document.querySelector('.bien2d-primario').click(); return 1`);
    await espera(2000);
    await c.ev(`window.confirm = () => true; await dzRigEjemplo(); return 1`);
    await espera(2500);
    await c.ev(`if (typeof dzRigOpen === "function") dzRigOpen(); return 1`);
    await espera(1200);
    await foto(c, "rigging");
    // editor de código con la IA
    await cargar(c);
    await c.ev(`dzIrAlAgente(); return 1`);
    await espera(1500);
    await c.ev(`cm.setValue(${JSON.stringify(CODIGO)}); cm.setSelection({ line: 3, ch: 0 }, { line: 8, ch: 0 }); cm.focus();
      window.__editorIaRespuesta = (modo, d) => ({ ok: true, modelo: "gemini-4-neon", costo: 0.0004, ms: 1800, codigo: ${JSON.stringify(CODIGO_NUEVO)} });
      LOW.editorIa.abrir("editar"); await new Promise(r => setTimeout(r, 300));
      const ta = LOW.editorIa.panel.el.querySelector("textarea"); ta.value = "agregá manejo de errores si el archivo no existe";
      ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return 1`);
    await espera(1500);
    await foto(c, "editor-codigo-ia");
    // estudio 3D
    await cargar(c);
    await c.ev(`openL3d(); return 1`);
    await espera(5000);
    await c.ev(`const d = document.getElementById("l3dFrame").contentDocument; d.querySelector(".studio-guia-ok")?.click(); return 1`);
    await espera(800);
    const raton = (type, x, y, buttons = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1 });
    const tecla = async (k) => { await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, text: k, code: "Key" + k.toUpperCase() }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: "Key" + k.toUpperCase() }); };
    const trazo = async (pts, apretado = true) => {
      await raton("mouseMoved", pts[0][0], pts[0][1]);
      if (apretado) await raton("mousePressed", pts[0][0], pts[0][1], 1);
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]];
        for (let k = 1; k <= 12; k++) { await raton("mouseMoved", a[0] + (b[0] - a[0]) * k / 12, a[1] + (b[1] - a[1]) * k / 12, apretado ? 1 : 0); await espera(8); }
      }
      if (apretado) await raton("mouseReleased", pts[pts.length - 1][0], pts[pts.length - 1][1], 1);
    };
    const caja = async (x0, y0, x1, y1, alto) => {
      await tecla("x"); await espera(200);
      await trazo([[x0, y0], [x1, y1]]);
      await trazo([[x1, y1], [x1, y1 - alto]], false);
      await raton("mousePressed", x1, y1 - alto, 1); await raton("mouseReleased", x1, y1 - alto, 1);
      await espera(300);
    };
    await raton("mousePressed", 720, 860, 1); await raton("mouseReleased", 720, 860, 1);
    await caja(430, 700, 700, 790, 260);
    await caja(820, 640, 1010, 700, 380);
    await caja(1080, 690, 1250, 760, 160);
    await tecla("p"); await espera(200);
    for (let k = 0; k < 4; k++) await trazo([[860, 380 + k * 60], [930, 382 + k * 60], [930, 420 + k * 60], [860, 418 + k * 60], [860, 380 + k * 60]]);
    await trazo([[400, 600], [470, 560], [540, 590], [610, 555], [680, 585]]);
    await raton("mouseMoved", 1400, 200);
    await espera(800);
    await foto(c, "estudio-3d");
    if (c.errores.length) console.log("errores de la página:", c.errores.slice(0, 5));
  } finally { c.cerrar(); }
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
