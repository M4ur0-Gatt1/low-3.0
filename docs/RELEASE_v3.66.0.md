# LOW 3.66.0 · LOW se maneja desde Claude (MCP), y la planilla de producción

## Nuevo: agentes de IA externos por MCP

LOW ahora es un servidor **MCP**. Un agente como **Claude Code** o **Claude Desktop** puede manejar el documento abierto en LOW mientras lo mirás: por ejemplo, «armá el storyboard con estas seis escenas», «dibujá una pelota que rebote en los cuadros 1 a 12» o «tildá el guion en la planilla».

Se activa en **Archivo → Conectar agentes de IA (MCP)…** con el botón **Activar**. El panel muestra lo que hay que pegar:

- **Claude Code**: un comando `claude mcp add …` para la terminal.
- **Claude Desktop** y otros clientes por stdio: el bloque para `claude_desktop_config.json`, que lanza `LOW.exe --mcp-stdio`.

Qué puede hacer el agente:

| Herramienta | Qué hace |
|---|---|
| `estado_documento` | Tamaño, fps, cuadros, capas con sus celdas, storyboard y planilla |
| `ver_cuadro` | Una imagen PNG del cuadro, para que el agente mire lo que dibujó |
| `ir_a_cuadro` | Mueve el cabezal y elige la capa |
| `nueva_capa` | Agrega una capa vector o bitmap |
| `dibujar` | Dibuja con formas SVG en la línea o en el color de un cuadro |
| `exponer` | Escribe en la X-sheet: sostiene o repite un dibujo en un tramo |
| `configurar_escena` | Tamaño, fps y largo |
| `storyboard_agregar` | Agrega paneles con acción, diálogo, notas y duración |
| `planilla` | Lee la planilla de producción y marca pasos |
| `deshacer` | Deshace o rehace, como Ctrl+Z / Ctrl+Y |

Seguridad:

- **Está apagado de fábrica.** Al activarlo, LOW escucha sólo en esta computadora (127.0.0.1) y pide una clave que genera él. **Cambiar la clave** invalida la anterior.
- Un pedido que viene de una página web abierta en el navegador se rechaza, aunque tenga la clave.
- El agente maneja **sólo el documento**: no puede leer ni escribir archivos, ejecutar comandos ni usar la red. Las herramientas del agente interno de LOW no se le ofrecen.
- Lo que dibuja pasa por un filtro: sólo formas y estilos. No pasan scripts, enlaces, imágenes ni `url()`.
- **Cada acción del agente es un paso de Ctrl+Z**, con «Agente:» en el nombre. El panel muestra lo último que hizo y la barra de estado dice qué está haciendo.
- En modo seguro LOW no acepta agentes.

## Nuevo en main: la planilla de producción

Llega a la versión publicada la **planilla de producción** (Ventana → Planilla de producción…): las etapas de un corto, preproducción, producción y postproducción, con sus pasos para tildar, notas y quién hace cada uno. Vive dentro del `.low` y cada cambio se deshace con Ctrl+Z.
