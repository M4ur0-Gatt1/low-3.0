/* ══════════════════════════════════════════════════════════════════════════
   ABRIR UNA IMAGEN (PNG, JPG…) COMO DOCUMENTO

   Pedido de Mauro (dic-2026): «quiero que LOW también abra imágenes png, jpg».
   Hasta acá una imagen sólo se podía IMPORTAR a un documento ya abierto, al
   50 % para calcar; Archivo → Abrir y «Abrir con → LOW» no la aceptaban.

   Se abre en su propia solapa: una hoja del tamaño real de la imagen, con la
   imagen entera y opaca en una capa con su nombre. El archivo original NO se
   toca: Ctrl+S pregunta dónde guardar el .low.

   La solapa se identifica con «imagen:<ruta>.low». Termina en .low para que
   app.js la trate como escena al cambiar de solapa, y no es una ruta de disco:
   por eso `doc.path` queda en null, también al rescatarla.

   @module animation/abrir-imagen
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = (global.LOW = global.LOW || {});
  const EXT = /\.(png|jpe?g|jfif|webp|gif|bmp|avif|tiff?|ico|tga)$/i;
  const es = (ruta) => typeof ruta === "string" && EXT.test(ruta);
  const claveDe = (ruta) => "imagen:" + ruta + ".low";
  const esClave = (ruta) => /^imagen:/.test(ruta || "");
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const anotar = (t) => { try { api.log_js?.(t); } catch (e) { /* sin puente */ } };

  async function medir(src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw Error("sin tamaño");
    return [img.naturalWidth, img.naturalHeight];
  }

  /** El documento de una imagen: hoja de su tamaño, imagen en la capa 1. */
  function armar(r, w, h) {
    const doc = new LOW.animation.LowDoc();
    doc.scene.setSize(Math.max(16, w), Math.max(16, h));   // con menos de 16 el modelo ignora la medida y deja 1920 × 1080
    const W = doc.scene.width, H = doc.scene.height;       // y de arriba acota a 16384
    const k = Math.min(1, W / w, H / h), iw = +(w * k).toFixed(2), ih = +(h * k).toFixed(2);
    const nombre = String(r.name || "imagen"), sinExt = nombre.replace(EXT, "") || nombre;
    doc.scene.name = sinExt;
    const capa = doc.scene.layers[0], nivel = doc.scene.level(capa.levelId);
    capa.name = sinExt;
    nivel.addDrawing(1, `<rect data-low-page="1" x="0" y="0" width="${W}" height="${H}" fill="#ffffff"></rect>` +
      `<g data-low-art="colour" aria-label="Color"></g><g data-low-art="line" aria-label="Línea">` +
      `<image data-low-importada="${esc(nombre)}" href="${r.data}" x="${+((W - iw) / 2).toFixed(2)}" y="${+((H - ih) / 2).toFixed(2)}" ` +
      `width="${iw}" height="${ih}" preserveAspectRatio="xMidYMid meet"></image></g>`);
    doc.scene.expose(capa.id, 1, 1);
    doc.frame = 1; doc.dirty = false;
    return doc;
  }

  /** Lo pone en su solapa. Todo sincrónico: dos aperturas no se cruzan. */
  function mostrar(doc, clave, nombre) {
    if (!document.querySelector("#dzWorkspaces")?.children.length) dzWsInit();
    dzDocumentTabPrepareNew();
    doc.path = null;
    // la hoja del lienzo es siempre la misma: sin esto hereda el origen del SVG anterior y la imagen queda afuera
    document.querySelector("#dzCanvas > svg:not([id])")?.setAttribute("viewBox", `0 0 ${doc.scene.width} ${doc.scene.height}`);
    dzDocUse(doc);
    document.querySelector("#designView").hidden = false;
    document.querySelector("#dzTitle").textContent = nombre;
    dzDocumentTabRegister(clave, nombre);
    dzBuildLayers();
    requestAnimationFrame(() => dzFitView());
    // como dzSceneOpen: si el espacio activo pide la línea de tiempo, se vuelve a armar
    const W = LOW.workspace?.workspaces, ws = W?.get?.(W.activeId);
    if (!DZ.anim && ws?.panels?.some((p) => p.id === "timeline" && !p.hidden)) W.activate(ws.id, global.dzWsAplicar);
    despejar();
  }

  /* Los editores que tapan el estudio se corren, o la imagen se abriría abajo.
     Los de texto y planillas guardan solos su borrador al cerrarse. El PDF no
     se cierra (perdería sus pestañas): se aparta y queda un botón para volver. */
  function despejar() {
    for (const n of ["editorDocumento", "editorGuion", "editorPlanilla"]) { try { LOW[n]?.cerrar?.(); } catch (e) { /* sigue */ } }
    const raiz = LOW.pdf?.editor?.estado?.raiz, n = LOW.pdf?.editor?.pestanas?.lista?.length || 0;
    if (!raiz || raiz.hidden) return;
    document.activeElement?.blur?.();
    LOW.pdf.imprimir?.cancelar?.();
    raiz.hidden = true;
    let b = document.getElementById("volverPdf");
    if (!b) {
      b = document.createElement("button"); b.id = "volverPdf"; b.type = "button";
      b.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:110px;z-index:880;padding:8px 14px;border-radius:8px;border:1px solid #e0a43a;background:#20201e;color:#e8e6e1;font:13px system-ui,'Segoe UI',sans-serif;cursor:pointer";
      b.onclick = () => { raiz.hidden = false; };
      document.body.appendChild(b);
      // se va solo cuando el editor PDF vuelve a la pantalla, por donde sea
      new MutationObserver(() => { if (!raiz.hidden) b.hidden = true; }).observe(raiz, { attributes: true, attributeFilter: ["hidden"] });
    }
    b.textContent = n > 1 ? `Volver a los PDF (${n})` : "Volver al PDF";
    b.hidden = false;
  }

  async function abrirAhora(ruta) {
    const clave = claveDe(ruta), ya = dzDocumentTabFind(clave);
    despejar();   // antes de preguntar o avisar nada: el editor PDF taparía el diálogo
    if (ya) { await dzDocumentTabActivate(ya.id); document.querySelector("#designView").hidden = false; anotar("imagen: ya estaba abierta " + ruta); return true; }
    if (typeof api.imagen_abrir !== "function") throw Error("reiniciá LOW para terminar de actualizarlo");
    const r = await api.imagen_abrir(ruta);
    if (!r || r.error || !r.data) throw Error((r && r.error) || "no se pudo leer");
    let w, h;
    try { [w, h] = await medir(r.data); } catch (e) { throw Error((r.name || "el archivo") + " está dañado o no es una imagen"); }
    let doc = armar(r, w, h), rescatado = false;
    if (typeof global.dzEscenaConRescate === "function") {
      const x = await global.dzEscenaConRescate({ path: clave, name: r.name, content: JSON.stringify(doc.toJSON()) });
      if (x && x.rescatado) { doc = LOW.animation.LowDoc.fromJSON(x.content); rescatado = true; }
    }
    mostrar(doc, clave, r.name);
    dzSetStatus(`Imagen abierta: ${r.name} · ${w} × ${h} · el original no se toca, Ctrl+S guarda un .low`);
    if (rescatado) global.dzEscenaRescatadaMarcar?.(doc);
    anotar(`imagen: abierta ${ruta} · ${w}x${h}`);
    return true;
  }

  // De a una: si llegan varias juntas, cada una espera a la anterior.
  let cola = Promise.resolve();
  function abrir(ruta) {
    const p = cola.then(() => abrirAhora(ruta)).catch((e) => {
      const motivo = (e && e.message) || String(e);
      anotar(`imagen: no se abrió ${ruta} (${motivo})`);
      global.dzNotice?.("No pude abrir la imagen: " + motivo);
      return false;
    });
    cola = p; return p;
  }

  /** Archivo → Abrir, «Abrir con → LOW» y el rescate de la pantalla inicial.
   *  Devuelve la promesa: quien abre varios archivos espera a que éste termine. */
  function abrirSiEsImagen(r) {
    if (!r || r.error) return false;
    if (esClave(r.path)) {              // trabajo sin guardar sobre una imagen
      const doc = LOW.animation.LowDoc.fromJSON(r.content);
      mostrar(doc, r.path, String(r.path).split(/[\\/]/).pop().replace(/\.low$/i, ""));
      global.dzEscenaRescatadaMarcar?.(doc);
      return true;
    }
    if (!r.imagen && !es(r.path)) return false;
    return abrir(r.path);
  }
  function enganchar() {
    const pdf = (LOW.pdf = LOW.pdf || {}), antes = pdf.abrirSiEsPdf;
    if (antes && antes.__imagen) return;
    pdf.abrirSiEsPdf = Object.assign((r) => abrirSiEsImagen(r) || (typeof antes === "function" ? antes(r) : false), antes || {}, { __imagen: true });
  }
  enganchar(); document.addEventListener("DOMContentLoaded", enganchar);
  LOW.imagen = { es, abrir, armar };
})(typeof window !== "undefined" ? window : globalThis);
