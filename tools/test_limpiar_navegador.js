// node --test tools/test_limpiar_navegador.js
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");

// Ejecutar el script real en otro proceso: una promesa pendiente sin eventos
// puede dejar que Node termine con código 0 sin recibir la respuesta de CDP.
function simular(caso) {
  globalThis.fetch = async (url) => {
    if (url.endsWith("/json/close/prueba")) console.log("cerrada");
    return { ok: true, json: async () => ({ id: "prueba", webSocketDebuggerUrl: "ws://prueba" }) };
  };
  globalThis.WebSocket = class {
    constructor() { setImmediate(() => this.onopen()); }
    send(datos) {
      const { id, method } = JSON.parse(datos);
      console.log(method);
      setImmediate(() => {
        this.onmessage({ data: JSON.stringify({ method: "Page.loadEventFired" }) });
        if (caso === "corte") return this.onclose?.();
        const respuesta = caso === "bien" ? { id, result: {} } : { id, error: { message: "falló CDP" } };
        this.onmessage({ data: JSON.stringify(respuesta) });
      });
    }
    close() {}
  };
  require("./limpiar_navegador.js");
}

for (const caso of ["corte", "error", "bien"]) {
  test("limpieza del navegador: " + caso, () => {
    const r = spawnSync(process.execPath, ["-e", `(${simular})(${JSON.stringify(caso)})`], {
      cwd: __dirname, encoding: "utf8", timeout: 5000,
    });
    assert.ifError(r.error);
    assert.equal(r.status, caso === "bien" ? 0 : 1, r.stderr);
    assert.deepEqual(r.stdout.trim().split(/\r?\n/), ["Storage.clearDataForOrigin", "cerrada"]);
    if (caso === "error") assert.match(r.stderr, /falló CDP/);
    if (caso === "corte") assert.match(r.stderr, /sin confirmar/);
  });
}
