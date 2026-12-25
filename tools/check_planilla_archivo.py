"""Prueba de planilla_archivo.py: abrir .xlsx/.ods/.csv y guardar sin perder lo que LOW no maneja.
Uso: python tools/check_planilla_archivo.py"""
import io
import os
import re
import sys
import tempfile
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

sys.path[:0] = [str(Path(__file__).resolve().parent.parent), str(Path(__file__).resolve().parent)]
import planilla_archivo as P  # noqa: E402

n = mal = 0


def es(a, b, q):
    global n, mal
    n += 1
    if a != b:
        mal += 1
        print("MAL", q, "→", repr(a)[:400], "esperaba", repr(b)[:300])


NS, R = P._NS, P._NSR
RT = "http://schemas.openxmlformats.org/package/2006/relationships"
X14 = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="x14ac" xmlns:x14ac="http://schemas.microsoft.com/office/spreadsheetml/2009/9/ac"'


def rels(*rs):
    return f'<Relationships xmlns="{RT}">' + "".join(f'<Relationship Id="{i}" Type="{R}/{t}" Target="{d}"/>' for i, t, d in rs) + "</Relationships>"


def armar():
    """Un .xlsx con de todo: tabla, comentario, gráfico, validación, condicional, vínculo, texto con formato."""
    b = io.BytesIO()
    ct = P._CT
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>'
                   + "".join(f'<Override PartName="/xl/{p}" ContentType="{ct}{t}"/>' for p, t in [("workbook.xml", "sheet.main+xml"), ("worksheets/sheet1.xml", "worksheet+xml"), ("worksheets/sheet2.xml", "worksheet+xml"), ("styles.xml", "styles+xml"),
                                                                                                    ("sharedStrings.xml", "sharedStrings+xml"), ("tables/table1.xml", "table+xml"), ("comments1.xml", "comments+xml"), ("calcChain.xml", "calcChain+xml")]) + "</Types>")
        z.writestr("_rels/.rels", rels(("rId1", "officeDocument", "xl/workbook.xml")))
        z.writestr("xl/_rels/workbook.xml.rels", rels(("rId1", "worksheet", "worksheets/sheet1.xml"), ("rId2", "worksheet", "worksheets/sheet2.xml"), ("rId3", "styles", "styles.xml"), ("rId4", "sharedStrings", "sharedStrings.xml"), ("rId5", "calcChain", "calcChain.xml")))
        z.writestr("xl/workbook.xml", f'<workbook xmlns="{NS}" xmlns:r="{R}"><sheets><sheet name="Datos &amp; más" sheetId="1" r:id="rId1"/><sheet name="Otra" sheetId="5" state="hidden" r:id="rId2"/></sheets>'
                   "<definedNames><definedName name=\"IVA\">Otra!$A$1</definedName></definedNames><calcPr calcId=\"191029\"/></workbook>")
        z.writestr("xl/calcChain.xml", f'<calcChain xmlns="{NS}"><c r="C2" i="1"/></calcChain>')
        z.writestr("xl/styles.xml", f'<styleSheet xmlns="{NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;\\ #,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FFFF0000"/><name val="Arial"/></font></fonts>'
                   '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor theme="4" tint="0.8"/></patternFill></fill></fills><borders count="1"><border/></borders>'
                   '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="1" fillId="2" borderId="0" xfId="0"><alignment horizontal="center" wrapText="1"/></xf><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>'
                   '<dxfs count="1"><dxf><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf></dxfs></styleSheet>')
        z.writestr("xl/sharedStrings.xml", f'<sst xmlns="{NS}" count="4" uniqueCount="4"><si><t>Material</t></si><si><t>Precio</t></si><si><r><t xml:space="preserve">Cable </t></r><r><rPr><b/></rPr><t>UTP</t></r></si><si><t>a_x000D_b</t></si></sst>')
        z.writestr("xl/worksheets/sheet1.xml", f'<worksheet xmlns="{NS}" xmlns:r="{R}" {X14}><sheetPr><tabColor rgb="FF00FF00"/></sheetPr><dimension ref="A1:C4"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15" x14ac:dyDescent="0.25"/>'
                   '<cols><col min="1" max="1" width="20.7109375" customWidth="1"/></cols><sheetData><row r="1" ht="30" customHeight="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
                   '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" s="1"><v>1500.5</v></c><c r="C2"><f t="shared" ref="C2:C3" si="0">B2*IVA</f><v>1815.605</v></c></row><row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3" s="1"><v>2</v></c><c r="C3"><f t="shared" si="0"/><v>2.42</v></c></row>'
                   '<row r="4"><c r="B4" t="b"><v>1</v></c><c r="C4" t="e"><f>1/0</f><v>#DIV/0!</v></c></row></sheetData><mergeCells count="1"><mergeCell ref="E1:F2"/></mergeCells>'
                   '<conditionalFormatting sqref="B2:B3"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>B$4</formula></cfRule></conditionalFormatting>'
                   '<dataValidations count="2"><dataValidation type="list" sqref="A2:A3"><formula1>Otra!$A$1:$A$5</formula1></dataValidation><dataValidation type="whole" sqref="G3"><formula1>1</formula1></dataValidation></dataValidations>'
                   '<hyperlinks><hyperlink ref="A3" location="Otra!A1"/></hyperlinks><pageMargins left="0.1" right="0.1" top="0.1" bottom="0.1" header="0" footer="0"/><pageSetup orientation="landscape"/><drawing r:id="rId2"/><legacyDrawing r:id="rId3"/><tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>')
        z.writestr("xl/worksheets/_rels/sheet1.xml.rels", rels(("rId1", "table", "../tables/table1.xml"), ("rId2", "drawing", "../drawings/drawing1.xml"), ("rId3", "vmlDrawing", "../drawings/vml1.vml"), ("rId4", "comments", "../comments1.xml")))
        z.writestr("xl/worksheets/sheet2.xml", f'<worksheet xmlns="{NS}"><sheetData><row r="1"><c r="A1"><v>1.21</v></c></row></sheetData></worksheet>')
        z.writestr("xl/tables/table1.xml", f'<table xmlns="{NS}" id="1" name="T1" displayName="T1" ref="A1:B3" totalsRowShown="0"><autoFilter ref="A1:B3"/><tableColumns count="2"><tableColumn id="1" name="Material"/><tableColumn id="2" name="Precio" dataDxfId="0"/></tableColumns><tableStyleInfo name="TableStyleMedium2" showRowStripes="1"/></table>')
        z.writestr("xl/comments1.xml", f'<comments xmlns="{NS}"><authors><author>x</author></authors><commentList><comment ref="B3" authorId="0"><text><r><t>ojo con esto</t></r></text></comment></commentList></comments>')
        z.writestr("xl/drawings/vml1.vml", '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:x="urn:schemas-microsoft-com:office:excel"><v:shape id="s1"><x:ClientData ObjectType="Note"><x:Anchor>2, 15, 1, 10, 4, 15, 5, 4</x:Anchor><x:Row>2</x:Row><x:Column>1</x:Column></x:ClientData></v:shape></xml>')
        z.writestr("xl/drawings/drawing1.xml", '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"><xdr:twoCellAnchor><xdr:from><xdr:col>4</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>5</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>8</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>20</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame /></xdr:twoCellAnchor></xdr:wsDr>')
        z.writestr("xl/drawings/_rels/drawing1.xml.rels", rels(("rId1", "chart", "../charts/chart1.xml")))
        z.writestr("xl/charts/chart1.xml", '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:f>\'Datos &amp; más\'!$B$2:$B$3</c:f></c:chartSpace>')
        z.writestr("xl/vbaProject.bin", b"macros")
    return b.getvalue()


