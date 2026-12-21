"""El editor de documentos: abrir y guardar Word sin Office (documento_archivo.py).

1. HTML → .docx → HTML: negrita, cursiva, subrayado, tachado, color,
   resaltado, fuente y tamaño; alineación, sangría e interlineado; títulos,
   título y subtítulo, cita; listas con viñetas y numeradas, anidadas; tabla
   con celdas combinadas (colspan y rowspan); imagen; vínculo; salto de página;
   tamaño de hoja apaisado y márgenes.
2. El .docx que sale está bien armado: cada parte es XML válido, las
   relaciones apuntan a partes que existen y los hijos de w:rPr, w:pPr,
   w:tcPr y w:sectPr van en el orden que exige el esquema (Word rechaza un
   archivo con el orden cambiado).
3. Un .docx como los que escribe Word (sdt, campos, marcas de revisión,
   marcadores, estilos heredados, numeración, imagen VML vieja).
4. .odt y .rtf: ida y vuelta. Markdown y texto: ida y vuelta.
5. La lista blanca: un .html con scripts, eventos, javascript: y una imagen
   de internet llega limpio.
6. leer(): un .doc entra con su texto y un aviso; una planilla entra como
   tabla; un archivo roto vuelve con {error}.

Uso: python tools/check_documento_archivo.py
"""
from __future__ import annotations

import base64
import io
import re
import struct
import sys
import tempfile
import zipfile
import zlib
from pathlib import Path
from xml.etree import ElementTree as ET

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
sys.path.insert(0, str(RAIZ / "tools"))
try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

import documento_archivo as D  # noqa: E402

FALLAS = []


def mal(msg):
    FALLAS.append(msg)
    print("  FALLA:", msg)


def si(cond, msg):
    if not cond:
        mal(msg)


