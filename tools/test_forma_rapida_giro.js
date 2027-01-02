// node --test tools/test_forma_rapida_giro.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const window = { addEventListener() {} };
const archivo = path.join(__dirname, "../ui/drawing/forma-rapida.js");
vm.runInNewContext(fs.readFileSync(archivo, "utf8"), {
  window, document: { addEventListener() {} }, performance,
});
const { ajustarTrazo } = window.LOW.drawing.formaRapida;

function arco(vueltas, proporcion, angulo, inicio, sentido, ruido) {
  const c = Math.cos(angulo), s = Math.sin(angulo);
  return Array.from({ length: 58 }, (_, i) => {
    const t = inicio + sentido * 2 * Math.PI * vueltas * i / 57;
    const r = 180 * (1 + ruido * Math.sin(5 * t));
    const x = Math.cos(t) * r, y = Math.sin(t) * r / proporcion;
    return [400 + c * x - s * y, 300 + s * x + c * y, .5, 0, 0, 0, i + 1];
  });
}

for (const vueltas of [.5, .75, .78, .85, 1, 1.3]) {
  test(vueltas + " de vuelta en ambos sentidos y con los ejes inclinados", () => {
    for (const proporcion of [1, 2, 3]) for (const sentido of [-1, 1]) {
      for (const ruido of [0, .04]) for (let i = 0; i < 12; i++) {
        const pts = arco(vueltas, proporcion, i * Math.PI / 12, i * Math.PI / 6, sentido, ruido);
        for (const shift of [true, false]) {
          const track = { pts, mode: shift ? "pencil" : "brush" };
          const esperado = vueltas === .5 ? (shift ? "recta" : null) : (shift ? "círculo" : "elipse");
          assert.equal(ajustarTrazo(track, { shift, alt: !shift }), esperado,
            JSON.stringify({ vueltas, proporcion, sentido, ruido, i, shift }));
          assert.ok(track.pts.every(p => p.every(Number.isFinite)));
        }
      }
    }
  });
}
