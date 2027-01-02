# -*- coding: utf-8 -*-
"""
ARMA LAS PÁGINAS DEL SITIO (sitio/*.html)

    python tools/armar_sitio.py

Escribe todas las páginas y después llama a tools/novedades_sitio.py para el
historial de versiones. Las páginas son HTML estático: se pueden retocar a
mano, pero lo que se toque a mano se pierde la próxima vez que se corra esto.
Mejor cambiar acá y volver a correrlo.

Lo que usan las páginas:
  · css/sitio.css   — la identidad de LOW: Figtree y JetBrains Mono, negro,
                      naranja y celeste, la franja partida, Lado A / Lado B.
  · img/iconos.svg  — los íconos del propio LOW (ui/index.html), más unos
                      pocos del sitio dibujados igual.
  · img/*.png       — capturas de LOW de verdad: tools/capturas_sitio.js.
  · video/*.mp4     — LOW grabado de verdad: tools/videos_sitio.js.
  · img/compartir.jpg — lo que se ve al compartir el sitio: tools/compartir_sitio.html.

Para los buscadores: los títulos y descripciones están en BUSCADORES, cada
página lleva sus datos estructurados (schema.org) y se arman sitemap.xml y
robots.txt. Los datos estructurados dicen sólo lo que la página muestra.
"""
import hashlib
import datetime
import html
import json
import pathlib
import re
import subprocess
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")   # la consola de Windows no sabe «✓»

RAIZ = pathlib.Path(__file__).resolve().parent.parent / "sitio"
DOMINIO = "https://low.maurogatti.art"
REPO = "https://github.com/M4ur0-Gatt1/low-3.0"
REL = REPO + "/releases/latest"
ISSUES = REPO + "/issues"
CORREO = "maurogatti@tropacirca.com"   # adonde llegan los mensajes de contanos.html


def con_version(ruta):
    """La ruta con una marca de su contenido (?v=…). GitHub Pages deja que el navegador guarde los
    archivos unas horas: con la marca, cuando el archivo cambia, la página pide el nuevo.
    Sin contar los CRLF que pone Git en Windows: la marca es la misma en cualquier sistema."""
    return f"{ruta}?v={hashlib.sha1((RAIZ / ruta).read_bytes().replace(b'\r\n', b'\n')).hexdigest()[:8]}"


ICONOS = con_version("img/iconos.svg")

NAV = [("index.html", "Inicio"), ("primeros-pasos.html", "Primeros pasos"), ("tutoriales.html", "Tutoriales"),
       ("tutorial-equipo.html", "En equipo"), ("novedades.html", "Novedades"), ("preguntas.html", "Preguntas"), ("contanos.html", "Contanos")]

# (página, título, ícono, de qué se trata, minutos de lectura)
TUTORIALES = [
    ("tutorial-dibujo.html", "Dibujo y capas", "i-brush", "Pinceles, capas, papel cebolla, referencia al lado, textura de papel y timelapse.", 12),
    ("tutorial-animacion.html", "Animación y recorridos", "i-recorrido", "Cuadros, X-sheet, intercalar, la carta de espaciado que anima (péndulo y rebote) y revisar el peso.", 13),
    ("tutorial-rigging.html", "Rigging", "i-skull", "Esqueletos, cut-out, cinemática directa e inversa.", 8),
    ("tutorial-3d.html", "Estudio 3D", "i-cube", "Cajas, guías y trazos en el espacio; mandar la toma al 2D.", 7),
    ("tutorial-storyboard.html", "Storyboard", "i-templates", "Paneles, generador de tomas, animática y páginas PDF.", 6),
    ("tutorial-guiones.html", "Guiones y «Del guion al storyboard»", "i-doc", "Formato de cine, Fountain y FDX, y del guion al guion técnico.", 9),
    ("tutorial-documentos.html", "Editor de documentos", "i-libro", "Abrir, editar y guardar Word sin Office.", 5),
    ("tutorial-planillas.html", "Editor de planillas", "i-xsheet", "Abrir, editar y guardar Excel sin Office, con fórmulas en castellano.", 5),
    ("tutorial-equipo.html", "Trabajo en equipo", "i-gente", "Varias personas en el mismo proyecto, en red y en tu propio servidor.", 8),
    ("tutorial-pdf.html", "Editor de PDF e impresión", "i-image", "Leer, anotar, editar como en un programa de diseño e imprimir.", 7),
    ("tutorial-ia.html", "IA en el editor de código", "i-sparkle", "Gemini y otros proveedores: editar con diff, explicar y arreglar.", 6),
    ("tutorial-mcp.html", "LOW por MCP", "i-nodes", "Que Claude Code o Claude Desktop manejen tu documento.", 6),
]

# Lo que ya está en main pero todavía no salió en un release. Al publicar la versión:
# sacarlo de acá, y quitar los «próxima versión» de los textos y de la tarjeta de Novedades.
SIN_PUBLICAR = set()

# El video de arriba de cada tutorial: (video, qué se ve)
VIDEO_TUTORIAL = {
    "tutorial-dibujo.html": ("dibujar", "Un dibujo hecho con el pincel, trazo a trazo, en LOW."),
    "tutorial-animacion.html": ("animacion", "La pelota que rebota: cuadro a cuadro con el papel cebolla y después a velocidad."),
    "tutorial-rigging.html": ("rigging", "El personaje de ejemplo, riggeado, reproduciendo su animación."),
    "tutorial-3d.html": ("estudio3d", "Tres cajas sobre el piso, ventanas dibujadas sobre sus caras y una vuelta de cámara."),
    "tutorial-storyboard.html": ("storyboard", "Del guion al guion técnico y a los paneles del storyboard."),
    "tutorial-guiones.html": ("guion", "Escribiendo con el teclado: Enter y Tab eligen solos encabezado, acción, personaje y diálogo."),
    "tutorial-ia.html": ("ia", "Un pedido con Ctrl+I y la respuesta como diff. En modo prueba: la respuesta es de ejemplo."),
    "tutorial-mcp.html": ("mcp", "Un agente arma la escena por MCP: el paisaje y los cuadros de la pelota, mientras se mira."),
}


# Lo que muestran los buscadores: (título, descripción). El título, con lo que la gente
# escribe para buscar eso; hasta unas 60 letras el título y 160 la descripción.
BUSCADORES = {
    "index.html": ("LOW · Programa de animación 2D gratis y en español", "Programa de animación 2D y 3D gratis y libre para Windows, macOS y Linux: cuadro a cuadro, rigging, storyboard, guion y trabajo en equipo. Sin cuenta ni suscripción."),
    "primeros-pasos.html": ("Descargar LOW gratis para Windows, Mac y Linux", "Cómo descargar e instalar LOW, hacer tu primer dibujo y animar una pelota que rebota. Gratis, sin cuenta y sin permisos de administrador."),
    "tutoriales.html": ("Tutoriales de animación 2D en español · LOW", "Tutoriales gratis para aprender a animar con LOW: dibujo, animación cuadro a cuadro, rigging, 3D, storyboard, guion y trabajo en equipo, con videos."),
    "tutorial-dibujo.html": ("Dibujo digital y capas para animación 2D · LOW", "Pinceles con presión e inclinación, capas, papel cebolla, referencia al lado, textura de papel y timelapse: todas las herramientas de dibujo de LOW, paso a paso."),
    "tutorial-animacion.html": ("Cómo hacer animación 2D cuadro a cuadro · LOW", "Aprendé a animar cuadro a cuadro: papel cebolla, X-sheet, animar a doses, intercalar a mano, péndulo, rebote y exportar a MP4 o GIF. Gratis y en español."),
    "tutorial-rigging.html": ("Rigging 2D: animar un personaje con huesos · LOW", "Armá un esqueleto para un personaje recortado y animalo moviendo huesos, con cinemática directa e inversa, sin redibujarlo. Tutorial gratis."),
    "tutorial-3d.html": ("Dibujar escenarios y fondos en 3D · LOW", "Dibujá en el espacio sobre cajas, guías y superficies, con la perspectiva resuelta, y mandá el encuadre al 2D como fondo de tu animación."),
    "tutorial-storyboard.html": ("Programa para hacer storyboard gratis · LOW", "Planificá tu película plano por plano: paneles, generador de tomas, animática con tiempos y páginas de storyboard en PDF. Gratis y en español."),
    "tutorial-guiones.html": ("Programa gratis para escribir guiones de cine · LOW", "Escribí un guion con formato de cine, abrí y guardá Final Draft y Fountain, y convertilo en guion técnico y storyboard. Gratis y en español."),
    "tutorial-documentos.html": ("Abrir y editar archivos de Word sin Office · LOW", "Abrí, editá y guardá documentos .docx con su formato, sin tener Office instalado, con el editor de documentos gratuito de LOW."),
    "tutorial-planillas.html": ("Abrir y editar archivos de Excel sin Office · LOW", "Abrí, editá y guardá planillas .xlsx con fórmulas en castellano, varias hojas y filtros, sin tener Office instalado. Gratis con LOW."),
    "tutorial-equipo.html": ("Animación en equipo y en red, en tu servidor · LOW", "Varias personas en la misma animación, cada una desde su computadora: presencia, piezas tomadas y comentarios en el cuadro, en un servidor propio."),
    "tutorial-pdf.html": ("Editor de PDF gratis: anotar, editar e imprimir · LOW", "Leé y anotá PDF, editá sus textos, trazos e imágenes, ordená y uní páginas, llená formularios e imprimí. Gratis y sin subir tus archivos a la web."),
    "tutorial-ia.html": ("Editor de código con IA: Gemini, Claude y otros · LOW", "Configurá un proveedor de IA y pedile cambios al código, explicaciones y arreglos, revisando cada cambio antes de aceptarlo."),
    "tutorial-mcp.html": ("Animar con Claude por MCP · LOW", "Conectá Claude Code, Claude Desktop u otro agente por MCP para que dibuje y anime en el documento abierto en LOW mientras lo mirás."),
    "preguntas.html": ("Preguntas frecuentes: precio, instalación y formatos · LOW", "¿LOW es gratis? ¿Anda en Mac y Linux? ¿Abre Photoshop, Word y PDF? Precio, instalación, trabajo en equipo, IA, privacidad y formatos."),
    "contanos.html": ("Contanos un error o una idea · LOW", "Contanos un error, una idea o algo que le falta a LOW. Un formulario corto que arma el correo por vos, sin crear cuentas."),
}
VIDEOS_DESDE = "2026-12-20"   # cuándo se publicaron los videos del sitio


