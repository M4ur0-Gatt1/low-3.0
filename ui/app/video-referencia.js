/* ══ VIDEO DE REFERENCIA / MOTION CAPTURE ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ VIDEO DE REFERENCIA / MOTION CAPTURE ════════════════════════════════
   La pista pertenece al documento. El blob sólo sirve para previsualizar en
   esta sesión; al reabrir se conserva el análisis y se pide revincular el
   archivo fuente, evitando incrustar cientos de MB en una escena. */
function dzMocapTrack() {
  if (!DZ.doc || !LOW.animation.MotionCaptureTrack) return null;
  if (!DZ.doc.mocap) DZ.doc.mocap = new LOW.animation.MotionCaptureTrack(DZ.doc);
  return DZ.doc.mocap;
}
/** El video es un recurso de la sesion, no del documento. Esta limpieza evita
 *  que una mascara, un blob o una deteccion del archivo anterior reaparezca en
 *  un lienzo nuevo. Los datos persistentes siguen viviendo dentro del LowDoc. */
function dzMocapResetSession({ closePanel = false } = {}) {
  if (DZ.mocapAbort) {
    try { DZ.mocapAbort.abort(); } catch (_) { /* ya finalizado */ }
    DZ.mocapAbort = null;
  }
  const video = $("#mocapVideo");
  if (video) {
    try { video.pause(); } catch (_) { /* sin medio cargado */ }
    video.onloadedmetadata = null;
    video.removeAttribute("src");
    try { video.load(); } catch (_) { /* WebView sin backend multimedia */ }
    video.hidden = true;
  }
  if (DZ.mocapObjectUrl) {
    try { URL.revokeObjectURL(DZ.mocapObjectUrl); } catch (_) { /* blob ya revocado */ }
    DZ.mocapObjectUrl = null;
  }
  const input = $("#mocapVideoFile"); if (input) input.value = "";
  const canvas = $("#mocapSilhouette");
  if (canvas) {
    try { canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height); } catch (_) { /* canvas no disponible */ }
    canvas.hidden = true;
    canvas.classList.remove("correcting", "placing-joint");
  }
  const subject = $("#mocapSubjectBox");
  if (subject) { subject.hidden = true; subject.removeAttribute("style"); }
  video?.parentElement?.classList.remove("marking");
  ["mocapCorrection", "mocapToLevel", "mocapPoseTools", "mocapPoseOptions",
    "mocapPoseStatus", "mocapApplyRig", "mocapNextPoseIssue"].forEach(id => {
      const el = $("#" + id); if (el) el.hidden = true;
    });
  $("#mocapPaint")?.classList.remove("active");
  $("#mocapErase")?.classList.remove("active");
  const overlay = $("#dzMocapSheet");
  if (overlay) {
    overlay.hidden = true;
    overlay.innerHTML = "";
    overlay.removeAttribute("viewBox"); overlay.removeAttribute("width"); overlay.removeAttribute("height");
    overlay.style.transform = "";
  }
  const status = $("#mocapStatus");
  if (status) status.textContent = "Importá una actuación para verla sincronizada con los cuadros.";
  if (closePanel) {
    const panel = $("#dzMocapPanel"); if (panel) panel.hidden = true;
    LOW.workspace?.panels?.hide?.("mocap");
  }
}
function dzMocapSync() {
  const video = $("#mocapVideo"), track = DZ.doc && DZ.doc.mocap;
  if (!video || !track || !track.source || !video.src || !video.duration) {
    dzMocapRenderSilhouette();
    return;
  }
  const t = Math.min(Math.max(0, track.timeAt(DZ.doc.frame, DZ.doc.scene.fps)), Math.max(0, video.duration - .001));
  if (Math.abs(video.currentTime - t) > .025) video.currentTime = t;
  dzMocapRenderSilhouette();
}
function dzMocapPoseStatus() {
  const track=DZ.doc?.mocap,options=$("#mocapPoseOptions"),status=$("#mocapPoseStatus"),apply=$("#mocapApplyRig"),nextPose=$("#mocapNextPoseIssue"),poseTools=$("#mocapPoseTools");
  if(!track||!LOW.animation.mocapPoseSequence){if(options)options.hidden=true;if(status)status.hidden=true;if(apply)apply.hidden=true;if(nextPose)nextPose.hidden=true;if(poseTools)poseTools.hidden=true;return null;}
  const interpolate=track.analysisOptions?.poseInterpolation!==false,sequence=LOW.animation.mocapPoseSequence(track,interpolate),report=LOW.animation.mocapPoseReport(track,sequence),contacts=LOW.animation.mocapFootContacts?.(sequence);
  const visible=report.observedFrames>0,missed=(track.poseAnalysis?.missedFrames||[]).length;if(options)options.hidden=!visible;if(status)status.hidden=!visible;if(apply)apply.hidden=!visible;
  if(nextPose)nextPose.hidden=!missed;if(poseTools)poseTools.hidden=!(visible||missed);
  if(status&&visible){const usable=Object.values(report.chainFrames).filter(Boolean).length,expanded=report.generatedFrames>report.observedFrames?` → ${report.generatedFrames} con completado`:"",origin=report.automaticFrames?` · ${report.automaticFrames} automáticos · ${report.manualFrames} revisados`:"",left=contacts?.ranges?.left?.length||0,right=contacts?.ranges?.right?.length||0,feet=left||right?` · apoyos ${left} izq./${right} der.`:"";
    status.textContent=`${report.observedJoints}/${report.totalJoints} articulaciones · ${report.observedFrames} cuadros con pose${expanded}${origin} · ${usable} cadenas utilizables${feet}`;}
  return {sequence,report,contacts};
}
function dzMocapIsIssue(data) {
  return !!data && !data.corrected && (!!data.occluded || (data.confidence != null && Number(data.confidence) < .45));
}
function dzMocapRenderSilhouette() {
  const canvas = $("#mocapSilhouette"), track = DZ.doc && DZ.doc.mocap;
  const frame = DZ.doc?.frame;
  const data = frame != null && track?.silhouetteAt?.(frame);
  const pose=frame != null&&track?.poseAt?.(frame);
  dzMocapPoseStatus();
  const poseMissing=frame!=null&&(track?.poseAnalysis?.missedFrames||[]).includes(frame);
  if (!canvas || (!data&&!pose&&!poseMissing)) {
    if (canvas) canvas.hidden = true;
    const tools=$("#mocapCorrection"); if(tools)tools.hidden=true;
    const toLevel=$("#mocapToLevel");if(toLevel)toLevel.hidden=true;
    dzMocapRenderCanvasGuide();
    return;
  }
  const source=track?.source||{},width=data?.width||Math.min(512,Math.max(192,source.width||192)),height=data?.height||Math.max(108,Math.round(width*(source.height||108)/(source.width||192)));
  canvas.width=width; canvas.height=height; canvas.hidden=false;
  const ctx=canvas.getContext("2d"),image=data?ctx.createImageData(data.width,data.height):null;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if(data&&LOW.animation.decodeMocapMask){const mask=LOW.animation.decodeMocapMask(data);for(let i=0,p=0;i<mask.length;i++,p+=4){image.data[p]=255;image.data[p+1]=74;image.data[p+2]=32;image.data[p+3]=mask[i];}ctx.putImageData(image,0,0);}
  if(pose?.joints){ctx.save();ctx.strokeStyle="#30cbbc";ctx.lineWidth=2;ctx.lineCap="round";const chains=[["nose","neck"],["left_shoulder","neck"],["neck","right_shoulder"],["left_shoulder","left_elbow"],["left_elbow","left_wrist"],["right_shoulder","right_elbow"],["right_elbow","right_wrist"],["neck","hips"],["hips","left_knee"],["left_knee","left_ankle"],["hips","right_knee"],["right_knee","right_ankle"]];
    chains.forEach(([a,b])=>{a=pose.joints[a];b=pose.joints[b];if(!a||!b)return;ctx.beginPath();ctx.moveTo(a.x*canvas.width,a.y*canvas.height);ctx.lineTo(b.x*canvas.width,b.y*canvas.height);ctx.stroke();});ctx.fillStyle="#30cbbc";ctx.strokeStyle="#081515";ctx.lineWidth=1.2;Object.values(pose.joints).forEach(j=>{if(!j)return;ctx.beginPath();ctx.arc(j.x*canvas.width,j.y*canvas.height,3.2,0,Math.PI*2);ctx.fill();ctx.stroke();});ctx.restore();}
  const tools=$("#mocapCorrection"); if(tools)tools.hidden=!data;
  const toLevel=$("#mocapToLevel");if(toLevel)toLevel.hidden=!data;
  const poseTools=$("#mocapPoseTools");if(poseTools)poseTools.hidden=false;
  const status=$("#mocapStatus"),confidence=Math.round(Math.max(0,Math.min(1,(data?.confidence??pose?.confidence)==null?1:Number(data?.confidence??pose?.confidence)||0))*100);
  if(status&&data){
    if(data.corrected)status.textContent=`Cuadro ${DZ.doc.frame} validado manualmente`;
    else if(data.occluded)status.textContent=`Cuadro ${DZ.doc.frame}: sujeto oculto o sin movimiento · corregí o validá la silueta`;
    else if(dzMocapIsIssue(data))status.textContent=`Cuadro ${DZ.doc.frame}: confianza ${confidence}% · revisá la silueta`;
    else status.textContent=`Cuadro ${DZ.doc.frame}: silueta estable · confianza ${confidence}%`;
  }else if(status&&pose)status.textContent=`Cuadro ${DZ.doc.frame}: cuerpo detectado · confianza ${confidence}%${pose.corrected?" · corregido manualmente":""}`;
  else if(status&&poseMissing)status.textContent=`Cuadro ${DZ.doc.frame}: no se detectó el cuerpo · colocá los puntos visibles manualmente`;
  dzMocapRenderCanvasGuide();
}
function dzMocapMaskDataUrl(data,color) {
  if(!data||!LOW.animation.decodeMocapMask)return null;const canvas=document.createElement("canvas");canvas.width=data.width;canvas.height=data.height;
  const ctx=canvas.getContext("2d"),image=ctx.createImageData(data.width,data.height),mask=LOW.animation.decodeMocapMask(data),rgb=color||[255,74,32];
  for(let i=0,p=0;i<mask.length;i++,p+=4){image.data[p]=rgb[0];image.data[p+1]=rgb[1];image.data[p+2]=rgb[2];image.data[p+3]=mask[i];}ctx.putImageData(image,0,0);return canvas.toDataURL("image/png");
}
function dzMocapRenderCanvasGuide() {
  const overlay=$("#dzMocapSheet"),design=$("#dzCanvas")?.querySelector(":scope > svg:not(#dzMocapSheet):not(#dzRigOverlay)"),track=DZ.doc&&DZ.doc.mocap;
  const data=track?.silhouetteAt?.(DZ.doc.frame),guide=$("#mocapGuide");
  if(!overlay||!design||!data||guide?.classList.contains("active")===false){if(overlay){overlay.hidden=true;overlay.innerHTML="";}return;}
  const size=dzSvgDocumentSize(design),url=dzMocapMaskDataUrl(data);if(!url){overlay.hidden=true;overlay.innerHTML="";return;}
  overlay.hidden=false;overlay.setAttribute("viewBox",`${size.x} ${size.y} ${size.width} ${size.height}`);overlay.setAttribute("width",size.width);overlay.setAttribute("height",size.height);
  overlay.style.transform=design.style.transform;overlay.innerHTML=`<image href="${url}" x="${size.x}" y="${size.y}" width="${size.width}" height="${size.height}" opacity=".42" preserveAspectRatio="none"/>`;
}
function dzMocapCommitMask(canvas,mask) {
  const track=DZ.doc&&DZ.doc.mocap,data=track?.silhouetteAt?.(DZ.doc.frame);
  if(!track||!data||!LOW.animation.encodeMocapMask)return;
  let minX=canvas.width,minY=canvas.height,maxX=-1,maxY=-1,count=0;
  for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){const q=y*canvas.width+x;if(mask[q]){count++;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}}
  track.setSilhouette(DZ.doc.frame,{width:canvas.width,height:canvas.height,runs:LOW.animation.encodeMocapMask(mask),coverage:count/mask.length,
    bounds:maxX<0?null:{x:minX/canvas.width,y:minY/canvas.height,w:(maxX-minX+1)/canvas.width,h:(maxY-minY+1)/canvas.height},corrected:true,
    confidence:1,occluded:false,components:count?1:0,keptComponents:count?1:0});
  DZ.doc.touch(); dzMocapRenderSilhouette();
}
function dzMocapCorrectionWire() {
  const canvas=$("#mocapSilhouette"),paint=$("#mocapPaint"),erase=$("#mocapErase"),brush=$("#mocapBrush"),guide=$("#mocapGuide"),toLevel=$("#mocapToLevel"),joint=$("#mocapJoint"),placeJoint=$("#mocapPlaceJoint"),deleteJoint=$("#mocapDeleteJoint"),applyRig=$("#mocapApplyRig"),poseInterpolation=$("#mocapPoseInterpolation"),footLock=$("#mocapFootLock"),keyTolerance=$("#mocapKeyTolerance"),validate=$("#mocapValidate"),nextIssue=$("#mocapNextIssue"),nextPoseIssue=$("#mocapNextPoseIssue");
  if(!canvas||canvas.dataset.correctorWired)return; canvas.dataset.correctorWired="1";
  let mode=null,drawing=false,mask=null,before=null;
  const activate=next=>{mode=next;paint?.classList.toggle("active",next==="paint");erase?.classList.toggle("active",next==="erase");canvas.classList.toggle("correcting",!!next);};
  paint.onclick=()=>activate(mode==="paint"?null:"paint"); erase.onclick=()=>activate(mode==="erase"?null:"erase");
  guide.onclick=()=>{guide.classList.toggle("active");dzMocapRenderCanvasGuide();};
  toLevel.onclick=()=>{const track=DZ.doc?.mocap;if(!track)return;const size=dzCurrentDocumentSize(),frames=Object.keys(track.silhouettes||{}).map(Number).filter(Number.isFinite).sort((a,b)=>a-b),items=[],empty=[];
    frames.forEach(frame=>{const data=track.silhouetteAt(frame),content=LOW.animation.mocapMaskSvgContent?.(data,size,{fill:"#282828",opacity:.68});if(content)items.push({frame,content});else empty.push(frame);});
    if(!items.length){dzSetStatus(" No se creó un nivel vacío: las máscaras no contienen al sujeto · usá Detectar cuerpo o elegí un fondo limpio y analizá otra vez");return;}
    const layer=DZ.doc.addReferenceSequence(items,"Rotoscopía");if(layer){dzBuildLayers();dzCanvasSet(DZ.doc.drawing?.content||"");dzTlFramesRender();const skipped=empty.length?` · ${empty.length} vacíos omitidos`:"";dzSetStatus(` Nivel de calco creado: ${items.length} siluetas visibles${skipped}`);}};
  let placingJoint=false;
  placeJoint.onclick=()=>{placingJoint=!placingJoint;placeJoint.classList.toggle("active",placingJoint);canvas.classList.toggle("placing-joint",placingJoint);activate(null);};
  const changeJoint=(name,value,label)=>{const track=DZ.doc?.mocap,frame=DZ.doc?.frame;if(!track||!frame)return;const previous=track.poseAt(frame),before={sample:previous?JSON.parse(JSON.stringify(previous)):null,missedFrames:[...(track.poseAnalysis?.missedFrames||[])]},joints=JSON.parse(JSON.stringify(previous?.joints||{}));if(value)joints[name]=value;else delete joints[name];
    if(Object.keys(joints).length)track.setPose(frame,joints,1,{source:"manual",corrected:true});else delete track.samples[frame];
    if(value&&Object.keys(joints).length>=2&&track.poseAnalysis?.missedFrames)track.poseAnalysis.missedFrames=track.poseAnalysis.missedFrames.filter(item=>Number(item)!==Number(frame));
    const current=track.poseAt(frame),after={sample:current?JSON.parse(JSON.stringify(current)):null,missedFrames:[...(track.poseAnalysis?.missedFrames||[])]};
    if(DZ.doc.history){const doc=DZ.doc;DZ.doc.history.push({label,domain:"mocap",before,after,apply:(_dir,next)=>{if(next.sample){const meta=Object.assign({},next.sample);delete meta.joints;delete meta.confidence;doc.mocap.setPose(frame,next.sample.joints,next.sample.confidence,meta);}else delete doc.mocap.samples[frame];if(doc.mocap.poseAnalysis)doc.mocap.poseAnalysis.missedFrames=[...next.missedFrames];doc.touch();if(doc.frame===frame)dzMocapRenderSilhouette();}});}DZ.doc.touch();dzMocapRenderSilhouette();};
  deleteJoint.onclick=()=>changeJoint(joint.value,null,"Quitar articulación de video");
  canvas.addEventListener("click",e=>{if(!placingJoint)return;e.preventDefault();e.stopImmediatePropagation();const r=canvas.getBoundingClientRect();changeJoint(joint.value,{x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height)),confidence:1},"Colocar articulación de video");placingJoint=false;placeJoint.classList.remove("active");canvas.classList.remove("placing-joint");});
  const syncPoseOptions=()=>{const track=DZ.doc?.mocap;if(!track)return;track.analysisOptions=Object.assign({},track.analysisOptions,{poseInterpolation:poseInterpolation?.checked!==false,footLock:footLock?.checked!==false,keyTolerance:+keyTolerance?.value||0});DZ.doc.touch();dzMocapPoseStatus();};
  if(poseInterpolation)poseInterpolation.onchange=syncPoseOptions;if(footLock)footLock.onchange=syncPoseOptions;if(keyTolerance)keyTolerance.oninput=syncPoseOptions;
  if(validate)validate.onclick=()=>{
    const track=DZ.doc?.mocap,frame=DZ.doc?.frame,current=track?.silhouetteAt?.(frame);if(!track||!frame||!current)return dzSetStatus(" No hay una silueta para validar en este cuadro");
    const before=JSON.parse(JSON.stringify(current)),after=Object.assign({},before,{corrected:true,confidence:1,occluded:false});track.setSilhouette(frame,after);
    if(DZ.doc.history){const doc=DZ.doc;DZ.doc.history.push({label:"Validar silueta",domain:"mocap",before,after:JSON.parse(JSON.stringify(after)),apply:(_dir,value)=>{doc.mocap.setSilhouette(frame,JSON.parse(JSON.stringify(value)));doc.touch();if(doc.frame===frame)dzMocapRenderSilhouette();}});}
    DZ.doc.touch();dzMocapRenderSilhouette();dzSetStatus(` Silueta F${frame} validada · Ctrl+Z revierte`);
  };
  if(nextIssue)nextIssue.onclick=()=>{
    const track=DZ.doc?.mocap;if(!track)return;const issues=Object.keys(track.silhouettes||{}).map(Number).filter(Number.isFinite).sort((a,b)=>a-b).filter(frame=>dzMocapIsIssue(track.silhouetteAt(frame)));
    if(!issues.length)return dzSetStatus(" No quedan siluetas de baja confianza por revisar");
    const target=issues.find(frame=>frame>DZ.doc.frame)||issues[0];DZ.doc.goTo(target);dzMocapRenderSilhouette();dzSetStatus(` Revisá la silueta F${target} · pintá, borrá o confirmá con ✓`);
  };
  if(nextPoseIssue)nextPoseIssue.onclick=()=>{const track=DZ.doc?.mocap,issues=(track?.poseAnalysis?.missedFrames||[]).map(Number).filter(Number.isFinite).sort((a,b)=>a-b);if(!issues.length)return dzSetStatus(" No quedan cuadros sin pose por revisar");const target=issues.find(frame=>frame>DZ.doc.frame)||issues[0];DZ.doc.goTo(target);dzMocapRenderSilhouette();dzSetStatus(` Pose faltante en F${target} · elegí una articulación y colocala sobre la referencia`);};
  if(applyRig)applyRig.onclick=async ()=>{
    const track=DZ.doc?.mocap,rig=DZ.doc?.scene?.rig;if(!track||!rig)return;if(!Object.keys(rig.nodes||{}).length)return dzSetStatus(" Colocá o construí un esqueleto antes de transferir movimiento");
    const size={width:DZ.doc.scene.width,height:DZ.doc.scene.height},prepared=LOW.animation.mocapPoseSequence(track,track.analysisOptions?.poseInterpolation!==false),contacts=LOW.animation.mocapFootContacts(prepared),motion=track.analysisOptions?.footLock===false?prepared:LOW.animation.stabilizeMocapFootContacts(prepared,contacts),rawSequence={};
    if(track.poseAnalysis)track.poseAnalysis.contacts=contacts;
    for(const [frame,sample] of Object.entries(motion)){const poses=LOW.animation.retargetHumanPose(sample,rig,size);if(Object.keys(poses).length)rawSequence[frame]=poses;}
    const rawKeys=Object.values(rawSequence).reduce((sum,poses)=>sum+Object.keys(poses).length,0),sequence=LOW.animation.reduceRigPoseSequence(rawSequence,track.analysisOptions?.keyTolerance??2);
    const frames=Object.keys(sequence),keys=Object.values(sequence).reduce((sum,poses)=>sum+Object.keys(poses).length,0);
    if(!frames.length)return dzSetStatus(" No hay pares de articulaciones suficientes para transferir");
    const reduction=rawKeys>keys?` (${rawKeys-keys} redundantes eliminadas)`:"";if(!(await dzConfirmModal(`Se crearán ${keys} claves en ${frames.length} cuadros${reduction}. El rig y sus pivotes no cambiarán. ¿Aplicar?`, { ok: "Aplicar" })))return;
    if(DZ.doc.setRigPoseSequence(sequence,"Retargeting desde video")){dzRigApplyLive(DZ.doc.frame);dzTimelineBadges();dzSetStatus(` Movimiento aplicado: ${keys} claves${reduction} · Ctrl+Z revierte todo`);}
  };
  const apply=e=>{if(!drawing||!mode||!mask)return;const r=canvas.getBoundingClientRect(),cx=(e.clientX-r.left)/r.width*canvas.width,cy=(e.clientY-r.top)/r.height*canvas.height,rad=+(brush?.value||8);
    for(let y=Math.max(0,Math.floor(cy-rad));y<Math.min(canvas.height,Math.ceil(cy+rad));y++)for(let x=Math.max(0,Math.floor(cx-rad));x<Math.min(canvas.width,Math.ceil(cx+rad));x++)if((x-cx)**2+(y-cy)**2<=rad**2)mask[y*canvas.width+x]=mode==="paint"?255:0;
    const ctx=canvas.getContext("2d"),image=ctx.createImageData(canvas.width,canvas.height);for(let i=0,p=0;i<mask.length;i++,p+=4){image.data[p]=255;image.data[p+1]=74;image.data[p+2]=32;image.data[p+3]=mask[i];}ctx.putImageData(image,0,0);};
  canvas.addEventListener("pointerdown",e=>{if(!mode)return;e.preventDefault();const data=DZ.doc?.mocap?.silhouetteAt?.(DZ.doc.frame);if(!data)return;before=JSON.parse(JSON.stringify(data));mask=LOW.animation.decodeMocapMask(data);drawing=true;canvas.setPointerCapture?.(e.pointerId);apply(e);});
  canvas.addEventListener("pointermove",apply);
  const finish=()=>{if(!drawing)return;drawing=false;const frame=DZ.doc.frame;dzMocapCommitMask(canvas,mask);const after=JSON.parse(JSON.stringify(DZ.doc.mocap.silhouetteAt(frame)));
    if(DZ.doc.history&&JSON.stringify(before)!==JSON.stringify(after)){const doc=DZ.doc;DZ.doc.history.push({label:"Corregir silueta",domain:"mocap",before,after,apply:(_dir,value)=>{doc.mocap.setSilhouette(frame,JSON.parse(JSON.stringify(value)));doc.touch();if(doc.frame===frame)dzMocapRenderSilhouette();}});}
    mask=null;before=null;};
  canvas.addEventListener("pointerup",finish);canvas.addEventListener("pointercancel",finish);
}
function dzMocapRenderSubject() {
  const video=$("#mocapVideo"), box=$("#mocapSubjectBox"), track=DZ.doc&&DZ.doc.mocap;
  if(!video||!box||!track?.subjectRegion){if(box)box.hidden=true;return;}
  const r=track.subjectRegion, vr=video.getBoundingClientRect(), wrap=video.parentElement.getBoundingClientRect();
  box.hidden=false; box.style.left=(vr.left-wrap.left+r.x*vr.width)+"px"; box.style.top=(vr.top-wrap.top+r.y*vr.height)+"px";
  box.style.width=(r.w*vr.width)+"px"; box.style.height=(r.h*vr.height)+"px";
}
function dzMocapWire() {
  const input = $("#mocapVideoFile"), open = $("#mocapImport"), analyze = $("#mocapAnalyze"), detectPose=$("#mocapDetectPose"), subject=$("#mocapSubject"), background=$("#mocapBackground");
  const video = $("#mocapVideo"), status = $("#mocapStatus");
  if (!input) return;
  const panel=$("#dzMocapPanel"),close=$("#dzMocapClose");
  if(close&&!close.dataset.wired){close.dataset.wired="1";close.onclick=()=>{if(panel)panel.hidden=true;LOW.workspace?.panels?.hide?.("mocap");};}
  if(panel&&!panel.dataset.wheelWired){panel.dataset.wheelWired="1";panel.addEventListener("wheel",e=>{if(!e.target.closest?.('input[type="number"]'))return;e.preventDefault();e.stopPropagation();panel.scrollTop+=e.deltaY;},{passive:false});}
  dzMocapCorrectionWire();
  const threshold=$("#mocapThreshold"),cleanup=$("#mocapCleanup"),poseConfidence=$("#mocapPoseConfidence"),poseInterpolation=$("#mocapPoseInterpolation"),footLock=$("#mocapFootLock"),keyTolerance=$("#mocapKeyTolerance");
  const current=DZ.doc?.mocap?.analysisOptions;if(current){threshold.value=current.threshold||54;cleanup.value=current.cleanup||4;if(poseConfidence)poseConfidence.value=current.poseConfidence??.45;if(poseInterpolation)poseInterpolation.checked=current.poseInterpolation!==false;if(footLock)footLock.checked=current.footLock!==false;if(keyTolerance)keyTolerance.value=current.keyTolerance??2;}dzMocapPoseStatus();
  if(input.dataset.wired)return;
  input.dataset.wired = "1";
  const syncOptions=()=>{const track=dzMocapTrack();if(!track)return;track.analysisOptions=Object.assign({},track.analysisOptions,{threshold:+threshold.value||54,cleanup:+cleanup.value||4,poseConfidence:+poseConfidence?.value||.45,poseInterpolation:poseInterpolation?.checked!==false,keyTolerance:+keyTolerance?.value||0});DZ.doc.touch();};
  threshold.oninput=syncOptions;cleanup.oninput=syncOptions;if(poseConfidence)poseConfidence.oninput=syncOptions;
  open.onclick = () => input.click();
  if(background)background.onclick=()=>{const track=dzMocapTrack();if(!track||!video.src||!video.duration)return dzSetStatus(" Importá primero un video");const time=Math.max(0,Math.min(video.duration-.001,video.currentTime||0));track.analysisOptions=Object.assign({},track.analysisOptions,{backgroundTime:time,backgroundLocked:true});DZ.doc.touch();status.textContent=`Fondo limpio fijado en ${time.toFixed(2)} s · ahora extraé las siluetas`;dzSetStatus(" Cuadro de fondo guardado para separar mejor al personaje");};
  input.onchange = () => {
    const file = input.files && input.files[0]; input.value = "";
    if (!file) return;
    if (DZ.mocapObjectUrl) URL.revokeObjectURL(DZ.mocapObjectUrl);
    DZ.mocapObjectUrl = URL.createObjectURL(file);
    video.src = DZ.mocapObjectUrl; video.hidden = false;
    video.onloadedmetadata = () => {
      const track = dzMocapTrack(); if (!track) return;
      track.setSource({ name: file.name, duration: video.duration,
        width: video.videoWidth, height: video.videoHeight });
      DZ.doc.touch(); dzMocapSync();
      threshold.value=track.analysisOptions?.threshold||54;cleanup.value=track.analysisOptions?.cleanup||4;
      dzMocapRenderSubject();
      status.textContent = `${file.name} · ${video.videoWidth}×${video.videoHeight} · ${video.duration.toFixed(1)} s · sincronizado`;
    };
  };
  subject.onclick=()=>{
    if(!video.src)return dzSetStatus(" Importá primero un video");
    const wrap=video.parentElement; wrap.classList.add("marking"); subject.classList.add("active");
    status.textContent="Arrastrá un rectángulo sobre la persona que querés seguir";
    let start=null;
    const point=e=>{const r=video.getBoundingClientRect();return{x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))};};
    const down=e=>{e.preventDefault();start=point(e);video.setPointerCapture?.(e.pointerId);};
    const move=e=>{if(!start)return;const p=point(e),track=dzMocapTrack();track.setSubjectRegion({x:Math.min(start.x,p.x),y:Math.min(start.y,p.y),w:Math.abs(p.x-start.x),h:Math.abs(p.y-start.y)});dzMocapRenderSubject();};
    const up=e=>{if(!start)return;move(e);start=null;wrap.classList.remove("marking");subject.classList.remove("active");video.removeEventListener("pointerdown",down);video.removeEventListener("pointermove",move);video.removeEventListener("pointerup",up);video.removeEventListener("pointercancel",up);DZ.doc.touch();status.textContent="Sujeto marcado · la silueta y el cuerpo se analizarán solamente en esa región";};
    video.addEventListener("pointerdown",down);video.addEventListener("pointermove",move);video.addEventListener("pointerup",up);video.addEventListener("pointercancel",up);
  };
  if(detectPose)detectPose.onclick=async()=>{
    if(DZ.mocapAbort){DZ.mocapAbort.abort();return;}const track=DZ.doc?.mocap;if(!track?.source)return dzSetStatus(" Importá primero un video de actuación");const engine=LOW.animation.mocapEngines.get("mediapipe-pose");if(!engine)return dzSetStatus(" No se cargó el detector corporal local");
    DZ.mocapAbort=new AbortController();detectPose.textContent="Cancelar";detectPose.classList.add("danger");analyze.disabled=true;track.status="processing";status.textContent="Preparando el detector corporal local…";
    try{await engine.analyze(track,video,{signal:DZ.mocapAbort.signal,onProgress:(p,f,last,detected,missed)=>{status.textContent=`Detectando cuerpo… ${Math.round(p*100)}% · cuadro ${f}/${last} · ${detected} encontrados · ${missed} para revisar`;}});DZ.doc.touch();dzMocapRenderSilhouette();const report=track.poseAnalysis||{},execution=report.execution==="worker"?" · proceso en segundo plano":" · modo compatible",semantic=report.semantic?` · ${report.semantic} siluetas semánticas`:"";status.textContent=`${report.detected||0} poses detectadas · ${report.missed||0} cuadros sin cuerpo · ${report.retained||0} correcciones conservadas${semantic}${execution}`;dzSetStatus(` Captura corporal terminada: ${report.detected||0} cuadros detectados`);}
    catch(error){if(error.name==="AbortError"){track.status=Object.keys(track.samples||{}).length?"tracked":"reference";status.textContent="Detección cancelada · se conservaron todas las poses anteriores";dzSetStatus(" Captura corporal cancelada sin perder datos");}else{track.status="error";status.textContent="Falló la detección corporal: "+(error.message||error);dzSetStatus(" No se pudo iniciar el detector corporal local");}}
    finally{DZ.mocapAbort=null;detectPose.textContent="Detectar cuerpo";detectPose.classList.remove("danger");analyze.disabled=false;}
  };
  analyze.onclick = async () => {
    if(DZ.mocapAbort){DZ.mocapAbort.abort();return;}
    const track = DZ.doc && DZ.doc.mocap;
    if (!track || !track.source) return dzSetStatus(" Importá primero un video de actuación");
    const id = "local-motion-silhouette", engine = LOW.animation.mocapEngines.get(id);
    if (!engine) return dzSetStatus(" No se cargó el analizador local");
    DZ.mocapAbort=new AbortController();analyze.textContent="Cancelar";analyze.classList.add("danger");if(detectPose)detectPose.disabled=true; track.status = "processing"; status.textContent = "Extrayendo siluetas localmente… 0%";
    try { await engine.analyze(track, video,{signal:DZ.mocapAbort.signal,onProgress:(p,f,last)=>{status.textContent=`Extrayendo siluetas… ${Math.round(p*100)}% · cuadro ${f}/${last}`;}});
      track.engine = id; track.status = "tracked"; DZ.doc.touch(); dzMocapRenderSilhouette();
      const count=Object.keys(track.silhouettes||{}).length,usable=Object.values(track.silhouettes||{}).filter(item=>LOW.animation.mocapMaskStats?.(item).usable).length,issues=Object.values(track.silhouettes||{}).filter(dzMocapIsIssue).length;
      status.textContent=usable?`${usable}/${count} siluetas visibles · ${issues} cuadro${issues===1?"":"s"} para revisar`:`No se encontró una silueta visible · marcá al sujeto y usá Detectar cuerpo`;
      dzSetStatus(usable?` Captura terminada: ${usable} siluetas visibles · ${issues} para revisar`:` El análisis no encontró al sujeto: no se generarán cuadros blancos`); }
    catch (err) {if(err.name==="AbortError"){track.status=Object.keys(track.silhouettes||{}).length?"tracked":"reference";status.textContent="Análisis cancelado · se conservaron los resultados anteriores";dzSetStatus(" Captura cancelada sin perder datos");}else{track.status = "error"; status.textContent = "Falló el análisis: " + (err.message || err);}}
    finally { DZ.mocapAbort=null;analyze.textContent="Extraer siluetas";analyze.classList.remove("danger");if(detectPose)detectPose.disabled=false; }
  };
}

async function dzMocapOpen() {
  await dzDocInit();
  if (!DZ.anim) await dzAnimToggle();
  dzPanelDockSetup();
  const panel = $("#dzMocapPanel");
  if (panel) {
    panel.hidden = false;
    LOW.workspace?.panels?.show?.("mocap");
    DZ.panelDock?.update?.();
  }
  dzMocapWire();
  dzMocapSync();
  dzSetStatus(" Motion Capture independiente: importá una actuación; Cut-out sólo interviene al aplicar el movimiento a un rig");
}
