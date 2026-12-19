/* ══════════════════════════════════════════════════════════════════════════
   LA ESCENA DE REFERENCIA PESADA (CAMINO_ESTABILIDAD, fase 4)

   La escena patrón de check_perf_budgets es de tamaño medio (3 capas x 24
   cuadros). Ésta es la pesada que pide la fase 4: un corto de 10 segundos.

     · 3 capas x 240 cuadros a 24 fps, dibujos en dos (120 por capa, 360 en
       total: así anima la gente);
     · 100 trazos por dibujo, o sea 300 trazos por cuadro, cada uno una cinta
       rellena de 32 puntos por lado (como deja el pincel);
     · una pista de sonido de 10 segundos.

   Se arma siempre igual (sin azar) en vez de guardarla como archivo: pesa unos
   20 MB y el repositorio no necesita cargarlos. tools/escena_pesada.js escribe
   el mismo documento como .low para abrirlo en la app real.

   Mide, con la escena cargada:
     1. abrirla (dzSceneOpen, como Archivo > Abrir) y guardarla (dzSceneSave);
     2. la memoria del programa;
     3. el trazo: cuánto tarda en aparecer y el cuadro más largo arrastrando;
     4. reproducir: en frío (primera vuelta) y con los cuadros ya pintados en
        caché (reproduccion-fluida.js), contra los 24 fps de la escena.

   Los TIEMPOS se imprimen siempre y la puerta los compara con un margen
   (LOW_PERF_FACTOR, 4 por omisión), igual que check_perf_budgets: un runner
   cargado tarda varias veces más que una máquina de escritorio. Lo que no
   depende de la máquina (cuadros salteados con la caché llena, que se
   guarde y se abra lo mismo) va estricto.

       node tools/check_escena_pesada_ui.js
       LOW_PERF_FACTOR=1 node tools/check_escena_pesada_ui.js   # sin margen
   ══════════════════════════════════════════════════════════════════════════ */
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const pageUrl = process.argv[3] || "http://127.0.0.1:8791/ui/index.html?mock=1";
const FACTOR = Math.max(1, Number(process.env.LOW_PERF_FACTOR) || 4);
const { escenaPesadaFuente } = require("./escena_pesada.js");

/* Los criterios de la fase 4, en esta máquina. El margen se aplica al comparar. */
const PRESUPUESTO = {
  abrir: 3000,             // ms: «abrirla en menos de 3 segundos»
  guardar: 3000,           // ms
  trazoTrabajo: 16,        // ms hasta que el trazo existe en la hoja (§10)
  cuadroMasLargo: 33,      // ms arrastrando (§10: 30 fps es el piso)
};