def png(w, h):
    """Un PNG de verdad de w×h (rojo)."""
    fila = b"\x00" + b"\xff\x00\x00" * w
    cuerpo = zlib.compress(fila * h)

    def trozo(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + trozo(b"IDAT", cuerpo) + trozo(b"IEND", b"")


IMG = "data:image/png;base64," + base64.b64encode(png(40, 20)).decode()

HTML = f"""
<p class="doc-titulo">Informe de obra</p>
<p class="doc-subtitulo">Diciembre</p>
<h1>Resumen</h1>
<p style="text-align: justify; line-height: 1.5">Texto <b>negrita</b>, <i>cursiva</i>, <u>subrayado</u>, <s>tachado</s>,
<span style="color: #c00000">rojo</span>, <span style="background-color: #ffff00">resaltado</span>,
<span style="font-family: Georgia; font-size: 14pt">Georgia 14</span>, H<sub>2</sub>O y m<sup>2</sup>.</p>
<p style="text-align: center">Centrado</p>
<p style="margin-left: 36pt; text-indent: 18pt">Con sangría</p>
<h2>Lista</h2>
<ul><li>Cables<ul><li>UTP cat 6</li></ul></li><li>Racks</li></ul>
<ol><li>Primero</li><li>Segundo</li></ol>
<blockquote>Una cita</blockquote>
<table><tr><td colspan="2">Encabezado</td></tr><tr><td rowspan="2">A</td><td>B</td></tr><tr><td>C</td></tr></table>
<p>Una imagen <img src="{IMG}" width="40" height="20"> y un <a href="https://example.com/x">vínculo</a>.</p>
<hr class="doc-salto">
<p>Página dos</p>
"""
PAGINA = {"ancho": 841.9, "alto": 595.3, "arriba": 36, "abajo": 36, "izquierda": 54, "derecha": 54,
          "fuente": "Arial", "tamano": 12}

# el orden de los hijos según el esquema de WordprocessingML (lo que usamos)
ORDEN = {
    "rPr": ["rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike", "dstrike", "outline", "shadow",
            "emboss", "imprint", "noProof", "snapToGrid", "vanish", "webHidden", "color", "spacing", "w", "kern",
            "position", "sz", "szCs", "highlight", "u", "effect", "bdr", "shd", "fitText", "vertAlign", "rtl", "cs",
            "em", "lang", "eastAsianLayout", "specVanish", "oMath"],
    "pPr": ["pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr", "widowControl", "numPr",
            "suppressLineNumbers", "pBdr", "shd", "tabs", "suppressAutoHyphens", "kinsoku", "wordWrap",
            "overflowPunct", "topLinePunct", "autoSpaceDE", "autoSpaceDN", "bidi", "adjustRightInd", "snapToGrid",
            "spacing", "ind", "contextualSpacing", "mirrorIndents", "suppressOverlap", "jc", "textDirection",
            "textAlignment", "textboxTightWrap", "outlineLvl", "divId", "cnfStyle", "rPr", "sectPr", "pPrChange"],
    "tcPr": ["cnfStyle", "tcW", "gridSpan", "hMerge", "vMerge", "tcBorders", "shd", "noWrap", "tcMar",
             "textDirection", "tcFitText", "vAlign", "hideMark"],
    "tblPr": ["tblStyle", "tblpPr", "tblOverlap", "bidiVisual", "tblStyleRowBandSize", "tblStyleColBandSize", "tblW",
              "jc", "tblCellSpacing", "tblInd", "tblBorders", "shd", "tblLayout", "tblCellMar", "tblLook"],
    "sectPr": ["headerReference", "footerReference", "footnotePr", "endnotePr", "type", "pgSz", "pgMar", "paperSrc",
               "pgBorders", "lnNumType", "pgNumType", "cols", "formProt", "vAlign", "noEndnote", "titlePg",
               "textDirection", "bidi", "rtlGutter", "docGrid"],
    "style": ["name", "aliases", "basedOn", "next", "link", "autoRedefine", "hidden", "uiPriority", "semiHidden",
              "unhideWhenUsed", "qFormat", "locked", "personal", "personalCompose", "personalReply", "rsid", "pPr",
              "rPr", "tblPr", "trPr", "tcPr", "tblStylePr"],
    "lvl": ["start", "numFmt", "lvlRestart", "pStyle", "isLgl", "suff", "lvlText", "lvlPicBulletId", "legacy",
            "lvlJc", "pPr", "rPr"],
    "tc": None, "tr": None,
}
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def revisar_orden(raiz, parte):
    for padre, orden in ORDEN.items():
        if not orden:
            continue
        for e in raiz.iter(W + padre):
            locales = [h.tag.replace(W, "") for h in e if h.tag.startswith(W)]
            idx = [orden.index(x) if x in orden else -1 for x in locales]
            if -1 in idx:
                mal(f"{parte}: <w:{padre}> con un hijo desconocido: {locales}")
            elif idx != sorted(idx):
                mal(f"{parte}: <w:{padre}> con los hijos fuera de orden: {locales}")


def prueba_docx():
    print("1-2. HTML → docx → HTML")
    datos = D.html_a_docx(HTML, PAGINA, "Informe")
    z = zipfile.ZipFile(io.BytesIO(datos))
    nombres = set(z.namelist())
    for n in nombres:
        if n.endswith(".xml") or n.endswith(".rels"):
            try:
                raiz = ET.fromstring(z.read(n))
            except ET.ParseError as e:
                mal(f"{n} no es XML válido: {e}")
                continue
            if n.startswith("word/") and n.endswith(".xml"):
                revisar_orden(raiz, n)
    rels = ET.fromstring(z.read("word/_rels/document.xml.rels"))
    for r in rels:
        if r.get("TargetMode") != "External" and "word/" + r.get("Target") not in nombres:
            mal(f"la relación {r.get('Id')} apunta a {r.get('Target')}, que no está")
    tipos = z.read("[Content_Types].xml").decode()
    si("wordprocessingml.document.main" in tipos, "falta el tipo del documento principal")
    doc = z.read("word/document.xml").decode()
    for ref in re.findall(r'r:(?:embed|id)="([^"]+)"', doc):
        si(f'Id="{ref}"' in z.read("word/_rels/document.xml.rels").decode(), f"la referencia {ref} no tiene relación")
    si('w:orient="landscape"' in doc and 'w:w="16838"' in doc, "la hoja apaisada no quedó en sectPr")

    r = D.docx_a_html(datos)
    h = r["html"]
    for que, patron in (("título", r'<p class="doc-titulo"[^>]*>Informe de obra'), ("subtítulo", r'class="doc-subtitulo"'),
                        ("h1", r"<h1[^>]*>Resumen</h1>"), ("h2", r"<h2[^>]*>Lista</h2>"),
                        ("negrita", r"<b>negrita</b>"), ("cursiva", r"<i>cursiva</i>"), ("subrayado", r"<u>subrayado</u>"),
                        ("tachado", r"<s>tachado</s>"), ("color", r'color: #C00000[^>]*>rojo'),
                        ("resaltado", r'background-color: #FFFF00[^>]*>resaltado'),
                        ("fuente y tamaño", r'font-family: Georgia; font-size: 14pt[^>]*>Georgia 14'),
                        ("subíndice", r"<sub>2</sub>"), ("superíndice", r"<sup>2</sup>"),
                        ("justificado e interlineado", r'text-align: justify[^"]*line-height: 1\.5'),
                        ("centrado", r'text-align: center[^>]*>Centrado'),
                        ("sangría", r'margin-left: 36pt; text-indent: 18pt[^>]*>Con sangr'),
                        ("lista anidada", r"<ul><li>Cables<ul><li>UTP cat 6</li></ul></li><li>Racks</li></ul>"),
                        ("lista numerada", r"<ol><li>Primero</li><li>Segundo</li></ol>"),
                        ("cita", r"<blockquote[^>]*>Una cita</blockquote>"),
                        ("colspan", r'<td colspan="2"><p[^>]*>Encabezado'), ("rowspan", r'<td rowspan="2"><p[^>]*>A</p>'),
                        ("imagen", r'<img src="data:image/png;base64,[^"]+" width="40" height="20">'),
                        ("vínculo", r'<a href="https://example.com/x">vínculo</a>'),
                        ("salto de página", r'<hr class="doc-salto"><p[^>]*>Página dos')):
        if not re.search(patron, h):
            mal(f"docx ida y vuelta: se perdió {que}")
    pg = r["pagina"]
    si(abs(pg["ancho"] - 841.9) < 1 and abs(pg["alto"] - 595.3) < 1 and abs(pg["izquierda"] - 54) < 1,
       f"la hoja y los márgenes no volvieron: {pg}")
    si(pg["fuente"] == "Arial" and pg["tamano"] == 12, f"la fuente del documento no volvió: {pg}")
    # anchos de columna y tablas sin bordes (como las de las firmas)
    h2 = D.docx_a_html(D.html_a_docx('<table class="doc-sin-bordes"><colgroup><col style="width: 75%"><col style="width: 25%"></colgroup>'
                                      '<tr><td>Firma</td><td>Fecha</td></tr></table>'))["html"]
    si('class="doc-sin-bordes"' in h2, "una tabla sin bordes volvió con bordes: " + h2)
    si(re.search(r'<col style="width: 75%"><col style="width: 25%">', h2), "los anchos de columna no volvieron: " + h2)
    si('class="doc-sin-bordes"' not in h, "una tabla con bordes volvió sin bordes")
    # «C» sigue en la fila de abajo, al lado de la celda combinada
    si(re.search(r'<td rowspan="2">.*?</td><td><p[^>]*>B</p></td></tr><tr><td><p[^>]*>C</p></td></tr>', h),
       "la fila con la celda combinada quedó mal armada")


def docx_a_mano():
    """Un .docx con lo que escribe Word de verdad."""
    ns = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
          'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
          'xmlns:v="urn:schemas-microsoft-com:vml"')
    doc = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document {ns}><w:body>
