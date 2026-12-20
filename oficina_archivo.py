"""Leer Word y Excel sin Office (ni LibreOffice, ni librerías de afuera).

Pedido de Mauro (dic-2026): «también debe poder abrir excels y .docs, no
quiero usar nunca el paquete Office». Todo acá es Python puro, con lo que trae
el propio Python:

  - Word nuevo (.docx) y OpenDocument (.odt): son ZIP con XML adentro. Se
    leen los párrafos con su estilo, su sangría y su alineación: con eso el
    editor de guiones reconoce encabezados, personajes y diálogos.
  - Word viejo (.doc, 97-2003): un «archivo compuesto» (CFB) con el texto en
    el flujo WordDocument y la tabla de piezas en 0Table/1Table.
  - Excel nuevo (.xlsx) y OpenDocument (.ods): ZIP con XML; Excel viejo (.xls,
    97-2003): registros BIFF8 en el flujo Workbook del archivo compuesto.
  - CSV/TSV, con el separador adivinado.

Devuelve párrafos ({texto, estilo, sangria, alineado}) o filas (listas de
celdas en texto). Qué es cada cosa en el guion lo decide la ventana
(ui/guion/formato-guion.js: deParrafos y dePlanilla).

No importa webview: se prueba solo (tools/check_oficina_archivo.py).
"""
from __future__ import annotations

import csv
import io
import re
import struct
import zipfile
from xml.etree import ElementTree as ET

TOPE_FILAS = 20000
TOPE_COLUMNAS = 64


class ArchivoIlegible(ValueError):
    """El archivo no es lo que dice o viene protegido: el mensaje se muestra tal cual."""


# ── el archivo compuesto de Office (CFB / OLE2): .doc y .xls ───────────────

_FIRMA_CFB = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_FIN_CADENA = 0xFFFFFFFA                 # de acá para arriba: fin de cadena, libre, FAT, DIFAT


def es_compuesto(datos: bytes) -> bool:
    return datos[:8] == _FIRMA_CFB


