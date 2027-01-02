/* EL CIRCUITO DEL TRAZO (CAMINO_ESTABILIDAD §3.1). CDP :9223 + mock :8791.

   Antes, paralelas, AutoCAD, perspectiva y forma rápida envolvían a las
   funciones del trazo de app.js; el orden salía del orden de los <script> y,
   con Paralelas prendidas, la guía de la perspectiva quedaba en pantalla al
   soltar (la envoltura de paralelas no llamaba a las de adentro). Ahora cada
   módulo se anota en una etapa de ui/drawing/circuito-trazo.js. Esto prueba:
   1. Ninguna envoltura: las funciones del trazo son las de app.js, y cada
      módulo está anotado en sus etapas, en el orden de antes.
   2. Todo junto (paralelas + espejo + referencias + unir puntas + perspectiva
      con imán): mientras se dibuja se ve la guía de fuga; al soltar quedan
      cuatro líneas, sin el eje escondido, y la guía SE VA.
   3. Forma rápida con paralelas: Shift al soltar deja dos rectas y el aviso.
   4. Cancelar a mitad del trazo (el botón lateral del lápiz) no deja nada:
      ni el trazo, ni sus paralelas, ni la guía.
   5. Ningún error de JavaScript. */
const assert = require("assert");
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const url = process.argv[3] || "http://127.0.0.1:8791/ui/index.html?mock=1";

