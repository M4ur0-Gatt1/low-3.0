"""El editor de documentos de LOW (ui/documento/editor-documento.js): abrir y
guardar Word sin Office.

Pedido de Mauro (dic-2026): «debe soportar otros formatos y servir para
reemplazar Word por completo», sin usar nunca el paquete Office.

La ventana edita HTML (una hoja con formato). Acá se convierte:

  abrir:   .docx, .odt, .rtf, .html, .md, .txt → HTML con su formato
           (negrita, cursiva, subrayado, tachado, fuente, tamaño, color,
           resaltado, alineación, sangrías, interlineado, títulos, listas,
           tablas con celdas combinadas, imágenes, vínculos, saltos de página,
           tamaño de hoja y márgenes). Un .doc (Word 97-2003) entra con el
           texto, sin formato. Una planilla entra como tabla.
  guardar: HTML → .docx (con estilos, listas numeradas, tablas, imágenes),
           .odt, .rtf, .html, .md o .txt.

Todo en Python puro (zipfile, xml, html.parser). La entrada de la ventana se
pasa por `limpiar_html` (lista blanca de etiquetas, atributos y estilos): un
.html o un .docx ajeno no mete scripts ni carga nada de internet.

No importa webview: se prueba solo (tools/check_documento_archivo.py).
"""
from __future__ import annotations

import base64
import html as _html
import io
import re
import struct
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape as _esc

TOPE_BYTES = 60 * 1024 * 1024

EXT_ABRIR = {".docx": "docx", ".docm": "docx", ".dotx": "docx", ".doc": "doc", ".odt": "odt", ".rtf": "rtf",
             ".html": "html", ".htm": "html", ".md": "md", ".markdown": "md", ".txt": "txt", ".text": "txt",
             ".xlsx": "planilla", ".xlsm": "planilla", ".xls": "planilla", ".ods": "planilla", ".csv": "planilla",
             ".tsv": "planilla"}
EXT_GUARDAR = {".docx": "docx", ".odt": "odt", ".rtf": "rtf", ".html": "html", ".htm": "html", ".md": "md", ".txt": "txt"}
TIPOS_ABRIR = ("Documentos (*.docx;*.doc;*.odt;*.rtf;*.html;*.htm;*.md;*.txt)", "Word (*.docx;*.doc)",
               "OpenDocument (*.odt)", "RTF (*.rtf)", "Página web (*.html;*.htm)", "Texto (*.txt;*.md)",
               "Planillas como tabla (*.xlsx;*.xls;*.ods;*.csv)", "Todos los archivos (*.*)")
TIPO_GUARDAR = {".docx": "Word (*.docx)", ".odt": "OpenDocument (*.odt)", ".rtf": "RTF (*.rtf)",
                ".html": "Página web (*.html)", ".md": "Markdown (*.md)", ".txt": "Texto (*.txt)"}

# la hoja por omisión: A4 con márgenes de 2,5 cm (en puntos)
PAGINA = {"ancho": 595.3, "alto": 841.9, "arriba": 70.9, "abajo": 70.9, "izquierda": 70.9, "derecha": 70.9,
          "fuente": "Calibri", "tamano": 11}


class DocumentoIlegible(ValueError):
    """El archivo no se pudo leer: el mensaje se muestra tal cual."""


def _a(v):
    return _html.escape(str(v), quote=True)


# ══ colores, medidas y estilos ═════════════════════════════════════════════

_RESALTADOS = {"yellow": "#ffff00", "green": "#00ff00", "cyan": "#00ffff", "magenta": "#ff00ff", "blue": "#0000ff",
               "red": "#ff0000", "darkBlue": "#000080", "darkCyan": "#008080", "darkGreen": "#008000",
               "darkMagenta": "#800080", "darkRed": "#800000", "darkYellow": "#808000", "darkGray": "#808080",
               "lightGray": "#c0c0c0", "black": "#000000", "white": "#ffffff"}
_NOMBRES_COLOR = {"black": "000000", "white": "FFFFFF", "red": "FF0000", "green": "008000", "blue": "0000FF",
                  "yellow": "FFFF00", "gray": "808080", "grey": "808080", "orange": "FFA500", "purple": "800080"}


def color_hex(v):
    """'#abc', '#aabbcc', 'rgb(1,2,3)', 'red' → 'AABBCC' (o None)."""
    v = (v or "").strip().lower()
    if not v or v in ("transparent", "inherit", "initial", "auto", "none"):
        return None
    if v in _NOMBRES_COLOR:
        return _NOMBRES_COLOR[v]
    m = re.fullmatch(r"#([0-9a-f]{3})", v)
    if m:
        return "".join(c * 2 for c in m.group(1)).upper()
    m = re.fullmatch(r"#?([0-9a-f]{6})", v)
    if m:
        return m.group(1).upper()
    m = re.fullmatch(r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)", v)
    if m:
        if m.group(4) is not None and float(m.group(4)) == 0:
            return None
        return "".join("%02X" % min(255, int(m.group(k))) for k in (1, 2, 3))
    return None


def a_puntos(v, base=11.0):
    """'12pt', '16px', '1.5cm', '10mm', '0.5in', '2em' → puntos (o None)."""
    m = re.fullmatch(r"\s*(-?[\d.]+)\s*(pt|px|cm|mm|in|em|rem|%)?\s*", v or "")
    if not m:
        return None
    try:
        n = float(m.group(1))
    except ValueError:
        return None
    u = m.group(2) or "px"
    return {"pt": n, "px": n * 0.75, "cm": n * 72 / 2.54, "mm": n * 72 / 25.4, "in": n * 72,
            "em": n * base, "rem": n * base, "%": n * base / 100}[u]


def _estilos_css(texto):
    out = {}
    for parte in (texto or "").split(";"):
        if ":" in parte:
            k, v = parte.split(":", 1)
            out[k.strip().lower()] = v.strip()
    return out


def _css(d):
    return "; ".join(f"{k}: {v}" for k, v in d.items() if v not in (None, ""))


def _fmt(n):
    return ("%.2f" % n).rstrip("0").rstrip(".")


# ══ HTML: el árbol, la lista blanca ════════════════════════════════════════

_VACIAS = {"br", "hr", "img", "col", "wbr", "meta", "link", "input"}
_BLOQUES = {"p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "ul", "ol", "li", "table",
            "thead", "tbody", "tfoot", "tr", "td", "th", "hr", "section", "article", "header", "footer", "main",
            "figure", "figcaption", "body", "html", "caption", "dl", "dt", "dd"}
_PERMITIDAS = {"p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "code", "br", "hr", "ul", "ol",
               "li", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "colgroup", "col", "caption", "b",
               "strong", "i", "em", "u", "ins", "s", "strike", "del", "sup", "sub", "span", "font", "a", "img",
               "mark", "small", "big", "dl", "dt", "dd", "figure", "figcaption"}
_COMO_DIV = {"section", "article", "header", "footer", "main", "body", "html", "center", "address"}
_DESCARTAR = {"script", "style", "head", "title", "iframe", "object", "embed", "noscript", "template", "svg",
              "math", "form", "button", "select", "textarea", "input", "video", "audio", "canvas", "link", "meta"}
_ESTILOS_OK = {"font-weight", "font-style", "text-decoration", "text-decoration-line", "color", "background-color",
               "background", "font-family", "font-size", "vertical-align", "text-align", "margin-left", "text-indent",
               "line-height", "margin-top", "margin-bottom", "width", "height", "padding-left", "border",
               "border-collapse"}
_CLASES_OK = {"doc-salto", "doc-titulo", "doc-subtitulo", "doc-sin-bordes"}
_IMG_OK = re.compile(r"^data:image/(png|jpe?g|gif|webp|bmp);base64,[A-Za-z0-9+/=\s]+$", re.I)


class Nodo:
    __slots__ = ("tag", "attrs", "hijos", "texto", "padre")

    def __init__(s, tag, attrs=None, texto=None):
        s.tag, s.attrs, s.hijos, s.texto, s.padre = tag, dict(attrs or {}), [], texto, None

    def add(s, n):
        n.padre = s
        s.hijos.append(n)
        return n

    def estilo(s):
        return _estilos_css(s.attrs.get("style"))

    def texto_plano(s):
        if s.texto is not None:
            return s.texto
        if s.tag == "br":
            return "\n"
        return "".join(h.texto_plano() for h in s.hijos)


class _Lector(HTMLParser):
    def __init__(s):
        super().__init__(convert_charrefs=True)
        s.raiz = Nodo("#raiz")
        s.pila = [s.raiz]
        s.saltar = 0

    def handle_starttag(s, tag, attrs):
        tag = tag.lower()
        if s.saltar:
            if tag not in _VACIAS:
                s.saltar += 1
            return
        if tag in _DESCARTAR:
            if tag not in _VACIAS:
                s.saltar = 1
            return
        # un bloque cierra el <p> abierto (como el navegador)
        if tag in _BLOQUES and s.pila[-1].tag == "p" and tag not in ("span",):
            s.pila.pop()
        if tag == "li":
            s._cerrar_abierto(("li",), ("ul", "ol", "table"))
        elif tag in ("td", "th"):
            s._cerrar_abierto(("td", "th"), ("tr", "table"))
        elif tag == "tr":
            s._cerrar_abierto(("tr",), ("table", "thead", "tbody", "tfoot"))
        n = s.pila[-1].add(Nodo(tag, {k.lower(): (v or "") for k, v in attrs}))
        if tag not in _VACIAS:
            s.pila.append(n)

    def _cerrar_abierto(s, objetivos, frenos):
        """Un <li> (o <td>, <tr>) nuevo cierra el anterior del mismo padre."""
        for k in range(len(s.pila) - 1, 0, -1):
            t = s.pila[k].tag
            if t in frenos:
                return
            if t in objetivos:
                del s.pila[k:]
                return

    def handle_startendtag(s, tag, attrs):
        s.handle_starttag(tag, attrs)
        if tag.lower() not in _VACIAS and not s.saltar and len(s.pila) > 1 and s.pila[-1].tag == tag.lower():
            s.pila.pop()

    def handle_endtag(s, tag):
        tag = tag.lower()
        if s.saltar:
            s.saltar -= 1
            return
        for k in range(len(s.pila) - 1, 0, -1):
            if s.pila[k].tag == tag:
                del s.pila[k:]
                return

    def handle_data(s, data):
        if not s.saltar and data:
            s.pila[-1].add(Nodo("#texto", texto=data))


def arbol(texto_html):
    p = _Lector()
    p.feed(texto_html or "")
    p.close()
    return p.raiz


def _limpiar_attrs(tag, attrs):
    out = {}
    est = {}
    for k, v in _estilos_css(attrs.get("style")).items():
        if k in _ESTILOS_OK and not re.search(r"url\s*\(|expression|javascript", v, re.I):
            est[k] = v
    if est:
        out["style"] = _css(est)
    clases = [c for c in (attrs.get("class") or "").split() if c in _CLASES_OK]
    if clases:
        out["class"] = " ".join(clases)
    if tag == "a":
        href = (attrs.get("href") or "").strip()
        if re.match(r"^(https?:|mailto:|#)", href, re.I):
            out["href"] = href
    if tag == "img":
        src = (attrs.get("src") or "").strip()
        if not _IMG_OK.match(src):
            return None
        out["src"] = re.sub(r"\s+", "", src)
        for k in ("width", "height", "alt"):
            if attrs.get(k):
                out[k] = attrs[k]
    if tag in ("td", "th"):
        for k in ("colspan", "rowspan"):
            if re.fullmatch(r"\d{1,3}", attrs.get(k) or ""):
                out[k] = attrs[k]
    if tag == "ol":
        if re.fullmatch(r"[1aAiI]", attrs.get("type") or ""):
            out["type"] = attrs["type"]
        if re.fullmatch(r"\d{1,5}", attrs.get("start") or ""):
            out["start"] = attrs["start"]
    if tag == "font":
        for k in ("color", "face", "size"):
            if attrs.get(k):
                out[k] = attrs[k]
    if tag in ("p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "td", "th") and \
            (attrs.get("align") or "").lower() in ("left", "center", "right", "justify"):
        out["align"] = attrs["align"].lower()
    return out


def _serializar(n, out):
    if n.tag == "#texto":
        out.append(_html.escape(n.texto, quote=False))
        return
    if n.tag == "#raiz":
        for h in n.hijos:
            _serializar(h, out)
        return
    attrs = "".join(f' {k}="{_a(v)}"' for k, v in n.attrs.items())
    out.append(f"<{n.tag}{attrs}>")
    if n.tag in _VACIAS:
        return
    for h in n.hijos:
        _serializar(h, out)
    out.append(f"</{n.tag}>")


def _filtrar(n):
    """El árbol con sólo lo permitido (lo demás se reemplaza por su contenido)."""
    nuevo = []
    for h in n.hijos:
        if h.tag == "#texto":
            nuevo.append(h)
            continue
        _filtrar(h)
        tag = "div" if h.tag in _COMO_DIV else h.tag
        if tag in _PERMITIDAS:
            attrs = _limpiar_attrs(tag, h.attrs)
            if attrs is None:          # una imagen de afuera: se cae
                continue
            h.tag, h.attrs = tag, attrs
            nuevo.append(h)
        else:
            for x in h.hijos:
                nuevo.append(x)
    n.hijos = nuevo
    for h in nuevo:
        h.padre = n


def limpiar_html(texto_html):
    """El HTML con lista blanca: sin scripts, sin eventos, sin recursos de afuera."""
    m = re.search(r"<body[^>]*>(.*)</body>", texto_html or "", re.S | re.I)
    r = arbol(m.group(1) if m else texto_html)
    _filtrar(r)
    out = []
    _serializar(r, out)
    return "".join(out).strip()


# ══ abrir: Word (.docx) ════════════════════════════════════════════════════

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
_WP = "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}"
_V = "{urn:schemas-microsoft-com:vml}"
_PKG = "{http://schemas.openxmlformats.org/package/2006/relationships}"
_MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".bmp": "image/bmp",
         ".webp": "image/webp", ".tif": "image/tiff", ".tiff": "image/tiff", ".emf": "image/emf", ".wmf": "image/wmf"}


def _zip(datos):
    try:
        return zipfile.ZipFile(io.BytesIO(datos))
    except zipfile.BadZipFile as e:
        raise DocumentoIlegible(f"el archivo está dañado o no es lo que dice ({e})")


def _xml(z, nombre, obligatorio=True):
    try:
        return ET.fromstring(z.read(nombre))
    except KeyError:
        if obligatorio:
            raise DocumentoIlegible(f"le falta {nombre}")
        return None
    except ET.ParseError as e:
        raise DocumentoIlegible(f"{nombre} está dañado ({e})")


