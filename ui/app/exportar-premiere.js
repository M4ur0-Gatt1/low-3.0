/* ══ XML PARA PREMIERE: la animación y su audio, en sincro ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ── XML para Premiere: la animación y su audio, en sincro, del otro lado ──
   GIF, PNG y spritesheet son para MIRAR. Cuando el trabajo sigue en montaje
   hace falta que la animación entre a la línea de tiempo del editor con su
   audio ya calzado, y eso es un XML de FCP7 (`xmeml`) — lo que Premiere,
   Resolve y Final Cut importan sin plugins.

   Se escribe TODO junto: cuadros, audio y XML en la misma carpeta. El audio
   sale como WAV desde el buffer decodificado porque el navegador nunca nos dio
   el archivo original; escribirlo al lado del XML es lo que evita que el
   montaje arranque pidiendo relinkear. */
async function dzExportPremiere(pngs, fps, cuadros, destino) {
  if (!api || !api.export_premiere)
    return dzSetStatus("Esta versión de LOW no puede escribir el XML — reiniciá la app");
  const escena = DZ.doc.scene;
  const nombre = (escena.name || "secuencia").replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "") || "secuencia";   // MISMA regla que export_premiere en main.py (que hace strip("_")): si divergen, el XML nombra archivos que no existen
  const archivos = pngs.map((_, i) => `${nombre}_${String(i + 1).padStart(4, "0")}.png`);
  const pista = DZ.doc.audio;
  let audio = null, wav = null;
  if (pista && pista.buffer && LOW.animation.audioBufferAWav) {
    const crudo = LOW.animation.audioBufferAWav(pista.buffer);
    if (crudo) {
      wav = dzBytesABase64(crudo);
      audio = { file: "audio.wav", offsetFrames: pista.offset || 0,
        durationFrames: Math.max(1, Math.round(pista.duracionFrames || pngs.length)) };
    }
  }
  const xml = LOW.animation.premiereXML({
    name: escena.name || "LOW", fps, width: escena.width, height: escena.height,
    frames: archivos, audio,
  });
  dzSetStatus("Escribiendo la carpeta para Premiere…");
  const r = await api.export_premiere(dzRutaDeSalida(DZ), pngs, xml, wav, nombre, destino?.path);
  if (!r || r.error) return dzSetStatus("No pude escribir el XML: " + ((r && r.error) || ""));
  dzSetStatus(`XML listo en ${r.path} · ${r.frames} cuadros a ${fps} fps` +
    (r.audio ? " con audio" : " sin audio (la escena no tiene ninguno cargado)") +
    " · importalo desde Archivo → Importar de Premiere");
  return true;
}
/** Bytes a base64 sin pasar por un blob: el puente recibe texto. */
function dzBytesABase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binario = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binario += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}

async function dzDoExportDoc(kind, destino) {
  dzDocCommit();
  const cuadros = dzExportCuadros();
  if (!cuadros.length) return dzSetStatus("No hay cuadros para exportar");
  const throughCam = dzHasCam();
  const pngs = [];
  for (let i = 0; i < cuadros.length; i++) {
    const f = cuadros[i];
    const txt = await dzExportCuadroSvgListo(f, throughCam);   // export-cuadros.js: el MISMO cuadro que la vista previa (cámara AE: render 3D)
    const du = await dzSvgToPng(txt, kind === "sheet" ? 512 : kind === "gif" ? 1080 : kind === "whatsapp" ? 720 : Math.max(DZ.doc?.scene?.width || 1080, DZ.doc?.scene?.height || 1080));   // MP4/PNG/Premiere a la resolución del DOCUMENTO (salía 1080×608 de un 1920×1080); el GIF, topeado para compartir
    if (du) pngs.push(du);
    dzSetStatus("Rasterizando" + (throughCam ? " por c\u00e1mara" : "") +
      "\u2026 " + (i + 1) + "/" + cuadros.length);
  }
  if (!pngs.length) return dzSetStatus("No pude rasterizar ning\u00fan cuadro");
  const fps = Math.max(1, Math.min(60, +$("#tlFps").value || DZ.doc.scene.fps || 12));
  if (kind === "sheet") return dzExportSpritesheet(pngs, fps, destino);
  if (kind === "premiere") return dzExportPremiere(pngs, fps, cuadros, destino);
  dzSetStatus({ mp4: "Codificando MP4 con ffmpeg\u2026", webm: "Codificando WebM\u2026", whatsapp: "Armando el video para WhatsApp\u2026",
                gif: "Armando el GIF\u2026" }[kind] || "Guardando la secuencia\u2026");
  const r = await api.export_anim(dzRutaDeSalida(DZ), pngs, fps, kind, destino?.path, destino?.nombre);   // la del .low, no la del .svg suelto
  const detalle = { mp4: " (MP4 a " + fps + " fps)", webm: " (WebM a " + fps + " fps)", whatsapp: " (para WhatsApp: " + ((r && r.segundos) || "?") + " s en bucle)",
                    gif: " (GIF a " + fps + " fps)" }[kind] || " (" + pngs.length + " PNGs)";
  dzSetStatus(r && r.error ? r.error
    : "Exportado " + ((r && r.path) || "export/") + detalle + " \u00b7 " +
      pngs.length + " cuadros (F" + cuadros[0] + " a F" + cuadros.at(-1) + ")" + dzExportAvisoFaltantes(pngs.length, cuadros.length));
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
}

/** La grilla del spritesheet, compartida por los dos caminos. */
async function dzExportSpritesheet(pngs, fps, destino) {
  const imgs = await Promise.all(pngs.map(du => new Promise(res => {
    const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = du;
  })));
  const ok = imgs.filter(Boolean);
  if (!ok.length) return dzSetStatus("No pude armar el spritesheet");
  const cols = Math.ceil(Math.sqrt(ok.length)), rows = Math.ceil(ok.length / cols);
  const fw = ok[0].naturalWidth, fh = ok[0].naturalHeight;
  const c = document.createElement("canvas"); c.width = cols * fw; c.height = rows * fh;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
  ok.forEach((im, i) => ctx.drawImage(im, (i % cols) * fw, Math.floor(i / cols) * fh, fw, fh));
  const r = await api.export_anim(dzRutaDeSalida(DZ), [c.toDataURL("image/png")], fps, "sheet", destino?.path, destino?.nombre);
  dzSetStatus(r && r.error ? r.error
    : "Spritesheet exportado (" + cols + "\u00d7" + rows + ") \u00b7 " + ((r && r.path) || "export/"));
  try { S.tree = (await api.refresh_tree()).tree; renderTree(); } catch (e) { /* */ }
}