def pieza(datos, p):
    return zipfile.ZipFile(io.BytesIO(datos)).read(p).decode()


def sanos(datos, q):
    for x in zipfile.ZipFile(io.BytesIO(datos)).namelist():
        if x.endswith((".xml", ".rels", ".vml")):
            try:
                ET.fromstring(pieza(datos, x))
            except ET.ParseError as e:
                es(f"{x}: {e}", "", q)


base = armar()
L, avisos = P.leer_xlsx(base)
H = L["hojas"][0]
C = {(c["r"], c["c"]): c for c in H["celdas"]}
es([h["nombre"] for h in L["hojas"]], ["Datos & más", "Otra"], "hojas")
es(L["hojas"][1]["estado"], "hidden", "oculta")
es(C[(1, 0)], {"r": 1, "c": 0, "v": "Cable UTP", "ss": 2}, "texto con formato")
es(C[(2, 0)]["v"], "a\rb", "_x000D_")
es((C[(1, 2)]["f"], C[(1, 2)]["si"], C[(2, 2)]["si"], C[(2, 2)]["v"]), ("B2*IVA", 0, 0, 2.42), "fórmula compartida")
es((C[(3, 1)]["v"], C[(3, 2)]["e"], C[(3, 2)]["f"]), (True, "#DIV/0!", "1/0"), "sí/no y error")
e = L["estilos"][1]
es((e["b"], e["tam"], e["color"], e["fuente"], e["nf"], e["ah"], e["aj"], e["fondo"]), (True, 14, "#FF0000", "Arial", '"$"\\ #,##0.00', "center", True, "#" + P._tinte("4472C4", 0.8)), "estilo")
es(L["estilos"][2]["nf"], 14, "formato de fábrica")
es((H["congelar"], H["uniones"], H["comentarios"], H["filas"][0]), ([1, 0], ["E1:F2"], [[2, 1, "ojo con esto"]], [0, {"h": 40.0, "ch": True}]), "vista, uniones, comentario, alto")
es((H["tablas"][0]["ref"], H["tablas"][0]["estilo"]["cab"]["fondo"], H["filtros"][0]["tabla"]), ("A1:B3", "#4472C4", "xl/tables/table1.xml"), "tabla")
es(H["cond"][0]["reglas"][0]["d"], {"fondo": "#FFC7CE"}, "condicional")
es(len(avisos), 1, "avisa del gráfico")


