/* ══════════════════════════════════════════════════════════════════════════
   EL GUION CON FORMATO DE CINE (el modelo del editor de guiones de LOW)

   Pedido (dic-2026): un editor de guiones con el formato profesional de la
   industria. Acá está todo lo que no toca la página, para que se pruebe en
   Node (tools/run_editor_guion_tests.js):

     · los ELEMENTOS del guion (encabezado de escena, acción, personaje,
       paréntesis, diálogo, transición, toma y general) con sus márgenes de
       industria: Courier 12, diez caracteres por pulgada, seis renglones por
       pulgada, margen izquierdo de 1,5" y derecho de 1". Así una página es,
       más o menos, un minuto de pantalla;
     · qué elemento sigue al apretar Enter o Tab, como en los editores
       profesionales;
     · las SUGERENCIAS: nombres de personajes, INT./EXT., lugares ya usados,
       DÍA/NOCHE, transiciones;
     · la PAGINACIÓN: renglones por página según el papel (Carta o A4),
       números de página, (MORE)/(CONT'D) cuando un diálogo cruza de página,
       un encabezado que no queda solo al pie, números de escena opcionales y
       el largo de cada escena en octavos de página;
     · leer y escribir FOUNTAIN (.fountain, texto plano) y FDX (el XML de los
       editores profesionales), ida y vuelta;
     · el PDF con el formato correcto (pdf-lib, el mismo de LOW), armado con
       la misma paginación que se ve en pantalla.

   Un guion es { titulo, credito, autor, fuente, fecha, contacto,
   elementos: [{ tipo, texto, numero? }] }. El texto del paréntesis se guarda
   sin los paréntesis: los pone el formato.

   @module guion/formato-guion
   ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";
  const LOW = global.LOW = global.LOW || {};
  const guion = LOW.guion = LOW.guion || {};

  /* ── los elementos ───────────────────────────────────────────────────── */

  /** [id, nombre en LOW, tipo en FDX] */
  const TIPOS = [
    ["escena", "Encabezado de escena", "Scene Heading"],
    ["accion", "Acción", "Action"],
    ["personaje", "Personaje", "Character"],
    ["parentesis", "Paréntesis", "Parenthetical"],
    ["dialogo", "Diálogo", "Dialogue"],
    ["transicion", "Transición", "Transition"],
    ["toma", "Toma", "Shot"],
    ["general", "General", "General"],
  ];
  const ES_TIPO = new Set(TIPOS.map((t) => t[0]));
  const nombreTipo = (id) => (TIPOS.find((t) => t[0] === id) || TIPOS[1])[1];

  /** Los márgenes, en caracteres desde el margen izquierdo de 1,5" (un
   *  carácter de Courier 12 = 0,1"). `antes` = renglones en blanco antes. */
  const DISENO = {
    escena: { izq: 0, ancho: 60, antes: 1, mayus: true },
    accion: { izq: 0, ancho: 60, antes: 1 },
    personaje: { izq: 20, ancho: 38, antes: 1, mayus: true },      // 3,5"
    parentesis: { izq: 15, ancho: 25, antes: 0 },                  // 3,0" a 5,5"
    dialogo: { izq: 10, ancho: 35, antes: 0 },                     // 2,5" a 6,0"
    transicion: { izq: 40, ancho: 20, antes: 1, mayus: true, derecha: true },   // contra el margen derecho
    toma: { izq: 0, ancho: 60, antes: 1, mayus: true },
    general: { izq: 0, ancho: 60, antes: 1 },
  };
  /** Papel: tamaño en puntos y renglones de texto (márgenes de 1" arriba y abajo). */
  const PAPELES = {
    carta: { nombre: "Carta", ancho: 612, alto: 792, renglones: 54 },
    a4: { nombre: "A4", ancho: 595.28, alto: 841.89, renglones: 58 },
  };
  const MARCAS = { more: "(MORE)", contd: "(CONT'D)" };

  /** Enter al final de un elemento con texto: el que sigue. */
  const SIGUIENTE = { escena: "accion", accion: "accion", personaje: "dialogo", parentesis: "dialogo",
    dialogo: "accion", transicion: "escena", toma: "accion", general: "general" };
  /** Enter en un elemento vacío: lo cambia (acción vacía + Enter = encabezado…). */
  const VACIO_ENTER = { accion: "escena", escena: "accion", personaje: "accion", parentesis: "dialogo",
    dialogo: "accion", transicion: "accion", toma: "accion", general: "accion" };
  /** Tab: el ciclo de tipos; Shift+Tab, al revés. */
  const CICLO_TAB = { accion: "personaje", personaje: "transicion", transicion: "escena", escena: "accion",
    dialogo: "parentesis", parentesis: "dialogo", toma: "accion", general: "accion" };

  const siguienteTipo = (tipo) => SIGUIENTE[tipo] || "accion";
  const tipoVacioEnter = (tipo) => VACIO_ENTER[tipo] || "accion";
  const CICLO_ATRAS = { accion: "escena", escena: "transicion", transicion: "personaje", personaje: "accion",
    dialogo: "parentesis", parentesis: "dialogo", toma: "accion", general: "accion" };
  const tipoTab = (tipo, atras) => (atras ? CICLO_ATRAS : CICLO_TAB)[tipo] || "accion";
  /** Tab con texto, con el cursor al final: un paréntesis nuevo después del
   *  personaje o del diálogo; si no, null (Tab cambia el tipo). */
  const tabCrea = (tipo) => (tipo === "personaje" || tipo === "dialogo" ? "parentesis" : null);

  /* ── el guion en limpio ──────────────────────────────────────────────── */

  const str = (v) => (v == null ? "" : String(v));
  const limpio = (v) => str(v).replace(/\r\n?/g, "\n").replace(/[\t\u00a0]/g, " ");
  const sinAcentos = (s) => str(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const mayus = (s) => str(s).toLocaleUpperCase("es");
  const CAMPOS_PORTADA = ["titulo", "credito", "autor", "fuente", "fecha", "contacto"];

  function nuevo() {
    return { titulo: "", credito: "Escrito por", autor: "", fuente: "", fecha: "", contacto: "",
      elementos: [{ tipo: "escena", texto: "" }] };
  }
  /** Un elemento en limpio: tipo conocido, texto sin retornos de Windows, el
   *  paréntesis sin sus paréntesis. */
  function elemento(e) {
    const tipo = ES_TIPO.has(e && e.tipo) ? e.tipo : "accion";
    let texto = limpio(e && e.texto);
    if (tipo === "parentesis") texto = sinParentesis(texto);
    if (tipo !== "accion" && tipo !== "dialogo" && tipo !== "general") texto = texto.replace(/\s*\n\s*/g, " ");
    const out = { tipo, texto };
    if (tipo === "escena" && e && e.numero != null && str(e.numero).trim()) out.numero = str(e.numero).trim().slice(0, 8);
    return out;
  }
  function normalizar(g) {
    const out = nuevo();
    for (const c of CAMPOS_PORTADA) if (g && g[c] != null) out[c] = limpio(g[c]);
    const lista = g && Array.isArray(g.elementos) ? g.elementos.map(elemento) : [];
    out.elementos = lista.length ? lista : [{ tipo: "escena", texto: "" }];
    return out;
  }
  const sinParentesis = (t) => str(t).trim().replace(/^\((.*)\)$/s, "$1").trim();

  /* ── encabezados y personajes ────────────────────────────────────────── */

  const PREFIJOS = ["INT. ", "EXT. ", "INT./EXT. ", "EXT./INT. ", "I/E. "];
  const RE_PREFIJO = /^(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)(\s+|$)/i;
  const TIEMPOS = ["DÍA", "NOCHE", "TARDE", "AMANECER", "ATARDECER", "MAÑANA", "CONTINUO", "MÁS TARDE", "MOMENTOS DESPUÉS"];
  const TRANSICIONES = ["CORTE A:", "FUNDIDO A:", "FUNDIDO A NEGRO.", "FUNDIDO DESDE NEGRO:", "DISUELVE A:", "ENCADENADO A:",
    "CORTE DIRECTO A:", "CUT TO:", "SMASH CUT TO:", "DISSOLVE TO:", "FADE OUT.", "FADE IN:"];
  const EXTENSIONES = ["(V.O.)", "(O.S.)", "(OFF)", "(CONT'D)"];

  /** «INT. COCINA - NOCHE» → { prefijo: "INT.", lugar: "COCINA", tiempo: "NOCHE" } */
  function partesEncabezado(t) {
    const s = mayus(str(t).trim());
    const m = RE_PREFIJO.exec(s);
    const prefijo = m ? m[1].replace(/\s+/g, "") : "";
    const resto = m ? s.slice(m[0].length) : s;
    const corte = resto.search(/\s+[-–—]\s*/);
    if (corte < 0) return { prefijo, lugar: resto.replace(/\s*[-–—]\s*$/, "").trim(), tiempo: "", conGuion: /[-–—]\s*$/.test(resto) };
    return { prefijo, lugar: resto.slice(0, corte).trim(), tiempo: resto.slice(corte).replace(/^\s*[-–—]\s*/, "").trim(), conGuion: true };
  }
  /** El nombre del personaje sin (V.O.), (CONT'D)… */
  const nombreBase = (t) => mayus(str(t).replace(/\^\s*$/, "").replace(/\s*\(.*$/, "").trim());

  function contar(g, tipo, clave, excepto) {
    const veces = new Map();
    (g.elementos || []).forEach((e, i) => {
      if (e.tipo !== tipo || i === excepto) return;
      const k = clave(e.texto);
      if (k) veces.set(k, (veces.get(k) || 0) + 1);
    });
    return [...veces.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map((x) => x[0]);
  }
  const personajes = (g, excepto) => contar(g, "personaje", nombreBase, excepto);
  const lugares = (g, excepto) => contar(g, "escena", (t) => partesEncabezado(t).lugar, excepto);
  const tiempos = (g, excepto) => contar(g, "escena", (t) => partesEncabezado(t).tiempo, excepto);
  const empieza = (a, b) => sinAcentos(mayus(a)).startsWith(sinAcentos(mayus(b)));
  const unicos = (l) => [...new Set(l)];

  /** Las sugerencias para el elemento `indice` mientras se escribe `texto`:
   *  el texto completo con que se reemplazaría. */
  function sugerir(g, tipo, texto, indice) {
    const t = str(texto).replace(/^\s+/, "");
    const T = mayus(t);
    let out = [];
    if (tipo === "personaje") {
      const par = T.indexOf("(");
      if (par >= 0) {
        const base = T.slice(0, par).trim(), ext = T.slice(par);
        out = EXTENSIONES.filter((x) => x.startsWith(ext) && x !== ext).map((x) => base + " " + x);
      } else if (t) {
        out = personajes(g, indice).filter((n) => empieza(n, T) && n !== T);
      }
    } else if (tipo === "escena") {
      const m = RE_PREFIJO.exec(T);
      if (!m || (!m[2] && !/\.$/.test(m[1]))) {
        out = PREFIJOS.filter((p) => empieza(p, T) && p.trim() !== T);
      } else {
        const p = partesEncabezado(T), pref = p.prefijo + " ";
        if (!p.conGuion) {
          out = lugares(g, indice).filter((l) => empieza(l, p.lugar) && l !== p.lugar).map((l) => pref + l + " - ");
          if (p.lugar && lugares(g, indice).includes(p.lugar)) out.unshift(pref + p.lugar + " - ");
        } else {
          out = unicos([...tiempos(g, indice), ...TIEMPOS]).filter((x) => empieza(x, p.tiempo) && x !== p.tiempo)
            .map((x) => pref + p.lugar + " - " + x);
        }
      }
    } else if (tipo === "transicion") {
      out = TRANSICIONES.filter((x) => empieza(x, T) && x !== T);
    }
    return unicos(out).filter((x) => x.trim() !== T.trim()).slice(0, 8);
  }

  /** Lo que se escribe en una acción y en realidad es otra cosa: «int. » al
   *  empezar es un encabezado. Devuelve el tipo nuevo o null. */
  function tipoPorTexto(tipo, texto) {
    if (tipo === "accion" && RE_PREFIJO.test(str(texto)) && /^(int|ext|i\/e|est)[^ ]*\s/i.test(str(texto))) return "escena";
    return null;
  }

  /* ── el texto en renglones ───────────────────────────────────────────── */

  /** El texto como se ve en la página: mayúsculas, paréntesis. */
  function textoVisible(e) {
    const d = DISENO[e.tipo] || DISENO.accion;
    let t = str(e.texto);
    if (e.tipo === "parentesis") t = t.trim() ? "(" + sinParentesis(t) + ")" : "()";
    return d.mayus ? mayus(t) : t;
  }
  /** Parte un texto en renglones de `ancho` caracteres, sin cortar palabras
   *  (salvo una que sola no entra). Respeta los retornos. */
  function envolver(texto, ancho) {
    const out = [];
    for (const parrafo of str(texto).split("\n")) {
      let linea = "";
      for (let w of parrafo.split(/ +/)) {
        if (!w) continue;
        while (w.length > ancho) {
          if (linea) { out.push(linea); linea = ""; }
          out.push(w.slice(0, ancho)); w = w.slice(ancho);
        }
        if (!w) continue;
        if (!linea) linea = w;
        else if (linea.length + 1 + w.length <= ancho) linea += " " + w;
        else { out.push(linea); linea = w; }
      }
      out.push(linea);
    }
    return out;
  }

  /* ── la paginación ───────────────────────────────────────────────────── */

  /** Las páginas del guion, renglón por renglón:
   *  { renglonesPorPagina, paginas: [{ numero, renglones: [{ texto, izq,
   *  ancho, derecha, tipo, elemento, escena? }] }], paginaDe: [número de
   *  página donde empieza cada elemento], escenas: [{ elemento, numero,
   *  texto, pagina, renglones, octavos }] }
   *  opciones: { papel: "carta"|"a4", numerarEscenas, marcas }. */
  function paginar(g, opciones) {
    const o = opciones || {};
    const papel = PAPELES[o.papel] || PAPELES.carta;
    const POR_PAG = papel.renglones;
    const marcas = Object.assign({}, MARCAS, o.marcas || {});
    const elems = (g && g.elementos) || [];
    const numeros = numerosDeEscena(g, o);

    // las unidades: un bloque de diálogo (personaje + paréntesis + diálogo) va junto
    const unidades = [];
    for (let i = 0; i < elems.length; i++) {
      const e = elems[i];
      if (e.tipo === "personaje") {
        const u = { tipo: "bloque", desde: i, partes: [e], indices: [i] };
        while (i + 1 < elems.length && (elems[i + 1].tipo === "parentesis" || elems[i + 1].tipo === "dialogo")) { i++; u.partes.push(elems[i]); u.indices.push(i); }
        unidades.push(u);
      } else unidades.push({ tipo: e.tipo, desde: i, partes: [e], indices: [i] });
    }
    const renglonesDe = (e, i) => {
      const d = DISENO[e.tipo] || DISENO.accion;
      return envolver(textoVisible(e), d.ancho).map((texto) => ({ texto, izq: d.izq, ancho: d.ancho, derecha: !!d.derecha, tipo: e.tipo, elemento: i }));
    };
    const antesDe = (u, previa) => {
      if (!previa) return 0;
      const d = DISENO[u.partes[0].tipo] || DISENO.accion;
      return d.antes || (u.tipo === "parentesis" || u.tipo === "dialogo" ? 1 : 0);
    };

    const paginas = [];
    let pag = null;
    const paginaNueva = () => { pag = { numero: paginas.length + 1, renglones: [] }; paginas.push(pag); };
    const libres = () => POR_PAG - pag.renglones.length;
    const blancos = (n) => { for (let k = 0; k < n; k++) pag.renglones.push({ texto: "", izq: 0, ancho: 60, tipo: "blanco", elemento: -1 }); };
    paginaNueva();

    let previa = null;
    for (let k = 0; k < unidades.length; k++) {
      const u = unidades[k];
      let lineas = [];
      u.partes.forEach((e, j) => { lineas = lineas.concat(renglonesDe(e, u.indices[j])); });
      if (u.tipo === "escena" && numeros[u.desde]) lineas[0].escena = numeros[u.desde];
      let antes = pag.renglones.length ? antesDe(u, previa) : 0;

      // un encabezado o una toma no quedan solos al pie: con al menos dos renglones de lo que sigue
      let alto = antes + lineas.length;
      if ((u.tipo === "escena" || u.tipo === "toma") && unidades[k + 1]) {
        const sig = unidades[k + 1], ls = sig.partes.reduce((n, e) => n + envolver(textoVisible(e), (DISENO[e.tipo] || DISENO.accion).ancho).length, 0);
        alto += antesDe(sig, u) + Math.min(ls, sig.tipo === "bloque" ? 2 + (sig.partes[1] && sig.partes[1].tipo === "parentesis" ? 1 : 0) : 2);
      }
      if (alto > libres() && pag.renglones.length) {
        const disponible = libres() - antes;
        if (u.tipo === "bloque" && lineas.length > 2) {
          // el diálogo cruza: (MORE) al pie, PERSONAJE (CONT'D) arriba de la página siguiente
          const nombre = lineas.filter((l) => l.tipo === "personaje");
          let resto = lineas.slice(nombre.length);
          let cabe = disponible - nombre.length - 1;
          // no se corta después de un paréntesis, ni con menos de dos renglones de cada lado (o uno si es corto)
          while (cabe > 0 && resto[cabe - 1] && resto[cabe - 1].tipo === "parentesis") cabe--;
          const minimo = resto.length >= 4 ? 2 : 1;
          if (cabe >= minimo && resto.length - cabe >= 1 && nombre.length) {
            blancos(antes);
            nombre.forEach((l) => pag.renglones.push(l));
            resto.slice(0, cabe).forEach((l) => pag.renglones.push(l));
            pag.renglones.push({ texto: marcas.more, izq: DISENO.personaje.izq, ancho: DISENO.personaje.ancho, tipo: "more", elemento: u.desde });
            resto = resto.slice(cabe);
            const contd = { texto: nombre[0].texto.replace(/\s*\(CONT'?D\)\s*$/i, "") + " " + marcas.contd, izq: DISENO.personaje.izq, ancho: DISENO.personaje.ancho, tipo: "contd", elemento: u.desde };
            for (;;) {
              paginaNueva();
              pag.renglones.push(Object.assign({}, contd));
              const entra = POR_PAG - 2;
              if (resto.length <= POR_PAG - 1) { resto.forEach((l) => pag.renglones.push(l)); break; }
              resto.slice(0, entra).forEach((l) => pag.renglones.push(l));
              pag.renglones.push({ texto: marcas.more, izq: DISENO.personaje.izq, ancho: DISENO.personaje.ancho, tipo: "more", elemento: u.desde });
              resto = resto.slice(entra);
            }
            previa = u;
            continue;
          }
        } else if ((u.tipo === "accion" || u.tipo === "general") && lineas.length >= 4 && disponible >= 2) {
          // la acción se parte, mejor al final de una oración, con dos renglones de cada lado
          let corte = 0;
          for (let c = Math.min(disponible, lineas.length - 2); c >= 2; c--) if (/[.!?…:]["»”)]?$/.test(lineas[c - 1].texto)) { corte = c; break; }
          if (!corte && lineas.length - disponible >= 2) corte = disponible;
          if (corte >= 2) {
            blancos(antes);
            lineas.slice(0, corte).forEach((l) => pag.renglones.push(l));
            let resto = lineas.slice(corte);
            while (resto.length) {
              paginaNueva();
              const entra = POR_PAG;
              resto.slice(0, entra).forEach((l) => pag.renglones.push(l));
              resto = resto.slice(entra);
            }
            previa = u;
            continue;
          }
        }
        paginaNueva();
        antes = 0;
      }
      blancos(antes);
      let resto = lineas;
      while (resto.length) {                 // un elemento más largo que una página
        const entra = libres();
        resto.slice(0, entra).forEach((l) => pag.renglones.push(l));
        resto = resto.slice(entra);
        if (resto.length) paginaNueva();
      }
      previa = u;
    }

    // la página de cada elemento: donde cae su primer renglón
    const paginaDe = new Array(elems.length).fill(0);
    paginas.forEach((p) => p.renglones.forEach((r) => {
      if (r.elemento >= 0 && r.tipo !== "more" && r.tipo !== "contd" && !paginaDe[r.elemento]) paginaDe[r.elemento] = p.numero;
    }));
    for (let i = 0; i < paginaDe.length; i++) if (!paginaDe[i]) paginaDe[i] = i ? paginaDe[i - 1] || 1 : 1;

    // las escenas: dónde empiezan y cuánto ocupan (en octavos de página)
    const escenas = [];
    let actual = null;
    paginas.forEach((p) => p.renglones.forEach((r) => {
      if (r.tipo === "escena" && r.elemento >= 0 && (!actual || actual.elemento !== r.elemento)) {
        actual = { elemento: r.elemento, numero: numeros[r.elemento] || "", texto: str(elems[r.elemento].texto), pagina: p.numero, renglones: 0 };
        escenas.push(actual);
      }
      if (actual) actual.renglones++;
    }));
    for (const e of escenas) e.octavos = Math.max(1, Math.ceil((e.renglones / POR_PAG) * 8 - 0.25));
    return { papel: o.papel === "a4" ? "a4" : "carta", renglonesPorPagina: POR_PAG, paginas, paginaDe, escenas };
  }
  /** Los números de escena: el que trae el encabezado o, si se numeran,
   *  1, 2, 3… Sin numerar y sin número propio: "". */
  function numerosDeEscena(g, o) {
    const out = {};
    let n = 0;
    ((g && g.elementos) || []).forEach((e, i) => {
      if (e.tipo !== "escena") return;
      n++;
      if (e.numero) out[i] = e.numero;
      else if (o && o.numerarEscenas) out[i] = String(n);
    });
    return out;
  }
  /** «1 3/8» a partir de octavos. */
  function octavosTexto(n) {
    const ent = Math.floor(n / 8), r = n % 8;
    const frac = r ? (r % 4 === 0 ? (r / 4) + "/2" : r % 2 === 0 ? (r / 2) + "/4" : r + "/8") : "";
    return ent && frac ? ent + " " + frac : ent ? String(ent) : frac;
  }
  /** Lo que dura: una página por minuto. */
  function duracion(g, opciones) {
    const p = paginar(g, opciones);
    const ult = p.paginas[p.paginas.length - 1];
    const usadas = p.paginas.length - 1 + (ult.renglones.length / p.renglonesPorPagina);
    return { paginas: p.paginas.length, minutos: Math.max(0, usadas), escenas: p.escenas.length };
  }

  /** Mueve la escena que empieza en el elemento `desde` (con todo lo que
   *  tiene hasta la próxima) para que quede antes de la escena número
   *  `destino` (0 = primera; escenas.length = al final). Devuelve los
   *  elementos nuevos. Lo que hay antes del primer encabezado no se mueve. */
  function moverEscena(elementos, desde, destino) {
    const inicios = [];
    elementos.forEach((e, i) => { if (e.tipo === "escena") inicios.push(i); });
    const k = inicios.indexOf(desde);
    if (k < 0) return elementos.slice();
    const bloques = inicios.map((ini, j) => elementos.slice(ini, inicios[j + 1] == null ? elementos.length : inicios[j + 1]));
    const previo = elementos.slice(0, inicios[0]);
    const [b] = bloques.splice(k, 1);
    const d = Math.max(0, Math.min(bloques.length, destino > k ? destino - 1 : destino));
    bloques.splice(d, 0, b);
    return previo.concat(...bloques);
  }

  /* ── Fountain ────────────────────────────────────────────────────────── */

  const RE_ENC_FOUNTAIN = /^(?:INT|EXT|EST|INT\.?\/EXT|EXT\.?\/INT|I\/E)[. ]/i;
  const RE_TRANS_FOUNTAIN = /^[A-ZÁÉÍÓÚÜÑ0-9 .,'’-]+ (?:TO|A):$/;
  const tieneLetra = (s) => /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(s);
  const todoMayus = (s) => tieneLetra(s) && s === mayus(s);
  /** Una línea de personaje: en mayúsculas (lo de entre paréntesis puede no). */
  function esNombre(t) {
    const base = t.replace(/\s*\^$/, "").replace(/\s*\([^)]*\)/g, "").trim();
    return !!base && todoMayus(base) && !/[:!?]$/.test(base) && base.length <= 50;
  }
  const esToma = (t) => todoMayus(t) && t.length <= 60 && !/[!?]$/.test(t) && !RE_TRANS_FOUNTAIN.test(t);
  const CLAVES_PORTADA = { title: "titulo", "título": "titulo", titulo: "titulo", credit: "credito", "crédito": "credito", credito: "credito",
    author: "autor", authors: "autor", autor: "autor", autores: "autor", source: "fuente", fuente: "fuente",
    "draft date": "fecha", date: "fecha", fecha: "fecha", contact: "contacto", contacto: "contacto" };

  function deFountain(fuente) {
    let s = limpio(fuente).replace(/^\uFEFF/, "");
    s = s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\[\[[\s\S]*?\]\]/g, "");
    const lineas = s.split("\n");
    const g = nuevo();
    g.credito = "";
    g.elementos = [];
    let i = 0;
    while (i < lineas.length && !lineas[i].trim()) i++;
    // la portada: «Clave: valor» al principio, hasta la primera línea vacía
    const m0 = /^([^:\n]{1,30}):/.exec(lineas[i] || ""), k0 = m0 ? m0[1].trim().toLowerCase() : "";
    if (m0 && (CLAVES_PORTADA[k0] || /^(notes|copyright|revision)$/.test(k0))) {
      let clave = null;
      for (; i < lineas.length && lineas[i].trim(); i++) {
        const m = /^([^:\s][^:]{0,29}):\s*(.*)$/.exec(lineas[i]);
        if (m && !/^(\s{2,}|\t)/.test(lineas[i])) {
          clave = CLAVES_PORTADA[m[1].trim().toLowerCase()] || null;
          if (clave) g[clave] = m[2].trim();
        } else if (clave) g[clave] = (g[clave] ? g[clave] + "\n" : "") + lineas[i].trim();
      }
    }
    const L = lineas.slice(i);
    const vacia = (k) => k < 0 || k >= L.length || !L[k].trim();
    const poner = (tipo, texto, extra) => g.elementos.push(Object.assign({ tipo, texto }, extra || {}));
    for (let k = 0; k < L.length; k++) {
      const t = L[k].trim();
      if (!t || /^={3,}$/.test(t) || /^#/.test(t) || /^=(?!=)/.test(t)) continue;
      const antesVacia = vacia(k - 1);
      const forzada = /^!/.test(t);          // «!»: acción forzada
      if (!forzada && antesVacia && (/^\.[^.]/.test(t) || RE_ENC_FOUNTAIN.test(t))) {
        let enc = t.replace(/^\./, "").trim(), numero;
        const m = /\s*#([^#\s]{1,8})#\s*$/.exec(enc);
        if (m) { numero = m[1]; enc = enc.slice(0, m.index).trim(); }
        poner("escena", enc, numero ? { numero } : null);
        continue;
      }
      if (!forzada && /^>.*<$/.test(t)) { poner("general", t.slice(1, -1).trim()); continue; }
      if (!forzada && /^>/.test(t)) { poner("transicion", t.slice(1).trim()); continue; }
      if (!forzada && antesVacia && vacia(k + 1) && RE_TRANS_FOUNTAIN.test(t)) { poner("transicion", t); continue; }
      if (!forzada && antesVacia && (/^@/.test(t) || (!vacia(k + 1) && esNombre(t)))) {
        poner("personaje", t.replace(/^@/, "").replace(/\s*\^$/, "").trim());
        let dialogo = null;
        while (k + 1 < L.length && (L[k + 1].trim() || L[k + 1] === "  ")) {
          k++;
          const d = L[k].trim();
          if (/^\(.*\)$/.test(d)) { poner("parentesis", sinParentesis(d)); dialogo = null; }
          else if (dialogo) dialogo.texto += "\n" + d;
          else { poner("dialogo", d); dialogo = g.elementos[g.elementos.length - 1]; }
        }
        continue;
      }
      if (!forzada && antesVacia && vacia(k + 1) && esToma(t)) { poner("toma", t); continue; }
      // acción: hasta la próxima línea vacía, con sus retornos
      const partes = [];
      for (; k < L.length && L[k].trim(); k++) partes.push(L[k].replace(/\s+$/, ""));
      k--;
      const texto = partes.join("\n").replace(/^!/, "").replace(/^\s+/, "");
      if (/^~/.test(texto)) poner("accion", texto.split("\n").map((x) => x.replace(/^~\s*/, "")).join("\n"));
      else poner("accion", texto);
    }
    if (!g.elementos.length) g.elementos.push({ tipo: "escena", texto: "" });
    return normalizar(g);
  }

  /** ¿Esta acción se leería como otra cosa en Fountain? Entonces va con «!». */
  function accionAmbigua(texto) {
    const primera = texto.split("\n")[0].trim();
    if (!primera) return false;
    if (/^[.@>!~=#\[]/.test(primera) || RE_ENC_FOUNTAIN.test(primera) || /^\(.*\)$/.test(primera)) return true;
    if (todoMayus(primera.replace(/\s*\([^)]*\)/g, "")) || todoMayus(primera)) return true;   // personaje, toma o transición
    return false;
  }
  function aFountain(g, opciones) {
    const o = Object.assign({ portada: true }, opciones || {});
    const out = [];
    const portada = [["titulo", "Title"], ["credito", "Credit"], ["autor", "Author"], ["fuente", "Source"], ["fecha", "Draft date"], ["contacto", "Contact"]];
    const hayPortada = o.portada && portada.some(([c]) => str(g[c]).trim() && !(c === "credito" && !str(g.titulo).trim() && !str(g.autor).trim()));
    if (hayPortada) {
      for (const [c, k] of portada) {
        const v = str(g[c]).trim();
        if (!v) continue;
        const ls = v.split("\n");
        if (ls.length === 1) out.push(k + ": " + v);
        else { out.push(k + ":"); ls.forEach((l) => out.push("    " + l.trim())); }
      }
      out.push("");
    }
    const elems = (g.elementos || []).map(elemento);
    const blanco = () => { if (out.length && out[out.length - 1] !== "") out.push(""); };
    elems.forEach((e, i) => {
      const t = e.texto.replace(/\s+$/, ""), previo = elems[i - 1], sig = elems[i + 1];
      const enBloque = previo && (previo.tipo === "personaje" || previo.tipo === "parentesis" || previo.tipo === "dialogo");
      switch (e.tipo) {
        case "escena": {
          if (!t.trim()) return;
          blanco();
          const enc = mayus(t.trim());
          out.push((RE_ENC_FOUNTAIN.test(enc) ? "" : ".") + enc + (e.numero ? " #" + e.numero + "#" : ""));
          break;
        }
        case "personaje": {
          if (!t.trim()) return;
          blanco();
          const conBloque = sig && (sig.tipo === "dialogo" || sig.tipo === "parentesis") && sig.texto.trim();
          const forzar = !esNombre(t.trim()) || !conBloque || RE_ENC_FOUNTAIN.test(t.trim());
          out.push((forzar ? "@" : "") + t.trim());
          break;
        }
        case "parentesis":
          if (!t.trim()) return;
          if (!enBloque) blanco();
          out.push("(" + t.trim() + ")");
          break;
        case "dialogo":
          if (!t.trim()) return;
          if (!enBloque) blanco();
          t.split("\n").forEach((l) => out.push(l.trim() ? l.trim() : "  "));
          break;
        case "transicion": {
          if (!t.trim()) return;
          blanco();
          const tr = mayus(t.trim());
          out.push(RE_TRANS_FOUNTAIN.test(tr) ? tr : "> " + tr);
          break;
        }
        case "toma": {
          if (!t.trim()) return;
          blanco();
          const tm = mayus(t.trim());
          out.push(esToma(tm) && !RE_ENC_FOUNTAIN.test(tm) ? tm : "!" + tm);
          break;
        }
        default: {                            // acción y general
          if (!t.trim()) return;
          blanco();
          const ls = t.split("\n").map((l) => l.replace(/\s+$/, ""));
          if (accionAmbigua(t)) ls[0] = "!" + ls[0].replace(/^\s+/, "");
          ls.forEach((l) => out.push(l));
        }
      }
    });
    while (out.length && out[out.length - 1] === "") out.pop();
    return out.join("\n") + "\n";
  }

  /* ── FDX (el XML de los editores profesionales) ──────────────────────── */

  const xml = (s) => str(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  const desXml = (s) => str(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTIDADES[e.toLowerCase()] != null ? ENTIDADES[e.toLowerCase()] : m));
  const FDX_DE = Object.fromEntries(TIPOS.map((t) => [t[0], t[2]]));
  const DE_FDX = Object.fromEntries(TIPOS.map((t) => [t[2].toLowerCase(), t[0]]));

  function aFdx(g, opciones) {
    const o = opciones || {};
    const numeros = numerosDeEscena(g, o);
    const par = (tipo, texto, extra) => '    <Paragraph Type="' + tipo + '"' + (extra || "") + ">\n      <Text>" + xml(texto) + "</Text>\n    </Paragraph>";
    const cuerpo = (g.elementos || []).map(elemento).map((e, i) => {
      const texto = e.tipo === "parentesis" ? "(" + e.texto + ")" : e.texto;
      return par(FDX_DE[e.tipo], texto, e.tipo === "escena" && numeros[i] ? ' Number="' + xml(numeros[i]) + '"' : "");
    });
    const portada = [];
    const centrado = (t) => '      <Paragraph Alignment="Center" Type="General">\n        <Text>' + xml(t) + "</Text>\n      </Paragraph>";
    const izquierda = (t) => '      <Paragraph Alignment="Left" Type="General">\n        <Text>' + xml(t) + "</Text>\n      </Paragraph>";
    if (str(g.titulo).trim()) {
      for (let k = 0; k < 16; k++) portada.push(centrado(""));
      portada.push(centrado(mayus(g.titulo.trim())), centrado(""));
      if (str(g.credito).trim()) portada.push(centrado(g.credito.trim()), centrado(""));
      if (str(g.autor).trim()) str(g.autor).trim().split("\n").forEach((l) => portada.push(centrado(l)));
      if (str(g.fuente).trim()) portada.push(centrado(""), centrado(g.fuente.trim()));
      if (str(g.fecha).trim()) portada.push(izquierda(""), izquierda("Fecha: " + g.fecha.trim()));
      if (str(g.contacto).trim()) str(g.contacto).trim().split("\n").forEach((l) => portada.push(izquierda(l)));
    }
    return '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n'
      + '<FinalDraft DocumentType="Script" Template="No" Version="5">\n'
      + "  <Content>\n" + cuerpo.join("\n") + "\n  </Content>\n"
      + '  <PageLayout PaperSize="' + (o.papel === "a4" ? "A4" : "Letter") + '"/>\n'
      + (portada.length ? "  <TitlePage>\n    <Content>\n" + portada.join("\n") + "\n    </Content>\n  </TitlePage>\n" : "")
      + "</FinalDraft>\n";
  }

  /** Lee un FDX sin DOM (anda igual en Node y en la ventana): recorre las
   *  etiquetas con una pila, así los diálogos dobles (párrafos adentro de
   *  párrafos) no se mezclan. */
  function deFdx(fuente) {
    const s = str(fuente).replace(/^\uFEFF/, "").replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, c) => xml(c));
    if (!/<FinalDraft\b/i.test(s)) throw new Error("no es un archivo FDX (falta <FinalDraft>)");
    const g = nuevo();
    g.credito = "";
    g.elementos = [];
    const portada = [];
    const pila = [];                          // { tag, p? }
    let enPortada = 0, enTexto = 0, papel = null;
    const re = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    const atributos = (a) => { const o = {}; a.replace(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (m, k, v1, v2) => { o[k] = desXml(v1 != null ? v1 : v2); }); return o; };
    const actual = () => { for (let k = pila.length - 1; k >= 0; k--) if (pila[k].p) return pila[k].p; return null; };
    const sacar = (x) => {
      if (x.tag === "Text") enTexto = Math.max(0, enTexto - 1);
      else if (x.tag === "TitlePage") enPortada = Math.max(0, enPortada - 1);
      else if (x.p) { const padre = actual(); if (padre) padre.hijos = true; if (!(x.p.hijos && !x.p.texto.trim())) cerrarParrafo(x.p); }
    };
    let m;
    while ((m = re.exec(s))) {
      if (m[5] != null) { const p = actual(); if (enTexto && p) p.texto += desXml(m[5]); continue; }
      const cierra = !!m[1], tag = m[2], solo = !!m[4];
      if (cierra) {
        if (!pila.some((x) => x.tag === tag)) continue;
        for (;;) { const x = pila.pop(); sacar(x); if (x.tag === tag) break; }
        continue;
      }
      const at = atributos(m[3] || "");
      if (tag === "PageLayout" && at.PaperSize) papel = /a4/i.test(at.PaperSize) ? "a4" : "carta";
      const x = { tag };
      if (tag === "TitlePage") enPortada++;
      else if (tag === "Text") enTexto++;
      else if (tag === "Paragraph" && (at.Type != null || enPortada > 0)) x.p = { tipo: at.Type || "General", texto: "", numero: at.Number, portada: enPortada > 0, alineado: at.Alignment };
      if (solo) sacar(x); else pila.push(x);
    }
    function cerrarParrafo(p) {
      if (p.portada) { portada.push(p); return; }
      const tipo = DE_FDX[str(p.tipo).toLowerCase()] || "general";
      const e = { tipo, texto: p.texto.replace(/\r\n?/g, "\n") };
      if (tipo === "escena" && p.numero) e.numero = p.numero;
      g.elementos.push(e);
    }
    // la portada: el primer renglón centrado es el título; lo que dice «por» o «by», el crédito; lo siguiente, el autor
    const textos = portada.map((p) => ({ t: p.texto.trim(), centro: /center/i.test(p.alineado || "") })).filter((p) => p.t);
    if (textos.length) {
      const centrados = textos.filter((p) => p.centro), izq = textos.filter((p) => !p.centro);
      const lista = centrados.length ? centrados : textos;
      g.titulo = lista[0].t;
      const c = lista.findIndex((p, k) => k > 0 && /^(written by|escrito por|by|por|guion de|guión de|de)$/i.test(p.t));
      if (c > 0) { g.credito = lista[c].t; g.autor = lista.slice(c + 1).map((p) => p.t).join("\n"); }
      else if (lista[1]) g.autor = lista.slice(1).map((p) => p.t).join("\n");
      for (const p of izq) {
        const f = /^(?:fecha|draft date|date)\s*:\s*(.+)$/i.exec(p.t);
        if (f) g.fecha = f[1].trim(); else g.contacto = (g.contacto ? g.contacto + "\n" : "") + p.t;
      }
    }
    if (!g.elementos.length) g.elementos.push({ tipo: "escena", texto: "" });
    const out = normalizar(g);
    if (papel) out.papel = papel;
    return out;
  }

  /** Abre un archivo por su nombre: .fdx o, si no, Fountain/texto. */
  function deArchivo(nombre, texto) {
    if (/\.fdx$/i.test(str(nombre)) || /^\s*(<\?xml[^>]*>\s*)?<FinalDraft\b/i.test(str(texto))) return deFdx(texto);
    return deFountain(texto);
  }

  /* ── Word y Excel (lo que lee oficina_archivo.py, sin Office) ────────── */

  /** El nombre de un estilo de Word («Scene Heading», «Personaje»…) → tipo. */
  const ESTILOS = [
    [/scene ?heading|slug ?line|encabezado|^escena/, "escena"],
    [/parenthetical|parentesis|acotacion/, "parentesis"],
    [/character|personaje/, "personaje"],
    [/dialog|parlamento/, "dialogo"],
    [/transition|transicion/, "transicion"],
    [/^(shot|toma|plano)$/, "toma"],
    [/^(action|accion|descripcion)/, "accion"],
    [/^general$/, "general"],
  ];
  function tipoDeEstilo(nombre) {
    const n = sinAcentos(str(nombre)).toLowerCase().replace(/[_-]+/g, " ").trim();
    if (!n) return null;
    for (const [re, t] of ESTILOS) if (re.test(n)) return t;
    return null;
  }
  const RE_ENC_NUMERADO = /^(\d+[A-Z]?)[.)]?\s+((?:INT|EXT|I\/E)\b.*)$/i;
  const esEncabezado = (t) => RE_ENC_FOUNTAIN.test(t) || RE_ENC_NUMERADO.test(t) || /^(escena|esc\.)\s*\d+\b/i.test(t);
  function esTransicion(t) {
    const T = t.trim();
    if (!todoMayus(T)) return false;
    return RE_TRANS_FOUNTAIN.test(T) || TRANSICIONES.includes(T) || /^(FUNDIDO|FADE|CORTE|DISUELVE|ENCADENA|CUT|DISSOLVE|SMASH)\b.*[:.]$/.test(T);
  }
  /** «ROSA (en off): Treinta años…» (el guion escrito como obra de teatro). */
  const RE_TEATRO = /^([A-ZÁÉÍÓÚÜÑ][A-ZÁÉÍÓÚÜÑ0-9 .'’-]{0,30}?)\s*(\([^)]{1,40}\))?\s*:\s+(\S[\s\S]*)$/;
  function teatro(t) {
    const m = RE_TEATRO.exec(t);
    if (!m || !todoMayus(m[1]) || esEncabezado(t) || /^(NOTA|NOTE|OJO|FIN|TITLE|TITULO|TÍTULO)$/.test(m[1].trim())) return null;
    return { personaje: m[1].trim(), parentesis: m[2] ? sinParentesis(m[2]) : "", dialogo: m[3].trim() };
  }
  function elementoEncabezado(t) {
    const m = RE_ENC_NUMERADO.exec(t);
    return m ? { tipo: "escena", texto: m[2].trim(), numero: m[1] } : { tipo: "escena", texto: t };
  }
  /** Por la sangría (en pulgadas desde el margen del texto): diálogo a 1",
   *  paréntesis a 1,5", personaje a 2", transición a 4" o contra la derecha. */
  function porSangria(rel, t, alineado) {
    if (rel < 0.55) return null;
    const paren = /^\(.*\)$/.test(t);
    if (rel >= 3.4) return esTransicion(t) || todoMayus(t) ? "transicion" : "accion";
    if (rel >= 1.75) return paren ? "parentesis" : esNombre(t) ? "personaje" : "dialogo";
    if (rel >= 1.25) return paren ? "parentesis" : "dialogo";
    return paren ? "parentesis" : "dialogo";
  }

  /** Párrafos de un documento ({texto, estilo, sangria, alineado}) → guion.
   *  Manda el estilo si dice qué es; si no, la sangría (cuando el documento
   *  usa varias); si no, el contenido: INT./EXT., MAYÚSCULAS antes de un
   *  diálogo, (acotaciones), «PERSONAJE: texto», transiciones. */
  function deParrafos(lista) {
    const ps = (lista || []).map((p) => (typeof p === "string" ? { texto: p } : p || {})).map((p) => ({
      texto: limpio(p.texto).replace(/[ \t]+\n/g, "\n").trim(), estilo: p.estilo || "",
      sangria: typeof p.sangria === "number" && isFinite(p.sangria) ? p.sangria : null, alineado: p.alineado || null }));
    const sangrias = ps.filter((p) => p.texto && p.sangria != null).map((p) => p.sangria);
    const base = sangrias.length ? Math.min(...sangrias) : 0;
    const usarSangria = new Set(sangrias.map((v) => Math.round((v - base) * 4))).size >= 3;
    // la portada: unos pocos renglones centrados (o con un «escrito por») antes de la primera escena
    const g = nuevo();
    g.credito = "";
    let desde = 0;
    const primera = ps.findIndex((p) => p.texto && (esEncabezado(p.texto) || tipoDeEstilo(p.estilo) === "escena"));
    const antes = primera > 0 ? ps.slice(0, primera).filter((p) => p.texto) : [];
    const credito = antes.findIndex((p) => /^(escrito por|written by|guion de|guión de|guion|guión|por|de|by)$/i.test(p.texto));
    if (antes.length && antes.length <= 8 && !antes.some((p) => tipoDeEstilo(p.estilo) && tipoDeEstilo(p.estilo) !== "general") &&
        (antes.every((p) => p.alineado === "centro") || credito > 0)) {
      g.titulo = antes[0].texto;
      if (credito > 0) { g.credito = antes[credito].texto; g.autor = antes.slice(credito + 1).map((p) => p.texto).join("\n"); }
      else g.autor = antes.slice(1).map((p) => p.texto).join("\n");
      desde = primera;
    }
    const out = [];
    let previo = null;
    const poner = (e) => { out.push(e); previo = e.tipo; };
    for (let k = desde; k < ps.length; k++) {
      const p = ps[k], t = p.texto;
      if (!t) { previo = null; continue; }
      const sig = ps[k + 1] && ps[k + 1].texto ? ps[k + 1] : null;
      let tipo = tipoDeEstilo(p.estilo);
      if (!tipo && usarSangria && p.sangria != null && !esEncabezado(t)) tipo = porSangria(p.sangria - base, t, p.alineado);
      if (!tipo && p.alineado === "der" && todoMayus(t)) tipo = "transicion";
      if (!tipo) {
        const enBloque = previo === "personaje" || previo === "parentesis" || previo === "dialogo";
        const tt = teatro(t);
        if (esEncabezado(t)) tipo = "escena";
        else if (esTransicion(t)) tipo = "transicion";
        else if (/^\(.*\)$/s.test(t) && enBloque) tipo = "parentesis";
        else if (tt) {
          poner({ tipo: "personaje", texto: mayus(tt.personaje) });
          if (tt.parentesis) poner({ tipo: "parentesis", texto: tt.parentesis });
          poner({ tipo: "dialogo", texto: tt.dialogo });
          continue;
        } else if (esNombre(t) && t.length <= 40 && sig && !esEncabezado(sig.texto) && !esTransicion(sig.texto) && (!todoMayus(sig.texto) || /^\(/.test(sig.texto))) tipo = "personaje";
        else if (previo === "personaje" || previo === "parentesis") tipo = "dialogo";
        else tipo = "accion";
      }
      if (tipo === "escena") { poner(elementoEncabezado(t)); continue; }
      if (tipo === "dialogo" && previo === "dialogo" && out.length) { out[out.length - 1].texto += "\n" + t; continue; }   // un diálogo en varios párrafos
      if (tipo === "parentesis") { poner({ tipo, texto: sinParentesis(t) }); continue; }
      poner({ tipo, texto: tipo === "personaje" ? mayus(t.replace(/:\s*$/, "")) : t });
    }
    g.elementos = out.length ? out : [{ tipo: "escena", texto: "" }];
    return normalizar(g);
  }

  /* las columnas de una planilla de guion, por su título */
  const COLUMNAS = [
    ["intext", /^(int ?\/ ?ext\.?|i\/e|interior ?\/ ?exterior|int\.? ?- ?ext\.?)$/],
    ["momento", /^(momento|hora|dia ?\/ ?noche|d ?\/ ?n|tiempo|time|day ?\/ ?night|luz)$/],
    ["parentesis", /(acotacion|parentesis|parenthetical|indicacion|tono|intencion)/],
    ["transicion", /(transicion|transition)/],
    ["toma", /^(plano|toma|shot|encuadre|tipo de plano|camara)$/],
    ["numero", /^(n|no|nro|num|numero|n°|nº|#|n de escena|numero de escena|scene number|scene #|sc|esc)$/],
    ["encabezado", /(encabezado|lugar|locacion|location|decorado|slug|ambiente|scene heading|set)/],
    ["personaje", /(personaje|quien|character|habla|locutor|^voz$|actor)/],
    ["accion", /(accion|descripcion|action|description|^video$|imagen|visual|que pasa|situacion)/],
    ["dialogo", /(dialogo|parlamento|texto|dialogue|linea|^lines?$|^audio$|bocadillo|frase)/],
    ["escena", /^(escena|scene|esc\.)$/],
  ];
  const normal = (s) => sinAcentos(str(s)).toLowerCase().replace(/[:.]+$/, "").replace(/\s+/g, " ").trim();
  function rolDe(titulo) {
    const n = normal(titulo);
    if (!n) return null;
    for (const [rol, re] of COLUMNAS) if (re.test(n)) return rol;
    return null;
  }
  function cabecera(filas) {
    let mejor = null;
    for (let r = 0; r < Math.min(6, filas.length); r++) {
      const idx = {};
      filas[r].forEach((c, k) => { const rol = rolDe(c); if (rol && idx[rol] == null) idx[rol] = k; });
      const n = Object.keys(idx).length;
      if (n >= 2 && (!mejor || n > mejor.n)) mejor = { fila: r, idx, n };
    }
    return mejor;
  }
  function prefijo(ie) {
    const n = normal(ie).replace(/\s/g, "");
    if (/^(int\/?ext|i\/e|interior\/exterior|int-ext)/.test(n)) return "INT./EXT.";
    if (/^(ext\/?int)/.test(n)) return "EXT./INT.";
    if (/^int/.test(n)) return "INT.";
    if (/^ext/.test(n)) return "EXT.";
    return mayus(ie.trim());
  }
  /** Elige la hoja que parece un guion: la primera con títulos de columna
   *  conocidos o, si ninguna, la primera con algo escrito. */
  function elegirHoja(hojas) {
    const lista = (hojas || []).filter((h) => h && h.filas && h.filas.some((f) => f.some((c) => str(c).trim())));
    return lista.find((h) => cabecera(h.filas)) || lista[0] || { nombre: "", filas: [] };
  }

  /** Una planilla (filas de celdas) → guion. Con títulos de columna
   *  conocidos (Escena, Lugar, Int/Ext, Momento, Acción, Personaje,
   *  Diálogo, Acotación, Plano, Transición) cada fila da sus elementos; sin
   *  títulos, dos columnas son PERSONAJE | diálogo y una sola, párrafos. */
  function dePlanilla(filas) {
    const F = (filas || []).map((f) => (f || []).map((c) => limpio(c).trim()));
    const cab = cabecera(F);
    if (!cab) {
      const usadas = new Set();
      F.forEach((f) => f.forEach((c, k) => { if (c) usadas.add(k); }));
      const cols = [...usadas].sort((a, b) => a - b);
      if (cols.length === 2) {
        const [a, b] = cols;
        const nombres = F.filter((f) => f[a] && f[b]).filter((f) => esNombre(f[a]) && !esEncabezado(f[a])).length;
        if (nombres >= Math.max(1, F.filter((f) => f[a] && f[b]).length / 2)) {
          const ps = [];
          for (const f of F) {
            if (f[a] && esEncabezado(f[a])) ps.push({ texto: f[a] }, { texto: f[b] });
            else if (f[a] && f[b]) ps.push({ texto: "" }, { texto: f[a], estilo: "Character" }, { texto: f[b], estilo: "Dialogue" }, { texto: "" });
            else ps.push({ texto: "" }, { texto: f[a] || f[b] }, { texto: "" });
          }
          return deParrafos(ps);
        }
      }
      return deParrafos(F.map((f) => f.filter(Boolean).join(" ")));
    }
    const idx = cab.idx;
    const v = (f, rol) => (idx[rol] != null ? str(f[idx[rol]]).trim() : "");
    const cuerpo = F.slice(cab.fila + 1);
    const escenaNumerica = idx.escena != null && cuerpo.filter((f) => v(f, "escena")).every((f) => /^\d+[A-Z]?$/i.test(v(f, "escena")));
    const out = [];
    let clave = null;
    for (const f of cuerpo) {
      if (!f.some(Boolean)) continue;
      let enc = v(f, "encabezado"), numero = v(f, "numero");
      if (idx.escena != null) { if (escenaNumerica) numero = numero || v(f, "escena"); else enc = enc || v(f, "escena"); }
      const ie = v(f, "intext"), mom = v(f, "momento");
      let h = enc;
      if (h || ie) {
        if (ie && !RE_PREFIJO.test(h)) h = prefijo(ie) + " " + h;
        if (mom && !/\s[-–—]\s/.test(h)) h = h + " - " + mayus(mom);
      } else if (numero) h = "ESCENA " + numero;
      const k = h ? mayus(h.trim()) + "|" + numero : null;
      if (k && k !== clave) {
        const e = { tipo: "escena", texto: mayus(h.trim()) };
        if (numero && !/^ESCENA /.test(h)) e.numero = numero;
        out.push(e);
        clave = k;
      }
      if (v(f, "toma")) out.push({ tipo: "toma", texto: v(f, "toma") });
      if (v(f, "accion")) out.push({ tipo: "accion", texto: v(f, "accion") });
      const quien = v(f, "personaje"), dice = v(f, "dialogo"), par = v(f, "parentesis");
      if (quien && (dice || par)) {
        out.push({ tipo: "personaje", texto: quien });
        if (par) out.push({ tipo: "parentesis", texto: par });
        if (dice) out.push({ tipo: "dialogo", texto: dice });
      } else if (dice) {
        const tt = teatro(dice);
        if (tt) { out.push({ tipo: "personaje", texto: tt.personaje }); if (tt.parentesis) out.push({ tipo: "parentesis", texto: tt.parentesis }); out.push({ tipo: "dialogo", texto: tt.dialogo }); }
        else out.push({ tipo: "accion", texto: dice });
      }
      if (v(f, "transicion")) out.push({ tipo: "transicion", texto: v(f, "transicion") });
    }
    const g = nuevo();
    g.credito = "";
    g.elementos = out.length ? out : [{ tipo: "escena", texto: "" }];
    return normalizar(g);
  }

  /* ── el PDF ──────────────────────────────────────────────────────────── */

  /** Courier estándar sólo sabe WinAnsi: lo que no entra se cambia por algo
   *  que sí (comillas, guiones) o por «?», en vez de que pdf-lib se niegue. */
  function seguro(fuente, s) {
    const cache = fuente.__seguroGuion || (fuente.__seguroGuion = new Map());
    let out = "";
    for (const ch of str(s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, "...")) {
      if (!cache.has(ch)) { let ok = true; try { fuente.encodeText(ch); } catch (_) { ok = false; } cache.set(ch, ok); }
      out += cache.get(ch) ? ch : "?";
    }
    return out;
  }
  /** El guion en PDF, con las mismas páginas que se ven en el editor.
   *  Portada si tiene título. Devuelve los bytes (Uint8Array). */
  async function aPdf(PDFLib, g, opciones) {
    const o = opciones || {};
    const pag = paginar(g, o);
    const papel = PAPELES[pag.papel];
    const pdf = await PDFLib.PDFDocument.create();
    pdf.setTitle(str(g.titulo).trim() || "Guion");
    pdf.setCreator("LOW — editor de guiones");
    pdf.setProducer("LOW");
    if (str(g.autor).trim()) pdf.setAuthor(str(g.autor).trim().split("\n")[0]);
    const f = await pdf.embedFont(PDFLib.StandardFonts.Courier);
    const TAM = 12, COL = 7.2, X0 = 108, RENGLON = 12, ARRIBA = 72;
    const W = papel.ancho, H = papel.alto;
    const negro = PDFLib.rgb(0, 0, 0);
    const escribir = (p, t, x, y) => { const s = seguro(f, t); if (s) p.drawText(s, { x, y, size: TAM, font: f, color: negro }); };
    const ancho = (t) => f.widthOfTextAtSize(seguro(f, t), TAM);

    if (o.portada !== false && str(g.titulo).trim()) {
      const p = pdf.addPage([W, H]);
      const centro = (t, y) => escribir(p, t, (W - ancho(t)) / 2, y);
      let y = H * 0.62;
      centro(mayus(g.titulo.trim()), y);
      y -= RENGLON * 4;
      if (str(g.credito).trim()) { centro(g.credito.trim(), y); y -= RENGLON * 2; }
      for (const l of str(g.autor).trim().split("\n").filter(Boolean)) { centro(l, y); y -= RENGLON; }
      if (str(g.fuente).trim()) { y -= RENGLON * 2; for (const l of g.fuente.trim().split("\n")) { centro(l, y); y -= RENGLON; } }
      const abajo = [...str(g.contacto).trim().split("\n").filter(Boolean)];
      if (str(g.fecha).trim()) abajo.push(g.fecha.trim());
      abajo.forEach((l, k) => escribir(p, l, X0, 72 + (abajo.length - 1 - k) * RENGLON));
    }
    for (const hoja of pag.paginas) {
      const p = pdf.addPage([W, H]);
      if (hoja.numero > 1) { const n = hoja.numero + "."; escribir(p, n, X0 + 60 * COL - ancho(n), H - 36 - TAM); }
      hoja.renglones.forEach((r, k) => {
        if (!r.texto) return;
        const y = H - ARRIBA - (k + 1) * RENGLON + 2;
        const x = r.derecha ? X0 + (r.izq + r.ancho) * COL - ancho(r.texto) : X0 + r.izq * COL;
        escribir(p, r.texto, x, y);
        if (r.escena) {
          escribir(p, r.escena, X0 - 0.4 * 72 - ancho(r.escena), y);
          escribir(p, r.escena, X0 + 61.5 * COL, y);
        }
      });
    }
    return pdf.save();
  }

  /** El texto que entiende «Del guion al storyboard» (guion-tecnico.js
   *  `desglosar` y la IA): Fountain, con el título arriba. */
  function paraStoryboard(g) {
    const cuerpo = aFountain(Object.assign({}, g, { titulo: "", credito: "", autor: "", fuente: "", fecha: "", contacto: "" }), { portada: false });
    return (str(g.titulo).trim() ? "Title: " + str(g.titulo).trim() + "\n\n" : "") + cuerpo;
  }

  guion.formato = {
    TIPOS, DISENO, PAPELES, MARCAS, PREFIJOS, TIEMPOS, TRANSICIONES, EXTENSIONES,
    nombreTipo, siguienteTipo, tipoVacioEnter, tipoTab, tabCrea, tipoPorTexto,
    nuevo, normalizar, elemento, textoVisible, envolver, paginar, octavosTexto, duracion, moverEscena,
    partesEncabezado, nombreBase, personajes, lugares, tiempos, sugerir,
    deFountain, aFountain, deFdx, aFdx, deArchivo, aPdf, paraStoryboard,
    deParrafos, dePlanilla, elegirHoja, tipoDeEstilo,
  };
})(typeof window !== "undefined" ? window : globalThis);
