# El sitio web de LOW

Se publica con GitHub Pages en **https://m4ur0-gatt1.github.io/low-3.0/**.

El sitio está en `sitio/`: HTML y CSS a mano, sin build. Cada página es un archivo `.html` que se edita directo.

| Archivo | Qué es |
|---|---|
| `sitio/index.html` | Portada, con el botón de descarga |
| `sitio/primeros-pasos.html` | Instalar, primer dibujo, primera animación |
| `sitio/tutoriales.html` y `sitio/tutorial-*.html` | Un tutorial por tema |
| `sitio/novedades.html` | Novedades por versión |
| `sitio/preguntas.html` | Preguntas frecuentes |
| `sitio/css/sitio.css`, `sitio/js/sitio.js` | Estilo, menú del teléfono y enlaces de descarga |
| `sitio/img/` | Capturas reales de LOW |
| `.github/workflows/sitio.yml` | Publica `sitio/` en GitHub Pages |

## Verlo en la computadora

```powershell
python tools/servidor_mock.py 8795
```

y abrir <http://127.0.0.1:8795/sitio/index.html>. (Sirve la raíz del repo; el mismo servidor sirve LOW en modo prueba en `/ui/index.html?mock=1`.)

## Mantenerlo al día

- **Descargas.** No hay que tocar nada: `js/sitio.js` le pide a GitHub el último release y cada botón va directo a su archivo (`LOWSetup-X.exe`, `LOW.exe`, `LOW-macos.zip`, `LOW-linux`). Sin JavaScript, o si GitHub no responde, los botones llevan a la página del último release.
- **Novedades.** Con cada versión: escribir la tarjeta nueva a mano arriba de todo en `sitio/novedades.html` (copiando una de las que hay) y rearmar la lista de todas las versiones con
  ```powershell
  python tools/novedades_sitio.py
  ```
- **Capturas.** Se sacan de LOW en modo prueba, con Edge sin ventana:
  ```powershell
  python tools/servidor_mock.py 8795
  node tools/capturas_sitio.js 8795
  ```
  El segundo argumento opcional saca una sola (por ejemplo `node tools/capturas_sitio.js 8795 estudio-3d`). La escena de la pelota se arma con las herramientas MCP de LOW (`LOW.mcp.herramientas`), así que el dibujo lo hace el motor de LOW.

## Ponerlo en línea (una sola vez)

El sitio se publica con GitHub Pages desde este repo, con un workflow propio (`sitio.yml`). No toca `build.yml` ni los releases.

1. Repo `M4ur0-Gatt1/low-3.0` → **Settings → Pages**.
2. En **Build and deployment → Source**, elegir **GitHub Actions**. El dominio propio queda vacío.
3. Con la rama del sitio ya en `main`, correr **Actions → sitio → Run workflow** (o esperar al próximo cambio en `sitio/`).

Queda en <https://m4ur0-gatt1.github.io/low-3.0/>. Cada cambio en `sitio/` que llegue a `main` vuelve a publicar.

## Más adelante: el dominio low.maurogatti.art (opcional)

No hay que rehacer nada; la dirección de GitHub pasa a redirigir al dominio.

1. En el panel de DNS de `maurogatti.art`, agregar un registro `CNAME` con nombre `low` y valor `m4ur0-gatt1.github.io` (sin `https://`). Si ya hay otro registro para `low`, borrarlo. En Cloudflare, dejarlo en **DNS only**.
2. Comprobar que propagó:
   ```powershell
   Resolve-DnsName low.maurogatti.art -Type CNAME
   ```
3. En **Settings → Pages → Custom domain**, poner `low.maurogatti.art`, guardar y, cuando GitHub emita el certificado, tildar **Enforce HTTPS**.
4. Cambiar las direcciones absolutas de las páginas (`<link rel="canonical">` y `og:image`) de `https://m4ur0-gatt1.github.io/low-3.0/` a `https://low.maurogatti.art/`, y en `sitio/404.html` la base `"/low-3.0/"` por `"/"`.
5. Recomendado: verificar `maurogatti.art` en los **Settings → Pages** de la cuenta de GitHub (un registro TXT), para que ninguna otra cuenta pueda usar sus subdominios.
