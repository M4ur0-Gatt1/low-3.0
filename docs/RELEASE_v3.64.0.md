# LOW 3.64.0 · Marioneta: editar el movimiento del rig

Esta versión se basa en **Marionette**, el complemento de Blender que Animatica publicó en octubre de 2026 para posar y corregir animación. Marionette promete posar arrastrando una mano, un pie o la cadera, y editar un movimiento ya hecho.

## Lo que LOW ya tenía

- **IK de dos huesos con pole,** con el codo o la rodilla visibles y animables.
- **Pies y manos clavados por tramos:** al mover la cadera, el apoyo no se mueve y todo entra en un solo Ctrl+Z.
- **Cebolla de poses.**
- **El arco de la pieza.**

## Lo nuevo

Todo está en el menú **Animación**, salvo el arco, que se usa en la mesa.

### La trayectoria se arrastra

Con **Arco** prendido, los puntos del arco de la pieza se pueden agarrar con el mouse:

- **Arrastrar un punto** posa ese cuadro. Si la pieza es parte de una cadena IK, mueve el objetivo de la cadena. Si es FK, gira la pieza hasta que su punta queda donde se soltó.
- **Con Alt,** un punto clave (los naranjas) se arrastra a lo largo del arco para pasar la clave a otro cuadro (retiming). Se lleva también las claves de la cadena: objetivo, pole y apoyo.
- **Un clic** sin arrastrar lleva a ese cuadro.

### «Alcance de la pose…» (el Reach de Marionette)

Con el alcance prendido (N cuadros para cada lado), corregir la pose de una pieza en un cuadro también arrastra sus claves vecinas. Las más cercanas se mueven casi lo mismo y las más lejanas cada vez menos, con atenuación suave o lineal. Así una corrección no deja un pico suelto en el medio del movimiento.

- Sirve para FK, IK y el arco.
- Es un solo Ctrl+Z.
- Las secuencias (captura, pegado) no se extienden.
- Viene apagado y LOW recuerda el ajuste.

### «Suavizar claves del rig…»

Cada clave del tramo se acerca a lo que darían sus vecinas. Saca el temblor de una captura o de un posado a mano.

- Se aplica a la pieza elegida y lo que cuelga de ella, a una sola pieza o a todo el rig.
- La primera y la última clave no se tocan.
- Con fuerza máxima va a mitad de camino, para que un zigzag se aplane en vez de darse vuelta.

### «Revisar el movimiento del rig…» (el Motion Check)

Revisa el tramo sin cambiar nada y busca:

- **Apoyos que patinan:** pies o manos clavados que se mueven entre dos claves, con el tramo, el cuadro peor y cuántos píxeles se movieron.
- **Saltos:** piezas que en un cuadro se apartan mucho del camino entre sus vecinos o giran de golpe. Un movimiento rápido pero parejo no cuenta.

Un clic en un problema elige la pieza y lleva a ese cuadro.

## Lo que todavía no tiene

- **El posado de cuerpo entero con un modelo aprendido.** En Marionette, tirar de la mano mueve la columna. LOW resuelve cadenas de dos huesos.
- **El zoótropo:** los cuadros vecinos uno al lado del otro para posar sin mover el cabezal.

## Pruebas

- **`tools/run_marioneta_tests.js`** (nueva, en el build): 46 casos.
  - Interpolación sin la clave y pesos del alcance.
  - Alcance enganchado al documento, con un solo Ctrl+Z y el canal de curvas en sincronía.
  - Suavizado por rama.
  - Retiming con el objetivo de la cadena.
  - Un pie clavado que patina entre claves.
  - Un salto.
  - Posar desde el arco, en FK y en IK.
- **`tools/check_marioneta_ui.js`** (nueva, en el build): con el mouse y el rig humano.
  - Arrastrar un punto del arco deja una clave y la punta apunta adonde se soltó; un Ctrl+Z la saca.
  - Un clic en un punto lleva a su cuadro.
  - El alcance desde su diálogo, con un Ctrl+Z que deshace todo.
  - «Revisar» encuentra el salto y lleva a su cuadro.
  - «Suavizar» lo baja sin tocar las puntas.
