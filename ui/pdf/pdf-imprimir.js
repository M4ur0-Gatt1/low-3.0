/* ══════════════════════════════════════════════════════════════════════════
   IMPRIMIR CON LO DE LA ÚLTIMA VEZ

   Pedido de Mauro (15-dic-2026): «no guarda la configuración, tengo que
   reconfigurar todas las veces». El diálogo de Windows (ShowPrintUI) arranca
   siempre de cero y LOW no puede leer lo que se eligió ahí.

   Ahora Imprimir (Ctrl+P) abre ESTE panel con lo de la última vez: impresora,
   papel, orientación, copias, color, doble faz y páginas. Enter imprime directo
   (WebView2 PrintAsync, en main.py), sin otro diálogo. Lo guarda el puente en
   la configuración de LOW, no el navegador: sobrevive a todo.

   Lo que es del driver y WebView2 no maneja (bandeja, grapado, impresión
   retenida con PIN de la Ricoh) va en «Preferencias de la impresora…»: abre
   las preferencias del driver y Windows las deja guardadas para esa impresora.
   «Diálogo de Windows…» sigue a mano para un trabajo fuera de lo común.

   «Guardar como PDF» (19-dic-2026, «quiero que LOW permita imprimir en PDF»)
   va primero en la lista de impresoras: guarda en un archivo lo mismo que
   saldría impreso (papel, orientación, páginas) con PrintToPdfAsync. No
   depende de «Microsoft Print to PDF», que no está en todas las compus.

   @module pdf/imprimir
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  // pulgadas (ancho × alto en vertical)
  const PAPELES = { A4: [8.27, 11.69], A3: [11.69, 16.54], A2: [16.54, 23.39], Carta: [8.5, 11], Oficio: [8.5, 14] };
  const PDF = ":pdf";   // el destino «Guardar como PDF» (main.py IMP_PDF)
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

  /** Nombre del papel de una hoja en puntos (A3, A4…) o sus medidas en mm. */
  function nombrePapel(wPt, hPt) {
    const a = Math.min(wPt, hPt) / 72, b = Math.max(wPt, hPt) / 72;
    for (const [n, [x, y]] of Object.entries(PAPELES)) if (Math.abs(a - x) < 0.08 && Math.abs(b - y) < 0.08) return n;
    return Math.round(Math.min(wPt, hPt) * 25.4 / 72) + " × " + Math.round(Math.max(wPt, hPt) * 25.4 / 72) + " mm";
  }

  /** "1-3, 5" → válido para n páginas, o null. */
  function rangoValido(txt, n) {
    const partes = String(txt || "").split(",").map((p) => p.trim()).filter(Boolean);
    if (!partes.length) return null;
    for (const p of partes) {
      const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(p);
      if (!m) return null;
      const a = +m[1], b = m[2] ? +m[2] : a;
      if (a < 1 || b < a || b > n) return null;
    }
    return partes.map((p) => p.replace(/\s+/g, "")).join(",");
  }

  let abierto = null;
  let cancelar = () => {};   // cierra el panel abierto sin imprimir
  /**
   * Abre el panel. `doc`: {n, actual, w, h} (páginas, la actual desde 0, tamaño
   * de la primera en puntos; `nombre`, para el PDF). Resuelve con las opciones para api.pdf_imprimir,
   * con {sistema:true} para el diálogo de Windows, o null si se cancela.
   */
  async function pedir(doc) {
    if (abierto) return null;
    let info = { lista: [], predeterminada: "", guardada: {} };
    try { info = (await api.impresoras()) || info; } catch (e) { /* sin puente: queda vacío */ }
    const g = info.guardada || {};
    const lista = info.lista || [];
    const imp = g.impresora === PDF || lista.includes(g.impresora) ? g.impresora : (info.predeterminada || lista[0] || "");
    const papelPdf = nombrePapel(doc.w, doc.h);
    const raiz = document.getElementById("pdfView") || document.body;
    const fondo = document.createElement("div");
    fondo.className = "pdfimp-fondo";
    fondo.innerHTML = `<form class="pdfimp" autocomplete="off">
      <h3>Imprimir</h3>
      <label>Impresora<span class="pdfimp-fila"><select name="impresora"><option value="${PDF}"${imp === PDF ? " selected" : ""}>Guardar como PDF</option>${lista.map((p) => `<option${p === imp ? " selected" : ""}>${esc(p)}</option>`).join("")}</select>
        <button type="button" data-imp="pref" title="Bandeja, grapado, impresión retenida con PIN…: las opciones del driver. Windows las deja guardadas para esta impresora.">Preferencias de la impresora…</button></span></label>
      <div class="pdfimp-grilla">
        <label>Papel<select name="papel"><option value="auto">Como el PDF (${esc(papelPdf)})</option>${Object.keys(PAPELES).map((p) => `<option${g.papel === p ? " selected" : ""}>${p}</option>`).join("")}</select></label>
        <label>Orientación<select name="orientacion"><option value="auto">Como el PDF</option><option value="vertical"${g.orientacion === "vertical" ? " selected" : ""}>Vertical</option><option value="horizontal"${g.orientacion === "horizontal" ? " selected" : ""}>Horizontal</option></select></label>
        <label>Copias<input name="copias" type="number" min="1" max="999" value="${Math.max(1, Math.min(999, +g.copias || 1))}"></label>
        <label>Color<select name="color"><option value="color">Color</option><option value="bn"${g.color === "bn" ? " selected" : ""}>Blanco y negro</option></select></label>
        <label>Doble faz<select name="duplex"><option value="no">No (una cara)</option><option value="largo"${g.duplex === "largo" ? " selected" : ""}>Sí, borde largo</option><option value="corto"${g.duplex === "corto" ? " selected" : ""}>Sí, borde corto</option></select></label>
        <label>Páginas<span class="pdfimp-fila"><select name="paginas"><option value="todas">Todas (${doc.n})</option><option value="actual">Ésta (${doc.actual + 1})</option><option value="rango">Rango</option></select>
          <input name="rango" placeholder="1-3, 5" hidden></span></label>
      </div>
      <p class="pdfimp-nota">LOW recuerda estas opciones para la próxima.</p>
      <p class="pdfimp-error" hidden></p>
      <div class="pdfimp-botones">
        <button type="button" data-imp="sistema" class="pdfimp-link" title="El diálogo de Windows, para un trabajo fuera de lo común. Lo que elijas ahí no se recuerda.">Diálogo de Windows…</button>
        <span></span>
        <button type="button" data-imp="cancelar">Cancelar</button>
        <button type="submit" class="primario">Imprimir</button>
      </div></form>`;
    if (g.papel === "auto" || !g.papel) fondo.querySelector('[name="papel"]').value = "auto";
    raiz.appendChild(fondo);
    const f = fondo.querySelector("form");
    const campo = (n) => f.elements[n];
    const rango = campo("rango");
    campo("paginas").addEventListener("change", () => { rango.hidden = campo("paginas").value !== "rango"; if (!rango.hidden) rango.focus(); });
    const error = fondo.querySelector(".pdfimp-error");
    // En un PDF no hay copias, color ni doble faz que elegir: van apagados.
    const aPdf = () => {
      const si = campo("impresora").value === PDF;
      for (const n of ["copias", "color", "duplex"]) campo(n).disabled = si;
      fondo.querySelector('[data-imp="pref"]').hidden = si;
      fondo.querySelector('button[type="submit"]').textContent = si ? "Guardar PDF…" : "Imprimir";
    };
    campo("impresora").addEventListener("change", aPdf);
    aPdf();

    return new Promise((resolver) => {
      abierto = fondo;
      const terminar = (r) => { fondo.remove(); abierto = null; cancelar = () => {}; document.removeEventListener("keydown", teclas, true); resolver(r); };
      cancelar = () => terminar(null);
      function teclas(e) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); terminar(null); }
        else e.stopPropagation();   // que no lleguen al editor PDF ni a LOW
      }
      document.addEventListener("keydown", teclas, true);
      fondo.addEventListener("click", (e) => {
        const b = e.target.closest("[data-imp]");
        if (e.target === fondo) return terminar(null);
        if (!b) return;
        if (b.dataset.imp === "cancelar") terminar(null);
        else if (b.dataset.imp === "sistema") terminar({ sistema: true });
        else if (b.dataset.imp === "pref" && campo("impresora").value) api.impresora_preferencias?.(campo("impresora").value);
      });
      f.addEventListener("submit", (e) => {
        e.preventDefault();
        const pags = campo("paginas").value;
        let paginas = "";
        if (pags === "actual") paginas = String(doc.actual + 1);
        else if (pags === "rango") {
          paginas = rangoValido(rango.value, doc.n);
          if (!paginas) { error.hidden = false; error.textContent = "Rango de páginas inválido: escribí algo como 1-3, 5 (el PDF tiene " + doc.n + ")."; rango.focus(); return; }
        }
        const papel = campo("papel").value;
        const o = {
          impresora: campo("impresora").value, papel, orientacion: campo("orientacion").value,
          copias: Math.max(1, Math.min(999, parseInt(campo("copias").value, 10) || 1)),
          color: campo("color").value, duplex: campo("duplex").value, paginas,
        };
        // el tamaño de la hoja, en pulgadas y vertical: el del papel o el del PDF
        o.ancho = papel === "auto" ? Math.min(doc.w, doc.h) / 72 : PAPELES[papel][0];
        o.alto = papel === "auto" ? Math.max(doc.w, doc.h) / 72 : PAPELES[papel][1];
        o.apaisada = doc.w > doc.h;   // para «Orientación: como el PDF»
        o.nombre = doc.nombre || "documento";
        terminar(o);
      });
      setTimeout(() => f.querySelector('button[type="submit"]').focus(), 0);
    });
  }

  global.LOW = global.LOW || {};
  global.LOW.pdf = global.LOW.pdf || {};
  global.LOW.pdf.imprimir = { cancelar: () => cancelar(), pedir, nombrePapel, rangoValido, PAPELES, PDF };
})(typeof window !== "undefined" ? window : globalThis);