def ld(*datos):
    """Datos estructurados (schema.org) para los buscadores. El «<» va escapado: no puede cerrar el script."""
    return "".join('<script type="application/ld+json">' + json.dumps({"@context": "https://schema.org", **d}, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c") + "</script>\n" for d in datos)


def sin_etiquetas(t):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", re.sub(r"</(li|p|ul)>", " ", t)))).strip()


def url(nombre):
    return f'{DOMINIO}/{"" if nombre == "index.html" else nombre}'


AUTOR = {"@type": "Person", "name": "Mauro Gatti", "url": "https://maurogatti.art"}


def migas(*pasos):
    return {"@type": "BreadcrumbList", "itemListElement": [{"@type": "ListItem", "position": i, "name": t, "item": url(h)} for i, (h, t) in enumerate((("index.html", "Inicio"),) + pasos, 1)]}


def ic(nombre, clase="ic"):
    return f'<svg class="{clase}" aria-hidden="true"><use href="{ICONOS}#{nombre}"/></svg>'


RAYO = ('<svg viewBox="3 0 18 24" aria-hidden="true"><defs><linearGradient id="rayo{n}" x1="0" y1="0" x2="1" y2="0">'
        '<stop offset="50%" stop-color="#F0450E"/><stop offset="50%" stop-color="#33B5E8"/></linearGradient></defs>'
        '<path d="M13 2 L4 14 L10 14 L8 22 L20 9 L13 9 Z" fill="url(#rayo{n})"/></svg>')


def marca(n="c"):
    return f'<a class="marca" href="index.html" aria-label="LOW, inicio">L{RAYO.format(n=n)}W</a>'


def cabecera(actual):
    def es(h):
        return h == actual or (h == "tutoriales.html" and actual.startswith("tutorial") and actual != "tutorial-equipo.html")
    links = "".join(f'<a href="{h}"{" aria-current=\"page\"" if es(h) else ""}>{t}</a>' for h, t in NAV)
    return f'''<a class="saltar" href="#contenido">Saltar al contenido</a>
<header class="cabecera">
  <div class="envoltura">
    {marca()}
    <button class="menu-boton" aria-expanded="false" aria-controls="nav">Menú</button>
    <nav class="nav" id="nav" aria-label="Principal">{links}<a class="boton" href="{REL}" data-descarga="principal">Descargar</a></nav>
  </div>
</header>'''


PIE = f'''<footer class="pie">
  <div class="envoltura">
    <div>
      {marca("p")}
      <p class="lema">Un lado de canciones, un lado de paisajes.</p>
      <p>LOW es una obra de <a href="https://maurogatti.art">Mauro Gatti</a> y Tropa Circa. Software libre, licencia MIT.</p>
    </div>
    <div><h4>Aprender</h4><ul>
      <li><a href="primeros-pasos.html">Primeros pasos</a></li>
      <li><a href="tutoriales.html">Tutoriales</a></li>
      <li><a href="tutorial-equipo.html">Trabajo en equipo</a></li>
      <li><a href="preguntas.html">Preguntas frecuentes</a></li>
    </ul></div>
    <div><h4>El proyecto</h4><ul>
      <li><a href="{REL}">Descargas</a></li>
      <li><a href="novedades.html">Novedades</a></li>
      <li><a href="{REPO}">Código en GitHub</a></li>
      <li><a href="contanos.html">Contar un problema o una idea</a></li>
    </ul></div>
    <div class="abajo"><span>LOW · estudio de animación libre</span><span>Hecho en Argentina</span></div>
  </div>
</footer>
<script src="{con_version("js/sitio.js")}" defer></script>'''

# 404: se sirve en cualquier ruta, así que calcula la base hasta la raíz del sitio
BASE_404 = '''<script>/* el 404 se sirve en cualquier ruta: la base apunta a la raíz del sitio */
document.write('<base href="' + (/github\\.io$/.test(location.hostname) ? "/low-3.0/" : /^\\/sitio\\//.test(location.pathname) ? "/sitio/" : "/") + '">');</script>
'''


def medidas(imagen):
    """El ancho y el alto de una imagen del sitio: un PNG por su encabezado, un JPG por su marca SOF."""
    d = (RAIZ / imagen).read_bytes()
    if d[:4] == b"\x89PNG":
        return int.from_bytes(d[16:20], "big"), int.from_bytes(d[20:24], "big")
    i = 2
    while i < len(d) - 9:
        if d[i + 1] in (0xC0, 0xC1, 0xC2):
            return int.from_bytes(d[i + 7:i + 9], "big"), int.from_bytes(d[i + 5:i + 7], "big")
        i += 2 + int.from_bytes(d[i + 2:i + 4], "big")
    raise ValueError(f"no se pudo medir {imagen}")


def documento(nombre, titulo, descripcion, cuerpo, imagen="img/estudio-2d.png", datos=()):
    t, descripcion = BUSCADORES.get(nombre, ("LOW · " + titulo, descripcion))
    ancho, alto = medidas(imagen)
    canonico = "" if nombre == "404.html" else f'<link rel="canonical" href="{DOMINIO}/{"" if nombre == "index.html" else nombre}">\n'
    return f'''<!DOCTYPE html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{BASE_404 if nombre == "404.html" else ""}<title>{html.escape(t)}</title>
<meta name="description" content="{html.escape(descripcion)}">
{canonico or '<meta name="robots" content="noindex">' + chr(10)}<meta property="og:type" content="website">
<meta property="og:site_name" content="LOW">
<meta property="og:locale" content="es_AR">{"" if nombre == "404.html" else f'{chr(10)}<meta property="og:url" content="{url(nombre)}">'}
<meta property="og:title" content="{html.escape(t)}">
<meta property="og:description" content="{html.escape(descripcion)}">
<meta property="og:image" content="{DOMINIO}/{imagen}">
<meta property="og:image:width" content="{ancho}">
<meta property="og:image:height" content="{alto}">
<meta property="og:image:alt" content="{html.escape(titulo if nombre != "index.html" else "LOW, programa de animación 2D y 3D libre")}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0B0B0C">
<link rel="icon" href="img/low.png">
<link rel="apple-touch-icon" href="img/low.png">
<link rel="preload" href="fonts/Figtree-VF.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{con_version("css/sitio.css")}">
{ld(*datos)}</head>
<body>
{cabecera(nombre)}
<main id="contenido">
{cuerpo}
</main>
{PIE}
</body>
</html>
'''


def lateral(actual):
    def item(h, t, i):
        return f'<li><a href="{h}"{" aria-current=\"page\"" if h == actual else ""}>{ic(i)}{t}</a></li>'
    return f'''<aside class="lateral" aria-label="Tutoriales">
  <h4>Empezar</h4>
  <ul>{item("primeros-pasos.html", "Primeros pasos", "i-play")}</ul>
  <h4>Tutoriales</h4>
  <ul>{"".join(item(h, t, i) for h, t, i, _, _ in TUTORIALES)}</ul>
  <h4>Más</h4>
  <ul>{item("novedades.html", "Novedades", "i-history")}{item("preguntas.html", "Preguntas frecuentes", "i-eye")}</ul>
</aside>'''


def tamano_png(img):
    """El ancho y el alto de un PNG, leídos de su encabezado (sin bibliotecas)."""
    with open(RAIZ / "img" / f"{img}.png", "rb") as f:
        cab = f.read(24)
    return int.from_bytes(cab[16:20], "big"), int.from_bytes(cab[20:24], "big")


def fig(img, alt, pie=None):
    pie = pie or alt
    ancho, alto = tamano_png(img)
    return (f'<figure class="revelar"><div class="captura"><img src="img/{img}.png" alt="{html.escape(alt)}" width="{ancho}" height="{alto}" loading="lazy"></div>'
            f'<figcaption>{pie}</figcaption></figure>')


def video(nombre, pie=None, alto=900, ancho=1440, carga="none", clase="captura", rotulo="Grabado en LOW"):
    """Un video corto, mudo y en loop. Corre sólo cuando está a la vista (js/sitio.js)."""
    v = (f'<div class="{clase}"><video data-auto muted loop playsinline preload="{carga}" poster="video/{nombre}.jpg" '
         f'width="{ancho}" height="{alto}" aria-label="{html.escape(pie or nombre)}"><source src="video/{nombre}.mp4" type="video/mp4"></video>'
         f'<span class="marca-video">{rotulo}</span></div>')
    return f'<figure class="revelar">{v}<figcaption>{pie}</figcaption></figure>' if pie else v


def tutorial(nombre, titulo, bajada, cuerpo, descripcion=None, imagen=None):
    i = [h for h, *_ in TUTORIALES].index(nombre)
    _, _, icono, _, minutos = TUTORIALES[i]
    ant = TUTORIALES[i - 1] if i > 0 else ("primeros-pasos.html", "Primeros pasos")
    sig = TUTORIALES[i + 1] if i + 1 < len(TUTORIALES) else ("novedades.html", "Novedades")
    vid = VIDEO_TUTORIAL.get(nombre)
    c = f'''<div class="pagina"><div class="envoltura">
{lateral(nombre)}
<article class="articulo">
<div class="migas"><a href="tutoriales.html">Tutoriales</a> / {titulo}</div>
<div class="cabeza-tutorial"><span class="icono">{ic(icono)}</span><h1>{titulo}</h1></div>
<p class="bajada">{bajada}</p>
<div class="datos"><span><b>{i + 1:02d}</b> de {len(TUTORIALES):02d}</span><span>{minutos} min de lectura</span><span>{"Próxima versión" if nombre in SIN_PUBLICAR else "LOW " + VERSION}</span></div>
{video(vid[0], vid[1], carga="metadata") if vid else ""}
{cuerpo}
<div class="siguiente"><a class="boton secundario" href="{ant[0]}">← {ant[1]}</a><a class="boton" href="{sig[0]}">{sig[1]} →</a></div>
</article>
</div></div>'''
    imagen = imagen or "img/estudio-2d.png"
    datos = [migas(("tutoriales.html", "Tutoriales"), (nombre, titulo)),
             {"@type": "TechArticle", "headline": titulo, "description": BUSCADORES[nombre][1], "image": f"{DOMINIO}/{imagen}", "inLanguage": "es-AR",
              "url": url(nombre), "author": AUTOR, "isPartOf": {"@type": "WebSite", "name": "LOW", "url": DOMINIO + "/"}}]
    if vid:
        datos.append({"@type": "VideoObject", "name": f"{titulo} en LOW", "description": vid[1], "uploadDate": VIDEOS_DESDE,
                      "thumbnailUrl": f"{DOMINIO}/video/{vid[0]}.jpg", "contentUrl": f"{DOMINIO}/video/{vid[0]}.mp4"})
    return documento(nombre, titulo, descripcion or bajada, c, imagen, datos)


def tarjetas_tutoriales():
    return "".join(
        f'<a class="tarjeta revelar" href="{h}"><span class="icono{" b" if k % 2 else ""}">{ic(i)}</span><h3>{t}</h3><p>{d}</p><span class="min">{m} min</span></a>'
        for k, (h, t, i, d, m) in enumerate(TUTORIALES))


def disco_dial():
    """El dial de la mesa de animación de LOW: rayitas cada 6°, números cada 30°."""
    partes = []
    for k in range(60):
        a = k * 6
        largo = 4.2 if k % 5 == 0 else 2.2
        color = "#F0450E" if k == 0 else ("rgba(255,255,255,.34)" if k % 5 == 0 else "rgba(255,255,255,.16)")
        partes.append(f'<line x1="50" y1="{3.2:.1f}" x2="50" y2="{3.2 + largo:.1f}" stroke="{color}" stroke-width="{.55 if k % 5 == 0 else .35}" transform="rotate({a} 50 50)"/>')
    for k in range(0, 360, 30):
        if k == 0:
            continue
        partes.append(f'<text x="50" y="11.6" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="2.3" fill="rgba(255,255,255,.4)" transform="rotate({k} 50 50)">{k}</text>')
    return f'<svg viewBox="0 0 100 100" aria-hidden="true"><g class="gira">{"".join(partes)}</g></svg>'


def version_actual():
    try:
        return (RAIZ.parent / "VERSION").read_text(encoding="utf-8").strip().split()[0]
    except OSError:
        return "3"


VERSION = ".".join(version_actual().split(".")[:2])
paginas = {}

# ═══════════════════════════════ PORTADA ═══════════════════════════════
CINTA = ["Dibujo con presión", "Animación cuadro a cuadro", "X-sheet", "Papel cebolla", "Hojear los dibujos", "Carta de espaciado",
         "Péndulo", "Rebote con aplastamiento", "Rigging", "Estudio 3D", "Cámara multiplano", "Guion de cine",
         "Storyboard", "Animática", "Planilla de producción", "Editor de PDF", "Equipo en red", "Agentes por MCP"]

DIFERENCIAS = [
    ("i-recorrido", "La carta de espaciado anima",
     "Dibujás el arco con sus rayitas, como en el papel, y el objeto lo recorre marca por marca. Con ida y vuelta de péndulo, rebote que aplasta y tamaño según la perspectiva."),
    ("i-film", "Toda la película en un archivo",
     "Guion, guion técnico, storyboard, animática, animación, cámara y planilla de producción viven en el mismo <code>.low</code>. Nada se exporta para pasar al paso siguiente."),
    ("i-cube", "Un 3D que se dibuja",
     "No se modelan polígonos: se arman cajas y se dibuja sobre sus caras. El encuadre pasa al 2D como fondo, con sus puntos de fuga."),
    ("i-gente", "El equipo, en tu servidor",
     "Trabajo en red con presencia, piezas tomadas y comentarios por cuadro, sobre un relé que corre en tu máquina. Sin empresa en el medio."),
    ("i-nodes", "Agentes que se deshacen",
     "Claude u otro agente maneja el documento por MCP mientras mirás. Cada cosa que hace es un paso de <kbd>Ctrl</kbd>+<kbd>Z</kbd>."),
    ("i-unlock", "Libre de verdad",
     "Licencia MIT, sin cuenta, sin suscripción y sin telemetría. Lo usa un estudiante, una escuela o un estudio, igual."),
    ("i-rotl", "La mesa gira",
     "Como la hoja sobre la mesa de luz: <kbd>[</kbd> y <kbd>]</kbd> la giran para que el trazo salga cómodo, y <kbd>Shift</kbd>+<kbd>F</kbd> la endereza."),
    ("i-doc", "El papelerío de la producción",
     "Editor de guion con formato de cine (Fountain y Final Draft) y editor de PDF para leer, anotar, editar e imprimir sin salir de LOW."),
]

PARA_QUIEN = [
    ("i-star", "Entusiastas y generalistas", "Para quien hace todo: escribe, dibuja, anima, encuadra y exporta sin saltar de programa en programa."),
    ("i-pencil", "Estudiantes de animación", "Los principios clásicos están hechos herramienta: arcos, espaciado, péndulo, rebote y aplastamiento se ven y se tocan."),
    ("i-gente", "Estudios y producciones", "Trabajo en equipo y en red, con roles, piezas tomadas y comentarios en el cuadro. En un servidor de ustedes."),
    ("i-cam", "Cortometrajistas", "Del guion a la animática y de ahí a la animación, en un mismo archivo y con la planilla de producción al lado."),
    ("i-brush", "Ilustradores", "Pinceles con presión, vectores, capas con modos de fusión, y PSD y ORA por capas."),
    ("i-libro", "Docentes y talleres", "Es gratis, no pide cuenta ni permisos de administrador y anda en las máquinas del aula."),
]

paginas["index.html"] = documento("index.html", "LOW",
  "LOW es un estudio de animación libre y gratuito para generalistas y para equipos: dibujo, animación 2D cuadro a cuadro, carta de espaciado que anima, rigging, 3D, storyboard, guion, PDF y trabajo en red.",
  f'''<section class="heroe">
  <div class="envoltura">
    <div>
      <span class="etiqueta">Lado A · Hacer</span> <span class="etiqueta b">Lado B · Contar</span>
      <h1>Dibujá, animá y contá tu historia <span class="rojo">en un solo programa</span>.</h1>
      <p class="lema">Un lado de canciones, un lado de paisajes.</p>
      <p class="bajada">LOW es un programa de animación 2D y 3D libre, gratis y en español, para quien hace todo y para equipos que producen juntos en red: dibujo, animación cuadro a cuadro, rigging, un 3D que se dibuja, storyboard, guion con formato de cine, PDF e IA que usás si querés.</p>
      <div class="acciones">
        <a class="boton grande" href="{REL}" data-descarga="principal">{ic("i-play")}<span data-nombre>Descargar LOW</span> <small data-detalle>último release</small></a>
        <a class="boton grande secundario" href="#trayectorias">Ver cómo anima</a>
      </div>
      <div class="otras-descargas">
        <span>También:</span>
        <a href="{REL}" data-descarga="windows">Windows (instalador)</a>
        <a href="{REL}" data-descarga="portable">Windows portable</a>
        <a href="{REL}" data-descarga="macos">macOS</a>
        <a href="{REL}" data-descarga="linux">Linux</a>
      </div>
      <p class="version-nota">Versión <span data-descarga="version">{VERSION}</span> · licencia MIT · sin cuentas ni suscripciones</p>
    </div>
    <div class="mesa">
      <div class="disco">{disco_dial()}</div>
      <div class="pantalla">{video("animacion", carga="auto", clase="pantalla-video", rotulo="LOW en vivo")}</div>
    </div>
  </div>
</section>

<div class="cinta" aria-hidden="true"><div class="cinta-pista">{"".join(f"<span>{c}</span>" for c in CINTA * 2)}</div></div>

<section class="seccion oscura" id="trayectorias">
  <div class="envoltura">
    <div class="cabeza revelar">
      <div class="sobretitulo">Lo que hace LOW y otros programas no</div>
      <h2>Dibujás la carta de espaciado. LOW la anima.</h2>
      <p class="intro">En el dibujo animado clásico el animador marca sobre un arco, con rayitas, dónde cae el objeto en cada cuadro: juntas es lento, separadas es rápido. En LOW esa carta se dibuja con el lápiz y la animación sale de ahí. No hay claves ni curvas que ajustar: <b>el timing es tu dibujo</b>.</p>
    </div>
    <div class="trayectorias">
      <div class="toma revelar">
        {video("pendulo-detalle", rotulo="Péndulo · grabado en LOW")}
        <div class="texto"><h3>{ic("i-pendulo")}Ida y vuelta: el péndulo</h3>
          <p>Un arco con las marcas juntas en las puntas y separadas abajo. La pelota frena, vuelve y gira siguiendo el arco, como algo colgado de un clavo. Elegís cuántos vaivenes y si se va apagando.</p></div>
      </div>
      <div class="toma revelar d1">
        {video("rebote-detalle", rotulo="Rebote · grabado en LOW")}
        <div class="texto"><h3>{ic("i-rebote")}Rebote: aplasta al tocar el piso</h3>
          <p>Un solo trazo con todos los botes. LOW los encuentra, aplasta la pelota en cada uno sin hundirla y conservando el volumen, y la estira en el cuadro de antes y el de después.</p></div>
      </div>
    </div>
    <ol class="pasitos">
      <li class="revelar"><b>Dibujá el recorrido</b> con el lápiz, en una capa de referencia.</li>
      <li class="revelar d1"><b>Crucelo con rayitas:</b> cada una es un cuadro. Sin rayitas, LOW reparte como un péndulo o un tiro de verdad.</li>
      <li class="revelar d2"><b>Elegí el objeto</b> y apretá <kbd>Alt</kbd>+<kbd>R</kbd>: una vez, péndulo o rebote.</li>
      <li class="revelar d3"><b>Generar.</b> Los cuadros quedan en la X-sheet, y un solo <kbd>Ctrl</kbd>+<kbd>Z</kbd> los saca.</li>
    </ol>
    <p style="margin-top:28px"><a class="boton secundario" href="tutorial-animacion.html#recorrido">{ic("i-recorrido")}Cómo se hace, paso a paso</a></p>
  </div>
</section>

<section class="seccion">
  <div class="envoltura">
    <div class="bowie">
      <div class="vinilo revelar" aria-hidden="true"><div class="placa"></div><div class="sello"><b>L{RAYO.format(n="v")}W</b></div><span class="anio">1977</span></div>
      <div class="revelar d1">
        <div class="sobretitulo">Por qué se llama LOW</div>
        <h2>Para generalistas y entusiastas</h2>
        <p class="intro">LOW se llama como el disco que David Bowie publicó en 1977, grabado entre Francia y Berlín: un lado de canciones y otro de paisajes. Bowie fue músico, actor, mimo y pintor, y nunca eligió un solo oficio. LOW sale de esa idea.</p>
        <p class="intro">Es un programa para quien hace todo: escribe la historia, la dibuja, la anima, arma el plano y la exporta. Para el entusiasta que aprende de a una cosa por vez, para el estudiante que quiere ver la película entera antes de especializarse. Y como todo vive en el mismo archivo, cuando el proyecto crece el equipo entra al mismo documento.</p>
        <div class="oficios"><span>Guion</span><span>Dibujo</span><span>Animación</span><span>Rigging</span><span>Escenografía 3D</span><span>Storyboard</span><span>Cámara</span><span>Producción</span></div>
        <p class="cita">No elegir un solo oficio.</p>
      </div>
    </div>
    <div class="lados">
      <div class="lado revelar"><span class="etiqueta">Lado A · Hacer</span>
        <ul>
          <li>Dibujo con tableta, vectores, pinceles y capas.</li>
          <li>Animación cuadro a cuadro con X-sheet, papel cebolla e intercalado.</li>
          <li>Recorridos que animan: una vez, péndulo y rebote.</li>
          <li>Rigging de personajes con cinemática directa e inversa.</li>
          <li>Estudio 3D para fondos, escenarios y encuadres que pasan al 2D.</li>
          <li>Exportar a MP4, GIF, secuencia PNG, spritesheet y XML para Premiere.</li>
        </ul></div>
      <div class="lado b revelar d1"><span class="etiqueta b">Lado B · Contar</span>
        <ul>
          <li>Editor de guiones con formato de cine: Fountain, Final Draft y PDF.</li>
          <li>Del guion al guion técnico y al storyboard, con un botón.</li>
          <li>Planilla de producción para seguir el corto de la idea a la exportación.</li>
          <li>Trabajo en equipo, en red, sobre el mismo proyecto.</li>
          <li>Editor de PDF para leer, anotar, editar e imprimir.</li>
          <li>Editor de documentos que abre y guarda Word sin Office.</li>
          <li>Editor de planillas que abre y guarda Excel, con fórmulas en castellano.</li>
          <li>IA opcional: Gemini, Claude y otros, y agentes que manejan LOW por MCP.</li>
        </ul></div>
    </div>
  </div>
</section>

<section class="seccion panel" id="equipo">
  <div class="envoltura">
    <div class="equipo">
      <div class="revelar">
        <div class="sobretitulo">Para producciones</div>
        <h2>Uso profesional: en equipo y en red</h2>
        <p class="intro">LOW también es para estudios y producciones. Varias personas trabajan en el mismo proyecto a la vez, cada una desde su computadora: se ve quién está y en qué cuadro, cada una toma el nivel que dibuja para que nadie se lo pise, el dibujo va y viene, y los comentarios quedan pegados al cuadro del que hablan.</p>
        <p class="intro">Corre en <b>su propio servidor</b>: un solo archivo de Python, sin dependencias, en un droplet o en una máquina de la oficina. No hay servicio de terceros en el medio ni cuentas que crear. Si se corta la red, se sigue dibujando, y lo hecho se manda cuando vuelve.</p>
        <div class="chips">
          <span class="chip">{ic("i-eye")}Quién está y en qué cuadro</span>
          <span class="chip">{ic("i-level")}Piezas tomadas</span>
          <span class="chip">{ic("i-send")}Comentarios en el cuadro</span>
          <span class="chip">{ic("i-gente")}Editor, revisor, espectador</span>
          <span class="chip">{ic("i-server")}Tu servidor, con clave</span>
        </div>
        <p><a class="boton celeste" href="tutorial-equipo.html">{ic("i-gente")}Cómo armar el equipo</a></p>
      </div>
      <figure class="revelar d1"><div class="captura"><img src="img/equipo-detalle.png" alt="El panel Equipo de LOW conectado al relé, con dos personas y sus niveles tomados" width="{tamano_png("equipo-detalle")[0]}" height="{tamano_png("equipo-detalle")[1]}" loading="lazy"></div>
        <figcaption>Dos personas en el mismo corto: Tomás tomó el fondo, Lucía la pelota. Captura de LOW conectado a un relé de verdad.</figcaption></figure>
    </div>
  </div>
</section>

<section class="seccion">
  <div class="envoltura">
    <div class="cabeza revelar">
      <div class="sobretitulo">Todo, grabado en LOW</div>
      <h2>Un estudio entero, de la primera línea a la película</h2>
      <p class="intro">Ninguno de estos videos está armado: es LOW funcionando, grabado desde el programa.</p>
    </div>
    <div class="fila">
      <div class="revelar"><span class="etiqueta">Así arranca</span><h2>La mesa de animación</h2>
        <p>LOW abre en el estudio 2D, sobre un disco que gira como la mesa de luz de un animador. Lado A para empezar algo nuevo; Lado B para seguir lo que dejaste.</p>
        <p><a class="mas" href="primeros-pasos.html">Primeros pasos →</a></p></div>
      {video("inicio", "La portada de LOW: el disco de la mesa entra girando y aparecen Lado A y Lado B.")}
    </div>
    <div class="fila invertida">
      <div class="revelar"><span class="etiqueta">Dibujo</span><h2>Pinceles con presión, vectores y capas</h2>
        <p>El pincel sigue la presión de la tableta, la línea y el color van separados para pintar sin tapar el trazo, y los pinceles de Photoshop, Procreate o Krita se importan.</p>
        <p><a class="mas" href="tutorial-dibujo.html">Dibujo y capas →</a></p></div>
      {video("dibujar", "Una cara dibujada a mano alzada con el pincel.")}
    </div>
    <div class="fila">
      <div class="revelar"><span class="etiqueta b">Nuevo en 3.74</span><h2>La referencia al lado, y tu proceso en video</h2>
        <p>Partí la pantalla en dos para copiar una imagen a ojo, sin calcarla. Y con el timelapse, LOW graba cómo dibujás y te arma un MP4 de 15, 30 o 60 segundos.</p>
        <p><a class="mas" href="tutorial-dibujo.html#pantalla-dividida">Pantalla dividida →</a> <a class="mas" href="tutorial-dibujo.html#timelapse">Timelapse →</a></p></div>
      {fig("pantalla-dividida", "La pantalla dividida de LOW: la referencia a la izquierda y la hoja a la derecha", "La referencia de un lado, tu hoja del otro. Cada una con su propio acercamiento.")}
    </div>
    <div class="fila invertida">
      <div class="revelar"><span class="etiqueta b">Animación</span><h2>Animar a mano, como con papel</h2>
        <p>Mantené apretado el <kbd>1</kbd> y LOW hojea los dibujos, como las hojas entre los dedos. Con <kbd>Alt</kbd>+<kbd>S</kbd> encima el anterior y el siguiente para dibujar el intercalado entre las líneas.</p>
        <p><a class="mas" href="tutorial-animacion.html#a-mano">Hojear y calzar →</a></p></div>
      {fig("calzar", "Calzar los dibujos vecinos en LOW: el anterior y el siguiente, encimados para dibujar el intercalado", "Los dos dibujos vecinos, encimados donde va el del medio. Sólo se mueve el papel cebolla.")}
    </div>
    <div class="fila">
      <div class="revelar"><span class="etiqueta b">Rigging</span><h2>Personajes de recorte con huesos</h2>
        <p>Piezas separadas, un esqueleto de la biblioteca, y a posar: rotando hueso por hueso o arrastrando la mano y que el brazo acompañe.</p>
        <p><a class="mas" href="tutorial-rigging.html">Rigging →</a></p></div>
      {video("rigging", "El personaje de ejemplo que trae LOW, riggeado, en movimiento.")}
    </div>
    <div class="fila invertida">
      <div class="revelar"><span class="etiqueta">3D</span><h2>Un estudio 3D que dibuja</h2>
        <p>Cajas sobre el piso, trazos sobre sus caras que fugan solos y una cámara que se mueve alrededor. El encuadre pasa al 2D como fondo.</p>
        <p><a class="mas" href="tutorial-3d.html">Estudio 3D →</a></p></div>
      {video("estudio3d", "Tres cajas, ventanas dibujadas sobre sus caras y una vuelta de cámara. Al doble de velocidad.")}
    </div>
    <div class="fila">
      <div class="revelar"><span class="etiqueta b">Guion</span><h2>Del guion al storyboard</h2>
        <p>Escribís con formato de cine: Enter pasa del personaje al diálogo y Tab cambia el tipo. Con un botón el guion pasa a un guion técnico editable, y de ahí a un panel de storyboard por plano.</p>
        <p><a class="mas" href="tutorial-guiones.html">Guiones →</a></p></div>
      {video("guion", "Escribiendo una escena con el teclado, como en un editor de guiones profesional.")}
    </div>
    <div class="fila invertida">
      <div class="revelar"><span class="etiqueta">MCP</span><h2>Agentes de IA que manejan LOW</h2>
        <p>Por MCP, Claude Code, Claude Desktop u otro agente dibuja, expone cuadros y arma el storyboard en tu documento mientras mirás. Todo se deshace con <kbd>Ctrl</kbd>+<kbd>Z</kbd>.</p>
        <p><a class="mas" href="tutorial-mcp.html">LOW por MCP →</a></p></div>
      {video("mcp", "Un agente arma la escena por MCP: el paisaje, la capa y los cuadros de la pelota.")}
    </div>
    <div class="fila">
      <div class="revelar"><span class="etiqueta b">PDF</span><h2>Leer, anotar, editar e imprimir</h2>
        <p>Abrí un plan de rodaje o un contrato y resaltá, comentá o mové cualquier objeto de la página como en un programa de diseño. Imprimir recuerda la impresora y el papel de la última vez.</p>
        <p><a class="mas" href="tutorial-pdf.html">Editor de PDF →</a></p></div>
      {fig("editor-pdf", "El editor de PDF de LOW con un plan de rodaje abierto", "El editor de PDF, con las herramientas de leer, anotar y editar.")}
    </div>
  </div>
</section>

<section class="seccion oscura">
  <div class="envoltura">
    <div class="cabeza revelar">
      <div class="sobretitulo">Lo que lo hace distinto</div>
      <h2>Lo que otros programas no tienen, o no tienen juntos</h2>
    </div>
    <div class="diferencias">
      {"".join(f'<div class="diferencia revelar{" d1" if k % 2 else ""}">{ic(i)}<h3>{t}</h3><p>{d}</p></div>' for k, (i, t, d) in enumerate(DIFERENCIAS))}
    </div>
  </div>
</section>

<section class="seccion">
  <div class="envoltura">
    <div class="cabeza revelar">
      <div class="sobretitulo">Para quién es</div>
      <h2>Del que empieza al estudio</h2>
    </div>
    <div class="rejilla tres">
      {"".join(f'<div class="tarjeta revelar{" destacada" if k == 0 else ""}"><span class="icono{" b" if k % 2 else ""}">{ic(i)}</span><h3>{t}</h3><p>{d}</p></div>' for k, (i, t, d) in enumerate(PARA_QUIEN))}
    </div>
  </div>
</section>

<section class="seccion panel" id="probar">
  <div class="envoltura">
    <div class="probar revelar">
      <div>
        <div class="sobretitulo">Software libre, hecho entre todos</div>
        <h2>Probalo y contanos</h2>
        <p class="intro">LOW es software libre: cualquiera lo puede usar, estudiar, cambiar y compartir, también una escuela o un estudio, sin pagar licencias. Está en desarrollo activo y mejora con lo que cuentan quienes lo usan.</p>
        <p class="intro">Lo que más sirve ahora es que lo pruebes en un trabajo de verdad, solo o con tu equipo, y nos digas qué falta, qué se rompe y qué sobra.</p>
        <div class="acciones">
          <a class="boton" href="{REL}" data-descarga="principal">{ic("i-play")}<span data-nombre>Descargar LOW</span></a>
          <a class="boton secundario" href="contanos.html">{ic("i-charla")}Contanos</a>
        </div>
      </div>
      <ul>
        <li>{ic("i-check")}<span><b>¿Algo se rompió?</b> Adentro de LOW: Ayuda → Informe de fallo…</span></li>
        <li>{ic("i-check")}<span><b>¿Te falta algo?</b> <a href="contanos.html">Contanoslo</a>: muchas herramientas de LOW nacieron de un pedido.</span></li>
        <li>{ic("i-check")}<span><b>¿Tenés equipo?</b> Probá el trabajo en red y contanos cómo les fue.</span></li>
        <li>{ic("i-check")}<span><b>¿Te gustó?</b> Pasáselo a alguien que anime.</span></li>
      </ul>
    </div>
  </div>
</section>

<section class="seccion">
  <div class="envoltura">
    <div class="cabeza revelar">
      <div class="sobretitulo">Aprender</div>
      <h2>Tutoriales, con video</h2>
      <p class="intro">Cada uno explica una parte de LOW con los nombres de los menús y los atajos tal como aparecen en el programa.</p>
    </div>
    <div class="rejilla cinco">{tarjetas_tutoriales()}</div>
  </div>
</section>

<section class="seccion oscura">
  <div class="envoltura centro">
    <div class="cabeza revelar">
      <h2>Empezá ahora</h2>
      <p class="intro">Se descarga, se instala sin permisos de administrador y en un minuto estás dibujando.</p>
    </div>
    <a class="boton grande" href="{REL}" data-descarga="principal">{ic("i-play")}<span data-nombre>Descargar LOW</span> <small data-detalle>último release</small></a>
  </div>
</section>''', "img/compartir.jpg", [
  {"@type": "SoftwareApplication", "name": "LOW", "description": BUSCADORES["index.html"][1], "url": DOMINIO + "/", "image": f"{DOMINIO}/img/estudio-2d.png",
   "applicationCategory": "MultimediaApplication", "applicationSubCategory": "Animación 2D y 3D", "operatingSystem": "Windows 10, Windows 11, macOS, Linux",
   "softwareVersion": version_actual(), "releaseNotes": url("novedades.html"), "downloadUrl": REL, "license": "https://opensource.org/license/mit",
   "isAccessibleForFree": True, "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}, "author": AUTOR, "sameAs": [REPO]},
  {"@type": "WebSite", "name": "LOW", "url": DOMINIO + "/", "inLanguage": "es-AR", "publisher": AUTOR}])

# ═══════════════════════════════ PRIMEROS PASOS ═══════════════════════════════
paginas["primeros-pasos.html"] = documento("primeros-pasos.html", "Primeros pasos",
  "Instalá LOW en Windows, macOS o Linux, hacé tu primer dibujo y tu primera animación.",
  f'''<div class="pagina"><div class="envoltura">
{lateral("primeros-pasos.html")}
<article class="articulo">
<div class="sobretitulo">Empezar</div>
<div class="cabeza-tutorial"><span class="icono">{ic("i-play")}</span><h1>Primeros pasos</h1></div>
<p class="bajada">Instalar LOW, hacer el primer dibujo y animar una pelota. Son unos quince minutos.</p>

<h2 id="instalar">1. Instalar</h2>
<p>LOW se descarga de la <a href="{REL}">página del último release en GitHub</a>. Cada versión publica estos archivos:</p>
<div class="tabla"><table>
<tr><th>Sistema</th><th>Archivo</th><th>Cómo se usa</th></tr>
<tr><td>Windows 10 u 11</td><td><code>LOWSetup-X.exe</code></td><td>El instalador. Es lo recomendado.</td></tr>
<tr><td>Windows, sin instalar</td><td><code>LOW.exe</code></td><td>Portable: se abre con doble clic, desde donde esté.</td></tr>
<tr><td>macOS</td><td><code>LOW-macos.zip</code></td><td>Se descomprime y se abre la app.</td></tr>
<tr><td>Linux</td><td><code>LOW-linux</code></td><td>Un ejecutable suelto.</td></tr>
</table></div>

<h3>Windows</h3>
<ol class="pasos">
<li>Descargá <code>LOWSetup-X.exe</code> (la X es el número de versión) y abrilo.</li>
<li>El instalador no pide permisos de administrador: instala LOW para tu usuario, en <code>%LOCALAPPDATA%\\Programs\\LOW</code>. Si querés, te deja un acceso directo en el escritorio.</li>
<li>Al terminar, LOW queda asociado a los archivos <code>.low</code>: un doble clic en una escena la abre.</li>
</ol>
<div class="nota"><p>Si Windows muestra «Windows protegió su PC», tocá <b>Más información</b> y después <b>Ejecutar de todas formas</b>. Pasa con los programas nuevos que todavía no descargó mucha gente.</p></div>
<p>LOW usa el motor de Edge (WebView2) que ya viene con Windows 10 y 11. El video se exporta con ffmpeg, que viene adentro de LOW: no hay que instalar nada más.</p>

<h3>macOS y Linux</h3>
<p>Windows es la plataforma principal de LOW, pero cada versión también se compila para macOS y Linux.</p>
<ul>
<li><b>macOS:</b> descomprimí <code>LOW-macos.zip</code>. La primera vez, abrí la app con clic derecho → <b>Abrir</b>, porque macOS frena las apps descargadas de internet que no vienen de la App Store.</li>
<li><b>Linux:</b> dale permiso de ejecución y abrilo:</li>
</ul>
<pre><code>chmod +x LOW-linux
./LOW-linux</code></pre>
<p>En Linux la ventana usa Qt. Si no arranca, revisá que tu distribución tenga instalado Qt WebEngine.</p>

<h2 id="primer-dibujo">2. Tu primer dibujo</h2>
<p>LOW abre en el estudio de animación 2D, con esta portada: la mesa de animación entra girando y aparecen el <b>Lado A</b>, para empezar algo nuevo, y el <b>Lado B</b>, para seguir lo que dejaste.</p>
{video("inicio", "Así arranca LOW: el disco de la mesa gira y aparece la portada.", carga="metadata")}
{fig("bienvenida", "La portada del estudio 2D de LOW con los botones Nuevo documento y Abrir documento", "La portada quieta: Nuevo documento, Abrir documento y lo último que abriste.")}
<ol class="pasos">
<li>Tocá <b>Nuevo documento</b>. Se crea una escena de 1920 × 1080 a 24 cuadros por segundo.</li>
<li>Elegí el <b>Pincel</b> en la barra de la izquierda, o apretá <kbd>B</kbd>. Con <kbd>N</kbd> tenés el <b>Lápiz</b>; con <kbd>E</kbd>, el <b>Borrador</b>.</li>
<li>Arriba a la derecha está el color. Debajo, la <b>Opacidad</b>, el <b>Grosor</b> y el <b>Suavizado</b> del trazo.</li>
<li>Dibujá. Si tenés tableta, LOW usa la presión del lápiz.</li>
<li>Para acercarte usá <kbd>+</kbd> y <kbd>−</kbd>. <kbd>Ctrl</kbd>+<kbd>0</kbd> ajusta la hoja a la pantalla, y con <kbd>Espacio</kbd> apretado arrastrás la vista.</li>
<li>Guardá con <kbd>Ctrl</kbd>+<kbd>S</kbd>. La escena se guarda en un archivo <code>.low</code>.</li>
</ol>
<div class="nota"><p>Si algo sale mal, <kbd>Ctrl</kbd>+<kbd>Z</kbd> deshace y <kbd>Ctrl</kbd>+<kbd>Y</kbd> rehace. Y si LOW se cierra de golpe, al volver a abrirlo ofrece recuperar lo que no habías guardado.</p></div>

<h2 id="primera-animacion">3. Tu primera animación: una pelota que cae</h2>
<p>La animación cuadro a cuadro es una serie de dibujos que se pasan rápido. Vamos a hacer caer una pelota en seis cuadros.</p>
<ol class="pasos">
<li>En el cuadro 1, dibujá una pelota arriba de la hoja.</li>
<li>Apretá <kbd>Alt</kbd>+<kbd>N</kbd> para agregar un cuadro vacío después del actual.</li>
<li>Prendé el <b>papel cebolla</b> con <kbd>Alt</kbd>+<kbd>O</kbd>: vas a ver el dibujo anterior transparente, para calcar.</li>
<li>Dibujá la pelota un poco más abajo. Repetí hasta que toque el piso. Hacé los saltos más grandes a medida que cae: así acelera.</li>
<li>En el cuadro del piso, dibujala achatada. Ese aplastado le da peso.</li>
<li>Apretá <kbd>Enter</kbd> para reproducir, y <kbd>Enter</kbd> otra vez para parar. Con <kbd>,</kbd> y <kbd>.</kbd> vas un cuadro para atrás o para adelante.</li>
<li>Exportá con <kbd>Alt</kbd>+<kbd>E</kbd> (o Archivo → <b>Exportar animación…</b>) y elegí <b>Video MP4</b> o <b>GIF animado</b>.</li>
</ol>
{video("animacion", "Así queda: la pelota cuadro a cuadro con el papel cebolla, y después a velocidad.")}
{fig("exportar", "La ventana Exportar animación de LOW con las opciones de formato", "Exportar animación: MP4, MP4 para WhatsApp, GIF, secuencia PNG, spritesheet o XML para Premiere.")}
<div class="nota"><p>¿Querés un atajo? Dibujá el recorrido de la pelota en una capa de referencia y usá <b>Seguir un recorrido</b> (<kbd>Alt</kbd>+<kbd>R</kbd>) con el movimiento <b>rebote</b>: LOW genera los cuadros y aplasta la pelota en cada bote. Está explicado en <a href="tutorial-animacion.html#recorrido">Animación y línea de tiempo</a>.</p></div>

<h2>Y después</h2>
<p>Si trabajás con otros, mirá <a href="tutorial-equipo.html">Trabajo en equipo</a>. Si no, seguí por <a href="tutorial-dibujo.html">Dibujo y capas</a> y <a href="tutorial-animacion.html">Animación y línea de tiempo</a>. Si venís a escribir, empezá por <a href="tutorial-guiones.html">Guiones</a>.</p>
<div class="siguiente"><a class="boton secundario" href="index.html">← Inicio</a><a class="boton" href="tutorial-dibujo.html">Dibujo y capas →</a></div>
</article>
</div></div>''', "img/bienvenida.png")

# ═══════════════════════════════ TUTORIALES ═══════════════════════════════
# ─────────────────────────────── DIBUJO ───────────────────────────────
paginas["tutorial-dibujo.html"] = tutorial("tutorial-dibujo.html", "Dibujo y capas",
  "Las herramientas de dibujo del estudio 2D, cómo se organizan las capas y cómo se usa el papel cebolla.",
  f'''<h2><span class="n">01</span>Las herramientas</h2>
<p>Están en la barra de la izquierda. Cada una tiene su atajo. Las opciones de la herramienta elegida aparecen en la barra de arriba, y el color, la opacidad, el grosor y el suavizado, en el panel de la derecha.</p>
<div class="tabla"><table>
<tr><th>Herramienta</th><th>Atajo</th><th>Para qué</th></tr>
<tr><td>Seleccionar / mover</td><td><kbd>V</kbd></td><td>Elegir trazos u objetos, moverlos, escalarlos y rotarlos.</td></tr>
<tr><td>Selección directa</td><td><kbd>D</kbd></td><td>Tomar una parte de un grupo sin desarmarlo.</td></tr>
<tr><td>Nodos</td><td><kbd>A</kbd></td><td>Editar los puntos y las curvas de un trazo.</td></tr>
<tr><td>Lápiz</td><td><kbd>N</kbd></td><td>Línea de boceto.</td></tr>
<tr><td>Pincel</td><td><kbd>B</kbd></td><td>Trazo con presión. Apretar la punta sólo dibuja: las opciones se abren con <kbd>Shift</kbd>+<kbd>B</kbd> o con el botón lateral del lápiz.</td></tr>
<tr><td>Pluma vectorial</td><td><kbd>P</kbd></td><td>Curvas punto por punto, como en un programa de ilustración.</td></tr>
<tr><td>Borrador</td><td><kbd>E</kbd></td><td>Borrar.</td></tr>
<tr><td>Balde</td><td><kbd>G</kbd></td><td>Rellenar zonas cerradas.</td></tr>
<tr><td>Cuentagotas</td><td><kbd>I</kbd></td><td>Tomar un color del dibujo.</td></tr>
<tr><td>Rectángulo, Elipse, Polígono, Estrella</td><td><kbd>R</kbd> <kbd>O</kbd> <kbd>Shift</kbd>+<kbd>R</kbd> <kbd>S</kbd></td><td>Formas. <kbd>Shift</kbd>+<kbd>O</kbd> hace un círculo.</td></tr>
<tr><td>Línea</td><td><kbd>L</kbd></td><td>Rectas.</td></tr>
<tr><td>Texto</td><td><kbd>T</kbd></td><td>Textos.</td></tr>
<tr><td>Regla / hilo tensado</td><td><kbd>U</kbd></td><td>Trazos rectos guiados.</td></tr>
<tr><td>Esculpir trazos</td><td><kbd>W</kbd></td><td>Empujar y ajustar líneas ya dibujadas.</td></tr>
<tr><td>Modo espejo</td><td><kbd>M</kbd></td><td>Dibujar con simetría.</td></tr>
<tr><td>Mano</td><td><kbd>H</kbd> o <kbd>Espacio</kbd></td><td>Mover la vista.</td></tr>
</table></div>
<p id="forma-rapida"><b>Formas a mano, con el Lápiz o el Pincel:</b> dibujá la forma y levantá el lápiz con la tecla apretada. Con <kbd>Shift</kbd>, una vuelta queda en círculo perfecto y un trazo abierto queda en recta. Con <kbd>Alt</kbd>, la vuelta queda en elipse. Sin tecla, queda lo que dibujaste.</p>
<h3 id="inclinacion">El lápiz acostado sombrea</h3>
<p>Como con un lápiz de verdad: parado traza fino, acostado se ensancha y muestra el grano. Lo hacen los pinceles <b>Lápiz HB (se acuesta)</b>, <b>Lápiz 6B (se acuesta)</b> y <b>Carbonilla de costado</b>. La <b>Plumilla que gira con el lápiz</b> y el <b>Marcador biselado</b> giran la punta siguiendo tu mano.</p>
<p>Hace falta una tableta que informe la inclinación. Para saber si la tuya lo hace, abrí <b>Edición → Preferencias y atajos…</b>, tocá <b>Probar con la tableta</b> y hacé un trazo con el lápiz acostado: LOW te dice hasta cuántos grados llegó. Si no la informa, el pincel dibuja como siempre.</p>
<p>Más atajos útiles: <kbd>Tab</kbd> esconde los paneles para dibujar con toda la pantalla, <kbd>Shift</kbd>+<kbd>X</kbd> intercambia relleno y trazo, <kbd>[</kbd> y <kbd>]</kbd> giran la mesa como una hoja de verdad, y <kbd>Shift</kbd>+<kbd>F</kbd> la endereza.</p>
<div class="nota"><p>Todos los atajos se pueden cambiar en <b>Edición → Preferencias y atajos…</b>. La lista completa está en <b>Ayuda → Atajos de teclado…</b>.</p></div>

<h2><span class="n">02</span>Espacios de trabajo</h2>
<p>Arriba a la derecha hay siete espacios de trabajo: <b>Dibujo, Animación, Limpieza, Color, Composición, Cámara y 3D</b> (de <kbd>Alt</kbd>+<kbd>1</kbd> a <kbd>Alt</kbd>+<kbd>7</kbd>). Cada uno acomoda los paneles para una tarea. Si movés paneles, <b>Ventana → Guardar disposición actual</b> los deja así, y <b>Ventana → Restablecer espacio actual</b> vuelve a como venían. Cualquier panel se puede separar a otra pantalla desde el menú Ventana.</p>

<h2><span class="n">03</span>Capas</h2>
<p>El panel <b>CAPAS</b> muestra, por cada capa, el ojo para verla u ocultarla, el candado para bloquearla, su nombre, la opacidad (<b>OP</b>) y la profundidad <b>Z</b> para la cámara multiplano.</p>
<ul>
<li><b>Nueva capa:</b> el botón + del panel, o el menú <b>Capa → Nueva capa de animación</b>. Para pintar con píxeles, <b>Capa → Nueva capa de mapa de bits</b>.</li>
<li><b>Reordenar:</b> arrastrá la capa. Si la soltás con <kbd>Alt</kbd> apretado, entra en un grupo.</li>
<li><b>Agrupar:</b> <kbd>Ctrl</kbd>+<kbd>G</kbd>; con <kbd>Shift</kbd> desagrupa.</li>
<li><b>Duplicar:</b> <kbd>Ctrl</kbd>+<kbd>D</kbd>. <b>Renombrar:</b> doble clic en el nombre.</li>
<li><b>Fusión y opacidad:</b> debajo de la lista. La fusión tiene los modos de siempre: Normal, Multiplicar, Trama, Superponer y más.</li>
<li><b>Más opciones:</b> clic derecho en el nombre de la capa.</li>
</ul>
<p>Cada dibujo de animación tiene dos partes: la <b>Línea</b> y el <b>Color</b>. Así pintás debajo de la línea sin taparla. <b>Capa → Mover selección a Línea / a Color</b> pasa lo elegido de una a otra.</p>

<h2 id="imagenes"><span class="n">04</span>Abrir e importar imágenes</h2>
<ul>
<li><b>Archivo → Abrir documento…</b> (<kbd>Ctrl</kbd>+<kbd>O</kbd>) abre una imagen en su propia pestaña, en una hoja de su tamaño: PNG, JPG, WebP, GIF, BMP, AVIF, TIFF, ICO y TGA. Desde Windows, clic derecho en la imagen → <b>Abrir con → LOW</b>. El archivo original no se toca, y un GIF animado se abre como imagen fija.</li>
<li><b>Archivo → Importar imagen de referencia…</b> (PNG, JPG, GIF, WebP o BMP) para calcar.</li>
<li><b>Archivo → Importar capas (PSD, ORA)…</b> trae un archivo de Photoshop o de Krita con sus capas separadas.</li>
<li>Los pinceles de otros programas (ABR, Procreate, Krita, GIMP, MyPaint) se importan desde las opciones del pincel.</li>
</ul>

<h2 id="papel-cebolla"><span class="n">05</span>Papel cebolla</h2>
<p>Muestra transparentes los dibujos de antes y de después, para animar calcando. Se prende y se apaga con <kbd>Alt</kbd>+<kbd>O</kbd> o con su botón en la línea de tiempo.</p>
<p>Para ajustarlo, abrí <b>Vista → Papel cebolla</b>: es una mezcladora con hasta diez dibujos para atrás y diez para adelante, cada uno con su fader.</p>
<div class="nota ojo"><p>La <kbd>O</kbd> sola es la Elipse. El papel cebolla es <kbd>Alt</kbd>+<kbd>O</kbd>.</p></div>
{fig("estudio-2d", "Papel cebolla en LOW: los cuadros anteriores y siguientes de una pelota se ven transparentes", "Con el papel cebolla prendido, el cuadro anterior se ve en rojo claro y el siguiente en verde.")}

<h2 id="pantalla-dividida"><span class="n">06</span>Pantalla dividida: copiar una referencia a ojo</h2>
<p>Pone una imagen al lado de la hoja, para mirarla y dibujarla sin calcar.</p>
<ol class="pasos">
<li>Elegí <b>Vista → Pantalla dividida: referencia al lado</b>. La mesa se parte en dos.</li>
<li>Tocá <b>Elegir una imagen</b> o arrastrala hasta el panel, y dibujá en la otra mitad.</li>
<li>Con la rueda acercás la referencia, arrastrando la movés y con doble clic la ves entera. Tu hoja no se mueve.</li>
<li>Para terminar, cerrala con la <b>×</b>: la hoja vuelve a la vista que tenía.</li>
</ol>
{fig("pantalla-dividida", "La pantalla dividida de LOW: un florero de referencia a la izquierda y la hoja de dibujo a la derecha", "La referencia a la izquierda y la hoja a la derecha, cada una con su propio acercamiento.")}
<ul>
<li><b>Espejar</b> la da vuelta, para encontrar errores de proporción.</li>
<li><b>Grises</b> le saca el color, para comparar luces y sombras.</li>
<li><b>Cambiar de lado</b> la pasa a la otra mitad. La barra del medio reparte el espacio, y con doble clic queda mitad y mitad.</li>
</ul>
<p>Es una imagen a la vez. No entra al dibujo ni se exporta, y al cerrar LOW hay que volver a cargarla. Si lo que querés es calcar, usá <b>Archivo → Importar imagen de referencia…</b>.</p>

<h2 id="textura-papel"><span class="n">07</span>Textura de papel</h2>
<p><b>Archivo → Textura de papel…</b> pone un papel detrás del dibujo: de dibujo, acuarela, lienzo, madera (kraft), envejecido o de arroz, o una <b>imagen propia</b>. Se ve igual en todos los cuadros, se guarda con el documento y sale al exportar.</p>
{fig("textura-papel", "La ventana Textura de papel de LOW con el papel envejecido puesto en la hoja", "Papel envejecido: la hoja lo muestra mientras elegís.")}
<p>Con <b>Fuerza</b> y <b>Tamaño del grano</b> lo ajustás. Si pintaste todo el fondo, la pintura tapa el papel: marcá <b>También sobre el dibujo</b> y la textura se repite encima, como si estuviera pintado en él.</p>

<h2 id="timelapse"><span class="n">08</span>Timelapse: grabar cómo dibujás</h2>
<p>LOW graba el proceso y arma un video acelerado, listo para compartir. Sólo sale el lienzo: sin paneles, sin papel cebolla y sin importar cuánto acerques la vista.</p>
<ol class="pasos">
<li>Antes de dibujar, elegí <b>Archivo → Timelapse (grabar el proceso)…</b> y tocá <b>Empezar a grabar</b>.</li>
<li>Dibujá como siempre. LOW guarda un cuadro cuando el dibujo cambia y levantás el lápiz.</li>
<li>Mientras graba, arriba se ve una luz con la palabra <b>Timelapse</b>. Tocala para pausar o para exportar.</li>
<li>Elegí la <b>duración</b> (15, 30 o 60 segundos, o todo), el <b>tamaño</b> y la <b>proporción</b>: 9:16 es la vertical de las historias y los reels. Tocá <b>Exportar video…</b> y sale un MP4.</li>
</ol>
{fig("timelapse", "La ventana Timelapse de LOW: grabando, con la duración, el tamaño y la proporción del video", "La ventana del timelapse mientras graba.")}
<div class="nota"><p>Lo que dibujaste antes de empezar no se puede recuperar. Para no olvidarte, marcá <b>Grabar siempre los documentos nuevos</b>.</p></div>
<div class="nota ojo"><p>La grabación queda en tu computadora y no viaja adentro del <code>.low</code>. Si vas a cambiar de cuadro, esperá un segundo después del último trazo para que entre en el video.</p></div>''')

# ─────────────────────────────── ANIMACIÓN ───────────────────────────────
paginas["tutorial-animacion.html"] = tutorial("tutorial-animacion.html", "Animación y recorridos",
  "Cuadros, X-sheet e intercalado, y la carta de espaciado que anima: «Seguir un recorrido» con péndulo y rebote. Además, cámara, sonido y exportación.",
  f'''<h2><span class="n">01</span>La línea de tiempo y la X-sheet</h2>
<p>Abajo está la <b>línea de tiempo</b>: una fila por capa y una columna por cuadro. A la derecha, la <b>X-sheet</b>, la planilla de exposición de la animación tradicional: el tiempo corre hacia abajo y cada columna es una capa. Las dos muestran lo mismo; usá la que te resulte más cómoda. Se cambian con los botones <b>Timeline</b> y <b>X-sheet</b> de la línea de tiempo.</p>
<p>Cada número es un <b>dibujo</b>. Si un dibujo se repite en varios cuadros, se lo «expone» o se lo sostiene: animar «en doses» es sostener cada dibujo dos cuadros. Los botones <b>1F</b>, <b>2F</b> y <b>3F</b> lo hacen de una vez.</p>
{fig("estudio-2d", "La línea de tiempo y la X-sheet de LOW con 16 cuadros de una pelota")}

<h2><span class="n">02</span>Moverse y reproducir</h2>
<div class="tabla"><table>
<tr><th>Qué</th><th>Atajo</th></tr>
<tr><td>Reproducir y parar</td><td><kbd>Enter</kbd></td></tr>
<tr><td>Cuadro anterior / siguiente</td><td><kbd>,</kbd> / <kbd>.</kbd></td></tr>
<tr><td>Dibujo anterior / siguiente (salta los sostenidos)</td><td><kbd>Alt</kbd>+<kbd>,</kbd> / <kbd>Alt</kbd>+<kbd>.</kbd></td></tr>
<tr><td>Primer / último cuadro</td><td><kbd>Inicio</kbd> / <kbd>Fin</kbd></td></tr>
<tr><td>Repetir en loop</td><td><kbd>Alt</kbd>+<kbd>L</kbd></td></tr>
<tr><td>Repetir sólo los cuadros elegidos en la línea de tiempo</td><td><kbd>Shift</kbd>+<kbd>Enter</kbd></td></tr>
<tr><td>Hojear los dibujos vecinos</td><td>mantener <kbd>1</kbd></td></tr>
</table></div>
<p>Los campos <b>FPS</b>, <b>IN</b> y <b>OUT</b> de la línea de tiempo fijan la velocidad y el tramo que se reproduce y se exporta.</p>

<h2><span class="n">03</span>Cuadros y claves</h2>
<div class="tabla"><table>
<tr><th>Qué</th><th>Atajo</th></tr>
<tr><td>Agregar un cuadro vacío después del actual</td><td><kbd>Alt</kbd>+<kbd>N</kbd></td></tr>
<tr><td>Insertar una copia de este cuadro justo después</td><td><kbd>Alt</kbd>+<kbd>I</kbd></td></tr>
<tr><td>Duplicar este cuadro al final</td><td><kbd>Alt</kbd>+<kbd>D</kbd></td></tr>
<tr><td>Marcar o desmarcar fotograma clave</td><td><kbd>Alt</kbd>+<kbd>K</kbd></td></tr>
<tr><td>Intercalar entre este cuadro y el siguiente</td><td><kbd>Alt</kbd>+<kbd>T</kbd></td></tr>
</table></div>
<p>El menú <b>Animación</b> tiene además <b>Intercalar toda la secuencia…</b>, <b>Mover varios cuadros…</b>, <b>Cuadro de barrido (smear)…</b>, <b>Interpolación de movimiento</b> (marcás el inicio, movés el objeto y marcás el final) y <b>Arcos y espaciado</b>, que muestra el camino y el espaciado del movimiento.</p>

<p>Un dibujo nuevo respeta el ritmo que traés: si venís a doses, <kbd>Alt</kbd>+<kbd>N</kbd> y <kbd>Alt</kbd>+<kbd>I</kbd> crean uno que dura dos cuadros.</p>

<h2 id="a-mano"><span class="n">04</span>Hojear y calzar: intercalar a mano</h2>
<h3>Hojear</h3>
<p>Mantené apretada la tecla <kbd>1</kbd>: LOW muestra el dibujo anterior, el actual y el siguiente, saltando los sostenidos y sin papel cebolla, como las hojas entre los dedos. Al soltar volvés al cuadro donde estabas. Un toque corto es un vistazo al dibujo anterior.</p>
<h3>Calzar los dibujos vecinos</h3>
<p>Cuando el anterior y el siguiente están lejos, es difícil mantener las proporciones en el dibujo del medio. En la mesa de luz se sacan las dos hojas de los pernos y se enciman. En LOW:</p>
<ol class="pasos">
<li>Parado en el dibujo del medio, apretá <kbd>Alt</kbd>+<kbd>S</kbd> o elegí <b>Animación → Calzar los dibujos vecinos</b>. Los dos vecinos se enciman en el punto medio de su recorrido.</li>
<li>Con <b>Posición</b> los corrés hacia uno u otro, para acelerar o frenar. Arrastrando en la hoja ajustás el arco; con <kbd>Shift</kbd>, los girás.</li>
<li>Tocá <b>Listo</b> y dibujá entre las líneas.</li>
</ol>
<p>Lo que se mueve es sólo el papel cebolla: tus dibujos quedan donde están.</p>
{fig("calzar", "La ventana Calzar de LOW con el dibujo anterior y el siguiente encimados", "Calzar: el anterior y el siguiente, encimados donde va el dibujo del medio.")}

<h2 id="recorrido"><span class="n">05</span>Seguir un recorrido: una vez, péndulo y rebote</h2>
<p>Es la <b>carta de espaciado</b> del dibujo animado clásico, hecha herramienta. Dibujás el camino y lo cruzás con rayitas, como en el papel, y el objeto lo recorre: un cuadro por marca. El timing es tu dibujo, sin claves ni curvas.</p>
<ol class="pasos">
<li>En una capa de referencia, dibujá el camino como un solo trazo y crucelo con rayitas. Cada rayita es un cuadro: juntas, el objeto va lento; separadas, rápido.</li>
<li>Parado en el cuadro donde empieza, elegí el objeto (o varios: viajan juntos) y apretá <kbd>Alt</kbd>+<kbd>R</kbd>, o <b>Animación → Seguir un recorrido…</b>.</li>
<li>Elegí el recorrido, el sentido, si el objeto gira siguiendo la curva y qué hacer con los cuadros que ya hay: sumar, reemplazar o insertar.</li>
<li>Elegí el <b>Movimiento</b> y tocá <b>Generar</b>. Todo se deshace con un solo <kbd>Ctrl</kbd>+<kbd>Z</kbd>.</li>
</ol>
{fig("recorrido-pendulo", "La ventana Seguir un recorrido de LOW con el movimiento ida y vuelta elegido", "La ventana «Seguir un recorrido», sobre el arco del péndulo con sus marcas.")}
<h3>Ida y vuelta (péndulo)</h3>
<p>El objeto va y viene entre las dos puntas. Dibujá las marcas más juntas en las puntas y más separadas abajo, así frena antes de volver. Podés elegir cuántos <b>vaivenes</b> y <b>que se vaya apagando</b>. Si el trazo no tiene marcas, ponés los cuadros por ida y LOW los reparte como un péndulo de verdad.</p>
{video("pendulo", "El péndulo de punta a punta, con toda la interfaz: el arco y sus marcas dibujados con el lápiz, la ventana, los 33 cuadros que aparecen en la X-sheet y la pelota yendo y viniendo, girando con el arco.")}
<h3>Rebote (aplasta al tocar el piso)</h3>
<p>Dibujá el recorrido del <b>centro</b> de la pelota con todos sus botes, en un solo trazo. LOW encuentra los botes, aplasta la pelota en cada uno apoyada en su parte de abajo (sin hundirse y conservando el volumen), y la estira en el cuadro de antes y el de después. Cuánto se aplasta lo elegís con <b>aplastar</b> (30 % de fábrica). Sin marcas, LOW reparte los cuadros como un tiro de verdad.</p>
{fig("recorrido-rebote", "La ventana Seguir un recorrido con el movimiento rebote elegido", "Con «rebote», la ventana cuenta los botes que encontró en el trazo y pregunta cuánto aplastar.")}
{video("rebote", "El rebote: un solo trazo con los botes, sin marcas, 36 cuadros. La pelota se aplasta en cada bote y se estira antes y después.")}
<h3>Según la perspectiva</h3>
<p>En la misma ventana, el tamaño puede seguir <b>la perspectiva de la escena</b>: lo que apoya en el piso se achica al alejarse hacia el horizonte y crece al venir hacia adelante. El recorrido marca dónde apoya; si el objeto vuela, dibujá el recorrido de su sombra. También podés pedir <b>a mano</b> un tamaño final en porcentaje.</p>
<div class="nota"><p>Una capa puede tener varios recorridos, y lo que sigue uno se puede volver a pasar: <b>sumar</b> (de fábrica) deja lo que ya había en esos cuadros, así vas armando la animación de a capas, por ejemplo el cuerpo y después cada brazo.</p></div>

<h2 id="peso"><span class="n">06</span>Revisar el peso</h2>
<p>Si un salto parece flotar, seguí la cadera del personaje. Si una pelota frena antes de tocar el piso, seguí su centro. LOW compara las posiciones y te señala qué cuadros conviene mirar. Los dibujos quedan intactos.</p>
<ol class="pasos">
<li>Elegí la capa y abrí <b>Animación → Revisar el peso…</b>. En <b>Qué es</b>, elegí el personaje o el objeto.</li>
<li>Para un personaje, hacé clic en la cadera. LOW pasa al dibujo siguiente. Marcá el mismo punto en cada pose. Si elegís una pelota y todavía no marcaste nada, LOW propone los centros y los apoyos automáticamente.</li>
<li>En la fila inferior, revisá cuándo toca el piso. Arrastrá para agregar o quitar apoyos. Si la escena empieza o termina en pleno vuelo, activá <b>Arranca en el aire</b> o <b>Termina en el aire</b>, según corresponda.</li>
<li>Hacé clic en los números de una pregunta para ir al tramo. Si buscabas ese efecto, descartá la pregunta con la <b>×</b>.</li>
</ol>
{fig("revisar-peso", "La ventana Revisar el peso de LOW sobre una pelota que rebota, con su recorrido marcado", "En los cuadros 10 a 15, la pelota sube menos que en el primer bote y tarda casi lo mismo en volver al piso. Probá acortar el segundo vuelo un cuadro y compará los dos rebotes.")}
<p>Para medir la caída hacen falta al menos cinco posiciones en el aire en un mismo tramo. Los apoyos no cuentan. Si faltan puntos, <b>Proponer</b> completa los huecos. Si ya están todos, te pide confirmación antes de reemplazarlos.</p>

<h2><span class="n">07</span>Cámara</h2>
<p>Con el botón de cámara o <kbd>C</kbd> movés, acercás y girás el encuadre. <kbd>Shift</kbd>+<kbd>C</kbd> deja una clave de cámara en el cuadro actual. La <b>cámara multiplano</b> (<b>Vista → Cámara multiplano</b>) usa la profundidad <b>Z</b> de cada capa para que los fondos se muevan a distinta velocidad. Hay un tutorial guiado en <b>Ayuda → Tutorial: mover la cámara</b>.</p>

<h2><span class="n">08</span>Sonido</h2>
<p><b>Animación → Cargar audio…</b> acepta WAV y MP3. Con <b>Sincronizar con el audio y exportar XML…</b> llevás la animación con su sonido a un editor de video.</p>

<h2><span class="n">09</span>Exportar</h2>
<p><kbd>Alt</kbd>+<kbd>E</kbd> o <b>Archivo → Exportar animación…</b>. Exporta el tramo IN-OUT y, si hay claves de cámara, lo que ve la cámara.</p>
{fig("exportar", "Las opciones de Exportar animación en LOW")}
<ul>
<li><b>Video MP4</b>, y <b>Para WhatsApp</b> si lo vas a mandar por el teléfono.</li>
<li><b>GIF animado</b>.</li>
<li><b>Secuencia PNG</b>: un archivo por cuadro.</li>
<li><b>Spritesheet</b>: todos los cuadros en una imagen, para juegos.</li>
<li><b>XML para Premiere</b>.</li>
</ul>''', imagen="img/estudio-2d.png")

# ─────────────────────────────── RIGGING ───────────────────────────────
paginas["tutorial-rigging.html"] = tutorial("tutorial-rigging.html", "Rigging",
  "Armá un esqueleto para un personaje recortado y animalo moviendo huesos en vez de redibujarlo.",
  f'''<p>El rigging sirve para la animación de recortes (cut-out): el personaje está hecho de piezas (cabeza, torso, brazos) y cada pieza cuelga de un hueso. En vez de redibujar, posás el esqueleto en cada clave.</p>
{fig("rigging", "El panel de rigging de LOW con el personaje de ejemplo y su esqueleto", "El personaje de ejemplo que trae LOW, con el panel «Rigging · Esqueleto» en modo Animar.")}

<h2><span class="n">01</span>Empezá por el personaje de ejemplo</h2>
<p><b>Ayuda → Abrir el personaje de ejemplo</b> carga un personaje de 18 piezas ya riggeado y animado. Es la mejor manera de ver cómo funciona. <b>Ayuda → Cómo se riggea un personaje…</b> explica el proceso adentro del programa.</p>

<h2><span class="n">02</span>El panel de rigging</h2>
<p>Se abre con <kbd>Shift</kbd>+<kbd>K</kbd>, con el botón de la calavera o con <b>Animación → Esqueleto / Cut-out…</b>. Tiene tres estados:</p>
<ul>
<li><b>Construir:</b> armar el muñeco. No crea claves.</li>
<li><b>Probar:</b> mover el esqueleto sin grabar nada.</li>
<li><b>Animar:</b> posar por cuadro. Cada pose queda como clave (<kbd>K</kbd> agrega una).</li>
</ul>

<h2><span class="n">03</span>Paso a paso</h2>
<p>El panel indica el orden: <b>1 Importar › 2 Colocar › 3 Repartir › 4 Probar › 5 Animar</b>.</p>
<ol class="pasos">
<li><b>Importar.</b> Dibujá el personaje en piezas separadas, o traelo con <b>Importar personaje…</b> (SVG, AI, PDF o imágenes).</li>
<li><b>Colocar.</b> Elegí un esqueleto de la biblioteca (humano completo, stickman, infantil, perro, gato, caballo o rostro) y tocá <b>Colocar</b>. También podés dibujar los huesos con la herramienta <b>Alambre</b>, arrastrando de articulación a articulación.</li>
<li><b>Repartir.</b> <b>Registrar</b> identifica las piezas y <b>Repartir</b> une cada una con el hueso más cercano. En <b>Jerarquía</b> corregís de qué hueso cuelga cada pieza.</li>
<li><b>Probar.</b> Pasá a Probar y mové las manijas. Si una pieza rota desde un lugar raro, ajustá su pivote con <kbd>J</kbd>.</li>
<li><b>Animar.</b> Pasá a Animar, andá a un cuadro y posá. En <b>cómo posar</b> elegís <b>Directa</b> (rotás cada hueso: cinemática directa) o <b>Inversa</b> (arrastrás la mano y el brazo acompaña: cinemática inversa).</li>
</ol>
<p>Cuando el personaje está listo, <b>Guardar personaje…</b> lo deja en <b>Mis personajes</b> para usarlo en otras escenas.</p>

<h2><span class="n">04</span>Más herramientas</h2>
<ul>
<li><b>Malla y pesos:</b> para que una pieza se doble suave en vez de girar rígida.</li>
<li><b>Dar curva:</b> doblar una pieza.</li>
<li><b>Generar lipsync:</b> la boca sigue el audio.</li>
<li>En el menú Animación: <b>Revisar el movimiento del rig…</b>, <b>Suavizar claves del rig…</b> y <b>Alcance de la pose…</b>.</li>
<li><b>Titiritero</b>, en la línea de tiempo: grabás en vivo moviendo el muñeco mientras corre el tiempo.</li>
</ul>''', imagen="img/rigging.png")

# ─────────────────────────────── 3D ───────────────────────────────
paginas["tutorial-3d.html"] = tutorial("tutorial-3d.html", "Estudio 3D",
  "Dibujá en el espacio sobre cajas, guías y superficies, y mandá el encuadre al 2D como fondo.",
  f'''<p>El estudio 3D de LOW no es para modelar con polígonos: es para dibujar en el espacio. Armás volúmenes simples, dibujás sobre ellos con trazos de lápiz y elegís un encuadre. Sirve para fondos, escenarios, referencias y layouts con la perspectiva bien resuelta.</p>
{fig("estudio-3d", "El estudio 3D de LOW con tres cajas sobre el piso y trazos dibujados sobre sus caras")}

<h2><span class="n">01</span>Entrar y salir</h2>
<ul>
<li>Desde el 2D: el botón <b>3D</b> de la barra de arriba, la tecla <kbd>3</kbd> o el espacio de trabajo <b>3D</b> (<kbd>Alt</kbd>+<kbd>7</kbd>).</li>
<li>Para volver: la flecha de arriba a la izquierda o <kbd>Esc</kbd>. El documento 2D queda abierto mientras tanto.</li>
</ul>

<h2><span class="n">02</span>Armar un fondo en cuatro pasos</h2>
<p>Es la guía que muestra LOW la primera vez que entrás:</p>
<ol class="pasos">
<li><b>Cámara.</b> Elegí un encuadre (de frente, en esquina…) y tildá «Ver el cuadro del 2D» para ver lo que va a salir de fondo. El horizonte es la línea amarilla.</li>
<li><b>Caja</b> (<kbd>X</kbd>). Arrastrá la base sobre el piso, subí el mouse para darle altura y hacé clic.</li>
<li><b>Dibujar</b> (<kbd>P</kbd>) sobre sus caras. Una línea casi recta se acomoda sola y fuga: no hace falta apuntar al punto de fuga.</li>
<li><b>Toma</b> → <b>Mandar este encuadre al 2D</b>: el fondo y sus puntos de fuga pasan al 2D como una capa nueva.</li>
</ol>

<h2><span class="n">03</span>Herramientas</h2>
<div class="tabla"><table>
<tr><th>Herramienta</th><th>Atajo</th></tr>
<tr><td>Dibujar (sobre el piso, una guía, una caja o un elemento)</td><td><kbd>P</kbd></td></tr>
<tr><td>Guía (orienta el próximo trazo)</td><td><kbd>G</kbd></td></tr>
<tr><td>Mover</td><td><kbd>V</kbd></td></tr>
<tr><td>Borrar</td><td><kbd>E</kbd></td></tr>
<tr><td>Caja</td><td><kbd>X</kbd></td></tr>
<tr><td>Calles</td><td><kbd>R</kbd></td></tr>
<tr><td>Elementos</td><td><kbd>N</kbd></td></tr>
<tr><td>Terreno</td><td><kbd>T</kbd></td></tr>
<tr><td>Deformar</td><td><kbd>L</kbd></td></tr>
</table></div>
<p>Para moverte: <kbd>Espacio</kbd> y arrastrar desplaza, el botón derecho orbita y la rueda acerca. El cubo de abajo a la derecha te lleva a las vistas de frente, de costado y de arriba.</p>

<h2><span class="n">04</span>Del 3D al 2D, y de vuelta</h2>
<ul>
<li><b>Mandar este encuadre al 2D</b> crea la capa «Layout 3D» con el dibujo y sus fugas.</li>
<li><b>Mandar la toma al 2D</b> lleva una toma con claves de cámara: la capa «Toma 3D» se mueve con la cámara.</li>
<li><b>Mandar en planos</b> reparte la escena en planos para la cámara multiplano.</li>
<li>Para cambiar algo después, en el 2D hacé clic derecho en el nombre de esa capa → <b>Editar en el estudio 3D…</b>. Al terminar, <b>Actualizar en el 2D</b>.</li>
</ul>
<p>Los proyectos 3D se guardan como <code>.low3d</code>.</p>''', imagen="img/estudio-3d.png")

# ─────────────────────────────── STORYBOARD ───────────────────────────────
paginas["tutorial-storyboard.html"] = tutorial("tutorial-storyboard.html", "Storyboard",
  "Planificá la película plano por plano, armá la animática y exportá las páginas en PDF.",
  f'''{fig("storyboard", "El panel de storyboard de LOW con diez planos", "El storyboard con los diez planos que armó «Del guion al storyboard».")}
<h2><span class="n">01</span>Abrirlo</h2>
<p><b>Ventana → Storyboard y generador de tomas</b>. El storyboard vive dentro de la escena <code>.low</code>, junto con la animación.</p>

<h2><span class="n">02</span>Paneles</h2>
<ul>
<li><b>+ Panel</b> agrega un plano al final; <b>+ Antes</b>, antes del elegido. <b>Duplicar</b> y <b>Quitar</b> hacen lo que dicen, y las flechas cambian el orden.</li>
<li><b>Capturar dibujo</b> pone en el panel lo que está dibujado en el lienzo. Así dibujás el storyboard con las mismas herramientas del 2D.</li>
<li>El contador de arriba suma paneles, cuadros y segundos.</li>
</ul>

<h2><span class="n">03</span>Generador de toma</h2>
<p>Abajo, cada panel tiene su ficha: <b>Nombre</b>, <b>Plano</b> (general, medio, primer plano…), <b>Ángulo</b>, <b>Lente</b> en milímetros, <b>Dura</b> en cuadros, <b>Acción</b>, <b>Diálogo</b> y <b>Notas</b>. LOW calcula a qué distancia y altura está la cámara para ese plano y esa lente.</p>

<h2><span class="n">04</span>Animática</h2>
<p><b>▶ Animática</b> reproduce los paneles con su duración, como una película. <b>Crear animatic</b> la arma en la línea de tiempo. <b>Escenario 3D</b> lleva el plano al estudio 3D para resolver el fondo.</p>

<h2><span class="n">05</span>Traer y llevar</h2>
<ul>
<li><b>Páginas PDF</b> exporta el storyboard en hojas de seis recuadros, para imprimir o mandar.</li>
<li><b>Importar Storyboarder</b> abre archivos <code>.storyboarder</code>.</li>
<li><b>Desde un guion…</b> arma el storyboard a partir de un guion. Está explicado en <a href="tutorial-guiones.html#al-storyboard">Guiones</a>.</li>
</ul>

<h2><span class="n">06</span>La planilla de producción</h2>
<p><b>Ventana → Planilla de producción…</b> es la guía de trabajo del corto: preproducción, producción y postproducción, con pasos para tildar (idea y sinopsis, guion, guion técnico, diseño de personajes, storyboard, animática…), notas y quién hace cada uno. Varios pasos tienen un botón <b>Ir</b> que abre la herramienta de LOW que corresponde.</p>
{fig("planilla", "La planilla de producción de LOW con las etapas de un corto", "La planilla de producción, con la guía de un corto.")}''', imagen="img/storyboard.png")

# ─────────────────────────────── GUIONES ───────────────────────────────
paginas["tutorial-guiones.html"] = tutorial("tutorial-guiones.html", "Guiones y «Del guion al storyboard»",
  "Escribí un guion con formato de cine y convertilo en guion técnico y storyboard.",
  f'''<h2><span class="n">01</span>El editor de guiones</h2>
<p>Se abre desde <b>Ventana → Editor de guion…</b> o desde el paso Guion de la planilla de producción. Escribe con el formato de la industria: Courier 12, márgenes de cine, papel Carta o A4, una página por minuto de pantalla.</p>
{fig("editor-guion", "El editor de guiones de LOW con el guion «La pelota roja»")}

<h3>Escribir con el teclado</h3>
<div class="tabla"><table>
<tr><th>Tecla</th><th>Qué hace</th></tr>
<tr><td><kbd>Enter</kbd></td><td>Pasa al elemento que sigue: después de un personaje viene el diálogo, después del diálogo la acción…</td></tr>
<tr><td><kbd>Tab</kbd></td><td>Cambia el tipo del elemento, o abre un paréntesis dentro de un diálogo.</td></tr>
<tr><td><kbd>Shift</kbd>+<kbd>Enter</kbd></td><td>Otro renglón en el mismo párrafo.</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>1</kbd>…<kbd>8</kbd></td><td>Elige el tipo: encabezado de escena, acción, personaje, paréntesis, diálogo, transición, toma o general.</td></tr>
</table></div>
<p>LOW autocompleta los personajes ya usados, las extensiones como (V.O.) u (O.S.), INT. y EXT., los lugares, DÍA y NOCHE, y las transiciones.</p>

<h3>Páginas y escenas</h3>
<ul>
<li>Mientras escribís se ve dónde empieza cada página. La vista <b>Páginas</b> muestra las hojas como van a salir, con (MORE) y (CONT'D), y con los números de escena si los pedís.</li>
<li>El <b>navegador de escenas</b>, a la izquierda, dice en qué página empieza cada escena y cuánto dura, en octavos de página. Un clic te lleva a la escena; arrastrando o con <kbd>↑</kbd> <kbd>↓</kbd> las reordenás.</li>
</ul>
{fig("editor-guion-paginas", "La vista Páginas del editor de guiones de LOW")}

<h3>Archivos</h3>
<p>Abre y guarda <b>Fountain</b> (<code>.fountain</code>, texto plano que entiende cualquier editor) y <b>Final Draft</b> (<code>.fdx</code>). <b>Exportar PDF</b> lo saca con portada. El borrador se guarda solo mientras escribís, así que cerrar la ventana no pierde nada.</p>

<h2 id="al-storyboard"><span class="n">02</span>Del guion al storyboard</h2>
<p>Desde el editor, el botón <b>Al storyboard</b>. También se llega desde <b>Ventana → Del guion al storyboard…</b>, desde <b>Desde un guion…</b> en el storyboard o desde el paso «Guion técnico» de la planilla. En esas entradas podés subir un guion en texto, Markdown, Fountain, Word, OpenDocument o PDF, o pegarlo.</p>
<ol class="pasos">
<li>LOW arma el <b>guion técnico</b>: una tabla con un renglón por plano, con tipo de plano, ángulo, movimiento, acción, diálogo, sonido, duración, transición y notas. Todo se puede editar.</li>
<li>Con un proveedor de IA configurado, la IA propone los planos. Sin IA, LOW arma un desglose básico y avisa que es un borrador para revisar.</li>
<li><b>Crear storyboard</b> agrega un panel por plano, sin dibujo, con su toma, su descripción y su duración. Un solo <kbd>Ctrl</kbd>+<kbd>Z</kbd> los saca.</li>
</ol>
{fig("guion-tecnico", "El guion técnico que arma LOW a partir de un guion", "El guion técnico de «La pelota roja»: dos escenas, diez planos. Este es el desglose sin IA.")}
<p>Salidas: el guion técnico en <b>PDF</b> (A4 apaisado) y en <b>CSV</b> para una planilla de cálculo, y las <b>páginas de storyboard</b> en PDF, con seis recuadros por hoja.</p>''', imagen="img/editor-guion.png")

# ─────────────────────────────── DOCUMENTOS ───────────────────────────────
paginas["tutorial-documentos.html"] = tutorial("tutorial-documentos.html", "Editor de documentos",
  "Abrí, editá y guardá documentos de Word con su formato, sin tener Office instalado.",
  f'''{fig("editor-documentos", "El editor de documentos de LOW con un plan de producción abierto", "Títulos, tabla y listas en una hoja A4, con la barra de formato arriba.")}
<h2><span class="n">01</span>Abrir un documento</h2>
<p>Desde <b>Ventana → Editor de documentos…</b>, o con <b>Archivo → Abrir documento…</b> (<kbd>Ctrl</kbd>+<kbd>O</kbd>) eligiendo un Word.</p>
<div class="tabla"><table>
<tr><th>Formato</th><th>Abre</th><th>Guarda</th></tr>
<tr><td>Word <code>.docx</code>, OpenDocument <code>.odt</code>, <code>.rtf</code>, <code>.html</code></td><td>Con su formato</td><td>Sí</td></tr>
<tr><td>Markdown <code>.md</code> y texto <code>.txt</code></td><td>Sí</td><td>Sí, con el formato que admite cada uno</td></tr>
<tr><td>Word 97-2003 <code>.doc</code></td><td>Sólo el texto</td><td>Como <code>.docx</code></td></tr>
<tr><td>Planillas <code>.xlsx</code>, <code>.xls</code>, <code>.ods</code>, <code>.csv</code></td><td>Como tabla, desde el botón <b>Abrir…</b> del editor</td><td>Como <code>.docx</code></td></tr>
</table></div>

<h2><span class="n">02</span>Escribir y dar formato</h2>
<ul>
<li><b>Texto:</b> fuente, tamaño, negrita, cursiva, subrayado, tachado, color, resaltado, y estilos de título, cita y código.</li>
<li><b>Párrafos:</b> alineación, sangría, interlineado y listas con viñetas o numeradas.</li>
<li><b>Tablas:</b> con el cursor en una celda aparecen los botones para agregar y quitar filas y columnas.</li>
<li><b>Imágenes:</b> se insertan, se pegan o se arrastran a la hoja. Un clic en la imagen deja cambiarle el ancho.</li>
<li><b>Hoja:</b> papel, orientación y márgenes. Las líneas que cruzan la hoja marcan, aproximado, dónde corta cada página.</li>
</ul>
<div class="tabla"><table>
<tr><th>Tecla</th><th>Qué hace</th></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>B</kbd> · <kbd>I</kbd> · <kbd>U</kbd></td><td>Negrita, cursiva, subrayado.</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>L</kbd> · <kbd>E</kbd> · <kbd>R</kbd> · <kbd>J</kbd></td><td>Izquierda, centro, derecha, justificado.</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>F</kbd> · <kbd>H</kbd></td><td>Buscar, y buscar y reemplazar.</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>K</kbd></td><td>Vínculo.</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>Enter</kbd></td><td>Salto de página.</td></tr>
</table></div>

<h2><span class="n">03</span>Guardar, PDF e imprimir</h2>
<p><kbd>Ctrl</kbd>+<kbd>S</kbd> guarda en el mismo archivo y <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> como uno nuevo. <b>Exportar PDF</b> lo saca con texto real, que se puede buscar y copiar. <b>Imprimir</b> usa el mismo panel que el <a href="tutorial-pdf.html">editor de PDF</a>.</p>
<div class="nota ojo"><p>LOW todavía no guarda encabezados y pies de página, notas al pie, comentarios, control de cambios ni cuadros de texto. Si el Word los tiene, guardalo con otro nombre: antes de pisar el original, LOW pregunta.</p></div>

<h2><span class="n">04</span>Si es un guion</h2>
<p>El <a href="tutorial-guiones.html">editor de guiones</a> también abre Word y Excel, y pregunta qué hacer: convertirlo a formato de cine, traer el texto tal cual o, abrirlo en el editor de documentos o en el <a href="tutorial-planillas.html">de planillas</a>.</p>''', imagen="img/editor-documentos.png")

# ─────────────────────────────── PLANILLAS ───────────────────────────────
paginas["tutorial-planillas.html"] = tutorial("tutorial-planillas.html", "Editor de planillas",
  "Abrí, editá y guardá planillas de Excel, con fórmulas en castellano, sin tener Office instalado.",
  f'''{fig("editor-planillas", "El editor de planillas de LOW con un presupuesto abierto", "Un presupuesto con sus fórmulas: la barra de fórmulas arriba y las hojas abajo.")}
<h2><span class="n">01</span>Abrir una planilla</h2>
<p>Desde <b>Ventana → Editor de planillas…</b>, o con <b>Archivo → Abrir documento…</b> (<kbd>Ctrl</kbd>+<kbd>O</kbd>) eligiendo un Excel.</p>
<div class="tabla"><table>
<tr><th>Formato</th><th>Abre</th><th>Guarda</th></tr>
<tr><td>Excel <code>.xlsx</code> y <code>.xlsm</code></td><td>Con sus fórmulas y su formato</td><td>Sí</td></tr>
<tr><td><code>.csv</code></td><td>Sí</td><td>Sí, la hoja que se ve, sin formato</td></tr>
<tr><td>OpenDocument <code>.ods</code></td><td>Sí</td><td>Como <code>.xlsx</code></td></tr>
<tr><td>Excel 97-2003 <code>.xls</code></td><td>Sólo los valores, sin fórmulas ni colores</td><td>Como <code>.xlsx</code></td></tr>
</table></div>

<h2><span class="n">02</span>Fórmulas</h2>
<ul>
<li>Empezá con <code>=</code> y escribí la función en castellano: <code>=SUMA(D4:D8)</code>, <code>=SI(B4&gt;10;"largo";"corto")</code>, <code>=BUSCARV(…)</code>. Hay 159, y mientras escribís LOW las sugiere.</li>
<li>Las celdas se señalan con un clic o con las flechas, también en otra hoja. <kbd>F4</kbd> fija la referencia (<code>$B$2</code>).</li>
<li><b>Σ</b> suma lo que hay arriba. Arrastrando el cuadradito de la esquina, la fórmula se copia a las celdas de al lado.</li>
</ul>

<h2><span class="n">03</span>Ordenar los datos</h2>
<ul>
<li><b>Formato:</b> pesos, porcentajes, fechas, decimales, colores, bordes y celdas unidas.</li>
<li><b>Ordenar</b> hasta por tres columnas, y <b>Filtro</b> para ver sólo algunas filas.</li>
<li><b>Inmovilizar</b> deja quietos los encabezados al bajar. <b>Filas</b> y <b>Columnas</b> insertan y quitan, y las fórmulas se acomodan solas.</li>
<li><kbd>Ctrl</kbd>+<kbd>H</kbd> busca y reemplaza; <kbd>Ctrl</kbd>+<kbd>Z</kbd> deshace.</li>
</ul>

<h2><span class="n">04</span>Guardar, PDF e imprimir</h2>
<p><kbd>Ctrl</kbd>+<kbd>S</kbd> guarda en el mismo archivo. LOW no rehace el Excel: cambia las celdas y deja como estaban los gráficos, los comentarios, las tablas y las macros. Si otro programa cambió el archivo mientras tanto, avisa antes de pisarlo. <b>Exportar PDF</b> e <b>Imprimir</b> ajustan la hoja al ancho del papel.</p>
<div class="nota ojo"><p>LOW no crea gráficos, tablas dinámicas, macros ni reglas de formato condicional. Los gráficos que trae el archivo no se ven, pero se conservan al guardar.</p></div>''', imagen="img/editor-planillas.png")

# ─────────────────────────────── PDF ───────────────────────────────
paginas["tutorial-pdf.html"] = tutorial("tutorial-pdf.html", "Editor de PDF e impresión",
  "Leé y anotá PDFs, editá sus objetos como en un programa de diseño, organizá páginas e imprimí.",
  f'''{fig("editor-pdf", "El editor de PDF de LOW con un plan de rodaje de tres páginas")}
<h2><span class="n">01</span>Abrir un PDF</h2>
<ul>
<li><b>Archivo → Abrir PDF (leer, anotar, editar)…</b>, o <b>Abrir documento…</b> (<kbd>Ctrl</kbd>+<kbd>O</kbd>) eligiendo un PDF.</li>
<li>Clic en un <code>.pdf</code> del árbol del proyecto, o soltarlo sobre la pantalla PDF.</li>
<li>En Windows, <b>Abrir con → LOW</b>. Si elegís varios PDF a la vez, todos se abren en la misma ventana, cada uno en su pestaña.</li>
</ul>

<h2><span class="n">02</span>Leer</h2>
<p>Miniaturas, zoom (<kbd>Ctrl</kbd>+rueda, <b>Ancho</b>, <b>Página</b>), la Mano (<kbd>H</kbd>), seleccionar y copiar texto, y buscar con <kbd>Ctrl</kbd>+<kbd>F</kbd> sin importar acentos ni mayúsculas. Si el PDF tiene contraseña, LOW la pide.</p>

<h2><span class="n">03</span>Anotar</h2>
<p>Resaltar, subrayar y tachar (seleccionás el texto y al soltar queda), nota, cuadro de texto, lápiz, rectángulo, elipse y flecha. Son anotaciones de verdad del PDF: se ven igual en Acrobat, Chrome o Edge, y se siguen editando allá.</p>

<h2><span class="n">04</span>Editar</h2>
<ul>
<li><b>Selección</b> (<kbd>V</kbd>) toma cualquier objeto de la página: un renglón de texto, un trazo, una imagen. Lo movés, lo escalás, lo girás, le cambiás el relleno y el trazo, o lo borrás con <kbd>Supr</kbd>.</li>
<li><b>Doble clic en un texto</b> lo reescribe ahí mismo. Si sólo lo movés o le cambiás el color, conserva su fuente.</li>
<li><b>Selección directa</b> (<kbd>A</kbd>) edita los nodos y las curvas de los trazos.</li>
<li><b>Texto</b> (<kbd>T</kbd>), <b>Rectángulo</b> (<kbd>M</kbd>), <b>Elipse</b> (<kbd>L</kbd>), <b>Línea</b> e <b>Imagen</b> agregan objetos nuevos.</li>
</ul>
<p>Lo que editás toca sólo ese objeto: el resto de la página queda exactamente como estaba.</p>

<h2><span class="n">05</span>Páginas y formularios</h2>
<p>Rotar, duplicar, borrar, insertar en blanco, <b>Unir…</b> otro PDF, ordenar arrastrando las miniaturas y <b>Extraer…</b> páginas a un PDF nuevo (con <kbd>Ctrl</kbd> o <kbd>Shift</kbd> elegís varias). Los formularios se llenan con la herramienta <kbd>F</kbd>.</p>
<p>Todo se deshace con <kbd>Ctrl</kbd>+<kbd>Z</kbd>. <kbd>Ctrl</kbd>+<kbd>S</kbd> guarda encima del PDF que abriste y <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> guarda como uno nuevo.</p>

<h2><span class="n">06</span>Imprimir</h2>
<p><b>Imprimir…</b> o <kbd>Ctrl</kbd>+<kbd>P</kbd> abre el panel de LOW, que trae lo que usaste la última vez:</p>
{fig("imprimir", "El panel Imprimir del editor de PDF de LOW", "El panel de imprimir. Con Enter imprime directo.")}
<ul>
<li><b>Impresora.</b> La primera vez aparece la predeterminada de Windows. El primer destino de la lista es <b>Guardar como PDF</b>, que no necesita ninguna impresora instalada.</li>
<li><b>Papel:</b> como el PDF (un plano A3 sale en A3), A4, A3, A2, Carta u Oficio. Si el papel es más chico, la hoja entra entera.</li>
<li><b>Orientación</b>, <b>copias</b>, <b>color o blanco y negro</b> y <b>doble faz</b>.</li>
<li><b>Páginas:</b> todas, la actual o un rango, como <code>1-3, 5</code>.</li>
</ul>
<p>Las opciones propias de cada impresora (bandeja, grapado, impresión retenida con PIN) se configuran en <b>Preferencias de la impresora…</b>, y Windows las guarda para esa impresora. Para un trabajo fuera de lo común sigue estando <b>Diálogo de Windows…</b>.</p>
<div class="nota"><p>Guardar como PDF sirve, por ejemplo, para pasar un plano A3 a A4 o sacar algunas hojas y mandarlas por correo.</p></div>''', imagen="img/editor-pdf.png")

# ─────────────────────────────── IA ───────────────────────────────
paginas["tutorial-ia.html"] = tutorial("tutorial-ia.html", "IA en el editor de código",
  "Configurá un proveedor de IA y pedile cambios al código, explicaciones y arreglos, siempre revisando antes de aceptar.",
  f'''<p>LOW tiene un entorno de programación con editor, terminal y un agente. La IA es opcional: todo LOW funciona sin ella.</p>
<h2><span class="n">01</span>Llegar al editor de código</h2>
<p>Desde el 2D, el botón <b>IA</b> de la barra de arriba. Desde la portada, <b>o ir a IA y redes</b>. Para volver al 2D, el ícono de la pluma en la barra de la izquierda.</p>

<h2><span class="n">02</span>Configurar un proveedor</h2>
<ol class="pasos">
<li>Tocá el engranaje <b>Configuración de APIs</b>, arriba.</li>
<li>En la tarjeta del proveedor que quieras, pegá tu <b>API key</b>. LOW trabaja con Gemini, Anthropic (Claude), OpenAI, Mistral, Groq, DeepSeek, OpenRouter y muchos más.</li>
<li>Tocá <b>Comprobar catálogo</b> para ver los modelos disponibles.</li>
<li>Para un modelo que corre en tu computadora (Ollama, LM Studio), usá <b>+ Endpoint LLM compatible con OpenAI</b>. Con Ollama, la dirección es <code>http://localhost:11434/v1</code> y no hace falta clave.</li>
</ol>
<p>Arriba a la izquierda elegís el proveedor y el modelo que se usan. Con Gemini, el modelo de fábrica es <b>gemini-4-neon</b>: casi tan capaz como Gemini 4 Carbon, unas tres veces más rápido y más barato.</p>
<div class="nota"><p>Las claves quedan en tu computadora, en <code>%APPDATA%\\LOW\\config.json</code>. LOW no tiene servidores propios: habla directo con el proveedor que elegiste.</p></div>

<h2><span class="n">03</span>Pedirle un cambio: <kbd>Ctrl</kbd>+<kbd>I</kbd></h2>
<ol class="pasos">
<li>Seleccioná el código que querés cambiar (sin selección, vale la línea del cursor) y apretá <kbd>Ctrl</kbd>+<kbd>I</kbd>, o clic derecho → <b>Editar con IA…</b>.</li>
<li>Escribí el pedido: «agregá manejo de errores», «pasalo a async», «renombrá x por total».</li>
<li>La propuesta aparece como <b>diff</b>: en rojo lo que sale, en verde lo que entra. El panel dice qué modelo respondió, cuánto tardó y cuánto costó.</li>
<li><kbd>Ctrl</kbd>+<kbd>Enter</kbd> acepta y <kbd>Esc</kbd> descarta. Un cambio aceptado se deshace entero con un solo <kbd>Ctrl</kbd>+<kbd>Z</kbd>.</li>
</ol>
{fig("editor-codigo-ia", "Un cambio propuesto por la IA en el editor de código de LOW, mostrado como diff", "Un pedido con Ctrl+I y su diff. Captura en modo prueba: la respuesta es de ejemplo.")}
<p>Si mientras la IA pensaba cambiaste ese código, LOW no lo pisa: te avisa y podés pedirlo de nuevo.</p>

<h2><span class="n">04</span>Explicar y arreglar</h2>
<ul>
<li>Clic derecho → <b>Explicar la selección</b> (o el archivo entero): qué hace ese código, en el mismo panel.</li>
<li>Cuando <b>Ejecutar</b> termina con un error, la terminal ofrece <b>✦ Arreglar con IA</b>. La IA recibe el archivo y el error, devuelve el arreglo como diff y explica la causa. También está en el clic derecho: <b>Arreglar el último error con IA</b>.</li>
</ul>

<h2><span class="n">05</span>La IA en el resto de LOW</h2>
<ul>
<li>En el 2D, la barra de abajo («Pedile un cambio a LOW…») acepta pedidos en castellano.</li>
<li><a href="tutorial-guiones.html#al-storyboard">Del guion al storyboard</a> usa la IA configurada para proponer los planos.</li>
<li>Y un agente externo puede manejar LOW por <a href="tutorial-mcp.html">MCP</a>.</li>
</ul>''', imagen="img/editor-codigo-ia.png")

# ─────────────────────────────── MCP ───────────────────────────────
paginas["tutorial-mcp.html"] = tutorial("tutorial-mcp.html", "LOW por MCP",
  "Conectá Claude Code, Claude Desktop u otro agente para que maneje el documento abierto en LOW mientras lo mirás.",
  f'''<p>LOW es un servidor <b>MCP</b> (Model Context Protocol). Un agente de IA externo puede manejar el documento abierto mientras lo mirás: «armá el storyboard con estas seis escenas», «dibujá una pelota que rebote en los cuadros 1 a 12», «tildá el guion en la planilla».</p>

<h2><span class="n">01</span>Activarlo</h2>
<ol class="pasos">
<li><b>Archivo → Conectar agentes de IA (MCP)…</b> y tocá <b>Activar</b>.</li>
<li>El panel muestra lo que hay que copiar para cada cliente, con una clave que genera LOW.</li>
<li>Pegalo en tu agente y pedile algo.</li>
</ol>
{fig("mcp", "El panel Conectar agentes de IA (MCP) de LOW, activo, con los comandos para Claude Code y Claude Desktop", "El panel activo. La dirección, el puerto y la clave cambian en cada computadora: copialos de tu panel.")}

<h3>Claude Code</h3>
<p>Tocá <b>Copiar el de Claude Code</b> y pegá el comando en la terminal. Tiene esta forma:</p>
<pre><code>claude mcp add --transport http low http://127.0.0.1:&lt;puerto&gt;/mcp --header "Authorization: Bearer &lt;clave&gt;"</code></pre>

<h3>Claude Desktop y otros clientes</h3>
<p>Tocá <b>Copiar el de Desktop</b> y pegá el bloque en <code>claude_desktop_config.json</code>. Ese bloque lanza <code>LOW.exe --mcp-stdio</code>.</p>

<h2><span class="n">02</span>Qué puede hacer el agente</h2>
<div class="tabla"><table>
<tr><th>Herramienta</th><th>Qué hace</th></tr>
<tr><td><code>estado_documento</code></td><td>Tamaño, fps, cuadros, capas con sus celdas, storyboard y planilla.</td></tr>
<tr><td><code>ver_cuadro</code></td><td>Una imagen del cuadro, para que el agente mire lo que dibujó.</td></tr>
<tr><td><code>ir_a_cuadro</code></td><td>Mueve el cabezal y elige la capa.</td></tr>
<tr><td><code>nueva_capa</code></td><td>Agrega una capa vector o bitmap.</td></tr>
<tr><td><code>dibujar</code></td><td>Dibuja con formas SVG en la línea o el color de un cuadro.</td></tr>
<tr><td><code>exponer</code></td><td>Escribe en la X-sheet: sostiene o repite un dibujo en un tramo.</td></tr>
<tr><td><code>configurar_escena</code></td><td>Tamaño, fps y largo.</td></tr>
<tr><td><code>storyboard_agregar</code></td><td>Agrega paneles con acción, diálogo, notas y duración.</td></tr>
<tr><td><code>planilla</code></td><td>Lee la planilla de producción y marca pasos.</td></tr>
<tr><td><code>deshacer</code></td><td>Deshace o rehace, como <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd>.</td></tr>
</table></div>
<div class="nota"><p>La escena de la pelota de las capturas de este sitio se armó así, con estas mismas herramientas: el paisaje y los 16 cuadros de la pelota son formas que dibujó LOW.</p></div>

<h2><span class="n">03</span>Seguridad</h2>
<ul>
<li><b>Está apagado de fábrica.</b> Al activarlo, LOW escucha sólo en tu computadora (127.0.0.1) y pide la clave. <b>Cambiar la clave</b> invalida la anterior; <b>Desactivar</b> lo apaga.</li>
<li>Un pedido que viene de una página web abierta en el navegador se rechaza, aunque tenga la clave.</li>
<li>El agente maneja <b>sólo el documento</b>: no puede leer ni escribir archivos, ejecutar comandos ni usar la red.</li>
<li>Lo que dibuja pasa por un filtro: sólo formas y estilos. No pasan scripts, enlaces ni imágenes.</li>
<li><b>Cada acción del agente es un paso de <kbd>Ctrl</kbd>+<kbd>Z</kbd></b>, con «Agente:» en el nombre. El panel muestra lo último que hizo y la barra de estado dice qué está haciendo.</li>
<li>En modo seguro, LOW no acepta agentes.</li>
</ul>''', imagen="img/mcp.png")

# ═══════════════════════════════ PREGUNTAS (se completan abajo) ═══════════════════════════════
PREG = [
 ("¿LOW es gratis?", "<p>Sí. LOW es software libre con licencia MIT: se usa gratis, para lo que quieras, también para trabajos comerciales. No pide cuenta ni suscripción. El código está en <a href=\"https://github.com/M4ur0-Gatt1/low-3.0\">GitHub</a>.</p>"),
 ("¿Está en español?", "<p>Sí, es su idioma de origen. En <b>Edición → Preferencias y atajos…</b> se puede pasar al inglés o al portugués.</p>"),
 ("¿En qué sistemas funciona?", "<p>Windows 10 y 11 es la plataforma principal. Cada versión también publica una compilación para macOS (<code>LOW-macos.zip</code>) y otra para Linux (<code>LOW-linux</code>). Ver <a href=\"primeros-pasos.html#instalar\">Instalar</a>.</p>"),
 ("¿Necesito permisos de administrador para instalarlo?", "<p>No. El instalador de Windows instala LOW para tu usuario, en <code>%LOCALAPPDATA%\\Programs\\LOW</code>. Si no querés instalar nada, usá <code>LOW.exe</code>, la versión portable.</p>"),
 ("Windows dice «Windows protegió su PC». ¿Es seguro?", "<p>Es el aviso de SmartScreen para programas que todavía descargó poca gente. Tocá <b>Más información</b> y después <b>Ejecutar de todas formas</b>. Descargá LOW siempre desde la <a href=\"https://github.com/M4ur0-Gatt1/low-3.0/releases/latest\">página de releases de GitHub</a>.</p>"),
 ("¿Tengo que usar inteligencia artificial?", "<p>No. Todas las herramientas de dibujo, animación, rigging, 3D, storyboard, guiones y PDF funcionan sin IA. La IA es una opción: la activás vos poniendo la clave de un proveedor, o conectando un agente por MCP.</p>"),
 ("¿La IA cuesta plata?", "<p>LOW no cobra nada. Si usás un proveedor como Gemini, Anthropic u OpenAI, pagás lo que ese proveedor cobre por su API (muchos tienen un nivel gratuito). El panel de la IA dice cuánto costó cada pedido. Con un modelo local, como Ollama, no se paga nada.</p>"),
 ("¿Mis dibujos o mis claves van a algún servidor?", "<p>No a uno de LOW: LOW no tiene servidores propios. Tus archivos quedan en tu computadora. Las claves de API se guardan en <code>%APPDATA%\\LOW\\config.json</code>. Cuando usás la IA, el pedido va directo al proveedor que elegiste.</p>"),
 ("¿Qué formatos abre y exporta?", "<p>Escenas <code>.low</code> y proyectos 3D <code>.low3d</code>. Abre imágenes (PNG, JPG, WebP, GIF, BMP, AVIF, TIFF, ICO y TGA) y PDF. Importa PSD y ORA por capas, personajes en SVG, AI o PDF, pinceles de otros programas, audio WAV y MP3, storyboards de Storyboarder y guiones en Fountain, FDX, Word, OpenDocument, PDF o texto. Exporta MP4, GIF, secuencia PNG, spritesheet, XML para Premiere, guiones en Fountain, FDX y PDF, y storyboards en PDF.</p>"),
 ("¿Puedo abrir archivos de Word sin tener Office?", "<p>Sí: el <a href=\"tutorial-documentos.html\">editor de documentos</a> abre, edita y guarda <code>.docx</code> con su formato, y no necesita Office ni ningún otro programa. Todavía no guarda encabezados y pies de página, notas al pie, comentarios, control de cambios ni cuadros de texto.</p>"),
 ("¿Y planillas de Excel?", "<p>También: el <a href=\"tutorial-planillas.html\">editor de planillas</a> abre, edita y guarda <code>.xlsx</code>, con fórmulas en castellano y sin Office. No crea gráficos, tablas dinámicas ni macros, pero conserva los que trae el archivo.</p>"),
 ("¿Puedo abrir mis archivos de Photoshop o Krita?", "<p>Sí: <b>Archivo → Importar capas (PSD, ORA)…</b> los trae con sus capas separadas. Los pinceles de Photoshop (ABR), Procreate, Krita, GIMP y MyPaint también se importan.</p>"),
 ("LOW se cerró de golpe. ¿Perdí el trabajo?", "<p>Probablemente no. LOW guarda una copia de rescate mientras trabajás, y al volver a abrirlo ofrece recuperar lo que quedó sin guardar. Si la interfaz quedó rara, <b>Ayuda → Reiniciar interfaz en modo seguro…</b> arranca con todo de fábrica.</p>"),
 ("Perdí la configuración y las claves de API", "<p>Desde la versión 3.65.1, si el archivo de configuración se rompe, LOW lo aparta y recupera la copia <code>config.json.bak</code>, con las claves. Si la configuración se había roto en una versión anterior, no hay copia: LOW arranca de fábrica y hay que volver a cargar las claves.</p>"),
 ("¿Puedo grabar un timelapse de mi dibujo?", "<p>Sí: <b>Archivo → Timelapse (grabar el proceso)…</b> graba el lienzo mientras dibujás y exporta un MP4 de 15, 30 o 60 segundos, o completo, también en vertical. Está explicado en <a href=\"tutorial-dibujo.html#timelapse\">Dibujo y capas</a>.</p>"),
 ("¿Cómo actualizo LOW?", "<p>Descargá el instalador nuevo de la <a href=\"https://github.com/M4ur0-Gatt1/low-3.0/releases/latest\">página del último release</a> y ejecutalo encima: tus archivos y tu configuración se conservan. Lo nuevo de cada versión está en <a href=\"novedades.html\">Novedades</a>.</p>"),
 ("Encontré un error o tengo una idea. ¿Dónde lo cuento?", "<p>En la página <a href=\"contanos.html\">Contanos</a>: llenás un formulario corto y se abre tu correo con todo listo para mandar, sin crear ninguna cuenta. También en <b>Ayuda → Informe de fallo…</b> adentro de LOW, o en los <a href=\"https://github.com/M4ur0-Gatt1/low-3.0/issues\">issues de GitHub</a> si usás GitHub. Si podés, contá qué hiciste, qué esperabas y qué pasó.</p>"),
 ("¿Por qué se llama LOW?", "<p>Por el disco que David Bowie publicó en 1977, grabado entre Francia y Berlín: un lado de canciones, otro de paisajes instrumentales. Bowie era músico, actor, mimo y pintor a la vez, y LOW sale de esa idea: no elegir un solo oficio. Es una obra de Mauro Gatti y Tropa Circa.</p>"),
]
# ═══════════════════════════════ VERSIONES DESTACADAS ═══════════════════════════════
V = [
 ("3.74.0", "Timelapse, pantalla dividida y lápiz inclinado", "tutorial-dibujo.html#timelapse", """<ul>
<li><b><a href="tutorial-dibujo.html#timelapse">Timelapse</a></b> (Archivo): graba cómo se va haciendo el dibujo y lo exporta en un MP4 de 15, 30 o 60 segundos, o completo.</li>
<li><b><a href="tutorial-dibujo.html#pantalla-dividida">Pantalla dividida</a></b> (Vista): una imagen al lado de la hoja, para copiarla a ojo sin calcarla.</li>
<li><b><a href="tutorial-dibujo.html#inclinacion">El lápiz acostado sombrea</a></b>, si tu tableta informa la inclinación. Trae lápices, carbonilla, plumilla y marcador que responden a cómo lo tenés.</li>
<li><b><a href="tutorial-dibujo.html#textura-papel">Textura de papel</a></b> (Archivo): papel de dibujo, acuarela, lienzo y otros, o una imagen tuya, detrás del dibujo.</li>
<li><b><a href="tutorial-animacion.html#peso">Revisar el peso</a></b> (Animación): LOW te pregunta dónde tu dibujo flota o frena en el aire, sin tocarlo.</li></ul>"""),
 ("3.73.1", "Círculos con Shift y el color de los lápices", "tutorial-dibujo.html#forma-rapida", """<ul>
<li><b>Círculo a mano:</b> dibujás la vuelta y levantás el lápiz con <kbd>Shift</kbd> apretado. Ya no hace falta cerrarla justo: antes, una vuelta apenas abierta terminaba hecha una recta.</li>
<li><b>Lápiz azul y lápiz rojo:</b> el trazo conserva su color al soltar. También quedaron arreglados el cuentagotas, las muestras y el intercambio de colores.</li></ul>"""),
 ("3.73.0", "Animar a mano y abrir imágenes", "tutorial-animacion.html#a-mano", """<ul>
<li><b>Hojear</b> (mantener <kbd>1</kbd>): pasa por el dibujo anterior, el actual y el siguiente, y al soltar vuelve a tu cuadro.</li>
<li><b>Calzar los dibujos vecinos</b> (Alt+S): encima el anterior y el siguiente para dibujar el intercalado. Sólo mueve el papel cebolla.</li>
<li><b>Repetir los cuadros elegidos</b> (Shift+Enter), sin tocar In ni Out. Y el dibujo nuevo respeta el ritmo: si venís a doses, dura dos cuadros.</li>
<li><b>El lápiz sólo dibuja:</b> con el Pincel, apretar la punta ya no abre opciones. Quedan en Shift+B y en el botón lateral.</li>
<li><b>LOW <a href="tutorial-dibujo.html#imagenes">abre imágenes</a>:</b> PNG, JPG, WebP, GIF, BMP, AVIF, TIFF, ICO y TGA, desde Abrir documento o con «Abrir con → LOW».</li>
<li><b>Arreglos:</b> cambiar de cuadro enseguida ya no pierde el trazo, y guardar mientras cambiás de pestaña ya no anota el archivo en el documento equivocado.</li></ul>"""),
 ("3.72.1", "Abrir varios PDF", "tutorial-pdf.html", """<p>Al sumar un PDF con «Abrir con → LOW», la ventana pasa al frente y cada PDF queda en su pestaña. Si uno no se puede abrir, LOW dice por qué.</p>"""),
 ("3.72.0", "Word y Excel sin Office", "tutorial-planillas.html", """<ul>
<li><b>Editor de planillas</b> (Ventana → Editor de planillas…): abre, edita y guarda Excel, con 159 funciones en castellano, varias hojas, formato, ordenar, filtrar e inmovilizar. Conserva los gráficos, comentarios y macros del archivo, imprime y exporta PDF.</li>
<li><b>Editor de documentos</b> (Ventana → <a href="tutorial-documentos.html">Editor de documentos</a>…): abre, edita y guarda Word con su formato. También OpenDocument, RTF, HTML, Markdown y texto, y exporta PDF.</li>
<li><b>El editor de guiones abre Word y Excel</b>, y pregunta antes de convertirlos a formato de cine.</li></ul>"""),
 ("3.71.0", "Editor de guiones, del guion al storyboard y más estabilidad", "tutorial-guiones.html", """<ul>
<li><b>Editor de guiones</b> con formato de cine (Ventana → Editor de guion…): Enter pasa al elemento que sigue, Tab cambia el tipo, autocompleta personajes y lugares, muestra las páginas en vivo y tiene un navegador de escenas. Abre y guarda Fountain y Final Draft, y exporta PDF con portada.</li>
<li><b>Del guion al storyboard:</b> subís o pegás un guion y LOW arma el guion técnico con la IA (o un desglose básico sin IA). Después crea un panel de storyboard por plano. Exporta el guion técnico en PDF y CSV y el storyboard en PDF.</li>
<li><b>Estabilidad:</b> el código de la interfaz, partido por áreas para arreglar sin romper otra cosa; abrir escenas pesadas es más liviano.</li></ul>"""),
 ("3.70.0", "Rebote que aplasta al tocar el piso", "tutorial-animacion.html#recorrido", """<p>«Seguir un recorrido» (Alt+R) suma el movimiento <b>rebote</b>: LOW encuentra los botes del trazo, aplasta la pelota en cada uno sin hundirla y conservando el volumen, y la estira en los cuadros de alrededor. Sin marcas, reparte los cuadros como un tiro de verdad.</p>"""),
 ("3.69.0", "Movimiento pendular en «Seguir un recorrido»", "tutorial-animacion.html#recorrido", """<p>Nuevo movimiento <b>ida y vuelta (péndulo)</b>: el objeto va y viene entre las puntas del recorrido. Se eligen los vaivenes, que se vaya apagando y que gire siguiendo el arco, como algo colgado de un clavo.</p>"""),
 ("3.68.2", "Imprimir en PDF, e imprimir ya no traba LOW", "tutorial-pdf.html", """<p>El panel de imprimir suma el destino <b>Guardar como PDF</b>, con papel, orientación y páginas, sin necesitar «Microsoft Print to PDF». Y mientras imprime, la ventana ya no queda en «No responde».</p>"""),
 ("3.68.1", "Imprimir recuerda la configuración, y varios PDF en una sola ventana", "tutorial-pdf.html", """<ul>
<li><b>Imprimir</b> abre un panel de LOW con lo que usaste la última vez: impresora, papel, orientación, copias, color y doble faz. Con Enter imprime directo.</li>
<li>Varios PDF abiertos con «Abrir con → LOW» van a <b>una sola ventana, con pestañas</b>.</li></ul>"""),
 ("3.67.0", "La IA adentro del editor de código, y Gemini 4 Neon", "tutorial-ia.html", """<ul>
<li><b>Ctrl+I</b> le pide un cambio a la IA sobre el código elegido y lo muestra como diff. También: explicar la selección y arreglar el último error.</li>
<li>El modelo de Gemini de fábrica pasa a ser <b>gemini-4-neon</b>; quien tenía un Gemini deprecado pasa solo, sin perder la clave.</li></ul>"""),
 ("3.66.1", "Abrir un PDF desde «Abrir documento»", "tutorial-pdf.html", """<p>Elegir un PDF en Archivo → Abrir documento (Ctrl+O) ahora lo abre en el editor de PDF, en vez de dar un error.</p>"""),
 ("3.66.0", "LOW se maneja desde Claude (MCP), y la planilla de producción", "tutorial-mcp.html", """<ul>
<li><b>LOW es un servidor MCP:</b> Claude Code, Claude Desktop u otro agente pueden manejar el documento abierto. Apagado de fábrica, sólo en tu computadora, con clave, y cada acción se deshace con Ctrl+Z.</li>
<li>Llega la <b>planilla de producción</b> (Ventana → Planilla de producción…).</li></ul>"""),
 ("3.65.1", "LOW arranca aunque la configuración se haya roto, e imprimir PDF", "preguntas.html", """<p>Si la configuración queda vacía o rota, LOW arranca igual y recupera la copia con las claves de API. Y el editor de PDF suma <b>Imprimir…</b> (Ctrl+P).</p>"""),
 ("3.65.0", "Editor de PDF: leer y anotar, editar como en un programa de diseño", "tutorial-pdf.html", """<p>Nuevo <b>editor de PDF</b>: leer con miniaturas y búsqueda, anotar con anotaciones que se ven en cualquier lector, editar textos, trazos e imágenes de la página, ordenar, unir y extraer páginas, y llenar formularios.</p>"""),
]

# ═══════════════════════════════ TRABAJO EN EQUIPO ═══════════════════════════════
paginas["tutorial-equipo.html"] = tutorial("tutorial-equipo.html", "Trabajo en equipo",
  "Varias personas en el mismo proyecto, cada una desde su computadora: se ven, se toman las piezas para no pisarse y comentan sobre el cuadro.",
  f'''<p>LOW sirve para trabajar solo y también para una producción con equipo. El trabajo en red se apoya en un <b>relé</b>: un programa chico que corre en un servidor de ustedes y reparte entre todos lo que pasa en el proyecto. No hay servicio de terceros en el medio ni cuentas que crear.</p>
{fig("equipo", "El panel Equipo de LOW con dos personas conectadas, sus niveles tomados y comentarios", "El panel Equipo de Lucía: Tomás está en el cuadro 9 con el fondo tomado; ella tiene la pelota. Los comentarios quedan pegados a su cuadro.")}

<h2 id="que-comparte"><span class="n">01</span>Qué se comparte</h2>
<ul>
<li><b>Quién está</b>, en qué cuadro y con qué herramienta.</li>
<li><b>Qué pieza tiene tomada cada uno.</b> Los bloqueos los decide el servidor: si dos piden el mismo nivel en el mismo instante, gana uno solo y el otro lo ve.</li>
<li><b>Lo que se dibuja</b>, nivel por nivel: cuando alguien cambia algo, el nivel viaja a los demás.</li>
<li><b>Comentarios sobre el cuadro</b>, que se pueden marcar como resueltos.</li>
</ul>
<p>Lo que hacen los demás no entra en tu historial: tu <kbd>Ctrl</kbd>+<kbd>Z</kbd> deshace lo tuyo, nunca el trabajo del que está al lado. Y si se corta la red, seguís dibujando: lo hecho queda en cola y se manda en orden cuando vuelve la conexión.</p>
<div class="nota ojo"><p>Tomá el nivel antes de dibujar en él. Si dos personas editan el <b>mismo</b> nivel a la vez sin tomarlo, gana la última versión y alguien pierde trazos. El panel lo avisa con todas las letras.</p></div>

<h2 id="servidor"><span class="n">02</span>Levantar el relé</h2>
<p>El relé es un solo archivo, <code>server/low_relay.py</code>, sin dependencias: corre con el Python 3 que ya trae cualquier servidor Linux. Bajalo del <a href="{REPO}/blob/main/server/low_relay.py">repositorio de LOW</a> y levantalo en un droplet, en un VPS o en una máquina de la oficina:</p>
<pre><code>LOW_RELAY_TOKEN=una-clave-larga python3 low_relay.py --puerto 8787 --datos /var/lib/low-relay</code></pre>
<ul>
<li><b><code>--puerto</code></b>: donde escucha (8787 de fábrica).</li>
<li><b><code>--datos</code></b>: la carpeta donde guarda lo que se hizo, para que el que entra tarde reciba lo que se perdió.</li>
<li><b><code>LOW_RELAY_TOKEN</code></b>: la clave del equipo. Sin clave, cualquiera que sepa la dirección entra; el relé lo avisa al arrancar.</li>
</ul>
<p>Para dejarlo como servicio, con <code>systemd</code>, y detrás de nginx con TLS (<code>wss://</code>), los pasos están en <a href="{REPO}/blob/main/server/README.md">server/README.md</a>.</p>
<div class="nota"><p>Para probar en una red local alcanza con correrlo en una de las computadoras del equipo y usar su dirección: <code>ws://192.168.0.10:8787</code>.</p></div>

<h2 id="conectarse"><span class="n">03</span>Conectarse desde LOW</h2>
<ol class="pasos">
<li>Abrí la misma escena en cada computadora y andá a <b>Ventana → Equipo — trabajar con otros en vivo</b>.</li>
<li>Completá <b>Servidor</b> (<code>ws://tu-servidor:8787</code>, o <code>wss://</code> si está detrás de TLS), <b>Proyecto</b> (el mismo nombre para todos, por ejemplo <code>la-pelota-roja</code>), <b>Tu nombre</b> y la <b>Clave</b> si el relé la pide.</li>
<li>Elegí el <b>Rol</b>: <b>Editor</b> dibuja y comenta, <b>Revisor</b> sólo comenta, <b>Espectador</b> sólo mira.</li>
<li>Tocá <b>Conectar</b>. Arriba dice «en línea» y en <b>Quién está</b> aparecen los demás, con su color y su cuadro.</li>
</ol>

<h2 id="trabajar"><span class="n">04</span>Trabajar sin pisarse</h2>
<ol class="pasos">
<li>Parate en la capa que vas a dibujar y tocá <b>Tomar el nivel</b>. Mientras lo tengas, nadie más lo edita; los demás lo ven en <b>Piezas tomadas</b> con tu nombre.</li>
<li>Dibujá. Lo que cambiás le llega a los demás.</li>
<li>Para dejar una nota, escribila en <b>Comentar sobre el cuadro actual</b> y tocá <b>Enviar</b> (o <kbd>Enter</kbd>). Con <b>solo este cuadro</b> ves sólo los de donde estás parado.</li>
<li>Cuando terminás, <b>soltar</b> deja el nivel libre. Si alguien se desconecta, sus niveles se sueltan solos.</li>
</ol>

<h2 id="roles"><span class="n">05</span>Una forma de organizarse</h2>
<div class="tabla"><table>
<tr><th>Quién</th><th>Rol</th><th>Qué toma</th></tr>
<tr><td>Fondista</td><td>Editor</td><td>Las capas de fondo y el layout que viene del 3D.</td></tr>
<tr><td>Animadores</td><td>Editor</td><td>Cada uno, el nivel de su personaje o de su plano.</td></tr>
<tr><td>Dirección</td><td>Revisor</td><td>Nada: comenta en el cuadro lo que hay que cambiar.</td></tr>
<tr><td>Producción, clientes</td><td>Espectador</td><td>Nada: mira cómo avanza.</td></tr>
</table></div>
<p>El guion, el storyboard y la planilla de producción viven en el mismo archivo, así que el equipo tiene a mano el plan entero: quién hace cada paso está en la <a href="tutorial-storyboard.html">planilla</a>.</p>''', imagen="img/equipo.png")

# ═══════════════════════════════ PREGUNTAS ═══════════════════════════════
PREG = PREG[:6] + [
 ("¿Sirve para una producción profesional, con equipo?", "<p>Sí. Además de un archivo con toda la película (guion, storyboard, animática, animación y planilla de producción), LOW trae <a href=\"tutorial-equipo.html\">trabajo en equipo en red</a>: varias personas en el mismo proyecto, con roles, niveles tomados para no pisarse y comentarios en el cuadro. El servidor es de ustedes: un archivo de Python sin dependencias.</p>"),
 ("¿Por qué es libre? ¿Cuál es la trampa?", "<p>No hay trampa. LOW nace de la idea de que las herramientas para contar historias tienen que estar al alcance de cualquiera: de un estudiante, de una escuela, de un estudio chico. Al ser libre se puede usar en cualquier cantidad de máquinas, adaptar y compartir, y cualquiera puede ver cómo está hecho. Lo que pedimos a cambio es que lo pruebes y nos cuentes qué mejorar.</p>"),
] + PREG[6:]

paginas["preguntas.html"] = documento("preguntas.html", "Preguntas frecuentes",
  "Preguntas frecuentes sobre LOW: precio, sistemas, instalación, trabajo en equipo, IA, privacidad, formatos y actualizaciones.",
  '<div class="pagina sola"><div class="envoltura"><div class="sobretitulo">Ayuda</div><h1>Preguntas frecuentes</h1><p class="bajada" style="margin-bottom:28px">Lo que más se pregunta antes de empezar con LOW.</p>'
  + "".join(f'<details class="revelar"><summary>{q}</summary><div>{a}</div></details>' for q, a in PREG)
  + f'<p style="margin-top:28px">¿No está tu pregunta? Mirá los <a href="tutoriales.html">tutoriales</a> o <a href="contanos.html">preguntanos</a>.</p></div></div>', "img/bienvenida.png",
  [migas(("preguntas.html", "Preguntas frecuentes")), {"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": sin_etiquetas(a)}} for q, a in PREG]}])

