# LOW 3.67.0 · La IA adentro del editor de código, y Gemini 4 Neon

## Nuevo: pedirle cambios a la IA sobre el código, con diff

En el editor de código:

- **Ctrl+I** sobre lo que tengas seleccionado (o en la línea del cursor) abre un panel ahí mismo. Escribís el pedido, por ejemplo «agregá manejo de errores» o «pasalo a async», y la IA propone el código nuevo.
- La propuesta se muestra como **diff**: en rojo lo que sale, en verde lo que entra.
- **Ctrl+Enter** acepta y **Esc** descarta. Un cambio aceptado se deshace entero con un solo **Ctrl+Z**.
- Si mientras la IA pensaba cambiaste ese código, LOW no lo pisa: te avisa y podés pedirlo de nuevo.
- **Clic derecho** en el editor: «Editar con IA…», «Explicar la selección» (o el archivo) y «Arreglar el último error con IA».
- Cuando **Ejecutar** termina con error, la terminal ofrece **✦ Arreglar con IA**. La IA recibe el archivo y el error, devuelve el arreglo como diff y explica la causa.

Se usa el proveedor y el modelo elegidos arriba. El panel dice cuál es, cuánto tardó y cuánto costó.

## Gemini, al día: Gemini 4 Neon de fábrica

- El modelo de Gemini por defecto ahora es **gemini-4-neon**: casi tan capaz como Gemini 4 Carbon, unas tres veces más rápido y más barato.
- El selector muestra primero Neon, Carbon y Hydrogen, después los Gemini 3.x. Ya no aparecen los modelos que no sirven para chatear (voz, imágenes, música, embeddings).
- **Si tenías elegido gemini-2.5-flash o -pro** (deprecados por Google), o un 2.0 o 1.5 (apagados), pasa solo a gemini-4-neon. La clave de API se conserva.
- Los Gemini 3 y 4 siempre razonan antes de responder. LOW ahora les da tiempo y lugar para hacerlo: antes, una respuesta larga podía cortarse o llegar vacía.
- Los costos de Carbon, Neon, Hydrogen y 3.5 Flash-Lite se calculan con sus precios reales.
- Opcional: `"reasoning_effort"` en la configuración de Gemini (`low`, `medium`, `high`, `xhigh`) regula cuánto piensa.
- Como respaldo rápido se usa gemini-3.5-flash-lite, y para imágenes gemini-4-hydrogen.
