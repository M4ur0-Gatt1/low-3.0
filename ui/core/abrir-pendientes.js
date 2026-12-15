/* LOS ARCHIVOS QUE LE PASA OTRO LOW (una_ventana.py).

   «Abrir con → LOW» con las 4 hojas de un plano: el primer LOW abre su ventana
   y los otros tres le pasan su archivo. Python llama a
   window.lowAbrirPendientes(); acá se piden y se abren DE A UNO, en orden:
   un PDF suma una pestaña al editor PDF, un .low se abre como escena.
   Archivo aparte para no agregarle líneas a app.js, que está en su techo. */
(function (global) {
  "use strict";
  let corriendo = null, otraVez = false;
  async function abrirPendientes() {
    if (corriendo) { otraVez = true; return corriendo; }
    corriendo = (async () => {
      do {
        otraVez = false;
        let rutas = [];
        try { rutas = (await global.pywebview?.api?.archivos_pendientes?.()) || (await api.archivos_pendientes()) || []; }
        catch (e) { rutas = []; }
        for (const ruta of rutas) {
          try { await global.dzSceneOpen(ruta); }
          catch (e) { global.dzNotice?.("No pude abrir " + ruta); }
        }
      } while (otraVez);
    })();
    try { await corriendo; } finally { corriendo = null; }
  }
  global.lowAbrirPendientes = abrirPendientes;
})(typeof window !== "undefined" ? window : globalThis);
