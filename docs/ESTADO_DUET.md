# Estado del trabajo de Claude Duet en LOW

Lo arma la sesión de Claude Duet que trabaja en la tarea «Mejorar y mantener al día Low». Sirve para que cualquier otra sesión que trabaje en el repositorio sepa qué hay hecho, qué está en curso y qué no conviene tocar.

## Cómo llega el trabajo

Como parches apilados (`git am`, en orden) sobre **v3.68.1 (59c2149)**. No se sube nada a GitHub sin el sí de Mauro.

| # | Parche | Qué hace |
|---|--------|----------|
| 1 | `low-circuito-del-trazo.patch` | Estabilidad §3.1: el circuito del trazo por etapas (`ui/drawing/circuito-trazo.js`), sin envolturas. |
| 2 | `low-partir-app-js.patch` | §3.2: 12 áreas de `app.js` a `ui/app/`. |
| 3 | `low-pruebas-fiables.patch` | §2: `check_reproduccion_fluida_ui` deja de medir la máquina. |
| 4 | `low-partir-app-js-2.patch` | §3.2: 18 áreas más; `app.js` queda en 7 763 líneas. |
| 5 | `low-motor-3d.patch` | §3.3: `webgl-design3d.ts` partido en `motor-tomas.ts`, `motor-terreno.ts` y `motor-taller.ts`; estudio 3D rearmado en `ui/estudio3d/`. |
| 6 | `low-escena-pesada.patch` | Fase 4: la escena de referencia pesada (`tools/escena_pesada.js`, `tools/check_escena_pesada_ui.js`) y abrir más liviano. |
| 7 | `low-guion-tecnico.patch` | Del guion al guion técnico y al storyboard (este archivo viene acá). |

El detalle de los parches 1 a 6 está en `docs/CAMINO_ESTABILIDAD.md`.

## Parche 7: del guion al storyboard

Pedido de Mauro (19-dic-2026): subir un guion y que LOW arme el guion técnico y las páginas del storyboard, sin ilustraciones, con la descripción de cada plano.

- **Dónde se usa:** Ventana → «Del guion al storyboard…», el botón «Desde un guion…» del storyboard, o «Ir» en el paso Guion de la planilla de producción.
- **Entrada:** archivo de texto, Markdown, Fountain, Word (`.docx`), OpenDocument (`.odt`) o PDF (lo lee pdf.js en la ventana), o el texto pegado.
- **Guion técnico:** con la IA configurada en LOW (`main.py` `guion_tecnico` → `guion_archivo.py`). Sin IA, o si no responde, un desglose básico que avisa que es un borrador.
- **Tabla editable:** tipo de plano y ángulo con la escala del generador de tomas, movimiento, acción, diálogo, sonido, duración, transición y notas.
- **Crear storyboard:** un panel por plano en el documento, sin dibujo, con su toma, su descripción y su duración en cuadros. Un solo Ctrl+Z los saca.
- **Salidas:** guion técnico en PDF (A4 apaisado) y CSV (punto y coma, para la planilla en castellano), y páginas de storyboard en PDF (seis recuadros por hoja; si el plano ya tiene dibujo capturado, lo lleva).
- **Archivos:** `ui/storyboard/guion-tecnico.js` (modelo), `ui/panels/guion-panel.js` (ventana), `ui/design/guion-tecnico.css`, `guion_archivo.py`, `main.py` (`abrir_guion`, `guion_tecnico`), `ui/mock-api.js`, `ui/storyboard/board-view.js`, `ui/index.html`, `ui/panels/produccion.js`, `LOW.spec` y `LOW_fast.spec`.
- **Pruebas:** `tools/run_guion_tecnico_tests.js`, `tools/check_guion_tecnico_backend.py` y `tools/check_guion_tecnico_ui.js`, en la CI.
- **Sin probar:** el pedido a un proveedor de IA real (acá no hay clave). El pedido y la lectura de la respuesta están probados con un proveedor de prueba.

## Operaciones de formas (después de la 3.71.0)

Pedido de Mauro (20-dic-2026), primera de las mejoras propuestas: unir, restar, intersecar y excluir formas, como el Buscatrazos de Illustrator.

- **Dónde se usa:** Edición → «Unir formas», «Restar la de adelante», «Intersecar formas» y «Excluir la superposición»; los cuatro botones de «Formas» en la barra de la Flecha (se prenden con dos formas elegidas; a menos de 1240 px de ancho se esconden); y la fila «Formas» del inspector con varias elegidas.
- **Cómo:** `ui/vector/operaciones-formas.js` con Paper.js 0.17.0 (MIT, en `ui/vendor/paper/`), que opera sobre Bézier: las curvas siguen siendo curvas. Paper se carga la primera vez que se usa.
- **Estilo:** el de la forma de adelante; al restar, el de la de atrás. Se copian la pintura y la paleta (`data-stk`, `data-fil`), nunca los datos del pincel.
- **Qué entra:** trazados, rectángulos, círculos, elipses, polígonos y polilíneas, sueltos o en grupos, con sus transformaciones. Un grupo solo opera entre sus piezas. No entran textos, imágenes, mapas de bits, piezas del rig ni algo bloqueado (se avisa y no se toca nada). Tope: 2500 piezas.
- **Prueba:** `tools/check_operaciones_formas_ui.js`, en la CI.

## En main

Los parches 1 a 7 y el editor de guiones entraron a main con el PR 4, en la 3.71.0 (20-dic-2026).

## Lo que sigue en el camino

- Fase 4: medir la escena pesada en la app real (`node tools/escena_pesada.js escena-pesada.low` escribe el archivo); el cuadro más largo al arrastrar con la escena cargada; decidir si la caché del play se prepara sola.
- Seguir partiendo lo que queda de `app.js` (arranque, documentos, rig, línea de tiempo, guardado), por funciones.