def leer_compuesto(datos: bytes) -> dict:
    """{nombre de flujo: bytes} de un archivo compuesto de Office."""
    if not es_compuesto(datos):
        raise ArchivoIlegible("no es un archivo de Office 97-2003")
    u16 = lambda o: struct.unpack_from("<H", datos, o)[0]   # noqa: E731
    u32 = lambda o: struct.unpack_from("<I", datos, o)[0]   # noqa: E731
    tam = 1 << u16(0x1E)
    tam_mini = 1 << u16(0x20)
    if tam not in (512, 4096) or tam_mini != 64:
        raise ArchivoIlegible("el archivo compuesto está dañado (tamaño de sector)")
    dir_ini, corte_mini = u32(0x30), u32(0x38)
    minifat_ini, difat_ini, n_difat = u32(0x3C), u32(0x44), u32(0x48)
    n_sectores = max(0, (len(datos) - tam) // tam)

    def sector(i):
        if i >= n_sectores:
            raise ArchivoIlegible("el archivo compuesto está cortado")
        return datos[(i + 1) * tam:(i + 2) * tam]

    difat = [u32(0x4C + 4 * k) for k in range(109)]
    s = difat_ini
    for _ in range(min(n_difat, n_sectores)):
        if s >= _FIN_CADENA:
            break
        bloque = sector(s)
        vals = struct.unpack("<%dI" % (tam // 4), bloque)
        difat.extend(vals[:-1])
        s = vals[-1]
    fat = []
    for f in difat:
        if f < _FIN_CADENA:
            fat.extend(struct.unpack("<%dI" % (tam // 4), sector(f)))

    def cadena(inicio, tabla, leer, limite):
        out, s, vistos = [], inicio, 0
        while s < _FIN_CADENA:
            if s >= len(tabla) or vistos > limite:
                raise ArchivoIlegible("el archivo compuesto está dañado (cadena rota)")
            out.append(leer(s))
            s = tabla[s]
            vistos += 1
        return b"".join(out)

    directorio = cadena(dir_ini, fat, sector, len(fat))
    entradas = []
    for k in range(len(directorio) // 128):
        e = directorio[k * 128:(k + 1) * 128]
        largo = struct.unpack_from("<H", e, 0x40)[0]
        nombre = e[:max(0, largo - 2)].decode("utf-16-le", "replace")
        tipo = e[0x42]
        inicio, size = struct.unpack_from("<II", e, 0x74)
        entradas.append((nombre, tipo, inicio, size))
    if not entradas or entradas[0][1] != 5:
        raise ArchivoIlegible("el archivo compuesto no tiene raíz")
    raiz = entradas[0]
    mini_flujo = cadena(raiz[2], fat, sector, len(fat)) if raiz[3] else b""
    minifat = []
    if minifat_ini < _FIN_CADENA:
        crudo = cadena(minifat_ini, fat, sector, len(fat))
        minifat = list(struct.unpack("<%dI" % (len(crudo) // 4), crudo))
    mini = lambda i: mini_flujo[i * tam_mini:(i + 1) * tam_mini]   # noqa: E731

    flujos = {}
    for nombre, tipo, inicio, size in entradas[1:]:
        if tipo != 2:
            continue
        if size < corte_mini:
            datos_f = cadena(inicio, minifat, mini, len(minifat)) if size else b""
        else:
            datos_f = cadena(inicio, fat, sector, len(fat))
        flujos[nombre] = datos_f[:size]
    return flujos


# ── Word 97-2003 (.doc) ────────────────────────────────────────────────────

def _limpiar_doc(texto: str) -> str:
    """Los caracteres de control de Word: campos (se queda el resultado, no
    el código), celdas, saltos de página y de renglón."""
    out, pila = [], []           # pila de campos: True = mostrando el resultado
    for ch in texto:
        o = ord(ch)
        if o == 0x13:
            pila.append(False)
            continue
        if o == 0x14:
            if pila:
                pila[-1] = True
            continue
        if o == 0x15:
            if pila:
                pila.pop()
            continue
        if pila and not pila[-1]:
            continue
        if ch in "\r\x0c":
            out.append("\r")
        elif ch == "\x0b":
            out.append("\n")
        elif ch == "\x07":
            out.append("\t")
        elif ch == "\t" or o >= 0x20:
            out.append(ch)
    return "".join(out)


def doc_a_texto(datos: bytes) -> str:
    """El texto del documento principal de un .doc (Word 97-2003)."""
    flujos = leer_compuesto(datos)
    wd = flujos.get("WordDocument")
    if not wd or len(wd) < 0x200:
        raise ArchivoIlegible("no es un documento de Word (falta WordDocument)")
    if struct.unpack_from("<H", wd, 0)[0] != 0xA5EC:
        raise ArchivoIlegible("es un Word anterior a 1997: guardalo como .docx o .doc más nuevo")
    banderas = struct.unpack_from("<H", wd, 0x0A)[0]
    if banderas & 0x0100:
        raise ArchivoIlegible("el documento está protegido con contraseña")
    tabla = flujos.get("1Table" if banderas & 0x0200 else "0Table")
    if tabla is None:
        raise ArchivoIlegible("el documento de Word está incompleto (falta la tabla)")
    pos = 32
    csw = struct.unpack_from("<H", wd, pos)[0]
    pos += 2 + 2 * csw
    cslw = struct.unpack_from("<H", wd, pos)[0]
    lw = pos + 2
    ccp_texto = struct.unpack_from("<I", wd, lw + 3 * 4)[0]
    pos = lw + 4 * cslw
    pos += 2                                     # cbRgFcLcb
    fc_clx, lcb_clx = struct.unpack_from("<II", wd, pos + 33 * 8)   # fcClx: el par 33 de FibRgFcLcb97 (offset 0x1A2 del FIB)
    clx = tabla[fc_clx:fc_clx + lcb_clx]
    i = 0
    while i < len(clx) and clx[i] == 0x01:       # Prc: propiedades, se saltean
        i += 3 + struct.unpack_from("<H", clx, i + 1)[0]
    if i >= len(clx) or clx[i] != 0x02:
        raise ArchivoIlegible("el documento de Word no tiene tabla de piezas")
    lcb = struct.unpack_from("<I", clx, i + 1)[0]
    plc = clx[i + 5:i + 5 + lcb]
    n = (len(plc) - 4) // 12
    cps = struct.unpack_from("<%dI" % (n + 1), plc, 0)
    partes, total = [], 0
    for k in range(n):
        cp0, cp1 = cps[k], cps[k + 1]
        if cp1 <= cp0:
            continue
        fc = struct.unpack_from("<I", plc, 4 * (n + 1) + 8 * k + 2)[0]
        cuantos = min(cp1 - cp0, max(0, ccp_texto - total)) if ccp_texto else cp1 - cp0
        if cuantos <= 0:
            break
        if fc & 0x40000000:                      # comprimido: un byte por carácter (cp1252)
            ini = (fc & ~0x40000000) // 2
            partes.append(wd[ini:ini + cuantos].decode("cp1252", "replace"))
        else:
            partes.append(wd[fc:fc + 2 * cuantos].decode("utf-16-le", "replace"))
        total += cuantos
    return _limpiar_doc("".join(partes))


def doc_a_parrafos(datos: bytes) -> list:
    return [{"texto": t} for t in doc_a_texto(datos).split("\r")]


# ── Word nuevo (.docx) y OpenDocument (.odt) ───────────────────────────────

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_TEXT = "{urn:oasis:names:tc:opendocument:xmlns:text:1.0}"
_STYLE = "{urn:oasis:names:tc:opendocument:xmlns:style:1.0}"
_FO = "{urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0}"
_TABLE = "{urn:oasis:names:tc:opendocument:xmlns:table:1.0}"
_OFFICE = "{urn:oasis:names:tc:opendocument:xmlns:office:1.0}"


def _zip(datos: bytes) -> zipfile.ZipFile:
    try:
        return zipfile.ZipFile(io.BytesIO(datos))
    except zipfile.BadZipFile as e:
        raise ArchivoIlegible(f"el archivo está dañado o no es lo que dice ({e})")


def _xml(z, nombre):
    try:
        return ET.fromstring(z.read(nombre))
    except KeyError:
        raise ArchivoIlegible(f"le falta {nombre}")
    except ET.ParseError as e:
        raise ArchivoIlegible(f"{nombre} está dañado ({e})")


def _alineacion(v):
    v = (v or "").lower()
    return "centro" if v == "center" else "der" if v in ("right", "end") else "izq" if v else None


def docx_a_parrafos(datos: bytes) -> list:
    """Los párrafos de un .docx con su estilo (nombre), sangría izquierda en
    pulgadas y alineación, heredando lo que define el estilo."""
    z = _zip(datos)
    doc = _xml(z, "word/document.xml")
    estilos = {}
    if "word/styles.xml" in z.namelist():
        for s in _xml(z, "word/styles.xml").iter(_W + "style"):
            sid = s.get(_W + "styleId")
            nombre = s.find(_W + "name")
            ppr = s.find(_W + "pPr")
            ind = ppr.find(_W + "ind") if ppr is not None else None
            jc = ppr.find(_W + "jc") if ppr is not None else None
            base = s.find(_W + "basedOn")
            estilos[sid] = {"nombre": nombre.get(_W + "val") if nombre is not None else sid,
                            "izq": _twips(ind), "jc": jc.get(_W + "val") if jc is not None else None,
                            "base": base.get(_W + "val") if base is not None else None}

    def del_estilo(sid, clave, vueltas=0):
        e = estilos.get(sid)
        if not e or vueltas > 8:
            return None
        return e[clave] if e[clave] is not None else del_estilo(e["base"], clave, vueltas + 1)

    out = []
    cuerpo = doc.find(_W + "body")
    for p in (cuerpo.iter(_W + "p") if cuerpo is not None else []):
        ppr = p.find(_W + "pPr")
        sid = None
        izq = jc = None
        if ppr is not None:
            st = ppr.find(_W + "pStyle")
            sid = st.get(_W + "val") if st is not None else None
            izq = _twips(ppr.find(_W + "ind"))
            j = ppr.find(_W + "jc")
            jc = j.get(_W + "val") if j is not None else None
        if izq is None and sid:
            izq = del_estilo(sid, "izq")
        if jc is None and sid:
            jc = del_estilo(sid, "jc")
        partes = []
        for n in p.iter():
            if n.tag == _W + "t" and n.text:
                partes.append(n.text)
            elif n.tag == _W + "tab":
                partes.append("\t")
            elif n.tag in (_W + "br", _W + "cr"):
                partes.append("\n")
        out.append({"texto": "".join(partes), "estilo": estilos.get(sid, {}).get("nombre") if sid else None,
                    "sangria": izq, "alineado": _alineacion(jc)})
    return out


def _twips(ind):
    if ind is None:
        return None
    for clave in ("left", "start"):
        v = ind.get(_W + clave)
        if v is not None:
            try:
                return round(int(v) / 1440, 3)
            except ValueError:
                return None
    return None


def _odf_texto(n) -> str:
    out = [n.text or ""]
    for h in n:
        if h.tag == _TEXT + "s":
            out.append(" " * int(h.get(_TEXT + "c", "1")))
        elif h.tag == _TEXT + "tab":
            out.append("\t")
        elif h.tag == _TEXT + "line-break":
            out.append("\n")
        else:
            out.append(_odf_texto(h))
        out.append(h.tail or "")
    return "".join(out)


def _medida(v):
    m = re.match(r"^\s*(-?[\d.]+)\s*(in|cm|mm|pt)\s*$", v or "")
    if not m:
        return None
    n = float(m.group(1))
    return round({"in": n, "cm": n / 2.54, "mm": n / 25.4, "pt": n / 72}[m.group(2)], 3)


def odt_a_parrafos(datos: bytes) -> list:
    z = _zip(datos)
    raiz = _xml(z, "content.xml")
    estilos = {}
    fuentes = [raiz]
    if "styles.xml" in z.namelist():
        fuentes.append(_xml(z, "styles.xml"))
    for f in fuentes:
        for s in f.iter(_STYLE + "style"):
            props = s.find(_STYLE + "paragraph-properties")
            estilos[s.get(_STYLE + "name")] = {
                "nombre": s.get(_STYLE + "display-name") or s.get(_STYLE + "name"),
                "base": s.get(_STYLE + "parent-style-name"),
                "izq": _medida(props.get(_FO + "margin-left")) if props is not None else None,
                "jc": props.get(_FO + "text-align") if props is not None else None}
    def del_estilo(sid, clave, vueltas=0):
        e = estilos.get(sid)
        if not e or vueltas > 8:
            return None
        return e[clave] if e[clave] is not None else del_estilo(e["base"], clave, vueltas + 1)
    out = []
    for n in raiz.iter():
        if n.tag in (_TEXT + "p", _TEXT + "h"):
            sid = n.get(_TEXT + "style-name")
            nombre = estilos.get(sid, {}).get("nombre")
            # un estilo automático («P3») hereda el nombre de su estilo padre
            if sid in estilos and re.fullmatch(r"P\d+", estilos[sid]["nombre"] or "") and estilos[sid]["base"]:
                nombre = estilos.get(estilos[sid]["base"], {}).get("nombre")
            out.append({"texto": _odf_texto(n), "estilo": nombre, "sangria": del_estilo(sid, "izq"),
                        "alineado": _alineacion(del_estilo(sid, "jc"))})
    return out


# ── Excel nuevo (.xlsx) y OpenDocument (.ods) ──────────────────────────────

_S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
_R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_PKG = "{http://schemas.openxmlformats.org/package/2006/relationships}"


def _columna(ref):
    m = re.match(r"([A-Z]+)", ref or "")
    if not m:
        return None
    n = 0
    for c in m.group(1):
        n = n * 26 + ord(c) - 64
    return n - 1


def _numero(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return str(v)
    return str(int(f)) if f.is_integer() and abs(f) < 1e15 else repr(f)


def _filas_limpias(filas):
    """Sin filas vacías al final ni columnas vacías a la derecha."""
    filas = [[("" if c is None else str(c)).strip() for c in f[:TOPE_COLUMNAS]] for f in filas[:TOPE_FILAS]]
    while filas and not any(filas[-1]):
        filas.pop()
    ancho = max((max((k + 1 for k, c in enumerate(f) if c), default=0) for f in filas), default=0)
    return [f[:ancho] + [""] * (ancho - len(f[:ancho])) for f in filas]


def xlsx_a_hojas(datos: bytes) -> list:
    """[{nombre, filas}] de cada hoja de un .xlsx, en orden."""
    z = _zip(datos)
    compartidos = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in _xml(z, "xl/sharedStrings.xml").iter(_S + "si"):
            compartidos.append("".join(t.text or "" for t in si.iter(_S + "t")))
    libro = _xml(z, "xl/workbook.xml")
    rels = {}
    if "xl/_rels/workbook.xml.rels" in z.namelist():
        for r in _xml(z, "xl/_rels/workbook.xml.rels").iter(_PKG + "Relationship"):
            destino = r.get("Target", "")
            destino = destino.lstrip("/") if destino.startswith("/") else "xl/" + destino
            rels[r.get("Id")] = destino
    hojas = []
    for k, h in enumerate(libro.iter(_S + "sheet")):
        ruta = rels.get(h.get(_R + "id")) or f"xl/worksheets/sheet{k + 1}.xml"
        if ruta not in z.namelist():
            continue
        filas = {}
        for c in _xml(z, ruta).iter(_S + "c"):
            ref = c.get("r", "")
            col = _columna(ref)
            m = re.search(r"(\d+)$", ref)
            if col is None or not m or col >= TOPE_COLUMNAS:
                continue
            fila = int(m.group(1)) - 1
            if fila >= TOPE_FILAS:
                continue
            tipo = c.get("t")
            v = c.find(_S + "v")
            if tipo == "s" and v is not None:
                try:
                    valor = compartidos[int(v.text)]
                except (ValueError, IndexError):
                    valor = ""
            elif tipo == "inlineStr":
                valor = "".join(t.text or "" for t in c.iter(_S + "t"))
            elif tipo == "b" and v is not None:
                valor = "VERDADERO" if v.text == "1" else "FALSO"
            elif v is not None:
                valor = v.text or "" if tipo in ("str", "e") else _numero(v.text)
            else:
                continue
            filas.setdefault(fila, {})[col] = valor
        n = max(filas) + 1 if filas else 0
        tabla = [[filas.get(f, {}).get(c, "") for c in range(max((max(r) + 1 for r in filas.values()), default=0))] for f in range(n)]
        hojas.append({"nombre": h.get("name") or f"Hoja{k + 1}", "filas": _filas_limpias(tabla)})
    return hojas


def ods_a_hojas(datos: bytes) -> list:
    z = _zip(datos)
    raiz = _xml(z, "content.xml")
    hojas = []
    for t in raiz.iter(_TABLE + "table"):
        filas = []
        for r in t.iter(_TABLE + "table-row"):
            celdas = []
            for c in r:
                if c.tag not in (_TABLE + "table-cell", _TABLE + "covered-table-cell"):
                    continue
                textos = [_odf_texto(p) for p in c.findall(_TEXT + "p")]
                valor = "\n".join(textos) if textos else (c.get(_OFFICE + "value") or "")
                rep = min(int(c.get(_TABLE + "number-columns-repeated", "1")), TOPE_COLUMNAS)
                celdas.extend([valor] * rep)
                if len(celdas) >= TOPE_COLUMNAS:
                    break
            rep = min(int(r.get(_TABLE + "number-rows-repeated", "1")), 1 if not any(celdas) else TOPE_FILAS)
            filas.extend([celdas] * rep)
            if len(filas) >= TOPE_FILAS:
                break
        hojas.append({"nombre": t.get(_TABLE + "name") or f"Hoja{len(hojas) + 1}", "filas": _filas_limpias(filas)})
    return hojas


def csv_a_hojas(datos: bytes, nombre="Hoja1") -> list:
    texto = datos.decode("utf-8-sig", errors="replace")
    if "\ufffd" in texto:
        texto = datos.decode("cp1252", errors="replace")
    try:
        dialecto = csv.Sniffer().sniff(texto[:4000], delimiters=",;\t|")
    except csv.Error:
        dialecto = csv.excel_tab if texto.count("\t") > texto.count(",") else csv.excel
    return [{"nombre": nombre, "filas": _filas_limpias(list(csv.reader(io.StringIO(texto), dialecto)))}]


# ── Excel 97-2003 (.xls, BIFF8) ────────────────────────────────────────────

def _registros(flujo: bytes):
    """(tipo, datos, [datos de los CONTINUE que le siguen])."""
    i, n = 0, len(flujo)
    lista = []
    while i + 4 <= n:
        tipo, largo = struct.unpack_from("<HH", flujo, i)
        cuerpo = flujo[i + 4:i + 4 + largo]
        i += 4 + largo
        if tipo == 0x003C and lista:
            lista[-1][2].append(cuerpo)
        else:
            lista.append((tipo, cuerpo, []))
    return lista


class _Trozos:
    """Lee a través de un registro y sus CONTINUE. Al cruzar a un CONTINUE en
    medio de los caracteres de una cadena, el primer byte vuelve a decir si
    son de uno o de dos bytes (así es BIFF8)."""

    def __init__(s, trozos):
        s.trozos, s.k, s.i = trozos, 0, 0

    def _hay(s):
        while s.k < len(s.trozos) and s.i >= len(s.trozos[s.k]):
            s.k += 1
            s.i = 0
        return s.k < len(s.trozos)

    def bytes_(s, n):
        out = b""
        while n > 0 and s._hay():
            t = s.trozos[s.k]
            toma = t[s.i:s.i + n]
            out += toma
            s.i += len(toma)
            n -= len(toma)
        return out

    def u8(s):
        return s.bytes_(1)[0]

    def u16(s):
        return struct.unpack("<H", s.bytes_(2))[0]

    def u32(s):
        return struct.unpack("<I", s.bytes_(4))[0]

    def chars(s, cch, alto):
        out = []
        while cch > 0:
            if not s._hay():
                break
            disponible = len(s.trozos[s.k]) - s.i
            ancho = 2 if alto else 1
            cuantos = min(cch, disponible // ancho) if ancho == 2 else min(cch, disponible)
            if cuantos == 0:
                break
            crudo = s.trozos[s.k][s.i:s.i + cuantos * ancho]
            s.i += cuantos * ancho
            out.append(crudo.decode("utf-16-le" if alto else "latin-1", "replace"))
            cch -= cuantos
            if cch > 0:                                   # sigue en el próximo CONTINUE
                s.k += 1
                s.i = 0
                if not s._hay():
                    break
                alto = s.trozos[s.k][s.i] & 1
                s.i += 1
        return "".join(out)

    def cadena(s, largo16=True):
        cch = s.u16() if largo16 else s.u8()
        flags = s.u8()
        runs = s.u16() if flags & 0x08 else 0
        ext = s.u32() if flags & 0x04 else 0
        texto = s.chars(cch, flags & 0x01)
        s.bytes_(4 * runs + ext)
        return texto


def _rk(v):
    if v & 0x02:
        n = float(v >> 2) if not (v >> 31) else float((v >> 2) - (1 << 30))
    else:
        n = struct.unpack("<d", struct.pack("<Q", (v & 0xFFFFFFFC) << 32))[0]
    if v & 0x01:
        n /= 100
    return n


def xls_a_hojas(datos: bytes) -> list:
    flujos = leer_compuesto(datos)
    flujo = flujos.get("Workbook")
    if flujo is None:
        if "Book" in flujos:
            raise ArchivoIlegible("es un Excel 5/95: guardalo como .xlsx o como .xls 97-2003")
        raise ArchivoIlegible("no es un libro de Excel (falta Workbook)")
    sst, hojas, actual, nombres, fila_formula = [], [], None, [], None
    for tipo, cuerpo, conts in _registros(flujo):
        if tipo == 0x002F:
            raise ArchivoIlegible("el libro está protegido con contraseña")
        if tipo == 0x0809:                                     # BOF
            clase = struct.unpack_from("<H", cuerpo, 2)[0] if len(cuerpo) >= 4 else 0
            actual = {"celdas": {}} if clase == 0x0010 else None
            continue
        if tipo == 0x000A:                                     # EOF
            if actual is not None:
                hojas.append(actual)
            actual = None
            continue
        if tipo == 0x0085 and len(cuerpo) >= 8:                # BOUNDSHEET: el nombre de cada hoja
            t = _Trozos([cuerpo[6:]] + conts)
            try:
                nombres.append(t.cadena(largo16=False))
            except (struct.error, IndexError):
                nombres.append("")
            continue
        if tipo == 0x00FC:                                     # SST: las cadenas compartidas
            t = _Trozos([cuerpo] + conts)
            t.u32()
            unicas = t.u32()
            for _ in range(unicas):
                try:
                    sst.append(t.cadena())
                except (struct.error, IndexError):
                    break
            continue
        if actual is None:
            continue
        cel = actual["celdas"]
        try:
            if tipo == 0x00FD:                                 # LABELSST
                f, c, _, i = struct.unpack_from("<HHHI", cuerpo)
                cel[(f, c)] = sst[i] if i < len(sst) else ""
            elif tipo == 0x0204:                               # LABEL
                f, c = struct.unpack_from("<HH", cuerpo)
                cel[(f, c)] = _Trozos([cuerpo[6:]] + conts).cadena()
            elif tipo == 0x0203:                               # NUMBER
                f, c = struct.unpack_from("<HH", cuerpo)
                cel[(f, c)] = _numero(struct.unpack_from("<d", cuerpo, 6)[0])
            elif tipo == 0x027E:                               # RK
                f, c, _, v = struct.unpack_from("<HHHI", cuerpo)
                cel[(f, c)] = _numero(_rk(v))
            elif tipo == 0x00BD:                               # MULRK
                f, c0 = struct.unpack_from("<HH", cuerpo)
                n = (len(cuerpo) - 6) // 6
                for k in range(n):
                    v = struct.unpack_from("<I", cuerpo, 4 + 6 * k + 2)[0]
                    cel[(f, c0 + k)] = _numero(_rk(v))
            elif tipo == 0x0006:                               # FORMULA: el valor guardado
                f, c = struct.unpack_from("<HH", cuerpo)
                if cuerpo[12:14] == b"\xff\xff":
                    fila_formula = (f, c) if cuerpo[6] == 0 else None
                    if cuerpo[6] == 1:
                        cel[(f, c)] = "VERDADERO" if cuerpo[8] else "FALSO"
                else:
                    cel[(f, c)] = _numero(struct.unpack_from("<d", cuerpo, 6)[0])
            elif tipo == 0x0207 and fila_formula:              # STRING: el texto de la fórmula anterior
                cel[fila_formula] = _Trozos([cuerpo] + conts).cadena()
                fila_formula = None
        except (struct.error, IndexError):
            continue
    out = []
    for k, h in enumerate(hojas):
        cel = h["celdas"]
        if cel:
            nf = min(max(f for f, _ in cel) + 1, TOPE_FILAS)
            nc = min(max(c for _, c in cel) + 1, TOPE_COLUMNAS)
            filas = [[cel.get((f, c), "") for c in range(nc)] for f in range(nf)]
        else:
            filas = []
        out.append({"nombre": nombres[k] if k < len(nombres) and nombres[k] else f"Hoja{k + 1}", "filas": _filas_limpias(filas)})
    return out


# ── la entrada única ───────────────────────────────────────────────────────

DOCUMENTOS = {".docx", ".doc", ".odt"}
PLANILLAS = {".xlsx", ".xlsm", ".xls", ".ods", ".csv", ".tsv"}


def leer(ext: str, datos: bytes) -> dict:
    """{"parrafos": [...]} o {"hojas": [...]}. Un .doc que en realidad es un
    .docx (o al revés) se lee igual: manda el contenido, no la extensión."""
    ext = ext.lower()
    if ext in DOCUMENTOS:
        if datos[:2] == b"PK":
            return {"parrafos": odt_a_parrafos(datos) if ext == ".odt" else docx_a_parrafos(datos)}
        if es_compuesto(datos):
            return {"parrafos": doc_a_parrafos(datos)}
        if datos.lstrip()[:5].lower() == b"{\\rtf":
            raise ArchivoIlegible("es un RTF con extensión de Word: guardalo como .docx")
        raise ArchivoIlegible("no es un documento de Word ni de OpenDocument")
    if ext in PLANILLAS:
        if ext in (".csv", ".tsv"):
            return {"hojas": csv_a_hojas(datos)}
        if datos[:2] == b"PK":
            return {"hojas": ods_a_hojas(datos) if ext == ".ods" else xlsx_a_hojas(datos)}
        if es_compuesto(datos):
            return {"hojas": xls_a_hojas(datos)}
        raise ArchivoIlegible("no es una planilla de Excel ni de OpenDocument")
    raise ArchivoIlegible(f"{ext} no es un documento ni una planilla")


def texto_de_parrafos(parrafos) -> str:
    return "\n".join(p.get("texto", "") for p in parrafos)
