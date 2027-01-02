/* TIMELAPSE: GRABAR EL PROCESO. CDP :9223 + mock :8791.

   Con puntero de verdad y un disco de mentira en la página: se prende desde el
   menú Archivo; cada trazo y cada deshacer dejan un cuadro; navegar, el zoom y
   no hacer nada, no; con el lápiz apoyado no se saca ninguno; la cebolla no
   sale; pausar para; lo que va al .low es sólo el id; exportar manda lo elegido
   con el último trazo adentro; si el disco falla se deja de grabar y el dibujo
   sigue. Con «grabar siempre», el documento nuevo nace grabando y sin «sin guardar». */
const assert = require("node:assert/strict");
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const url = process.argv[3] || "http://127.0.0.1:8791/ui/index.html?mock=1";
const guardar = process.argv[4];            // carpeta donde dejar los cuadros, para mirarlos
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const tab = await (await fetch(endpoint + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl), pending = new Map(), errores = []; let id = 0;
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = ({ data }) => { const m = JSON.parse(data);
    if (m.method === "Runtime.exceptionThrown") errores.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.j(Error(m.error.message)) : p.r(m.result); } };
  const send = (method, params = {}) => new Promise((r, j) => { const n = ++id; pending.set(n, { r, j }); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  const trazo = async (pts) => { await mouse("mousePressed", ...pts[0]); for (const p of pts.slice(1)) await mouse("mouseMoved", ...p); await mouse("mouseReleased", ...pts.at(-1)); };
  const clic = async (sel) => { const c = await ev(`(()=>{ const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await mouse("mousePressed", ...c); await mouse("mouseReleased", ...c); await wait(250); };
  const cuantos = () => ev("__disco.cuadros.length");
  const llega = async (n, que) => { for (let i = 0; i < 80; i++) { if (await cuantos() >= n) break; await wait(100); } assert.equal(await cuantos(), n, que); };
  const quieto = async (n, que, ms = 1500) => { await wait(ms); assert.equal(await cuantos(), n, que); };
  const aviso = () => ev(`document.querySelector("#sbHint").textContent`);
  const abrir = async () => { await ev(`dzMenuAction("timelapse")`); await wait(300); };
  const tinta = (i) => ev(`(async () => { const im = new Image(); im.src = "data:image/jpeg;base64," + __disco.cuadros.at(${i}).jpeg; await im.decode();
    const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const x = c.getContext("2d"); x.drawImage(im, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let oscuro = 0, color = 0;
    for (let p = 0; p < d.length; p += 4) { if (d[p] + d[p + 1] + d[p + 2] < 380) oscuro++; if (Math.max(d[p], d[p + 1], d[p + 2]) - Math.min(d[p], d[p + 1], d[p + 2]) > 60) color++; }
    return { w: im.width, h: im.height, oscuro, color }; })()`);

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    const lista = async () => { for (let i = 0; i < 200; i++) { if (await ev('!window.__vieja&&document.readyState==="complete"&&typeof dzMenuAction==="function"&&!!(window.LOW&&LOW.timelapse)').catch(() => false)) break; await wait(100); } await wait(600); };
    await send("Page.navigate", { url }); await lista();
    await ev(`(()=>{ localStorage.clear(); localStorage.setItem("low.workspace.active","animation"); window.__vieja = 1; })()`);
    await send("Page.reload"); await lista();
    await ev(`(()=>{ const D = window.__disco = { cuadros: [], exportes: [], borrados: [], falla: "" };
      api.timelapse_cuadro = async (id, ruta, jpeg) => { if (D.falla) return { error: D.falla }; D.cuadros.push({ id, ruta, jpeg }); return { id: D.otro || id, n: D.cuadros.length }; };
      api.timelapse_abrir = async (id) => ({ id, n: D.cuadros.length, bytes: 2621440 });
      api.timelapse_borrar = async (id) => { D.borrados.push(id); D.cuadros = []; return { ok: true }; };
      api.pick_export_target = async (ruta, clase) => ({ path: "C:/videos/" + clase + ".mp4" });
      api.timelapse_exportar = async (...a) => { D.exportes.push(a); return D.noVideo ? { error: D.noVideo } : { path: a[1], segundos: a[2] }; }; })()`);
    await ev(`dzMenuAction("nuevo")`); await wait(2600);
    await ev(`(()=>{ if (typeof closeL3d === "function") closeL3d(); document.activeElement?.blur?.(); dzSetTool("brush"); })()`);
    const h = await ev(`(()=>{ const r = document.querySelector("#dzCanvas > svg").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const raya = (dy, dx = 0) => Array.from({ length: 12 }, (_, i) => [h.x - 150 + i * 25 + dx, h.y + dy + Math.sin(i) * 8]);

    // ── sin prender no pasa nada ────────────────────────────────────────────
    await trazo(raya(-80)); await quieto(0, "sin prenderlo no se graba");
    assert.equal(await ev(`!document.querySelector("#dzTimelapseLuz")`), true, "sin grabar no hay luz");

    // ── prender, desde el menú y con el ratón ───────────────────────────────
    await clic('[data-menu="archivo"]'); await clic('[data-act="timelapse"]');
    assert.equal(await ev(`document.querySelector("#tlExportar").disabled`), true, "sin nada grabado no se exporta");
    if (guardar) require("node:fs").writeFileSync(guardar + "/ventana.png", Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
    await clic("#tlGrabar"); await llega(1, "al prender queda el punto de partida");
    assert.equal(await ev(`document.querySelector("#overlay").hidden`), true, "la ventana se cierra para dibujar");
    assert.equal(await ev(`document.querySelector("#dzTimelapseLuz").hidden`), false, "se ve que está grabando");
    const t0 = await ev("JSON.parse(JSON.stringify(DZ.doc.toJSON().scene.timelapse))");
    assert.match(t0.id, /^tl_[a-z0-9]{32}$/); assert.equal(t0.grabando, true);
    assert.equal(await ev("LOW.animation.LowDoc.fromJSON(JSON.stringify(DZ.doc.toJSON())).scene.timelapse.id"), t0.id, "el .low se acuerda");
    assert.equal(await ev("DZ.doc.dirty"), true, "prenderlo se guarda con el documento");

    // ── un cuadro por cambio ────────────────────────────────────────────────
    const a = await tinta(0);
    assert.deepEqual([a.w, a.h], [1280, 720]);
    await trazo(raya(-20)); await llega(2, "un trazo, un cuadro");
    const b = await tinta(-1);
    assert.ok(b.oscuro > a.oscuro * 1.5, "el trazo nuevo tenía que estar: " + a.oscuro + " → " + b.oscuro);
    await quieto(2, "sin cambios no se graba");
    await ev("dzUndo()"); await llega(3, "deshacer también es parte del proceso");
    assert.ok(Math.abs((await tinta(-1)).oscuro - a.oscuro) < a.oscuro * .05, "el trazo deshecho ya no está");
    await ev("dzZoom(0.3)"); await quieto(3, "el zoom no es un cambio"); await ev("dzFitView()"); await wait(300);

    // ── con el lápiz apoyado, nunca ─────────────────────────────────────────
    const largo = raya(40);
    await trazo(raya(20));                   // queda un cambio pendiente de grabar…
    await mouse("mousePressed", ...largo[0]);
    for (const p of largo) { await mouse("mouseMoved", ...p); await wait(120); }
    assert.equal(await cuantos(), 3, "no se saca un cuadro con el lápiz apoyado");
    await mouse("mouseReleased", ...largo.at(-1)); await llega(4, "al levantarlo, sí");

    // ── la cebolla no sale y navegar no graba ───────────────────────────────
    await ev("DZ.doc.goTo(3)"); await quieto(4, "cambiar de cuadro no es dibujar");
    await ev("(()=>{ DZ.doc.createBlankDrawing(false); })()"); await trazo(raya(90)); await wait(2500);
    assert.ok(await ev(`document.querySelectorAll("#dzCanvas g.dz-onion").length`) > 0, "la mesa tenía que mostrar la cebolla");
    assert.equal((await tinta(-1)).color, 0, "el papel cebolla no sale en el video");
    let n = await cuantos(); assert.ok(n >= 5, "se graba lo que se dibuja en otro cuadro");

    // ── pausar y seguir ─────────────────────────────────────────────────────
    await clic("#dzTimelapseLuz");
    assert.match(await ev(`document.querySelector(".dz-tl-estado").textContent`), /Grabando.*cuadros.*2,5 MB/s);
    await clic("#tlGrabar");
    assert.equal(await ev(`document.querySelector("#dzTimelapseLuz").hidden`), true, "en pausa no hay luz");
    await trazo(raya(110)); await quieto(n, "en pausa no se graba");
    await abrir(); await clic("#tlGrabar"); await llega(++n, "al seguir entra lo que cambió en la pausa");
    assert.equal(await ev("DZ.doc.scene.timelapse.id"), t0.id, "es la misma grabación");

    // ── «Guardar como»: el disco devuelve otro id ───────────────────────────
    await ev(`__disco.otro = "tl_ffffffffffffffff"`); await trazo(raya(-110)); await llega(++n, "sigue grabando");
    assert.equal(await ev("DZ.doc.scene.timelapse.id"), "tl_ffffffffffffffff", "el documento sigue con su copia");

    // ── exportar, con lo recién dibujado adentro ────────────────────────────
    await abrir();
    for (const [s, v] of [["tlDura", "60"], ["tlLado", "1080"], ["tlProp", "9:16"]])
      await ev(`(()=>{ const s = document.querySelector("#${s}"); s.value = "${v}"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await ev(`(()=>{ __disco.antes = __disco.cuadros.length; DZ.doc.writeDrawing(DZ.doc.drawing.content + '<rect x="100" y="100" width="300" height="300" fill="#111"/>'); document.querySelector("#tlExportar").click(); })()`);
    for (let i = 0; i < 50 && !(await ev("__disco.exportes.length")); i++) await wait(100);
    assert.deepEqual(await ev("__disco.exportes[0]"), ["tl_ffffffffffffffff", "C:/videos/timelapse.mp4", 60, 1080, "9:16"]);
    assert.equal(await cuantos(), ++n, "lo último entra antes de armar el video"); await wait(200);
    assert.match(await aviso(), /Timelapse exportado: C:\/videos\/timelapse\.mp4/);
    await ev(`__disco.noVideo = "disco lleno"`); await abrir();
    await ev(`(()=>{ const s = document.querySelector("#tlDura"); s.value = "todo"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await clic("#tlExportar"); await wait(300);
    assert.equal(await ev("__disco.exportes[1][2]"), null, "«Todo» va sin duración");
    assert.equal(await ev(`document.querySelector("#tlError").textContent`), "disco lleno", "el error se ve en la ventana");
    assert.equal(await ev(`document.querySelector("#tlExportar").disabled`), false, "y se puede reintentar");
    await ev("closeModal()");
    if (guardar) { const fs = require("node:fs"); const c = await ev("__disco.cuadros.map(x => x.jpeg)"); c.forEach((j, i) => fs.writeFileSync(`${guardar}/c${String(i).padStart(3, "0")}.jpg`, Buffer.from(j, "base64"))); }

    // ── el disco falla: se deja de grabar, el dibujo sigue ──────────────────
    await ev(`__disco.falla = "no hay lugar"`);
    await trazo(raya(-60, 6));
    for (let i = 0; i < 200 && !/dejó de grabar/.test(await aviso()); i++) await wait(100);
    assert.match(await aviso(), /dejó de grabar: no hay lugar/);
    assert.equal(await ev(`document.querySelector("#dzTimelapseLuz").textContent`), "Timelapse detenido");
    const dibujo = await ev("DZ.doc.drawing.content.length"); await ev(`__disco.falla = ""`);
    await trazo(raya(0, 10)); await wait(700);
    assert.ok(await ev("DZ.doc.drawing.content.length") > dibujo, "se puede seguir dibujando");
    await abrir(); await clic("#tlGrabar"); await llega(++n, "se vuelve a prender a mano");

    // ── borrar pide permiso ─────────────────────────────────────────────────
    await abrir(); await clic("#tlBorrar"); await clic("#dzCfX");
    assert.equal(await cuantos(), n, "cancelar no borra");
    await clic("#tlBorrar"); await clic("#dzCfOk"); await wait(300);
    assert.deepEqual(await ev("__disco.borrados"), ["tl_ffffffffffffffff"]);
    assert.equal(await ev("DZ.doc.toJSON().scene.timelapse"), undefined, "el .low ya no la nombra");

    // ── grabar siempre los documentos nuevos ────────────────────────────────
    await clic("#tlSiempre"); await ev("closeModal()"); await ev(`delete __disco.otro; DZ.doc.dirty = false; DZ.dirty = false;`);
    await ev(`dzMenuAction("nuevo")`); await wait(2600);
    assert.equal(await ev("DZ.doc.scene.timelapse?.grabando"), true, "el nuevo nace grabando");
    assert.equal(await ev("DZ.doc.dirty"), false, "y no nace «sin guardar»"); assert.equal(await cuantos(), 1);
    assert.deepEqual(errores, [], errores.join("\n"));
    console.log("E2E timelapse OK " + JSON.stringify({ cuadros: n, medida: [a.w, a.h] }));
  } finally {
    ws.close(); try { await fetch(endpoint + "/json/close/" + tab.id); } catch (_) { /* best effort */ }
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