def _wv(n, hijo, attr="val"):
    if n is None:
        return None
    h = n.find(_W + hijo)
    return None if h is None else h.get(_W + attr)


def _encendido(n, hijo):
    if n is None:
        return None
    h = n.find(_W + hijo)
    if h is None:
        return None
    return (h.get(_W + "val") or "true").lower() not in ("false", "0", "off", "none")


def _int(v, defecto=None):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return defecto


class _Docx:
    def __init__(s, datos):
        s.z = _zip(datos)
        nombres = set(s.z.namelist())
        s.doc = _xml(s.z, "word/document.xml")
        s.rels = {}
        if "word/_rels/document.xml.rels" in nombres:
            for r in _xml(s.z, "word/_rels/document.xml.rels").iter(_PKG + "Relationship"):
                s.rels[r.get("Id")] = (r.get("Target") or "", r.get("TargetMode") == "External")
        s.estilos, s.def_r = {}, None
        if "word/styles.xml" in nombres:
            st = _xml(s.z, "word/styles.xml")
            dd = st.find(_W + "docDefaults")
            if dd is not None:
                s.def_r = dd.find(f"{_W}rPrDefault/{_W}rPr")
            for e in st.iter(_W + "style"):
                nombre = e.find(_W + "name")
                base = e.find(_W + "basedOn")
                s.estilos[e.get(_W + "styleId")] = {
                    "nombre": (nombre.get(_W + "val") if nombre is not None else e.get(_W + "styleId")) or "",
                    "base": base.get(_W + "val") if base is not None else None,
                    "tipo": e.get(_W + "type"), "pPr": e.find(_W + "pPr"), "rPr": e.find(_W + "rPr"),
                    "tblPr": e.find(_W + "tblPr")}
        s.numeros = {}
        if "word/numbering.xml" in nombres:
            nb = _xml(s.z, "word/numbering.xml")
            abstractos = {}
            for a in nb.iter(_W + "abstractNum"):
                niveles = {}
                for lv in a.iter(_W + "lvl"):
                    niveles[_int(lv.get(_W + "ilvl"), 0)] = _wv(lv, "numFmt") or "decimal"
                abstractos[a.get(_W + "abstractNumId")] = niveles
            for n in nb.iter(_W + "num"):
                s.numeros[n.get(_W + "numId")] = abstractos.get(_wv(n, "abstractNumId"), {})
        s.imagen_id = 0
        s.avisos = set()

    # ── estilos heredados ──
    def _cadena(s, sid):
        vistos = 0
        while sid and sid in s.estilos and vistos < 10:
            yield s.estilos[sid]
            sid = s.estilos[sid]["base"]
            vistos += 1

    def nombre_estilo(s, sid):
        return (s.estilos.get(sid) or {}).get("nombre", "") if sid else ""

    def p_heredado(s, sid, hijo):
        for e in s._cadena(sid):
            if e["pPr"] is not None and e["pPr"].find(_W + hijo) is not None:
                return e["pPr"].find(_W + hijo)
        return None

    def pagina(s):
        p = dict(PAGINA)
        if s.def_r is not None:
            f = s.def_r.find(_W + "rFonts")
            if f is not None and f.get(_W + "ascii"):
                p["fuente"] = f.get(_W + "ascii")
            sz = _int(_wv(s.def_r, "sz"))
            if sz:
                p["tamano"] = sz / 2
        normal = s.estilos.get("Normal") or next((e for e in s.estilos.values() if e["nombre"].lower() == "normal"), None)
        if normal and normal["rPr"] is not None:
            f = normal["rPr"].find(_W + "rFonts")
            if f is not None and f.get(_W + "ascii"):
                p["fuente"] = f.get(_W + "ascii")
            sz = _int(_wv(normal["rPr"], "sz"))
            if sz:
                p["tamano"] = sz / 2
        cuerpo = s.doc.find(_W + "body")
        sect = cuerpo.find(_W + "sectPr") if cuerpo is not None else None
        if sect is not None:
            sz = sect.find(_W + "pgSz")
            if sz is not None:
                p["ancho"] = (_int(sz.get(_W + "w"), 11906)) / 20
                p["alto"] = (_int(sz.get(_W + "h"), 16838)) / 20
            mg = sect.find(_W + "pgMar")
            if mg is not None:
                for k, x in (("arriba", "top"), ("abajo", "bottom"), ("izquierda", "left"), ("derecha", "right")):
                    v = _int(mg.get(_W + x))
                    if v is not None:
                        p[k] = abs(v) / 20
        return p

    # ── el cuerpo ──
    def html(s):
        cuerpo = s.doc.find(_W + "body")
        out = []
        s._bloques(list(cuerpo) if cuerpo is not None else [], out)
        return "".join(out)

    def _bloques(s, elementos, out):
        lista = []      # pila de listas abiertas: (tag, nivel)

        def cerrar_hasta(nivel):
            while lista and lista[-1][1] > nivel:
                out.append("</li></%s>" % lista.pop()[0])

        def cerrar_todas():
            while lista:
                out.append("</li></%s>" % lista.pop()[0])

        for e in elementos:
            if e.tag == _W + "sdt":
                c = e.find(_W + "sdtContent")
                if c is not None:
                    cerrar_todas()
                    s._bloques(list(c), out)
                continue
            if e.tag == _W + "tbl":
                cerrar_todas()
                out.append(s._tabla(e))
                continue
            if e.tag != _W + "p":
                continue
            ppr = e.find(_W + "pPr")
            sid = _wv(ppr, "pStyle")
            num = ppr.find(_W + "numPr") if ppr is not None else None
            if num is None and sid:
                num = s.p_heredado(sid, "numPr")
            num_id = _wv(num, "numId") if num is not None else None
            if num_id and num_id != "0" and num_id in s.numeros:
                nivel = _int(_wv(num, "ilvl"), 0) or 0
                fmt = s.numeros[num_id].get(nivel, "decimal")
                tag = "ul" if fmt in ("bullet", "none") else "ol"
                cerrar_hasta(nivel)
                if lista and lista[-1][1] == nivel:
                    if lista[-1][0] == tag:
                        out.append("</li><li>")
                    else:
                        out.append("</li></%s>" % lista.pop()[0])
                if not lista or lista[-1][1] < nivel:
                    tipo = {"lowerLetter": ' type="a"', "upperLetter": ' type="A"', "lowerRoman": ' type="i"',
                            "upperRoman": ' type="I"'}.get(fmt, "") if tag == "ol" else ""
                    for lv in range((lista[-1][1] + 1) if lista else 0, nivel + 1):
                        out.append(f"<{tag}{tipo}><li>")
                        lista.append((tag, lv))
                out.append(s._contenido_parrafo(e, ppr))
                continue
            cerrar_todas()
            out.append(s._parrafo(e, ppr, sid))
        cerrar_todas()

    def _tag_parrafo(s, sid):
        for est in s._cadena(sid):
            nombre_e = est["nombre"].lower()
            m = re.match(r"^(heading|t[ií]tulo|encabezado)\s*([1-6])$", nombre_e)
            if m:
                return "h" + m.group(2), ""
            if nombre_e in ("title", "título", "titulo"):
                return "p", "doc-titulo"
            if nombre_e in ("subtitle", "subtítulo", "subtitulo"):
                return "p", "doc-subtitulo"
            if nombre_e in ("quote", "intense quote", "cita", "cita destacada", "block text"):
                return "blockquote", ""
            if nombre_e in ("html preformatted", "code", "código", "codigo", "plain text", "texto sin formato"):
                return "pre", ""
        return "p", ""

    def _estilo_parrafo(s, ppr, sid):
        est = {}
        jc = _wv(ppr, "jc")
        if jc is None and sid:
            h = s.p_heredado(sid, "jc")
            jc = h.get(_W + "val") if h is not None else None
        if jc:
            est["text-align"] = {"center": "center", "right": "right", "end": "right", "both": "justify",
                                 "distribute": "justify"}.get(jc)
        ind = ppr.find(_W + "ind") if ppr is not None else None
        if ind is not None:
            izq = _int(ind.get(_W + "left") or ind.get(_W + "start"))
            if izq:
                est["margin-left"] = _fmt(izq / 20) + "pt"
            prim = _int(ind.get(_W + "firstLine"))
            colg = _int(ind.get(_W + "hanging"))
            if prim:
                est["text-indent"] = _fmt(prim / 20) + "pt"
            elif colg:
                est["text-indent"] = "-" + _fmt(colg / 20) + "pt"
        sp = ppr.find(_W + "spacing") if ppr is not None else None
        if sp is not None:
            antes, despues = _int(sp.get(_W + "before")), _int(sp.get(_W + "after"))
            if antes is not None:
                est["margin-top"] = _fmt(antes / 20) + "pt"
            if despues is not None:
                est["margin-bottom"] = _fmt(despues / 20) + "pt"
            linea, regla = _int(sp.get(_W + "line")), sp.get(_W + "lineRule") or "auto"
            if linea:
                est["line-height"] = _fmt(linea / 240) if regla == "auto" else _fmt(linea / 20) + "pt"
        shd = ppr.find(_W + "shd") if ppr is not None else None
        if shd is not None and color_hex(shd.get(_W + "fill")):
            est["background-color"] = "#" + color_hex(shd.get(_W + "fill"))
        return est

    def _parrafo(s, p, ppr, sid):
        tag, clase = s._tag_parrafo(sid)
        est = s._estilo_parrafo(ppr, sid)
        salto = ""
        heredado = s.p_heredado(sid, "pageBreakBefore") if sid else None
        if _encendido(ppr, "pageBreakBefore") or (heredado is not None and (heredado.get(_W + "val") or "true") not in ("false", "0")):
            salto = '<hr class="doc-salto">'
        cont = s._contenido_parrafo(p, ppr)
        # un salto de página adentro del párrafo lo parte en dos
        partes = cont.split("\x00SALTO\x00")
        attrs = (f' class="{clase}"' if clase else "") + (f' style="{_a(_css(est))}"' if est else "")
        html = ['<hr class="doc-salto">'.join(f"<{tag}{attrs}>{x or '<br>'}</{tag}>" for x in partes)]
        return salto + "".join(html)

    def _contenido_parrafo(s, p, ppr):
        out = []
        s._inline(list(p), out, ppr)
        return "".join(out)

    def _inline(s, elementos, out, ppr):
        for e in elementos:
            t = e.tag
            if t == _W + "r":
                s._run(e, out)
            elif t == _W + "hyperlink":
                rid = e.get(_R + "id")
                destino = s.rels.get(rid, ("", False))[0] if rid else ""
                if e.get(_W + "anchor") and not destino:
                    destino = "#" + e.get(_W + "anchor")
                sub = []
                s._inline(list(e), sub, ppr)
                if re.match(r"^(https?:|mailto:|#)", destino, re.I):
                    out.append(f'<a href="{_a(destino)}">{"".join(sub)}</a>')
                else:
                    out.append("".join(sub))
            elif t in (_W + "ins", _W + "smartTag", _W + "fldSimple", _W + "customXml", _W + "bdo", _W + "dir"):
                s._inline(list(e), out, ppr)
            elif t == _W + "sdt":
                c = e.find(_W + "sdtContent")
                if c is not None:
                    s._inline(list(c), out, ppr)
            # w:del, w:pPr, bookmarks, comentarios: no van

    def _formato_run(s, rpr, rstyle):
        est, envolver = {}, []
        fuentes = [rpr]
        for e in s._cadena(rstyle):
            fuentes.append(e["rPr"])
        def primero(hijo):
            for f in fuentes:
                v = _encendido(f, hijo)
                if v is not None:
                    return v
            return False
        def valor(hijo, attr="val"):
            for f in fuentes:
                v = _wv(f, hijo, attr)
                if v is not None:
                    return v
            return None
        nombre = s.nombre_estilo(rstyle).lower()
        if nombre in ("hyperlink", "hipervínculo", "hipervinculo") and rpr is not None and len(rpr) == 1:
            return {}, []
        if primero("b") or nombre in ("strong", "texto en negrita"):
            envolver.append("b")
        if primero("i") or nombre in ("emphasis", "énfasis"):
            envolver.append("i")
        u = valor("u")
        if u and u != "none":
            envolver.append("u")
        if primero("strike") or primero("dstrike"):
            envolver.append("s")
        va = valor("vertAlign")
        if va == "superscript":
            envolver.append("sup")
        elif va == "subscript":
            envolver.append("sub")
        c = color_hex(valor("color"))
        if c and c != "000000":
            est["color"] = "#" + c
        hl = valor("highlight")
        if hl and hl in _RESALTADOS:
            est["background-color"] = _RESALTADOS[hl]
        else:
            shd = color_hex(valor("shd", "fill"))
            if shd and shd != "FFFFFF":
                est["background-color"] = "#" + shd
        f = None
        for fu in fuentes:
            if fu is not None and fu.find(_W + "rFonts") is not None:
                f = fu.find(_W + "rFonts").get(_W + "ascii") or fu.find(_W + "rFonts").get(_W + "hAnsi")
                if f:
                    break
        if f:
            est["font-family"] = f
        sz = _int(valor("sz"))
        if sz:
            est["font-size"] = _fmt(sz / 2) + "pt"
        if primero("caps"):
            est["text-transform"] = "uppercase"
        return est, envolver

    def _run(s, r, out):
        rpr = r.find(_W + "rPr")
        est, envolver = s._formato_run(rpr, _wv(rpr, "rStyle"))
        est.pop("text-transform", None)
        partes = []
        for h in r:
            t = h.tag
            if t == _W + "t":
                partes.append(_html.escape(h.text or "", quote=False))
            elif t == _W + "tab":
                partes.append("&emsp;")
            elif t in (_W + "br", _W + "cr"):
                partes.append("\x00SALTO\x00" if h.get(_W + "type") == "page" else "<br>")
            elif t == _W + "noBreakHyphen":
                partes.append("\u2011")
            elif t == _W + "sym":
                try:
                    partes.append(chr(int(h.get(_W + "char"), 16)))
                except (TypeError, ValueError):
                    pass
            elif t == _W + "drawing":
                partes.append(s._dibujo(h))
            elif t == _W + "pict":
                partes.append(s._pict(h))
            elif t == _W + "lastRenderedPageBreak":
                pass
        texto = "".join(partes)
        if not texto:
            return
        # el salto de página no se envuelve en formato
        trozos = texto.split("\x00SALTO\x00")
        res = []
        for tr in trozos:
            if tr:
                for tag in reversed(envolver):
                    tr = f"<{tag}>{tr}</{tag}>"
                if est:
                    tr = f'<span style="{_a(_css(est))}">{tr}</span>'
            res.append(tr)
        out.append("\x00SALTO\x00".join(res))

    def _imagen(s, rid, ancho_px=None, alto_px=None, alt=""):
        destino, externo = s.rels.get(rid, ("", True))
        if externo or not destino:
            return ""
        ruta = destino.lstrip("/") if destino.startswith("/") else "word/" + destino
        ruta = str(Path(ruta).as_posix())
        partes = []
        for p in ruta.split("/"):
            if p == "..":
                if partes:
                    partes.pop()
            elif p and p != ".":
                partes.append(p)
        ruta = "/".join(partes)
        try:
            datos = s.z.read(ruta)
        except KeyError:
            return ""
        mime = _MIME.get(Path(ruta).suffix.lower())
        if mime in (None, "image/emf", "image/wmf", "image/tiff"):
            s.avisos.add("hay imágenes en un formato que LOW no muestra (EMF, WMF o TIFF): quedaron afuera")
            return ""
        attrs = f' src="data:{mime};base64,{base64.b64encode(datos).decode("ascii")}"'
        if ancho_px:
            attrs += f' width="{int(ancho_px)}"'
        if alto_px:
            attrs += f' height="{int(alto_px)}"'
        if alt:
            attrs += f' alt="{_a(alt)}"'
        return f"<img{attrs}>"

    def _dibujo(s, d):
        blip = d.find(f".//{_A}blip")
        if blip is None:
            if d.find(".//{http://schemas.microsoft.com/office/word/2010/wordprocessingShape}txbx") is not None:
                s.avisos.add("hay cuadros de texto: LOW todavía no los muestra")
            return ""
        ext = d.find(f".//{_WP}extent")
        w = h = None
        if ext is not None:
            w, h = _int(ext.get("cx"), 0) / 9525, _int(ext.get("cy"), 0) / 9525
        dp = d.find(f".//{_WP}docPr")
        return s._imagen(blip.get(_R + "embed"), w, h, dp.get("descr") if dp is not None else "")

    def _pict(s, p):
        im = p.find(f".//{_V}imagedata")
        if im is None:
            return ""
        forma = p.find(f".//{_V}shape")
        w = h = None
        if forma is not None:
            est = _estilos_css(forma.get("style"))
            pw, ph = a_puntos(est.get("width")), a_puntos(est.get("height"))
            w = pw / 0.75 if pw else None
            h = ph / 0.75 if ph else None
        return s._imagen(im.get(_R + "id"), w, h)

    def _con_bordes(s, t, tblpr):
        """Word: sin bordes en la tabla ni en su estilo, la tabla no tiene líneas."""
        v = _bordes_visibles(tblpr.find(_W + "tblBorders")) if tblpr is not None else None
        if v is not None:
            return v
        for est in s._cadena(_wv(tblpr, "tblStyle") if tblpr is not None else None):
            if est.get("tblPr") is not None:
                v = _bordes_visibles(est["tblPr"].find(_W + "tblBorders"))
                if v is not None:
                    return v
        for tc in t.iter(_W + "tcBorders"):
            if _bordes_visibles(tc):
                return True
        return False

    def _tabla(s, t):
        filas = t.findall(_W + "tr")
        # celdas combinadas verticalmente: vMerge restart → rowspan
        grilla = []      # por fila: [(col, tc, span)]
        for tr in filas:
            col, fila = 0, []
            for tc in tr.findall(_W + "tc"):
                tcpr = tc.find(_W + "tcPr")
                span = _int(_wv(tcpr, "gridSpan"), 1) or 1
                vm = tcpr.find(_W + "vMerge") if tcpr is not None else None
                estado = None if vm is None else (vm.get(_W + "val") or "continue")
                fila.append([col, tc, span, estado, 1])
                col += span
            grilla.append(fila)
        for i, fila in enumerate(grilla):
            for celda in fila:
                if celda[3] == "restart":
                    j = i + 1
                    while j < len(grilla):
                        sig = next((c for c in grilla[j] if c[0] == celda[0]), None)
                        if sig is None or sig[3] != "continue":
                            break
                        celda[4] += 1
                        j += 1
        tblpr = t.find(_W + "tblPr")
        out = ['<table style="border-collapse: collapse; width: 100%"' + ("" if s._con_bordes(t, tblpr) else ' class="doc-sin-bordes"') + ">"]
        anchos = [_int(g.get(_W + "w"), 0) or 0 for g in t.findall(f"{_W}tblGrid/{_W}gridCol")]
        # Word manda el ancho de cada celda (tcW) por encima de la grilla, que a veces viene pareja
        for fila in grilla:
            ws = []
            for col, tc, span, estado, filas_span in fila:
                tcw = tc.find(f"{_W}tcPr/{_W}tcW")
                if span != 1 or tcw is None or tcw.get(_W + "type") != "dxa" or not _int(tcw.get(_W + "w")):
                    ws = None
                    break
                ws.append(_int(tcw.get(_W + "w")))
            if ws and len(ws) == len(anchos or ws):
                anchos = ws
                break
        if anchos and sum(anchos) > 0:
            out.append("<colgroup>" + "".join(f'<col style="width: {_fmt(a * 100 / sum(anchos))}%">' for a in anchos) + "</colgroup>")
        for fila in grilla:
            out.append("<tr>")
            for col, tc, span, estado, filas_span in fila:
                if estado == "continue":
                    continue
                attrs = (f' colspan="{span}"' if span > 1 else "") + (f' rowspan="{filas_span}"' if filas_span > 1 else "")
                tcpr = tc.find(_W + "tcPr")
                shd = color_hex(_wv(tcpr, "shd", "fill"))
                if shd and shd != "FFFFFF":
                    attrs += f' style="background-color: #{shd}"'
                sub = []
                s._bloques(list(tc), sub)
                out.append(f"<td{attrs}>{''.join(sub) or '<p><br></p>'}</td>")
            out.append("</tr>")
        out.append("</table>")
        return "".join(out)


