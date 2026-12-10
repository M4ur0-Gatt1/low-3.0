# LOW v3.65.0 — Editor PDF: leer y anotar como en Reader, editar como en Illustrator

Pedido de Mauro (dic-2026): «que se puedan abrir y editar PDFs al mejor estilo Illustrator y Adobe Reader».

## Cómo se entra

- **Archivo → «Abrir PDF (leer, anotar, editar)…»** del estudio 2D.
- **Clic en un `.pdf`** del árbol del proyecto: antes lo abría la app del sistema, ahora LOW.
- **Soltar un PDF** sobre la pantalla PDF lo abre (o lo une al abierto). Soltar un PNG/JPG lo coloca en la página.

## Leer (Reader)

Páginas dibujadas por pdf.js (el motor de Firefox), miniaturas, zoom (Ctrl+rueda, Ancho, Página),
Mano (H), seleccionar y copiar texto, **buscar** (Ctrl+F, sin importar acentos ni mayúsculas),
PDF con contraseña (la pide). Un PDF protegido o que pdf-lib no entiende queda **para leer**, con aviso.

## Anotar (Reader)

Resaltar, subrayar y tachar (se selecciona el texto y al soltar queda), nota, cuadro de texto, lápiz,
rectángulo, elipse y flecha. Son **anotaciones de verdad del PDF** con su apariencia dibujada: se ven
igual en Acrobat, Chrome o Edge y se siguen editando allá. Con Selección (V) se mueven, se escalan,
se recolorean, se les cambia el comentario y se borran — también las hechas en otros programas.

## Editar (Illustrator)

- **Selección (V)**: toma cualquier objeto de la página —texto (por renglón, como Acrobat), trazo,
  imagen, grupo— o varios (Shift, marco, Ctrl+A). Mover arrastrando o con flechas (Shift ×10),
  escalar con los tiradores (Shift proporcional), rotar 90°, espejar, X/Y/ancho/alto en puntos,
  relleno, trazo, «ninguno», grosor, borrar (Supr).
- **Doble clic en un texto** lo reescribe ahí mismo (o desde el panel). Mover o recolorear un texto
  **conserva su fuente incrustada**; reescribirlo usa la fuente estándar más parecida (Helvetica,
  Times o Courier, con negrita/itálica), como hace Acrobat cuando la incrustada no trae las letras.
- **Selección directa (A)**: nodos y manijas de los trazos (curvas incluidas).
- **Texto (T), Rectángulo (M), Elipse (L), Línea (\\), Imagen** agregan objetos de verdad al contenido.

Lo que se edita toca **sólo ese objeto** en el programa de la página; lo demás queda byte por byte
(fuentes, degradés, transparencias). Borrar un texto deja un avance vacío del mismo ancho: lo que
seguía en el renglón no se corre.

## Páginas y formularios

Rotar, duplicar, borrar, insertar en blanco, **unir otro PDF**, ordenar arrastrando la miniatura y
**extraer** páginas a un PDF nuevo (Ctrl/Shift para elegir varias). Formularios: texto, casillas,
opciones y listas (F).

Todo con **Ctrl+Z / Ctrl+Y** y **Guardar** (Ctrl+S, sólo encima del PDF que se abrió; se escribe
entero o nada) / **Guardar como** (Ctrl+Shift+S).

## Por dentro

- `ui/pdf/pdf-contenido.js`: lee el programa de la página (operadores, estado gráfico, texto con
  métricas de la fuente y ToUnicode) y lo edita por pedazos. Puro, sin DOM.
- `ui/pdf/pdf-documento.js`: páginas, anotaciones con apariencia, formularios y guardar (pdf-lib).
- `ui/pdf/pdf-editor.js` + `.css`: la pantalla.
- `ui/vendor/pdf/`: pdf.js 6.5 (Apache-2.0, build «legacy» para WebView2 viejos) y pdf-lib 1.17
  (MIT). Se cargan recién al abrir el primer PDF. No se usó PyMuPDF: es AGPL y LOW es MIT.
- `main.py`: `pdf_abrir`, `pdf_guardar`, `pdf_guardar_como` (sólo bytes y diálogos).

## Pruebas nuevas en el build

- `tools/run_pdf_tests.js` (41): objetos, mover/recolorear/borrar/reescribir texto con verificación
  en pdf.js, objetos nuevos, anotaciones, páginas, formularios, programas raros (`'`, `"`, TJ,
  q sin cerrar, imagen en línea).
- `tools/check_pdf_editor_ui.js`: con mouse y teclado — abrir desde el menú, arrastrar, rectángulo
  nuevo, Ctrl+Z/Y, resaltar, formulario, guardar y releer, y que las teclas no lleguen al 2D.

## Lo que todavía no hace

- Llevar una página de PDF al 2D como vectores animables (sigue el camino de Inkscape de «Importar personaje»).
- Firmas digitales con certificado, OCR de escaneados, editar texto por párrafos que fluyen.
- Imprimir desde LOW (se puede abrir con la app del sistema).
