/* UNIR, RESTAR, INTERSECAR Y EXCLUIR FORMAS, COMO EN ILLUSTRATOR.
   CDP :9223 + mock :8791.

   POR QUE EXISTE ESTE RECORRIDO. Mauro pidió que LOW sirva para diseñar «como
   en Illustrator», y no había ninguna operación entre formas: una media luna o
   un anillo se dibujaban punto por punto. ui/vector/operaciones-formas.js las
   agrega con Paper.js. Esto comprueba, con la selección y el menú de verdad:

   1. QUE EL ÁREA SEA LA QUE TIENE QUE SER. Dos cuadrados de 200 que se pisan
      en un cuadrado de 100: unir = 70 000, restar = 30 000, intersecar =
      10 000, excluir = 60 000. Se mide pintando el resultado punto por punto
      (isPointInFill), no leyendo el «d».
   2. QUE EL COLOR SEA EL DE ILLUSTRATOR: el de adelante, salvo al restar, que
      sobrevive el de atrás.
   3. QUE UN CTRL+Z VUELVA A LAS DOS FORMAS, iguales que antes.
   4. QUE LAS CURVAS SIGAN SIENDO CURVAS: un círculo menos otro da arcos (C),
      no un polígono.
   5. QUE LAS TRANSFORMACIONES SE RESPETEN: una forma girada y movida dentro de
      un grupo se opera donde se VE, no donde dicen sus números sueltos.
   6. QUE LO QUE NO ES FORMA NO SE TOQUE: un texto en la selección se avisa y
      el dibujo queda igual; dos formas que no se tocan no se intersecan en
      «nada».
   7. QUE EL MENÚ, EL INSPECTOR Y LA BARRA LLEGUEN: Edición → «Unir formas»,
      el botón «Restar» del inspector y los botones de la barra de la Flecha,
      apagados con una forma y prendidos con dos (Shift+clic). */
const endpoint = process.argv[2] || "http://127.0.0.1:9223";
const pageUrl = process.argv[3] || "http://127.0.0.1:8791/ui/index.html?mock=1";