def _bordes_visibles(b):
    if b is None:
        return None
    vals = [h.get(_W + "val") for h in b]
    if not vals:
        return None
    return any(v not in (None, "nil", "none") for v in vals)


def docx_a_html(datos):
    d = _Docx(datos)
    return {"html": d.html(), "pagina": d.pagina(), "avisos": sorted(d.avisos)}


# ══ abrir: OpenDocument (.odt) ═════════════════════════════════════════════

_O = {
    "office": "{urn:oasis:names:tc:opendocument:xmlns:office:1.0}",
    "text": "{urn:oasis:names:tc:opendocument:xmlns:text:1.0}",
    "style": "{urn:oasis:names:tc:opendocument:xmlns:style:1.0}",
    "fo": "{urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0}",
    "table": "{urn:oasis:names:tc:opendocument:xmlns:table:1.0}",
    "draw": "{urn:oasis:names:tc:opendocument:xmlns:drawing:1.0}",
    "xlink": "{http://www.w3.org/1999/xlink}",
    "svg": "{urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0}",
}


class _Odt:
    def __init__(s, datos):
        s.z = _zip(datos)
        s.raiz = _xml(s.z, "content.xml")
        s.estilos = {}
        s.listas = {}
        s.pag = dict(PAGINA)
        fuentes = [s.raiz]
        if "styles.xml" in s.z.namelist():
            st = _xml(s.z, "styles.xml")
            fuentes.insert(0, st)
            for pl in st.iter(_O["style"] + "page-layout-properties"):
                for k, x in (("ancho", "page-width"), ("alto", "page-height"), ("arriba", "margin-top"),
                             ("abajo", "margin-bottom"), ("izquierda", "margin-left"), ("derecha", "margin-right")):
                    v = a_puntos(pl.get(_O["fo"] + x))
                    if v:
                        s.pag[k] = round(v, 1)
                break
        for f in fuentes:
            for e in f.iter(_O["style"] + "style"):
                s.estilos[e.get(_O["style"] + "name")] = e
            for e in f.iter(_O["text"] + "list-style"):
                niveles = {}
                for lv in e:
                    n = _int(lv.get(_O["text"] + "level"), 1)
                    niveles[n] = "ol" if lv.tag == _O["text"] + "list-level-style-number" else "ul"
                s.listas[e.get(_O["style"] + "name")] = niveles
        s.avisos = set()

    def _prop(s, nombre, grupo, attr, vueltas=0):
        e = s.estilos.get(nombre)
        if e is None or vueltas > 8:
            return None
        p = e.find(_O["style"] + grupo)
        if p is not None:
            for ns in ("fo", "style"):
                v = p.get(_O[ns] + attr)
                if v is not None:
                    return v
        return s._prop(e.get(_O["style"] + "parent-style-name"), grupo, attr, vueltas + 1)

    def _nombre(s, nombre):
        e = s.estilos.get(nombre)
        vueltas = 0
        while e is not None and vueltas < 8:
            dn = (e.get(_O["style"] + "display-name") or e.get(_O["style"] + "name") or "")
            if not re.fullmatch(r"[PT]\d+", dn):
                return dn
            e = s.estilos.get(e.get(_O["style"] + "parent-style-name"))
            vueltas += 1
        return ""

    def _estilo_texto(s, nombre):
        est, env = {}, []
        g = "text-properties"
        if (s._prop(nombre, g, "font-weight") or "") in ("bold", "700", "800", "900"):
            env.append("b")
        if s._prop(nombre, g, "font-style") == "italic":
            env.append("i")
        u = s._prop(nombre, g, "text-underline-style")
        if u and u != "none":
            env.append("u")
        lt = s._prop(nombre, g, "text-line-through-style")
        if lt and lt != "none":
            env.append("s")
        pos = s._prop(nombre, g, "text-position") or ""
        if pos.startswith("super") or pos.startswith("33%"):
            env.append("sup")
        elif pos.startswith("sub") or pos.startswith("-33%"):
            env.append("sub")
        c = color_hex(s._prop(nombre, g, "color"))
        if c and c != "000000":
            est["color"] = "#" + c
        bg = color_hex(s._prop(nombre, g, "background-color"))
        if bg:
            est["background-color"] = "#" + bg
        f = s._prop(nombre, g, "font-name") or s._prop(nombre, g, "font-family")
        if f:
            est["font-family"] = f.strip("'\"")
        sz = s._prop(nombre, g, "font-size")
        if sz and a_puntos(sz):
            est["font-size"] = _fmt(a_puntos(sz)) + "pt"
        return est, env

    def _estilo_parrafo(s, nombre):
        est = {}
        g = "paragraph-properties"
        al = s._prop(nombre, g, "text-align")
        if al in ("center", "right", "end", "justify"):
            est["text-align"] = "right" if al == "end" else al
        for css, attr in (("margin-left", "margin-left"), ("text-indent", "text-indent"), ("margin-top", "margin-top"),
                          ("margin-bottom", "margin-bottom")):
            v = a_puntos(s._prop(nombre, g, attr) or "")
            if v:
                est[css] = _fmt(v) + "pt"
        lh = s._prop(nombre, g, "line-height")
        if lh and lh.endswith("%"):
            try:
                est["line-height"] = _fmt(float(lh[:-1]) / 100)
            except ValueError:
                pass
        return est

    def html(s):
        cuerpo = s.raiz.find(f"{_O['office']}body/{_O['office']}text")
        out = []
        if cuerpo is not None:
            s._bloques(cuerpo, out, None)
        return "".join(out)

    def _bloques(s, padre, out, estilo_lista, nivel=1):
        for e in padre:
            t = e.tag
            if t in (_O["text"] + "p", _O["text"] + "h"):
                sid = e.get(_O["text"] + "style-name")
                if s._prop(sid, "paragraph-properties", "break-before") == "page" and out:
                    out.append('<hr class="doc-salto">')
                if t == _O["text"] + "h":
                    tag, clase = "h" + str(min(6, max(1, _int(e.get(_O["text"] + "outline-level"), 1)))), ""
                else:
                    n = s._nombre(sid).lower()
                    tag, clase = "p", ""
                    m = re.match(r"^(heading|t[ií]tulo|encabezado)\s*([1-6])$", n)
                    if m:
                        tag = "h" + m.group(2)
                    elif n in ("title", "título", "titulo"):
                        clase = "doc-titulo"
                    elif n in ("subtitle", "subtítulo", "subtitulo"):
                        clase = "doc-subtitulo"
                    elif n in ("quotations", "cita", "citas", "quote"):
                        tag = "blockquote"
                    elif n in ("preformatted text", "texto preformateado"):
                        tag = "pre"
                est = s._estilo_parrafo(sid)
                attrs = (f' class="{clase}"' if clase else "") + (f' style="{_a(_css(est))}"' if est else "")
                interior = s._inline(e)
                out.append(f"<{tag}{attrs}>{interior or '<br>'}</{tag}>")
            elif t == _O["text"] + "list":
                nombre = e.get(_O["text"] + "style-name") or estilo_lista
                tag = s.listas.get(nombre, {}).get(nivel, "ul")
                out.append(f"<{tag}>")
                for it in e:
                    if it.tag in (_O["text"] + "list-item", _O["text"] + "list-header"):
                        sub = []
                        for x in it:
                            if x.tag == _O["text"] + "list":
                                s._bloques([x], sub, nombre, nivel + 1)
                            elif x.tag in (_O["text"] + "p", _O["text"] + "h"):
                                sub.append(s._inline(x))
                            else:
                                s._bloques([x], sub, nombre, nivel)
                        out.append("<li>" + "".join(sub) + "</li>")
                out.append(f"</{tag}>")
            elif t == _O["table"] + "table":
                out.append(s._tabla(e))
            elif t == _O["text"] + "section":
                s._bloques(e, out, estilo_lista, nivel)

    def _inline(s, n):
        out = [_html.escape(n.text or "", quote=False)]
        for h in n:
            t = h.tag
            if t == _O["text"] + "span":
                est, env = s._estilo_texto(h.get(_O["text"] + "style-name"))
                x = s._inline(h)
                for tag in reversed(env):
                    x = f"<{tag}>{x}</{tag}>"
                if est:
                    x = f'<span style="{_a(_css(est))}">{x}</span>'
                out.append(x)
            elif t == _O["text"] + "s":
                out.append("&nbsp;" * max(1, _int(h.get(_O["text"] + "c"), 1)))
            elif t == _O["text"] + "tab":
                out.append("&emsp;")
            elif t == _O["text"] + "line-break":
                out.append("<br>")
            elif t == _O["text"] + "a":
                href = h.get(_O["xlink"] + "href") or ""
                x = s._inline(h)
                out.append(f'<a href="{_a(href)}">{x}</a>' if re.match(r"^(https?:|mailto:|#)", href, re.I) else x)
            elif t == _O["draw"] + "frame":
                out.append(s._marco(h))
            elif t in (_O["text"] + "note", _O["office"] + "annotation"):
                pass
            elif t == _O["text"] + "soft-page-break":
                pass
            else:
                out.append(s._inline(h))
            out.append(_html.escape(h.tail or "", quote=False))
        return "".join(out)

    def _marco(s, f):
        im = f.find(_O["draw"] + "image")
        if im is None:
            return ""
        ruta = (im.get(_O["xlink"] + "href") or "").lstrip("./")
        mime = _MIME.get(Path(ruta).suffix.lower())
        if not mime or mime in ("image/emf", "image/wmf", "image/tiff"):
            return ""
        try:
            datos = s.z.read(ruta)
        except KeyError:
            return ""
        w, h = a_puntos(f.get(_O["svg"] + "width") or ""), a_puntos(f.get(_O["svg"] + "height") or "")
        attrs = f' src="data:{mime};base64,{base64.b64encode(datos).decode("ascii")}"'
        if w:
            attrs += f' width="{int(w / 0.75)}"'
        if h:
            attrs += f' height="{int(h / 0.75)}"'
        return f"<img{attrs}>"

    def _tabla(s, t):
        out = ['<table style="border-collapse: collapse; width: 100%">']
        for tr in t.iter(_O["table"] + "table-row"):
            out.append("<tr>")
            for c in tr:
                if c.tag != _O["table"] + "table-cell":
                    continue
                attrs = ""
                cs, rs = _int(c.get(_O["table"] + "number-columns-spanned"), 1), _int(c.get(_O["table"] + "number-rows-spanned"), 1)
                if cs and cs > 1:
                    attrs += f' colspan="{cs}"'
                if rs and rs > 1:
                    attrs += f' rowspan="{rs}"'
                sub = []
                s._bloques(c, sub, None)
                out.append(f"<td{attrs}>{''.join(sub) or '<p><br></p>'}</td>")
            out.append("</tr>")
        out.append("</table>")
        return "".join(out)