<w:p w:rsidR="00A1"><w:pPr><w:pStyle w:val="Ttulo1"/></w:pPr><w:bookmarkStart w:id="0" w:name="_Toc1"/><w:r><w:t>Capítulo uno</w:t></w:r><w:bookmarkEnd w:id="0"/></w:p>
<w:sdt><w:sdtPr/><w:sdtContent><w:p><w:r><w:t>Dentro de un control</w:t></w:r></w:p></w:sdtContent></w:sdt>
<w:p><w:r><w:t xml:space="preserve">Página </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>3</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>
<w:p><w:ins w:id="1"><w:r><w:t>agregado</w:t></w:r></w:ins><w:del w:id="2"><w:r><w:delText>borrado</w:delText></w:r></w:del></w:p>
<w:p><w:r><w:rPr><w:rStyle w:val="Fuerte"/></w:rPr><w:t>con estilo de carácter</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="5"/></w:numPr></w:pPr><w:r><w:t>uno</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="5"/></w:numPr></w:pPr><w:r><w:t>uno.a</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="5"/></w:numPr></w:pPr><w:r><w:t>dos</w:t></w:r></w:p>
<w:p><w:r><w:t>antes</w:t></w:r><w:r><w:br w:type="page"/></w:r><w:r><w:t>después</w:t></w:r></w:p>
<w:p><w:r><w:pict><v:shape style="width:30pt;height:15pt"><v:imagedata r:id="rIdImg"/></v:shape></w:pict></w:r></w:p>
<w:p><w:r><w:rPr><w:highlight w:val="green"/></w:rPr><w:t>verde</w:t></w:r><w:r><w:tab/><w:t>tab</w:t></w:r></w:p>
<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
</w:body></w:document>"""
    estilos = f"""<?xml version="1.0" encoding="UTF-8"?><w:styles {ns}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Cambria"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Ttulo1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="character" w:styleId="Fuerte"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style>
</w:styles>"""
    numeracion = f"""<?xml version="1.0" encoding="UTF-8"?><w:numbering {ns}>