async function main() {
  const tab = await (await fetch(endpoint + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pending = new Map(), errores = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data);
    if (d.method === "Runtime.exceptionThrown") errores.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    const p = pending.get(d.id); if (p) { pending.delete(d.id); d.error ? p.j(Error(d.error.message)) : p.r(d.result); } };
  const send = (method, params = {}) => new Promise((r, j) => { const n = ++id; pending.set(n, { r, j }); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", pointerType: "mouse", ...extra });
  const clicEn = async (sel) => {
    let p = null;
    for (let i = 0; i < 25 && !p; i++) {
      p = await ev(`(()=>{ const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`);
      if (!p) await wait(200);
    }
    assert.ok(p, "no está en pantalla: " + sel);
    await mouse("mouseMoved", p[0], p[1]); await mouse("mousePressed", p[0], p[1], { buttons: 1, clickCount: 1 });
    await mouse("mouseReleased", p[0], p[1], { buttons: 0, clickCount: 1 }); await wait(200);
  };
  const aPantalla = (x, y) => ev(`(()=>{ const m = document.querySelector("#dzCanvas > svg").getScreenCTM(); return [m.a*${x} + m.c*${y} + m.e, m.b*${x} + m.d*${y} + m.f]; })()`);
  // un trazo de mouse de verdad, con temblor; `enMedio` mira lo que se ve antes de soltar
  const trazo = async (a, b, { pasos = 24, temblor = 2, modifiers = 0, enMedio = null } = {}) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1;
    await mouse("mouseMoved", a[0], a[1], { modifiers }); await mouse("mousePressed", a[0], a[1], { buttons: 1, clickCount: 1, modifiers });
    for (let i = 1; i <= pasos; i++) {
      const t = i / pasos, off = temblor * Math.sin(i * 1.7);
      await mouse("mouseMoved", a[0] + dx * t - dy / n * off, a[1] + dy * t + dx / n * off, { buttons: 1, modifiers }); await wait(12);
    }
    let visto = null;
    if (enMedio) { await wait(80); visto = await enMedio(); }
    await mouse("mouseReleased", b[0], b[1], { buttons: 0, clickCount: 1, modifiers }); await wait(300);
    return visto;
  };
  const LAPIZ = 'g[data-low-art] path[fill="none"]';
  const lineas = () => ev(`(()=>{ const svg = document.querySelector("#dzCanvas > svg");
    return [...svg.querySelectorAll(${JSON.stringify(LAPIZ)})].filter(e => !e.closest("g.dz-onion") && !e.closest(".dz-penui")).map(e => {
      const attr = e.getAttribute("data-low-pencil-points");
      return { pts: attr ? JSON.parse(attr) : null, oculto: e.getAttribute("visibility") === "hidden", espejo: /scale\\(-1 1\\)/.test(e.getAttribute("transform") || "") };
    }); })()`);
  const guiaFuga = () => ev(`!!document.querySelector("#dzCanvas > svg [data-low='perspectiva-guia']")`);
  // lo lejos que se aparta una línea de la recta entre sus puntas
  const torcida = (pts) => { const a = pts[0], z = pts[pts.length - 1], vx = z[0] - a[0], vy = z[1] - a[1], l = Math.hypot(vx, vy) || 1;
    return Math.max(...pts.map((p) => Math.abs((p[0] - a[0]) * vy - (p[1] - a[1]) * vx) / l)); };
  const nuevo = async () => {
    await ev(`dzMenuAction("nuevo")`); await wait(2600);
    await ev(`(()=>{ if (typeof closeL3d === "function") closeL3d(); dzSetTool("pencil"); DZ.smooth = 0; return true; })()`); await wait(300);
  };

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url });
    for (let i = 0; i < 120; i++) { if (await ev('document.readyState==="complete"&&typeof dzMenuAction==="function"').catch(() => false)) break; await wait(300); }
    await ev('(()=>{ try{localStorage.clear(); localStorage.setItem("low.workspace.active","drawing");}catch(e){} location.reload(); return true; })()');
    await wait(500);
    for (let i = 0; i < 120; i++) { if (await ev('document.readyState==="complete"&&typeof dzMenuAction==="function"&&!!(window.LOW&&LOW.drawing&&LOW.drawing.circuitoTrazo&&LOW.drawing.perspectiva)').catch(() => false)) break; await wait(300); }

    // ── 1. ninguna envoltura; cada uno en su etapa ──
    const est = await ev(`(()=>{ const ct = LOW.drawing.circuitoTrazo, et = {};
      for (const e of ct.ETAPAS) et[e] = ct.lista(e);
      const deApp = (f, marca) => typeof window[f] === "function" && window[f].toString().includes(marca);
      return { et, fin: deApp("_drawFinish", 'dzCircuito?.("antes"'), punto: deApp("_drawAddPoint", 'dzCircuito?.("punto"'),
        inicio: deApp("_drawBeginTrack", 'dzCircuito?.("inicio"'), cancelar: deApp("_drawCancel", 'dzCircuito?.("cancelar"'),
        refinar: !dzRefineStroke.__formaRapida, vivo: !dzPincelVivo.__paralelas }; })()`);
    for (const k of ["fin", "punto", "inicio", "cancelar", "refinar", "vivo"]) assert.ok(est[k], "quedó una envoltura en el circuito del trazo (" + k + "): " + JSON.stringify(est));
    assert.deepStrictEqual(est.et.inicio, ["autocad", "paralelas"], "inicio en otro orden");
    assert.deepStrictEqual(est.et.punto, ["inclinacion", "perspectiva", "paralelas"], "punto en otro orden");
    assert.deepStrictEqual(est.et.antes, ["forma-rapida", "autocad", "perspectiva"], "antes de soltar en otro orden (la forma se ajusta primero)");
    assert.deepStrictEqual(est.et.soltar, ["paralelas"], "soltar");
    assert.deepStrictEqual(est.et.vivo, ["paralelas"], "vivo");
    assert.ok(est.et.final.includes("perspectiva") && est.et.final.includes("forma-rapida"), "final: " + est.et.final);
    assert.ok(est.et.cancelar.includes("perspectiva") && est.et.cancelar.includes("paralelas"), "cancelar: " + est.et.cancelar);

    // ── 2. todo junto ──
    await nuevo();
    await ev(`dzMenuAction("perspectiva")`); await wait(250);
    await clicEn('#lowPersp [data-p="2"]');
    await clicEn('#lowPersp [data-p="listo"]');
    await ev(`(()=>{ dzMenuAction("fit"); dzSetTool("pencil"); DZ.smooth = 0;
      LOW.drawing.paralelas.poner(true); LOW.drawing.paralelas.separacion(10);
      LOW.drawing.autocad.ponerRefent(true); LOW.drawing.unirPuntas.poner(true); dzMirrorToggle(); return true; })()`); await wait(300);
    const esc = await ev(`({ w: DZ.doc.scene.width, h: DZ.doc.scene.height, vps: DZ.doc.scene.perspective.vps, iman: DZ.doc.scene.perspective.iman })`);
    assert.ok(esc.vps.length === 2 && esc.iman !== false, "la perspectiva de 2 puntos con imán no quedó puesta: " + JSON.stringify(esc));
    // hacia el punto de fuga de la derecha, en la mitad derecha (el espejo copia a la izquierda)
    const S = { x: esc.w * 0.6, y: esc.h * 0.62 }, v = esc.vps[1];
    const du = Math.hypot(v.x - S.x, v.y - S.y), largo = esc.w * 0.25;
    const E = { x: S.x + (v.x - S.x) / du * largo, y: S.y + (v.y - S.y) / du * largo };
    const antes2 = (await lineas()).length;
    const enMedio = await trazo(await aPantalla(S.x, S.y), await aPantalla(E.x, E.y), { enMedio: guiaFuga });
    assert.strictEqual(enMedio, true, "mientras se dibujaba hacia el punto de fuga no se vio la guía (la prueba no probaría nada)");
    assert.strictEqual(await guiaFuga(), false, "con Paralelas prendidas, la guía de la perspectiva quedó en pantalla al soltar");
    const L2 = (await lineas()).slice(antes2);
    assert.strictEqual(L2.length, 4, "paralelas + espejo no dejaron cuatro líneas: " + L2.length);
    assert.ok(!L2.some((x) => x.oculto), "quedó el eje escondido en el dibujo");
    assert.strictEqual(L2.filter((x) => x.espejo).length, 2, "no se espejaron las dos paralelas");
    for (const x of L2.filter((y) => !y.espejo)) assert.ok(torcida(x.pts) < 2, "con el imán, las paralelas no salieron rectas hacia la fuga: " + torcida(x.pts).toFixed(2));

    // ── 3. forma rápida con paralelas ──
    await nuevo();
    await ev(`(()=>{ LOW.drawing.paralelas.poner(true); LOW.drawing.autocad.ponerRefent(false); LOW.drawing.unirPuntas.poner(false); if (DZ.mirror) dzMirrorToggle(); DZ.doc.scene.perspective.iman = false; dzSetStatus(""); return true; })()`);
    const c = await ev(`(()=>{ const r = document.querySelector("#dzCanvas > svg").getBoundingClientRect(); return [Math.round(r.x + r.width * .5), Math.round(r.y + r.height * .5)]; })()`);
    const antes3 = (await lineas()).length;
    await trazo([c[0] - 220, c[1] + 40], [c[0] + 180, c[1] - 30], { temblor: 9, modifiers: 8 });
    const L3 = (await lineas()).slice(antes3);
    assert.strictEqual(L3.length, 2, "forma rápida con paralelas no dejó dos líneas: " + L3.length);
    for (const x of L3) assert.ok(torcida(x.pts) < 1, "Shift al soltar no dejó dos rectas: " + torcida(x.pts).toFixed(2));
    assert.ok(/Recta/.test(await ev(`document.querySelector("#dzStatus")?.textContent || ""`)), "con paralelas, la forma rápida no avisó la recta");

    // ── 4. cancelar a mitad del trazo ──
    await ev(`(()=>{ DZ.doc.scene.perspective.iman = true; return true; })()`);
    const antes4 = await ev(`document.querySelectorAll("#dzCanvas > svg path").length`);
    const a = await aPantalla(S.x, S.y), b = await aPantalla(E.x, E.y);
    await mouse("mouseMoved", a[0], a[1]); await mouse("mousePressed", a[0], a[1], { buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 12; i++) { await mouse("mouseMoved", a[0] + (b[0] - a[0]) * i / 12, a[1] + (b[1] - a[1]) * i / 12, { buttons: 1 }); await wait(12); }
    await wait(80);
    await ev(`(()=>{ _drawCancel("prueba del circuito"); return true; })()`);
    await mouse("mouseReleased", b[0], b[1], { buttons: 0, clickCount: 1 }); await wait(300);
    assert.strictEqual(await ev(`document.querySelectorAll("#dzCanvas > svg path").length`), antes4, "cancelar dejó un trazo o una de sus paralelas en el dibujo");
    assert.strictEqual(await guiaFuga(), false, "cancelar dejó la guía de la perspectiva en pantalla");
    assert.strictEqual(await ev(`DRAW_TRACK === null`), true, "cancelar dejó un trazo colgado");

    assert.deepStrictEqual(errores, [], "errores de JavaScript: " + errores.join(" | "));
    console.log("E2E circuito del trazo OK", JSON.stringify(est.et));
  } finally {
    ws.close();
    await fetch(endpoint + "/json/close/" + tab.id).catch(() => {});
  }
}
main().catch((e) => { console.error(e.message || e); process.exit(1); });