def odt_a_html(datos):
    d = _Odt(datos)
    return {"html": d.html(), "pagina": d.pag, "avisos": sorted(d.avisos)}


# ══ abrir: RTF ═════════════════════════════════════════════════════════════

_RTF_SALTEAR = {"fonttbl", "colortbl", "stylesheet", "info", "pict", "header", "footer", "headerl", "headerr",
                "headerf", "footerl", "footerr", "footerf", "fldinst", "listtable", "listoverridetable",
                "rsidtbl", "generator", "xmlnstbl", "themedata", "colorschememapping", "latentstyles",
                "datastore", "pgdsctbl", "object", "footnote", "annotation", "bkmkstart", "bkmkend", "revtbl",
                "filetbl", "nonshppict", "shp", "shpinst", "mmathPr", "wgrffmtfilter", "listtext", "pntext"}


def rtf_a_html(datos):
    texto = datos.decode("latin-1")
    if not texto.lstrip().startswith("{\\rtf"):
        raise DocumentoIlegible("no es un RTF")
    cp = "cp1252"
    m = re.search(r"\\ansicpg(\d+)", texto[:2000])
    if m:
        cp = "cp" + m.group(1)
        try:
            "a".encode(cp)
        except LookupError:
            cp = "cp1252"
    fuentes, colores = {}, []
    mf = re.search(r"\{\\fonttbl(.*?)\}\s*(?:\{\\colortbl|\{\\stylesheet|\{\\\*|\\)", texto, re.S)
    if mf:
        for n, nombre in re.findall(r"\\f(\d+)[^ ;{}]*(?:\\[a-z]+-?\d* ?)*\s*([^;{}\\]+);", mf.group(1)):
            fuentes[n] = nombre.strip()
    mc = re.search(r"\{\\colortbl\s*;?(.*?)\}", texto, re.S)
    if mc:
        colores.append(None)
        for r_, g_, b_ in re.findall(r"\\red(\d+)\\green(\d+)\\blue(\d+);", mc.group(1)):
            colores.append("%02X%02X%02X" % (int(r_), int(g_), int(b_)))

    tok = re.compile(r"\\([a-zA-Z]+)(-?\d+)? ?|\\'([0-9a-fA-F]{2})|\\(.)|([{}])|(\r\n|\r|\n)|([^\\{}\r\n]+)")
    pila = []
    est = {"b": False, "i": False, "u": False, "s": False, "sup": False, "sub": False, "fs": None, "f": None,
           "cf": None, "saltar": False, "uc": 1}
    par = {"al": None, "li": 0, "fi": 0, "intbl": False}
    parrafos = []        # (par dict, [runs]) o ("celda"/"fila")
    runs = []
    saltear_u = 0
    bytes_pend = bytearray()

    def volcar_bytes():
        if bytes_pend:
            agregar(bytes_pend.decode(cp, errors="replace"))
            bytes_pend.clear()

    def agregar(t):
        if est["saltar"] or not t:
            return
        if runs and runs[-1][0] == est:
            runs[-1] = (runs[-1][0], runs[-1][1] + t)
        else:
            runs.append((dict(est), t))

    def fin_parrafo():
        volcar_bytes()
        parrafos.append(("p", dict(par), list(runs)))
        runs.clear()

    for m in tok.finditer(texto):
        palabra, num, hexa, simbolo, llave, nl, txt = m.groups()
        if hexa is not None:
            if saltear_u:
                saltear_u -= 1
                continue
            bytes_pend.append(int(hexa, 16))
            continue
        volcar_bytes()
        if llave == "{":
            pila.append(dict(est))
            continue
        if llave == "}":
            if pila:
                est = pila.pop()
            continue
        if nl:
            continue
        if txt is not None:
            if saltear_u:
                n = min(saltear_u, len(txt))
                txt = txt[n:]
                saltear_u -= n
            agregar(txt)
            continue
        if simbolo is not None:
            if simbolo == "*":
                est["saltar"] = True
            elif simbolo in "\\{}":
                agregar(simbolo)
            elif simbolo == "~":
                agregar("\u00a0")
            elif simbolo == "_":
                agregar("\u2011")
            continue
        p = palabra
        n = int(num) if num is not None else None
        if p in _RTF_SALTEAR:
            est["saltar"] = True
        elif p == "par" or p == "sect":
            fin_parrafo()
        elif p == "page":
            fin_parrafo()
            parrafos.append(("salto",))
        elif p == "line":
            agregar("\n")
        elif p == "tab":
            agregar("\t")
        elif p == "cell":
            fin_parrafo()
            parrafos.append(("celda",))
        elif p == "row":
            parrafos.append(("fila",))
        elif p == "pard":
            par = {"al": None, "li": 0, "fi": 0, "intbl": False}
        elif p == "intbl":
            par["intbl"] = True
        elif p in ("ql", "qc", "qr", "qj"):
            par["al"] = {"ql": None, "qc": "center", "qr": "right", "qj": "justify"}[p]
        elif p == "li":
            par["li"] = n or 0
        elif p == "fi":
            par["fi"] = n or 0
        elif p == "plain":
            for k in ("b", "i", "u", "s", "sup", "sub"):
                est[k] = False
            est["fs"] = est["f"] = est["cf"] = None
        elif p in ("b", "i", "strike"):
            est["s" if p == "strike" else p] = n != 0
        elif p == "ul":
            est["u"] = n != 0
        elif p == "ulnone":
            est["u"] = False
        elif p == "super":
            est["sup"] = True
        elif p == "sub":
            est["sub"] = True
        elif p == "nosupersub":
            est["sup"] = est["sub"] = False
        elif p == "fs":
            est["fs"] = n
        elif p == "f":
            est["f"] = str(n)
        elif p == "cf":
            est["cf"] = n
        elif p == "uc":
            est["uc"] = n or 0
        elif p == "u":
            v = n if n is not None and n >= 0 else (n or 0) + 65536
            agregar(chr(v))
            saltear_u = est["uc"]
        elif p in ("emdash", "endash", "lquote", "rquote", "ldblquote", "rdblquote", "bullet"):
            agregar({"emdash": "—", "endash": "–", "lquote": "‘", "rquote": "’", "ldblquote": "“",
                     "rdblquote": "”", "bullet": "•"}[p])
    volcar_bytes()
    if runs:
        fin_parrafo()

    def run_html(e, t):
        x = _html.escape(t, quote=False).replace("\n", "<br>").replace("\t", "&emsp;")
        for k in ("sub", "sup", "s", "u", "i", "b"):
            if e[k]:
                x = f"<{k}>{x}</{k}>"
        css = {}
        if e["fs"]:
            css["font-size"] = _fmt(e["fs"] / 2) + "pt"
        if e["f"] and e["f"] in fuentes:
            css["font-family"] = fuentes[e["f"]]
        if e["cf"] and e["cf"] < len(colores) and colores[e["cf"]] and colores[e["cf"]] != "000000":
            css["color"] = "#" + colores[e["cf"]]
        return f'<span style="{_a(_css(css))}">{x}</span>' if css else x

    def p_html(pp, rs):
        css = {}
        if pp["al"]:
            css["text-align"] = pp["al"]
        if pp["li"]:
            css["margin-left"] = _fmt(pp["li"] / 20) + "pt"
        if pp["fi"]:
            css["text-indent"] = _fmt(pp["fi"] / 20) + "pt"
        cont = "".join(run_html(e, t) for e, t in rs)
        return f'<p{" style=" + chr(34) + _a(_css(css)) + chr(34) if css else ""}>{cont or "<br>"}</p>'

    out, filas, celdas, celda = [], [], [], []

    def cerrar_tabla():
        if celdas:
            filas.append("<tr>" + "".join(celdas) + "</tr>")
            celdas.clear()
        if filas:
            out.append('<table style="border-collapse: collapse; width: 100%">' + "".join(filas) + "</table>")
            filas.clear()

    for item in parrafos:
        if item[0] == "p":
            _, pp, rs = item
            if pp["intbl"]:
                celda.append(p_html(pp, rs))
            else:
                cerrar_tabla()
                out.append(p_html(pp, rs))
        elif item[0] == "celda":
            celdas.append("<td>" + ("".join(celda) or "<p><br></p>") + "</td>")
            celda = []
        elif item[0] == "fila":
            filas.append("<tr>" + "".join(celdas) + "</tr>")
            celdas.clear()
        elif item[0] == "salto":
            cerrar_tabla()
            out.append('<hr class="doc-salto">')
    cerrar_tabla()
    # quitar el último párrafo vacío que deja el \par final
    while out and out[-1] == "<p><br></p>":
        out.pop()
    return {"html": "".join(out), "pagina": dict(PAGINA), "avisos": []}


# ══ abrir: Markdown y texto ════════════════════════════════════════════════

def _md_inline(t):
    t = _html.escape(t, quote=False)
    t = re.sub(r"`([^`]+)`", r"<code>\1</code>", t)
    t = re.sub(r"\*\*(.+?)\*\*|__(.+?)__", lambda m: "<b>" + (m.group(1) or m.group(2)) + "</b>", t)
    t = re.sub(r"(?<![*\w])\*(?!\s)(.+?)(?<!\s)\*(?!\*)|(?<![\w_])_(?!\s)(.+?)(?<!\s)_(?![\w_])",
               lambda m: "<i>" + (m.group(1) or m.group(2)) + "</i>", t)
    t = re.sub(r"~~(.+?)~~", r"<s>\1</s>", t)

    def link(m):
        href = _html.unescape(m.group(2))
        if re.match(r"^(https?:|mailto:|#)", href, re.I):
            return f'<a href="{_a(href)}">{m.group(1)}</a>'
        return m.group(1)
    return re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", link, t)


def md_a_html(texto):
    out, lista, parrafo, en_codigo, codigo = [], [], [], False, []

    def cerrar_parrafo():
        if parrafo:
            out.append("<p>" + "<br>".join(_md_inline(x) for x in parrafo) + "</p>")
            parrafo.clear()

    def cerrar_listas(hasta=0):
        while len(lista) > hasta:
            out.append(f"</li></{lista.pop()[0]}>")

    for renglon in texto.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if renglon.strip().startswith("```"):
            if en_codigo:
                out.append("<pre>" + _html.escape("\n".join(codigo), quote=False) + "</pre>")
                codigo, en_codigo = [], False
            else:
                cerrar_parrafo()
                cerrar_listas()
                en_codigo = True
            continue
        if en_codigo:
            codigo.append(renglon)
            continue
        if not renglon.strip():
            cerrar_parrafo()
            cerrar_listas()
            continue
        m = re.match(r"^(#{1,6})\s+(.*?)\s*#*\s*$", renglon)
        if m:
            cerrar_parrafo()
            cerrar_listas()
            n = len(m.group(1))
            out.append(f"<h{n}>{_md_inline(m.group(2))}</h{n}>")
            continue
        if re.match(r"^\s*(-{3,}|\*{3,}|_{3,})\s*$", renglon):
            cerrar_parrafo()
            cerrar_listas()
            out.append("<hr>")
            continue
        m = re.match(r"^(\s*)([-*+]|\d+[.)])\s+(.*)$", renglon)
        if m:
            cerrar_parrafo()
            nivel = len(m.group(1).replace("\t", "    ")) // 2 + 1
            tag = "ol" if m.group(2)[0].isdigit() else "ul"
            cerrar_listas(nivel)
            if len(lista) == nivel and lista[-1][0] != tag:
                cerrar_listas(nivel - 1)
            if len(lista) == nivel:
                out.append("</li><li>")
            while len(lista) < nivel:
                out.append(f"<{tag}><li>")
                lista.append((tag, len(lista) + 1))
            out.append(_md_inline(m.group(3)))
            continue
        m = re.match(r"^>\s?(.*)$", renglon)
        if m:
            cerrar_parrafo()
            cerrar_listas()
            out.append(f"<blockquote>{_md_inline(m.group(1))}</blockquote>")
            continue
        cerrar_listas()
        parrafo.append(renglon.strip())
    if en_codigo:
        out.append("<pre>" + _html.escape("\n".join(codigo), quote=False) + "</pre>")
    cerrar_parrafo()
    cerrar_listas()
    return "".join(out)


def txt_a_html(texto):
    renglones = texto.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    while renglones and not renglones[-1].strip():
        renglones.pop()
    return "".join(f"<p>{_html.escape(r, quote=False) or '<br>'}</p>" for r in renglones)


def _decodificar(datos):
    t = datos.decode("utf-8-sig", errors="replace")
    if "\ufffd" in t:
        t = datos.decode("cp1252", errors="replace")
    return t


def planilla_a_html(hojas):
    out = []
    for h in hojas:
        if not h.get("filas"):
            continue
        if len(hojas) > 1:
            out.append(f"<h2>{_html.escape(h.get('nombre') or '')}</h2>")
        out.append('<table style="border-collapse: collapse; width: 100%">')
        for f in h["filas"]:
            out.append("<tr>" + "".join(f"<td>{_html.escape(str(c), quote=False) or '<br>'}</td>" for c in f) + "</tr>")
        out.append("</table>")
    return "".join(out)


