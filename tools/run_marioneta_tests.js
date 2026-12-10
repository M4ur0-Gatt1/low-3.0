/* MARIONETA — alcance, suavizado, retiming y revisión del movimiento del rig,
 * sin la app (LowDoc + scene-model en node).
 *
 * Uso: node tools/run_marioneta_tests.js
 */
"use strict";
const fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "..");
global.window = global; global.self = global;
["ui/core/history.js", "ui/animation/scene-model.js", "ui/animation/rig-policy.js",
 "ui/rigging/binding.js", "ui/rigging/rig-input.js", "ui/animation/exposures.js",
 "ui/animation/onion.js", "ui/animation/mocap.js", "ui/animation/document.js", "ui/animation/marioneta.js"
].forEach((rel) => eval(fs.readFileSync(path.join(root, rel), "utf8")));

const A = global.LOW.animation, M = A.marioneta;
let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) pass++; else { fail++; console.error("  ✗ " + m + (d !== undefined ? " :: " + JSON.stringify(d) : "")); } };
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const K = (r, x = 0) => ({ x, y: 0, r, sx: 1, sy: 1 });

// ── lo puro ──
{
  const keys = { 1: K(0), 5: K(40), 9: K(0) };
  const sin = M.interpSin(keys, 5);
  ok(near(sin.r, 0), "interpolar sin la clave del medio da la recta de las vecinas", sin);
  ok(near(M.poseEn(keys, 3).r, 20), "la pose entre claves interpola", M.poseEn(keys, 3));
  ok(M.interpSin({ 4: K(10) }, 4) === null, "sin otras claves no hay interpolación");
  ok(M.pesoAlcance(0, 4, "suave") === 1 && M.pesoAlcance(5, 4, "suave") === 0 && M.pesoAlcance(2, 0, "suave") === 0, "pesos del alcance en el centro, afuera y apagado");
  ok(M.pesoAlcance(1, 4, "suave") > M.pesoAlcance(3, 4, "suave"), "el alcance baja hacia las puntas");
  ok(M.pesoAlcance(2, 4, "lineal") < M.pesoAlcance(2, 4, "suave"), "suave arrastra más que lineal cerca del centro");

  const ext = M.extender({ 1: K(0), 3: K(0), 5: K(30), 7: K(0), 20: K(0) }, 5, { r: 0, x: 0, y: 0, sx: 1, sy: 1 }, 4, "lineal");
  ok(near(ext[5].r, 30), "extender no toca el cuadro editado");
  ok(ext[3].r > 0 && near(ext[3].r, ext[7].r), "las vecinas reciben la diferencia, simétrica", [ext[3].r, ext[7].r]);
  ok(ext[1].r > 0 && ext[1].r < ext[3].r, "la más lejana dentro del radio recibe menos", ext[1].r);
  ok(ext[20].r === 0, "fuera del radio no se toca");
  ok(M.extender({ 1: K(0), 5: K(30) }, 5, { r: 30, x: 0, y: 0, sx: 1, sy: 1 }, 4, "suave") === null, "sin cambio no hay nada que extender");

  const temblor = { 1: K(0), 2: K(10), 3: K(-5), 4: K(15), 5: K(0) };
  const suave = M.suavizar(temblor, 1, 5, 1);
  ok(suave[1].r === 0 && suave[5].r === 0, "suavizar no toca la primera ni la última clave");
  const salto = (k) => Math.abs(k[2].r - k[1].r) + Math.abs(k[3].r - k[2].r) + Math.abs(k[4].r - k[3].r) + Math.abs(k[5].r - k[4].r);
  ok(salto(suave) < salto(temblor), "suavizar baja el temblor", [salto(temblor), salto(suave)]);
  const mitad = M.suavizar(temblor, 1, 5, 0.5);
  ok(near(mitad[2].r, 10 + (M.interpSin(temblor, 2).r - 10) / 4), "fuerza 0.5 va un cuarto de camino (la máxima, a mitad)");
  ok(Math.sign(suave[3].r) === Math.sign(temblor[3].r) || Math.abs(suave[3].r) < Math.abs(temblor[3].r), "un zigzag se aplana, no se da vuelta", suave[3].r);
  ok(M.suavizar(temblor, 3, 3, 1)[2].r === 10, "fuera del tramo no se suaviza");
  ok(M.suavizar({ 1: K(0), 2: K(5) }, 1, 9, 1) === null, "con menos de tres claves no hay nada que suavizar");

  ok(JSON.stringify(Object.keys(M.moverClave({ 1: K(0), 5: K(3) }, 5, 8))) === '["1","8"]', "retiming mueve la clave");
  ok(M.moverClave({ 1: K(0), 5: K(3) }, 5, 1) === null, "no pisa una clave que ya está");
}

