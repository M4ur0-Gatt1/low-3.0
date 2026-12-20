/* LOW · sitio web: el menú del teléfono y los enlaces de descarga al último release. */
(function () {
  "use strict";
  var REPO = "M4ur0-Gatt1/low-3.0";

  // Menú en pantallas chicas
  var boton = document.querySelector(".menu-boton"), nav = document.querySelector(".nav");
  if (boton && nav) boton.addEventListener("click", function () {
    var abierto = nav.classList.toggle("abierto");
    boton.setAttribute("aria-expanded", abierto ? "true" : "false");
  });

  // Descargas: sin JavaScript, todo apunta a la página del último release.
  // Con JavaScript, se pide a GitHub el release y cada botón va directo a su archivo.
  var destinos = document.querySelectorAll("[data-descarga]");
  if (!destinos.length || !window.fetch) return;

  var plataforma = (function () {
    var ua = navigator.userAgent || "", p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    if (/Android|iPhone|iPad/i.test(ua)) return "movil";
    if (/Mac/i.test(p) || /Mac OS X/.test(ua)) return "macos";
    if (/Linux/i.test(p) || /Linux|X11/.test(ua)) return "linux";
    return "windows";
  })();
  document.documentElement.setAttribute("data-plataforma", plataforma);

  fetch("https://api.github.com/repos/" + REPO + "/releases/latest", { headers: { Accept: "application/vnd.github+json" } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (rel) {
      if (!rel || !rel.assets) return;
      var version = String(rel.tag_name || "").replace(/^v/, "");
      var buscar = function (re) { for (var i = 0; i < rel.assets.length; i++) if (re.test(rel.assets[i].name)) return rel.assets[i]; return null; };
      var archivos = {
        windows: buscar(/^LOWSetup-.*\.exe$/i),
        portable: buscar(/^LOW\.exe$/i),
        macos: buscar(/macos.*\.zip$/i),
        linux: buscar(/linux/i)
      };
      var mb = function (a) { return a ? " · " + Math.round(a.size / 1048576) + " MB" : ""; };
      destinos.forEach(function (el) {
        var cual = el.getAttribute("data-descarga");
        if (cual === "principal") cual = plataforma === "movil" ? "windows" : plataforma;
        if (cual === "version") { el.textContent = version; return; }
        var a = archivos[cual];
        if (!a) return;
        el.href = a.browser_download_url;
        var det = el.querySelector("[data-detalle]");
        if (det) det.textContent = "versión " + version + mb(a);
        var nom = el.querySelector("[data-nombre]");
        if (nom) nom.textContent = { windows: "Descargar LOW para Windows", macos: "Descargar LOW para macOS", linux: "Descargar LOW para Linux", portable: "LOW.exe portable" }[cual];
      });
    })
    .catch(function () { /* sin red o sin cupo de la API: quedan los enlaces a la página del release */ });
})();