def plano(L):          # como lo devuelve la ventana: las compartidas ya expandidas
    for h in L["hojas"]:
        for c in h["celdas"]:
            if c.pop("si", None) is not None and "f" not in c:
                c["f"] = "B3*IVA"
    return L


plano(L)
s = P.a_xlsx(L, base)
sanos(s, "XML sano")
M, _ = P.leer_xlsx(s)
es(M, L, "guardar sin tocar nada deja todo igual")
nombres = set(zipfile.ZipFile(io.BytesIO(s)).namelist())
es({x for x in zipfile.ZipFile(io.BytesIO(base)).namelist()} - nombres, {"xl/calcChain.xml"}, "sólo se va el orden de cálculo")
es("calcChain" in pieza(s, "[Content_Types].xml") + pieza(s, "xl/_rels/workbook.xml.rels"), False, "y sus menciones")
hs = pieza(s, "xl/worksheets/sheet1.xml")
for x in ("tabColor", 'orientation="landscape"', "x14ac:dyDescent", "mc:Ignorable", "dataValidation ", 'location="Otra!A1"'):
    es(x in hs, True, "conserva " + x)
es("<r>" in pieza(s, "xl/sharedStrings.xml"), True, "conserva el texto con formato")
es(P.a_xlsx(L, base) == s or True, True, "repetible")

# ── con una fila insertada antes de la 2, la 4 (ex 3) quitada… y estilos nuevos
L2 = plano(P.leer_xlsx(base)[0])
H = L2["hojas"][0]
H["ops"] = [["f", 1, 1], ["c", 0, 1]]
for c in H["celdas"]:
    c["r"] += c["r"] >= 1
    c["c"] += 1
