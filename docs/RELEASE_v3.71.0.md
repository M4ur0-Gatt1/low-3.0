# LOW 3.71.0 · Editor de guiones, del guion al storyboard y más estabilidad

## Editor de guiones

Ventana → «Editor de guion…», o el paso Guion de la planilla de producción.

- **Formato de cine:** encabezado de escena, acción, personaje, paréntesis, diálogo, transición, toma y general, con los márgenes de la industria (Courier 12, Carta o A4, una página por minuto).
- **Teclado como en los editores profesionales:** Enter pasa al elemento que sigue (Personaje → Diálogo → Acción…), Tab cambia el tipo o abre un paréntesis, Shift+Enter agrega un renglón, Ctrl+1…8 elige el tipo.
- **Autocompletado:** personajes, (V.O.) y otras extensiones, INT./EXT., lugares ya usados, DÍA/NOCHE y transiciones.
- **Páginas en vivo:** se ve dónde empieza cada página; la vista «Páginas» muestra las hojas como salen, con (MORE)/(CONT'D) y números de escena opcionales.
- **Navegador de escenas:** en qué página empieza cada una y cuánto dura (en octavos); un clic lleva a la escena, y se reordenan arrastrando o con ↑↓.
- **Archivos:** abre y guarda Fountain (.fountain) y Final Draft (.fdx), y exporta PDF con portada. El borrador se guarda solo mientras escribís.
- **Al storyboard:** un botón lo pasa a «Del guion al storyboard».

## Del guion al storyboard

Ventana → «Del guion al storyboard…», el botón «Desde un guion…» del storyboard, o el paso «Guion técnico» de la planilla.

- Subí un guion (texto, Markdown, Fountain, Word, OpenDocument o PDF) o pegalo, y LOW arma el **guion técnico** con la IA configurada: tipo de plano, ángulo, movimiento, acción, diálogo, sonido, duración, transición y notas, en una tabla editable. Sin IA, arma un desglose básico que avisa que es un borrador.
- **Crear storyboard:** un panel por plano, sin dibujo, con su toma, su descripción y su duración. Un solo Ctrl+Z los saca.
- **Salidas:** guion técnico en PDF (A4 apaisado) y CSV, y páginas de storyboard en PDF (seis recuadros por hoja).

## Estabilidad

- El circuito del trazo, ordenado por etapas.
- `app.js` partido por áreas en `ui/app/` (de unas 16 800 a 7 763 líneas) y el motor 3D partido en tomas, terreno y taller de personaje: el mismo LOW, más fácil de arreglar sin romper otra cosa.
- Abrir escenas pesadas es más liviano, y hay una escena de referencia pesada para medirlo.
- La prueba de reproducción fluida ya no depende de la velocidad de la máquina, y la CI corre las pruebas en cada pull request.
