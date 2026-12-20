/* LOW · sitio web.
   El menú del teléfono, lo que aparece al bajar, los videos (corren sólo
   cuando se ven), las capturas en grande y los enlaces de descarga al último
   release. Sin bibliotecas: todo esto entra en una pantalla. */
(function () {
  "use strict";
  var REPO = "M4ur0-Gatt1/low-3.0";
  var quieto = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.documentElement.classList.add("js");

  // ── Menú en pantallas chicas ───────────────────────────────────────────
  var boton = document.querySelector(".menu-boton"), nav = document.querySelector(".nav");
  if (boton && nav) boton.addEventListener("click", function () {
    var abierto = nav.classList.toggle("abierto");
    boton.setAttribute("aria-expanded", abierto ? "true" : "false");
  });

  // ── Aparecer al bajar ──────────────────────────────────────────────────
  var revelar = document.querySelectorAll(".revelar");
  if ("IntersectionObserver" in window && !quieto) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("visible"); io.unobserve(e.target); } });
    }, { rootMargin: "0px 0px -8% 0px", threshold: .08 });
    revelar.forEach(function (el) { io.observe(el); });
  } else revelar.forEach(function (el) { el.classList.add("visible"); });

  // ── Videos: se reproducen sólo mientras están a la vista ───────────────
  // Con «movimiento reducido» no arrancan solos: quedan con sus controles.
  var videos = document.querySelectorAll("video[data-auto]");
  videos.forEach(function (v) {
    v.muted = true; v.playsInline = true;
    if (quieto) { v.controls = true; v.removeAttribute("autoplay"); return; }
  });
  if (!quieto && "IntersectionObserver" in window) {
    var iov = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var v = e.target;
        if (e.isIntersecting) {
          if (v.preload === "none") v.preload = "auto";
          var p = v.play(); if (p && p.catch) p.catch(function () { v.controls = true; });
        } else v.pause();
      });
    }, { threshold: .25 });
    videos.forEach(function (v) { iov.observe(v); });
  }

  // ── Capturas en grande ─────────────────────────────────────────────────
  document.addEventListener("click", function (ev) {
    var img = ev.target.closest && ev.target.closest(".captura img");
    if (!img || ev.target.closest("a")) return;
    var visor = document.createElement("div");
    visor.className = "visor"; visor.setAttribute("role", "dialog"); visor.setAttribute("aria-label", img.alt || "Captura");
    var grande = document.createElement("img"); grande.src = img.currentSrc || img.src; grande.alt = img.alt;
    visor.appendChild(grande);
    var cerrar = function () { visor.remove(); document.removeEventListener("keydown", tecla); };
    var tecla = function (e) { if (e.key === "Escape") cerrar(); };
    visor.addEventListener("click", cerrar); document.addEventListener("keydown", tecla);
    document.body.appendChild(visor);
  });
  document.querySelectorAll(".captura img").forEach(function (img) { img.style.cursor = "zoom-in"; });

  // ── Descargas ──────────────────────────────────────────────────────────
  // Sin JavaScript, todo apunta a la página del último release.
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