# ══ la entrada: abrir ══════════════════════════════════════════════════════

def leer(ruta):
    """{name, path, formato, html, pagina, avisos} o {error}."""
    p = Path(ruta)
    ext = p.suffix.lower()
    tipo = EXT_ABRIR.get(ext)
    if not tipo:
        return {"error": f"{p.name}: el editor de documentos abre Word, OpenDocument, RTF, HTML, Markdown y texto"}
    try:
        if p.stat().st_size > TOPE_BYTES:
            return {"error": f"{p.name} pesa más de 60 MB"}
        datos = p.read_bytes()
    except OSError as e:
        return {"error": f"No pude abrir {p.name}: {e}"}
    try:
        r = de_bytes(tipo, ext, datos)
    except DocumentoIlegible as e:
        return {"error": f"No pude leer {p.name}: {e}"}
    except Exception as e:  # un archivo raro no tumba la ventana
        return {"error": f"No pude leer {p.name}: está dañado o no es lo que dice ({type(e).__name__})"}
    r.update({"name": p.name, "path": str(p), "formato": tipo})
    return r


def de_bytes(tipo, ext, datos):
    import oficina_archivo as O
    avisos = []
    if tipo in ("docx", "doc") and datos[:2] == b"PK":
        r = docx_a_html(datos)
    elif tipo in ("docx", "doc") and O.es_compuesto(datos):
        try:
            parrafos = O.doc_a_parrafos(datos)
        except O.ArchivoIlegible as e:
            raise DocumentoIlegible(str(e))
        while parrafos and not parrafos[-1]["texto"].strip():
            parrafos.pop()
        r = {"html": "".join(f"<p>{_html.escape(x['texto'], quote=False).replace(chr(10), '<br>').replace(chr(9), '&emsp;') or '<br>'}</p>" for x in parrafos),
             "pagina": dict(PAGINA), "avisos": ["es un Word 97-2003 (.doc): se abrió el texto, sin negritas, tablas ni imágenes. "
                                                 "Guardalo como .docx para no perder lo que le agregues"]}
    elif tipo in ("docx", "doc"):
        if datos.lstrip()[:5] == b"{\\rtf":
            r = rtf_a_html(datos)
        else:
            raise DocumentoIlegible("no es un documento de Word")
    elif tipo == "odt":
        r = odt_a_html(datos)
    elif tipo == "rtf":
        r = rtf_a_html(datos)
    elif tipo == "html":
        r = {"html": limpiar_html(_decodificar(datos)), "pagina": dict(PAGINA), "avisos": []}
    elif tipo == "md":
        r = {"html": md_a_html(_decodificar(datos)), "pagina": dict(PAGINA), "avisos": []}
    elif tipo == "txt":
        r = {"html": txt_a_html(_decodificar(datos)), "pagina": dict(PAGINA), "avisos": []}
    elif tipo == "planilla":
        try:
            hojas = O.leer(ext, datos)["hojas"]
        except O.ArchivoIlegible as e:
            raise DocumentoIlegible(str(e))
        r = {"html": planilla_a_html(hojas), "pagina": dict(PAGINA), "avisos": []}
    else:
        raise DocumentoIlegible("formato desconocido")
    r["html"] = limpiar_html(r["html"]) or "<p><br></p>"
    r["avisos"] = list(r.get("avisos") or []) + avisos
    return r


# ══ guardar: el modelo intermedio (bloques y tramos) ══════════════════════

def _pagina_valida(p):
    out = dict(PAGINA)
    for k in out:
        v = (p or {}).get(k)
        if k == "fuente":
            if isinstance(v, str) and re.fullmatch(r"[\w .\-]{1,60}", v):
                out[k] = v.strip()
        else:
            try:
                f = float(v)
                if 0 <= f <= 5000:
                    out[k] = f
            except (TypeError, ValueError):
                pass
    return out


def _formato_de(n, fmt):
    """El formato de texto que agrega el nodo n a fmt."""
    f = dict(fmt)
    t = n.tag
    if t in ("b", "strong"):
        f["b"] = True
    elif t in ("i", "em"):
        f["i"] = True
    elif t in ("u", "ins"):
        f["u"] = True
    elif t in ("s", "strike", "del"):
        f["s"] = True
    elif t == "sup":
        f["va"] = "sup"
    elif t == "sub":
        f["va"] = "sub"
    elif t == "code":
        f["fuente"] = "Courier New"
    elif t == "mark":
        f["fondo"] = "FFFF00"
    elif t == "a" and n.attrs.get("href"):
        f["href"] = n.attrs["href"]
    elif t == "font":
        if color_hex(n.attrs.get("color")):
            f["color"] = color_hex(n.attrs.get("color"))
        if n.attrs.get("face"):
            f["fuente"] = n.attrs["face"].split(",")[0].strip(" '\"")
        tam = {"1": 7.5, "2": 10, "3": 12, "4": 13.5, "5": 18, "6": 24, "7": 36}.get(n.attrs.get("size", ""))
        if tam:
            f["tam"] = tam
    est = n.estilo()
    if est:
        fw = est.get("font-weight", "")
        if fw in ("bold", "bolder") or (fw.isdigit() and int(fw) >= 600):
            f["b"] = True
        elif fw in ("normal", "400", "lighter"):
            f["b"] = False
        if est.get("font-style") == "italic":
            f["i"] = True
        elif est.get("font-style") == "normal":
            f["i"] = False
        td = est.get("text-decoration", "") + " " + est.get("text-decoration-line", "")
        if "underline" in td:
            f["u"] = True
        if "line-through" in td:
            f["s"] = True
        if color_hex(est.get("color")):
            f["color"] = color_hex(est.get("color"))
        bg = color_hex(est.get("background-color") or est.get("background", "").split(" ")[0])
        if bg:
            f["fondo"] = bg
        if est.get("font-family"):
            f["fuente"] = est["font-family"].split(",")[0].strip(" '\"")
        if est.get("font-size"):
            tam = {"xx-small": 7, "x-small": 7.5, "small": 10, "medium": 12, "large": 13.5, "x-large": 18,
                   "xx-large": 24}.get(est["font-size"]) or a_puntos(est["font-size"], f.get("tam") or 11)
            if tam and 1 <= tam <= 400:
                f["tam"] = round(tam * 2) / 2
        va = est.get("vertical-align")
        if va in ("super", "sub"):
            f["va"] = va
    return f


def _parrafo_de(n):
    est = n.estilo()
    p = {}
    al = est.get("text-align") or n.attrs.get("align")
    if al in ("center", "right", "justify"):
        p["al"] = al
    for k, css in (("izq", "margin-left"), ("sangria", "text-indent"), ("antes", "margin-top"), ("despues", "margin-bottom")):
        v = a_puntos(est.get(css, ""))
        if v is not None:
            p[k] = v
    if est.get("padding-left") and "izq" not in p:
        v = a_puntos(est["padding-left"])
        if v:
            p["izq"] = v
    lh = est.get("line-height", "")
    if lh:
        if re.fullmatch(r"[\d.]+", lh):
            p["linea"] = float(lh)
        elif lh.endswith("%"):
            try:
                p["linea"] = float(lh[:-1]) / 100
            except ValueError:
                pass
        else:
            v = a_puntos(lh)
            if v:
                p["linea_pt"] = v
    bg = color_hex(est.get("background-color"))
    if bg:
        p["fondo"] = bg
    return p


class _Bloques:
    """El árbol HTML → [bloque]: {"tipo": "p", "estilo": "h1"…, "par": {...},
    "tramos": [{"t": texto, "f": formato} | {"img": data-uri, "w", "h"} | {"br": True}],
    "lista": [(tag, num_lista)…]} | {"tipo": "tabla", ...} | {"tipo": "salto"}."""

    def __init__(s):
        s.n_lista = 0

    def de(s, raiz):
        out = []
        s._bloques(raiz.hijos, out, {}, [], None)
        return out

    def _nuevo(s, estilo, par, lista):
        return {"tipo": "p", "estilo": estilo, "par": dict(par), "tramos": [], "lista": list(lista)}

    def _bloques(s, hijos, out, par, lista, estilo):
        actual = None
        for h in hijos:
            t = h.tag
            if t == "#texto" or t not in _BLOQUES:
                if t == "#texto" and not h.texto.strip() and actual is None:
                    continue
                if actual is None:
                    actual = s._nuevo(estilo or "p", par, lista)
                    out.append(actual)
                s._inline(h, actual["tramos"], {})
                continue
            actual = None
            if t == "hr":
                out.append({"tipo": "salto"} if "doc-salto" in h.attrs.get("class", "") else {"tipo": "linea"})
            elif t in ("ul", "ol"):
                s.n_lista += 1
                inicio = _int(h.attrs.get("start"))
                tipo_ol = h.attrs.get("type") if t == "ol" else None
                esta = lista + [(t, s.n_lista, tipo_ol, inicio)]      # antes de las listas de adentro
                for li in h.hijos:
                    if li.tag == "li":
                        primero = len(out)
                        s._bloques(li.hijos, out, {**par, **_parrafo_de(li)}, esta, estilo)
                        if len(out) == primero:
                            out.append(s._nuevo(estilo or "p", par, esta))
                        # sólo el primer párrafo del ítem lleva la viñeta
                        for k, b in enumerate(out[primero:]):
                            if b.get("tipo") == "p" and k > 0 and b["lista"] == esta:
                                b["continua"] = True
                    elif li.tag in ("ul", "ol"):
                        s._bloques([li], out, par, esta, estilo)
            elif t == "table":
                out.append(s._tabla(h))
            elif t in ("p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "div", "li", "dd", "dt",
                       "figure", "figcaption", "caption"):
                clase = h.attrs.get("class", "")
                est = t if t in ("h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre") else (
                    "titulo" if "doc-titulo" in clase else "subtitulo" if "doc-subtitulo" in clase else estilo or "p")
                p2 = {**par, **_parrafo_de(h)}
                if any(x.tag in _BLOQUES and x.tag not in ("br",) for x in h.hijos):
                    s._bloques(h.hijos, out, p2, lista, est)
                else:
                    b = s._nuevo(est, p2, lista)
                    for x in h.hijos:
                        s._inline(x, b["tramos"], {}, pre=(t == "pre"))
                    out.append(b)
            elif t in ("thead", "tbody", "tfoot", "tr", "td", "th", "dl"):
                s._bloques(h.hijos, out, par, lista, estilo)

    def _inline(s, n, tramos, fmt, pre=False):
        if n.tag == "#texto":
            t = n.texto if pre else re.sub(r"[ \t\r\n]+", " ", n.texto)
            if t:
                if pre and "\n" in t:
                    partes = t.split("\n")
                    for k, x in enumerate(partes):
                        if k:
                            tramos.append({"br": True})
                        if x:
                            tramos.append({"t": x, "f": fmt})
                else:
                    tramos.append({"t": t, "f": fmt})
            return
        if n.tag == "br":
            tramos.append({"br": True})
            return
        if n.tag == "img":
            src = n.attrs.get("src", "")
            if _IMG_OK.match(src):
                est = n.estilo()
                w = a_puntos(est.get("width", "")) or (_int(n.attrs.get("width")) or 0) * 0.75
                h = a_puntos(est.get("height", "")) or (_int(n.attrs.get("height")) or 0) * 0.75
                tramos.append({"img": src, "w": w or None, "h": h or None})
            return
        f = _formato_de(n, fmt)
        for h in n.hijos:
            s._inline(h, tramos, f, pre)

    def _tabla(s, t):
        filas = []
        def juntar(n):
            for h in n.hijos:
                if h.tag == "tr":
                    filas.append(h)
                elif h.tag in ("thead", "tbody", "tfoot"):
                    juntar(h)
        juntar(t)
        ocupado = {}        # (fila, col) → True
        out_filas = []
        ncols = 0
        for i, tr in enumerate(filas):
            col = 0
            celdas = []
            for td in tr.hijos:
                if td.tag not in ("td", "th"):
                    continue
                while ocupado.get((i, col)):
                    celdas.append({"continua": True, "col": col, "span": ocupado[(i, col)]})
                    col += ocupado[(i, col)]
                cs = max(1, min(63, _int(td.attrs.get("colspan"), 1) or 1))
                rs = max(1, min(999, _int(td.attrs.get("rowspan"), 1) or 1))
                bloques = []
                s._bloques(td.hijos, bloques, _parrafo_de(td), [], None)
                if td.tag == "th":
                    for b in bloques:
                        for tr_ in b.get("tramos", []):
                            if "t" in tr_:
                                tr_["f"] = {**tr_["f"], "b": True}
                bg = color_hex(td.estilo().get("background-color"))
                celdas.append({"col": col, "span": cs, "rs": rs, "bloques": bloques, "fondo": bg})
                for k in range(1, rs):
                    ocupado[(i + k, col)] = cs
                col += cs
            while ocupado.get((i, col)):
                celdas.append({"continua": True, "col": col, "span": ocupado[(i, col)]})
                col += ocupado[(i, col)]
            ncols = max(ncols, col)
            out_filas.append(celdas)
        anchos = []
        for cg in t.hijos:
            if cg.tag == "colgroup":
                for c in cg.hijos:
                    if c.tag == "col":
                        m = re.match(r"\s*([\d.]+)%", c.estilo().get("width", ""))
                        anchos.append(float(m.group(1)) if m else 0)
        return {"tipo": "tabla", "filas": out_filas, "ncols": max(1, ncols), "anchos": anchos,
                "sin_bordes": "doc-sin-bordes" in t.attrs.get("class", "")}


def a_bloques(texto_html):
    return _Bloques().de(arbol(limpiar_html(texto_html)))


# ══ guardar: Word (.docx) ══════════════════════════════════════════════════

_NS_DOC = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
           'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
           'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
           'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
           'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"')
_ESTILO_W = {"h1": "Heading1", "h2": "Heading2", "h3": "Heading3", "h4": "Heading4", "h5": "Heading5",
             "h6": "Heading6", "titulo": "Title", "subtitulo": "Subtitle", "blockquote": "Quote", "pre": "Code"}


def _medidas_imagen(datos):
    """(ancho, alto) en px de un PNG, JPEG o GIF; None si no se sabe."""
    try:
        if datos[:8] == b"\x89PNG\r\n\x1a\n":
            return struct.unpack(">II", datos[16:24])
        if datos[:6] in (b"GIF87a", b"GIF89a"):
            return struct.unpack("<HH", datos[6:10])
        if datos[:2] == b"\xff\xd8":
            i = 2
            while i < len(datos) - 9:
                if datos[i] != 0xFF:
                    i += 1
                    continue
                marca = datos[i + 1]
                largo = struct.unpack(">H", datos[i + 2:i + 4])[0]
                if marca in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                    h, w = struct.unpack(">HH", datos[i + 5:i + 9])
                    return w, h
                i += 2 + largo
        if datos[:2] == b"BM":
            w, h = struct.unpack("<ii", datos[18:26])
            return w, abs(h)
    except struct.error:
        return None
    return None


