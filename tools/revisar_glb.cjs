const fs=require('fs');
for(const file of process.argv.slice(2)){
 const b=fs.readFileSync(file);
 if(b.toString('ascii',0,4)!=='glTF'||b.readUInt32LE(4)!==2||b.toString('ascii',16,20)!=='JSON')throw Error('Se requiere GLB 2: '+file);
 const g=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
 const joints=[...new Set((g.skins||[]).flatMap(s=>s.joints))];
 const names={huesos:joints.map(i=>g.nodes[i].name),objetos:[...g.nodes,...g.meshes].map(m=>m.name),formas:g.meshes.flatMap(m=>m.extras?.targetNames||[])};
 const result={archivo:file,articulaciones:joints.length,formasPorMalla:g.meshes.map(m=>Math.max(...m.primitives.map(p=>p.targets?.length||0)))};
 for(const [group,list] of Object.entries(names))result[group]=[...new Set(list.filter(n=>n&&/jaw|mandib|tongue|lengua|dent|tooth|teeth|dient|mouth|boca|lip|labio|viseme|blink|eye|ojo/i.test(n)))];
 console.log(JSON.stringify(result));
}