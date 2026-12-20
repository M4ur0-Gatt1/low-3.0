/* VIDEOS DEL SITIO (sitio/video/). Graba LOW de verdad, en modo prueba.

   Uso:
     python tools/servidor_mock.py 8795          (desde la raíz del repo)
     node tools/videos_sitio.js [puerto-mock] [solo-este]

   Usa Edge sin ventana (como tools/capturas_sitio.js) y el screencast de CDP:
   cada cuadro que pinta el navegador, con su hora. Después ffmpeg arma un MP4
   (H.264, sin sonido) respetando esos tiempos, y saca un póster del primer
   cuadro. Los movimientos del mouse y el teclado son eventos de verdad que
   llegan a LOW como si fueran de una persona. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { conectar, cargar, ESCENA, GUION, espera } = require("./capturas_sitio.js");

const SOLO = process.argv[3] || "";
const SALIDA = path.join(__dirname, "..", "sitio", "video");
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const ANCHO = 1440, ALTO = 900;

/* ── el grabador ─────────────────────────────────────────────────────── */
function grabador(c) {
  let cuadros = null;
  c.alEvento = (m) => {
    if (m.method !== "Page.screencastFrame") return;
    c.send("Page.screencastFrameAck", { sessionId: m.params.sessionId }).catch(() => {});
    if (cuadros) cuadros.push({ t: m.params.metadata.timestamp, data: m.params.data });
  };
  return {
    async empezar() {
      cuadros = [];
      await c.send("Page.startScreencast", { format: "jpeg", quality: 88, maxWidth: ANCHO, maxHeight: ALTO, everyNthFrame: 1 });
      await espera(150);
    },
    async terminar(nombre, { ancho = 1280, crf = 27, cola = 0.6, velocidad = 1, detalle = null } = {}) {
      await espera(300);
      await c.send("Page.stopScreencast");
      const lista = cuadros; cuadros = null;
      if (SOLO && SOLO !== nombre) return;
      if (lista.length < 2) { console.log("  ✗", nombre, "sin cuadros"); return; }
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "low-video-"));
      let concat = "";
      lista.forEach((f, i) => {
        const archivo = path.join(dir, String(i).padStart(5, "0") + ".jpg");
        fs.writeFileSync(archivo, Buffer.from(f.data, "base64"));
        const dur = i + 1 < lista.length ? Math.max(0.001, lista[i + 1].t - f.t) : cola;
        concat += `file '${archivo.replace(/\\/g, "/")}'\nduration ${dur.toFixed(4)}\n`;
      });
      concat += `file '${path.join(dir, String(lista.length - 1).padStart(5, "0") + ".jpg").replace(/\\/g, "/")}'\n`;
      fs.writeFileSync(path.join(dir, "lista.txt"), concat);
      const mp4 = path.join(SALIDA, nombre + ".mp4");
      execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "lista.txt"),
        "-vf", `setpts=PTS/${velocidad},scale=${ancho}:-2:flags=lanczos,fps=30`, "-c:v", "libx264", "-preset", "slow", "-crf", String(crf),
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", mp4]);
      // el póster es un cuadro del 70 %: el primero suele ser la pantalla vacía
      const dur = (lista[lista.length - 1].t - lista[0].t + cola) / velocidad;
      execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-ss", (dur * .7).toFixed(2), "-i", mp4, "-frames:v", "1", "-vf", `scale=${ancho}:-2`, "-q:v", "4",
        path.join(SALIDA, nombre + ".jpg")]);
      // «detalle»: sólo la hoja, para ver el movimiento de cerca (en coordenadas de la pantalla de 1440)
      if (detalle) {
        const [x, y, w, h] = detalle, d = path.join(SALIDA, nombre + "-detalle.mp4");
        execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "lista.txt"),
          "-vf", `setpts=PTS/${velocidad},crop=${w}:${h}:${x}:${y},scale=960:-2:flags=lanczos,fps=30`, "-c:v", "libx264", "-preset", "slow", "-crf", "25",
          "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", d]);
        execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-ss", (dur * .7).toFixed(2), "-i", d, "-frames:v", "1", "-q:v", "4", path.join(SALIDA, nombre + "-detalle.jpg")]);
      }
      if (process.env.GUARDAR_CUADROS) console.log("  cuadros en", dir); else fs.rmSync(dir, { recursive: true, force: true });
      const seg = ((lista[lista.length - 1].t - lista[0].t + cola) / velocidad).toFixed(1);
      console.log("  ✓", nombre, seg + " s,", Math.round(fs.statSync(mp4).size / 1024) + " KB");
    },
  };
}