class _EscritorDocx:
    def __init__(s, pagina):
        s.pag = pagina
        s.medios = []          # (nombre, bytes)
        s.rels = []            # (id, tipo, destino, externo)
        s.nums = []            # (numId, abstractId, n_lista)
        s.inicios = {}         # numId → número con que arranca
        s.n_img = 0
        s.ancho_util = pagina["ancho"] - pagina["izquierda"] - pagina["derecha"]

    def rel(s, tipo, destino, externo=False):
        rid = "rId%d" % (len(s.rels) + 10)
        s.rels.append((rid, tipo, destino, externo))
        return rid

    def rpr(s, f):
        x = []
        if f.get("estilo_car"):
            x.append(f'<w:rStyle w:val="{f["estilo_car"]}"/>')
        if f.get("fuente"):
            fu = _esc(f["fuente"], {'"': "&quot;"})
            x.append(f'<w:rFonts w:ascii="{fu}" w:hAnsi="{fu}" w:cs="{fu}"/>')
        if f.get("b"):
            x.append("<w:b/><w:bCs/>")
        if f.get("i"):
            x.append("<w:i/><w:iCs/>")
        if f.get("s"):
            x.append("<w:strike/>")
        if f.get("color"):
            x.append(f'<w:color w:val="{f["color"]}"/>')
        if f.get("tam"):
            hp = int(round(f["tam"] * 2))
            x.append(f'<w:sz w:val="{hp}"/><w:szCs w:val="{hp}"/>')
        if f.get("u"):
            x.append('<w:u w:val="single"/>')
        if f.get("fondo"):
            x.append(f'<w:shd w:val="clear" w:color="auto" w:fill="{f["fondo"]}"/>')
        if f.get("va") in ("sup", "super"):
            x.append('<w:vertAlign w:val="superscript"/>')
        elif f.get("va") == "sub":
            x.append('<w:vertAlign w:val="subscript"/>')
        return f"<w:rPr>{''.join(x)}</w:rPr>" if x else ""

    def texto(s, t):
        return _esc(t)

    def imagen(s, src, w_pt, h_pt):
        m = re.match(r"data:image/([a-z]+);base64,(.*)", src, re.S | re.I)
        if not m:
            return ""
        try:
            datos = base64.b64decode(m.group(2))
        except (ValueError, TypeError):
            return ""
        ext = {"jpeg": "jpg", "jpg": "jpg", "png": "png", "gif": "gif", "bmp": "bmp", "webp": None}.get(m.group(1).lower())
        if not ext:
            return ""          # Word no muestra WebP
        med = _medidas_imagen(datos)
        if not w_pt and not h_pt:
            w_pt, h_pt = ((med[0] * 0.75, med[1] * 0.75) if med else (300, 200))
        elif w_pt and not h_pt:
            h_pt = w_pt * (med[1] / med[0]) if med and med[0] else w_pt * 0.66
        elif h_pt and not w_pt:
            w_pt = h_pt * (med[0] / med[1]) if med and med[1] else h_pt * 1.5
        if w_pt > s.ancho_util:
            h_pt *= s.ancho_util / w_pt
            w_pt = s.ancho_util
        s.n_img += 1
        nombre = f"imagen{s.n_img}.{ext}"
        s.medios.append((nombre, datos))
        rid = s.rel("http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", "media/" + nombre)
        cx, cy = int(w_pt * 12700), int(h_pt * 12700)
        n = s.n_img
        return (f'<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/>'
                f'<wp:docPr id="{n}" name="Imagen {n}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/>'
                f'</wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
                f'<pic:pic><pic:nvPicPr><pic:cNvPr id="{n}" name="{nombre}"/><pic:cNvPicPr/></pic:nvPicPr>'
                f'<pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
                f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
                f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>'
                f'</wp:inline></w:drawing></w:r>')

    def tramos(s, tramos, base=None):
        out, link_abierto = [], None
        for tr in tramos:
            href = tr.get("f", {}).get("href") if "t" in tr else None
            if href != link_abierto:
                if link_abierto:
                    out.append("</w:hyperlink>")
                link_abierto = None
                if href:
                    if href.startswith("#"):
                        out.append(f'<w:hyperlink w:anchor="{_esc(href[1:], {chr(34): "&quot;"})}">')
                    else:
                        rid = s.rel("http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", href, True)
                        out.append(f'<w:hyperlink r:id="{rid}">')
                    link_abierto = href
            if "img" in tr:
                out.append(s.imagen(tr["img"], tr.get("w"), tr.get("h")))
            elif tr.get("br"):
                out.append("<w:r><w:br/></w:r>")
            elif "t" in tr:
                f = dict(base or {}, **tr["f"])
                if f.get("href") and "color" not in tr["f"]:
                    f["estilo_car"] = "Hyperlink"
                partes = tr["t"].split("\u2003")     # el tab de Word, que al abrir quedó como &emsp;
                for k, x in enumerate(partes):
                    if k:
                        out.append(f"<w:r>{s.rpr(f)}<w:tab/></w:r>")
                    if x:
                        out.append(f'<w:r>{s.rpr(f)}<w:t xml:space="preserve">{s.texto(x)}</w:t></w:r>')
        if link_abierto:
            out.append("</w:hyperlink>")
        return "".join(out)

    def num(s, tag, n_lista, tipo, inicio):
        for numid, abst, clave in s.nums:
            if clave == n_lista:
                return numid
        abst = 0 if tag == "ul" else {"a": 2, "A": 3, "i": 4, "I": 5}.get(tipo or "1", 1)
        numid = len(s.nums) + 1
        s.nums.append((numid, abst, n_lista))
        if inicio and inicio > 1:
            s.inicios[numid] = inicio
        return numid

    def ppr(s, b):
        x = []
        est = _ESTILO_W.get(b.get("estilo"))
        if b.get("lista") and not est:
            est = "ListParagraph"
        if est:
            x.append(f'<w:pStyle w:val="{est}"/>')
        if b.get("salto_antes"):
            x.append("<w:pageBreakBefore/>")
        if b.get("lista") and not b.get("continua"):
            tag, n_lista, tipo, inicio = b["lista"][-1]
            numid = s.num(tag, n_lista, tipo, inicio)
            x.append(f'<w:numPr><w:ilvl w:val="{min(8, len(b["lista"]) - 1)}"/><w:numId w:val="{numid}"/></w:numPr>')
        p = b.get("par", {})
        if p.get("fondo"):
            x.append(f'<w:shd w:val="clear" w:color="auto" w:fill="{p["fondo"]}"/>')
        sp = []
        if p.get("antes") is not None:
            sp.append(f'w:before="{int(p["antes"] * 20)}"')
        if p.get("despues") is not None:
            sp.append(f'w:after="{int(p["despues"] * 20)}"')
        if p.get("linea"):
            sp.append(f'w:line="{int(p["linea"] * 240)}" w:lineRule="auto"')
        elif p.get("linea_pt"):
            sp.append(f'w:line="{int(p["linea_pt"] * 20)}" w:lineRule="atLeast"')
        if sp:
            x.append(f"<w:spacing {' '.join(sp)}/>")
        ind = []
        nivel = len(b.get("lista") or [])
        izq = p.get("izq")
        if nivel and b.get("continua"):        # la sangría de un ítem la da la numeración
            ind.append(f'w:left="{720 * nivel}"')
        if izq and not nivel:
            ind.append(f'w:left="{int(izq * 20)}"')
        if p.get("sangria") and not nivel:
            v = int(p["sangria"] * 20)
            ind.append(f'w:firstLine="{v}"' if v > 0 else f'w:hanging="{-v}"')
        if ind:
            x.append(f"<w:ind {' '.join(ind)}/>")
        if p.get("al"):
            x.append(f'<w:jc w:val="{ {"center": "center", "right": "right", "justify": "both"}[p["al"]] }"/>')
        return f"<w:pPr>{''.join(x)}</w:pPr>" if x else ""

    def bloques(s, bloques, en_celda=False):
        out = []
        salto = False
        for b in bloques:
            if b["tipo"] == "salto":
                salto = True
                continue
            if b["tipo"] == "linea":
                out.append('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>')
                continue
            if b["tipo"] == "tabla":
                if salto:
                    out.append('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
                    salto = False
                out.append(s.tabla(b))
                continue
            if salto:
                b = dict(b, salto_antes=True)
                salto = False
            base = {"fuente": "Courier New"} if b.get("estilo") == "pre" else None
            out.append(f"<w:p>{s.ppr(b)}{s.tramos(b['tramos'], base)}</w:p>")
        if salto:
            out.append('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
        if en_celda and (not out or out[-1].startswith("<w:tbl")):
            out.append("<w:p/>")
        return "".join(out)

    def tabla(s, t):
        n = t["ncols"]
        ancho = int(s.ancho_util * 20)
        anchos = t.get("anchos") or []
        if len(anchos) == n and sum(anchos) > 0:
            cols = [max(1, int(ancho * a / sum(anchos))) for a in anchos]
        else:
            cols = [max(1, ancho // n)] * n
        estilo = "TableNormal" if t.get("sin_bordes") else "TablaConBordes"
        out = [f'<w:tbl><w:tblPr><w:tblStyle w:val="{estilo}"/><w:tblW w:w="5000" w:type="pct"/>'
               '<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/>'
               '</w:tblPr><w:tblGrid>' + "".join(f'<w:gridCol w:w="{c}"/>' for c in cols) + "</w:tblGrid>"]
        for fila in t["filas"]:
            out.append("<w:tr>")
            usadas = 0
            for c in fila:
                span = c.get("span", 1)
                col = sum(cols[c.get("col", usadas):c.get("col", usadas) + span]) or cols[0] * span
                usadas += span
                tc = [f'<w:tcW w:w="{col}" w:type="dxa"/>']
                if span > 1:
                    tc.append(f'<w:gridSpan w:val="{span}"/>')
                if c.get("continua"):
                    tc.append("<w:vMerge/>")
                    out.append(f"<w:tc><w:tcPr>{''.join(tc)}</w:tcPr><w:p/></w:tc>")
                    continue
                if c.get("rs", 1) > 1:
                    tc.append('<w:vMerge w:val="restart"/>')
                if c.get("fondo"):
                    tc.append(f'<w:shd w:val="clear" w:color="auto" w:fill="{c["fondo"]}"/>')
                out.append(f"<w:tc><w:tcPr>{''.join(tc)}</w:tcPr>{s.bloques(c['bloques'], True) or '<w:p/>'}</w:tc>")
            for k in range(usadas, n):       # filas cortas: Word quiere la grilla completa
                out.append(f'<w:tc><w:tcPr><w:tcW w:w="{cols[k]}" w:type="dxa"/></w:tcPr><w:p/></w:tc>')
            out.append("</w:tr>")
        out.append("</w:tbl>")
        return "".join(out)


def _estilos_docx(p):
    fu = _esc(p["fuente"], {'"': "&quot;"})
    tam = int(round(p["tamano"] * 2))

    def titulo(sid, nombre, nivel, hp, color="1F3864"):
        return (f'<w:style w:type="paragraph" w:styleId="{sid}"><w:name w:val="{nombre}"/><w:basedOn w:val="Normal"/>'
                f'<w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/>'
                f'<w:spacing w:before="{240 if nivel < 3 else 160}" w:after="80"/><w:outlineLvl w:val="{nivel - 1}"/></w:pPr>'
                f'<w:rPr><w:b/><w:bCs/><w:color w:val="{color}"/><w:sz w:val="{hp}"/><w:szCs w:val="{hp}"/></w:rPr></w:style>')
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f'<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="{fu}" w:hAnsi="{fu}" w:eastAsia="{fu}" w:cs="{fu}"/>'
            f'<w:sz w:val="{tam}"/><w:szCs w:val="{tam}"/><w:lang w:val="es-AR"/></w:rPr></w:rPrDefault>'
            '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
            '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
            + titulo("Heading1", "heading 1", 1, 40) + titulo("Heading2", "heading 2", 2, 32)
            + titulo("Heading3", "heading 3", 3, 28) + titulo("Heading4", "heading 4", 4, 24)
            + titulo("Heading5", "heading 5", 5, 22) + titulo("Heading6", "heading 6", 6, 22)
            + '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>'
              '<w:qFormat/><w:pPr><w:spacing w:after="160"/></w:pPr><w:rPr><w:sz w:val="56"/><w:szCs w:val="56"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>'
              '<w:qFormat/><w:rPr><w:color w:val="595959"/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>'
              '<w:qFormat/><w:pPr><w:ind w:left="720" w:right="720"/></w:pPr><w:rPr><w:i/><w:iCs/><w:color w:val="404040"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="HTML Preformatted"/><w:basedOn w:val="Normal"/>'
              '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>'
              '<w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>'
              '<w:qFormat/><w:pPr><w:spacing w:after="40"/><w:contextualSpacing/></w:pPr></w:style>'
              '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/>'
              '<w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>'
              '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/>'
              '<w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>'
              '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/>'
              '<w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/>'
              '<w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
              '<w:style w:type="table" w:styleId="TablaConBordes"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/>'
              '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders>'
              '<w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/>'
              '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/>'
              '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/>'
              '</w:tblBorders></w:tblPr></w:style>'
            + "</w:styles>")


def _numeracion_docx(nums, inicios):
    formatos = [("bullet", ["\u2022", "o", "\u25aa"]), ("decimal", None), ("lowerLetter", None), ("upperLetter", None),
                ("lowerRoman", None), ("upperRoman", None)]
    abst = []
    for k, (fmt, vinetas) in enumerate(formatos):
        niveles = []
        for n in range(9):
            if vinetas:
                car = vinetas[n % 3]
                fuente = '<w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:hint="default"/></w:rPr>' if car == "o" else ""
                niveles.append(f'<w:lvl w:ilvl="{n}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="{car}"/>'
                               f'<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="{720 * (n + 1)}" w:hanging="360"/></w:pPr>{fuente}</w:lvl>')
            else:
                fmt_n = fmt if n == 0 else ["decimal", "lowerLetter", "lowerRoman"][n % 3] if fmt == "decimal" else fmt
                niveles.append(f'<w:lvl w:ilvl="{n}"><w:start w:val="1"/><w:numFmt w:val="{fmt_n}"/><w:lvlText w:val="%{n + 1}."/>'
                               f'<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="{720 * (n + 1)}" w:hanging="360"/></w:pPr></w:lvl>')
        abst.append(f'<w:abstractNum w:abstractNumId="{k}"><w:multiLevelType w:val="hybridMultilevel"/>{"".join(niveles)}</w:abstractNum>')
    ns = []
    for numid, a, _ in nums:
        extra = ""
        if numid in inicios:
            extra = f'<w:lvlOverride w:ilvl="0"><w:startOverride w:val="{inicios[numid]}"/></w:lvlOverride>'
        elif a != 0:
            # cada lista numerada arranca de 1
            extra = '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>'
        ns.append(f'<w:num w:numId="{numid}"><w:abstractNumId w:val="{a}"/>{extra}</w:num>')
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            + "".join(abst) + "".join(ns) + "</w:numbering>")


def html_a_docx(texto_html, pagina=None, titulo=""):
    p = _pagina_valida(pagina)
    w = _EscritorDocx(p)
    cuerpo = w.bloques(a_bloques(texto_html)) or "<w:p/>"
    apaisada = p["ancho"] > p["alto"]
    sect = (f'<w:sectPr><w:pgSz w:w="{int(p["ancho"] * 20)}" w:h="{int(p["alto"] * 20)}"'
            + (' w:orient="landscape"' if apaisada else "") + "/>"
            f'<w:pgMar w:top="{int(p["arriba"] * 20)}" w:right="{int(p["derecha"] * 20)}" w:bottom="{int(p["abajo"] * 20)}" '
            f'w:left="{int(p["izquierda"] * 20)}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>')
    documento = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {_NS_DOC}><w:body>'
                 f"{cuerpo}{sect}</w:body></w:document>")
    rels_doc = ['<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
                '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>',
                '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>']
    for rid, tipo, destino, externo in w.rels:
        rels_doc.append(f'<Relationship Id="{rid}" Type="{tipo}" Target="{_esc(destino, {chr(34): "&quot;"})}"'
                        + (' TargetMode="External"' if externo else "") + "/>")
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml",
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="xml" ContentType="application/xml"/>'
                   '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>'
                   '<Default Extension="gif" ContentType="image/gif"/><Default Extension="bmp" ContentType="image/bmp"/>'
                   '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
                   '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
                   '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>'
                   '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>'
                   '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
                   '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
                   '</Types>')
        z.writestr("_rels/.rels",
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
                   '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
                   '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>'
                   '</Relationships>')
        z.writestr("word/document.xml", documento)
        z.writestr("word/styles.xml", _estilos_docx(p))
        z.writestr("word/numbering.xml", _numeracion_docx(w.nums, w.inicios))
        z.writestr("word/settings.xml",
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                   '<w:defaultTabStop w:val="708"/><w:characterSpacingControl w:val="doNotCompress"/>'
                   '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>'
                   '</w:settings>')
        z.writestr("word/_rels/document.xml.rels",
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   + "".join(rels_doc) + "</Relationships>")
        for nombre, datos in w.medios:
            z.writestr("word/media/" + nombre, datos)
        z.writestr("docProps/core.xml",
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
                   'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" '
                   'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
                   f"<dc:title>{_esc(titulo or '')}</dc:title><dc:creator>LOW</dc:creator></cp:coreProperties>")
        z.writestr("docProps/app.xml",
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">'
                   "<Application>LOW</Application></Properties>")
    return b.getvalue()


