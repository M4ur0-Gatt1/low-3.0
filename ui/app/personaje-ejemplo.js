/* ══ PERSONAJE DE EJEMPLO y tutorial del rig ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ PERSONAJE DE EJEMPLO ═══════════════════════════════════════════════════
   Un muñeco ya riggeado y animado, para aprender el flujo tocando algo que
   funciona en vez de armarlo a ciegas desde cero. Cinco piezas, tres niveles
   de jerarquía y un saludo de tres claves: alcanza para ver la cadena, los
   pivotes, el sostener del dibujo y la interpolación, todo junto. */
const DZ_EJEMPLO_SVG = [
  '<g id="pie_izq"><path d="M378 552h42q15 0 18 17H374z" fill="#34445f" stroke="#202936" stroke-width="3"/></g>',
  '<g id="pie_der"><path d="M438 552h42q15 0 18 17H434z" fill="#34445f" stroke="#202936" stroke-width="3"/></g>',
  '<g id="pierna_inf_izq"><rect x="383" y="478" width="34" height="82" rx="15" fill="#efb08e" stroke="#3a3030" stroke-width="3"/></g>',
  '<g id="pierna_inf_der"><rect x="443" y="478" width="34" height="82" rx="15" fill="#efb08e" stroke="#3a3030" stroke-width="3"/></g>',
  '<g id="muslo_izq"><rect x="376" y="405" width="44" height="82" rx="18" fill="#3b5278" stroke="#202936" stroke-width="3"/></g>',
  '<g id="muslo_der"><rect x="440" y="405" width="44" height="82" rx="18" fill="#3b5278" stroke="#202936" stroke-width="3"/></g>',
  '<g id="pelvis"><path d="M370 382h108l-9 43h-90z" fill="#263650" stroke="#202936" stroke-width="3"/></g>',
  '<g id="abdomen"><path d="M379 326h90v64h-90z" fill="#d94b38" stroke="#3a3030" stroke-width="3"/></g>',
  '<g id="pecho"><path d="M371 258Q424 236 477 258l-4 76h-98z" fill="#e85d3f" stroke="#3a3030" stroke-width="3"/></g>',
  '<g id="cuello"><rect x="406" y="224" width="36" height="42" rx="15" fill="#efb08e" stroke="#3a3030" stroke-width="3"/></g>',
  '<g id="cabeza"><circle cx="424" cy="180" r="58" fill="#f2bb98" stroke="#3a3030" stroke-width="3"/>',
  '<path d="M369 177Q365 112 424 112q58 3 56 67-25-36-87-30z" fill="#263650"/>',
  '<circle cx="405" cy="180" r="5" fill="#27313d"/><circle cx="443" cy="180" r="5" fill="#27313d"/>',
  '<path d="M405 207q19 14 38 0" fill="none" stroke="#8c453d" stroke-width="3" stroke-linecap="round"/></g>',
  '<g id="hombro_izq"><path d="M374 258q-29 0-40 25l37 17 27-38z" fill="#d94b38" stroke="#3a3030" stroke-width="3"/></g>',
  '<g id="hombro_der"><path d="M474 258q29 0 40 25l-37 17-27-38z" fill="#d94b38" stroke="#3a3030" stroke-width="3"/></g>',
  '<g id="brazo_izq"><rect x="296" y="281" width="86" height="38" rx="18" fill="#e85d3f" stroke="#3a3030" stroke-width="3" transform="rotate(-25 374 281)"/></g>',
  '<g id="brazo_der"><rect x="466" y="281" width="86" height="38" rx="18" fill="#e85d3f" stroke="#3a3030" stroke-width="3" transform="rotate(25 474 281)"/></g>',
  '<g id="antebrazo_izq"><rect x="245" y="335" width="82" height="34" rx="16" fill="#efb08e" stroke="#3a3030" stroke-width="3" transform="rotate(-52 315 337)"/></g>',
  '<g id="antebrazo_der"><rect x="521" y="335" width="82" height="34" rx="16" fill="#efb08e" stroke="#3a3030" stroke-width="3" transform="rotate(52 533 337)"/></g>',
  '<g id="mano_izq"><circle cx="259" cy="405" r="21" fill="#f2bb98" stroke="#3a3030" stroke-width="3"/></g>',
  '<g id="mano_der"><circle cx="589" cy="405" r="21" fill="#f2bb98" stroke="#3a3030" stroke-width="3"/></g>'
].join("");

