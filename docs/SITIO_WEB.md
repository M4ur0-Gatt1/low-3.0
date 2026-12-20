# El sitio web de LOW (low.maurogatti.art)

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
| `sitio/CNAME` | El dominio |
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

### 1. En GitHub: prender Pages

1. Repo `M4ur0-Gatt1/low-3.0` → **Settings → Pages**.
2. En **Build and deployment → Source**, elegir **GitHub Actions**.
3. En **Custom domain**, escribir `low.maurogatti.art` y **Save**. GitHub va a decir que el DNS todavía no está: es normal hasta hacer el paso 2.

### 2. En el proveedor del dominio maurogatti.art: el registro CNAME

En el panel de DNS de `maurogatti.art` (donde se compró el dominio, o Cloudflare si los DNS están ahí), agregar:

| Tipo | Nombre / Host | Valor / Destino | TTL |
|---|---|---|---|
| `CNAME` | `low` | `m4ur0-gatt1.github.io` | Automático (o 3600) |

- En **Nombre** va sólo `low`, no `low.maurogatti.art` (la mayoría de los paneles agrega el dominio solo). Si el panel pide el nombre completo, `low.maurogatti.art`.
- El **Valor** es `m4ur0-gatt1.github.io`, sin `https://` y sin nada después. Algunos paneles piden un punto al final: `m4ur0-gatt1.github.io.`
- Si ya existe otro registro para `low` (A, AAAA o CNAME), hay que borrarlo: no puede haber dos.
- **Cloudflare:** dejar la nube en gris (**DNS only**), por lo menos hasta que GitHub emita el certificado HTTPS.
- No hace falta tocar nada del dominio principal `maurogatti.art` ni de `www`.

Para ver si ya propagó (puede tardar de minutos a unas horas):

```powershell
Resolve-DnsName low.maurogatti.art -Type CNAME
```

Tiene que responder `m4ur0-gatt1.github.io`.

### 3. Recomendado: verificar el dominio en GitHub

Evita que otra cuenta de GitHub pueda usar un subdominio de maurogatti.art si algún día se apaga el sitio.

1. En GitHub, la foto de perfil → **Settings → Pages** (los de la cuenta, no los del repo) → **Add a domain** → `maurogatti.art`.
2. GitHub muestra un registro **TXT** (nombre `_github-pages-challenge-M4ur0-Gatt1`, con un valor largo). Agregarlo en el mismo panel de DNS, tal cual.
3. Volver a GitHub y tocar **Verify**.

### 4. Publicar

Con Pages prendido y la rama `sitio-web` unida a `main`, el workflow **sitio** corre solo y publica. También se puede correr a mano: **Actions → sitio → Run workflow**. Cada cambio posterior en `sitio/` que llegue a `main` vuelve a publicar.

### 5. HTTPS

Cuando el DNS ya responde, GitHub emite el certificado (hasta una hora). Después, en **Settings → Pages**, tildar **Enforce HTTPS**.

Listo: <https://low.maurogatti.art>.