# ═══════════════════════════════ ÍNDICE DE TUTORIALES ═══════════════════════════════
paginas["tutoriales.html"] = documento("tutoriales.html", "Tutoriales",
  "Tutoriales de LOW con video: dibujo, animación y recorridos, rigging, 3D, storyboard, guiones, documentos, trabajo en equipo, PDF, IA y MCP.",
  f'''<div class="pagina sola"><div class="envoltura" style="max-width:var(--ancho)">
<div class="sobretitulo">Aprender</div>
<h1>Tutoriales</h1>
<p class="bajada">Cada tutorial explica una parte de LOW con los nombres de los menús y los atajos tal como aparecen en el programa, y arranca con un video de LOW haciéndolo. Si recién empezás, leé antes <a href="primeros-pasos.html">Primeros pasos</a>.</p>
<div class="rejilla cinco" style="margin-top:34px">{tarjetas_tutoriales()}</div>
<div class="nota" style="margin-top:36px"><p>Adentro de LOW también hay ayuda: <b>Ayuda → Atajos de teclado…</b> muestra todos los atajos, y <b>Edición → Preferencias y atajos…</b> deja cambiarlos.</p></div>
</div></div>''')

# ═══════════════════════════════ CONTANOS ═══════════════════════════════
TIPOS = [("Algo se rompió", "i-bicho", "Un error, un cuelgue, algo que no hace lo que dice"),
         ("Una idea", "i-sparkle", "Algo que estaría bueno que LOW haga"),
         ("Me falta algo", "i-templates", "Una herramienta, un formato, un atajo"),
         ("Otra cosa", "i-charla", "Una duda, un saludo, cómo lo estás usando")]