// ── un personaje mínimo: cadera → muslo → pierna → pie, con IK en la pierna ──
function armar() {
  const doc = new A.LowDoc(); doc.setHistory(new global.LOW.core.HistoryManager());
  doc.ensureRigBones([
    { id: "cadera", head: { x: 0, y: 0 }, tail: { x: 0, y: 10 } },
    { id: "muslo", parentId: "cadera", head: { x: 0, y: 10 }, tail: { x: 0, y: 60 } },
    { id: "pierna", parentId: "muslo", head: { x: 0, y: 60 }, tail: { x: 0, y: 110 } },
    { id: "pie", parentId: "pierna", head: { x: 0, y: 110 }, tail: { x: 20, y: 110 } },
  ]);
  return doc;
}

// ── el alcance enganchado al documento: un gesto = un Ctrl+Z ──
{
  const doc = armar();
  for (const f of [1, 4, 8, 12]) doc.setRigKey("muslo", f, K(0));
  M.estado.radio = 0;
  doc.setRigKey("muslo", 8, K(20));
  ok(doc.scene.rigNode("muslo").keys[4].r === 0, "con el alcance apagado las vecinas no se mueven");
  doc.history.undo();
  M.estado.radio = 5; M.estado.curva = "suave";
  doc.setRigKey("muslo", 8, K(20));
  const k = doc.scene.rigNode("muslo").keys;
  ok(k[8].r === 20 && k[4].r > 0 && k[12].r > 0 && k[1].r === 0, "con alcance 5 las claves vecinas siguen el cambio y la lejana no", [k[1].r, k[4].r, k[8].r, k[12].r]);
  ok(doc.scene.rigPose("muslo", 4).r === k[4].r, "el canal de la curva quedó igual que la clave (Function Editor)");
  doc.history.undo();
  const u = doc.scene.rigNode("muslo").keys;
  ok(u[8].r === 0 && u[4].r === 0 && u[12].r === 0, "un Ctrl+Z deshace la pose Y el alcance", [u[4].r, u[8].r, u[12].r]);
  doc.setRigPoseSequence({ 4: { muslo: K(5) }, 12: { muslo: K(5) } });
  ok(doc.scene.rigNode("muslo").keys[8].r === 0, "una secuencia de varios cuadros no se extiende");
  M.estado.radio = 0;
}

// ── suavizar en el documento ──
{
  const doc = armar();
  [[1, 0], [2, 12], [3, -8], [4, 14], [5, 0]].forEach(([f, r]) => doc.setRigKey("pierna", f, K(r)));
  [[1, 0], [3, 30], [5, 0]].forEach(([f, r]) => doc.setRigKey("muslo", f, K(r)));
  const n = M.suavizarDoc(doc, M.rama(doc.scene.rig, "pierna"), 1, 5, 1);
  ok(n === 1, "suaviza sólo la rama elegida que tiene claves para suavizar", n);
  ok(doc.scene.rigNode("muslo").keys[3].r === 30, "lo que no estaba en la rama no se toca");
  ok(Math.abs(doc.scene.rigNode("pierna").keys[3].r) < 8, "el temblor de la pierna bajó", doc.scene.rigNode("pierna").keys[3].r);
  doc.history.undo();
  ok(doc.scene.rigNode("pierna").keys[3].r === -8, "un Ctrl+Z lo vuelve atrás");
  ok(JSON.stringify(M.rama(doc.scene.rig, "muslo")) === '["muslo","pierna","pie"]', "la rama es la pieza y lo que cuelga");
}

