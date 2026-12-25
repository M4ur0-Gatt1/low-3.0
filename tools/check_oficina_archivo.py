"""Leer Word y Excel sin Office (oficina_archivo.py).

Arma cada archivo acá mismo, byte por byte (sin Office, sin LibreOffice, sin
librerías de afuera), y comprueba que se lee:

1. .docx con estilos, sangrías y alineación (heredados del estilo).
2. .odt con estilos automáticos que heredan el nombre del estilo padre.
3. .doc (Word 97-2003): un archivo compuesto con WordDocument y 1Table,
   con texto comprimido y en UTF-16, campos y celdas; además el mini flujo
   (flujos chicos) y un .doc protegido o cortado da un error claro.
4. .xlsx con cadenas compartidas, en línea, números y booleanos, y la ruta
   de cada hoja tomada de las relaciones.
5. .xls (BIFF8): SST partida por un CONTINUE en medio de una cadena,
   LABELSST, LABEL, NUMBER, RK, MULRK y fórmula con texto.
6. .ods con celdas repetidas, y .csv con punto y coma.
7. guion_archivo.leer_editor: devuelve párrafos u hojas; un .docx con
   extensión .doc se lee igual; el .doc entra también al storyboard.
8. Un archivo roto devuelve {error}, nunca una excepción.

Uso: python tools/check_oficina_archivo.py
"""
from __future__ import annotations

import io
import struct
import sys
import tempfile
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

import guion_archivo as G     # noqa: E402
import oficina_archivo as O   # noqa: E402

FALLAS = []


def mal(msg):
    FALLAS.append(msg)
    print("  FALLA:", msg)


def igual(visto, esperado, que):
    if visto != esperado:
        mal(f"{que}: {visto!r} (esperaba {esperado!r})")


# ── un archivo compuesto mínimo (CFB v3, sectores de 512) ──────────────────

FIN, LIBRE, SECT_FAT = 0xFFFFFFFE, 0xFFFFFFFF, 0xFFFFFFFD