def tipo_html(i, t):
    nombre, icono, ayuda = t
    return (f'<label class="tipo"><input type="radio" name="tipo" value="{nombre}"{" checked" if i == 0 else ""}>'
            f'<span>{ic(icono)}<b>{nombre}</b><small>{ayuda}</small></span></label>')

paginas["contanos.html"] = documento("contanos.html", "Contanos",
  "Contanos un error, una idea o algo que le falta a LOW. Un formulario corto que arma el correo por vos, sin crear cuentas.",
  f'''<div class="pagina sola"><div class="envoltura">
<div class="sobretitulo">Probalo y contanos</div>
<h1>Contanos</h1>
<p class="bajada">Un error, una idea o algo que te falta. Leemos todo: muchas herramientas de LOW nacieron de un mensaje así.</p>
<form class="formulario" id="contanos" action="mailto:{CORREO}" method="post" enctype="text/plain" data-correo="{CORREO}" data-issues="{ISSUES}/new">
  <fieldset class="tipos"><legend>¿Qué nos querés contar?</legend>{"".join(tipo_html(i, t) for i, t in enumerate(TIPOS))}</fieldset>
  <label class="campo"><span>En pocas palabras</span>
    <input name="titulo" required maxlength="120" placeholder="Ej.: El rebote no aplasta en la capa de arriba"></label>
  <label class="campo"><span>Qué pasó</span>
    <textarea name="detalle" required rows="5" maxlength="1500" placeholder="Qué estabas haciendo, qué esperabas y qué pasó."></textarea></label>
  <label class="campo" data-solo="Algo se rompió"><span>Cómo repetirlo <small>si lo sabés</small></span>
    <textarea name="pasos" rows="4" maxlength="800" placeholder="1. Abrí…&#10;2. Toqué…&#10;3. Pasó…"></textarea></label>
  <div class="dos">
    <label class="campo"><span>Versión de LOW <small>si no la sabés, dejala así</small></span><input name="version" value="{version_actual()}" maxlength="20"></label>
    <label class="campo"><span>Sistema</span><select name="sistema"><option>Windows</option><option>macOS</option><option>Linux</option><option>Otro</option></select></label>
  </div>
  <div class="dos">
    <label class="campo"><span>Tu nombre <small>opcional</small></span><input name="nombre" autocomplete="name" maxlength="80"></label>
    <label class="campo"><span>Para responderte <small>opcional</small></span><input name="contacto" maxlength="120" placeholder="Mail, teléfono o usuario"></label>
  </div>
  <div class="acciones">
    <button class="boton grande" type="submit">{ic("i-send")}<span>Armar el correo</span><small>se abre tu correo, listo para enviar</small></button>
  </div>
  <div class="enviado" role="status" aria-live="polite" hidden>
    <p><b>Listo: se abrió tu correo con el mensaje.</b> Revisalo, adjuntá una captura si tenés, y tocá enviar.</p>
    <p>¿No se abrió nada? Copiá el texto y mandalo a <b>{CORREO}</b>.</p>
    <div class="acciones"><button class="boton secundario" type="button" data-copiar>{ic("i-doc")}Copiar el texto</button>
    <a class="boton secundario" data-issue href="{ISSUES}/new">{ic("i-git")}Publicarlo en GitHub</a></div>
  </div>
</form>
<div class="nota"><p>Esta página no guarda nada: arma el correo y lo mandás vos desde tu casilla, a <b>{CORREO}</b>. Si es un error, una captura de pantalla ayuda un montón.</p>
<p>Adentro de LOW también está <b>Ayuda → Informe de fallo…</b>, y si usás GitHub podés escribir directo en los <a href="{ISSUES}">issues</a>.</p></div>
</div></div>
<script src="{con_version("js/contanos.js")}" defer></script>''', "img/bienvenida.png")