/* ── mouse y teclado de verdad ───────────────────────────────────────── */
function manos(c) {
  const raton = (type, x, y, buttons = 0, extra = {}) => c.send("Input.dispatchMouseEvent",
    { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : (extra.button || "left"), buttons, clickCount: 1, ...extra });
  const mover = async (pts, apretado = true, paso = 12, pausa = 10, boton = "left") => {
    const b = apretado ? (boton === "right" ? 2 : 1) : 0;
    await raton("mouseMoved", pts[0][0], pts[0][1]);
    if (apretado) await raton("mousePressed", pts[0][0], pts[0][1], b, { button: boton });
    for (let i = 1; i < pts.length; i++) {
      const [a, z] = [pts[i - 1], pts[i]];
      for (let k = 1; k <= paso; k++) {
        await raton("mouseMoved", a[0] + (z[0] - a[0]) * k / paso, a[1] + (z[1] - a[1]) * k / paso, b, { button: apretado ? boton : "none", force: 0.6 });
        await espera(pausa);
      }
    }
    const u = pts[pts.length - 1];
    if (apretado) await raton("mouseReleased", u[0], u[1], b, { button: boton });
  };
  const clic = async (x, y) => { await raton("mouseMoved", x, y); await raton("mousePressed", x, y, 1); await raton("mouseReleased", x, y, 1); };
  const CODIGOS = { Enter: "Enter", Tab: "Tab", Escape: "Escape", Backspace: "Backspace", ArrowUp: "ArrowUp", ArrowDown: "ArrowDown" };
  const VK = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, ArrowUp: 38, ArrowDown: 40 };
  const tecla = async (key, mods = 0) => {
    const esp = CODIGOS[key];
    const base = esp ? { key, code: esp, windowsVirtualKeyCode: VK[key], nativeVirtualKeyCode: VK[key] }
      : { key, code: "Key" + key.toUpperCase(), windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), nativeVirtualKeyCode: key.toUpperCase().charCodeAt(0) };
    await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", modifiers: mods, ...base });
    if (!esp && !(mods & 2)) await c.send("Input.dispatchKeyEvent", { type: "char", text: key, modifiers: mods, ...base });
    if (key === "Enter" && !mods) await c.send("Input.dispatchKeyEvent", { type: "char", text: "\r", modifiers: mods, ...base });
    await c.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers: mods, ...base });
  };
  const escribir = async (texto, pausa = 28) => {
    for (const ch of texto) {
      if (ch === "\n") await tecla("Enter");
      else await c.send("Input.insertText", { text: ch });
      await espera(pausa + Math.random() * pausa);
    }
  };
  return { raton, mover, clic, tecla, escribir };
}

/* Un trazo a mano alzada: una curva con un poco de temblor. */
function curva(fn, n = 40, temblor = 0.6) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const [x, y] = fn(i / n); pts.push([x + (Math.random() - .5) * temblor, y + (Math.random() - .5) * temblor]); }
  return pts;
}

async function nuevoDocumento(c) {
  await cargar(c);
  await c.ev(`try { localStorage.clear(); } catch (e) {} window.confirm = () => false; document.querySelector('.bien2d-primario').click(); return 1`);
  await espera(2200);
}

