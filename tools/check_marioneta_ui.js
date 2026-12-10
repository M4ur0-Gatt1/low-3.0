/* MARIONETA EN LA APP (v3.64). CDP :9223 + mock :8791.
   1. Rig humano, brazo con claves en 1 y 9; con «Arco» prendido los puntos del
      arco se agarran: arrastrar el del cuadro 5 con el mouse posa ese cuadro
      (queda una clave en el 5 y la punta del brazo cae donde se soltó);
   2. un clic (sin arrastrar) en un punto lleva a ese cuadro;
   3. Animación → «Alcance de la pose…» con el mouse: radio 4 → corregir el
      cuadro 9 arrastra la clave del 5; un Ctrl+Z deshace las dos;
   4. Animación → «Revisar el movimiento del rig…» encuentra un salto puesto a
      propósito y un clic en él lleva a su cuadro;
   5. Animación → «Suavizar claves del rig…» baja ese salto. */
const endpoint = "http://127.0.0.1:9223";
const pageUrl = "http://127.0.0.1:8791/ui/index.html?mock=1";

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
  const centro = async (sel) => {
    const r = await ev(`(()=>{ const n = document.querySelector(${JSON.stringify(sel)}); if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (!r) mal("no está en la pantalla: " + sel, {});
    return r;
  };
  const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra });
  const clic = async (sel) => { const r = await centro(sel); await mouse("mousePressed", r.x, r.y); await mouse("mouseReleased", r.x, r.y); await w(300); };
  const menu = async (act) => { await clic('.dz-menu[data-menu="animacion"]'); await clic(`.dz-menu[data-menu="animacion"] [data-act="${act}"]`); await w(300); };

  try {
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: pageUrl });
    for (let i = 0; i < 80; i++) {
      if (await ev('document.readyState==="complete" && typeof dzDocInit==="function" && !!api && !!window.LOW?.animation?.marioneta && !!document.querySelector("#dzMenubar .dz-menu[data-menu=\'ventana\']")').catch(() => false)) break;
      await w(250);
    }
    const prep = await ev(`(async()=>{ const espera=ms=>new Promise(r=>setTimeout(r,ms)); try{localStorage.removeItem("low.marioneta")}catch(e){}
      LOW.animation.marioneta.estado.radio = 0;
      await openDesign("C:\\\\mock\\\\rig-test.svg"); await dzDocInit();
      if(document.querySelector("#dzTimeline")?.hidden) await dzAnimToggle();
      await dzTlMount(); await espera(300);
      if(!DZ.rigMode) dzRigToggle();
      dzRigLibraryAdd("human_standard"); dzRigPanelSync(); await espera(300);
      const doc=DZ.doc, ids=Object.keys(doc.scene.rig.nodes);
      const brazo=ids.find(id=>/upper_arm_L$/.test(id));
      if(!brazo) return {error:"sin brazo", ids};
      doc.scene.range.in = 1; doc.scene.range.out = 12;   // el tramo del arco y de la revisión
      const p=doc.scene.rigPose(brazo,1);
      doc.setRigKey(brazo,1,{...p,r:0}); doc.setRigKey(brazo,9,{...p,r:60});
      for(const c of Object.keys(doc.scene.rig.constraints||{})) doc.deleteRigConstraint(c);
      DZ.rigSelectedId=brazo; doc.goTo(1);
      if(!DZ.rigArco) dzRigArcoToggle();
      dzRigOverlayRender(); await espera(300);
      return {brazo, puntos: document.querySelectorAll("#dzRigOverlay .dz-rig-arco-agarre[data-f]").length,
        diag: { arco: DZ.rigArco, sel: dzRigSelectedNode()?.id, envuelto: !!window.dzRigArcoDibujar.__marioneta,
          circulos: document.querySelectorAll("#dzRigOverlay .dz-rig-arco-p").length, pts: dzRigArcoPuntos(brazo).length, rango: doc.scene.playRange() } }; })()`);
    if (prep.error) mal(prep.error, prep);
    if (prep.puntos < 5) mal("el arco no tiene puntos que se agarran", prep);
    const brazo = prep.brazo;

    // 1. arrastrar el punto del cuadro 5
    const p5 = await centro('#dzRigOverlay .dz-rig-arco-agarre[data-f="5"]');
    const destino = { x: p5.x + 40, y: p5.y + 30 };
    await mouse("mousePressed", p5.x, p5.y);
    for (let i = 1; i <= 6; i++) await mouse("mouseMoved", p5.x + (40 * i) / 6, p5.y + (30 * i) / 6);
    await mouse("mouseReleased", destino.x, destino.y); await w(400);
    const r1 = await ev(`(()=>{ const sc=DZ.doc.scene, n=sc.rigNode(${JSON.stringify(brazo)});
      const ancla=n.tail; const w=sc.rigWorldPoint(n.id,5,ancla); const s=dzFromUser(w.x,w.y);
      return { clave: !!n.keys[5], x: s.x, y: s.y }; })()`);
    if (!r1.clave) mal("arrastrar el punto del arco no dejó clave en el cuadro 5", r1);
    // FK gira la pieza: la punta queda en la dirección del puntero (la distancia al pivote no cambia)
    const ang = await ev(`(()=>{ const sc=DZ.doc.scene, n=sc.rigNode(${JSON.stringify(brazo)}); const pv=sc.rigWorldPoint(n.id,5,n.pivot); const s=dzFromUser(pv.x,pv.y); return {x:s.x,y:s.y}; })()`);
    const a1 = Math.atan2(r1.y - ang.y, r1.x - ang.x), a2 = Math.atan2(destino.y - ang.y, destino.x - ang.x);
    if (Math.abs(Math.atan2(Math.sin(a1 - a2), Math.cos(a1 - a2))) > 0.05) mal("la punta del brazo no apunta adonde se soltó", { r1, destino, ang });
    const deshacer = await ev(`(async()=>{ dzUndo(); await new Promise(r=>setTimeout(r,300)); return !DZ.doc.scene.rigNode(${JSON.stringify(brazo)}).keys[5]; })()`);
    if (!deshacer) mal("un Ctrl+Z no sacó la clave puesta desde el arco", {});

    // 2. un clic en un punto lleva a ese cuadro
    await ev(`(async()=>{ dzRigOverlayRender(); await new Promise(r=>setTimeout(r,200)); return true; })()`);
    await clic('#dzRigOverlay .dz-rig-arco-agarre[data-f="7"]');
    const f7 = await ev(`DZ.doc.frame`);
    if (f7 !== 7) mal("un clic en el punto del arco no llevó a su cuadro", { f7 });

    // 3. el alcance, desde el menú
    await ev(`(()=>{ const d=DZ.doc, b=${JSON.stringify(brazo)}, p=d.scene.rigPose(b,5); d.setRigKey(b,5,{...p,r:30}); return true; })()`);
    await menu("rig-alcance");
    await ev(`(()=>{ document.querySelector("#maRadio").value="4"; return true; })()`);
    await clic("#maOk");
    const r3 = await ev(`(async()=>{ const d=DZ.doc, b=${JSON.stringify(brazo)}, p=d.scene.rigPose(b,9); d.setRigKey(b,9,{...p,r:90});
      const k=d.scene.rigNode(b).keys; const con={ r5:k[5].r, r9:k[9].r, radio:LOW.animation.marioneta.estado.radio };
      dzUndo(); await new Promise(r=>setTimeout(r,300)); const u=d.scene.rigNode(b).keys; con.u5=u[5].r; con.u9=u[9].r; return con; })()`);
    if (r3.radio !== 4) mal("el diálogo no prendió el alcance", r3);
    if (!(r3.r5 > 30 && r3.r9 === 90)) mal("con alcance, corregir el 9 no arrastró la clave del 5", r3);
    if (r3.u5 !== 30 || r3.u9 !== 60) mal("un Ctrl+Z no deshizo la pose y el alcance juntos", r3);
    await ev(`(()=>{ LOW.animation.marioneta.estado.radio=0; try{localStorage.removeItem("low.marioneta")}catch(e){} return true; })()`);

    // 4. revisar: un salto a propósito en el cuadro 6
    await ev(`(()=>{ const d=DZ.doc, b=${JSON.stringify(brazo)}; for(let f=1;f<=9;f++){ const p=d.scene.rigPose(b,f); d.setRigKey(b,f,{...p,r:f*3 + (f===6?80:0)}); } d.goTo(1); return true; })()`);
    await menu("rig-revisar");
    const items = await ev(`[...document.querySelectorAll(".dz-marioneta-item")].map(b=>b.textContent)`);
    if (!items.some((t) => /cuadro 6/.test(t))) mal("«Revisar el movimiento» no encontró el salto del cuadro 6", items);
    const idx = items.findIndex((t) => /cuadro 6/.test(t));
    await clic(`.dz-marioneta-item[data-i="${idx}"]`);
    if (await ev(`DZ.doc.frame`) !== 6) mal("un clic en el problema no llevó a su cuadro", {});

    // 5. suavizar baja el salto
    await menu("rig-suavizar");
    await ev(`(()=>{ document.querySelector("#msQuien").value="una"; document.querySelector("#msFuerza").value="1"; return true; })()`);
    await clic("#msOk");
    const r5 = await ev(`(()=>{ const k=DZ.doc.scene.rigNode(${JSON.stringify(brazo)}).keys; return { r6:k[6].r, r1:k[1].r, r9:k[9].r }; })()`);
    if (!(r5.r6 < 98 - 20) || r5.r1 !== 3 || r5.r9 !== 27) mal("suavizar no bajó el salto (o tocó las puntas)", r5);

    const errB = errores.filter((x) => !/ResizeObserver/.test(String(x)));
    if (errB.length) mal("errores en la página", errB);
    console.log("E2E marioneta OK " + JSON.stringify({ brazo, puntos: prep.puntos, alcance: r3.r5, suavizado: r5.r6 }));
  } finally {
    try { await send("Page.close"); } catch (_) { /* ya cerrada */ }
    ws.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
