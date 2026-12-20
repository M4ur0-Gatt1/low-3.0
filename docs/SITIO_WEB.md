# El sitio web de LOW

Se publica con GitHub Pages en **https://low.maurogatti.art/** (la dirección de GitHub, <https://m4ur0-gatt1.github.io/low-3.0/>, redirige ahí).

El sitio está en `sitio/`: HTML, CSS y un poco de JavaScript, sin bibliotecas ni build. Las páginas las escribe `tools/armar_sitio.py`: **se cambia el texto ahí y se vuelve a correr**. Si se toca un `.html` a mano, el cambio se pierde la próxima vez que se arme.

| Archivo | Qué es |
|---|---|
| `tools/armar_sitio.py` | Arma todas las páginas: portada, primeros pasos, tutoriales, preguntas, contanos, novedades, 404 |
| `sitio/contanos.html`, `sitio/js/contanos.js` | El formulario para contar errores e ideas: arma un correo y abre el programa de correo de quien escribe (la página no guarda ni manda nada). La dirección es `CORREO` en `tools/armar_sitio.py` |
| `sitio/css/sitio.css` | La identidad de LOW: Figtree y JetBrains Mono, negro, naranja `#F0450E` y celeste `#33B5E8`, la franja partida, Lado A / Lado B, el disco que gira |
| `sitio/js/sitio.js` | Menú del teléfono, lo que aparece al bajar, videos que corren sólo a la vista, capturas en grande y enlaces de descarga |
| `sitio/fonts/` | Las tipografías de LOW (`ui/fonts/`) recortadas a WOFF2; licencia OFL en `LICENCIA.txt` |
| `sitio/img/iconos.svg` | Los íconos del propio LOW (`ui/index.html`) más unos pocos del sitio dibujados igual |
| `sitio/img/` | Capturas reales de LOW |
| `sitio/video/` | LOW grabado de verdad (MP4 mudos, en loop, con su póster `.jpg`) |
| `.github/workflows/sitio.yml` | Revisa enlaces, imágenes, videos e íconos, y publica `sitio/` en GitHub Pages |

## Verlo en la computadora

```powershell
python tools/servidor_mock.py 8795
```

y abrir <http://127.0.0.1:8795/sitio/index.html>. (Sirve la raíz del repo; el mismo servidor sirve LOW en modo prueba en `/ui/index.html?mock=1`.)

## Mantenerlo al día

- **Textos.** En `tools/armar_sitio.py`, y después:
  ```powershell
  python tools/armar_sitio.py
  ```
  Al final llama solo a `tools/novedades_sitio.py`, que rearma la lista de todas las versiones.
- **Descargas.** No hay que tocar nada: `js/sitio.js` le pide a GitHub el último release y cada botón va directo a su archivo (`LOWSetup-X.exe`, `LOW.exe`, `LOW-macos.zip`, `LOW-linux`). Sin JavaScript, o si GitHub no responde, los botones llevan a la página del último release.
- **Novedades.** Con cada versión: sumar la tarjeta nueva arriba de todo en la lista `V` de `tools/armar_sitio.py` y volver a armar.
- **Capturas.** Se sacan de LOW en modo prueba, con Edge sin ventana:
  ```powershell
  node tools/capturas_sitio.js 8795
  ```
  El segundo argumento opcional saca una sola (por ejemplo `node tools/capturas_sitio.js 8795 estudio-3d`). La escena de la pelota se arma con las herramientas MCP de LOW (`LOW.mcp.herramientas`), así que el dibujo lo hace el motor de LOW.
- **Videos.** Se graban de LOW en modo prueba con el screencast de Edge y se arman con ffmpeg (tiene que estar en el PATH, o en la variable `FFMPEG`):
  ```powershell
  node tools/videos_sitio.js 8795
  ```
  Con un segundo argumento graba uno solo: `inicio`, `dibujar`, `animacion`, `mcp`, `rigging`, `estudio3d`, `guion`, `storyboard`, `pendulo`, `rebote` o `ia`. El mouse y el teclado son eventos de verdad: el péndulo y el rebote se dibujan con el lápiz y se generan con «Seguir un recorrido» como lo haría una persona. `pendulo` y `rebote` también sacan la versión `-detalle` (sólo la hoja) y la captura de la ventana (`img/recorrido-*.png`).
- **Equipo.** La captura del trabajo en red usa dos LOW conectados al relé de verdad:
  ```powershell
  python server/low_relay.py --puerto 8788 --datos $env:TEMP\low-relay
  node tools/captura_equipo.js 8795 8788
  ```

## Cómo está publicado

- GitHub Pages con **Source: GitHub Actions**: cada cambio en `sitio/` que llega a `main` vuelve a publicar (también a mano: **Actions → sitio → Run workflow**). No toca `build.yml` ni los releases.
- El dominio `low.maurogatti.art` es un registro `CNAME` en el DNS de `maurogatti.art` que apunta a `m4ur0-gatt1.github.io`, y está cargado en **Settings → Pages → Custom domain**. Con Pages por Actions no hace falta un archivo `CNAME` en `sitio/`.
- Las direcciones absolutas de las páginas (`<link rel="canonical">`, `og:image`) usan `https://low.maurogatti.art/`.
- GitHub Pages deja que el navegador guarde los archivos unas horas. Por eso `armar_sitio.py` les pone a la hoja de estilos, a los scripts y a `iconos.svg` una marca de su contenido (`css/sitio.css?v=…`): si se cambia uno, hay que volver a armar el sitio para que la marca cambie y los navegadores pidan el nuevo.
- `sitio/404.html` calcula su base según dónde se sirva (`/` en el dominio, `/low-3.0/` en github.io, `/sitio/` en la computadora): no hay que tocarlo.
- Recomendado: verificar `maurogatti.art` en los **Settings → Pages** de la cuenta de GitHub (un registro TXT), para que ninguna otra cuenta pueda usar sus subdominios.