# ══ guardar: OpenDocument (.odt) ═══════════════════════════════════════════

def html_a_odt(texto_html, pagina=None, titulo=""):
    p = _pagina_valida(pagina)
    bloques = a_bloques(texto_html)
    estilos_auto, claves, imagenes = [], {}, []

    def estilo_texto(f):
        props = []
        if f.get("b"):
            props.append('fo:font-weight="bold"')
        if f.get("i"):
            props.append('fo:font-style="italic"')
        if f.get("u") or f.get("href"):
            props.append('style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"')
        if f.get("s"):
            props.append('style:text-line-through-style="solid"')
        if f.get("color"):
            props.append(f'fo:color="#{f["color"]}"')
        elif f.get("href"):
            props.append('fo:color="#0563C1"')
        if f.get("fondo"):
            props.append(f'fo:background-color="#{f["fondo"]}"')
        if f.get("fuente"):
            props.append(f'style:font-name="{_esc(f["fuente"], {chr(34): "&quot;"})}" fo:font-family="{_esc(f["fuente"], {chr(34): "&quot;"})}"')
        if f.get("tam"):
            props.append(f'fo:font-size="{_fmt(f["tam"])}pt"')
        if f.get("va") in ("sup", "super"):
            props.append('style:text-position="super 58%"')
        elif f.get("va") == "sub":
            props.append('style:text-position="sub 58%"')
        if not props:
            return None
        clave = ("T", " ".join(props))
        if clave not in claves:
            claves[clave] = "T%d" % (len(claves) + 1)
            estilos_auto.append(f'<style:style style:name="{claves[clave]}" style:family="text"><style:text-properties {" ".join(props)}/></style:style>')
        return claves[clave]

    def estilo_parrafo(b, salto=False):
        par = b.get("par", {})
        props = []
        if par.get("al"):
            props.append(f'fo:text-align="{ {"center": "center", "right": "end", "justify": "justify"}[par["al"]] }"')
        for k, attr in (("izq", "fo:margin-left"), ("sangria", "fo:text-indent"), ("antes", "fo:margin-top"), ("despues", "fo:margin-bottom")):
            if par.get(k) is not None:
                props.append(f'{attr}="{_fmt(par[k])}pt"')
        if par.get("linea"):
            props.append(f'fo:line-height="{int(par["linea"] * 100)}%"')
        if par.get("fondo"):
            props.append(f'fo:background-color="#{par["fondo"]}"')
        if salto:
            props.append('fo:break-before="page"')
        padre = {"h1": "Heading_20_1", "h2": "Heading_20_2", "h3": "Heading_20_3", "h4": "Heading_20_4", "h5": "Heading_20_5",
                 "h6": "Heading_20_6", "titulo": "Title", "subtitulo": "Subtitle", "blockquote": "Quotations",
                 "pre": "Preformatted_20_Text"}.get(b.get("estilo"), "Standard")
        if not props:
            return padre
        clave = ("P", padre, " ".join(props))
        if clave not in claves:
            claves[clave] = "P%d" % (len(claves) + 1)
            estilos_auto.append(f'<style:style style:name="{claves[clave]}" style:family="paragraph" style:parent-style-name="{padre}">'
                                f'<style:paragraph-properties {" ".join(props)}/></style:style>')
        return claves[clave]

    def tramos(trs):
        out = []
        for tr in trs:
            if tr.get("br"):
                out.append("<text:line-break/>")
            elif "img" in tr:
                m = re.match(r"data:image/([a-z]+);base64,(.*)", tr["img"], re.S | re.I)
                if not m:
                    continue
                try:
                    datos = base64.b64decode(m.group(2))
                except (ValueError, TypeError):
                    continue
                ext = {"jpeg": "jpg"}.get(m.group(1).lower(), m.group(1).lower())
                nombre = f"Pictures/imagen{len(imagenes) + 1}.{ext}"
                imagenes.append((nombre, datos, "image/" + ("jpeg" if ext == "jpg" else ext)))
                med = _medidas_imagen(datos)
                w_, h_ = tr.get("w"), tr.get("h")
                if not w_ and med:
                    w_, h_ = med[0] * 0.75, med[1] * 0.75
                w_, h_ = w_ or 200, h_ or 150
                util = p["ancho"] - p["izquierda"] - p["derecha"]
                if w_ > util:
                    h_, w_ = h_ * util / w_, util
                out.append(f'<draw:frame draw:name="imagen{len(imagenes)}" text:anchor-type="as-char" svg:width="{_fmt(w_)}pt" svg:height="{_fmt(h_)}pt">'
                           f'<draw:image xlink:href="{nombre}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>')
            elif "t" in tr:
                t = _esc(tr["t"]).replace("\u2003", "<text:tab/>")
                t = re.sub(r"  +", lambda m: " " + f'<text:s text:c="{len(m.group(0)) - 1}"/>', t)
                sn = estilo_texto(tr["f"])
                x = f'<text:span text:style-name="{sn}">{t}</text:span>' if sn else t
                href = tr["f"].get("href")
                if href:
                    x = f'<text:a xlink:type="simple" xlink:href="{_esc(href, {chr(34): "&quot;"})}">{x}</text:a>'
                out.append(x)
        return "".join(out)

    def bloques_xml(bls):
        out, salto, pila = [], False, []
        def cerrar_hasta(n):
            while len(pila) > n:
                out.append("</text:list-item></text:list>")
                pila.pop()
        for b in bls:
            if b["tipo"] == "salto":
                salto = True
                continue
            if b["tipo"] == "linea":
                cerrar_hasta(0)
                out.append("<text:p/>")
                continue
            if b["tipo"] == "tabla":
                cerrar_hasta(0)
                out.append(tabla(b))
                continue
            lista = b.get("lista") or []
            # las listas, anidadas como manda ODF
            comun = 0
            while comun < len(pila) and comun < len(lista) and pila[comun] == lista[comun][1]:
                comun += 1
            cerrar_hasta(comun)
            if lista and len(pila) == len(lista) and not b.get("continua"):
                out.append("</text:list-item><text:list-item>")
            while len(pila) < len(lista):
                tag = lista[len(pila)][0]
                out.append(f'<text:list text:style-name="{"LNum" if tag == "ol" else "LVin"}"><text:list-item>')
                pila.append(lista[len(pila)][1])
            est = b.get("estilo")
            sn = estilo_parrafo(b, salto)
            salto = False
            if est in ("h1", "h2", "h3", "h4", "h5", "h6"):
                out.append(f'<text:h text:style-name="{sn}" text:outline-level="{est[1]}">{tramos(b["tramos"])}</text:h>')
            else:
                out.append(f'<text:p text:style-name="{sn}">{tramos(b["tramos"])}</text:p>')
        cerrar_hasta(0)
        return "".join(out)

    def tabla(t):
        out = [f'<table:table table:name="Tabla{len(claves) + 1}"><table:table-column table:number-columns-repeated="{t["ncols"]}"/>']
        for fila in t["filas"]:
            out.append("<table:table-row>")
            usadas = 0
            for c in fila:
                usadas += c.get("span", 1)
                if c.get("continua"):
                    out.append("<table:covered-table-cell/>" * c.get("span", 1))
                    continue
                attrs = ' table:style-name="Celda"'
                if c.get("span", 1) > 1:
                    attrs += f' table:number-columns-spanned="{c["span"]}"'
                if c.get("rs", 1) > 1:
                    attrs += f' table:number-rows-spanned="{c["rs"]}"'
                out.append(f'<table:table-cell office:value-type="string"{attrs}>{bloques_xml(c["bloques"]) or "<text:p/>"}</table:table-cell>')
                out.extend(["<table:covered-table-cell/>"] * (c.get("span", 1) - 1))
            out.append("<table:table-cell/>" * max(0, t["ncols"] - usadas))
            out.append("</table:table-row>")
        out.append("</table:table>")
        return "".join(out)

    cuerpo = bloques_xml(bloques) or "<text:p/>"
    ns = ('xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
          'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
          'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" '
          'xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/" '
          'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" office:version="1.3"')
    listas = ('<text:list-style style:name="LVin">' + "".join(
        f'<text:list-level-style-bullet text:level="{n}" text:bullet-char="{"•◦▪"[(n - 1) % 3]}"><style:list-level-properties '
        f'text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" '
        f'fo:text-indent="-0.25in" fo:margin-left="{0.5 * n}in"/></style:list-level-properties></text:list-level-style-bullet>' for n in range(1, 11))
        + '</text:list-style><text:list-style style:name="LNum">' + "".join(
        f'<text:list-level-style-number text:level="{n}" style:num-suffix="." style:num-format="{"1ai"[(n - 1) % 3]}"><style:list-level-properties '
        f'text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" '
        f'fo:text-indent="-0.25in" fo:margin-left="{0.5 * n}in"/></style:list-level-properties></text:list-level-style-number>' for n in range(1, 11))
        + "</text:list-style>")
    contenido = (f'<?xml version="1.0" encoding="UTF-8"?><office:document-content {ns}><office:automatic-styles>'
                 '<style:style style:name="Celda" style:family="table-cell"><style:table-cell-properties fo:border="0.5pt solid #000000" fo:padding="0.04in"/></style:style>'
                 + "".join(estilos_auto) + listas +
                 f"</office:automatic-styles><office:body><office:text>{cuerpo}</office:text></office:body></office:document-content>")
    fu = _esc(p["fuente"], {'"': "&quot;"})

    def enc(n, tam):
        return (f'<style:style style:name="Heading_20_{n}" style:display-name="Heading {n}" style:family="paragraph" '
                f'style:parent-style-name="Standard" style:default-outline-level="{n}"><style:paragraph-properties fo:margin-top="12pt" '
                f'fo:margin-bottom="4pt" fo:keep-with-next="always"/><style:text-properties fo:font-size="{tam}pt" fo:font-weight="bold" fo:color="#1F3864"/></style:style>')
    estilos = (f'<?xml version="1.0" encoding="UTF-8"?><office:document-styles {ns}><office:font-face-decls/>'
               f'<office:styles><style:default-style style:family="paragraph"><style:paragraph-properties fo:margin-bottom="6pt"/>'
               f'<style:text-properties style:font-name="{fu}" fo:font-family="{fu}" fo:font-size="{_fmt(p["tamano"])}pt" fo:language="es" fo:country="AR"/></style:default-style>'
               '<style:style style:name="Standard" style:family="paragraph"/>'
               + enc(1, 20) + enc(2, 16) + enc(3, 14) + enc(4, 12) + enc(5, 11) + enc(6, 11) +
               '<style:style style:name="Title" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties fo:font-size="28pt"/></style:style>'
               '<style:style style:name="Subtitle" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties fo:font-size="15pt" fo:color="#595959"/></style:style>'
               '<style:style style:name="Quotations" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-left="0.5in" fo:margin-right="0.5in"/>'
               '<style:text-properties fo:font-style="italic"/></style:style>'
               '<style:style style:name="Preformatted_20_Text" style:display-name="Preformatted Text" style:family="paragraph" style:parent-style-name="Standard">'
               '<style:paragraph-properties fo:margin-bottom="0pt"/><style:text-properties style:font-name="Courier New" fo:font-family="Courier New" fo:font-size="10pt"/></style:style>'
               '</office:styles><office:automatic-styles><style:page-layout style:name="Hoja">'
               f'<style:page-layout-properties fo:page-width="{_fmt(p["ancho"])}pt" fo:page-height="{_fmt(p["alto"])}pt" '
               f'style:print-orientation="{"landscape" if p["ancho"] > p["alto"] else "portrait"}" fo:margin-top="{_fmt(p["arriba"])}pt" '
               f'fo:margin-bottom="{_fmt(p["abajo"])}pt" fo:margin-left="{_fmt(p["izquierda"])}pt" fo:margin-right="{_fmt(p["derecha"])}pt"/>'
               '</style:page-layout></office:automatic-styles><office:master-styles>'
               '<style:master-page style:name="Standard" style:page-layout-name="Hoja"/></office:master-styles></office:document-styles>')
    manifiesto = ('<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">'
                  '<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>'
                  '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>'
                  '<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>'
                  '<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>'
                  + "".join(f'<manifest:file-entry manifest:full-path="{n}" manifest:media-type="{m}"/>' for n, _, m in imagenes)
                  + "</manifest:manifest>")
    meta = (f'<?xml version="1.0" encoding="UTF-8"?><office:document-meta {ns} xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0">'
            f'<office:meta><dc:title>{_esc(titulo or "")}</dc:title><meta:generator>LOW</meta:generator></office:meta></office:document-meta>')
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "application/vnd.oasis.opendocument.text", compress_type=zipfile.ZIP_STORED)
        for nombre, datos in (("content.xml", contenido), ("styles.xml", estilos), ("meta.xml", meta),
                              ("META-INF/manifest.xml", manifiesto)):
            z.writestr(nombre, datos, compress_type=zipfile.ZIP_DEFLATED)
        for nombre, datos, _ in imagenes:
            z.writestr(nombre, datos, compress_type=zipfile.ZIP_DEFLATED)
    return b.getvalue()


