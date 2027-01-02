/* ══════════════════════════════════════════════════════════════════════════
   TEXTURA DE PAPEL EN EL FONDO

   Pedido de Mauro (31-dic-2026): «quiero poder poner texturas de papel en el
   fondo». Archivo → Textura de papel: papel de dibujo, acuarela, lienzo, madera
   (kraft), envejecido, arroz, o una imagen propia.

   ES DE LA ESCENA, NO DEL DIBUJO. Se guarda una vez en el .low y se ve en todos
   los cuadros sin temblar. En la mesa va en un g.dz-onion: el guardado, el balde
   y la selección ya saben que eso no es dibujo. La exportación y la reproducción
   la ponen por su cuenta, en el mismo lugar.

   CÓMO ESTÁ HECHA. Un relieve que se repite sin costura, iluminado desde arriba a
   la izquierda, en un mosaico con transparencia: oscuro en la ladera en sombra y
   claro en la iluminada. Sin modos de fusión, así sale igual en cualquier lado y
   sobre cualquier color de fondo.

   Va DETRÁS del dibujo. Con «También sobre el dibujo» se repite encima, para que
   la pintura parezca hecha en ese papel.

   @module drawing/papel
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const drawing = LOW.drawing = LOW.drawing || {};
  const NS = "http://www.w3.org/2000/svg", LADO = 512;
  const D = () => (typeof DZ !== "undefined" ? DZ : null);
  const escena = () => D()?.doc?.scene || null;
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  /* capas: [celdas en el mosaico (x, y), octavas, peso]; relieve: contraste;
     tinte: color propio del papel; manchas: variación lenta de tono */
  const TIPOS = {
    dibujo:   { nombre: "Papel de dibujo", capas: [[128, 128, 2, 1], [24, 24, 2, .5]], relieve: 1 },
    acuarela: { nombre: "Acuarela, grano grueso", capas: [[44, 44, 2, 1], [90, 90, 1, .3]], relieve: 1.5 },
    lienzo:   { nombre: "Lienzo", tejido: 64, capas: [[90, 90, 2, .35]], relieve: 1.1 },
    kraft:    { nombre: "Papel madera (kraft)", capas: [[14, 160, 2, .8], [120, 120, 1, .5]], relieve: .8, tinte: "#c79a68", manchas: .1 },
    antiguo:  { nombre: "Papel envejecido", capas: [[110, 110, 2, 1]], relieve: .7, tinte: "#efe0bd", manchas: .22 },
    arroz:    { nombre: "Papel de arroz", capas: [[10, 70, 3, 1], [70, 10, 3, 1]], relieve: .8, tinte: "#faf6ea", manchas: .05 },
  };

  /** Ruido que se repite sin costura, entre 0 y 1. */
  function ruido(cx, cy, octavas, semilla) {
    const out = new Float32Array(LADO * LADO), suave = (t) => t * t * (3 - 2 * t);
    let sd = (semilla * 9301 + 49297) >>> 0, total = 0; const azar = () => ((sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let o = 0; o < octavas; o++) {
      const nx = Math.min(LADO, cx * 2 ** o), ny = Math.min(LADO, cy * 2 ** o), peso = 1 / 2 ** o, g = new Float32Array(nx * ny);
      for (let i = 0; i < g.length; i++) g[i] = azar();
      total += peso;
      for (let y = 0; y < LADO; y++) {
        const fy = y / LADO * ny, y0 = Math.floor(fy), ty = suave(fy - y0), f0 = y0 * nx, f1 = ((y0 + 1) % ny) * nx;
        for (let x = 0; x < LADO; x++) {
          const fx = x / LADO * nx, x0 = Math.floor(fx), tx = suave(fx - x0), x1 = (x0 + 1) % nx;
          const a = g[f0 + x0] + (g[f0 + x1] - g[f0 + x0]) * tx, b = g[f1 + x0] + (g[f1 + x1] - g[f1 + x0]) * tx;
          out[y * LADO + x] += peso * (a + (b - a) * ty);
        }
      }
    }
    for (let i = 0; i < out.length; i++) out[i] /= total;
    return out;
  }

  const hechos = new Map();
  /** El mosaico de un papel como imagen (data URI), en caché. */
  function mosaico(tipo) {
    if (hechos.has(tipo)) return hechos.get(tipo);
    const t = TIPOS[tipo]; if (!t) return null;
    const h = new Float32Array(LADO * LADO);
    t.capas.forEach(([cx, cy, oct, peso], n) => { const r = ruido(cx, cy, oct, n + 3); for (let i = 0; i < h.length; i++) h[i] += r[i] * peso; });
    if (t.tejido) for (let y = 0; y < LADO; y++) for (let x = 0; x < LADO; x++) {
      const u = x / LADO * t.tejido, v = y / LADO * t.tejido, arriba = (Math.floor(u) + Math.floor(v)) % 2;   // un hilo pasa por arriba y el otro por abajo
      h[y * LADO + x] += .55 * (arriba ? Math.sin((u % 1) * Math.PI) : Math.sin((v % 1) * Math.PI));
    }
    const luz = new Float32Array(h.length); let suma = 0;
    for (let y = 0; y < LADO; y++) for (let x = 0; x < LADO; x++) {
      const i = y * LADO + x, izq = h[y * LADO + (x + LADO - 1) % LADO], der = h[y * LADO + (x + 1) % LADO], sup = h[((y + LADO - 1) % LADO) * LADO + x], inf = h[((y + 1) % LADO) * LADO + x];
      luz[i] = (der - izq) + (inf - sup); suma += luz[i] * luz[i];
    }
    const sd = Math.sqrt(suma / luz.length) || 1, lento = t.manchas ? ruido(3, 3, 3, 21) : null;
    const c = document.createElement("canvas"); c.width = c.height = LADO;
    const x = c.getContext("2d"), img = x.createImageData(LADO, LADO);
    for (let i = 0; i < luz.length; i++) {
      const v = Math.max(-3, Math.min(3, luz[i] / sd)) * .085 * t.relieve + (lento ? (lento[i] - .5) * t.manchas * 2 : 0);
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v > 0 ? 255 : 0;
      if (v <= 0 && t.tinte) { img.data[i * 4] = 60; img.data[i * 4 + 1] = 36; }     // en un papel con color la sombra es cálida, no gris
      img.data[i * 4 + 3] = Math.round(255 * Math.min(.6, Math.abs(v) * (v > 0 ? 1.1 : 1)));
    }
    x.putImageData(img, 0, 0);
    let datos = c.toDataURL("image/webp", .85);
    if (!/^data:image\/webp/.test(datos)) datos = c.toDataURL("image/png");
    hechos.set(tipo, datos);
    return datos;
  }

  let contador = 0;
  /** El <defs> y el <rect> de la textura, para la mesa y para exportar.
   *  `encima`: la pasada sobre el dibujo, sin el color del papel. */
  function marca(p, caja, encima) {
    const propia = p.tipo === "propia", href = propia ? p.imagen : mosaico(p.tipo); if (!href) return "";
    const id = "dz_papel_" + (++contador).toString(36), lado = LADO * p.escala, alto = propia ? lado * (p.alto || 1) : lado;
    const r = `x="${caja.x}" y="${caja.y}" width="${caja.width}" height="${caja.height}"`, tinte = !propia && TIPOS[p.tipo].tinte;
    return `<defs><pattern id="${id}" patternUnits="userSpaceOnUse" x="${caja.x}" y="${caja.y}" width="${lado}" height="${alto}">` +
      `<image href="${esc(href)}" width="${lado}" height="${alto}" preserveAspectRatio="none"/></pattern></defs>` +
      (tinte && !encima ? `<rect ${r} fill="${tinte}"/>` : "") +
      `<rect ${r} fill="url(#${id})" opacity="${encima ? p.fuerza * .7 : p.fuerza}"${encima && propia ? ' style="mix-blend-mode:multiply"' : ""}/>`;
  }

  // ── la mesa ──
  let puesto = "";
  function poner() {
    const svg = document.querySelector("#dzCanvas > svg"); if (!svg) return;
    const p = escena()?.papel, vb = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    const hay = [...svg.querySelectorAll(":scope > g.dz-papel")];
    if (!p || vb.length !== 4) { hay.forEach((n) => n.remove()); return; }
    const clave = [p.tipo, p.fuerza, p.escala, p.sobre, vb.join(), (p.imagen || "").length].join("|");
    let [abajo, arriba] = [hay.find((n) => !n.classList.contains("dz-papel-sobre")), hay.find((n) => n.classList.contains("dz-papel-sobre"))];
    if (clave !== puesto || !abajo || !!arriba !== p.sobre) {
      hay.forEach((n) => n.remove()); puesto = clave;
      const hacer = (encima) => { const g = document.createElementNS(NS, "g"); g.setAttribute("class", "dz-onion dz-papel" + (encima ? " dz-papel-sobre" : "")); g.setAttribute("pointer-events", "none");
        g.innerHTML = marca(p, { x: vb[0], y: vb[1], width: vb[2], height: vb[3] }, encima); return g; };
      abajo = hacer(false); arriba = p.sobre ? hacer(true) : null;
    }
    // justo arriba de la hoja y debajo de todo lo demás
    const hoja = [...svg.children].find((n) => typeof global.dzIsCanvasBackground === "function" && global.dzIsCanvasBackground(n));
    const lugar = hoja ? hoja.nextSibling : svg.firstChild;
    if (lugar !== abajo) svg.insertBefore(abajo, lugar);
    if (arriba) {
      const arte = [...svg.children].filter((n) => n.matches("g[data-low-art], g.dz-capa") || (!n.matches(".dz-onion, .dz-penui, defs, style") && n !== hoja)).pop();
      if (arte && arte.nextSibling !== arriba) arte.after(arriba);
    }
  }

  // ── la exportación, la vista previa y la reproducción ──
  function enSvg(texto) {
    const p = escena()?.papel; if (!p || !texto) return texto;
    const vb = (/viewBox="([^"]+)"/.exec(texto) || [])[1]; if (!vb) return texto;
    const [x, y, width, height] = vb.trim().split(/[\s,]+/).map(Number), caja = { x, y, width, height };
    const hoja = /<rect\b[^>]*\bdata-low-page\b[^>]*?(?:\/>|>\s*<\/rect>)/.exec(texto) || /^<svg\b[^>]*>(?:<style\b[\s\S]*?<\/style>)?<rect\b[^>]*?(?:\/>|>\s*<\/rect>)/.exec(texto);
    const corte = hoja ? hoja.index + hoja[0].length : /<svg\b[^>]*>/.exec(texto)[0].length;
    let r = texto.slice(0, corte) + marca(p, caja, false) + texto.slice(corte);
    if (p.sobre) r = r.replace(/<\/svg>\s*$/, marca(p, caja, true) + "</svg>");
    return r;
  }

  // ── cambiarlo, con su paso en Deshacer ──
  function aplicar(papel) {
    const sc = escena(); if (!sc) return false;
    sc.papel = LOW.animation.papelData ? LOW.animation.papelData(papel) : papel;
    sc.touch?.(); poner();
    return true;
  }
  function registrar(antes, despues) {
    const d = D(); if (!d || JSON.stringify(antes) === JSON.stringify(despues)) return;
    if (!d.history && LOW.core?.HistoryManager) d.history = new LOW.core.HistoryManager({ limit: 180 });
    const sc = escena();
    d.history?.push({ label: "Textura de papel", domain: "document", before: antes, after: despues,
      apply: (_dir, v) => { sc.papel = v ? { ...v } : null; sc.touch?.(); poner(); } });
    global.dzMarkDirty?.();
  }

  /** Una imagen propia, achicada a 1024 px: viaja adentro del .low. */
  async function leerImagen(archivo) {
    const url = URL.createObjectURL(archivo);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const k = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      return { imagen: c.toDataURL("image/webp", .85), alto: c.height / c.width };
    } finally { URL.revokeObjectURL(url); }
  }

  function modal() {
    const sc = escena(); if (!sc || typeof global.openModal !== "function") return;
    const antes = sc.papel ? { ...sc.papel } : null; let p = antes ? { ...antes } : null;
    const muestras = [["", "Sin textura"], ...Object.entries(TIPOS).map(([k, v]) => [k, v.nombre]), ["propia", "Imagen propia…"]];
    global.openModal(`<h2>Textura de papel</h2>
      <div class="sub">Va detrás del dibujo, en todos los cuadros, y sale en la exportación. El kraft, el envejecido y el de arroz traen su color; en los otros se ve el fondo del archivo.</div>
      <div class="dz-papeles" role="radiogroup" aria-label="Papel">${muestras.map(([k, n]) => `<button type="button" role="radio" data-papel="${k}"><i></i><span>${n}</span></button>`).join("")}</div>
      <input type="file" id="papelImagen" accept="image/*" hidden>
      <div class="dz-style-row"><label class="dz-hint" for="papelFuerza">Fuerza</label><input type="range" id="papelFuerza" min="5" max="100" step="1" style="flex:1"></div>
      <div class="dz-style-row"><label class="dz-hint" for="papelEscala">Tamaño del grano</label><input type="range" id="papelEscala" min="30" max="400" step="5" style="flex:1"></div>
      <div class="dz-style-row"><label class="dz-hint" style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="papelSobre"> También sobre el dibujo, como si estuviera pintado en ese papel</label></div>
      <div class="m-actions"><button class="ghost" id="mCancel">Cancelar</button><button class="primary" id="papelListo">Listo</button></div>`);
    const $ = (s) => document.querySelector(s), botones = [...document.querySelectorAll("[data-papel]")], archivo = $("#papelImagen");
    for (const b of botones) if (TIPOS[b.dataset.papel]) { const t = TIPOS[b.dataset.papel]; b.firstChild.style.background = `url("${mosaico(b.dataset.papel)}") 0 0/256px, ${t.tinte || "#fff"}`; }
    const mostrar = () => {
      for (const b of botones) b.setAttribute("aria-checked", String((p ? p.tipo : "") === b.dataset.papel));
      const f = $("#papelFuerza"), e = $("#papelEscala"), s = $("#papelSobre");
      f.value = Math.round((p ? p.fuerza : .7) * 100); e.value = Math.round((p ? p.escala : 1) * 100); s.checked = !!(p && p.sobre);
      f.disabled = e.disabled = s.disabled = !p;
    };
    const cambiar = (n) => { p = n; aplicar(p); mostrar(); };
    for (const b of botones) b.onclick = () => {
      const k = b.dataset.papel;
      if (k === "propia") return archivo.click();
      cambiar(k ? { tipo: k, fuerza: p ? p.fuerza : .7, escala: p ? p.escala : 1, sobre: !!(p && p.sobre) } : null);
    };
    archivo.onchange = async () => { const a = archivo.files[0]; if (!a) return;
      try { cambiar({ fuerza: 1, escala: 1, sobre: false, tipo: "propia", ...(await leerImagen(a)) }); } catch (_) { global.dzSetStatus?.("No pude abrir esa imagen"); } };
    $("#papelFuerza").oninput = (e) => cambiar({ ...p, fuerza: +e.target.value / 100 });
    $("#papelEscala").oninput = (e) => cambiar({ ...p, escala: +e.target.value / 100 });
    $("#papelSobre").onchange = (e) => cambiar({ ...p, sobre: e.target.checked });
    // cerrar de cualquier modo que no sea «Listo» deja el papel como estaba
    let listo = false; const cierre = $("#papelListo").closest(".m-actions");
    const mirar = new MutationObserver(() => { if (cierre.isConnected && cierre.offsetParent) return; mirar.disconnect(); if (escena() !== sc) return; if (listo) registrar(antes, sc.papel ? { ...sc.papel } : null); else aplicar(antes); });
    mirar.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden", "open"] });
    $("#mCancel").onclick = () => global.closeModal();
    $("#papelListo").onclick = () => { listo = true; global.closeModal(); };
    mostrar();
  }

  drawing.papel = { TIPOS, mosaico, poner, enSvg, aplicar, registrar, modal, leerImagen };
  global.dzPapelModal = modal;

  function enganchar() {
    const envolver = (nombre, hacer) => { const f = global[nombre]; if (typeof f === "function") global[nombre] = Object.assign(hacer(f), f); };
    const despues = (f) => function () { const r = f.apply(this, arguments); try { poner(); } catch (_) { /* el papel no puede tumbar la mesa */ } return r; };
    envolver("dzOnionRender", despues); envolver("dzCanvasSet", despues); envolver("dzCapasEnMesa", despues); envolver("dzNormalizeSvgDocument", despues);
    for (const n of ["dzCuadroSvgTexto", "dzExportCuadroEnBlanco"]) envolver(n, (f) => function () { return enSvg(f.apply(this, arguments)); });
    envolver("dzMenuAction", (f) => function (act) { return act === "papel" ? modal() : f.apply(this, arguments); });
    poner();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", enganchar, { once: true }); else enganchar();
})(window);