/* Seguir un recorrido, de punta a punta y con el mouse: dibujar la referencia
   con el lápiz, elegir la pelota, Alt+R, elegir el movimiento, Generar y mirar. */
async function recorrido(c, g, nombre, { trazos, pelota, radio = 46, mov, ajustes, cuadros }) {
  const m = manos(c);
  await nuevoDocumento(c);
  await c.ev(`if (typeof closeL3d === "function") closeL3d(); const doc = DZ.doc; doc.scene.layers[0].name = "Referencia"; doc.emit("layers");
    DZ.zoom = .62; DZ.panX = 0; DZ.panY = 0; dzApplyZoom(); return 1`);
  await espera(600);
  const aPantalla = async (pts) => c.ev(`const r = document.querySelector("#dzCanvas").getBoundingClientRect();
    return ${JSON.stringify(pts)}.map(([x, y]) => { const q = dzToScreen(x, y); return [q.x + r.left, q.y + r.top]; })`);
  await g.empezar();
  await espera(500);
  // 1. la referencia, a mano, con el lápiz
  await c.ev(`dzSetTool("pencil"); return 1`);
  await espera(300);
  for (const t of trazos) await m.mover(await aPantalla(t), true, t.length > 4 ? 2 : 6, 6);
  await espera(400);
  await c.ev(`const doc = DZ.doc, ref = doc.scene.layers[0]; dzDocCommit(); const n = ref.cellAt(1); for (let f = 2; f <= ${cuadros}; f++) doc.setCell(f, n, ref.id); return 1`);
  // 2. la pelota, en otra capa
  await c.ev(`const doc = DZ.doc; doc.addLayer("Pelota"); doc.goTo(1);
    dzCanvasSet('<g data-low-art="colour"></g><g data-low-art="line"><circle data-pelota="1" cx="${pelota[0]}" cy="${pelota[1]}" r="${radio}" fill="#e8432b" stroke="#1b1b1b" stroke-width="6"/></g>');
    dzDocCommit(); doc.emit("layers"); doc.emit("frame"); return 1`);
  await espera(900);
  // 3. elegirla y abrir «Seguir un recorrido»
  await c.ev(`dzSetTool("select"); return 1`);
  const [pp] = await aPantalla([[pelota[0] + radio * .4, pelota[1]]]);
  await m.clic(pp[0], pp[1]);
  await espera(500);
  const centro = (sel) => c.ev(`const e = ${sel}; if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return r.width ? [r.left + r.width / 2, r.top + r.height / 2] : null`);
  const boton = await centro(`document.getElementById("tlRecorrido")`);
  await m.clic(boton[0], boton[1]);
  for (let i = 0; i < 40 && !(await centro(`document.getElementById("${mov}")`)); i++) await espera(250);
  await espera(700);
  const op = await centro(`document.getElementById("${mov}")`);
  await m.clic(op[0], op[1]);
  await espera(500);
  await c.ev(`${ajustes} return 1`);
  await espera(1200);
  // la ventana sola, para el tutorial
  const caja = await c.ev(`let e = document.getElementById("recGo"); while (e.parentElement && e.getBoundingClientRect().width < 600) e = e.parentElement;
    const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]`);
  const foto = await c.send("Page.captureScreenshot", { format: "png", clip: { x: caja[0] - 24, y: caja[1] - 24, width: caja[2] + 48, height: caja[3] + 48, scale: 1 } });
  fs.writeFileSync(path.join(SALIDA, "..", "img", "recorrido-" + nombre + ".png"), Buffer.from(foto.data, "base64"));
  const go = await centro(`document.getElementById("recGo")`);
  await m.clic(go[0], go[1]);
  for (let i = 0; i < 120; i++) {
    if (await c.ev(`return ["#dzStatus", "#sbHint"].some((q) => /Ctrl\\+Z lo saca/.test((document.querySelector(q) || {}).textContent || ""))`)) break;
    await espera(250);
  }
  await espera(600);
  // 4. mirarlo: con el papel cebolla, y después a velocidad, en loop
  await c.ev(`DZ.doc.goTo(1); return 1`);
  await m.raton("mouseMoved", 1400, 880);
  await m.tecla("Enter");
  await espera(6500);
  await m.tecla("Enter");
  await g.terminar(nombre, { cola: .5, detalle: [40, 100, 1140, 526] });
}