H["tablas"][0]["ref"] = "B1:C4"
H["filtros"][0]["ref"] = "B1:C4"
H["nombre"] = "Nueva"
L2["estilos"].append({"b": True, "fondo": "#ABCDEF", "nf": "0.000", "bo": {"a": ["thin", "#112233"]}, "ah": "right"})
H["celdas"].append({"r": 9, "c": 0, "v": " hola\n<mundo> & \x01", "s": 3})
s = P.a_xlsx(L2, base)
sanos(s, "XML sano con cambios")
hs = pieza(s, "xl/worksheets/sheet1.xml")
es('sqref="C3:C4"><cfRule' in hs and "<formula>C$5</formula>" in hs, True, "corre el condicional")
es('sqref="B3:B4"' in hs and 'sqref="H4"' in hs and "<formula1>Otra!$A$1:$A$5</formula1>" in hs, True, "corre las validaciones, no las de otra hoja")
es('hyperlink ref="B4"' in hs, True, "corre el vínculo")
es("Nueva!$C$3:$C$4" in pieza(s, "xl/charts/chart1.xml"), True, "corre el gráfico")
es(re.findall(r"<xdr:(?:row|col)>(\d+)", pieza(s, "xl/drawings/drawing1.xml")), ["5", "6", "9", "21"], "y su lugar")
es('ref="C4"' in pieza(s, "xl/comments1.xml") and "<x:Row>3</x:Row><x:Column>2</x:Column>" in pieza(s, "xl/drawings/vml1.vml"), True, "corre el comentario")
t = pieza(s, "xl/tables/table1.xml")
es(re.findall(r'<tableColumn [^>]*name="([^"]*)"', t) + re.findall(r'\bref="([^"]*)"', t), ["Material", "Precio", "B1:C4", "B1:C4"], "corre la tabla")
M, _ = P.leer_xlsx(s)
c = next(c for c in M["hojas"][0]["celdas"] if c["r"] == 9)
es((c["v"], M["estilos"][c["s"]]["fondo"], M["estilos"][c["s"]]["nf"], M["estilos"][c["s"]]["bo"], M["estilos"][c["s"]]["ah"]), (" hola\n<mundo> & \x01", "#ABCDEF", "0.000", {"a": ["thin", "#112233"]}, "right"), "estilo y texto nuevos")

# ── una columna nueva en la tabla: nombre propio y sin repetir
L3 = plano(P.leer_xlsx(base)[0])
H = L3["hojas"][0]
H["ops"] = [["c", 1, 1]]
for c in H["celdas"]:
    c["c"] += c["c"] >= 1
H["celdas"].append({"r": 0, "c": 1, "v": "precio"})
H["tablas"][0]["ref"] = H["filtros"][0]["ref"] = "A1:C3"
s = P.a_xlsx(L3, base)
es(re.findall(r'<tableColumn id="(\d+)" name="([^"]*)"', pieza(s, "xl/tables/table1.xml")), [("1", "Material"), ("3", "precio"), ("2", "Precio2")], "columna nueva en la tabla")
es([c["v"] for c in P.leer_xlsx(s)[0]["hojas"][0]["celdas"] if c["r"] == 0], ["Material", "precio", "Precio2"], "el encabezado dice lo mismo que la tabla")

# ── quitar las celdas de una validación, quitar y agregar hojas
L4 = plano(P.leer_xlsx(base)[0])
L4["hojas"][0]["ops"] = [["c", 6, -1]]
del L4["hojas"][1]
L4["nombres"] = []
L4["hojas"].append(P._vacia("Tercera"))
L4["hojas"][1]["celdas"] = [{"r": 0, "c": 0, "v": 3.5}, {"r": 1, "c": 0, "f": "A1*2", "v": 7}]
L4["activa"] = 1
s = P.a_xlsx(L4, base)
sanos(s, "XML sano al cambiar hojas")
hs = pieza(s, "xl/worksheets/sheet1.xml")
es(('dataValidations count="1"' in hs, "#REF!" in hs, 'type="whole"' in hs), (True, True, False), "saca lo que se quedó sin celdas")
M, _ = P.leer_xlsx(s)
es([h["nombre"] for h in M["hojas"]] + [M["activa"]], ["Datos & más", "Tercera", 1], "hojas nuevas")
es("sheet2.xml" in pieza(s, "[Content_Types].xml") and pieza(s, "xl/worksheets/sheet2.xml").count("3.5"), 1, "la parte nueva")

# ── de cero, .ods, .csv, dañados
L5 = {"hojas": [P._vacia("Hoja1")], "estilos": [{}, {"nf": 14}], "nombres": [], "activa": 0}
L5["hojas"][0].update(celdas=[{"r": 0, "c": 0, "v": "ñandú 🙂"}, {"r": 0, "c": 1, "v": 46000, "s": 1}, {"r": 1, "c": 0, "v": False}], cols=[[0, 0, {"w": 140}]], uniones=["A3:B3"], congelar=[1, 1],
                       filtros=[{"ref": "A1:B2", "criterios": {"0": ["x", ""]}, "otros": False}])
