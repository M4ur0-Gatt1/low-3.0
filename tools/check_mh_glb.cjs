const fs=require('fs'),assert=require('node:assert/strict');
for(const name of ['mh-hombre','mh-mujer']){
const b=fs.readFileSync('ui/estudio3d/personajes/'+name+'.glb'),g=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
assert.equal(b.length,b.readUInt32LE(8));assert.equal(g.skins[0].joints.length,73);
const node=n=>g.nodes.find(x=>x.name===n);
for(const [a,b] of [['Jaw','TeethLower'],['Head','TeethUpper'],['Jaw','Tongue0'],['Tongue3','Tongue4']])assert.ok(node(a).children.includes(g.nodes.indexOf(node(b))));
for(const n of ['mouth-open','eye-left-closure','nose-scale-depth-incr'])assert.ok(node('MH_Body').extras.deltas[n].length);
for(let m of g.meshes){let a=m.primitives[0].attributes;assert.equal(g.accessors[a.POSITION].count,g.accessors[a.WEIGHTS_0].count)}
console.log(name,'OK')}