def compuesto(flujos: dict) -> bytes:
    """{nombre: bytes} → archivo compuesto. Los flujos de menos de 4096
    bytes van al mini flujo, como hace Office."""
    S, M = 512, 64
    grandes = {n: d for n, d in flujos.items() if len(d) >= 4096}
    chicos = {n: d for n, d in flujos.items() if len(d) < 4096}
    sectores, fat = [], []

    def poner(datos):
        if not datos:
            return FIN
        n = (len(datos) + S - 1) // S
        ini = len(sectores)
        for k in range(n):
            sectores.append(datos[k * S:(k + 1) * S].ljust(S, b"\0"))
            fat.append(ini + k + 1 if k < n - 1 else FIN)
        return ini

    inicio = {}
    for n, d in grandes.items():
        inicio[n] = poner(d)
    mini, minifat = b"", []
    for n, d in chicos.items():
        if not d:
            inicio[n] = FIN
            continue
        k = (len(d) + M - 1) // M
        ini = len(mini) // M
        mini += d.ljust(k * M, b"\0")
        minifat += [ini + j + 1 if j < k - 1 else FIN for j in range(k)]
        inicio[n] = ini
    mini_ini = poner(mini)
    minifat_ini = poner(struct.pack("<%dI" % len(minifat), *minifat)) if minifat else FIN
    n_minifat = (len(minifat) * 4 + S - 1) // S

    def entrada(nombre, tipo, ini, size, hijo=LIBRE, derecho=LIBRE):
        nom = (nombre + "\0").encode("utf-16-le")
        e = nom.ljust(64, b"\0") + struct.pack("<HBB", len(nom), tipo, 1)
        e += struct.pack("<III", LIBRE, derecho, hijo) + b"\0" * 16 + b"\0" * 4 + b"\0" * 16
        e += struct.pack("<III", ini, size, 0)
        return e

    nombres = list(flujos)
    dirs = entrada("Root Entry", 5, mini_ini if mini else FIN, len(mini), hijo=1 if nombres else LIBRE)
    for k, n in enumerate(nombres):
        dirs += entrada(n, 2, inicio[n], len(flujos[n]), derecho=k + 2 if k + 1 < len(nombres) else LIBRE)
    while len(dirs) % S:
        dirs += entrada("", 0, 0, 0)[:0] or b"\0" * 128
    dir_ini = poner(dirs)
    # la FAT al final: cuántos sectores ocupa contándose a sí misma
    n_fat = 1
    while (len(sectores) + n_fat) > n_fat * (S // 4):
        n_fat += 1
    fat_ini = len(sectores)
    fat += [SECT_FAT] * n_fat
    fat += [LIBRE] * (n_fat * (S // 4) - len(fat))
    crudo = struct.pack("<%dI" % len(fat), *fat)
    for k in range(n_fat):
        sectores.append(crudo[k * S:(k + 1) * S])
    difat = [fat_ini + k for k in range(n_fat)] + [LIBRE] * (109 - n_fat)
    cab = O._FIRMA_CFB + b"\0" * 16 + struct.pack("<HHHHH", 0x3E, 3, 0xFFFE, 9, 6) + b"\0" * 6
    cab += struct.pack("<IIIIIIIII", 0, n_fat, dir_ini, 0, 4096, minifat_ini, n_minifat, FIN, 0)
    cab += struct.pack("<109I", *difat)
    return cab.ljust(S, b"\0") + b"".join(sectores)


def zipear(archivos: dict) -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        for n, d in archivos.items():
            z.writestr(n, d)
    return b.getvalue()


# ── 1. docx ────────────────────────────────────────────────────────────────

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def wp(texto, estilo=None, izq=None, jc=None):
    ppr = ""
    if estilo or izq is not None or jc:
        ppr = "<w:pPr>" + (f'<w:pStyle w:val="{estilo}"/>' if estilo else "") + \
              (f'<w:ind w:left="{izq}"/>' if izq is not None else "") + (f'<w:jc w:val="{jc}"/>' if jc else "") + "</w:pPr>"
    return f"<w:p>{ppr}<w:r><w:t xml:space=\"preserve\">{texto}</w:t></w:r></w:p>"


def docx(parrafos, estilos="") -> bytes:
    doc = f'<?xml version="1.0"?><w:document {W}><w:body>{"".join(parrafos)}</w:body></w:document>'
    sty = f'<?xml version="1.0"?><w:styles {W}>{estilos}</w:styles>'
    return zipear({"[Content_Types].xml": "<Types/>", "word/document.xml": doc, "word/styles.xml": sty})


def prueba_docx():
    print("1. docx")
    estilos = ('<w:style w:styleId="Personaje"><w:name w:val="Character"/><w:pPr><w:ind w:left="3168"/></w:pPr></w:style>'
               '<w:style w:styleId="Dialogo"><w:name w:val="Dialogue"/><w:pPr><w:ind w:left="1440"/></w:pPr></w:style>'
               '<w:style w:styleId="Centro"><w:name w:val="Titulo"/><w:pPr><w:jc w:val="center"/></w:pPr></w:style>')
    ps = O.docx_a_parrafos(docx([wp("INT. CASA - DÍA"), wp("ROSA", "Personaje"), wp("Hola.", "Dialogo"),
                                  wp("Mi título", "Centro"), wp("CORTE A:", jc="right", izq=5760)], estilos))
    igual([p["texto"] for p in ps], ["INT. CASA - DÍA", "ROSA", "Hola.", "Mi título", "CORTE A:"], "textos")
    igual(ps[1]["estilo"], "Character", "nombre del estilo")
    igual(ps[1]["sangria"], 2.2, "sangría heredada del estilo (pulgadas)")
    igual(ps[3]["alineado"], "centro", "alineación heredada")
    igual((ps[4]["alineado"], ps[4]["sangria"]), ("der", 4.0), "alineación y sangría propias")


# ── 2. odt ─────────────────────────────────────────────────────────────────

def prueba_odt():
    print("2. odt")
    ns = ('xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
          'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" '
          'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
          'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" '
          'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"')
    contenido = (f'<?xml version="1.0"?><office:document-content {ns}><office:automatic-styles>'
                 '<style:style style:name="P1" style:parent-style-name="Personaje"/></office:automatic-styles>'
                 '<office:body><office:text><text:p>EXT. PLAZA<text:s text:c="2"/>- NOCHE</text:p>'
                 '<text:p text:style-name="P1">JUAN</text:p></office:text></office:body></office:document-content>')
    estilos = (f'<?xml version="1.0"?><office:document-styles {ns}><office:styles>'
               '<style:style style:name="Personaje" style:display-name="Character">'
               '<style:paragraph-properties fo:margin-left="2.2in"/></style:style></office:styles></office:document-styles>')
    ps = O.odt_a_parrafos(zipear({"content.xml": contenido, "styles.xml": estilos}))
    igual([p["texto"] for p in ps], ["EXT. PLAZA  - NOCHE", "JUAN"], "textos (con espacios repetidos)")
    igual((ps[1]["estilo"], ps[1]["sangria"]), ("Character", 2.2), "estilo automático hereda nombre y sangría")


# ── 3. doc ─────────────────────────────────────────────────────────────────

def documento_word(texto: str, unicode_=False, protegido=False, relleno=0) -> bytes:
    """Un .doc mínimo: FIB, el texto en una pieza (o dos) y la tabla de piezas en 1Table."""
    fib = bytearray(0x400)
    struct.pack_into("<H", fib, 0, 0xA5EC)
    struct.pack_into("<H", fib, 0x0A, 0x0200 | (0x0100 if protegido else 0))
    struct.pack_into("<H", fib, 32, 14)                     # csw
    lw = 32 + 2 + 28 + 2
    struct.pack_into("<H", fib, 32 + 2 + 28, 22)            # cslw
    struct.pack_into("<I", fib, lw + 12, len(texto))        # ccpText
    rg = lw + 88 + 2
    struct.pack_into("<H", fib, lw + 88, 93)                # cbRgFcLcb
    fc_texto = len(fib)
    mitad = len(texto) // 2
    if unicode_:
        cuerpo = texto.encode("utf-16-le")
        piezas = [(0, len(texto), fc_texto)]
    else:
        a, b = texto[:mitad].encode("cp1252"), texto[mitad:].encode("cp1252")
        cuerpo = a + b
        piezas = [(0, mitad, (fc_texto * 2) | 0x40000000), (mitad, len(texto), ((fc_texto + len(a)) * 2) | 0x40000000)]
    wd = bytes(fib) + cuerpo + b"\0" * relleno
    cps = [p[0] for p in piezas] + [piezas[-1][1]]
    plc = struct.pack("<%dI" % len(cps), *cps) + b"".join(struct.pack("<HIH", 0, p[2], 0) for p in piezas)
    clx = b"\x01" + struct.pack("<H", 2) + b"\0\0" + b"\x02" + struct.pack("<I", len(plc)) + plc
    tabla = b"\0" * 16 + clx
    wd = bytearray(wd)
    assert rg + 33 * 8 == 0x1A2, "fcClx va en el offset 0x1A2 del FIB (MS-DOC)"
    struct.pack_into("<II", wd, rg + 33 * 8, 16, len(clx))
    return compuesto({"WordDocument": bytes(wd), "1Table": tabla})


def prueba_doc():
    print("3. doc (Word 97-2003)")
    texto = ("INT. COCINA - DÍA\rRosa entra.\r\rROSA\r(bajito)\r¿Hay café?\r"
             "\x13 PAGE \x14" + "7" + "\x15\rcelda1\x07celda2\x07\rCORTE A:\x0c")
    ps = O.leer(".doc", documento_word(texto, relleno=5000))["parrafos"]
    igual([p["texto"] for p in ps][:7], ["INT. COCINA - DÍA", "Rosa entra.", "", "ROSA", "(bajito)", "¿Hay café?", "7"],
          "párrafos del .doc comprimido (con campo: queda el resultado)")
    igual(ps[7]["texto"], "celda1\tcelda2\t", "celdas de tabla")
    igual(ps[8]["texto"], "CORTE A:", "salto de página corta el párrafo")
    # texto en UTF-16 y todo en el mini flujo (flujos chicos)
    chico = documento_word("EXT. MAR – NOCHE\r“Ñandú” dice: ok\r", unicode_=True)
    ps = O.leer(".doc", chico)["parrafos"]
    igual([p["texto"] for p in ps][:2], ["EXT. MAR – NOCHE", "“Ñandú” dice: ok"], "UTF-16 en el mini flujo")
    for datos, que, pista in ((documento_word("x\r", protegido=True), "protegido", "contraseña"),
                              (O._FIRMA_CFB + b"\0" * 100, "cortado", "")):
        try:
            O.leer(".doc", datos)
            mal(f".doc {que}: tenía que dar error")
        except O.ArchivoIlegible as e:
            if pista and pista not in str(e):
                mal(f".doc {que}: el error no dice {pista!r}: {e}")


# ── 4. xlsx ────────────────────────────────────────────────────────────────

S_NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
R_NS = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'


def xlsx(hojas: dict) -> bytes:
    """{nombre: [[valor]]}: texto va a sharedStrings (o en línea si empieza con «!»)."""
    compartidas, archivos, sheets, rels = [], {}, [], []
    for k, (nombre, filas) in enumerate(hojas.items()):
        celdas = []
        for f, fila in enumerate(filas):
            cs = []
            for c, v in enumerate(fila):
                ref = chr(65 + c) + str(f + 1)
                if v is None:
                    continue
                if isinstance(v, bool):
                    cs.append(f'<c r="{ref}" t="b"><v>{int(v)}</v></c>')
                elif isinstance(v, (int, float)):
                    cs.append(f'<c r="{ref}"><v>{v}</v></c>')
                elif v.startswith("!"):
                    cs.append(f'<c r="{ref}" t="inlineStr"><is><t>{v[1:]}</t></is></c>')
                else:
                    compartidas.append(v)
                    cs.append(f'<c r="{ref}" t="s"><v>{len(compartidas) - 1}</v></c>')
            celdas.append(f'<row r="{f + 1}">{"".join(cs)}</row>')
        archivos[f"xl/worksheets/hoja_{k}.xml"] = f'<worksheet {S_NS}><sheetData>{"".join(celdas)}</sheetData></worksheet>'
        sheets.append(f'<sheet name="{nombre}" sheetId="{k + 1}" r:id="rId{k + 1}"/>')
        rels.append(f'<Relationship Id="rId{k + 1}" Type="x" Target="worksheets/hoja_{k}.xml"/>')
    archivos["xl/workbook.xml"] = f'<workbook {S_NS} {R_NS}><sheets>{"".join(sheets)}</sheets></workbook>'
    archivos["xl/_rels/workbook.xml.rels"] = ('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                                              + "".join(rels) + "</Relationships>")
    archivos["xl/sharedStrings.xml"] = f'<sst {S_NS}>' + "".join(f"<si><t>{s}</t></si>" for s in compartidas) + "</sst>"
    return zipear(archivos)


def prueba_xlsx():
    print("4. xlsx")
    hojas = O.leer(".xlsx", xlsx({"Notas": [["nada"]], "Guion": [["Escena", "Lugar", "Personaje", "Diálogo"],
                                                                 [1, "!COCINA", "ROSA", "Hola"], [2.5, None, True, None], [], []]}))["hojas"]
    igual([h["nombre"] for h in hojas], ["Notas", "Guion"], "nombres de hoja")
    igual(hojas[1]["filas"], [["Escena", "Lugar", "Personaje", "Diálogo"], ["1", "COCINA", "ROSA", "Hola"], ["2.5", "", "VERDADERO", ""]],
          "celdas (compartidas, en línea, números, booleanos; sin filas vacías al final)")


# ── 5. xls ─────────────────────────────────────────────────────────────────

def reg(tipo, datos):
    return struct.pack("<HH", tipo, len(datos)) + datos


def cadena8(s, largo16=True):
    alto = any(ord(c) > 255 for c in s)
    cuerpo = s.encode("utf-16-le" if alto else "latin-1")
    return (struct.pack("<H", len(s)) if largo16 else bytes([len(s)])) + bytes([1 if alto else 0]) + cuerpo


def libro_xls() -> bytes:
    sst_items = ["Escena", "Personaje", "Diálogo", "ROSA", "Un parlamento que se corta en el medio — ¡sí!"]
    cuerpo = struct.pack("<II", 6, len(sst_items)) + b"".join(cadena8(s) for s in sst_items)
    # partir la SST adentro de los caracteres de la última cadena (que es UTF-16)
    corte = len(cuerpo) - 20
    parte1, parte2 = cuerpo[:corte], cuerpo[corte:]
    sst = reg(0x00FC, parte1) + reg(0x003C, b"\x01" + parte2)
    hoja = (reg(0x0809, struct.pack("<HH", 0x0600, 0x0010) + b"\0" * 12)
            + reg(0x00FD, struct.pack("<HHHI", 0, 0, 0, 0)) + reg(0x00FD, struct.pack("<HHHI", 0, 1, 0, 1))
            + reg(0x00FD, struct.pack("<HHHI", 0, 2, 0, 2))
            + reg(0x027E, struct.pack("<HHHI", 1, 0, 0, (7 << 2) | 2))          # RK entero: 7
            + reg(0x00FD, struct.pack("<HHHI", 1, 1, 0, 3)) + reg(0x00FD, struct.pack("<HHHI", 1, 2, 0, 4))
            + reg(0x0203, struct.pack("<HHH", 2, 0, 0) + struct.pack("<d", 8.25))
            + reg(0x0204, struct.pack("<HHH", 2, 1, 0) + cadena8("JUAN"))
            + reg(0x0006, struct.pack("<HHH", 2, 2, 0) + b"\0\0\0\0\0\0\xff\xff" + b"\0" * 6)
            + reg(0x0207, cadena8("Fórmula con texto"))
            + reg(0x00BD, struct.pack("<HH", 3, 0) + struct.pack("<HI", 0, (9 << 2) | 2) + struct.pack("<HI", 0, (1050 << 2) | 3) + struct.pack("<H", 1))
            + reg(0x000A, b""))
    globales_sin_hoja = (reg(0x0809, struct.pack("<HH", 0x0600, 0x0005) + b"\0" * 12)
                         + reg(0x0085, struct.pack("<IBB", 0, 0, 0) + cadena8("Guión", largo16=False)) + sst + reg(0x000A, b""))
    # el desplazamiento de la hoja en BOUNDSHEET no lo usa el lector: va en orden
    return compuesto({"Workbook": globales_sin_hoja + hoja + b"\0" * 4200})


def prueba_xls():
    print("5. xls (Excel 97-2003)")
    hojas = O.leer(".xls", libro_xls())["hojas"]
    igual([h["nombre"] for h in hojas], ["Guión"], "nombre de la hoja")
    igual(hojas[0]["filas"], [["Escena", "Personaje", "Diálogo"],
                              ["7", "ROSA", "Un parlamento que se corta en el medio — ¡sí!"],
                              ["8.25", "JUAN", "Fórmula con texto"],
                              ["9", "10.5", ""]],
          "LABELSST, SST partida por CONTINUE, RK, NUMBER, LABEL, fórmula de texto y MULRK")


# ── 6. ods y csv ───────────────────────────────────────────────────────────

def prueba_ods_csv():
    print("6. ods y csv")
    ns = ('xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
          'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" '
          'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"')
    c = (f'<office:document-content {ns}><office:body><office:spreadsheet><table:table table:name="Hoja A">'
         '<table:table-row><table:table-cell><text:p>Personaje</text:p></table:table-cell>'
         '<table:table-cell table:number-columns-repeated="2"/><table:table-cell><text:p>Diálogo</text:p></table:table-cell></table:table-row>'
         '<table:table-row table:number-rows-repeated="1000000"><table:table-cell table:number-columns-repeated="16384"/></table:table-row>'
         '</table:table></office:spreadsheet></office:body></office:document-content>')
    hojas = O.leer(".ods", zipear({"content.xml": c}))["hojas"]
    igual(hojas, [{"nombre": "Hoja A", "filas": [["Personaje", "", "", "Diálogo"]]}], "ods con celdas y filas repetidas")
    hojas = O.leer(".csv", "Personaje;Diálogo\nROSA;\"Hola; ¿qué tal?\"\n".encode("cp1252"))["hojas"]
    igual(hojas[0]["filas"], [["Personaje", "Diálogo"], ["ROSA", "Hola; ¿qué tal?"]], "csv con ; y en cp1252")


# ── 7 y 8. leer_editor y el storyboard ─────────────────────────────────────

def prueba_editor():
    print("7. leer_editor y el storyboard")
    d = Path(tempfile.mkdtemp(prefix="oficina_"))
    (d / "guion.docx").write_bytes(docx([wp("INT. CASA - DÍA")]))
    (d / "guion_disfrazado.doc").write_bytes(docx([wp("EXT. RÍO - NOCHE")]))
    (d / "viejo.doc").write_bytes(documento_word("INT. BAR - NOCHE\rTodo oscuro.\r", relleno=5000))
    (d / "planilla.xlsx").write_bytes(xlsx({"H": [["Personaje", "Diálogo"], ["ROSA", "Hola"]]}))
    (d / "planilla.xls").write_bytes(libro_xls())
    (d / "roto.xlsx").write_bytes(b"PK\x03\x04 esto no es un zip")
    (d / "roto.xls").write_bytes(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\xff" * 700)
    (d / "foto.png").write_bytes(b"\x89PNG")
    r = G.leer_editor(d / "guion.docx")
    igual((r.get("formato"), r.get("parrafos", [{}])[0].get("texto")), ("documento", "INT. CASA - DÍA"), ".docx al editor")
    r = G.leer_editor(d / "guion_disfrazado.doc")
    igual(r.get("parrafos", [{}])[0].get("texto"), "EXT. RÍO - NOCHE", "un .docx con extensión .doc se lee igual")
    r = G.leer_editor(d / "viejo.doc")
    igual([p["texto"] for p in r.get("parrafos", [])][:2], ["INT. BAR - NOCHE", "Todo oscuro."], ".doc al editor")
    r = G.leer_editor(d / "planilla.xlsx")
    igual((r.get("formato"), r.get("hojas", [{}])[0].get("filas")), ("planilla", [["Personaje", "Diálogo"], ["ROSA", "Hola"]]), ".xlsx al editor")
    r = G.leer_editor(d / "planilla.xls")
    igual(r.get("formato"), "planilla", ".xls al editor")
    for n in ("roto.xlsx", "roto.xls", "foto.png"):
        r = G.leer_editor(d / n)
        if "error" not in r:
            mal(f"{n}: tenía que volver con error, volvió {list(r)}")
    r = G.leer(d / "viejo.doc")
    if "INT. BAR - NOCHE" not in r.get("texto", ""):
        mal(f"el .doc tiene que entrar también a «Del guion al storyboard»: {r}")
    if "*.doc;" not in G.TIPOS_EDITOR[0] or "*.xls;" not in G.TIPOS_EDITOR[0]:
        mal("el diálogo de Abrir del editor tiene que ofrecer .doc y .xls")


if __name__ == "__main__":
    for prueba in (prueba_docx, prueba_odt, prueba_doc, prueba_xlsx, prueba_xls, prueba_ods_csv, prueba_editor):
        try:
            prueba()
        except Exception as e:      # una prueba que revienta no tapa a las otras
            import traceback
            traceback.print_exc()
            mal(f"{prueba.__name__} reventó: {type(e).__name__}: {e}")
    if FALLAS:
        print(f"\n{len(FALLAS)} falla(s)")
        sys.exit(1)
    print("\noficina_archivo: todo OK (Word y Excel sin Office)")