// pieza: [pivote x, pivote y, de quién cuelga]
const DZ_EJEMPLO_RIG = {
  pelvis:            [424, 405, null],
  abdomen:           [424, 390, "pelvis"],
  pecho:             [424, 330, "abdomen"],
  cuello:            [424, 258, "pecho"],
  cabeza:            [424, 230, "cuello"],
  hombro_izq:        [424, 270, "pecho"],
  brazo_izq:         [374, 281, "hombro_izq"],
  antebrazo_izq:     [315, 337, "brazo_izq"],
  mano_izq:          [259, 405, "antebrazo_izq"],
  hombro_der:        [424, 270, "pecho"],
  brazo_der:         [474, 281, "hombro_der"],
  antebrazo_der:     [533, 337, "brazo_der"],
  mano_der:          [589, 405, "antebrazo_der"],
  muslo_izq:         [398, 410, "pelvis"],
  pierna_inf_izq:    [400, 482, "muslo_izq"],
  pie_izq:           [400, 552, "pierna_inf_izq"],
  muslo_der:         [462, 410, "pelvis"],
  pierna_inf_der:    [460, 482, "muslo_der"],
  pie_der:           [460, 552, "pierna_inf_der"]
};

// un saludo: tres claves y LOW rellena el medio
const DZ_EJEMPLO_CLAVES = {
  hombro_der:{ 1: 0, 7: -10, 13: 0 },
  brazo_der: { 1: 0, 7: -68, 13: -12 },
  antebrazo_der:{ 1: 0, 7: -46, 13: 8 },
  mano_der:  { 1: 0, 7: -18, 13: 6 },
  cabeza:    { 1: 0, 7: -7, 13: 2 }
};
const DZ_EJEMPLO_LARGO = 13;

async function dzRigEjemplo() {
  if (DZ.dirty || dzHayDibujoEnLaMesa() || (DZ.doc && DZ.doc.scene.lastFrame() > 1)) {
    const sigo = await dzRigEjemploConfirmar();
    if (!sigo) return;
  }
  // Se puede entrar por Ayuda sin haber abierto nunca el entorno de dibujo:
  // entonces no hay lienzo, ni panel del rig, ni nada donde poner al muneco.
  if ($("#designView").hidden) {
    try {
      const r = await api.new_design();
      if (r && r.path) await openDesign(r.path);
    } catch (_) { /* sin backend seguimos con el lienzo que haya */ }
    if ($("#designView").hidden) return dzSetStatus("Abrí o creá un lienzo primero");
  }
  // El panel del rig vive dentro del dock de animacion: con el dock cerrado se
  // abre el modo rig y no se ve ni un control. Se abre ANTES de armar nada.
  if (!DZ.anim && $("#dzAnimationDock")?.hidden) await dzAnimToggle();
  if (!dzCanvasSet(DZ_EJEMPLO_SVG)) return dzSetStatus("No hay lienzo donde poner el ejemplo");
  dzSyncCanvasDocument(true);
  if (!DZ.doc) await dzDocInit(); else dzDocCommit();
  if (!DZ.doc) return dzSetStatus("No se pudo abrir el personaje de ejemplo");

  for (const [id, [px, py, padre]] of Object.entries(DZ_EJEMPLO_RIG)) {
    DZ.doc.ensureRigBone(id, { name: id, elementId: id });
    DZ.doc.bindRigElement(id, id);
    DZ.doc.setRigPivot(id, { x: px, y: py });
    if (padre) DZ.doc.setRigParent(id, padre);
  }
  DZ.doc.setRigPinned("pelvis", true); dzRigAlambreDerivar(DZ.doc, "Personaje de ejemplo");
  // El ejemplo va SIN topes: es para aprender a animar, y encontrarse con un
  // codo que frena parece una falla del programa antes que una restriccion
  // puesta a proposito. Los topes se explican en el tutorial.

  // el personaje SOSTENIDO a lo largo de la escena: un rig se anima con poses
  const capa = DZ.doc.layer, celda = capa && capa.cellAt(1);
  if (capa && celda != null)
    for (let f = 2; f <= DZ_EJEMPLO_LARGO; f++) DZ.doc.setCell(f, celda, capa.id);

  for (const [id, claves] of Object.entries(DZ_EJEMPLO_CLAVES))
    for (const [frame, r] of Object.entries(claves))
      DZ.doc.setRigKey(id, +frame, { x: 0, y: 0, r, sx: 1, sy: 1 });

  DZ.doc.goTo(1);
  await dzRigOpen();                    // monta el panel y abre el modo, en orden
  dzRigSetMode("fk");
  dzRigSelectNode("brazo_der");
  dzMarkDirty();
  dzSetStatus("Personaje de ejemplo listo · dale a reproducir, o agarrá la manija del brazo y posalo");
}

