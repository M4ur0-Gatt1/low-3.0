# LOW 3.65.1 · LOW arranca aunque la configuración se haya roto, e imprimir PDF

## Arreglo: «JSONDecodeError» al abrir LOW

Si LOW se cerraba a la fuerza justo mientras guardaba la configuración (por ejemplo, colgado al cerrar la ventana), `config.json` podía quedar vacío. Desde ese momento LOW no volvía a arrancar: se caía con `json.decoder.JSONDecodeError: Expecting value: line 1 column 1`.

- **Guardar ya no puede dejar el archivo vacío.** Ahora se escribe en un archivo aparte y se reemplaza el original de una sola vez. Antes de hacerlo, la versión anterior queda guardada como `config.json.bak`.
- **Si la configuración está vacía o rota, LOW arranca igual.** El archivo roto se aparta (`config.json.roto-<fecha>`) y se recupera la copia `.bak`, con las claves de API. Si no hay copia, LOW arranca con la configuración de fábrica.

Con una configuración que ya quedó vacía en una versión anterior no hay copia para recuperar. LOW arranca con la configuración de fábrica y hay que volver a cargar las claves de API.

## Nuevo: imprimir desde el editor PDF

Hay un botón **Imprimir…** en la barra del editor PDF, junto a «Guardar como…», y también funciona con **Ctrl+P**. Los dos abren el diálogo de impresión de Windows.

- Ahí se elige la impresora (Ricoh o cualquier otra). Las opciones de su driver, como bandeja, doble faz, grapado o impresión retenida con PIN, están en «Preferencias».
- Cada página se imprime a 300 ppp, con el tamaño y la orientación de su hoja. Un PDF que mezcla hojas verticales y apaisadas sale bien, y las páginas giradas salen giradas.
- Se imprimen las anotaciones y los campos llenos del formulario. Las anotaciones marcadas como «no imprimir» no salen, igual que en Acrobat.
- En macOS y Linux se abre el diálogo de impresión del sistema a través del navegador interno.
