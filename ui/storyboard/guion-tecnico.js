/* ══════════════════════════════════════════════════════════════════════════
   DEL GUION AL GUION TÉCNICO Y AL STORYBOARD (el modelo)

   Pedido de Mauro (dic-2026): «que yo le suba un guion y arme un guion técnico
   y un storyboard. No necesariamente las ilustraciones, pero sí las páginas,
   con la descripción de qué va en cada página».

   Un GUION TÉCNICO es la lista de planos: por escena, cada plano con su tipo
   (la misma escala del generador de tomas, shot-model.js), el ángulo, el
   movimiento de cámara, lo que pasa, el diálogo, el sonido, la duración y la
   transición. De ahí sale un panel de storyboard por plano.

   Dos caminos llegan al mismo objeto:
     · `desglosar(texto)`: sin IA. Lee el guion (encabezados INT./EXT. o
       «ESCENA 3», personajes en mayúsculas, transiciones, Fountain) y arma un
       borrador: un plano general para abrir cada escena, uno por acción y uno
       por réplica. Es un punto de partida para corregir, no una puesta.
     · `normalizar(datos)`: lo que devuelve la IA (main.py `guion_tecnico`,
       guion_archivo.py), pasado en limpio: nombres de plano en cualquier
       forma («PG», «plano general», «wide shot») a la escala de LOW, ángulos,
       duraciones con tope.

   Lo de acá no toca la página ni el documento: lo usa el panel
   (panels/guion-panel.js) y lo prueban en Node (tools/run_guion_tecnico_tests.js).

   @module storyboard/guion-tecnico
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const storyboard = LOW.storyboard = LOW.storyboard || {};

  /* La escala de planos y los ángulos de LOW (iguales a shot-model.js, que en
     Node puede no estar cargado). */
  const TIPOS = [
    ["gran-plano-general", "Gran plano general", "GPG"],
    ["plano-general", "Plano general", "PG"],
    ["plano-entero", "Plano entero", "PE"],
    ["plano-americano", "Plano americano", "PA"],
    ["plano-medio", "Plano medio", "PM"],
    ["primer-plano", "Primer plano", "PP"],
    ["primerisimo-primer-plano", "Primerísimo primer plano", "PPP"],
  ];
  const ANGULOS = [["nivel", "A nivel"], ["picado", "Picado"], ["contrapicado", "Contrapicado"]];
  const nombreTipo = (id) => (TIPOS.find((t) => t[0] === id) || TIPOS[4])[1];
  const siglaTipo = (id) => (TIPOS.find((t) => t[0] === id) || TIPOS[4])[2];
  const nombreAngulo = (id) => (ANGULOS.find((a) => a[0] === id) || ANGULOS[0])[1];

  const DURACION_MIN = 0.5, DURACION_MAX = 120;
  const texto = (v) => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim();
  const sinAcentos = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const palabras = (s) => (texto(s).match(/\S+/g) || []).length;
  const medio = (v) => Math.round(v * 2) / 2;

  /** Un nombre de plano en cualquier forma, a la escala de LOW. `detalle`
   *  avisa si era un plano detalle o un inserto (LOW lo dibuja como PPP). */
  function tipoDePlano(v) {
    const t = sinAcentos(String(v || "")).toLowerCase().replace(/[._-]/g, " ").replace(/\s+/g, " ").trim();
    if (!t) return { tipo: "plano-medio", detalle: false };
    if (TIPOS.some((x) => x[0] === t.replace(/ /g, "-"))) return { tipo: t.replace(/ /g, "-"), detalle: false };
    const es = (re) => re.test(t);
    if (es(/\bgran plano general\b|\bgpg\b|extreme (long|wide)|establishing|\bels\b|\bxls\b/)) return { tipo: "gran-plano-general", detalle: false };
    if (es(/plano detalle|\bpd\b|\binserto?\b|\binsert\b|\bdetalle\b|extreme close/)) return { tipo: "primerisimo-primer-plano", detalle: !es(/primerisimo|\bppp\b/) };
    if (es(/primerisimo|\bppp\b|\becu\b|\bxcu\b/)) return { tipo: "primerisimo-primer-plano", detalle: false };
    if (es(/primer plano|\bpp\b|close ?up|\bcu\b|\bmcu\b/)) return { tipo: "primer-plano", detalle: false };
    if (es(/americano|\bpa\b|cowboy|medium long|\bmls\b|3\/4|tres cuartos/)) return { tipo: "plano-americano", detalle: false };
    if (es(/plano entero|\bpe\b|full shot|\bfs\b|cuerpo entero/)) return { tipo: "plano-entero", detalle: false };
    if (es(/plano general|\bpg\b|long shot|\bls\b|wide|abierto/)) return { tipo: "plano-general", detalle: false };
    if (es(/medio|\bpm\b|\bpmc\b|\bpml\b|medium|\bms\b/)) return { tipo: "plano-medio", detalle: false };
    return { tipo: "plano-medio", detalle: false };
  }
  /** Un ángulo en cualquier forma. `nota` guarda el que LOW no tiene
   *  (cenital, nadir, holandés) para que no se pierda. */
  function anguloDe(v) {
    const t = sinAcentos(String(v || "")).toLowerCase().trim();
    const nota = /cenital|nadir|holandes|aberrante|dutch|overhead|cabeza abajo/.test(t) ? texto(v) : "";
    if (/contrapicad|nadir|low angle|contra ?picado/.test(t)) return { angulo: "contrapicado", nota };
    if (/picad|cenital|high angle|overhead|top/.test(t)) return { angulo: "picado", nota };
    return { angulo: "nivel", nota };
  }
  function duracion(v, porDefecto) {
    let n = typeof v === "number" ? v : parseFloat(String(v == null ? "" : v).replace(",", "."));
    if (/\bmin/.test(String(v))) n *= 60;
    if (!Number.isFinite(n) || n <= 0) n = porDefecto;
    return Math.max(DURACION_MIN, Math.min(DURACION_MAX, medio(n)));
  }
  /** Cuánto dura leer una acción o decir una réplica, en segundos. */
  const durAccion = (s) => Math.max(2, medio(palabras(s) / 2.5));
  const durDialogo = (s) => Math.max(1.5, medio(palabras(s) / 2.6 + 0.5));

  /* ── leer el guion ───────────────────────────────────────────────────── */

  const RE_ESCENA = /^(?:\d+[.)]?\s+)?(?:escena|esc\.?|scene)\s*\d+\b|^(?:\d+[.)]?\s+)?(?:int|ext|int\.?\s*\/\s*ext|ext\.?\s*\/\s*int|i\/e)[.\s:-]/i;
  const RE_TRANSICION = /^(?:>\s*)?(corte a|corte|corte directo|fundido(?: a negro| encadenado| desde negro)?|encadenado|encadena a|disuelve a|barrido|cut to|smash cut to|fade (?:in|out|to black)|dissolve to)\s*[:.]?$|^[A-ZÁÉÍÓÚÑ ]+ A:$/i;
  const RE_PARENTESIS = /^\(.*\)$/;
  /** Un nombre de personaje: corto, en mayúsculas, quizás con (V.O.), (OFF)… */
  function esPersonaje(linea) {
    const l = linea.trim();
    if (l.startsWith("@")) return true;                       // Fountain: personaje forzado
    if (l.length > 42 || /[.!?:;,]$/.test(l.replace(/\s*\(.*\)\s*$/, ""))) return false;
    const base = l.replace(/\s*\((?:v\.?\s*o\.?|o\.?\s*s\.?|off|cont'?d?|cont\.?|continúa|continua|en off|voz en off)\)\s*/gi, "").replace(/\^$/, "").trim();
    if (!base || !/[A-ZÁÉÍÓÚÑ]/.test(base)) return false;
    return base === base.toUpperCase() && /^[A-ZÁÉÍÓÚÜÑ0-9 .'#-]+$/.test(base) && palabras(base) <= 4;
  }

  /** El guion como lista de elementos: escena, accion, dialogo, transicion. */
  function elementos(fuente) {
    const lineas = String(fuente || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\t/g, " ")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\[\[[\s\S]*?\]\]/g, "")   // Fountain: comentarios y notas
      .split("\n").map((l) => l.replace(/\s+$/, ""));
    const out = [];
    let i = 0;
    const vacia = (k) => k >= lineas.length || !lineas[k].trim();
    while (i < lineas.length) {
      const l = lineas[i].trim();
      if (!l || /^(?:title|titulo|título|author|autor|credit|draft date|contact)\s*:/i.test(l) && i < 12 && !out.length) { i++; continue; }
      if (/^={3,}$|^#/.test(l)) { i++; continue; }            // Fountain: salto de página y secciones
      if (/^\.[^.]/.test(l) || RE_ESCENA.test(l)) { out.push({ tipo: "escena", texto: l.replace(/^\./, "").trim() }); i++; continue; }
      if (RE_TRANSICION.test(l) && vacia(i + 1)) { out.push({ tipo: "transicion", texto: l.replace(/^>\s*/, "").replace(/[:.]$/, "").trim() }); i++; continue; }
      if (esPersonaje(l) && !vacia(i + 1) && !RE_ESCENA.test(lineas[i + 1].trim())) {
        const personaje = l.replace(/^@/, "").replace(/\s*\^$/, "").trim();
        const partes = [], acotaciones = [];
        i++;
        while (i < lineas.length && lineas[i].trim()) {
          const d = lineas[i].trim();
          if (RE_PARENTESIS.test(d)) acotaciones.push(d.slice(1, -1).trim()); else partes.push(d);
          i++;
        }
        out.push({ tipo: "dialogo", personaje, texto: texto(partes.join(" ")), acotacion: acotaciones.join("; ") });
        continue;
      }
      // acción: hasta la próxima línea vacía
      const partes = [];
      while (i < lineas.length && lineas[i].trim()) {
        const a = lineas[i].trim();
        if (partes.length && (RE_ESCENA.test(a) || /^\.[^.]/.test(a))) break;
        partes.push(a.replace(/^!/, "")); i++;
      }
      out.push({ tipo: "accion", texto: texto(partes.join(" ")) });
    }
    return out;
  }

  /** El título de la portada («Título: …», o «Title:» en Fountain). */
  function tituloDe(fuente) {
    const m = /^\s*(?:title|titulo|título)\s*:\s*(.+)$/im.exec(String(fuente || "").split(/\n\s*\n/).slice(0, 3).join("\n"));
    return m ? texto(m[1].replace(/[_*]/g, "")) : "";
  }

  /** El plano que pide una acción, por lo que cuenta. */
  function planoParaAccion(s, primero) {
    const t = sinAcentos(s).toLowerCase();
    if (/\b(paisaje|ciudad|horizonte|cielo|multitud|el pueblo|la calle vacia|vista aerea|amanece|anochece)\b/.test(t)) return "gran-plano-general";
    if (primero) return "plano-general";
    if (/\b(sus? manos?|la mano|el objeto|la carta|la llave|el reloj|el boton|la foto|el papel|un detalle|sus dedos)\b/.test(t)) return "primerisimo-primer-plano";
    if (/\b(sus ojos|la mirada|su rostro|su cara|una lagrima|sonrie|llora|frunce)\b/.test(t)) return "primer-plano";
    if (/\b(corre|camina|entra|sale|cruza|baila|salta|se levanta|cae|huye|avanza)\b/.test(t)) return "plano-entero";
    return "plano-medio";
  }
  const oraciones = (s) => (texto(s).match(/[^.!?…]+[.!?…]+["»”)]*|[^.!?…]+$/g) || []).map(texto).filter(Boolean);

  /** EL DESGLOSE SIN IA. `detalle`: "menos" junta réplicas seguidas, "mas"
   *  parte las acciones largas en una toma por oración. */
  function desglosar(fuente, opciones = {}) {
    const detalle = opciones.detalle || "normal";
    const els = elementos(fuente);
    const escenas = [];
    let escena = null, previo = null;
    const nueva = (encabezado) => { escena = { numero: escenas.length + 1, encabezado: encabezado || "", planos: [] }; escenas.push(escena); previo = null; };
    const plano = (p) => {
      if (!escena) nueva("");
      const pl = Object.assign({ numero: escena.planos.length + 1, tipo: "plano-medio", angulo: "nivel", movimiento: "Fijo",
        accion: "", personaje: "", dialogo: "", sonido: "", duracion: 2, transicion: "", notas: "" }, p);
      escena.planos.push(pl); return pl;
    };
    for (const e of els) {
      if (e.tipo === "escena") { nueva(e.texto); continue; }
      if (e.tipo === "transicion") {
        const ult = escena && escena.planos[escena.planos.length - 1];
        if (ult) ult.transicion = e.texto; continue;
      }
      if (!escena) nueva("");
      if (e.tipo === "accion") {
        const trozos = detalle === "mas" && oraciones(e.texto).length > 1 ? oraciones(e.texto) : [e.texto];
        for (const t of trozos) {
          const primero = !escena.planos.length;
          plano({ tipo: planoParaAccion(t, primero), accion: t, duracion: durAccion(t),
            notas: primero ? "Plano de situación" : "" });
        }
        previo = null; continue;
      }
      // diálogo: en «menos», las réplicas seguidas van en un solo plano
      const ult = escena.planos[escena.planos.length - 1];
      if (detalle === "menos" && previo === "dialogo" && ult) {
        ult.dialogo += "\n" + e.personaje + ": " + e.texto;
        ult.duracion = Math.min(DURACION_MAX, medio(ult.duracion + durDialogo(e.texto)));
        if (ult.personaje !== e.personaje) { ult.tipo = "plano-medio"; ult.notas = "Plano de dos"; }
        continue;
      }
      // contraplano: la réplica de otro personaje justo después de una réplica
      const contraplano = previo === "dialogo" && ult && ult.personaje && ult.personaje !== e.personaje;
      plano({ tipo: "primer-plano", personaje: e.personaje, dialogo: e.texto, accion: e.acotacion ? "(" + e.acotacion + ")" : "",
        duracion: durDialogo(e.texto), notas: contraplano ? "Contraplano de " + ult.personaje : "" });
      previo = "dialogo";
    }
    // una escena sin planos (sólo encabezado) no sirve
    const llenas = escenas.filter((x) => x.planos.length);
    llenas.forEach((x, k) => { x.numero = k + 1; });
    return { titulo: texto(opciones.titulo || tituloDe(fuente)), origen: "desglose", escenas: llenas };
  }

  /* ── lo que devuelve la IA, en limpio ─────────────────────────────────── */

  const lista = (v) => (Array.isArray(v) ? v : []);
  const primero = (o, ...claves) => { for (const k of claves) if (o && o[k] != null && o[k] !== "") return o[k]; return ""; };

  /** Acepta los nombres de campo más probables, en castellano o inglés. */
  function normalizar(datos, opciones = {}) {
    const d = datos && typeof datos === "object" ? (datos.guion && typeof datos.guion === "object" ? datos.guion : datos) : {};
    const escenas = [];
    for (const e of lista(d.escenas || d.scenes)) {
      const planos = [];
      for (const p of lista(e && (e.planos || e.shots || e.tomas))) {
        if (!p || typeof p !== "object") continue;
        const tp = tipoDePlano(primero(p, "tipo", "plano", "tipo_de_plano", "encuadre", "shot", "type", "size"));
        const an = anguloDe(primero(p, "angulo", "ángulo", "angle"));
        const notas = [texto(primero(p, "notas", "notes", "observaciones")),
          tp.detalle ? "Plano detalle" : "", an.nota ? "Ángulo: " + an.nota : ""].filter(Boolean).join(" · ");
        const accion = texto(primero(p, "accion", "acción", "descripcion", "descripción", "action", "description"));
        const dialogo = String(primero(p, "dialogo", "diálogo", "dialogue", "dialog") || "").trim();
        planos.push({ numero: planos.length + 1, tipo: tp.tipo, angulo: an.angulo,
          movimiento: texto(primero(p, "movimiento", "movimiento_de_camara", "camara", "cámara", "movement", "camera")) || "Fijo",
          accion, personaje: texto(primero(p, "personaje", "personajes", "character")), dialogo,
          sonido: texto(primero(p, "sonido", "audio", "sound", "musica", "música")),
          duracion: duracion(primero(p, "duracion", "duración", "duracion_seg", "segundos", "duration", "seconds"),
            dialogo ? durDialogo(dialogo) : durAccion(accion)),
          transicion: texto(primero(p, "transicion", "transición", "transition")), notas });
      }
      if (!planos.length) continue;
      escenas.push({ numero: escenas.length + 1, encabezado: texto(primero(e, "encabezado", "titulo", "título", "heading", "slugline", "lugar")),
        planos });
    }
    return { titulo: texto(primero(d, "titulo", "título", "title") || opciones.titulo || ""), origen: opciones.origen || "ia", escenas };
  }

  /* ── cuentas y salidas ─────────────────────────────────────────────── */

  function resumen(g) {
    const planos = g.escenas.reduce((n, e) => n + e.planos.length, 0);
    const segundos = g.escenas.reduce((n, e) => n + e.planos.reduce((m, p) => m + p.duracion, 0), 0);
    return { escenas: g.escenas.length, planos, segundos: Math.round(segundos * 10) / 10 };
  }
  const reloj = (s) => { const t = Math.round(s); return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); };
  const numPlano = (e, p) => e.numero + "." + p.numero;

  /** Las notas de un panel: lo que no tiene campo propio en el storyboard. */
  function notasDelPlano(e, p) {
    return [p.movimiento && p.movimiento !== "Fijo" ? "Cámara: " + p.movimiento : "",
      p.sonido ? "Sonido: " + p.sonido : "", p.transicion ? "Transición: " + p.transicion : "",
      p.notas, e.encabezado ? "Escena " + e.numero + ": " + e.encabezado : ""].filter(Boolean).join("\n");
  }
  /** Un panel de storyboard por plano (sin dibujo), listos para
   *  `doc.addStoryboardBoards`. La duración pasa a cuadros. */
  function aPaneles(g, opciones = {}) {
    const fps = Math.max(1, Number(opciones.fps) || 24);
    const out = [];
    for (const e of g.escenas) for (const p of e.planos) {
      // el nombre es el número: la lista del storyboard ya muestra el tipo de plano al lado
      out.push({ name: numPlano(e, p),
        action: p.accion, dialogue: p.dialogo ? (p.personaje ? p.personaje + ": " : "") + p.dialogo : "",
        notes: notasDelPlano(e, p), duration: Math.max(1, Math.round(p.duracion * fps)),
        source: { guion: { escena: e.numero, plano: p.numero, encabezado: e.encabezado, movimiento: p.movimiento, sonido: p.sonido, transicion: p.transicion } },
        shot: { type: p.tipo, angle: p.angulo } });
    }
    return out;
  }

  /** El guion técnico como planilla (punto y coma y coma decimal: así lo abre
   *  la planilla de cálculo en castellano). */
  function csv(g) {
    const c = (v) => { const s = String(v == null ? "" : v); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const filas = [["Escena", "Plano", "Encabezado", "Tipo de plano", "Ángulo", "Movimiento", "Acción", "Personaje", "Diálogo", "Sonido", "Duración (s)", "Transición", "Notas"]];
    for (const e of g.escenas) for (const p of e.planos)
      filas.push([e.numero, numPlano(e, p), e.encabezado, nombreTipo(p.tipo), nombreAngulo(p.angulo), p.movimiento, p.accion,
        p.personaje, p.dialogo, p.sonido, String(p.duracion).replace(".", ","), p.transicion, p.notas]);
    return "\uFEFF" + filas.map((f) => f.map(c).join(";")).join("\r\n") + "\r\n";
  }

  /** Los paneles del documento como páginas: lo mismo que salen del guion,
   *  pero con la imagen si el plano ya la tiene (Capturar dibujo). */
  function panelesDelDocumento(scene) {
    const fps = Math.max(1, Number(scene.fps) || 24);
    return (scene.storyboard && scene.storyboard.boards || []).map((b, i) => ({
      numero: b.source && b.source.guion ? b.source.guion.escena + "." + b.source.guion.plano : String(i + 1),
      titulo: b.name || "", tipo: b.shot && b.shot.type, angulo: b.shot && b.shot.angle,
      duracion: Math.round(b.duration / fps * 10) / 10, accion: b.action || "", dialogo: b.dialogue || "", notas: b.notes || "",
      png: b.drawingRef && /^data:image\/png;base64,/.test(b.drawingRef.png || "") ? b.drawingRef.png : null }));
  }
  function panelesDelGuion(g) {
    const out = [];
    for (const e of g.escenas) for (const p of e.planos)
      out.push({ numero: numPlano(e, p), titulo: e.encabezado, tipo: p.tipo, angulo: p.angulo, duracion: p.duracion,
        accion: p.accion, dialogo: p.dialogo ? (p.personaje ? p.personaje + ": " : "") + p.dialogo : "", notas: notasDelPlano(e, p).replace(/\n?Escena \d+:.*$/, ""), png: null });
    return out;
  }

  /* ── PDF (pdf-lib, que trae LOW en vendor/pdf) ────────────────────────── */

  const MM = 72 / 25.4;
  const A4_APAISADO = [297 * MM, 210 * MM];
  /** Helvetica sólo sabe WinAnsi: lo que no entra se cambia por algo que sí
   *  (comillas, guiones) o por «?», en vez de que pdf-lib se niegue. */
  function seguro(fuente, s) {
    const cache = fuente.__seguro || (fuente.__seguro = new Map());
    let out = "";
    for (const ch of String(s == null ? "" : s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, "...")) {
      if (ch === "\n") { out += ch; continue; }
      if (!cache.has(ch)) { let ok = true; try { fuente.encodeText(ch); } catch (_) { ok = false; } cache.set(ch, ok); }
      out += cache.get(ch) ? ch : "?";
    }
    return out;
  }
  /** Parte un texto en renglones que entran en `ancho`. */
  function renglones(fuente, tam, s, ancho, max = Infinity) {
    const out = [];
    for (const parrafo of seguro(fuente, s).split("\n")) {
      let linea = "";
      for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
        const prueba = linea ? linea + " " + palabra : palabra;
        if (fuente.widthOfTextAtSize(prueba, tam) <= ancho) { linea = prueba; continue; }
        if (linea) out.push(linea);
        linea = palabra;
        while (fuente.widthOfTextAtSize(linea, tam) > ancho && linea.length > 1) {   // una palabra más larga que el renglón
          let k = linea.length - 1; while (k > 1 && fuente.widthOfTextAtSize(linea.slice(0, k), tam) > ancho) k--;
          out.push(linea.slice(0, k)); linea = linea.slice(k);
        }
      }
      if (linea) out.push(linea);
      if (out.length > max) break;
    }
    if (out.length > max) {   // no entra: el último renglón avisa que sigue
      out.length = max;
      out[max - 1] = (out[max - 1].length > 4 ? out[max - 1].replace(/\s*\S*$/, "") : out[max - 1]) + "...";
    }
    return out;
  }

  async function pdfGuionTecnico(PDFLib, g, opciones = {}) {
    const { PDFDocument, StandardFonts, rgb } = PDFLib;
    const pdf = await PDFDocument.create();
    pdf.setTitle((g.titulo || "Guion técnico") + " · guion técnico"); pdf.setCreator("LOW");
    const f = await pdf.embedFont(StandardFonts.Helvetica), fb = await pdf.embedFont(StandardFonts.HelveticaBold);
    const [W, H] = A4_APAISADO, m = 12 * MM, gris = rgb(0.45, 0.45, 0.45), linea = rgb(0.8, 0.8, 0.8);
    // columnas: plano, tipo, ángulo, movimiento, acción, diálogo, sonido, duración, transición
    const cols = [["Plano", 12], ["Tipo", 26], ["Ángulo", 18], ["Movimiento", 26], ["Acción", 64], ["Diálogo", 54], ["Sonido", 28], ["Dur.", 11], ["Transición y notas", 34]];
    const util = W - 2 * m, fijo = cols.reduce((n, c) => n + c[1], 0) - cols[cols.length - 1][1];
    cols[cols.length - 1][1] = util / MM - fijo;
    const xs = []; { let x = m; for (const c of cols) { xs.push(x); x += c[1] * MM; } }
    const T = 7.5, LH = 9.5;
    let pag = null, y = 0, numPag = 0;
    const r = resumen(g);
    const cabecera = () => {
      pag = pdf.addPage([W, H]); numPag++; y = H - m;
      pag.drawText(seguro(fb, g.titulo || "Guion técnico"), { x: m, y: y - 12, size: 14, font: fb });
      pag.drawText(seguro(f, "Guion técnico · " + r.escenas + " escena(s) · " + r.planos + " plano(s) · " + reloj(r.segundos) + " min"),
        { x: m, y: y - 25, size: 8.5, font: f, color: gris });
      y -= 38;
      cols.forEach((c, k) => pag.drawText(seguro(fb, c[0]), { x: xs[k] + 2, y: y - 9, size: T, font: fb }));
      y -= 13; pag.drawLine({ start: { x: m, y }, end: { x: W - m, y }, thickness: 0.8, color: rgb(0, 0, 0) });
    };
    const pie = () => pag.drawText(seguro(f, "Página " + numPag), { x: W - m - 40, y: m / 2, size: 7, font: f, color: gris });
    cabecera();
    for (const e of g.escenas) {
      if (y < m + 40) { pie(); cabecera(); }
      y -= 4;
      pag.drawText(seguro(fb, "ESCENA " + e.numero + (e.encabezado ? " · " + e.encabezado : "")), { x: m, y: y - 9, size: 8.5, font: fb });
      y -= 14;
      for (const p of e.planos) {
        const celdas = [numPlano(e, p), nombreTipo(p.tipo), nombreAngulo(p.angulo), p.movimiento, p.accion,
          p.dialogo ? (p.personaje ? p.personaje + ": " : "") + p.dialogo : "", p.sonido, String(p.duracion).replace(".", ",") + " s",
          [p.transicion, p.notas].filter(Boolean).join(" · ")];
        const partidas = celdas.map((c, k) => renglones(f, T, c, cols[k][1] * MM - 4));
        const alto = Math.max(1, ...partidas.map((x) => x.length)) * LH + 4;
        if (y - alto < m + 10) { pie(); cabecera(); }
        partidas.forEach((ls, k) => ls.forEach((l, j) => pag.drawText(l, { x: xs[k] + 2, y: y - 8 - j * LH, size: T, font: f })));
        y -= alto;
        pag.drawLine({ start: { x: m, y }, end: { x: W - m, y }, thickness: 0.4, color: linea });
      }
    }
    pie();
    return pdf.save();
  }

  /** Las PÁGINAS DEL STORYBOARD: `porPagina` recuadros (6: 3 x 2) con el
   *  número, el plano y la duración arriba, el cuadro 16:9 (vacío para
   *  dibujar, o con la imagen si el plano ya la tiene) y la descripción abajo. */
  async function pdfStoryboard(PDFLib, paneles, opciones = {}) {
    const { PDFDocument, StandardFonts, rgb } = PDFLib;
    const pdf = await PDFDocument.create();
    const titulo = opciones.titulo || "Storyboard";
    pdf.setTitle(titulo + " · storyboard"); pdf.setCreator("LOW");
    const f = await pdf.embedFont(StandardFonts.Helvetica), fb = await pdf.embedFont(StandardFonts.HelveticaBold);
    const [W, H] = A4_APAISADO, m = 10 * MM, gris = rgb(0.45, 0.45, 0.45);
    // el dibujo del plano, si ya lo tiene (Capturar dibujo): se incrusta una vez
    const imagenes = new Map();
    for (const p of paneles) if (p.png && !imagenes.has(p.png)) { try { imagenes.set(p.png, await pdf.embedPng(p.png)); } catch (_) { /* imagen rota: recuadro vacío */ } }
    const columnas = 3, filas = Math.max(1, Math.round((opciones.porPagina || 6) / columnas)), porPagina = columnas * filas;
    const aspecto = opciones.aspecto || 16 / 9;
    const sep = 6 * MM, arriba = 16, abajo = 10;
    const anchoCelda = (W - 2 * m - (columnas - 1) * sep) / columnas;
    const altoCelda = (H - 2 * m - arriba - abajo - (filas - 1) * sep) / filas;
    const anchoCuadro = anchoCelda, altoCuadro = Math.min(anchoCuadro / aspecto, altoCelda * 0.58);
    const total = Math.max(1, Math.ceil(paneles.length / porPagina));
    const T = 8, LH = 9.8;
    for (let n = 0; n < total; n++) {
      const pag = pdf.addPage([W, H]);
      pag.drawText(seguro(fb, titulo), { x: m, y: H - m - 10, size: 11, font: fb });
      pag.drawText(seguro(f, "Página " + (n + 1) + " de " + total), { x: W - m - 60, y: H - m - 10, size: 8, font: f, color: gris });
      paneles.slice(n * porPagina, (n + 1) * porPagina).forEach((p, k) => {
        const cx = m + (k % columnas) * (anchoCelda + sep);
        const top = H - m - arriba - Math.floor(k / columnas) * (altoCelda + sep);
        const tit = [p.numero, p.tipo ? nombreTipo(p.tipo) : "", p.angulo && p.angulo !== "nivel" ? nombreAngulo(p.angulo) : "",
          p.duracion ? String(p.duracion).replace(".", ",") + " s" : ""].filter(Boolean).join(" · ");
        pag.drawText(seguro(fb, tit), { x: cx, y: top - 8, size: 8, font: fb });
        const yCuadro = top - 12 - altoCuadro;
        pag.drawRectangle({ x: cx, y: yCuadro, width: anchoCuadro, height: altoCuadro, borderColor: rgb(0, 0, 0), borderWidth: 0.9, color: rgb(1, 1, 1) });
        const img = p.png && imagenes.get(p.png);
        if (img) {
          const esc = Math.min(anchoCuadro / img.width, altoCuadro / img.height);
          const w = img.width * esc, h = img.height * esc;
          pag.drawImage(img, { x: cx + (anchoCuadro - w) / 2, y: yCuadro + (altoCuadro - h) / 2, width: w, height: h });
        }
        const texto = [p.accion, p.dialogo ? "«" + p.dialogo.replace(/\n/g, " / ") + "»" : "", p.notas].filter(Boolean).join("\n");
        const disponibles = Math.max(1, Math.floor((yCuadro - (top - altoCelda) - 4) / LH));
        renglones(f, T, texto, anchoCelda, disponibles).forEach((l, j) =>
          pag.drawText(l, { x: cx, y: yCuadro - 10 - j * LH, size: T, font: f, color: l.startsWith("«") ? rgb(0.1, 0.1, 0.1) : rgb(0, 0, 0) }));
      });
    }
    return pdf.save();
  }

  storyboard.guionTecnico = { TIPOS, ANGULOS, nombreTipo, siglaTipo, nombreAngulo, tipoDePlano, anguloDe, elementos, tituloDe, desglosar,
    normalizar, resumen, aPaneles, csv, panelesDelDocumento, panelesDelGuion, pdfGuionTecnico, pdfStoryboard, renglones, reloj };
})(typeof window !== "undefined" ? window : globalThis);
