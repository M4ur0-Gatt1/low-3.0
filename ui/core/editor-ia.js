/* ═══════════════════════════════════════════════════════════════════════════
   LA IA ADENTRO DEL EDITOR DE CÓDIGO

   Pedido de Mauro (dic-2026): que el editor de código use Gemini 4 Neon y se
   ponga al día. El agente de la derecha ya escribía archivos enteros; lo que
   faltaba es lo que hoy trae cualquier editor: pedirle un cambio AHÍ, sobre lo
   que tenés marcado, y ver qué cambia antes de aceptarlo.

     · Ctrl+I (o clic derecho → «Editar con IA…») sobre una selección —o en la
       línea, si no hay selección—: escribís el pedido y el modelo devuelve el
       código nuevo. Se muestra como diff (lo que sale en rojo, lo que entra en
       verde). Aceptar = un solo Ctrl+Z; Esc lo descarta.
     · «Explicar»: qué hace lo marcado (o el archivo), en el mismo panel.
     · «Arreglar con IA»: cuando Ejecutar termina con error, la terminal ofrece
       arreglarlo; vuelve el archivo corregido, también como diff, y la causa.
   Usa el proveedor y el modelo del selector de arriba (Gemini → Neon). Si el
   código cambió mientras el modelo pensaba, no se aplica a ciegas.

   @module core/editor-ia
   ═══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const ed = () => (typeof cm !== "undefined" ? cm : null);
  const puente = () => (typeof api !== "undefined" && api ? api : global.pywebview && global.pywebview.api);
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, ">");
  const modeloActivo = () => {
    const p = document.getElementById("selProv"), m = document.getElementById("selModel");
    return [p && p.value, m && m.value].filter(Boolean).join(" · ") || "el modelo activo";
  };
  const lenguaje = () => (typeof global.effectiveLang === "function" ? global.effectiveLang() : "") || "texto";
  const pestana = () => (typeof global.curTab === "function" ? global.curTab() : null);

  /* ── diff por líneas (LCS), suficiente para lo que se edita a mano ── */
  function diff(a, b) {
    const A = a.split("\n"), B = b.split("\n");
    if (A.length * B.length > 4e6) return [...A.map((t) => ["-", t]), ...B.map((t) => ["+", t])];
    const n = A.length, m = B.length, L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
      L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { out.push([" ", A[i]]); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) out.push(["-", A[i++]]);
      else out.push(["+", B[j++]]);
    }
    while (i < n) out.push(["-", A[i++]]);
    while (j < m) out.push(["+", B[j++]]);
    return out;
  }
  /** Sólo los cambios con 2 líneas de contexto; lo igual largo se pliega. */
  function diffHtml(lineas) {
    const ver = lineas.map((l, k) => l[0] !== " " || lineas.slice(Math.max(0, k - 2), k + 3).some((x) => x[0] !== " "));
    let html = "", oculto = 0;
    lineas.forEach((l, k) => {
      if (!ver[k]) { oculto++; return; }
      if (oculto) { html += `<div class="eia-pliegue">⋯ ${oculto} línea(s) iguales</div>`; oculto = 0; }
      const cls = l[0] === "+" ? "eia-mas" : l[0] === "-" ? "eia-menos" : "";
      html += `<div class="${cls}"><i>${l[0] === " " ? "" : l[0]}</i>${esc(l[1]) || " "}</div>`;
    });
    if (oculto) html += `<div class="eia-pliegue">⋯ ${oculto} línea(s) iguales</div>`;
    return html;
  }

  /* ── el panel ── */
  let P = null;          // { el, modo, desde, hasta, original, propuesta, reloj }
  function cerrar() {
    if (!P) return;
    clearInterval(P.reloj);
    if (P.marca) P.marca.clear();
    P.el.remove();
    P = null;
    const c = ed(); if (c) c.focus();
  }
  function abrir(modo, extra = {}) {
    const c = ed();
    if (!c) return;
    cerrar();
    let desde, hasta;
    if (modo === "arreglar") { desde = { line: 0, ch: 0 }; hasta = c.posFromIndex(c.getValue().length); }
    else if (c.somethingSelected()) { desde = c.getCursor("from"); hasta = c.getCursor("to"); }
    else if (modo === "explicar") { desde = { line: 0, ch: 0 }; hasta = c.posFromIndex(c.getValue().length); }
    else { const l = c.getCursor().line; desde = { line: l, ch: 0 }; hasta = { line: l, ch: c.getLine(l).length }; }
    const el = document.createElement("div");
    el.className = "eia-panel"; el.id = "editorIa";
    P = { el, modo, desde, hasta, original: c.getRange(desde, hasta), extra };
    P.marca = c.markText(desde, hasta, { className: "eia-marcado" });
    const titulo = modo === "editar" ? (c.somethingSelected() ? "Editar la selección con IA" : "Editar esta línea con IA")
      : modo === "explicar" ? "Explicar " + (c.somethingSelected() ? "la selección" : "el archivo") : "Arreglar el error con IA";
    el.innerHTML = `<div class="eia-cab"><b>${titulo}</b><span class="eia-modelo" title="Se cambia en el selector de arriba">${esc(modeloActivo())}</span>
        <button class="eia-x" data-eia="cerrar" title="Cerrar (Esc)">✕</button></div>
      <div class="eia-pedido"><textarea rows="2" placeholder="${modo === "editar" ? "Qué hacer: «agregá manejo de errores», «pasalo a async», «renombrá x por total»…" : "Opcional: una pregunta o una indicación"}"></textarea>
        <button class="primary" data-eia="pedir">${modo === "editar" ? "Generar" : modo === "explicar" ? "Explicar" : "Arreglar"}</button></div>
      <div class="eia-estado"></div><div class="eia-cuerpo"></div><div class="eia-botones"></div>`;
    el.addEventListener("click", alClic);
    el.addEventListener("keydown", alTecla);
    // dentro del editor, debajo de lo marcado (o arriba si no entra)
    const wrap = document.getElementById("cmwrap");
    wrap.appendChild(el);
    const pos = c.charCoords(hasta, "local"), cajaW = wrap.getBoundingClientRect();
    const top = Math.min(pos.bottom + 6 - c.getScrollInfo().top, Math.max(8, cajaW.height - 320));
    el.style.top = Math.max(8, top) + "px";
    const ta = el.querySelector("textarea");
    ta.focus();
    if (modo !== "editar") pedir();
  }

  async function pedir() {
    if (!P || P.pidiendo) return;
    const c = ed(), yo = P;
    const instruccion = P.el.querySelector("textarea").value.trim();
    if (P.modo === "editar" && !instruccion) { estado("Escribí qué querés que haga.", true); return; }
    P.pidiendo = true;
    P.el.querySelector('[data-eia="pedir"]').disabled = true;
    P.el.querySelector(".eia-cuerpo").innerHTML = ""; P.el.querySelector(".eia-botones").innerHTML = "";
    const t0 = Date.now();
    const tic = () => estado(`Pensando con ${modeloActivo()}… ${Math.round((Date.now() - t0) / 1000)} s` +
      (Date.now() - t0 > 20000 ? " (los modelos que razonan tardan más)" : ""));
    tic(); P.reloj = setInterval(tic, 1000);
    const t = pestana();
    let r;
    try {
      r = await puente().editor_ia(P.modo, { archivo: c.getValue(), seleccion: P.original, inicio: c.indexFromPos(P.desde),
        instruccion, lenguaje: lenguaje(), ruta: t && (t.path || t.name), error: P.extra.error || "" });
    } catch (e) { r = { error: String(e && e.message || e) }; }
    if (P !== yo) return;                                    // se cerró o se abrió otro mientras pensaba
    clearInterval(P.reloj); P.pidiendo = false;
    P.el.querySelector('[data-eia="pedir"]').disabled = false;
    if (!r || r.error) { estado((r && r.error) || "no hubo respuesta", true); return; }
    const pie = `${r.modelo || ""}${r.ms ? " · " + (r.ms / 1000).toFixed(1) + " s" : ""}${r.costo ? " · US$ " + r.costo.toFixed(4) : ""}`;
    if (P.modo === "explicar") {
      estado(pie);
      P.el.querySelector(".eia-cuerpo").innerHTML = `<div class="eia-texto">${esc(r.texto || "")}</div>`;
      P.el.querySelector(".eia-botones").innerHTML = `<button data-eia="cerrar">Cerrar</button>`;
      return;
    }
    P.propuesta = r.codigo || "";
    const cambios = diff(P.original, P.propuesta);
    const n = cambios.filter((l) => l[0] !== " ").length;
    estado(n ? pie : "El modelo no cambió nada · " + pie);
    P.el.querySelector(".eia-cuerpo").innerHTML = (r.texto ? `<div class="eia-causa">${esc(r.texto)}</div>` : "") +
      `<div class="eia-diff">${diffHtml(cambios)}</div>`;
    P.el.querySelector(".eia-botones").innerHTML = `<button class="primary" data-eia="aceptar" ${n ? "" : "disabled"}>Aceptar <kbd>Ctrl+Enter</kbd></button>
      <button data-eia="cerrar">Descartar <kbd>Esc</kbd></button><button data-eia="otra">Pedir otro cambio</button>`;
    P.el.querySelector('[data-eia="aceptar"]').focus();
  }
  function estado(t, mal) {
    const e = P && P.el.querySelector(".eia-estado");
    if (e) { e.textContent = t; e.classList.toggle("mal", !!mal); }
  }
  function aceptar() {
    const c = ed();
    if (!P || P.propuesta == null || !c) return;
    const r = P.marca.find();
    // el código cambió mientras el modelo pensaba: no se pisa
    if (!r || c.getRange(r.from, r.to) !== P.original) {
      estado("El código cambió mientras el modelo pensaba: pedilo de nuevo para no pisar lo que escribiste.", true);
      return;
    }
    const nuevo = P.propuesta, desde = r.from;
    c.operation(() => {
      c.replaceRange(nuevo, r.from, r.to, "+editor-ia");
      c.setSelection(desde, c.posFromIndex(c.indexFromPos(desde) + nuevo.length));
    });
    if (typeof global.setStatus === "function") global.setStatus("Cambio de la IA aplicado (Ctrl+Z lo deshace)");
    cerrar();
  }
  function alClic(e) {
    const b = e.target.closest("[data-eia]");
    if (!b || b.disabled) return;
    const a = b.dataset.eia;
    if (a === "cerrar") cerrar();
    else if (a === "pedir") pedir();
    else if (a === "aceptar") aceptar();
    else if (a === "otra") { P.el.querySelector(".eia-cuerpo").innerHTML = ""; P.el.querySelector(".eia-botones").innerHTML = ""; estado(""); P.el.querySelector("textarea").select(); }
  }
  function alTecla(e) {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); cerrar(); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); P && P.propuesta != null && !P.pidiendo ? aceptar() : pedir(); }
    else if (e.key === "Enter" && !e.shiftKey && e.target.tagName === "TEXTAREA") { e.preventDefault(); pedir(); }
  }

  /* ── la terminal: ofrecer arreglar la última ejecución que falló ── */
  function ultimoError() {
    const out = document.getElementById("termOut");
    if (!out) return "";
    const filas = [...out.children].filter((d) => !d.classList.contains("eia-arreglar"));
    let k = filas.length - 1;
    while (k >= 0 && !/^➜ run /.test(filas[k].textContent || "")) k--;
    if (k < 0) return "";
    const tramo = filas.slice(k);
    const fallo = tramo.some((d) => d.classList.contains("t-err"));
    return fallo ? tramo.map((d) => d.textContent).join("\n") : "";
  }
  function vigilarTerminal() {
    const out = document.getElementById("termOut");
    if (!out) return;
    let espera = 0;
    new MutationObserver(() => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        const ya = out.querySelector(".eia-arreglar");
        const err = ultimoError();
        const ultima = out.lastElementChild;
        if (!err || !ultima || !/^── exit /.test(ultima.textContent || "") || (ya && ya === out.lastElementChild)) return;
        if (ya) ya.remove();
        const b = document.createElement("button");
        b.className = "eia-arreglar"; b.textContent = "✦ Arreglar con IA";
        b.title = "Le pasa el archivo y este error a " + modeloActivo() + " y te muestra el arreglo como diff";
        b.onclick = () => abrir("arreglar", { error: ultimoError() });
        out.appendChild(b);
        out.scrollTop = out.scrollHeight;
      }, 120);
    }).observe(out, { childList: true });
  }

  /* ── atajos y menú del editor ── */
  function enganchar() {
    const c = ed();
    if (!c) return false;
    c.addKeyMap({ "Ctrl-I": () => abrir("editar"), "Cmd-I": () => abrir("editar") });
    c.getWrapperElement().addEventListener("contextmenu", (e) => {
      if (typeof global.showCtxMenu !== "function") return;
      e.preventDefault();
      const hay = c.somethingSelected(), err = ultimoError();
      global.showCtxMenu(e, [
        { icon: "✦", label: hay ? "Editar la selección con IA…" : "Editar esta línea con IA…", shortcut: "Ctrl+I", action: () => abrir("editar") },
        { icon: "?", label: hay ? "Explicar la selección" : "Explicar el archivo", action: () => abrir("explicar") },
        { icon: "✚", label: "Arreglar el último error con IA", disabled: !err, action: () => abrir("arreglar", { error: ultimoError() }) },
        { icon: "⧉", label: "Copiar", shortcut: "Ctrl+C", disabled: !hay, action: () => navigator.clipboard.writeText(c.getSelection()).catch(() => {}) },
      ]);
    });
    vigilarTerminal();
    return true;
  }
  (function esperarEditor(n) { if (!enganchar() && n < 200) setTimeout(() => esperarEditor(n + 1), 100); })(0);

  (global.LOW = global.LOW || {}).editorIa = { abrir, cerrar, aceptar, _diff: diff, get panel() { return P; } };
})(window);