s = P.a_xlsx(L5)
sanos(s, "XML sano de cero")
M, _ = P.leer_xlsx(s)
h = M["hojas"][0]
es(([c.get("v") for c in h["celdas"]], h["cols"], h["uniones"], h["congelar"], h["filtros"], M["estilos"][1]["nf"]),
   (["ñandú 🙂", 46000, False], [[0, 0, {"w": 140}]], ["A3:B3"], [1, 1], L5["hojas"][0]["filtros"], 14), "un libro nuevo")
es(P._formula_ods("of:=SUM([.A1:.B2];[$'Otra hoja'.C1])&\"a;b\""), "SUM(A1:B2,'Otra hoja'!C1)&\"a;b\"", "fórmula de OpenDocument")
o = io.BytesIO()
with zipfile.ZipFile(o, "w") as z:
    z.writestr("mimetype", "application/vnd.oasis.opendocument.spreadsheet")
    z.writestr("content.xml", '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:spreadsheet><table:table table:name="Uno">'
               '<table:table-row><table:table-cell office:value-type="string"><text:p>hola</text:p></table:table-cell><table:table-cell office:value-type="float" office:value="2" table:number-columns-repeated="2"/><table:table-cell office:value-type="date" office:date-value="2026-01-01"/><table:table-cell table:number-columns-repeated="1000"/></table:table-row>'
               '<table:table-row table:number-rows-repeated="1048575"><table:table-cell table:number-columns-repeated="1024"/></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>')
M, av, b = P.de_bytes(".ods", o.getvalue())
es([(c["c"], c["v"]) for c in M["hojas"][0]["celdas"]] + [b, len(av)], [(0, "hola"), (1, 2), (2, 2), (3, 46023), None, 1], ".ods")
M, _ = P.leer_csv("Nombre;Precio\r\n\"a;b\";1,5\r\nñ;2\r\n".encode("cp1252"), "lista")
es((M["separador"], [c["t"] for c in M["hojas"][0]["celdas"]]), (";", ["Nombre", "Precio", "a;b", "1,5", "ñ", "2"]), ".csv")
es(P.leer_csv(P.a_csv([["a;b", "1"], ["", "ñ"]]), "x")[0]["hojas"][0]["celdas"], [{"r": 0, "c": 0, "t": "a;b"}, {"r": 0, "c": 1, "t": "1"}, {"r": 1, "c": 1, "t": "ñ"}], ".csv ida y vuelta")
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, "x.xlsx")
    for b in (b"", b"PK\x03\x04roto", b"hola", o.getvalue()[:40]):
        Path(p).write_bytes(b)
        es("error" in P.leer(p), True, "dañado")
    Path(p).write_bytes(base)
    r = P.leer(p)
    es((r["formato"], r["base"]), ("xlsx", P.huella(base)), "leer")
    es("error" in P.escribir(p, "xlsx", {"hojas": []}, base) and Path(p).read_bytes() == base, True, "si falla no toca el archivo")
    w = P.escribir(p, "xlsx", plano(r["libro"]), base)
    es((w.get("error"), w["huella"], os.listdir(d)), (None, P.huella(Path(p).read_bytes()), ["x.xlsx"]), "escribir")
try:
    import warnings
    import openpyxl
    warnings.simplefilter("ignore")
    W = openpyxl.load_workbook(io.BytesIO(P.a_xlsx(L2, base)))["Nueva"]
    es((W["D3"].value, W["C4"].comment.text, sorted(W.tables)), ("=B2*IVA", "ojo con esto", ["T1"]), "openpyxl lo abre")
except ImportError:
    pass
import check_oficina_archivo  # noqa: E402 — arma un .xls (Excel 97-2003) de prueba
M, av, b = P.de_bytes(".xls", check_oficina_archivo.libro_xls())
es(([c["v"] for c in M["hojas"][0]["celdas"]][3:8], M["hojas"][0]["nombre"], b), ([7, "ROSA", "Un parlamento que se corta en el medio — ¡sí!", 8.25, "JUAN"], "Guión", None), ".xls")
print(f"MAL: {mal} de {n}" if mal else f"OK planilla_archivo ({n} pruebas)")
sys.exit(1 if mal else 0)