async function main() {
  const target = await (await fetch(endpoint + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0; const pending = new Map(), errors = [];
  ws.onmessage = event => { const m = JSON.parse(event.data);
    if (m.method === "Page.javascriptDialogOpening") return ws.send(JSON.stringify({ id: ++id, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (!m.id || !pending.has(m.id)) return; const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); reject(Error("CDP sin respuesta: " + method)); }, 240000);
    pending.set(n, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluar = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  const memoria = async () => {
    await send("HeapProfiler.collectGarbage").catch(() => {});
    const { metrics } = await send("Performance.getMetrics");
    const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
    return { heapMB: Math.round(m.JSHeapUsedSize / 1048576), nodos: m.Nodes };
  };
  await send("Page.enable"); await send("Runtime.enable"); await send("Performance.enable");
  await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: pageUrl });
  for (let i = 0; i < 120; i++) {
    const listo = await evaluar('document.readyState==="complete" && typeof dzCanvasInner==="function" && typeof dzDocInit==="function" && typeof dzSceneOpen==="function" && !!window.LOW?.animation?.reproduccionFluida && !!window.LOW?.workspace?.workspaces');
    if (listo) break; await new Promise(r => setTimeout(r, 250));
  }

  // ── la escena, armada en la página con el mismo código que escribe el .low ──
  await evaluar(`(async()=>{
    try{localStorage.clear()}catch(e){}
    ${escenaPesadaFuente}
    window.__pesada = escenaPesada(LOW.animation);
    return true; })()`);
  const sinEscena = await memoria();

  // ── 1. ABRIR, como Archivo > Abrir (el puente entrega el texto del .low) ──
  const abrir = await evaluar(`(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const cuadro=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const texto=JSON.stringify(window.__pesada.toJSON());
    window.__lowFiles={"C:/ref/escena-pesada.low":{path:"C:/ref/escena-pesada.low",name:"escena-pesada.low",content:texto}};
    window.__pesada=null;
    LOW.workspace.workspaces.activate("animation",window.dzWsAplicar); await wait(400);
    // el bloqueo más largo del hilo principal mientras abre
    const g=[]; let u=performance.now(), on=true;
    const tic=()=>{ const a=performance.now(); g.push(a-u); u=a; if(on) requestAnimationFrame(tic); };
    requestAnimationFrame(tic); await new Promise(r=>requestAnimationFrame(r));
    const t0=performance.now();
    const ok=await dzSceneOpen("C:/ref/escena-pesada.low");
    const tAbierto=performance.now()-t0;
    await cuadro();
    const tVisible=performance.now()-t0;
    await wait(300); on=false;
    const sc=DZ.doc&&DZ.doc.scene;
    return {ok, ms:Math.round(tVisible), msHastaListo:Math.round(tAbierto), bloqueo:Math.round(Math.max(...g)),
      mb:Math.round(texto.length/1048576*10)/10,
      capas:sc?sc.layers.length:0, cuadros:sc?sc.playRange().out:0,
      dibujos:sc?sc.layers.reduce((n,l)=>n+(sc.level(l.levelId)?.drawings.length||0),0):0,
      audio:!!(DZ.doc&&DZ.doc.audio&&DZ.doc.audio.peaks.length)};
  })()`);
  const conEscena = await memoria();

  // ── 2. GUARDAR ──
  const guardar = await evaluar(`(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    let escrito=null; const orig=api.save_file;
    api.save_file=async(p,txt,n)=>{ escrito=txt; return {ok:true,path:p||"C:/ref/escena-pesada.low",name:n}; };
    const g=[]; let u=performance.now(), on=true;
    const tic=()=>{ const a=performance.now(); g.push(a-u); u=a; if(on) requestAnimationFrame(tic); };
    requestAnimationFrame(tic); await new Promise(r=>requestAnimationFrame(r));
    const t0=performance.now();
    const ok=await dzSceneSave(false);
    const ms=performance.now()-t0;
    await wait(300); on=false; api.save_file=orig;
    // lo guardado tiene que volver a abrirse igual
    // (sin la hora de guardado, que cambia en cada toJSON)
    const sinHora=(d)=>{ const j=d.toJSON(); delete j.savedAt; return JSON.stringify(j); };
    const igual=!!escrito && sinHora(LOW.animation.LowDoc.fromJSON(escrito))===sinHora(DZ.doc);
    return {ok, ms:Math.round(ms), bloqueo:Math.round(Math.max(...g)), mb:escrito?Math.round(escrito.length/1048576*10)/10:0, igual};
  })()`);

  // ── 3. EL TRAZO con la escena cargada ──
  const trazo = await evaluar(`(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    LOW.workspace.workspaces.activate("drawing",window.dzWsAplicar); await wait(400);
    DZ.doc.goTo(37); await wait(300);
    const lienzo=document.querySelector("#dzCanvas"), hoja=lienzo.querySelector(":scope > svg");
    dzSetTool("brush"); await wait(200);
    const caja=lienzo.getBoundingClientRect();
    const px=Math.round(caja.left+caja.width*.3), py=Math.round(caja.top+caja.height*.5);
    const puntero=(t,x,y)=>lienzo.dispatchEvent(new PointerEvent(t,{bubbles:true,cancelable:true,
      pointerId:1,pointerType:"pen",isPrimary:true,button:t==="pointerdown"?0:-1,
      buttons:t==="pointerup"?0:1,clientX:x,clientY:y,pressure:.7}));
    const antes=hoja.querySelectorAll("*").length;
    const t0=performance.now();
    puntero("pointerdown",px,py); puntero("pointermove",px+6,py+3);
    const trabajo=Math.round((performance.now()-t0)*100)/100;
    const aparecio=hoja.querySelectorAll("*").length>antes;
    const gaps=[]; let u=performance.now(), on=true;
    const medir=()=>{ const a=performance.now(); gaps.push(a-u); u=a; if(on) requestAnimationFrame(medir); };
    requestAnimationFrame(medir);
    for(let i=1;i<=60;i++){ puntero("pointermove",px+i*8,py+Math.round(Math.sin(i/3)*40)); await new Promise(r=>requestAnimationFrame(r)); }
    on=false;
    const t1=performance.now();
    puntero("pointerup",px+480,py);
    const soltar=Math.round((performance.now()-t1)*100)/100;
    await wait(600);
    const utiles=gaps.slice(2);
    return {trabajo, aparecio, soltar, cuadroMasLargo:Math.round(Math.max(...utiles)*100)/100,
      fpsMedio:Math.round(1000/(utiles.reduce((a,b)=>a+b,0)/utiles.length)*10)/10, muestras:utiles.length};
  })()`);

  // ── 4. REPRODUCIR: en frío y con los cuadros ya pintados ──
  const reproducir = await evaluar(`(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    LOW.workspace.workspaces.activate("animation",window.dzWsAplicar); await wait(500);
    if(!DZ.playback) DZ.playback=new LOW.animation.Playback(DZ.doc);
    const RF=LOW.animation.reproduccionFluida;
    const fps=DZ.doc.scene.fps||24;
    const vuelta=async(ms)=>{
      DZ.doc.goTo(1); await wait(200);
      let avanzados=0, ticks=0, on=true;
      const soltar=DZ.doc.subscribe((_d,m)=>{ if(m==="frame") avanzados++; });
      const contar=()=>{ if(!on) return; if(DZ.playback.playing) ticks++; requestAnimationFrame(contar); };
      requestAnimationFrame(contar);
      const t0=performance.now(); DZ.playback.play();
      await wait(ms);
      const corrido=performance.now()-t0; DZ.playback.stop(); on=false; soltar();
      const esperados=Math.round(corrido/1000*fps);
      return {esperados, avanzados, ticks, fpsReal:Math.round(avanzados/(corrido/1000)*10)/10};
    };
    const fria=await vuelta(3000);
    // preparar todo: lo que hace el play mientras corre, pero hasta el final
    const t0=performance.now();
    for(let i=0;i<400;i++){ RF.preparar(); await wait(250); if(!RF.estado.preparando){ await wait(300); if(!RF.estado.preparando) break; } }
    const prepararMs=Math.round(performance.now()-t0);
    const enCache=RF.estado.cache.size;
    const caliente=await vuelta(4000);
    return {fps, fria, caliente, prepararMs, enCache, cuadros:DZ.doc.scene.playRange().out};
  })()`);
  const conCache = await memoria();

  // ── Informe ──
  const linea = (que, valor, presu, unidad) => {
    const techo = presu == null ? null : presu * FACTOR;
    const estado = techo == null ? "—" : (valor <= presu ? "OK" : valor <= techo ? "margen" : "EXCEDE");
    console.log("  %s %s %s%s%s", estado.padEnd(7), que.padEnd(38), String(valor) + (unidad || ""),
      presu != null ? "   criterio " + presu + (unidad || "") : "", techo != null ? "   techo x" + FACTOR + " " + Math.round(techo) + (unidad || "") : "");
  };
  console.log("ESCENA PESADA: %d capas · %d cuadros · %d dibujos · %s MB · sonido %s",
    abrir.capas, abrir.cuadros, abrir.dibujos, abrir.mb, abrir.audio ? "sí" : "NO");
  linea("abrir (hasta verla)", abrir.ms, PRESUPUESTO.abrir, " ms");
  console.log("          (dzSceneOpen %d ms · bloqueo más largo %d ms)", abrir.msHastaListo, abrir.bloqueo);
  linea("guardar", guardar.ms, PRESUPUESTO.guardar, " ms");
  console.log("          (bloqueo más largo %d ms · %s MB · se vuelve a abrir igual: %s)", guardar.bloqueo, guardar.mb, guardar.igual ? "sí" : "NO");
  console.log("  —       memoria (heap JS)                      %d MB sin escena · %d MB con la escena · %d MB con la caché del play", sinEscena.heapMB, conEscena.heapMB, conCache.heapMB);
  console.log("  —       nodos que agrega abrirla               %d (tope 16000)", conEscena.nodos - sinEscena.nodos);
  linea("trazo: trabajo hasta que existe", trazo.trabajo, PRESUPUESTO.trazoTrabajo, " ms");
  linea("cuadro más largo arrastrando", trazo.cuadroMasLargo, PRESUPUESTO.cuadroMasLargo, " ms");
  console.log("          (fps medio arrastrando %s · %d muestras · soltar %s ms)", trazo.fpsMedio, trazo.muestras, trazo.soltar);
  const r = reproducir;
  console.log("  —       reproducir en frío                     %s fps reales (%d de %d cuadros, %d repintados)", r.fria.fpsReal, r.fria.avanzados, r.fria.esperados, r.fria.ticks);
  console.log("  —       pintar la caché                        %d ms · %d de %d cuadros", r.prepararMs, r.enCache, r.cuadros);
  console.log("  —       reproducir con la caché                %s fps reales (%d de %d cuadros, %d repintados)", r.caliente.fpsReal, r.caliente.avanzados, r.caliente.esperados, r.caliente.ticks);

  const mal = (m, d) => { throw Error("ESCENA PESADA: " + m + " :: " + JSON.stringify(d)); };
  if (!abrir.ok || abrir.capas !== 3 || abrir.cuadros !== 240 || abrir.dibujos !== 360 || !abrir.audio) mal("la escena no se abrió entera", abrir);
  if (!guardar.ok || !guardar.igual) mal("guardar y volver a abrir no da la misma escena", guardar);
  if (!trazo.aparecio || trazo.muestras < 20) mal("el trazo no se pudo medir", trazo);
  // TRABAJO (no depende de la máquina): abrir no arma lo que no se ve. Con las
  // 120 miniaturas de la tira armadas eran ~23 000 nodos más; hoy, ~11 000.
  const nodosAbrir = conEscena.nodos - sinEscena.nodos;
  if (nodosAbrir > 16000) mal("abrir la escena agrega demasiados nodos a la página (¿se arman miniaturas que no se ven?)", { nodosAbrir });
  // Con los cuadros pintados, mostrar uno es casi gratis: si la máquina repinta,
  // tiene que avanzar casi un cuadro por repintado hasta llegar a 24 fps.
  const piso = Math.min(r.caliente.esperados, Math.floor(r.caliente.ticks * 0.85)) * 0.9;
  if (r.caliente.avanzados < piso) mal("con la caché llena la reproducción saltea cuadros", r.caliente);
  const conMargen = (que, valor, presu) => { if (valor > presu * FACTOR) mal(que + " excede el criterio incluso con margen x" + FACTOR, { valor, criterio: presu }); };
  conMargen("abrir", abrir.ms, PRESUPUESTO.abrir);
  conMargen("guardar", guardar.ms, PRESUPUESTO.guardar);
  conMargen("el trabajo al iniciar un trazo", trazo.trabajo, PRESUPUESTO.trazoTrabajo);
  conMargen("el cuadro más largo arrastrando", trazo.cuadroMasLargo, PRESUPUESTO.cuadroMasLargo);
  const errPagina = await evaluar("(window.__errs||[]).slice(0,3)");
  if (errors.length || (errPagina && errPagina.length)) throw Error("ESCENA PESADA: excepciones: " + [...errors, ...(errPagina || [])].slice(0, 3).join(" | "));
  console.log("ESCENA PESADA OK");
  ws.close(); try { await fetch(endpoint + "/json/close/" + target.id); } catch (_) { /* best effort */ }
}
main().catch(error => { console.error(error.stack || error); process.exit(1); });
