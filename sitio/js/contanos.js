/* Contanos: arma un correo ordenado con lo que escribió la persona y abre su programa de correo.
   La página no manda ni guarda nada: el correo sale de la casilla de quien escribe. */
(function () {
  "use strict";
  var form = document.getElementById("contanos");
  if (!form) return;
  var correo = form.getAttribute("data-correo");
  var issues = form.getAttribute("data-issues");
  var enviado = form.querySelector(".enviado");
  var campo = function (n) { var el = form.elements[n]; return el ? String(el.value || "").trim() : ""; };

  // el sistema, adivinado del navegador (se puede cambiar)
  var ua = navigator.userAgent;
  form.elements.sistema.value = /Mac/.test(ua) && !/iPhone|iPad/.test(ua) ? "macOS" : /Linux/.test(ua) && !/Android/.test(ua) ? "Linux" : /Windows/.test(ua) ? "Windows" : "Otro";

  // «Cómo repetirlo» sólo tiene sentido cuando algo se rompió
  function mostrarPasos() {
    var tipo = campo("tipo");
    form.querySelectorAll("[data-solo]").forEach(function (el) { el.hidden = el.getAttribute("data-solo") !== tipo; });
  }
  form.addEventListener("change", function (e) { if (e.target.name === "tipo") mostrarPasos(); });
  mostrarPasos();

  function armar() {
    var tipo = campo("tipo");
    var asunto = "[LOW] " + tipo + ": " + campo("titulo");
    var l = [];
    l.push("Tipo: " + tipo);
    l.push("Versión de LOW: " + (campo("version") || "no sé"));
    l.push("Sistema: " + campo("sistema"));
    if (campo("nombre")) l.push("Nombre: " + campo("nombre"));
    if (campo("contacto")) l.push("Para responder: " + campo("contacto"));
    l.push("", "QUÉ PASÓ", campo("detalle"));
    if (tipo === "Algo se rompió" && campo("pasos")) l.push("", "CÓMO REPETIRLO", campo("pasos"));
    l.push("", "(Enviado desde low.maurogatti.art/contanos.html)");
    return { asunto: asunto, cuerpo: l.join("\n") };
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!form.reportValidity()) return;
    var m = armar();
    window.location.href = "mailto:" + correo + "?subject=" + encodeURIComponent(m.asunto) + "&body=" + encodeURIComponent(m.cuerpo.replace(/\n/g, "\r\n"));
    var gh = enviado.querySelector("[data-issue]");
    gh.href = issues + "?title=" + encodeURIComponent(m.asunto.replace(/^\[LOW\] /, "")) + "&body=" + encodeURIComponent(m.cuerpo.replace("(Enviado desde", "(Desde"));
    enviado.hidden = false;
    enviado.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  enviado.querySelector("[data-copiar]").addEventListener("click", function () {
    var m = armar(), boton = this;
    var texto = "Para: " + correo + "\nAsunto: " + m.asunto + "\n\n" + m.cuerpo;
    var listo = function () { boton.lastChild.textContent = "¡Copiado!"; setTimeout(function () { boton.lastChild.textContent = "Copiar el texto"; }, 2200); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(texto).then(listo, function () { window.prompt("Copiá este texto:", texto); });
    else window.prompt("Copiá este texto:", texto);
  });
})();