/* ── las tomas ───────────────────────────────────────────────────────── */
const TOMAS = {
  // La portada del 2D, con el disco que gira al entrar.
  async inicio(c, g) {
    await c.send("Page.navigate", { url: "about:blank" });
    await espera(300);
    await g.empezar();
    await cargar(c);
    await espera(1500);
    await g.terminar("inicio", { cola: 1.2 });
  },

  // Dibujar con el pincel: una cara, trazo a trazo.
  async dibujar(c, g) {
    const m = manos(c);
    await nuevoDocumento(c);
    await c.ev(`dzMenuAction && 1; return 1`);
    await m.tecla("b"); await espera(300);
    const cx = 720, cy = 360;
    await g.empezar();
    await espera(400);
    await m.mover(curva((t) => [cx + 150 * Math.cos(t * Math.PI * 2 - 1.4), cy + 175 * Math.sin(t * Math.PI * 2 - 1.4)], 70), true, 3, 6);
    await m.mover(curva((t) => [cx - 60 + 20 * Math.cos(t * 6.4), cy - 30 + 24 * Math.sin(t * 6.4)], 30), true, 3, 6);
    await m.mover(curva((t) => [cx + 60 + 20 * Math.cos(t * 6.4), cy - 30 + 24 * Math.sin(t * 6.4)], 30), true, 3, 6);
    await m.mover(curva((t) => [cx - 70 + 140 * t, cy + 70 + 50 * Math.sin(t * Math.PI)], 30), true, 3, 6);
    await m.mover(curva((t) => [cx - 135 + 40 * t, cy - 140 - 90 * Math.sin(t * Math.PI)], 20), true, 3, 6);
    await m.mover(curva((t) => [cx - 30 + 60 * t, cy - 175 - 110 * Math.sin(t * Math.PI)], 20), true, 3, 6);
    await m.mover(curva((t) => [cx + 95 + 40 * t, cy - 140 - 90 * Math.sin(t * Math.PI)], 20), true, 3, 6);
    await espera(600);
    await g.terminar("dibujar", { cola: 1 });
  },

  // La pelota que rebota, reproduciéndose con papel cebolla.
  async animacion(c, g) {
    await nuevoDocumento(c);
    await c.ev(ESCENA);
    await c.ev(`LOW.mcp.herramientas.ir_a_cuadro({ cuadro: 1, capa: "Pelota" }); return 1`);
    await espera(600);
    await g.empezar();
    await espera(500);
    // cuadro a cuadro con el papel cebolla, y después a velocidad
    for (let i = 0; i < 8; i++) { await c.ev(`LOW.mcp.herramientas.ir_a_cuadro({ cuadro: ${i + 2} }); return 1`); await espera(260); }
    await c.ev(`LOW.mcp.herramientas.ir_a_cuadro({ cuadro: 1 }); return 1`);
    await espera(300);
    await manos(c).tecla("Enter");
    await espera(4200);
    await manos(c).tecla("Enter");
    await g.terminar("animacion", { cola: .5 });
  },

  // Un agente por MCP arma la escena mientras se mira.
  async mcp(c, g) {
    await nuevoDocumento(c);
    await c.ev(`window.__mcpActivo = true; return 1`);
    await g.empezar();
    await espera(600);
    const pasos = ESCENA.split("\n").filter((l) => /await H\./.test(l) && !/for|ir_a_cuadro/.test(l));
    await c.ev(`const H = LOW.mcp.herramientas; await H.estado_documento(); await H.configurar_escena({ cuadros: 16 }); return 1`);
    await espera(500);
    await c.ev(`const H = LOW.mcp.herramientas; ${pasos.find((l) => /dibujar\(\{ capa: "Capa 1"/.test(l))} return 1`);
    await espera(700);
    await c.ev(`const H = LOW.mcp.herramientas; await H.exponer({ capa: "Capa 1", desde: 1, hasta: 16, dibujo: 1 }); await H.nueva_capa({ nombre: "Pelota" }); return 1`);
    await espera(500);
    const cuerpo = ESCENA.slice(ESCENA.indexOf("const N = 16"), ESCENA.indexOf("await H.ir_a_cuadro"))
      .replace("await H.dibujar(", "await H.ir_a_cuadro({ cuadro: f }); await H.dibujar(").replace(/\}\s*$/, "await new Promise(r => setTimeout(r, 140)); }");
    await c.ev(`const H = LOW.mcp.herramientas; ${cuerpo} return 1`);
    await c.ev(`LOW.mcp.herramientas.ir_a_cuadro({ cuadro: 1 }); return 1`);
    await espera(300);
    await manos(c).tecla("Enter");
    await espera(2400);
    await manos(c).tecla("Enter");
    await g.terminar("mcp", { cola: .5 });
  },

  // El personaje de ejemplo, riggeado, actuando.
  async rigging(c, g) {
    await nuevoDocumento(c);
    await c.ev(`window.confirm = () => true; await dzRigEjemplo(); return 1`);
    await espera(2500);
    await c.ev(`if (typeof dzRigOpen === "function") dzRigOpen(); return 1`);
    await espera(1000);
    await g.empezar();
    await espera(300);
    await manos(c).tecla("Enter");
    await espera(5000);
    await manos(c).tecla("Enter");
    await g.terminar("rigging", { cola: .5 });
  },

  // El estudio 3D: cajas, trazos sobre sus caras y una vuelta de cámara.
  async estudio3d(c, g) {
    const m = manos(c);
    await cargar(c);
    await c.ev(`openL3d(); return 1`);
    for (let i = 0; i < 60 && !(await c.ev(`const f = document.getElementById("l3dFrame"); return !!(f && f.contentDocument && f.contentDocument.querySelector(".studio-guia-ok, canvas"))`)); i++) await espera(500);
    await espera(1500);
    await c.ev(`const d = document.getElementById("l3dFrame").contentDocument; d.querySelector(".studio-guia-ok")?.click(); return 1`);
    await espera(800);
    await m.clic(720, 860);
    await g.empezar();
    await espera(400);
    const caja = async (x0, y0, x1, y1, alto) => {
      await m.tecla("x"); await espera(150);
      await m.mover([[x0, y0], [x1, y1]], true, 18, 14);
      await m.mover([[x1, y1], [x1, y1 - alto]], false, 18, 14);
      await m.raton("mousePressed", x1, y1 - alto, 1); await m.raton("mouseReleased", x1, y1 - alto, 1);
      await espera(250);
    };
    await caja(430, 700, 700, 790, 260);
    await caja(820, 640, 1010, 700, 380);
    await caja(1080, 690, 1250, 760, 160);
    await m.tecla("p"); await espera(150);
    for (let k = 0; k < 4; k++) await m.mover(curva((t) => {
      const lado = Math.floor(t * 4), u = t * 4 - lado, y = 380 + k * 60;
      return [[860 + 70 * u, y], [930, y + 38 * u], [930 - 70 * u, y + 38], [860, y + 38 - 38 * u]][Math.min(lado, 3)];
    }, 24, .3), true, 2, 8);
    await m.mover(curva((t) => [400 + 280 * t, 580 - 25 * Math.sin(t * Math.PI * 4)], 30, .3), true, 3, 8);
    await espera(300);
    // orbitar con el botón derecho
    await m.mover(curva((t) => [700 + 260 * t, 300 + 20 * Math.sin(t * 3)], 40, 0), true, 4, 14, "right");
    await espera(500);
    await m.mover(curva((t) => [960 - 420 * t, 320], 40, 0), true, 4, 14, "right");
    await m.raton("mouseMoved", 1400, 200);
    await espera(700);
    await g.terminar("estudio3d", { cola: 1, velocidad: 2, crf: 30 });
  },

  // Escribir un guion con el teclado de los editores profesionales.
  async guion(c, g) {
    const m = manos(c);
    await nuevoDocumento(c);
    await c.ev(`localStorage.clear(); LOW.editorGuion.cargarTexto("", "la-pelota-roja.fountain"); return 1`);
    await espera(800);
    await c.ev(`const ed = document.querySelector(".eg-texto, [contenteditable=true]"); ed && ed.focus(); return !!ed`);
    await g.empezar();
    await espera(300);
    await m.tecla("1", 2);  // Ctrl+1: encabezado de escena
    await m.escribir("INT. TALLER DE ANIMACIÓN - NOCHE", 22);
    await m.tecla("Enter"); await espera(150);
    await m.escribir("Una mesa de luz encendida. LUCÍA (30) mira una pelota roja dibujada en la hoja.", 14);
    await m.tecla("Enter"); await m.tecla("Tab"); await espera(150);
    await m.escribir("LUCÍA", 40);
    await m.tecla("Enter"); await espera(150);
    await m.escribir("Dale. Saltá.", 35);
    await m.tecla("Enter"); await espera(150);
    await m.escribir("La pelota no se mueve.", 22);
    await m.tecla("Enter"); await m.tecla("Tab"); await espera(150);
    await m.escribir("T", 60); await espera(500);
    await m.escribir("OMÁS (O.S.)", 40);
    await m.tecla("Enter"); await espera(150);
    await m.escribir("¿Todavía con eso?", 35);
    await espera(1200);
    await g.terminar("guion", { cola: 1 });
  },

  // Del guion al guion técnico y al storyboard.
  async storyboard(c, g) {
    await nuevoDocumento(c);
    await c.ev(`LOW.editorGuion.cargarTexto(${JSON.stringify(GUION)}, "la-pelota-roja.fountain"); return 1`);
    await espera(1000);
    await g.empezar();
    await espera(1000);
    await c.ev(`LOW.editorGuion.alStoryboard(); return 1`);
    await espera(1800);
    await c.ev(`const t = document.querySelector(".gt-tabla, .gt-cuerpo, [class*=guion-tecnico] [class*=cuerpo]"); if (t) t.scrollBy({ top: 500, behavior: "smooth" }); return !!t`);
    await espera(1500);
    await c.ev(`const b = [...document.querySelectorAll("button")].find(x => x.offsetParent && x.textContent.trim() === "Crear storyboard"); b && b.click(); return !!b`);
    await espera(1200);
    await c.ev(`for (const b of [...document.querySelectorAll("button")].filter(x => x.offsetParent && x.textContent.trim() === "×")) b.click(); LOW.editorGuion.cerrar(); return 1`);
    await c.ev(`if (document.querySelector("#dzStoryboard")?.hidden !== false) dzMenuAction("storyboard"); return 1`);
    await espera(1000);
    await c.ev(`const l = document.querySelector("#dzStoryboard [class*=lista], #dzStoryboard ol, #dzStoryboard ul"); if (l) l.scrollBy({ top: 400, behavior: "smooth" }); return 1`);
    await espera(1500);
    await g.terminar("storyboard", { cola: 1 });
  },

  // «Seguir un recorrido», ida y vuelta: se dibuja el arco con sus marcas y LOW hace el vaivén.
  async pendulo(c, g) {
    const A = 52 * Math.PI / 180, PIV = [960, 90], R = 640;
    const enArco = (a) => [PIV[0] + R * Math.sin(a), PIV[1] + R * Math.cos(a)];
    const marcas = Array.from({ length: 9 }, (_, k) => -A * Math.cos(Math.PI * k / 8));
    await recorrido(c, g, "pendulo", {
      trazos: [
        curva((t) => enArco(-A - .06 + (2 * A + .12) * t), 60, 1.2),
        ...marcas.map((a) => { const [x, y] = enArco(a), dx = Math.sin(a), dy = Math.cos(a); return [[x - 26 * dx, y - 26 * dy], [x + 26 * dx, y + 26 * dy]]; }),
      ],
      pelota: enArco(-A),
      mov: "recMovPend", cuadros: 33,   // 9 marcas, 2 vaivenes: 1 + 8 × 4
      ajustes: `document.getElementById("recVaiv").value = "2"; document.getElementById("recVaiv").dispatchEvent(new Event("change"));
        const g = document.getElementById("recGirar"); if (g && !g.checked) g.click();`,
    });
  },

  // «Seguir un recorrido», rebote: un solo trazo con los botes, y LOW aplasta y estira.
  async rebote(c, g) {
    const PISO = 960, RAD = 50, Y0 = PISO - RAD;
    const yDe = (x) => x <= 560 ? Y0 - 640 * (1 - ((x - 200) / 360) ** 2)
      : x <= 1060 ? Y0 - 400 * (1 - ((x - 810) / 250) ** 2)
      : x <= 1420 ? Y0 - 220 * (1 - ((x - 1240) / 180) ** 2)
      : Y0 - 90 * (1 - ((x - 1560) / 140) ** 2);
    await recorrido(c, g, "rebote", {
      trazos: [curva((t) => { const x = 200 + 1500 * t; return [x, yDe(x)]; }, 120, 1.5), [[80, PISO + 4], [1840, PISO + 4]]],
      pelota: [200, yDe(200)], radio: RAD,
      mov: "recMovRebote", cuadros: 36,
      ajustes: `const s = document.getElementById("recSinMarcas"); if (s && !s.checked) s.click();
        const n = document.getElementById("recN"); n.value = "36"; n.dispatchEvent(new Event("change"));`,
    });
  },

  // Pedirle un cambio a la IA en el editor de código.
  async ia(c, g) {
    const m = manos(c);
    await cargar(c);
    await c.ev(`dzIrAlAgente(); return 1`);
    await espera(1500);
    await c.ev(`cm.setValue(${JSON.stringify(require("./capturas_sitio.js").CODIGO || "")}); cm.focus(); return 1`);
    await espera(400);
    await g.empezar();
    await espera(500);
    await c.ev(`cm.setSelection({ line: 3, ch: 0 }, { line: 8, ch: 0 }); window.__editorIaRespuesta = async () => { await new Promise(r => setTimeout(r, 1400)); return { ok: true, modelo: "gemini-4-neon", costo: 0.0004, ms: 1400, codigo: ${JSON.stringify(require("./capturas_sitio.js").CODIGO_NUEVO || "")} }; }; return 1`);
    await espera(700);
    await c.ev(`LOW.editorIa.abrir("editar"); return 1`);
    await espera(500);
    await c.ev(`LOW.editorIa.panel.el.querySelector("textarea").focus(); return 1`);
    await m.escribir("agregá manejo de errores si el archivo no existe", 28);
    await espera(300);
    await m.tecla("Enter");
    await espera(3200);
    await m.tecla("Enter", 2);   // Ctrl+Enter acepta
    await espera(1500);
    await g.terminar("ia", { cola: 1 });
  },
};

async function main() {
  fs.mkdirSync(SALIDA, { recursive: true });
  const c = await conectar();
  const g = grabador(c);
  try {
    await c.send("Emulation.setDeviceMetricsOverride", { width: ANCHO, height: ALTO, deviceScaleFactor: 1, mobile: false });
    for (const [nombre, toma] of Object.entries(TOMAS)) {
      if (SOLO && SOLO !== nombre && !(SOLO === "estudio3d" && nombre === "estudio3d")) continue;
      try { await toma(c, g); } catch (e) { console.log("  ✗", nombre, e.message); }
    }
    if (c.errores.length) console.log("errores de la página:", c.errores.slice(0, 5));
  } finally { c.cerrar(); }
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