// ── revisar: un salto y un pie clavado que patina ──
{
  const doc = armar();
  for (let f = 1; f <= 10; f++) doc.setRigKey("muslo", f, K(f === 6 ? 60 : f));
  const p = M.revisar(doc.scene, 1, 10);
  ok(p.some((x) => x.pieza === "muslo" && x.cuadro === 6 && (x.tipo === "salto" || x.tipo === "giro")), "encuentra el salto del cuadro 6", p);
  ok(!p.some((x) => x.cuadro === 3), "un movimiento parejo no es un salto");
  const limpio = armar();
  for (let f = 1; f <= 10; f++) limpio.setRigKey("muslo", f, K(f * 2));
  ok(M.revisar(limpio.scene, 1, 10).length === 0, "un movimiento parejo sale limpio", M.revisar(limpio.scene, 1, 10));

  const ik = armar();
  const id = ik.createRigIK("muslo", "pierna", "pie");
  ok(!!id, "se arma la cadena IK de la pierna");
  for (const b of ["cadera", "muslo", "pierna"]) ik.setRigKey(b, 1, K(0));
  ik.goTo ? ik.goTo(1) : (ik.frame = 1);
  ik.setRigPin(id, 1, true);
  // la cadera se corre en el 9 con el pie clavado: en el 9 se re-resuelve, pero
  // entre medio las rotaciones interpoladas no mantienen el pie en el lugar
  ik.setRigKey("cadera", 9, { x: 0, y: 30, r: 0, sx: 1, sy: 1 });
  const pie1 = ik.scene.rigWorldPoint("pie", 1, ik.scene.rigNode("pie").pivot), pie9 = ik.scene.rigWorldPoint("pie", 9, ik.scene.rigNode("pie").pivot);
  ok(Math.hypot(pie9.x - pie1.x, pie9.y - pie1.y) < 0.5, "el pin sostiene el pie en las claves", [pie1, pie9]);
  const r = M.revisar(ik.scene, 1, 9);
  ok(r.some((x) => x.tipo === "patina" && x.pieza === "pie" && x.desde === 1 && x.hasta === 9 && x.cuadro > 1 && x.cuadro < 9), "detecta que el pie patina entre las claves", r);
  ok(M.cadenaDe(ik.scene, "pierna").id === id && M.cadenaDe(ik.scene, "pie").id === id && !M.cadenaDe(ik.scene, "cadera"), "la cadena de una pieza");

  // retiming de una clave de la cadena: se lleva también el objetivo
  ik.setRigIKTarget(id, 5, { x: 30, y: 100 });
  ok(!!ik.scene.rigConstraint(id).targetKeys[5], "hay objetivo en el 5");
  ok(M.retimar(ik, "pierna", 5, 6), "retimar la clave del 5 al 6");
  const c = ik.scene.rigConstraint(id);
  ok(!c.targetKeys[5] && !!c.targetKeys[6] && !ik.scene.rigNode("pierna").keys[5] && !!ik.scene.rigNode("pierna").keys[6], "la clave y el objetivo pasaron al 6");
  ik.history.undo();
  ok(!!ik.scene.rigConstraint(id).targetKeys[5], "un Ctrl+Z la devuelve al 5");
}

// ── arrastrar el arco: FK gira la pieza, IK mueve el objetivo ──
{
  const doc = armar();
  doc.setRigKey("muslo", 1, K(0)); doc.setRigKey("muslo", 9, K(0));
  const ancla = doc.scene.rigNode("muslo").tail;
  // la punta del muslo está en (0,60) con pivote en (0,10): llevarla a (50,10) es girar -90°
  ok(M.posarPunto(doc, "muslo", 5, ancla, { x: 50, y: 10 }), "posar un punto del arco (FK)");
  const w = doc.scene.rigWorldPoint("muslo", 5, ancla);
  ok(near(w.x, 50, 1e-3) && near(w.y, 10, 1e-3), "la punta quedó donde se soltó", w);
  ok(!!doc.scene.rigNode("muslo").keys[5], "quedó una clave en ese cuadro");

  const ik = armar();
  const id = ik.createRigIK("muslo", "pierna", "pie");
  const ancla2 = ik.scene.rigNode("pierna").tail;
  ok(M.posarPunto(ik, "pierna", 4, ancla2, { x: 30, y: 95 }), "posar un punto del arco (IK)");
  const w2 = ik.scene.rigWorldPoint("pierna", 4, ancla2);
  ok(Math.hypot(w2.x - 30, w2.y - 95) < 0.5, "el tobillo llegó con IK", w2);
  ok(!!ik.scene.rigConstraint(id).targetKeys[4], "se clavó el objetivo de la cadena en ese cuadro");
}

console.log(`marioneta: ${pass} ok, ${fail} fallan`);
process.exit(fail ? 1 : 0);