async function main() {
  const target = await (await fetch(endpoint + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0; const pending = new Map(), errores = [];
  ws.onmessage = event => { const m = JSON.parse(event.data);
    if (m.method === "Runtime.exceptionThrown") errores.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (!m.id || !pending.has(m.id)) return; const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result); };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); reject(Error("CDP sin respuesta: " + method)); }, 150000);
    pending.set(n, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
    ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (expr) => { const r = await send("Runtime.evaluate",
    { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value; };
  const w = ms => new Promise(r => setTimeout(r, ms));
  const mal = (m, d) => { throw Error("REGRESIÓN: " + m + " :: " + JSON.stringify(d)); };
  const clic = async (p, mods = 0) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y, buttons: 0, modifiers: mods });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", buttons: 1, clickCount: 1, modifiers: mods });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", buttons: 0, clickCount: 1, modifiers: mods });
    await w(350);
  };
  const enPantalla = (ux, uy) => ev(`(()=>{const s=new DOMPoint(${ux},${uy})
    .matrixTransform(document.querySelector('#dzCanvas > svg').getScreenCTM());
    return {x:Math.round(s.x), y:Math.round(s.y)};})()`);

  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: pageUrl });
  for (let i = 0; i < 90; i++) {
    const listo = await ev('document.readyState==="complete"&&typeof dzOperacionFormas==="function"&&!!api').catch(() => false);
    if (listo === true) break;
    await w(400);
  }
  await ev(`(async()=>{ try{localStorage.clear()}catch(e){}
    await openDesign("mock.svg"); if (typeof dzDocInit==="function") await dzDocInit();
    if (typeof closeL3d==="function") closeL3d(); await new Promise(r=>setTimeout(r,600)); })()`);

  const F = "LOW.vector.operacionesFormas";
  /* Pone las piezas de una prueba en el dibujo (y saca las anteriores). */
  const poner = (marcado) => ev(`(()=>{const svg=document.querySelector('#dzCanvas > svg');
    svg.querySelectorAll('[data-prueba-formas],[data-forma]').forEach(n=>n.remove());
    const g=document.createElementNS(svg.namespaceURI,'g'); g.innerHTML=${JSON.stringify(marcado)};
    const hechos=[...g.children]; for(const n of hechos){ n.setAttribute('data-prueba-formas','1'); dzArtAppend(svg,n); }
    dzDeselect(); dzDocCommit(); if (DZ.history) DZ.history.clear(); return hechos.length;})()`);
  /* El área pintada de un elemento, contando puntos de a 4 unidades en la hoja. */
  const area = (sel) => ev(`(()=>{const el=document.querySelector(${JSON.stringify(sel)}); if(!el) return null;
    const svg=document.querySelector('#dzCanvas > svg'); const m=svg.getCTM().inverse().multiply(el.getCTM()).inverse();
    let n=0; const p=svg.createSVGPoint();
    for(let x=0;x<=800;x+=4) for(let y=0;y<=800;y+=4){ p.x=x+2; p.y=y+2; const q=p.matrixTransform(m); if(el.isPointInFill(q)) n++; }
    return n*16;})()`);
  const resultado = () => ev(`(()=>{const r=[...document.querySelectorAll('#dzCanvas > svg [data-forma]')];
    return { n:r.length, prueba:document.querySelectorAll('#dzCanvas > svg [data-prueba-formas]').length,
      fill:r[0]&&r[0].getAttribute('fill'), d:r[0]&&r[0].getAttribute('d'), op:r[0]&&r[0].getAttribute('data-forma'),
      paso:DZ.history&&DZ.history.undoStack.at(-1)&&DZ.history.undoStack.at(-1).label };})()`);
  const aplicar = (op) => ev(`(async()=>{const els=[...document.querySelectorAll('#dzCanvas > svg [data-prueba-formas]')];
    const r=await ${F}.aplicar(${JSON.stringify(op)}, els); return {ok:r.ok, motivo:r.motivo||null};})()`);
  const cerca = (a, b, tol) => Math.abs(a - b) <= tol;

  // ── 1, 2 y 3. Dos cuadrados que se pisan: las cuatro operaciones
  const CUADRADOS = '<rect x="100" y="100" width="200" height="200" fill="#cc2200" data-fil="7"/>' +
    '<rect x="200" y="200" width="200" height="200" fill="#0044cc"/>';
  const esperado = { unir: [70000, "#0044cc"], restar: [30000, "#cc2200"], intersecar: [10000, "#0044cc"], excluir: [60000, "#0044cc"] };
  for (const [op, [areaEsperada, color]] of Object.entries(esperado)) {
    await poner(CUADRADOS);
    const antes = await ev(`document.querySelector('#dzCanvas > svg').innerHTML.length`);
    const r = await aplicar(op);
    if (!r.ok) mal(op + " con dos cuadrados que se pisan no funcionó", r);
    const res = await resultado();
    if (res.n !== 1 || res.prueba !== 0)
      mal(op + ": tiene que quedar UNA forma en lugar de las dos", res);
    const a = await area("#dzCanvas > svg [data-forma]");
    if (!cerca(a, areaEsperada, areaEsperada * 0.04))
      mal(op + ": el área no es la que tiene que ser", { esperada: areaEsperada, medida: a });
    if (res.fill !== color)
      mal(op + ": el color no es el que deja Illustrator (" + (op === "restar" ? "el de atrás" : "el de adelante") + ")", res);
    if (op === "restar" && !(await ev(`document.querySelector('#dzCanvas > svg [data-forma]').getAttribute('data-fil')`)))
      mal("restar perdió el estilo de la paleta (data-fil) de la forma que sobrevive", res);
    await ev("dzUndo()"); await w(400);
    const vuelta = await resultado();
    const despues = await ev(`document.querySelector('#dzCanvas > svg').innerHTML.length`);
    if (vuelta.n !== 0 || vuelta.prueba !== 2 || Math.abs(despues - antes) > 40)
      mal(op + ": un Ctrl+Z no vuelve a las dos formas como estaban", { vuelta, antes, despues });
  }

  // ── 4. Las curvas siguen siendo curvas: una media luna
  await poner('<circle cx="300" cy="300" r="150" fill="#e0a000"/><circle cx="380" cy="260" r="130" fill="#222"/>');
  let r = await aplicar("restar");
  if (!r.ok) mal("restar dos círculos no funcionó", r);
  let res = await resultado();
  const curvas = (res.d.match(/C/g) || []).length, rectas = (res.d.match(/L/g) || []).length;
  if (curvas < 3 || rectas > 2)
    mal("la media luna salió hecha de rectas: las curvas tienen que seguir siendo curvas para editarlas con los nodos",
      { curvas, rectas, d: res.d.slice(0, 160) });
  const lunaEsperada = Math.round(Math.PI * 150 * 150);
  const luna = await area("#dzCanvas > svg [data-forma]");
  if (!(luna > lunaEsperada * 0.15 && luna < lunaEsperada * 0.6))
    mal("la media luna no tiene un área razonable", { luna, circulo: lunaEsperada });

  // ── 5. Transformaciones: un cuadrado girado 45° dentro de un grupo movido
  await poner('<rect x="100" y="100" width="200" height="200" fill="#333"/>' +
    '<g transform="translate(200 200)"><rect x="-50" y="-50" width="100" height="100" fill="#f60" transform="rotate(45)"/></g>');
  r = await aplicar("restar");
  if (!r.ok) mal("restar una forma girada dentro de un grupo movido no funcionó", r);
  // el rombo (100×100 girado, área 10 000) centrado en (200,200) cae entero adentro
  const conAgujero = await area("#dzCanvas > svg [data-forma]");
  if (!cerca(conAgujero, 40000 - 10000, 1600))
    mal("la forma transformada se restó en otro lugar: hay que operar donde se VE", { medida: conAgujero, esperada: 30000 });
  const centroVacio = await ev(`(()=>{const el=document.querySelector('#dzCanvas > svg [data-forma]');
    const p=document.querySelector('#dzCanvas > svg').createSVGPoint(); p.x=200; p.y=200; return !el.isPointInFill(p);})()`);
  if (!centroVacio) mal("el centro del rombo restado sigue pintado", {});

  // ── 6a. Un texto en la selección: se avisa y no se toca nada
  await poner('<rect x="100" y="100" width="200" height="200" fill="#333"/><text x="150" y="150" font-size="40">Hola</text>');
  const conTexto = await ev(`document.querySelector('#dzCanvas > svg').innerHTML`);
  r = await aplicar("unir");
  if (r.ok || !/texto/.test(r.motivo || "")) mal("unir con un texto en la selección tiene que avisar y no hacer nada", r);
  if (await ev(`document.querySelector('#dzCanvas > svg').innerHTML`) !== conTexto)
    mal("con un texto en la selección el dibujo cambió igual", {});
  // ── 6b. Dos formas que no se tocan no se intersecan en «nada»
  await poner('<rect x="100" y="100" width="50" height="50" fill="#333"/><rect x="400" y="400" width="50" height="50" fill="#333"/>');
  r = await aplicar("intersecar");
  if (r.ok || !/no se superponen/.test(r.motivo || "")) mal("intersecar dos formas separadas tiene que avisar y dejarlas", r);
  if ((await resultado()).prueba !== 2) mal("intersecar dos formas separadas borró algo", {});

  // ── 7. Con la selección de verdad: clic, Shift+clic, menú e inspector
  await poner(CUADRADOS);
  await ev('dzSetTool("select")'); await w(250);
  await clic(await enPantalla(130, 130));
  await clic(await enPantalla(380, 380), 8);   // 8 = Shift
  const multi = await ev(`(DZ.multi||[]).length`);
  if (multi !== 2) mal("clic y Shift+clic no dejaron las dos formas elegidas", { multi });
  const botones = await ev(`[...document.querySelectorAll('#dzProps [data-forma-op]')].map(b=>b.dataset.formaOp).join(',')`);
  if (botones !== "unir,restar,intersecar,excluir")
    mal("con dos formas elegidas el inspector no muestra Unir, Restar, Intersecar y Excluir", { botones });
  // los menús de LOW responden al mousedown (como los de escritorio), no al click
  await ev(`document.querySelector('[data-act="formas-unir"]').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}))`); await w(900);
  res = await resultado();
  if (res.n !== 1 || res.op !== "unir" || res.paso !== "Unir formas")
    mal("Edición → «Unir formas» no unió lo elegido en un solo paso de historial", res);
  const elegido = await ev(`!!DZ.sel && DZ.sel.getAttribute('data-forma')`);
  if (elegido !== "unir") mal("después de unir, la forma nueva tiene que quedar elegida", { elegido });
  await ev("dzUndo()"); await w(400);
  await ev('dzDeselect()');
  await clic(await enPantalla(130, 130));
  await clic(await enPantalla(380, 380), 8);
  await ev(`document.querySelector('#dzProps [data-forma-op="restar"]').click()`); await w(900);
  res = await resultado();
  if (res.n !== 1 || res.op !== "restar") mal("el botón «Restar» del inspector no restó", res);
  // la barra de la Flecha: apagada con una forma, prendida con dos, y anda
  await ev("dzUndo()"); await w(400);
  await ev('dzDeselect()'); await ev('dzSetTool("select")'); await w(250);
  await clic(await enPantalla(130, 130));
  const conUna = await ev(`[...document.querySelectorAll('#dzToolOpts .sel-formas button')].map(b=>b.disabled)`);
  if (!conUna || conUna.length !== 4 || conUna.some(d => !d))
    mal("con una sola forma elegida, los botones de Formas de la barra tienen que estar y verse apagados", { conUna });
  await clic(await enPantalla(380, 380), 8);
  const conDos = await ev(`[...document.querySelectorAll('#dzToolOpts .sel-formas button')].map(b=>b.disabled)`);
  if (conDos.some(d => d)) mal("con dos formas elegidas, los botones de Formas de la barra siguen apagados", { conDos });
  const boton = await ev(`(()=>{const r=document.querySelector('#dzToolOpts [data-forma-op="excluir"]').getBoundingClientRect();
    return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2), visible:r.width>0&&r.right<=innerWidth};})()`);
  if (!boton.visible) mal("el botón Excluir de la barra no entra en la pantalla", boton);
  await clic(boton); await w(700);
  res = await resultado();
  if (res.n !== 1 || res.op !== "excluir") mal("el botón Excluir de la barra no excluyó", res);

  // ── 8. Un trazo de pincel de puntos (un grupo de 300 círculos) entra entero
  const dabs = Array.from({ length: 300 }, (_, i) => {
    const t = i / 299, x = 120 + t * 560, y = 400 + Math.sin(t * 6.28) * 120;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="14"/>`;
  }).join("");
  await poner(`<g fill="#2a6" data-dab-count="300">${dabs}</g><rect x="300" y="300" width="200" height="200" fill="#c22"/>`);
  const t0 = Date.now();
  r = await aplicar("unir");
  const ms = Date.now() - t0;
  if (!r.ok) mal("unir un trazo de pincel de puntos con un rectángulo no funcionó", r);
  if (ms > 8000) mal("unir 300 puntos de pincel tardó demasiado", { ms });
  res = await resultado();
  if (res.n !== 1 || res.prueba !== 0) mal("el pincel de puntos no quedó unido en una sola forma", res);

  if (errores.length) mal("hubo errores en la página", errores.slice(0, 4));
  console.log("OPERACIONES DE FORMAS OK: unir, restar, intersecar y excluir con el área exacta y el color de Illustrator; " +
    "un Ctrl+Z vuelve a las dos; las curvas siguen curvas; respeta transformaciones; no toca textos ni inventa intersecciones; " +
    "llegan desde el menú y el inspector; 300 puntos de pincel en " + ms + " ms");
  ws.close();
  await fetch(endpoint + "/json/close/" + target.id).catch(() => {});
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
