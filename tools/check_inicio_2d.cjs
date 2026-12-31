const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
let writes=[],frame,reply;
const ctx={addEventListener(){},DZ:{doc:{scene:{width:640,height:360},goTo(n){frame=n},setToma3D(k,v,o){writes.push({k,v,o});return {name:k}}}}};
vm.runInNewContext(fs.readFileSync('ui/animation/layout-3d.js','utf8'),ctx);
const send=(inicio,modo='actuacion',vistas=[1,2,3])=>ctx.LOW.animation.layout3d.recibirHoja({modo,inicio,vistas:vistas.map(n=>n?{png:'data:image/png;base64,AAAA'}:null)},{contentWindow:{postMessage(r){reply=r}}});
send(25);assert.equal(frame,25);assert.equal(writes[0].v.map(v=>v.cuadro).join(','),'25,26,27');assert.equal(writes[0].o.hasta,27);
send();assert.equal(frame,1);send(25,'giro');assert.equal(writes[2].v[0].cuadro,1);
for(const v of [0,-1,1.5,10001]){send(v);assert.ok(reply.error)}
send(1,'actuacion',[1,0,3]);assert.ok(reply.error);assert.equal(writes.length,3);console.log('OK');
