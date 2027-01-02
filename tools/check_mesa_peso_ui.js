/* REVISAR EL PESO: LA VENTANA. CDP + mock.
   Una pelota se marca sola y no pregunta nada; un salto que se queda colgado se
   marca con un clic por dibujo y pregunta; el aviso lleva al cuadro y se descarta.
   No cambia el archivo, ni Deshacer, ni la exportación. */
const assert = require("node:assert/strict");
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const url = process.argv[3] || "http://127.0.0.1:8791/ui/index.html?mock=1";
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
  const VK = { ",": 188, ".": 190, Enter: 13, Escape: 27 }, COD = { ",": "Comma", ".": "Period", Enter: "Enter", Escape: "Escape" };
  const baja = (key, mod = 0) => send("Input.dispatchKeyEvent", { type: mod || key.length > 1 ? "rawKeyDown" : "keyDown", key, modifiers: mod,
    code: COD[key] || (/\d/.test(key) ? "Digit" + key : "Key" + key.toUpperCase()), windowsVirtualKeyCode: VK[key] || key.toUpperCase().charCodeAt(0),
    ...(mod || key.length > 1 ? {} : { text: key }) });
  const sube = (key, mod = 0) => send("Input.dispatchKeyEvent", { type: "keyUp", key, modifiers: mod,
    code: COD[key] || (/\d/.test(key) ? "Digit" + key : "Key" + key.toUpperCase()), windowsVirtualKeyCode: VK[key] || key.toUpperCase().charCodeAt(0) });
  const tecla = async (key, mod = 0) => { await baja(key, mod); await sube(key, mod); await wait(200); };
  const mouse = (type, x, y, modifiers = 0) => send("Input.dispatchMouseEvent", { type, x, y, modifiers, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  const trazo = async (pts, mod = 0) => { await mouse("mousePressed", ...pts[0], mod);
    for (const p of pts.slice(1)) await mouse("mouseMoved", ...p, mod);
    await mouse("mouseReleased", ...pts[pts.length - 1], mod); await wait(300); };
  const bola = (cx, cy, r) => Array.from({ length: 33 }, (_, i) => [cx + r * Math.cos(i / 32 * 6.4), cy + r * Math.sin(i / 32 * 6.4)]);
  const cuadro = () => ev("DZ.doc.frame"), celdas = () => ev("[...Array(8)].map((_, i) => DZ.doc.layer.cellAt(i + 1) ?? 0).join(' ')");
  const aviso = () => ev(`document.querySelector("#sbHint").textContent`);
  const ALT = 1, SHIFT = 8;

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    const lista = async () => { for (let i = 0; i < 200; i++) { if (await ev('!window.__vieja&&document.readyState==="complete"&&typeof dzMenuAction==="function"&&!!(window.LOW&&LOW.atajos)').catch(() => false)) return; await wait(200); } throw Error("LOW no cargó"); };
    await send("Page.navigate", { url }); await lista();
    await ev(`(()=>{ localStorage.clear(); localStorage.setItem("low.workspace.active","animation"); window.__vieja = 1; })()`);
    await send("Page.reload"); await lista();
    await ev(`dzMenuAction("nuevo")`); await wait(2600);
    await ev(`(()=>{ if (typeof closeL3d === "function") closeL3d(); document.activeElement?.blur?.(); })()`);
    const hoja = await ev(`(()=>{ const r = document.querySelector("#dzCanvas > svg").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const foto = async (nombre) => { if (!process.env.FOTOS) return; const r = await send("Page.captureScreenshot", { format: "png" }); require("node:fs").writeFileSync(process.env.FOTOS + "/" + nombre + ".png", Buffer.from(r.data, "base64")); };
    // una capa con un dibujo cada dos cuadros, la pelota en y(u)
    const capa = (nombre, n, y) => ev(`(()=>{ const sc = DZ.doc.scene, lv = sc.addLevel("${nombre}"), y = ${y}, W = sc.width, H = sc.height; const ly = sc.addLayer(lv.id, "${nombre}");
      for (let i = 0; i < ${n}; i++) { lv.addDrawing(i + 1, '<g data-low-art="line"><circle cx="' + (W * .2 + i * W * .03) + '" cy="' + (H * .75 - H * .5 * y(i / ${n - 1}, i)) + '" r="' + H * .04 + '" fill="none" stroke="#222" stroke-width="6"/></g>'); for (const f of [0, 1]) ly.setCell(i * 2 + 1 + f, i + 1); }
      DZ.doc.layerId = ly.id; DZ.doc.goTo(1); DZ.doc.emit("layers"); dzOnionRender(); return ly.id; })()`);
    const boton = async (sel) => { const p = await ev(`(()=>{ const n = document.querySelector(${JSON.stringify(sel)}); if (!n) return null; n.scrollIntoView({ block: "nearest", inline: "nearest" }); const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      assert.ok(p, "no está " + sel); await mouse("mousePressed", ...p); await mouse("mouseReleased", ...p); await wait(150); };
    const estado = () => ev(`(()=>{ const p = document.querySelector("#dzMesaPeso"), q = (c) => [...p.querySelectorAll(".mp-item." + c)].map((n) => n.textContent.replace(/\\s+/g, " ").trim()); return { abierta: !!p && !p.hidden, marcar: p.querySelector(".mp-marcar").textContent, puntos: p.querySelectorAll("[data-ir].con").length, piso: [...p.querySelectorAll(".mp-celda")].map((n, i) => n.children[1].classList.contains("con") ? i + 1 : 0).filter(Boolean).join(), pregunta: q("pregunta"), visto: q("visto"), callado: q("callado"), cuadro: DZ.doc.frame }; })()`);
    const archivo = () => ev(`JSON.stringify([DZ.doc.toJSON().levels || DZ.doc.scene.toJSON().levels, DZ.doc.scene.toJSON().layers])`), historia = () => ev(`JSON.stringify([DZ.history?.undoStack?.length ?? DZ.history?.past?.length ?? 0])`);

    // 1. una pelota que cae y rebota: se marca sola
    await capa("Pelota", 25, "(u, i) => i <= 8 ? 1 - (i / 8) ** 2 : i <= 18 ? .39 * (1 - ((i - 13) / 5) ** 2) : .14 * (1 - ((i - 21) / 3) ** 2)");
    const a0 = await archivo(), h0 = await historia(), x0 = await ev("dzCuadroSvgTexto(9)");
    await ev(`dzMenuAction("revisar-peso"), 1`); await wait(300);
    assert.equal(await ev(`document.querySelector('#dzMesaPeso [data-c="cosa"]').value`), "personaje", "de entrada tenía que decir personaje");
    await ev(`(()=>{ const s = document.querySelector('#dzMesaPeso [data-c="cosa"]'); s.value = "basquet"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`); await wait(300);
    let e = await estado(); await foto("peso-pelota");
    assert.equal(e.puntos, 25, "faltaron centros"); assert.equal(e.piso, "9,19,25", "los toques propuestos no son los golpes");
    assert.deepEqual(e.pregunta, [], "una pelota buena no tenía que recibir preguntas"); assert.ok(e.visto.length + e.callado.length >= 2);

    // 2. un personaje que se queda colgado: un clic por dibujo, el piso arrastrando
    await tecla("Escape"); assert.equal(await ev(`document.querySelector("#dzMesaPeso").hidden`), true);
    assert.equal(await ev(`document.querySelectorAll("#dzCanvas .dz-peso").length`), 0, "la huella quedó al cerrar");
    await capa("Salto", 19, "(u, i) => i < 3 || i > 15 ? 0 : 1 - Math.max(0, Math.abs(i - 9) - 2) ** 2 / 16.001");
    const a1 = await archivo(), h1 = await historia();
    await ev(`dzMenuAction("revisar-peso"), 1`); await wait(300);
    const pos = await ev(`(()=>{ const t = document.querySelector("#dzCanvas > svg").getScreenCTM(), lv = DZ.doc.level; return Array.from({ length: 19 }, (_, i) => { const m = /cx="([^"]+)" cy="([^"]+)"/.exec(lv.byNumber(i + 1).content), p = new DOMPoint(+m[1], +m[2]).matrixTransform(t); return [p.x, p.y]; }); })()`);
    for (const p of pos) { await mouse("mousePressed", ...p); await mouse("mouseReleased", ...p); await wait(60); }
    e = await estado(); assert.equal(e.puntos, 19, "19 clics tenían que marcar 19 dibujos: " + JSON.stringify(e)); assert.equal(e.piso, "");
    const pinta = async (desde, hasta) => { const c = (i) => ev(`(()=>{ const n = document.querySelectorAll("#dzMesaPeso .mp-celda")[${i}].children[1]; n.scrollIntoView({ inline: "nearest", block: "nearest" }); const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      await c(hasta); const a = await c(desde), b = await c(hasta), a2 = await c(desde); void a; void b; await mouse("mousePressed", ...a2); for (let i = desde; i <= hasta; i++) await mouse("mouseMoved", a2[0] + (i - desde) * 24, a2[1]); await mouse("mouseReleased", a2[0] + (hasta - desde) * 24, a2[1]); await wait(150); };
    await pinta(0, 2); await pinta(16, 18);
    e = await estado(); await foto("peso-salto");
    assert.equal(e.piso, "1,2,3,17,18,19", "arrastrar tenía que marcar el tramo"); assert.equal(e.pregunta.length, 1, JSON.stringify(e)); assert.match(e.pregunta[0], /arriba más de lo que da la caída/);

    // el aviso lleva al cuadro y se descarta
    await boton("#dzMesaPeso .pregunta [data-ir]"); assert.equal((await estado()).cuadro, 9, "el aviso no llevó al cuadro");
    await boton("#dzMesaPeso [data-descartar]"); assert.equal((await estado()).pregunta.length, 0, "no se descartó");
    await boton("#dzMesaPeso .mp-devolver"); assert.equal((await estado()).pregunta.length, 1);

    // proponer no pisa lo marcado a mano, y si están todos pregunta antes
    const pts = () => ev(`JSON.stringify([...document.querySelectorAll("#dzCanvas .dz-peso circle")].map((c) => [c.getAttribute("cx"), c.getAttribute("cy")]))`);
    await ev("DZ.doc.goTo(1), 1"); await mouse("mousePressed", pos[0][0], pos[0][1] - 40); await mouse("mouseReleased", pos[0][0], pos[0][1] - 40); await wait(100);
    const amano = await pts(); await boton('#dzMesaPeso [data-a="proponer"]'); assert.equal(await pts(), amano, "un clic en Proponer pisó lo marcado");
    assert.match(await ev(`document.querySelector('#dzMesaPeso [data-a="proponer"]').textContent`), /Reemplazar/);
    await boton('#dzMesaPeso [data-a="proponer"]'); assert.notEqual(await pts(), amano);
    await tecla("z", 2); assert.equal(await pts(), amano, "Ctrl+Z no devolvió los puntos"); await tecla("z", 2);
    // Ctrl+Z y Suprimir son de las marcas, no del dibujo
    const supr = async () => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 }); await wait(200); };
    await ev("DZ.doc.goTo(5), 1"); await supr(); assert.equal((await estado()).puntos, 18, "Suprimir no quitó el punto"); assert.equal(await archivo(), a1, "Suprimir tocó el dibujo");
    await supr(); assert.equal(await archivo(), a1, "Suprimir sin punto tocó el dibujo");
    await tecla("z", 2); assert.equal((await estado()).puntos, 19); await tecla("y", 2); assert.equal((await estado()).puntos, 18, "Ctrl+Y no rehízo"); await tecla("z", 2);
    const p0 = (await estado()).piso; assert.equal(p0, "1,2,3,17,18,19");

    // el movimiento de la capa cuenta: el mismo salto bueno, frenado por la capa
    const mov = (claves) => ev(`(()=>{ const l = DZ.doc.layer; l.mov = ${claves ? `LOW.animation.movData({ claves: ${JSON.stringify(claves)}, pivote: { x: 0, y: 0 }, padre: null })` : "null"}; DZ.doc.emit("layers"); dzOnionRender(); return LOW.animation.mesaPeso.resultado().ps.map((p) => [p.cuadro, p.x, p.y]); })()`);
    const q0 = await mov(null), q1 = await mov({ 1: { x: 300, y: 0, rot: 0, esc: 1 }, 37: { x: 300, y: -200, rot: 0, esc: 1 } });
    assert.ok(Math.abs(q1[9][1] - q0[9][1] - 300) < .01 && Math.abs(q1[18][2] - q0[18][2] + 200) < .01, "no usó el movimiento de la capa");
    assert.match(await ev(`document.querySelector("#dzMesaPeso .mp-lista").textContent`), /movimiento de la capa/); await mov(null);

    // pantalla chica: todo queda adentro y se llega con la rueda
    await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 600, deviceScaleFactor: 1, mobile: false }); await wait(300); await foto("peso-chica");
    const chica = await ev(`(()=>{ const p = document.querySelector("#dzMesaPeso"), r = p.getBoundingClientRect(); p.scrollTop = 9999; const u = p.querySelector(".mp-lista").getBoundingClientRect(); p.scrollTop = 0; return { abajo: r.bottom <= innerHeight, llega: u.bottom <= r.bottom + 1, corre: getComputedStyle(p).overflowY }; })()`);
    assert.deepEqual(chica, { abajo: true, llega: true, corre: "auto" });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false }); await wait(300);

    // la ventana se corre a un costado
    const cab = await ev(`(()=>{ const r = document.querySelector("#dzMesaPeso header b").getBoundingClientRect(); return [r.x + 5, r.y + 5]; })()`); await trazo([cab, [cab[0] - 200, cab[1] + 40], [cab[0] - 480, cab[1] + 60]]);
    const lug = await ev(`document.querySelector("#dzMesaPeso header b").getBoundingClientRect().x + 5`); assert.ok(Math.abs(lug - (cab[0] - 480)) < 3, "la ventana no se corrió"); await foto("peso-corrida");
    assert.equal((await estado()).puntos, 19);

    // no tocó nada
    assert.equal(await archivo(), a1, "cambió los dibujos o las capas"); assert.equal(await historia(), h1, "entró en Deshacer"); void a0; void h0;
    assert.ok(!/dz-peso|2B7FFF/.test(await ev("dzCuadroSvgTexto(9)")), "la huella salió en la exportación"); assert.ok(x0);
    assert.ok(!await ev(`dzSerialize(document.querySelector("#dzCanvas > svg")).includes("dz-peso")`), "la huella entra en el archivo");
    // al volver a dibujar no estorba: apagado «marcar», el pincel dibuja
    await boton("#dzMesaPeso .mp-marcar"); await ev("DZ.doc.goTo(1), 1"); await tecla("b");
    const antes = await ev(`DZ.doc.level.byNumber(1).content.length`); await trazo([[hoja.x - 100, hoja.y + 90], [hoja.x - 60, hoja.y + 95], [hoja.x - 20, hoja.y + 90]]); await ev("dzDocCommit?.(), 1");
    assert.ok(await ev(`DZ.doc.level.byNumber(1).content.length`) > antes, "con la ventana abierta no se podía dibujar"); assert.ok(!await ev(`DZ.doc.level.byNumber(1).content.includes("dz-peso")`));
    // con «marcar» apagado, Ctrl+Z es el del dibujo
    const con = await ev(`DZ.doc.level.byNumber(1).content.length`); await tecla("z", 2); assert.ok(await ev(`DZ.doc.level.byNumber(1).content.length`) < con, "con marcar apagado Ctrl+Z tenía que deshacer el trazo");
    // un dibujo sostenido que la capa mueve: un paso por cuadro, y el piso en cada uno
    await tecla("Escape"); await capa("Quieta", 1, "() => 1"); await ev(`(()=>{ const l = DZ.doc.layer; for (let f = 1; f <= 20; f++) l.setCell(f, 1); l.mov = LOW.animation.movData({ claves: { 1: { x: 0, y: 0, rot: 0, esc: 1 }, 20: { x: 0, y: 500, rot: 0, esc: 1 } }, pivote: { x: 0, y: 0 }, padre: null }); DZ.doc.emit("layers"); })()`);
    await ev(`dzMenuAction("revisar-peso"), 1`); await wait(200); await ev(`(()=>{ const s = document.querySelector('#dzMesaPeso [data-c="cosa"]'); s.value = "bocha"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`); await wait(200);
    e = await estado(); assert.equal(e.piso, "20", "el toque del sostenido que baja: " + JSON.stringify(e)); assert.equal(await ev("LOW.animation.mesaPeso.resultado().ps.length"), 20);
    // Shift en un sostenido usa la misma celda que el botón de la tira.
    await ev("DZ.doc.goTo(6), 1"); await wait(150);
    const enHoja = [[hoja.x - 100, hoja.y + 90]];
    await trazo(enHoja, SHIFT);
    assert.equal((await estado()).piso, "6,20", "Shift puso el apoyo en el inicio del sostenido");
    assert.equal(await ev('document.querySelectorAll("#dzCanvas .dz-peso path").length'), 1, "falta la marca de apoyo en la hoja");
    await tecla("z", 2); assert.equal((await estado()).piso, "20");
    await tecla("y", 2); assert.equal((await estado()).piso, "6,20");

    // La exposición inicial ahora dura dos cuadros. Los tres vacíos
    // siguientes no la alargan ni permiten editar el punto desde afuera.
    await ev('(()=>{ for (const f of [3, 4, 5]) DZ.doc.layer.setCell(f, null); DZ.doc.goTo(4); dzOnionRender(); })()');
    await wait(150);
    assert.deepEqual(await ev("LOW.animation.mesaPeso.pasos(DZ.doc).slice(0, 2).map(p => p.cuadro)"), [1, 6]);
    const antesDelHueco = await pts();
    await trazo([[hoja.x - 60, hoja.y + 95]], SHIFT);
    assert.equal(await pts(), antesDelHueco, "clic en blanco cambió el punto anterior");
    await supr();
    assert.equal(await pts(), antesDelHueco, "Suprimir en blanco quitó el punto anterior");

    // la sombra estira la caja: lo dice
    await tecla("Escape"); await capa("Sombra", 13, "(u) => 1 - u * u"); await ev(`DZ.doc.level.drawings.forEach((d) => { d.content += '<ellipse cx="900" cy="' + DZ.doc.scene.height * .8 + '" rx="60" ry="10"/>'; }), 1`);
    await ev(`dzMenuAction("revisar-peso"), 1`); await wait(200); await ev(`(()=>{ const s = document.querySelector('#dzMesaPeso [data-c="cosa"]'); s.value = "bocha"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`); await wait(200);
    assert.match(await ev(`document.querySelector("#dzMesaPeso .mp-ojo")?.textContent || ""`), /sombra/);
    assert.deepEqual(errores, [], "errores en la página");
    console.log("E2E revisar el peso OK");
  } finally { ws.close(); await fetch(endpoint + "/json/close/" + tab.id).catch(() => {}); }
}
main().catch((e) => { console.error(e); process.exit(1); });