<w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="lowerLetter"/></w:lvl></w:abstractNum>
<w:num w:numId="5"><w:abstractNumId w:val="3"/></w:num></w:numbering>"""
    rels = ('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rIdImg" Type="x" Target="media/vieja.png"/></Relationships>')
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("word/document.xml", doc)
        z.writestr("word/styles.xml", estilos)
        z.writestr("word/numbering.xml", numeracion)
        z.writestr("word/_rels/document.xml.rels", rels)
        z.writestr("word/media/vieja.png", png(4, 2))
    return b.getvalue()


def prueba_docx_word():
    print("3. un .docx como los de Word")
    r = D.docx_a_html(docx_a_mano())
    h = r["html"]
    for que, patron in (("título por nombre de estilo (heading 1)", r"<h1[^>]*>Capítulo uno</h1>"),
                        ("contenido de un control (sdt)", r"Dentro de un control"),
                        ("el resultado del campo, no su código", r"Página 3</p>"),
                        ("lo insertado sí, lo borrado no", r"<p[^>]*>agregado</p>"),
                        ("estilo de carácter Strong", r"<b>con estilo de carácter</b>"),
                        ("numeración anidada (decimal, letras)", r'<ol><li>uno<ol type="a"><li>uno\.a</li></ol></li><li>dos</li></ol>'),
                        ("salto de página adentro del párrafo", r'<p[^>]*>antes</p><hr class="doc-salto"><p[^>]*>después</p>'),
                        ("imagen VML vieja", r'<img src="data:image/png;base64,[^"]+" width="40" height="20">'),
                        ("resaltado verde", r'background-color: #00ff00[^>]*>verde'),
                        ("tabulación", r"&emsp;tab|\u2003tab")):
        if not re.search(patron, h):
            mal(f"docx de Word: falta {que} :: {h[:600]}")
    si("borrado" not in h and "PAGE" not in h, "se coló texto borrado o el código de un campo")
    si(r["pagina"]["fuente"] == "Cambria" and r["pagina"]["tamano"] == 12, f"fuente por omisión: {r['pagina']}")
    si(abs(r["pagina"]["ancho"] - 612) < 1, "papel Carta del sectPr")


def prueba_odt_rtf_md_txt():
    print("4. odt, rtf, md y txt")
    r = D.odt_a_html(D.html_a_odt(HTML, PAGINA, "Informe"))
    h = r["html"]
    for que, patron in (("h1", r"<h1[^>]*>Resumen</h1>"), ("negrita", r"<b>negrita</b>"), ("cursiva", r"<i>cursiva</i>"),
                        ("color", r"color: #C00000"), ("centrado", r"text-align: center"),
                        ("lista anidada", r"<ul><li>Cables<ul><li>UTP cat 6</li></ul></li><li>Racks</li></ul>"),
                        ("lista numerada", r"<ol><li>Primero</li><li>Segundo</li></ol>"),
                        ("colspan", r'colspan="2"'), ("rowspan", r'rowspan="2"'), ("imagen", r"<img src=\"data:image/png"),
                        ("vínculo", r'href="https://example.com/x"'), ("salto de página", r'<hr class="doc-salto">'),
                        ("título del documento", r'class="doc-titulo"')):
        if not re.search(patron, h):
            mal(f"odt ida y vuelta: se perdió {que}")
    si(abs(r["pagina"]["ancho"] - 841.9) < 1, f"odt: hoja apaisada {r['pagina']}")
    for parte in ("content.xml", "styles.xml", "meta.xml", "META-INF/manifest.xml"):
        try:
            ET.fromstring(zipfile.ZipFile(io.BytesIO(D.html_a_odt(HTML, PAGINA))).read(parte))
        except ET.ParseError as e:
            mal(f"odt: {parte} no es XML válido: {e}")
    si(zipfile.ZipFile(io.BytesIO(D.html_a_odt(HTML))).namelist()[0] == "mimetype", "odt: mimetype tiene que ir primero")

    h = D.rtf_a_html(D.html_a_rtf(HTML, PAGINA, "Informe"))["html"]
    for que, patron in (("negrita", r"<b>negrita</b>"), ("cursiva", r"<i>cursiva</i>"), ("subrayado", r"<u>subrayado</u>"),
                        ("color", r"color: #C00000"), ("fuente", r"font-family: Georgia"), ("centrado", r"text-align: center"),
                        ("acentos", r"Página dos"), ("tabla", r"<table[^>]*><tr><td><p[^>]*>(<span[^>]*>)?Encabezado"),
                        ("salto de página", r'<hr class="doc-salto">')):
        if not re.search(patron, h):
            mal(f"rtf ida y vuelta: se perdió {que} :: {h[:300]}")
    md = D.html_a_md(HTML)
    for x in ("# Resumen", "**negrita**", "*cursiva*", "- Cables", "  - UTP cat 6", "1. Primero", "> Una cita",
              "[vínculo](https://example.com/x)", "| Encabezado |"):
        si(x in md, f"md: falta {x!r}")
    h = D.md_a_html(md)
    si("<h1>Resumen</h1>" in h and "<b>negrita</b>" in h and "<ul><li>Cables<ul><li>UTP cat 6</li></ul></li>" in h,
       "md ida y vuelta: " + h[:300])
    txt = D.html_a_txt(HTML)
    si("Informe de obra\r\n" in txt and "• Cables" in txt and "\f" in txt, "txt: " + repr(txt[:200]))


def prueba_lista_blanca():
    print("5. lista blanca")
    sucio = ('<html><head><script>alert(1)</script><style>p{}</style></head><body onload="x()">'
             '<p onclick="robar()" style="color: red; position: fixed; background: url(http://x/y.png)">Hola</p>'
             '<a href="javascript:alert(1)">mal</a><a href="https://bien.example">bien</a>'
             '<img src="https://rastreo.example/pixel.gif"><img src="' + IMG + '" onerror="x()">'
             '<iframe src="https://x"></iframe><div class="doc-salto otra">x</div></body></html>')
    h = D.limpiar_html(sucio)
    for malo in ("script", "alert", "onclick", "onload", "onerror", "position", "url(", "javascript", "rastreo",
                 "iframe", "otra"):
        si(malo not in h, f"la lista blanca dejó pasar {malo!r}: {h}")
    si('href="https://bien.example"' in h and IMG in h and "color: red" in h, "la lista blanca se llevó lo bueno: " + h)


def prueba_leer():
    print("6. leer()")
    import check_oficina_archivo as CO
    d = Path(tempfile.mkdtemp(prefix="documento_"))
    (d / "viejo.doc").write_bytes(CO.documento_word("Hola mundo\rSegundo párrafo\r", relleno=5000))
    (d / "tabla.xlsx").write_bytes(CO.xlsx({"H": [["Puesto", "Cable"], ["P1", "UTP"]]}))
    (d / "nuevo.docx").write_bytes(D.html_a_docx("<p><b>Hola</b></p>"))
    (d / "roto.docx").write_bytes(b"PK\x03\x04 nada")
    (d / "nota.md").write_text("# Título\n\nUn *texto*.\n", encoding="utf-8")
    (d / "x.exe").write_bytes(b"MZ")
    r = D.leer(d / "viejo.doc")
    si("<p>Hola mundo</p><p>Segundo párrafo</p>" in r.get("html", "") and r.get("avisos"), f".doc: {r}")
    r = D.leer(d / "tabla.xlsx")
    si("<td>Puesto</td><td>Cable</td>" in r.get("html", ""), f"planilla como tabla: {r}")
    r = D.leer(d / "nuevo.docx")
    si("<b>Hola</b>" in r.get("html", "") and r.get("formato") == "docx", f".docx: {r}")
    si("error" in D.leer(d / "roto.docx"), "un .docx roto tiene que volver con error")
    si("error" in D.leer(d / "x.exe"), "otra extensión tiene que volver con error")
    si("<h1>Título</h1>" in D.leer(d / "nota.md").get("html", ""), "md")
    # guardar: la extensión manda
    si(D.con_extension(str(d / "carta"), "docx").endswith("carta.docx"), "con_extension agrega .docx")
    si(D.con_extension(str(d / "carta.doc"), "docx").endswith("carta.docx"), "un .doc se guarda como .docx")
    r = D.escribir(d / "carta.docx", "docx", HTML, PAGINA, "Carta")
    si(r.get("bytes", 0) > 1000 and (d / "carta.docx").exists(), f"escribir: {r}")
    si("error" in D.escribir(d / "carta.txt", "docx", HTML), "escribir con la extensión cambiada tiene que fallar")


if __name__ == "__main__":
    for prueba in (prueba_docx, prueba_docx_word, prueba_odt_rtf_md_txt, prueba_lista_blanca, prueba_leer):
        try:
            prueba()
        except Exception as e:
            import traceback
            traceback.print_exc()
            mal(f"{prueba.__name__} reventó: {type(e).__name__}: {e}")
    if FALLAS:
        print(f"\n{len(FALLAS)} falla(s)")
        sys.exit(1)
    print("\ndocumento_archivo: todo OK (Word sin Office, ida y vuelta)")
