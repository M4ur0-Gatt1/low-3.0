# LOW 3.68.1 · Imprimir recuerda la configuración, y varios PDF en una sola ventana

## Imprimir: con lo de la última vez

Antes, **Imprimir…** (Ctrl+P) en el editor PDF abría el diálogo de Windows, que empieza de cero cada vez. Había que elegir otra vez impresora, papel, doble faz y el resto.

Ahora abre un panel de LOW que ya trae **lo que usaste la última vez**:

- **Impresora.** La primera vez aparece la predeterminada de Windows.
- **Papel.** «Como el PDF» (un plano A3 sale en A3), o A4, A3, A2, Carta u Oficio. Si el papel es más chico, la hoja entra entera.
- **Orientación**, **copias**, **color o blanco y negro** y **doble faz** (borde largo o corto).
- **Páginas:** todas, la actual o un rango (1-3, 5). El rango vale sólo para ese trabajo y no se recuerda.

Con **Enter** imprime directo, sin abrir otro diálogo. LOW guarda estas opciones en su configuración, así que se mantienen al cerrar y volver a abrir LOW.

Las opciones propias del driver, como la bandeja, el grapado o la impresión retenida con PIN de la Ricoh, se configuran con **Preferencias de la impresora…**. Ese botón abre las preferencias del driver, y Windows las guarda para esa impresora: valen para todo lo que imprimas después.

**Diálogo de Windows…** sigue disponible para un trabajo fuera de lo común.

## Varios PDF con «Abrir con → LOW»: una sola ventana, con pestañas

Si elegís varios PDF (por ejemplo, las 4 hojas de un plano) y usás «Abrir con → LOW», Windows arranca un LOW por cada archivo. Antes eso abría 4 ventanas, y las 3 de más no conservaban preferencias.

Ahora:

- El primer LOW abre la ventana y los demás le pasan su archivo. Si LOW ya estaba abierto, los PDF van a esa ventana.
- El editor PDF tiene **pestañas**: cada PDF abierto suma una, ordenadas por nombre (hoja 1, 2, 3, 4).
- Abrir otro PDF desde el editor también suma una pestaña y no reemplaza al que estaba.
- Si abrís un PDF que ya está abierto, LOW va a su pestaña.
- La **✕ de una pestaña** cierra ese PDF. La **✕ de la barra** cierra todos y vuelve a LOW. Si hay cambios sin guardar, pregunta por cada uno.

## Arreglo: una ventana de LOW podía cargar la interfaz de otro LOW

Cuando había otro LOW abierto, las ventanas de más arrancaban todas en el mismo puerto. Una de ellas podía terminar mostrando la interfaz de otro LOW, por ejemplo la de una versión vieja todavía abierta. Ahora cada una usa un puerto libre propio.