# ══ guardar: RTF, Markdown, texto y HTML ═══════════════════════════════════

def html_a_rtf(texto_html, pagina=None, titulo=""):
    p = _pagina_valida(pagina)
    fuentes, colores = [p["fuente"]], []

    def fuente(n):
        if n not in fuentes:
            fuentes.append(n)
        return fuentes.index(n)

    def color(c):
        if c not in colores:
            colores.append(c)
        return colores.index(c) + 1

    def rtf_texto(t):
        out = []
        for ch in t:
            o = ord(ch)
            if ch in "\\{}":
                out.append("\\" + ch)
            elif ch == "\u2003" or ch == "\t":
                out.append("\\tab ")
            elif o < 128:
                out.append(ch)
            else:
                out.append("\\u%d?" % (o if o < 32768 else o - 65536))
        return "".join(out)

    def tramos(trs, base_tam):
        out = []
        for tr in trs:
            if tr.get("br"):
                out.append("\\line ")
            elif "t" in tr:
                f = tr["f"]
                c = []
                if f.get("b"):
                    c.append("\\b")
                if f.get("i"):
                    c.append("\\i")
                if f.get("u") or f.get("href"):
                    c.append("\\ul")
                if f.get("s"):
                    c.append("\\strike")
                if f.get("va") in ("sup", "super"):
                    c.append("\\super")
                elif f.get("va") == "sub":
                    c.append("\\sub")
                if f.get("tam") or base_tam:
                    c.append("\\fs%d" % int(round((f.get("tam") or base_tam) * 2)))
                if f.get("fuente"):
                    c.append("\\f%d" % fuente(f["fuente"]))
                if f.get("color"):
                    c.append("\\cf%d" % color(f["color"]))
                out.append("{" + "".join(c) + (" " if c else "") + rtf_texto(tr["t"]) + "}")
        return "".join(out)

    tamanos = {"h1": 20, "h2": 16, "h3": 14, "h4": 12, "h5": 11, "h6": 11, "titulo": 28, "subtitulo": 15}
    cuerpo = []

    def bloques(bls, en_tabla=False):
        for b in bls:
            if b["tipo"] == "salto":
                cuerpo.append("\\page\n")
                continue
            if b["tipo"] == "linea":
                cuerpo.append("\\pard\\brdrb\\brdrs\\brdrw10\\par\n")
                continue
            if b["tipo"] == "tabla":
                ancho = int((p["ancho"] - p["izquierda"] - p["derecha"]) * 20)
                for fila in b["filas"]:
                    cuerpo.append("\\trowd\\trgaph108")
                    x = 0
                    for c in fila:
                        x += ancho * c.get("span", 1) // b["ncols"]
                        cuerpo.append("\\clbrdrt\\brdrs\\clbrdrl\\brdrs\\clbrdrb\\brdrs\\clbrdrr\\brdrs\\cellx%d" % x)
                    cuerpo.append("\n")
                    for c in fila:
                        if c.get("continua"):
                            cuerpo.append("\\pard\\intbl\\cell\n")
                            continue
                        textos = [tramos(x_.get("tramos", []), None) for x_ in c["bloques"] if x_.get("tipo") == "p"]
                        cuerpo.append("\\pard\\intbl " + "\\line ".join(textos) + "\\cell\n")
                    cuerpo.append("\\row\n")
                continue
            par = b.get("par", {})
            c = ["\\pard"]
            if par.get("al"):
                c.append({"center": "\\qc", "right": "\\qr", "justify": "\\qj"}[par["al"]])
            nivel = len(b.get("lista") or [])
            if nivel:
                c.append("\\li%d\\fi-360" % (720 * nivel))
            elif par.get("izq"):
                c.append("\\li%d" % int(par["izq"] * 20))
            if par.get("sangria") and not nivel:
                c.append("\\fi%d" % int(par["sangria"] * 20))
            if par.get("antes") is not None:
                c.append("\\sb%d" % int(par["antes"] * 20))
            if par.get("despues") is not None:
                c.append("\\sa%d" % int(par["despues"] * 20))
            est = b.get("estilo")
            tam = tamanos.get(est)
            prefijo = ""
            if nivel and not b.get("continua"):
                tag = b["lista"][-1][0]
                prefijo = "\\bullet\\tab " if tag == "ul" else "#\\tab "
            texto = tramos(b["tramos"], tam)
            if est in ("h1", "h2", "h3", "h4", "h5", "h6"):
                texto = "{\\b " + texto + "}"
            elif est == "blockquote":
                texto = "{\\i " + texto + "}"
            cuerpo.append("".join(c) + " " + prefijo + texto + "\\par\n")

    bloques(a_bloques(texto_html))
    # numerar las listas ordenadas (el # de arriba)
    out, contador = [], 0
    for x in cuerpo:
        if "#\\tab " in x:
            contador += 1
            x = x.replace("#\\tab ", f"{contador}.\\tab ", 1)
        elif not x.startswith("\\pard\\li"):
            contador = 0
        out.append(x)
    tabla_f = "{\\fonttbl" + "".join("{\\f%d\\fnil %s;}" % (k, rtf_texto(f)) for k, f in enumerate(fuentes)) + "}"
    tabla_c = "{\\colortbl ;" + "".join("\\red%d\\green%d\\blue%d;" % (int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)) for c in colores) + "}"
    cab = ("{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1" + tabla_f + tabla_c +
           "{\\info{\\title " + rtf_texto(titulo or "") + "}}"
           + "\\paperw%d\\paperh%d\\margl%d\\margr%d\\margt%d\\margb%d\\fs%d\n" % (
               int(p["ancho"] * 20), int(p["alto"] * 20), int(p["izquierda"] * 20), int(p["derecha"] * 20),
               int(p["arriba"] * 20), int(p["abajo"] * 20), int(p["tamano"] * 2)))
    return (cab + "".join(out) + "}").encode("ascii")


def html_a_md(texto_html):
    out = []

    def inline(trs):
        x = []
        for tr in trs:
            if tr.get("br"):
                x.append("  \n")
            elif "img" in tr:
                x.append("![imagen](imagen)")
            elif "t" in tr:
                t = tr["t"].replace("\u2003", "    ")
                t = re.sub(r"([*_`\[\]])", r"\\\1", t)
                f = tr["f"]
                core = t.strip()
                if core:
                    lead, tail = t[:len(t) - len(t.lstrip())], t[len(t.rstrip()):]
                    if f.get("fuente") == "Courier New":
                        core = f"`{core}`"
                    if f.get("s"):
                        core = f"~~{core}~~"
                    if f.get("i"):
                        core = f"*{core}*"
                    if f.get("b"):
                        core = f"**{core}**"
                    if f.get("href"):
                        core = f"[{core}]({f['href']})"
                    t = lead + core + tail
                x.append(t)
        return "".join(x)

    def bloques(bls):
        for b in bls:
            if b["tipo"] in ("salto", "linea"):
                out.append("---")
                continue
            if b["tipo"] == "tabla":
                filas = []
                for fila in b["filas"]:
                    celdas = []
                    for c in fila:
                        if c.get("continua"):
                            celdas.append("")
                            continue
                        celdas.append(" ".join(inline(x.get("tramos", [])) for x in c["bloques"] if x.get("tipo") == "p").replace("|", "\\|"))
                        celdas.extend([""] * (c.get("span", 1) - 1))
                    filas.append("| " + " | ".join(celdas) + " |")
                if filas:
                    out.append("\n".join([filas[0], "|" + " --- |" * b["ncols"]] + filas[1:]))
                continue
            t = inline(b["tramos"])
            est = b.get("estilo")
            nivel = len(b.get("lista") or [])
            if nivel:
                tag = b["lista"][-1][0]
                sangria = "  " * (nivel - 1)
                out.append(sangria + ("   " if b.get("continua") else ("- " if tag == "ul" else "1. ")) + t)
                continue
            if est in ("h1", "h2", "h3", "h4", "h5", "h6"):
                out.append("#" * int(est[1]) + " " + t)
            elif est == "titulo":
                out.append("# " + t)
            elif est == "subtitulo":
                out.append("## " + t)
            elif est == "blockquote":
                out.append("> " + t)
            elif est == "pre":
                out.append("```\n" + "".join(tr.get("t", "\n" if tr.get("br") else "") for tr in b["tramos"]) + "\n```")
            else:
                out.append(t)
    bloques(a_bloques(texto_html))
    # las listas sin renglón en blanco entre ítems
    texto, previo = [], None
    for x in out:
        es_item = bool(re.match(r"^\s*(- |1\. |   )", x))
        if texto:
            texto.append("\n" if es_item and previo else "\n\n")
        texto.append(x)
        previo = es_item
    return "".join(texto).strip() + "\n"


def html_a_txt(texto_html):
    out = []

    def bloques(bls):
        for b in bls:
            if b["tipo"] == "salto":
                out.append("\f")
            elif b["tipo"] == "linea":
                out.append("")
            elif b["tipo"] == "tabla":
                for fila in b["filas"]:
                    out.append("\t".join("" if c.get("continua") else " ".join(
                        "".join(tr.get("t", " ") for tr in x.get("tramos", [])) for x in c["bloques"] if x.get("tipo") == "p")
                        for c in fila))
            else:
                t = "".join(tr["t"] if "t" in tr else ("\n" if tr.get("br") else "") for tr in b["tramos"]).replace("\u2003", "\t")
                nivel = len(b.get("lista") or [])
                if nivel and not b.get("continua"):
                    t = "  " * (nivel - 1) + ("• " if b["lista"][-1][0] == "ul" else "- ") + t
                out.append(t)
    bloques(a_bloques(texto_html))
    return "\r\n".join(out).replace("\n", "\r\n").replace("\r\r\n", "\r\n") + "\r\n"


def html_a_html(texto_html, pagina=None, titulo=""):
    p = _pagina_valida(pagina)
    cuerpo = limpiar_html(texto_html)
    cuerpo = cuerpo.replace('<hr class="doc-salto">', '<div style="break-after: page"></div>')
    return ("<!DOCTYPE html>\n<html lang=\"es\"><head><meta charset=\"utf-8\">"
            f"<title>{_html.escape(titulo or 'Documento')}</title><style>"
            f"@page {{ size: {_fmt(p['ancho'])}pt {_fmt(p['alto'])}pt; margin: {_fmt(p['arriba'])}pt {_fmt(p['derecha'])}pt "
            f"{_fmt(p['abajo'])}pt {_fmt(p['izquierda'])}pt; }}"
            f"body {{ font-family: '{p['fuente']}', sans-serif; font-size: {_fmt(p['tamano'])}pt; max-width: "
            f"{_fmt(p['ancho'] - p['izquierda'] - p['derecha'])}pt; margin: 2em auto; line-height: 1.35; }}"
            "table { border-collapse: collapse; } td, th { border: 1px solid #000; padding: 3pt 5pt; vertical-align: top; }"
            ".doc-sin-bordes td, .doc-sin-bordes th { border: 0; }"
            "img { max-width: 100%; } .doc-titulo { font-size: 28pt; } .doc-subtitulo { font-size: 15pt; color: #595959; }"
            f"</style></head><body>\n{cuerpo}\n</body></html>\n").encode("utf-8")


# ══ la entrada: guardar ════════════════════════════════════════════════════

def a_bytes(formato, texto_html, pagina=None, titulo=""):
    if formato == "docx":
        return html_a_docx(texto_html, pagina, titulo)
    if formato == "odt":
        return html_a_odt(texto_html, pagina, titulo)
    if formato == "rtf":
        return html_a_rtf(texto_html, pagina, titulo)
    if formato == "html":
        return html_a_html(texto_html, pagina, titulo)
    if formato == "md":
        return html_a_md(texto_html).encode("utf-8")
    if formato == "txt":
        return html_a_txt(texto_html).encode("utf-8-sig")
    raise DocumentoIlegible(f"no sé guardar en {formato}")


def con_extension(elegido, formato):
    p = Path(elegido)
    ext = next((e for e, f in EXT_GUARDAR.items() if f == formato), ".docx")
    if p.suffix.lower() in EXT_GUARDAR and EXT_GUARDAR[p.suffix.lower()] == formato:
        return str(p)
    if p.suffix.lower() in EXT_GUARDAR or p.suffix.lower() in EXT_ABRIR:
        return str(p.with_suffix(ext))
    return str(p.with_name(p.name + ext))


def escribir(ruta, formato, texto_html, pagina=None, titulo=""):
    """Escribe de una vez (temporal y reemplazo). {path, name, bytes} o {error}."""
    import os
    import tempfile
    p = Path(ruta)
    if EXT_GUARDAR.get(p.suffix.lower()) != formato:
        return {"error": f"{p.name}: la extensión no corresponde al formato"}
    if not isinstance(texto_html, str):
        return {"error": "no llegó el documento"}
    try:
        datos = a_bytes(formato, texto_html, pagina, titulo)
    except DocumentoIlegible as e:
        return {"error": str(e)}
    try:
        p.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix="." + p.stem[:20] + ".", suffix=".tmp", dir=str(p.parent))
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(datos)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, p)
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise
    except OSError as e:
        return {"error": f"No pude guardar {p.name}: {e}"}
    return {"path": str(p), "name": p.name, "bytes": len(datos)}