# ═══════════════════════════════ 404 ═══════════════════════════════
paginas["404.html"] = documento("404.html", "Página no encontrada", "Esta página de LOW no existe.",
  f'''<section class="heroe" style="min-height:62vh;display:grid;align-items:center">
  <div class="envoltura" style="display:block;text-align:center">
    <span class="etiqueta">Cuadro 404</span>
    <h1>Este cuadro está vacío</h1>
    <p class="bajada" style="margin:0 auto 26px">Puede que la dirección esté mal escrita o que la página se haya movido.</p>
    <a class="boton grande" href="index.html">Volver al inicio</a>
  </div>
</section>''')

ANTES = {p.name: p.read_text(encoding="utf-8") for p in RAIZ.glob("*.html")}   # para saber qué cambió (sitemap)
for nombre, contenido in paginas.items():
    (RAIZ / nombre).write_text(contenido, encoding="utf-8", newline="\n")
    print("✓", nombre)

# ═══════════════════════════════ NOVEDADES ═══════════════════════════════
BUSCADORES["novedades.html"] = (f"Novedades de LOW {VERSION}: qué trae cada versión", f"Lo nuevo de LOW {VERSION}: {V[0][1][0].lower() + V[0][1][1:]}. Y todo lo que trajo cada versión anterior del programa de animación libre.")
tarjetas = "\n".join(
  f'<section class="version revelar" id="v{n}"><span class="num">LOW {n}</span><h2>{t}</h2>{c}<p><a href="{l}">Cómo se usa →</a></p></section>'
  for n, t, l, c in V)