function dzRigEjemploConfirmar() {
  return new Promise(resolve => {
    openModal(`<h2>Abrir el personaje de ejemplo</h2>
      <p class="sub"><b>Reemplaza el dibujo que hay en la mesa</b> por un muñeco ya riggeado.
      No se superpone: lo que está ahora se va, aunque esté guardado (se recupera reabriendo).</p>
      <div class="m-actions"><button class="ghost" id="dzEjX">Cancelar</button>
      <button class="primary" id="dzEjOk">Abrir el ejemplo</button></div>`);
    $("#dzEjX").onclick = () => { closeModal(); resolve(false); };
    $("#dzEjOk").onclick = () => { closeModal(); resolve(true); };
  });
}

function dzRigTutorial() {
  const paso = (n, t) => `<li><b>${n}</b> ${t}</li>`;
  openModal(`<h2>Cómo se riggea un personaje</h2>
    <div class="sub">El esqueleto de LOW en una pantalla · <b>Ayuda → Cómo se riggea</b> para volver acá</div>
    <div class="rigdoc">

      <p class="rigdoc-nota">El dibujo y el esqueleto son dos capas distintas. Las <b>piezas</b>
      son los objetos visibles; los <b>huesos</b> forman el alambre que los mueve. <b>Repartir</b>
      es el puente entre ambos. Por eso registrar una pieza nunca le agrega un pivote propio:
      el eje de giro pertenece al hueso que la controla.</p>

      <div class="rigdoc-abrir"><button class="primary" id="rigdocEjemplo">Abrir el personaje de ejemplo</button>
      <small>Un muñeco ya riggeado y animado, para seguir estos pasos tocando algo que funciona.</small></div>

      <h3>Tres pasos claros</h3>
      <p>Arriba del panel hay tres botones que ordenan <b>todo</b> el sistema:</p>
      <ul class="rigdoc-simb">
        <li><b>Construir</b> — armás el muñeco: registrás las piezas, movés los pivotes, decís
        de quién cuelga cada una, ponés topes. Acá <b>no se crean claves</b>: nada de lo que
        toques queda grabado en la animación, y la manija de posar ni siquiera aparece.</li>
        <li><b>Probar</b> — movés el esqueleto sin grabar. Sirve para comprobar jerarquía,
        pivotes y reparto; Escape restaura la pose anterior.</li>
        <li><b>Animar</b> — posás. La herramienta de posar queda puesta sola y cada gesto deja
        una clave en el cuadro donde estés parado. Los controles de armado desaparecen, así no
        rompés el rig sin querer.</li>
      </ul>
      <p>Dentro de <b>Animar</b> elegís <b>cómo</b> posar: <b>Directa</b> rota cada pieza por su
      pivote y los hijos siguen; <b>Inversa</b> te deja arrastrar la punta y acomoda la cadena
      sola. El renglón bajo los botones siempre dice qué gesto hace qué.</p>

      <h3>El camino corto: dibujar el alambre</h3>
      <p>Armar el muñeco pieza por pieza —elegirla, ponerle el pivote, decir de quién cuelga,
      vincularla— son cuatro pasos por parte. Con veinte partes, ochenta pasos. Hay un camino
      más corto:</p>
      <ol>
        ${paso("1", "En <b>Construir</b>, tocá <b>Crear hueso</b> y dibujá el monigote de alambre <b>encima</b> del personaje: arrastrá desde cada articulación hasta la siguiente. Empezá por el torso; si arrancás desde la punta del hueso anterior, la cadena se encadena sola.")}
        ${paso("2", "Tocá <b>Repartir el dibujo en el alambre</b>. Cada parte del dibujo se va con el hueso que le pasa más cerca.")}
        ${paso("3", "Pasá a <b>Probar</b> y mové brazos y piernas. No se graba ninguna clave; Escape restaura la pose.")}
        ${paso("4", "Cuando todo responda bien, pasá a <b>Animar</b>. El alambre ya contiene pivotes, jerarquía y qué pieza mueve cada hueso.")}
      </ol>
      <p class="rigdoc-tip">Lo que quede lejos del alambre no se asigna, y la barra de estado te
      dice cuántas quedaron afuera. Si una parte se fue al hueso equivocado, arreglala con
      <b>Mueve el dibujo</b>.</p>

      <h3>A · El personaje ya está dibujado por partes</h3>
      <ol>
        ${paso("1", "<b>Construir → Registrar.</b> Identifica las partes sueltas del dibujo. No crea huesos ni pivotes.")}
        ${paso("2", "Con <b>Alambre</b>, dibujá los huesos encima de esas partes, desde una articulación hasta la siguiente.")}
        ${paso("3", "Si hace falta, elegí un hueso y usá <b>Pivotes</b> para colocar con precisión su articulación. Alt+clic la restablece.")}
        ${paso("4", "Tocá <b>Repartir</b>: LOW vincula cada objeto con el hueso más cercano.")}
        ${paso("5", "Pasá a <b>Probar</b> y comprobá que ninguna pieza se desprenda.")}
        ${paso("6", "Pasá a <b>Animar</b>: recién ahí cada gesto deja una clave.")}
      </ol>

      <h3>B · Querés una cadena articulada</h3>
      <ol>
        ${paso("1", "<b>Construir → Crear hueso</b> y arrastrá desde la articulación hasta la punta.")}
        ${paso("2", "Para seguir la cadena, empezá el próximo arrastre <b>sobre la punta del anterior</b>: se engancha solo.")}
        ${paso("3", "El hueso toma el dibujo que tenga debajo. Si agarró otro, seleccioná la pieza correcta en la mesa y tocá <b>Mueve el dibujo</b>.")}
        ${paso("4", "Pasá a <b>Probar</b>, verificá la cadena y luego entrá en <b>Animar</b> para posar.")}
      </ol>

      <h3>El pivote de un hueso</h3>
      <p>Cada hueso tiene una articulación; las piezas no agregan puntos extra. Para cambiarla,
      elegí <b>Pivotes</b>, seleccioná el hueso y arrastrá su círculo. En <b>Editar</b>, Alt+arrastrar
      hace el mismo ajuste sin mover la geometría del hueso.</p>

      <h3>Posar</h3>
      <p><b>FK:</b> arrastrar el cuerpo del hueso o su punta lo <b>rota</b>; arrastrar la
      articulación lo <b>mueve</b> y los hijos siguen. Con <b>Auto-clave</b> cada gesto queda
      grabado en el cuadro actual; sin auto-clave, <b>Enter</b> graba y <b>Esc</b> descarta.</p>
      <p><b>IK:</b> elegí hombro, codo y extremo —tres nodos seguidos de la misma cadena—, tocá
      <b>Crear IK</b> y arrastrá el rombo. <b>Invertir</b> cambia para qué lado dobla el codo.</p>

      <h3>Animar el rig a lo largo de los cuadros</h3>
      <p>Un personaje riggeado se anima <b>con poses, no redibujándolo</b>: el mismo dibujo se
      sostiene a lo largo de la escena y lo que cambia cuadro a cuadro son las claves del rig.
      Por eso, con el modo rig abierto, <b>agregar un cuadro sostiene al personaje</b> en vez de
      darte una hoja en blanco. Fuera del rig, el botón sigue creando un dibujo nuevo, como
      siempre.</p>
      <p>Poné una pose cada tantos cuadros; LOW rellena el medio solo. Con claves en F1, F5 y F9
      los siete cuadros intermedios salen interpolados: no hay que tocarlos.</p>
      <p class="rigdoc-tip">Si caés en un cuadro donde el personaje no está expuesto, no hay nada
      que posar y la barra de estado te lo dice. Sostené su dibujo con <b>↔</b> en la hoja de
      tiempos y volvés a tener el muñeco.</p>

      <h3>El timing: curvas de interpolación</h3>
      <p>Las claves dicen <b>qué</b> pose y <b>cuándo</b>; la curva dice <b>cómo</b> se va de
      una a la otra. Sin curva, el movimiento sale a velocidad pareja de punta a punta, que es
      justo lo que hace que una animación parezca mecánica.</p>
      <p>La sección <b>Curva</b> del panel muestra el tramo donde estás parado —<i>F1 → F7</i>—
      con la recta de referencia punteada y la línea vertical del cuadro actual. Los cinco
      botones son los timings de siempre: <b>Recta</b>, <b>Suave</b> (arranca y termina
      despacio), <b>Arranca lento</b>, <b>Frena</b> y <b>Escalón</b>, que sostiene la pose
      entera y salta recién en la clave siguiente.</p>
      <p>Para afinarlo a mano, arrastrá las dos manijas. Si llevás una <b>por debajo del
      marco</b>, el valor se pasa para el otro lado antes de arrancar: eso es la
      <b>anticipación</b>, y es la razón por la que las manijas pueden salirse.</p>
      <p class="rigdoc-tip">Cambiar la curva no toca ninguna pose. Podés ajustar el timing todas
      las veces que quieras sin perder lo que clavaste.</p>

      <h3>Varios dibujos en una misma pieza</h3>
      <p>Una mano no rota: se <b>cambia</b> por otra mano. Lo mismo el pie, o la boca en la
      sincronía labial. Por eso una pieza puede tener varios dibujos y el cuadro decide cuál
      se ve.</p>
      <p>Dibujá la otra versión en la mesa, seleccionala, y con la pieza elegida tocá
      <b>Sumar dibujo</b> en la sección <b>Dibujos de la pieza</b>. Después, parado en el cuadro
      donde tiene que cambiar, hacé clic en el dibujo de la lista: vale <b>desde ahí hasta el
      próximo cambio</b>. Un dibujo no se interpola.</p>
      <p><b>Sin cambio acá</b> borra el cambio de este cuadro y deja que siga mandando el
      anterior. <b>Quitar</b> saca el dibujo de la pieza sin borrarlo del dibujo.</p>

      <h3>Doblar una pieza</h3>
      <p>Una pieza rígida sólo <b>rota</b>: sirve para un brazo, no para el pelo, una cola o
      una manga. Con <b>Dar curva</b>, la pieza pasa a doblarse.</p>
      <p>Aparecen tres puntos verdes sobre el dibujo. Arrastralos y la pieza se dobla siguiendo
      esa curva; el doblez queda clavado en el cuadro donde estás, así que se anima como
      cualquier otra cosa. <b>Sin doblez acá</b> borra el de este cuadro; <b>Quitar curva</b>
      devuelve la pieza a rígida y el dibujo a su forma.</p>
      <p class="rigdoc-tip">Para poder doblarse, la pieza pasa de forma a <b>trazo</b> — un
      rectángulo no se dobla. El programa lo hace solo al dar la curva y te lo avisa. El grosor
      del dibujo se mantiene: lo que cambia es por dónde pasa.</p>

      <h3>Qué es cada cosa en la mesa</h3>
      <ul class="rigdoc-simb">
        <li><i class="s-pivot"></i> el pivote: el punto sobre el que gira</li>
        <li><i class="s-root"></i> la raíz del personaje</li>
        <li><i class="s-bone"></i> el cuerpo de un hueso; de la punta sale la cadena</li>
        <li><i class="s-link"></i> el tirador de vínculo: arrastralo al pivote del padre</li>
        <li><i class="s-ik"></i> el objetivo de una cadena IK</li>
      </ul>
      <p class="rigdoc-tip">Con muchas piezas registradas, los pivotes lejanos se atenúan para
      dejar ver el dibujo. Siguen ahí: se agarran igual.</p>

      <h3>Si venís de Harmony o de OpenToonz</h3>
      <p>La jerarquía no se arma en la línea de tiempo: se arma <b>en la mesa</b>, arrastrando el
      cuadrado de una pieza hasta el círculo de la otra. Ese es el paso que no vas a encontrar
      donde lo buscás. El resto se traduce derecho: el <i>peg</i> es el nodo, el <i>center</i> es
      el botón Pivote, la Transform Tool es el modo FK, y los deformadores son Crear hueso.</p>

    </div>
    <div class="m-actions"><button class="primary" id="mCancel">Entendido</button></div>`);
  $("#mCancel").onclick = closeModal;
  const abrir = $("#rigdocEjemplo");
  if (abrir) abrir.onclick = () => { closeModal(); dzRigEjemplo(); };
}

async function dzRigOpen() {
  if (!DZ.anim && !DZ.doc) await dzAnimToggle();
  if (!DZ.anim && !DZ.doc) return;
  if (!DZ.rigMode) { dzRigToggle(); return; }
  $("#dzRigPanel").hidden = false; if (typeof dzRigAlambreDerivar === "function") dzRigAlambreDerivar(DZ.doc);
  $("#dzRigBtn").classList.add("active"); $("#tlRigOpen")?.classList.add("active");
  dzRigApplyLive(dzRigCur()); dzRigPanelSync(); dzRigOverlayRender();
}
