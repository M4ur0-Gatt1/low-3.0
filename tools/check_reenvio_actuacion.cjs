// node tools/check_reenvio_actuacion.cjs
const fs = require("node:fs"), assert = require("node:assert/strict");
global.window = global;
global.addEventListener = () => {};
for (const f of ["core/history","animation/scene-model","animation/exposures","animation/onion","rigging/binding","animation/document","animation/layout-3d"])
  eval(fs.readFileSync(__dirname+"/../ui/"+f+".js","utf8"));
const A = LOW.animation;
function abrir(scene) {
  global.DZ = {doc:new A.LowDoc(scene)};
  DZ.doc.setHistory(new LOW.core.HistoryManager());
  return DZ.doc.scene;
}
function enviar(actualizar=false, inicio=25) {
  const vistas=[1,2,3].map(n=>({png:"data:image/png;base64,AAAA"}));
  let reply;
  A.layout3d.recibirHoja({nombre:"Ana",modo:"actuacion",actualizar,inicio,vistas},
    {contentWindow:{postMessage(r){reply=r}}});
  assert.ok(reply.ok,reply.error);
  assert.equal(DZ.doc.frame,inicio);
}
let sc=abrir();
enviar();
const dibujo=sc.layers[0].id;
enviar();
assert.equal(sc.layers.length,3);
assert.notEqual(sc.layers[0].id,dibujo);
const segunda=sc.layers[0].id;
sc=abrir(new A.Scene(JSON.parse(JSON.stringify(sc.toJSON()))));
enviar(true,12);
assert.equal(sc.layers.length,3);
assert.equal(sc.layer(segunda).cells[11],1);
DZ.doc.history.undo();
assert.equal(sc.layer(segunda).cells[24],1);
DZ.doc.history.redo();
assert.equal(sc.layer(segunda).cells[11],1);
for(const caso of ["trazo","bloqueo","tiempo","compartido","desplazado"]){
  sc=abrir();
  enviar();
  const ly=sc.layers[0],lv=sc.level(ly.levelId);
  if(caso==="trazo") lv.drawings[1].content+='<path d="M0 0L5 5"/>';
  if(caso==="bloqueo") ly.locked=true;
  if(caso==="tiempo") ly.setCell(26,1);
  if(caso==="compartido") sc.addLayer(lv.id,"Duplicado").setCell(30,3);
  if(caso==="desplazado") ly.cells.unshift(null);
  const antes=JSON.stringify([ly.toJSON(),lv.toJSON()]),n=sc.layers.length;
  enviar(true,1);
  assert.equal(sc.layers.length,n+1,caso);
  assert.equal(JSON.stringify([sc.layer(ly.id).toJSON(),sc.level(lv.id).toJSON()]),antes,caso);
  DZ.doc.history.undo();
  assert.equal(sc.layers.length,n);
  assert.equal(JSON.stringify([sc.layer(ly.id).toJSON(),sc.level(lv.id).toJSON()]),antes,caso);
}
console.log("OK: homónimos, actualización, reapertura, deshacer, rehacer y cinco protecciones");