(RAIZ / "novedades.html").write_text(documento("novedades.html", "Novedades",
  "Qué trae cada versión de LOW: editor de guiones, del guion al storyboard, péndulo y rebote, editor de PDF, impresión, IA en el editor de código, MCP y más.",
  f'''<div class="pagina sola"><div class="envoltura">
<div class="sobretitulo">Lo nuevo</div>
<h1>Novedades</h1>
<p class="bajada" style="margin-bottom:28px">Lo nuevo de cada versión de LOW. Para actualizar, descargá el instalador del <a href="{REL}">último release</a> y ejecutalo encima: tus archivos y tu configuración se conservan.</p>
{tarjetas}
<h2>Todas las versiones 3.x</h2>
<p style="color:var(--mut)">Cada línea lleva a las notas completas de esa versión en GitHub.</p>
<!-- historial:inicio -->
<!-- historial:fin -->
</div></div>''', "video/pendulo-detalle.jpg"), encoding="utf-8", newline="\n")
print("✓ novedades.html")

subprocess.run([sys.executable, str(pathlib.Path(__file__).with_name("novedades_sitio.py"))], check=True)

# ═══════════════════════════════ BUSCADORES ═══════════════════════════════
# La fecha de cada página es la del día en que cambió: si quedó igual, se conserva la que tenía.
mapa = RAIZ / "sitemap.xml"
fechas = dict(re.findall(r"<loc>([^<]+)</loc><lastmod>([^<]+)</lastmod>", mapa.read_text(encoding="utf-8"))) if mapa.exists() else {}
hoy = datetime.date.today().isoformat()
filas = []
for nombre in ["index.html"] + sorted(set(paginas) - {"index.html", "404.html"} | {"novedades.html"}):
    igual = ANTES.get(nombre) == (RAIZ / nombre).read_text(encoding="utf-8")
    filas.append(f"<url><loc>{url(nombre)}</loc><lastmod>{fechas.get(url(nombre), hoy) if igual else hoy}</lastmod></url>")
mapa.write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(filas) + "\n</urlset>\n", encoding="utf-8", newline="\n")
(RAIZ / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {DOMINIO}/sitemap.xml\n", encoding="utf-8", newline="\n")
print(f"✓ sitemap.xml ({len(filas)} páginas) y robots.txt")
