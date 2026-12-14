# LOW 3.66.1 · Abrir un PDF desde «Abrir documento»

## Arreglo: «Unexpected token '%'… is not valid JSON» al abrir un PDF

Si se elegía un PDF en **Archivo → Abrir documento…** (Ctrl+O), LOW lo intentaba leer como un documento de animación `.low` y mostraba «No pude abrir el documento: Unexpected token '%', "%PDF-1.4"… is not valid JSON».

- **El PDF ahora se abre en el editor PDF**, igual que desde Archivo → Abrir PDF.
- El diálogo de «Abrir documento» muestra de entrada los documentos de LOW y los PDF. También deja elegir sólo `.low`, sólo PDF o todos los archivos.
- **«Abrir con → LOW»** sobre un PDF en Windows también lo abre en el editor PDF.
- Un PDF guardado sin la extensión `.pdf` se reconoce igual.
- Los `.low` se abren como siempre.
