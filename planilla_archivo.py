"""Abrir y guardar planillas (Excel) sin Office, para ui/planilla.

Pedido de Mauro (dic-2026): no usar nunca más Excel. Python puro.

  abrir:   .xlsx y .xlsm con fórmulas, formatos, uniones, anchos, filtros,
           tablas, comentarios y formato condicional; .xls (97-2003) y .ods
           con valores (y las fórmulas del .ods); .csv y .tsv.
  guardar: .xlsx, .xlsm (sólo si se abrió uno) y .csv.

Guardar NO rehace el archivo: parte del original (`base`) y le cambia las
celdas, los anchos, las uniones, los filtros y los estilos que se agregaron.
Todo lo demás —gráficos, imágenes, comentarios, tablas, validaciones, formato
condicional, configuración de impresión, macros— viaja tal como estaba. Si se
insertaron o quitaron filas o columnas (`ops` de cada hoja), sus referencias
se corren igual que las de las fórmulas.

El modelo que va y viene con la ventana está en leer_xlsx(). Las celdas son
{r, c, v, f, s, ss…}: fila y columna desde 0, valor, fórmula como en el
archivo, índice de estilo, índice de cadena compartida (para no perder el
texto con formato mezclado de una celda que no se tocó).

No importa webview: se prueba solo (tools/check_planilla_archivo.py).
"""
from __future__ import annotations

import colorsys
import csv
import datetime as _dt
import hashlib
import io
import os
import posixpath
import re
import struct
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
from xml.parsers import expat
from xml.sax.saxutils import escape as _esc

import oficina_archivo as O

EXT_ABRIR = {".xlsx", ".xlsm", ".xls", ".ods", ".csv", ".tsv"}
EXT_GUARDAR = {"xlsx": ".xlsx", "xlsm": ".xlsm", "csv": ".csv"}
TIPOS_ABRIR = ("Planillas (*.xlsx;*.xlsm;*.xls;*.ods;*.csv;*.tsv)", "Excel (*.xlsx;*.xlsm;*.xls)",
               "OpenDocument (*.ods)", "Texto separado (*.csv;*.tsv)", "Todos los archivos (*.*)")
TIPO_GUARDAR = {"xlsx": "Excel (*.xlsx)", "xlsm": "Excel con macros (*.xlsm)", "csv": "Texto separado (*.csv)"}
TOPE_BYTES = 60_000_000
TOPE_CELDAS = 400_000
MAXF, MAXC = 1048576, 16384


class PlanillaIlegible(ValueError):
    """No se puede leer: el mensaje se muestra tal cual."""


# ══ piezas chicas ══════════════════════════════════════════════════════════

def letra(c):
    s = ""
    c += 1
    while c:
        c, r = divmod(c - 1, 26)
        s = chr(65 + r) + s
    return s


def _col(s):
    n = 0
    for x in s:
        n = n * 26 + ord(x) - 64
    return n - 1


def celda(ref):
    m = re.fullmatch(r"\$?([A-Z]{1,3})\$?(\d+)", ref or "")
    return (int(m.group(2)) - 1, _col(m.group(1))) if m else None


def rango(ref):
    a, _, b = (ref or "").partition(":")
    x = celda(a)
    y = celda(b) if b else x
    return (x[0], x[1], y[0], y[1]) if x and y else None


def nombre_rango(r):
    a = f"{letra(r[1])}{r[0] + 1}"
    return a if r[0] == r[2] and r[1] == r[3] else f"{a}:{letra(r[3])}{r[2] + 1}"


def _q(tag):
    return tag.rsplit("}", 1)[-1]


def _hijo(n, nombre):
    if n is not None:
        for x in n:
            if _q(x.tag) == nombre:
                return x
    return None


def _hijos(n, nombre):
    return [x for x in n if _q(x.tag) == nombre] if n is not None else []


def _si(v, omision=False):
    return omision if v is None else v in ("1", "true", "on")


def _num(t):
    f = float(t)
    return int(f) if f.is_integer() and abs(f) < 1e15 else f


def _rel_id(n):
    for k, v in n.attrib.items():
        if _q(k) == "id" and "relationships" in k:
            return v
    return None


_RE_X = re.compile(r"_x([0-9A-Fa-f]{4})_")


def _desescapar(t):
    return _RE_X.sub(lambda m: chr(int(m.group(1), 16)), t) if "_x" in t else t


def _texto(t):
    """Texto para el XML: los caracteres de control van como _x000D_."""
    t = _RE_X.sub(lambda m: "_x005F" + m.group(0), t) if "_x" in t else t
    t = re.sub(r"[\x00-\x08\x0b\x0c\x0d\x0e-\x1f\ufffe\uffff]|[\ud800-\udfff]", lambda m: f"_x{ord(m.group(0)):04X}_" if ord(m.group(0)) < 0x20 else "", t)
    return _esc(t)


def _attr(t):
    return _esc(str(t), {'"': "&quot;", "\n": "&#10;", "\r": "&#13;", "\t": "&#9;"})


class _Paquete:
    """Las partes de un .xlsx, sin explotar con uno armado para tumbarnos."""

    def __init__(s, datos):
        try:
            z = zipfile.ZipFile(io.BytesIO(datos))
        except zipfile.BadZipFile:
            raise PlanillaIlegible("está dañado o no es una planilla de Excel")
        if sum(i.file_size for i in z.infolist()) > 1_500_000_000:
            raise PlanillaIlegible("es demasiado grande para abrirlo acá")
        s.infos = z.infolist()
        s.z = z
        s.nuevas = {}
        s.fuera = set()
        s.minus = {i.filename.lower(): i.filename for i in s.infos}

    def nombre(s, p):
        return s.minus.get(p.lower(), p)

    def esta(s, p):
        p = s.nombre(p)
        return p not in s.fuera and (p in s.nuevas or p in s.minus.values())

    def __getitem__(s, p):
        p = s.nombre(p)
        return s.nuevas[p] if p in s.nuevas else s.z.read(p)

    def texto(s, p):
        b = s[p]
        if b[:2] in (b"\xff\xfe", b"\xfe\xff"):
            return re.sub(r'encoding="[^"]*"', 'encoding="UTF-8"', b.decode("utf-16"), count=1)
        return b.decode("utf-8-sig", "replace")

    def __setitem__(s, p, v):
        p = s.nombre(p)
        s.nuevas[p] = v if isinstance(v, bytes) else v.encode("utf-8")
        s.minus.setdefault(p.lower(), p)
        s.fuera.discard(p)

    def quitar(s, p):
        s.fuera.add(s.nombre(p))

    def raiz(s, p):
        b = s[p]
        if b"<!DOCTYPE" in b[:2000] or b"<!ENTITY" in b:
            raise PlanillaIlegible("trae entidades que una planilla no usa")
        return ET.fromstring(b)

    def rels(s, parte):
        """{id: (tipo, parte de destino)} de una parte."""
        d, n = posixpath.split(parte)
        r = f"{d}/_rels/{n}.rels" if d else f"_rels/{n}.rels"
        out = {}
        if s.esta(r):
            for x in s.raiz(r):
                if x.get("TargetMode") == "External":
                    continue
                t = x.get("Target", "")
                out[x.get("Id")] = (x.get("Type", "").rsplit("/", 1)[-1], t.lstrip("/") if t.startswith("/") else posixpath.normpath(posixpath.join(d, t)))
        return out

    def bytes(s):
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
            hechas = set()
            for i in s.infos:
                if i.filename in s.fuera or i.filename in hechas or i.is_dir():
                    continue
                hechas.add(i.filename)
                z.writestr(i.filename, s.nuevas.get(i.filename) if i.filename in s.nuevas else s.z.read(i.filename))
            for p, v in s.nuevas.items():
                if p not in hechas and p not in s.fuera:
                    z.writestr(p, v)
        return b.getvalue()


# ══ colores y estilos ══════════════════════════════════════════════════════

_INDEX = ("000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF " * 2 +
          "800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF "
          "000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 "
          "3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333").split()
_TEMA = "FFFFFF 000000 E7E6E6 44546A 4472C4 ED7D31 A5A5A5 FFC000 5B9BD5 70AD47 0563C1 954F72".split()


def _tema(paq):
    for p in list(paq.minus.values()):
        if re.fullmatch(r"xl/theme/theme\d*\.xml", p):
            try:
                esquema = next((n for n in paq.raiz(p).iter() if _q(n.tag) == "clrScheme"), None)
            except ET.ParseError:
                break
            cs = []
            for x in esquema if esquema is not None else ():
                c = next(iter(x), None)
                cs.append(((c.get("lastClr") or c.get("val") or "000000") if c is not None else "000000")[-6:].upper())
            if len(cs) >= 12:
                return [cs[1], cs[0], cs[3], cs[2]] + cs[4:12]
    return list(_TEMA)


def _tinte(hexa, t):
    r, g, b = (int(hexa[i:i + 2], 16) / 255 for i in (0, 2, 4))
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    l = l * (1 + t) if t < 0 else l * (1 - t) + t
    return "".join(f"{round(max(0, min(1, x)) * 255):02X}" for x in colorsys.hls_to_rgb(h, l, s))


def _color(n, tema):
    if n is None or _si(n.get("auto")):
        return None
    try:
        if n.get("rgb"):
            c = n.get("rgb")[-6:].upper()
        elif n.get("theme") is not None:
            c = tema[int(n.get("theme"))]
        elif n.get("indexed") is not None:
            i = int(n.get("indexed"))
            if i >= len(_INDEX):
                return None
            c = _INDEX[i]
        else:
            return None
        if n.get("tint"):
            c = _tinte(c, float(n.get("tint")))
        return "#" + c if re.fullmatch(r"[0-9A-F]{6}", c) else None
    except (ValueError, IndexError):
        return None


def _fuente(n, tema):
    o = {}
    for k, t in (("b", "b"), ("i", "i"), ("k", "strike")):
        x = _hijo(n, t)
        if x is not None and _si(x.get("val"), True):
            o[k] = True
    u = _hijo(n, "u")
    if u is not None and u.get("val") != "none":
        o["u"] = True
    c = _color(_hijo(n, "color"), tema)
    if c:
        o["color"] = c
    x = _hijo(n, "name")
    if x is not None and x.get("val"):
        o["fuente"] = x.get("val")
    x = _hijo(n, "sz")
    if x is not None:
        try:
            o["tam"] = _num(x.get("val"))
        except (TypeError, ValueError):
            pass
    return o


def _relleno(n, tema, dxf=False):
    p = _hijo(n, "patternFill")
    if p is None:
        g = _hijo(n, "gradientFill")
        s = _hijo(g, "stop") if g is not None else None
        return _color(_hijo(s, "color"), tema) if s is not None else None
    if p.get("patternType") in (None, "none") and not dxf:
        return None
    if dxf:
        return _color(_hijo(p, "bgColor"), tema) or _color(_hijo(p, "fgColor"), tema)
    return _color(_hijo(p, "fgColor"), tema) or ("#000000" if p.get("patternType") == "solid" else None)


def _borde(n, tema):
    o = {}
    for k, ts in (("i", ("left", "start")), ("d", ("right", "end")), ("a", ("top",)), ("b", ("bottom",))):
        for t in ts:
            x = _hijo(n, t)
            if x is not None and x.get("style") not in (None, "none"):
                o[k] = [x.get("style"), _color(_hijo(x, "color"), tema) or "#000000"]
    return o


def _estilos(paq, parte, tema):
    """La lista de estilos (uno por xf, en orden), los dxf y los estilos de tabla propios."""
    if not parte or not paq.esta(parte):
        return [{}], [], {}
    r = paq.raiz(parte)
    codigos = {}
    for n in _hijos(_hijo(r, "numFmts"), "numFmt"):
        codigos[n.get("numFmtId")] = n.get("formatCode") or "General"
    fuentes = [_fuente(n, tema) for n in _hijos(_hijo(r, "fonts"), "font")]
    rellenos = [_relleno(n, tema) for n in _hijos(_hijo(r, "fills"), "fill")]
    bordes = [_borde(n, tema) for n in _hijos(_hijo(r, "borders"), "border")]
    out = []
    for x in _hijos(_hijo(r, "cellXfs"), "xf"):
        e = {}
        try:
            e.update(fuentes[int(x.get("fontId", 0))])
        except (IndexError, ValueError):
            pass
        try:
            f = rellenos[int(x.get("fillId", 0))]
            if f:
                e["fondo"] = f
        except (IndexError, ValueError):
            pass
        try:
            b = bordes[int(x.get("borderId", 0))]
            if b:
                e["bo"] = b
        except (IndexError, ValueError):
            pass
        nid = x.get("numFmtId", "0")
        if nid != "0":
            e["nf"] = codigos.get(nid) or int(nid)          # un número = formato de fábrica (formato.js: NUMERADOS)
        a = _hijo(x, "alignment")
        if a is not None:
            if a.get("horizontal") not in (None, "general"):
                e["ah"] = a.get("horizontal")
            if a.get("vertical") not in (None, "bottom"):
                e["av"] = a.get("vertical")
            if _si(a.get("wrapText")):
                e["aj"] = True
            for k, t in (("sang", "indent"), ("rot", "textRotation")):
                if a.get(t) not in (None, "0"):
                    try:
                        e[k] = int(a.get(t))
                    except ValueError:
                        pass
        out.append(e)
    dxfs = []
    for n in _hijos(_hijo(r, "dxfs"), "dxf"):
        d = _fuente(_hijo(n, "font"), tema) if _hijo(n, "font") is not None else {}
        d.pop("fuente", None)
        d.pop("tam", None)
        f = _relleno(_hijo(n, "fill"), tema, True) if _hijo(n, "fill") is not None else None
        if f:
            d["fondo"] = f
        b = _borde(_hijo(n, "border"), tema) if _hijo(n, "border") is not None else None
        if b:
            d["bo"] = b
        dxfs.append(d)
    tablas = {}
    for t in _hijos(_hijo(r, "tableStyles"), "tableStyle"):
        o = {}
        for x in _hijos(t, "tableStyleElement"):
            k = {"headerRow": "cab", "firstRowStripe": "uno", "secondRowStripe": "dos", "totalRow": "tot", "wholeTable": "todo"}.get(x.get("type"))
            try:
                if k and x.get("dxfId") is not None:
                    o[k] = dxfs[int(x.get("dxfId"))]
            except (IndexError, ValueError):
                pass
        tablas[t.get("name")] = o
    return out or [{}], dxfs, tablas


def _estilo_tabla(nombre, propios, tema):
    """Los estilos de fábrica, parecidos: color del tema en el encabezado y las bandas."""
    if nombre in propios:
        return propios[nombre]
    m = re.fullmatch(r"TableStyle(Light|Medium|Dark)(\d+)", nombre or "")
    if not m:
        return {}
    n = int(m.group(2))
    ac = "000000" if (n - 1) % 7 == 0 else tema[3 + (n - 1) % 7]
    claro = "D9D9D9" if ac == "000000" else _tinte(ac, 0.8)
    if m.group(1) == "Light":
        if 8 <= n <= 14:
            return {"cab": {"fondo": "#" + ac, "color": "#FFFFFF", "b": True}}
        return {"cab": {"b": True, "bo": {"b": ["thin", "#" + ac]}}, "uno": {"fondo": "#" + claro}}
    if m.group(1) == "Dark":
        return {"cab": {"fondo": "#000000", "color": "#FFFFFF", "b": True}, "uno": {"fondo": "#" + _tinte(ac, 0.4)}, "dos": {"fondo": "#" + _tinte(ac, 0.6)}}
    return {"cab": {"fondo": "#" + ac, "color": "#FFFFFF", "b": True}, "uno": {"fondo": "#" + claro}, "tot": {"b": True, "bo": {"a": ["double", "#" + ac]}}}


# ══ abrir .xlsx ════════════════════════════════════════════════════════════

def _px(ancho):
    return int((256 * float(ancho) + int(128 / 7)) / 256 * 7)


def _filtro(n):
    """Un <autoFilter> → {ref, criterios {columna: [textos]}, otros: hay condiciones que LOW no maneja}."""
    o = {"ref": (n.get("ref") or "").replace("$", ""), "criterios": {}, "otros": False}
    for c in n:
        if _q(c.tag) != "filterColumn":
            o["otros"] = True
            continue
        fs = _hijo(c, "filters")
        if fs is None or _hijos(fs, "dateGroupItem"):
            if fs is not None or _hijos(c, "customFilters") or _hijos(c, "top10") or _hijos(c, "dynamicFilter") or _hijos(c, "colorFilter"):
                o["otros"] = True
            continue
        vals = [x.get("val", "") for x in _hijos(fs, "filter")]
        if _si(fs.get("blank")):
            vals.append("")
        o["criterios"][c.get("colId")] = vals
    return o


def leer_xlsx(datos):
    paq = _Paquete(datos)
    libro_parte = next((p for t, p in paq.rels("").values() if t == "officeDocument"), "xl/workbook.xml")
    if not paq.esta(libro_parte):
        raise PlanillaIlegible("no es un libro de Excel")
    if libro_parte.lower().endswith(".bin"):
        raise PlanillaIlegible("es un .xlsb (Excel binario): guardalo como .xlsx")
    libro = paq.raiz(libro_parte)
    rels = paq.rels(libro_parte)
    de_tipo = lambda t: next((p for k, p in rels.values() if k == t), None)  # noqa: E731
    tema = _tema(paq)
    estilos, dxfs, est_tablas = _estilos(paq, de_tipo("styles"), tema)
    cadenas = []
    if de_tipo("sharedStrings") and paq.esta(de_tipo("sharedStrings")):
        for si in paq.raiz(de_tipo("sharedStrings")):
            if _q(si.tag) == "si":
                cadenas.append(_desescapar("".join((t.text or "") for x in [si] + _hijos(si, "r") for t in _hijos(x, "t"))))
    pr = _hijo(libro, "workbookPr")
    vista = _hijo(_hijo(libro, "bookViews"), "workbookView")
    out = {"hojas": [], "estilos": estilos, "nombres": [], "activa": int(vista.get("activeTab", 0)) if vista is not None else 0,
           "d1904": pr is not None and _si(pr.get("date1904"))}
    avisos, total, dibujos, protegidas = [], 0, 0, []
    saltadas = []
    for k, h in enumerate(_hijos(_hijo(libro, "sheets"), "sheet")):
        tipo, parte = rels.get(_rel_id(h), ("", ""))
        if tipo != "worksheet" or not paq.esta(parte):      # una hoja de gráfico: se conserva, no se muestra
            saltadas.append(h.get("name"))
            out["hojas"].append({"nombre": h.get("name"), "parte": parte, "estado": "otra", "celdas": [], "cols": [], "filas": [], "uniones": []})
            continue
        hoja, n = _leer_hoja(paq, parte, cadenas, dxfs, est_tablas, tema, TOPE_CELDAS - total)
        total += n
        hoja.update({"nombre": h.get("name") or f"Hoja{k + 1}", "parte": parte, "estado": h.get("state") or "visible"})
        dibujos += hoja.pop("_dibujos")
        if hoja.get("protegida"):
            protegidas.append(hoja["nombre"])
        out["hojas"].append(hoja)
    if not any(h["estado"] != "otra" for h in out["hojas"]):
        raise PlanillaIlegible("no tiene ninguna hoja de celdas")
    for n in _hijos(_hijo(libro, "definedNames"), "definedName"):
        d = {"n": n.get("name") or "", "f": n.text or ""}
        if n.get("localSheetId") is not None:
            d["local"] = int(n.get("localSheetId"))
        otros = {k2: v for k2, v in n.attrib.items() if k2 not in ("name", "localSheetId") and "}" not in k2}
        if otros:
            d["x"] = otros
        out["nombres"].append(d)
    if dibujos:
        avisos.append(f"tiene {dibujos} gráfico(s) o imagen(es): acá no se ven, y se conservan al guardar")
    if saltadas:
        avisos.append("las hojas de gráfico no se muestran, y se conservan al guardar: " + ", ".join(saltadas))
    if protegidas:
        avisos.append("hay hojas protegidas (" + ", ".join(protegidas) + "): LOW las deja editar y conserva la protección")
    if any(re.match(r"xl/pivot", p) for p in paq.minus.values()):
        avisos.append("tiene tablas dinámicas: acá se ven sus valores, sin actualizarse")
    return out, avisos


def _leer_hoja(paq, parte, cadenas, dxfs, est_tablas, tema, queda):
    h = {"celdas": [], "cols": [], "filas": [], "uniones": [], "congelar": [0, 0], "cuad": True, "zoom": 100,
         "ancho": 64, "alto": 20, "filtros": [], "tablas": [], "cond": [], "comentarios": [], "_dibujos": 0, "ops": []}
    b = paq[parte]
    if b"<!DOCTYPE" in b[:2000] or b"<!ENTITY" in b:
        raise PlanillaIlegible("trae entidades que una planilla no usa")
    n_celdas, fila, col, profundidad = 0, -1, -1, 0
    for ev, n in ET.iterparse(io.BytesIO(b), ("start", "end")):
        t = _q(n.tag)
        if ev == "start":
            profundidad += 1
            if t == "row" and profundidad == 3:
                fila = int(n.get("r")) - 1 if n.get("r") else fila + 1
                col = -1
                o = {}
                try:
                    if n.get("ht"):
                        o["h"] = round(float(n.get("ht")) * 96 / 72, 2)
                except ValueError:
                    pass
                if _si(n.get("customHeight")):
                    o["ch"] = True
                if _si(n.get("customFormat")) and n.get("s"):
                    o["s"] = int(n.get("s"))
                if _si(n.get("hidden")):
                    o["o"] = True
                if n.get("outlineLevel"):
                    o["n"] = int(n.get("outlineLevel"))
                if o:
                    h["filas"].append([fila, o])
            continue
        profundidad -= 1
        if t == "c" and profundidad == 3:
            p = celda(n.get("r")) if n.get("r") else (fila, col + 1)
            if p is None:
                continue
            col = p[1]
            x = {"r": p[0], "c": p[1]}
            if n.get("s") not in (None, "0"):
                x["s"] = int(n.get("s"))
            _valor_celda(n, x, cadenas)
            if len(x) > 2:
                h["celdas"].append(x)
                n_celdas += 1
                if n_celdas > queda:
                    raise PlanillaIlegible(f"tiene más de {TOPE_CELDAS:,} celdas: es demasiado para abrirlo acá".replace(",", "."))
        elif t == "row" and profundidad == 2:
            n.clear()
        elif profundidad == 1:
            _parte_hoja(h, t, n, dxfs)
    rels = paq.rels(parte)
    for tipo, p in rels.values():
        if not paq.esta(p):
            continue
        if tipo == "table":
            r = paq.raiz(p)
            ref = (r.get("ref") or "").replace("$", "")
            si = _hijo(r, "tableStyleInfo")
            tb = {"parte": p, "ref": ref, "nombre": r.get("displayName") or r.get("name") or "", "cab": r.get("headerRowCount") != "0",
                  "tot": int(r.get("totalsRowCount") or 0),
                  "estilo": _estilo_tabla(si.get("name"), est_tablas, tema) if si is not None else {}, "bandas": si is not None and _si(si.get("showRowStripes"))}
            h["tablas"].append(tb)
            af = _hijo(r, "autoFilter")
            if af is not None:
                h["filtros"].append({**_filtro(af), "tabla": p})
        elif tipo == "comments":
            for c in paq.raiz(p).iter():
                if _q(c.tag) == "comment":
                    tx = _hijo(c, "text")
                    txt = _desescapar("".join(y.text or "" for y in tx.iter() if _q(y.tag) == "t")) if tx is not None else ""
                    # las conversaciones nuevas traen un aviso de Excel delante del texto
                    m = re.search(r"\n(?:Comment|Comentario):\s*\n?\s*([\s\S]*)$", txt)
                    q = celda(c.get("ref"))
                    if q:
                        h["comentarios"].append([q[0], q[1], (m.group(1) if m and txt.startswith("[") else txt).strip()])
        elif tipo == "drawing":
            h["_dibujos"] += len(re.findall(r"<(?:\w+:)?(?:pic|graphicFrame|sp)[ >]", paq.texto(p)))
    return h, n_celdas


def _valor_celda(n, x, cadenas):
    t = n.get("t")
    v = _hijo(n, "v")
    f = _hijo(n, "f")
    crudo = v.text if v is not None else None
    if t == "s":
        try:
            i = int(crudo)
            x["v"], x["ss"] = cadenas[i], i
        except (TypeError, ValueError, IndexError):
            pass
    elif t == "inlineStr":
        s = _hijo(n, "is")
        if s is not None:
            x["v"] = _desescapar("".join(y.text or "" for z in [s] + _hijos(s, "r") for y in _hijos(z, "t")))
    elif crudo is None:
        if t == "str" and v is not None:
            x["v"] = ""
    elif t == "b":
        x["v"] = crudo.strip() == "1"
    elif t == "str":
        x["v"] = _desescapar(crudo)
    elif t == "e":
        x["e"] = crudo
    elif t == "d":
        try:
            d = _dt.datetime.fromisoformat(crudo.replace("Z", ""))
            x["v"] = _num((d - _dt.datetime(1899, 12, 30)).total_seconds() / 86400)
        except ValueError:
            x["v"] = crudo
    else:
        try:
            x["v"] = _num(crudo)
        except ValueError:
            x["v"] = crudo
    if f is not None:
        ft = f.get("t")
        if ft == "shared":
            x["si"] = int(f.get("si", 0))
            if f.text:
                x["f"] = f.text
        elif ft == "dataTable":
            pass                                         # una tabla de datos: queda su valor
        elif f.text:
            x["f"] = f.text
            if ft == "array":
                x["arr"] = f.get("ref") or ""
    for k in ("cm", "vm"):
        if n.get(k):
            x[k] = n.get(k)


def _parte_hoja(h, t, n, dxfs):
    if t == "sheetFormatPr":
        try:
            if n.get("defaultColWidth"):
                h["ancho"] = _px(n.get("defaultColWidth"))
            elif n.get("baseColWidth"):
                h["ancho"] = (int(n.get("baseColWidth")) * 7 + 5 + 7) // 8 * 8
            if n.get("defaultRowHeight"):
                h["alto"] = round(float(n.get("defaultRowHeight")) * 96 / 72, 2)
        except ValueError:
            pass
    elif t == "sheetViews":
        v = _hijo(n, "sheetView")
        if v is not None:
            h["cuad"] = _si(v.get("showGridLines"), True)
            h["zoom"] = int(v.get("zoomScale") or 100)
            p = _hijo(v, "pane")
            if p is not None and p.get("state") in ("frozen", "frozenSplit"):
                h["congelar"] = [int(float(p.get("ySplit") or 0)), int(float(p.get("xSplit") or 0))]
    elif t == "sheetPr":
        c = _hijo(n, "tabColor")
        if c is not None and c.get("rgb"):
            h["color"] = "#" + c.get("rgb")[-6:]
    elif t == "cols":
        for c in n:
            o = {}
            if c.get("width"):
                o["w"] = _px(c.get("width"))
            if c.get("style") not in (None, "0"):
                o["s"] = int(c.get("style"))
            if _si(c.get("hidden")):
                o["o"] = True
            if c.get("outlineLevel"):
                o["n"] = int(c.get("outlineLevel"))
            h["cols"].append([int(c.get("min")) - 1, int(c.get("max")) - 1, o])
    elif t == "mergeCells":
        h["uniones"] = [(m.get("ref") or "").replace("$", "") for m in n if rango(m.get("ref"))]
    elif t == "autoFilter":
        h["filtros"].append(_filtro(n))
    elif t == "sheetProtection":
        h["protegida"] = _si(n.get("sheet"))
    elif t == "conditionalFormatting":
        rs = []
        for r in _hijos(n, "cfRule"):
            try:
                d = dxfs[int(r.get("dxfId"))]
            except (TypeError, ValueError, IndexError):
                continue
            rs.append({"tipo": r.get("type"), "op": r.get("operator"), "fs": [x.text or "" for x in _hijos(r, "formula")], "d": d,
                       "p": int(r.get("priority") or 0), "corta": _si(r.get("stopIfTrue"))})
        if rs:
            h["cond"].append({"refs": (n.get("sqref") or "").split(), "reglas": rs})


# ══ abrir .xls, .ods y .csv ════════════════════════════════════════════════

def _vacia(nombre):
    return {"nombre": nombre, "parte": None, "estado": "visible", "celdas": [], "cols": [], "filas": [], "uniones": [], "congelar": [0, 0], "cuad": True,
            "zoom": 100, "ancho": 64, "alto": 20, "filtros": [], "tablas": [], "cond": [], "comentarios": [], "ops": []}


_ERR_XLS = {0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?", 36: "#NUM!", 42: "#N/A"}


def leer_xls(datos):
    try:
        flujos = O.leer_compuesto(datos)
        if "EncryptedPackage" in flujos:
            raise PlanillaIlegible("está protegido con contraseña")
        flujo = flujos.get("Workbook")
        if flujo is None:
            raise PlanillaIlegible("es un Excel 5/95: guardalo como .xlsx" if "Book" in flujos else "no es un libro de Excel")
        registros = list(O._registros(flujo))
    except O.ArchivoIlegible as e:
        raise PlanillaIlegible(str(e))
    sst, hojas, actual, nombres, espera, xfs, codigos, estilos, d1904 = [], [], None, [], None, [], {}, [{}], False
    de_xf = {}

    def estilo(ix):
        if ix not in de_xf:
            nf = xfs[ix] if ix < len(xfs) else 0
            nf = codigos.get(nf, nf)
            if nf in (0, "General"):
                de_xf[ix] = 0
            else:
                estilos.append({"nf": nf})
                de_xf[ix] = len(estilos) - 1
        return de_xf[ix]

    def poner(f, c, ix, **v):
        s = estilo(ix)
        actual["celdas"].append({"r": f, "c": c, **v, **({"s": s} if s else {})})

    for tipo, cu, conts in registros:
        try:
            if tipo == 0x002F:
                raise PlanillaIlegible("está protegido con contraseña")
            if tipo == 0x0809:
                clase = struct.unpack_from("<H", cu, 2)[0]
                actual = _vacia("") if clase == 0x0010 else ({"celdas": [], "nula": True} if clase != 0x0005 else None)
            elif tipo == 0x000A:
                if actual is not None:
                    hojas.append(actual)
                actual = None
            elif tipo == 0x0022:
                d1904 = cu[0] == 1
            elif tipo == 0x0085:
                nombres.append((O._Trozos([cu[6:]] + conts).cadena(largo16=False), cu[4] & 3))
            elif tipo == 0x041E:
                codigos[struct.unpack_from("<H", cu)[0]] = O._Trozos([cu[2:]] + conts).cadena()
            elif tipo == 0x00E0:
                xfs.append(struct.unpack_from("<H", cu, 2)[0])
            elif tipo == 0x00FC:
                t = O._Trozos([cu] + conts)
                t.u32()
                for _ in range(t.u32()):
                    sst.append(t.cadena())
            elif actual is None:
                continue
            elif tipo == 0x00FD:
                f, c, x, i = struct.unpack_from("<HHHI", cu)
                poner(f, c, x, v=sst[i])
            elif tipo == 0x0204:
                f, c, x = struct.unpack_from("<HHH", cu)
                poner(f, c, x, v=O._Trozos([cu[6:]] + conts).cadena())
            elif tipo == 0x0203:
                f, c, x, v = struct.unpack_from("<HHHd", cu)
                poner(f, c, x, v=_num(v))
            elif tipo == 0x027E:
                f, c, x, v = struct.unpack_from("<HHHI", cu)
                poner(f, c, x, v=_num(O._rk(v)))
            elif tipo == 0x00BD:
                f, c0 = struct.unpack_from("<HH", cu)
                for k in range((len(cu) - 6) // 6):
                    x, v = struct.unpack_from("<HI", cu, 4 + 6 * k)
                    poner(f, c0 + k, x, v=_num(O._rk(v)))
            elif tipo == 0x0205:
                f, c, x, v, e = struct.unpack_from("<HHHBB", cu)
                poner(f, c, x, **({"e": _ERR_XLS.get(v, "#N/A")} if e else {"v": bool(v)}))
            elif tipo == 0x0006:
                f, c, x = struct.unpack_from("<HHH", cu)
                espera = None
                if cu[12:14] == b"\xff\xff":
                    if cu[6] == 0:
                        espera = (f, c, x)
                    elif cu[6] == 1:
                        poner(f, c, x, v=bool(cu[8]))
                    elif cu[6] == 2:
                        poner(f, c, x, e=_ERR_XLS.get(cu[8], "#N/A"))
                else:
                    poner(f, c, x, v=_num(struct.unpack_from("<d", cu, 6)[0]))
            elif tipo == 0x0207 and espera:
                poner(*espera, v=O._Trozos([cu] + conts).cadena())
                espera = None
            elif tipo == 0x00E5:                                   # MERGEDCELLS
                for k in range(struct.unpack_from("<H", cu)[0]):
                    a, b, c, d = struct.unpack_from("<HHHH", cu, 2 + 8 * k)
                    actual["uniones"].append(nombre_rango((a, c, b, d)))
            elif tipo == 0x007D and "cols" in actual:              # COLINFO
                a, b, w, _, op = struct.unpack_from("<HHHHH", cu)
                actual["cols"].append([a, min(b, 255), {"w": _px(w / 256), **({"o": True} if op & 1 else {})}])
        except (struct.error, IndexError):
            continue
    out = []
    for k, h in enumerate(hojas):
        if h.get("nula"):
            continue
        n, est = nombres[k] if k < len(nombres) else (f"Hoja{k + 1}", 0)
        h["nombre"], h["estado"] = n or f"Hoja{k + 1}", "visible" if est == 0 else "hidden"
        out.append(h)
    if not out:
        raise PlanillaIlegible("no tiene ninguna hoja de celdas")
    return ({"hojas": out, "estilos": estilos, "nombres": [], "activa": 0, "d1904": d1904},
            ["es un Excel 97-2003 (.xls): se abrieron los valores, sin las fórmulas ni los colores"])


def _formula_ods(f):
    """of:=SUM([.A1:.B2];[$'Otra hoja'.C1]) → SUM(A1:B2,'Otra hoja'!C1)"""
    f = re.sub(r"^\w+:", "", f).lstrip("=")

    def ref(m):
        t = m.group(1)
        mm = re.fullmatch(r"(?:\$?('(?:[^']|'')+'|[^.'\[\]]*))?\.(\$?[A-Z]+\$?\d+)(?::(?:\$?(?:'(?:[^']|'')+'|[^.'\[\]]*))?\.(\$?[A-Z]+\$?\d+))?", t)
        if not mm:
            raise ValueError(t)
        h = mm.group(1)
        return (h + "!" if h else "") + mm.group(2) + (":" + mm.group(3) if mm.group(3) else "")

    partes = re.split(r'("(?:[^"]|"")*")', f)
    for i in range(0, len(partes), 2):
        partes[i] = re.sub(r"\[([^\]]+)\]", ref, partes[i]).replace(";", ",")
    return "".join(partes)


def leer_ods(datos):
    paq = _Paquete(datos)
    if not paq.esta("content.xml"):
        raise PlanillaIlegible("no es una planilla de OpenDocument")
    r = paq.raiz("content.xml")
    estilos = [{}]
    fmt = {"date": "dd/mm/yyyy", "dh": "dd/mm/yyyy h:mm", "time": "h:mm:ss", "percentage": "0.00%", "currency": "\\$ #,##0.00"}
    de = {}

    def est(k):
        if k not in de:
            estilos.append({"nf": fmt[k]})
            de[k] = len(estilos) - 1
        return de[k]

    hojas, total = [], 0
    for t in (n for n in r.iter() if _q(n.tag) == "table"):
        at = lambda n, k: next((v for a, v in n.attrib.items() if _q(a) == k), None)  # noqa: E731
        h = _vacia(at(t, "name") or f"Hoja{len(hojas) + 1}")
        f = 0
        for fila in (n for n in t.iter() if _q(n.tag) == "table-row"):
            rep_f, celdas, c = int(at(fila, "number-rows-repeated") or 1), [], 0
            for x in fila:
                q = _q(x.tag)
                if q not in ("table-cell", "covered-table-cell"):
                    continue
                rep = int(at(x, "number-columns-repeated") or 1)
                tipo, d = at(x, "value-type"), {}
                texto = "\n".join(O._odf_texto(p) for p in _hijos(x, "p"))
                try:
                    if tipo in ("float", "percentage", "currency"):
                        d["v"] = _num(at(x, "value"))
                    elif tipo == "boolean":
                        d["v"] = at(x, "boolean-value") == "true"
                    elif tipo == "date":
                        iso = at(x, "date-value")
                        d["v"] = _num((_dt.datetime.fromisoformat(iso) - _dt.datetime(1899, 12, 30)).total_seconds() / 86400)
                        tipo = "dh" if "T" in iso else "date"
                    elif tipo == "time":
                        m = re.fullmatch(r"PT(\d+)H(\d+)M([\d.]+)S", at(x, "time-value") or "")
                        d["v"] = (int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))) / 86400
                    elif texto:
                        d["v"] = texto
                except (ValueError, TypeError, AttributeError):
                    d["v"] = texto
                if tipo in fmt and "v" in d:
                    d["s"] = est(tipo)
                if at(x, "formula"):
                    try:
                        d["f"] = _formula_ods(at(x, "formula"))
                    except ValueError:
                        pass
                if q == "table-cell" and (at(x, "number-columns-spanned") or at(x, "number-rows-spanned")):
                    a, b = int(at(x, "number-rows-spanned") or 1), int(at(x, "number-columns-spanned") or 1)
                    if a * b > 1:
                        h["uniones"].append(nombre_rango((f, c, f + a - 1, c + b - 1)))
                if d and c < MAXC:
                    for k in range(min(rep, MAXC - c)):
                        celdas.append((c + k, d))
                c += rep
            for k in range(rep_f if celdas else 0):
                total += len(celdas)
                if total > TOPE_CELDAS:
                    raise PlanillaIlegible(f"tiene más de {TOPE_CELDAS:,} celdas: es demasiado para abrirlo acá".replace(",", "."))
                h["celdas"].extend({"r": f + k, "c": cc, **d} for cc, d in celdas)
            f += rep_f
        hojas.append(h)
    if not hojas:
        raise PlanillaIlegible("no tiene ninguna hoja")
    return ({"hojas": hojas, "estilos": estilos, "nombres": [], "activa": 0, "d1904": False},
            ["es un OpenDocument: se abrieron los valores y las fórmulas, sin los colores ni los anchos"])


def leer_csv(datos, nombre, ext=".csv"):
    if datos[:2] in (b"\xff\xfe", b"\xfe\xff"):
        texto = datos.decode("utf-16", "replace")
    else:
        try:
            texto = datos.decode("utf-8-sig")
        except UnicodeDecodeError:
            texto = datos.decode("cp1252", "replace")
    muestra = [x for x in texto[:20000].splitlines()[:40] if x.strip()]
    if muestra and re.fullmatch(r"sep=.", muestra[0].strip()):
        sep, texto = muestra[0].strip()[-1], texto.split("\n", 1)[1] if "\n" in texto else ""
    elif ext == ".tsv":
        sep = "\t"
    else:
        def puntos(d):
            ns = [len(f) for f in csv.reader(muestra, delimiter=d)]
            return (sum(1 for n in ns if n == max(set(ns), key=ns.count)) / len(ns) if ns and max(ns) > 1 else 0, max(ns, default=0))
        sep = max((";", ",", "\t", "|"), key=puntos) if muestra else ";"
    try:
        csv.field_size_limit(10_000_000)
        filas = list(csv.reader(io.StringIO(texto, newline=""), delimiter=sep))
    except csv.Error as e:
        raise PlanillaIlegible(f"no se pudo separar en columnas ({e})")
    h = _vacia(re.sub(r"[\[\]:*?/\\]", " ", nombre)[:31].strip("' ") or "Hoja1")
    # el texto crudo: qué es número y qué es fecha lo decide la ventana (formato.js)
    h["celdas"] = [{"r": f, "c": c, "t": x} for f, r in enumerate(filas) for c, x in enumerate(r[:MAXC]) if x != ""]
    if len(h["celdas"]) > TOPE_CELDAS or len(filas) > MAXF:
        raise PlanillaIlegible(f"tiene más de {TOPE_CELDAS:,} celdas: es demasiado para abrirlo acá".replace(",", "."))
    return {"hojas": [h], "estilos": [{}], "nombres": [], "activa": 0, "d1904": False, "separador": sep}, []


# ══ la entrada: abrir ══════════════════════════════════════════════════════

def huella(datos):
    return hashlib.sha1(datos).hexdigest()


def de_bytes(ext, datos, nombre="Hoja1"):
    """(libro, avisos, base): base = los bytes de donde parte el guardado (sólo .xlsx/.xlsm)."""
    if ext in (".csv", ".tsv"):
        return (*leer_csv(datos, nombre, ext), None)
    if datos[:2] == b"PK":
        if ext == ".ods" or b"opendocument.spreadsheet" in datos[:200]:
            return (*leer_ods(datos), None)
        return (*leer_xlsx(datos), datos)
    if O.es_compuesto(datos):
        return (*leer_xls(datos), None)
    raise PlanillaIlegible("no es una planilla de Excel ni de OpenDocument")


def leer(ruta):
    """{name, path, formato, libro, avisos, datos} o {error}. `datos` (bytes) no va a la ventana."""
    p = Path(ruta)
    ext = p.suffix.lower()
    if ext not in EXT_ABRIR:
        return {"error": f"{p.name}: el editor de planillas abre .xlsx, .xlsm, .xls, .ods y .csv"}
    try:
        if p.stat().st_size > TOPE_BYTES:
            return {"error": f"{p.name} pesa más de 60 MB"}
        datos = p.read_bytes()
    except OSError as e:
        return {"error": f"No pude abrir {p.name}: {e}"}
    try:
        libro, avisos, base = de_bytes(ext, datos, p.stem)
    except PlanillaIlegible as e:
        return {"error": f"No pude leer {p.name}: {e}"}
    except Exception as e:  # noqa: BLE001 — un archivo raro no tumba la ventana
        return {"error": f"No pude leer {p.name}: está dañado o no es lo que dice ({type(e).__name__})"}
    return {"name": p.name, "path": str(p), "formato": ext[1:], "libro": libro, "avisos": avisos, "datos": datos, "base": huella(datos) if base else ""}


# ══ correr referencias (lo que no son celdas) ══════════════════════════════

def _tramo(a, b, en, n):
    if n > 0:
        return (a + n if a >= en else a, b + n if b >= en else b)
    k, fin = -n, en - n
    if a >= en and b < fin:
        return None
    return (a - k if a >= fin else en if a >= en else a, b - k if b >= fin else en - 1 if b >= en else b)


def _mover(r, ops):
    """Un rango (f1, c1, f2, c2) después de insertar y quitar filas y columnas. None = desapareció."""
    f1, c1, f2, c2 = r
    for eje, en, n in ops:
        if eje == "f":
            t = _tramo(f1, f2, en, n)
            if not t:
                return None
            f1, f2 = t
        else:
            t = _tramo(c1, c2, en, n)
            if not t:
                return None
            c1, c2 = t
    return (f1, c1, f2, c2) if f2 < MAXF and c2 < MAXC else None


def _mover_refs(txt, ops):
    """«A1:B3 C5» → corrido; "" si no queda nada."""
    out = []
    for x in txt.split():
        r = rango(x.replace("$", ""))
        if not r:
            out.append(x)
            continue
        m = _mover(r, ops)
        if m:
            out.append(nombre_rango(m))
    return " ".join(out)


_RE_REF = re.compile(r"""("(?:[^"]|"")*")|((?:'(?:[^']|'')+'|[^\W\d][\w.]*)!)?(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?::(\$?)([A-Z]{1,3})(\$?)(\d{1,7}))?(?![\w(.!])""")


def _formula(f, propia, cambios):
    """Una fórmula de gráfico, validación o formato condicional. cambios: {hoja en minúsculas: (nombre nuevo o None, ops)}"""
    def uno(m):
        if m.group(1) is not None or (m.start() and re.match(r"[\w.$]", f[m.start() - 1])):
            return m.group(0)
        h = m.group(2)
        nombre = (h[1:-2].replace("''", "'") if h.startswith("'") else h[:-1]) if h else propia
        nuevo, ops = cambios.get((nombre or "").lower(), (nombre, []))
        if nuevo is None:
            return "#REF!"
        a = (int(m.group(6)) - 1, _col(m.group(4)))
        b = (int(m.group(10)) - 1, _col(m.group(8))) if m.group(8) else a
        r = _mover((*a, *b), ops)
        if not r:
            return "#REF!"
        s = ""
        if h:
            s = (nuevo if re.fullmatch(r"[^\W\d][\w.]*", nuevo) and not re.fullmatch(r"[A-Za-z]{1,3}\d+", nuevo) else "'" + nuevo.replace("'", "''") + "'") + "!"
        s += f"{m.group(3)}{letra(r[1])}{m.group(5)}{r[0] + 1}"
        if m.group(8):
            s += f":{m.group(7)}{letra(r[3])}{m.group(9)}{r[2] + 1}"
        return s
    return _RE_REF.sub(uno, f)


# ══ guardar .xlsx ══════════════════════════════════════════════════════════

def _segmentos(xml):
    """El XML partido en: hasta el final de la etiqueta raíz, [(nombre, texto)] de sus hijos, y el cierre.
    Se trabaja con el texto tal cual para no perder prefijos ni extensiones."""
    b = xml.encode("utf-8")
    marcas, prof, ini = [], 0, None
    p = expat.ParserCreate("utf-8")

    def abre(nombre, _):
        nonlocal prof, ini
        prof += 1
        if prof == 2:
            ini = (nombre, p.CurrentByteIndex)

    def cierra(_):
        nonlocal prof
        if prof == 2:
            fin = _fin_vacia(b, ini[1])
            if b[fin - 2:fin] != b"/>":
                fin = b.index(b">", p.CurrentByteIndex) + 1
            marcas.append((ini[0], ini[1], fin))
        prof -= 1

    p.StartElementHandler, p.EndElementHandler = abre, cierra
    p.Parse(b, True)
    raiz_fin = marcas[0][1] if marcas else None
    if raiz_fin is None:                                   # una raíz sin hijos: <sst .../> o <sst ...></sst>
        m = re.search(rb"<([\w:.-]+)([^<>]*?)(/>|>\s*</\1\s*>)\s*$", b)
        return (b[:m.start()] + b"<" + m.group(1) + m.group(2).rstrip() + b">").decode(), [], "</" + m.group(1).decode() + ">"
    hijos = [(n, b[a:z].decode()) for n, a, z in marcas]
    return b[:raiz_fin].decode(), hijos, b[marcas[-1][2]:].decode()


def _fin_vacia(b, i):
    """El final de una etiqueta <x a="…"/> que empieza en i (un > puede estar adentro de un atributo)."""
    com = None
    for j in range(i, len(b)):
        ch = b[j:j + 1]
        if com:
            com = None if ch == com else com
        elif ch in (b'"', b"'"):
            com = ch
        elif ch == b">":
            return j + 1
    return len(b)


def _unir(cab, hijos, pie):
    return cab + "".join(t for _, t in hijos) + pie


def _prefijo(cab):
    m = re.search(r"<(?:([\w.-]+):)?[\w.-]+[^<>]*>\s*$", cab)
    return (m.group(1) + ":") if m and m.group(1) else ""


_ORDEN = ("sheetPr dimension sheetViews sheetFormatPr cols sheetData sheetCalcPr sheetProtection protectedRanges scenarios autoFilter sortState "
          "dataConsolidate customSheetViews mergeCells phoneticPr conditionalFormatting dataValidations hyperlinks printOptions pageMargins pageSetup "
          "headerFooter rowBreaks colBreaks customProperties cellWatches ignoredErrors smartTags drawing legacyDrawing legacyDrawingHF drawingHF picture "
          "oleObjects controls webPublishItems tableParts extLst").split()


def _poner(hijos, nombre, xml, p):
    """Reemplaza (o agrega en su lugar, o quita si xml es None) un hijo de la hoja."""
    k = next((i for i, (n, _) in enumerate(hijos) if n.split(":")[-1] == nombre), None)
    if k is not None:
        if xml is None:
            hijos.pop(k)
        else:
            hijos[k] = (p + nombre, xml)
    elif xml is not None:
        o = _ORDEN.index(nombre)
        k = next((i for i, (n, _) in enumerate(hijos) if n.split(":")[-1] in _ORDEN and _ORDEN.index(n.split(":")[-1]) > o), len(hijos))
        hijos.insert(k, (p + nombre, xml))


_COLOR = re.compile(r"#[0-9A-Fa-f]{6}")
_BORDES = {"thin", "medium", "thick", "dashed", "dotted", "double", "hair", "mediumDashed", "dashDot", "mediumDashDot", "dashDotDot", "mediumDashDotDot", "slantDashDot"}


class _Estilos:
    """styles.xml: los estilos del archivo quedan como están y los nuevos se agregan al final."""

    def __init__(s, xml):
        s.cab, s.hijos, s.pie = _segmentos(xml)
        s.p = _prefijo(s.cab)
        s.nuevos = {"numFmts": [], "fonts": [], "fills": [], "borders": [], "cellXfs": []}
        s.vistos = {}
        s.n = {k: s._cuantos(k) for k in s.nuevos}
        s.originales = s.n["cellXfs"]
        ids = [int(x) for x in re.findall(r'numFmtId="(\d+)"', next((t for n, t in s.hijos if n.split(":")[-1] == "numFmts"), ""))]
        s.sig_nf = max(ids + [163]) + 1
        s.xf0 = None

    def _cuantos(s, k):
        t = next((t for n, t in s.hijos if n.split(":")[-1] == k), None)
        if t is None:
            return 0
        hijo = {"numFmts": "numFmt", "fonts": "font", "fills": "fill", "borders": "border", "cellXfs": "xf"}[k]
        return sum(1 for n, _ in _segmentos_de(t) if n.split(":")[-1] == hijo)

    def _agregar(s, donde, xml):
        k = (donde, xml)
        if k not in s.vistos:
            s.vistos[k] = s.n[donde] + len(s.nuevos[donde])
            s.nuevos[donde].append(xml)
        return s.vistos[k]

    def indice(s, e):
        """El índice del xf de un estilo de la ventana (agregándolo si hace falta)."""
        p = s.p
        col = lambda c: f'<{p}color rgb="FF{c[1:].upper()}"/>' if isinstance(c, str) and _COLOR.fullmatch(c) else ""  # noqa: E731
        f = f"<{p}font>" + (f"<{p}b/>" if e.get("b") else "") + (f"<{p}i/>" if e.get("i") else "") + (f"<{p}strike/>" if e.get("k") else "") + (f"<{p}u/>" if e.get("u") else "")
        f += f'<{p}sz val="{max(1.0, min(409.0, float(e.get("tam") or 11))):g}"/>' + col(e.get("color")) + f'<{p}name val="{_attr(e.get("fuente") or "Calibri")}"/></{p}font>'
        fuente = s._agregar("fonts", f)
        relleno = 0
        if e.get("fondo") and _COLOR.fullmatch(e["fondo"]):
            relleno = s._agregar("fills", f'<{p}fill><{p}patternFill patternType="solid"><{p}fgColor rgb="FF{e["fondo"][1:].upper()}"/><{p}bgColor indexed="64"/></{p}patternFill></{p}fill>')
        borde, bo = 0, e.get("bo") or {}
        if bo:
            x = f"<{p}border>"
            for k, t in (("i", "left"), ("d", "right"), ("a", "top"), ("b", "bottom")):
                b = bo.get(k)
                x += f'<{p}{t} style="{b[0]}">{col(b[1]) or f"<{p}color auto=\'1\'/>"}</{p}{t}>' if b and b[0] in _BORDES else f"<{p}{t}/>"
            borde = s._agregar("borders", x + f"<{p}diagonal/></{p}border>")
        nf = e.get("nf") or 0
        if isinstance(nf, str):
            if nf == "General":
                nf = 0
            else:
                k = ("nf", nf)
                if k not in s.vistos:
                    s.vistos[k] = s.sig_nf
                    s.nuevos["numFmts"].append(f'<{p}numFmt numFmtId="{s.sig_nf}" formatCode="{_attr(nf)}"/>')
                    s.sig_nf += 1
                nf = s.vistos[k]
        al = ""
        if e.get("ah") in ("left", "center", "right", "justify", "fill", "centerContinuous", "distributed"):
            al += f' horizontal="{e["ah"]}"'
        if e.get("av") in ("top", "center", "justify", "distributed"):
            al += f' vertical="{e["av"]}"'
        if e.get("rot"):
            al += f' textRotation="{int(e["rot"])}"'
        if e.get("aj"):
            al += ' wrapText="1"'
        if e.get("sang"):
            al += f' indent="{int(e["sang"])}"'
        xf = (f'<{p}xf numFmtId="{int(nf)}" fontId="{fuente}" fillId="{relleno}" borderId="{borde}" xfId="0" applyFont="1"'
              + (' applyNumberFormat="1"' if nf else "") + (' applyFill="1"' if relleno else "") + (' applyBorder="1"' if borde else "")
              + (f' applyAlignment="1"><{p}alignment{al}/></{p}xf>' if al else "/>"))
        return s._agregar("cellXfs", xf)

    def xml(s):
        p, orden = s.p, ("numFmts", "fonts", "fills", "borders", "cellStyleXfs", "cellXfs", "cellStyles", "dxfs", "tableStyles", "colors", "extLst")
        for k, nuevos in s.nuevos.items():
            if not nuevos:
                continue
            i = next((i for i, (n, _) in enumerate(s.hijos) if n.split(":")[-1] == k), None)
            if i is None:
                t = f'<{p}{k} count="{len(nuevos)}">{"".join(nuevos)}</{p}{k}>'
                j = next((j for j, (n, _) in enumerate(s.hijos) if orden.index(n.split(":")[-1]) > orden.index(k)), len(s.hijos))
                s.hijos.insert(j, (p + k, t))
                continue
            t = s.hijos[i][1]
            fin = _fin_vacia(t.encode(), 0)
            ap = t.encode()[:fin].decode()
            cola = t[len(ap):]
            cuerpo = "" if ap.endswith("/>") else cola[:cola.rindex("</")]
            ap = re.sub(r'\scount="\d*"', "", ap.rstrip("/>").rstrip()) + f' count="{s.n[k] + len(nuevos)}">'
            s.hijos[i] = (s.hijos[i][0], ap + cuerpo + "".join(nuevos) + f"</{p}{k}>")
        return _unir(s.cab, s.hijos, s.pie)


def _segmentos_de(frag):
    """Los hijos de un fragmento suelto (con prefijos sin declarar)."""
    out, prof, ini = [], 0, None
    p = expat.ParserCreate()

    def abre(n, _):
        nonlocal prof, ini
        prof += 1
        if prof == 2:
            ini = n

    def cierra(_):
        nonlocal prof
        if prof == 2:
            out.append((ini, None))
        prof -= 1
    p.StartElementHandler, p.EndElementHandler = abre, cierra
    p.Parse(frag.encode("utf-8"), True)
    return out


def _n(v):
    return str(v) if isinstance(v, int) else repr(float(v))


_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_NSR = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_CT = "application/vnd.openxmlformats-officedocument.spreadsheetml."
_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'


def plantilla():
    """Un libro vacío, para guardar uno nuevo por el mismo camino."""
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", _XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   f'<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="{_CT}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="{_CT}styles+xml"/></Types>')
        z.writestr("_rels/.rels", _XML + f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{_NSR}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        z.writestr("xl/workbook.xml", _XML + f'<workbook xmlns="{_NS}" xmlns:r="{_NSR}"><bookViews><workbookView/></bookViews><sheets></sheets></workbook>')
        z.writestr("xl/_rels/workbook.xml.rels", _XML + f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{_NSR}/styles" Target="styles.xml"/></Relationships>')
        z.writestr("xl/styles.xml", _XML + f'<styleSheet xmlns="{_NS}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
                   '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
                   '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')
    return b.getvalue()


def a_xlsx(libro, base=None, macros=False):
    """El libro de la ventana → los bytes del .xlsx, sobre `base` (el archivo que se abrió) o desde cero."""
    paq = _Paquete(base or plantilla())
    libro_parte = next((p for t, p in paq.rels("").values() if t == "officeDocument"), "xl/workbook.xml")
    carpeta = posixpath.dirname(libro_parte)
    rels_parte = f"{carpeta}/_rels/{posixpath.basename(libro_parte)}.rels"
    rels = paq.rels(libro_parte)
    tipos_parte = "[Content_Types].xml"
    tipos, rels_xml = paq.texto(tipos_parte), paq.texto(rels_parte)
    ids = [int(x) for x in re.findall(r'\bId="rId(\d+)"', rels_xml)]
    sig_rel = max(ids + [0]) + 1

    def nueva_parte(ruta, ct, rel):
        nonlocal tipos, rels_xml, sig_rel
        px = _prefijo_raiz(tipos)
        tipos = re.sub(rf"</{px}Types>\s*$", lambda m: f'<{px}Override PartName="/{ruta}" ContentType="{_CT}{ct}"/>' + m.group(0), tipos)
        rid = f"rId{sig_rel}"
        sig_rel += 1
        pr = _prefijo_raiz(rels_xml)
        rels_xml = re.sub(rf"</{pr}Relationships>\s*$", lambda m: f'<{pr}Relationship Id="{rid}" Type="{_NSR}/{rel}" Target="/{ruta}"/>' + m.group(0), rels_xml)
        return rid

    def quitar_parte(ruta):
        nonlocal tipos, rels_xml
        paq.quitar(ruta)
        d, n = posixpath.split(ruta)
        paq.quitar(f"{d}/_rels/{n}.rels")
        tipos = re.sub(rf'<(?:\w+:)?Override\b[^>]*PartName="/{re.escape(ruta)}"[^>]*?/>', "", tipos, flags=re.I)
        for rid, (_, p) in rels.items():
            if p.lower() == ruta.lower():
                rels_xml = re.sub(rf'<(?:\w+:)?Relationship\b[^>]*\bId="{re.escape(rid)}"[^>]*?/>', "", rels_xml)

    de_tipo = lambda t: next((p for k, p in rels.values() if k == t and paq.esta(p)), None)  # noqa: E731
    est_parte = de_tipo("styles")
    if est_parte is None:                                    # un .xlsx sin estilos
        est_parte = f"{carpeta}/styles.xml"
        paq[est_parte] = zipfile.ZipFile(io.BytesIO(plantilla())).read("xl/styles.xml")
        nueva_parte(est_parte, "styles+xml", "styles")
    est = _Estilos(paq.texto(est_parte))
    estilos = libro.get("estilos") or [{}]
    cache_s = {}

    def estilo(i):
        i = int(i or 0)
        if i < est.originales or not 0 <= i < len(estilos):
            return i if i < est.originales else 0
        if i not in cache_s:
            cache_s[i] = est.indice(estilos[i])
        return cache_s[i]

    ss_parte = de_tipo("sharedStrings")
    if ss_parte is None:
        ss_parte = f"{carpeta}/sharedStrings.xml"
        paq[ss_parte] = _XML + f'<sst xmlns="{_NS}"></sst>'
        nueva_parte(ss_parte, "sharedStrings+xml", "sharedStrings")
    ss_cab, ss_hijos, ss_pie = _segmentos(paq.texto(ss_parte))
    n_ss, ss_nuevas, usos = sum(1 for n, _ in ss_hijos if n.split(":")[-1] == "si"), {}, 0

    def cadena(t):
        if t not in ss_nuevas:
            ss_nuevas[t] = n_ss + len(ss_nuevas)
        return ss_nuevas[t]

    # ── qué hojas quedan y cómo se llaman ahora
    wb = paq.texto(libro_parte)
    cab, hijos, pie = _segmentos(wb)
    p = _prefijo(cab)
    m = re.search(rf'xmlns:([\w.-]+)="(?:{re.escape(_NSR)}|http://purl\.oclc\.org/ooxml/officeDocument/relationships)"', wb)
    pr = m.group(1) if m else "r"
    viejas = {}
    hojas_xml = next((t for n, t in hijos if n.split(":")[-1] == "sheets"), "")
    for t in re.findall(r"<(?:\w+:)?sheet\b[^>]*?/>|<(?:\w+:)?sheet\b[^>]*></(?:\w+:)?sheet>", hojas_xml):
        rid = re.search(r'\w+:id="([^"]*)"', t)
        if rid and rid.group(1) in rels:
            viejas[rels[rid.group(1)][1]] = t
    hojas = libro["hojas"]
    quedan = {h.get("parte") for h in hojas if h.get("parte")}
    cambios = {}
    for h in hojas:
        if h.get("parte") in viejas:
            orig = _desatr(re.search(r'\bname="([^"]*)"', viejas[h["parte"]]).group(1))
            cambios[orig.lower()] = (h["nombre"], [tuple(o) for o in h.get("ops") or []])
    for parte, t in viejas.items():
        if parte not in quedan:
            cambios[_desatr(re.search(r'\bname="([^"]*)"', t).group(1)).lower()] = (None, [])
            quitar_parte(parte)
    hay_cambios = any(n is None or n.lower() != k or ops for k, (n, ops) in cambios.items())
    sid = max([int(x) for x in re.findall(r'sheetId="(\d+)"', hojas_xml)] + [0]) + 1
    lista, num = [], 1
    for h in hojas:
        parte = h.get("parte")
        estado = h.get("estado") if h.get("estado") in ("hidden", "veryHidden") else None
        if parte in viejas:
            t = re.sub(r'\bname="[^"]*"', lambda _: f'name="{_attr(h["nombre"])}"', viejas[parte], count=1)
            if h.get("estado") != "otra":
                t = re.sub(r'\sstate="[^"]*"', "", t)
                if estado:
                    t = re.sub(r'\bname=', f'state="{estado}" name=', t, count=1)
        else:
            while paq.esta(f"{carpeta}/worksheets/sheet{num}.xml") or f"{carpeta}/worksheets/sheet{num}.xml" in quedan:
                num += 1
            parte = h["parte_nueva"] = f"{carpeta}/worksheets/sheet{num}.xml"
            paq[parte] = _XML + f'<worksheet xmlns="{_NS}" xmlns:r="{_NSR}"><sheetData></sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>'
            rid = nueva_parte(parte, "worksheet+xml", "worksheet")
            t = f'<{p}sheet name="{_attr(h["nombre"])}" sheetId="{sid}"' + (f' state="{estado}"' if estado else "") + f' {pr}:id="{rid}"' + ("" if m else f' xmlns:{pr}="{_NSR}"') + "/>"
            sid += 1
        lista.append(t)

    # ── cada hoja
    activa = libro.get("activa") or 0
    for k, h in enumerate(hojas):
        if h.get("estado") == "otra":
            continue
        parte = h.get("parte") if h.get("parte") in viejas else h["parte_nueva"]
        orig = _desatr(re.search(r'\bname="([^"]*)"', viejas[parte]).group(1)) if parte in viejas else h["nombre"]
        usos += _escribir_hoja(paq, parte, h, k == activa, orig, cambios, hay_cambios, estilo, cadena)

    # ── lo que apunta a las hojas desde afuera: gráficos y tablas dinámicas
    if hay_cambios:
        for q in list(paq.minus.values()):
            if re.match(r"xl/charts/chart[^/]*\.xml$", q) and paq.esta(q):
                paq[q] = re.sub(r"(<(?:\w+:)?f>)([^<]*)(</(?:\w+:)?f>)", lambda x: x.group(1) + _esc(_formula(_desatr(x.group(2)), "", cambios)) + x.group(3), paq.texto(q))

    # ── cadenas, estilos y el libro
    si = _prefijo(ss_cab)
    cuerpo = "".join(f'<{si}si><{si}t' + (' xml:space="preserve"' if t != t.strip() or "\n" in t or "\t" in t or "  " in t else "") + f">{_texto(t)}</{si}t></{si}si>" for t in ss_nuevas)
    k = next((i for i, (n, _) in enumerate(ss_hijos) if n.split(":")[-1] != "si"), len(ss_hijos))
    ss_cab = re.sub(r'\s(?:uniqueCount|count)="\d*"', "", ss_cab)
    ss_cab = re.sub(r">(\s*)$", f' count="{usos}" uniqueCount="{n_ss + len(ss_nuevas)}">\\1', ss_cab)
    paq[ss_parte] = ss_cab + "".join(t for _, t in ss_hijos[:k]) + cuerpo + "".join(t for _, t in ss_hijos[k:]) + ss_pie
    paq[est_parte] = est.xml()

    def en_libro(nombre, xml, antes):
        i = next((i for i, (n, _) in enumerate(hijos) if n.split(":")[-1] == nombre), None)
        if i is not None:
            if xml is None:
                hijos.pop(i)
            else:
                hijos[i] = (p + nombre, xml)
        elif xml is not None:
            j = next((j for j, (n, _) in enumerate(hijos) if n.split(":")[-1] in antes), len(hijos))
            hijos.insert(j, (p + nombre, xml))

    en_libro("sheets", f"<{p}sheets>{''.join(lista)}</{p}sheets>", ("functionGroups", "externalReferences", "definedNames", "calcPr"))
    nombres = ""
    for d in libro.get("nombres") or []:
        if d.get("local") is not None and not 0 <= int(d["local"]) < len(hojas):
            continue
        nombres += (f'<{p}definedName name="{_attr(d["n"])}"' + (f' localSheetId="{int(d["local"])}"' if d.get("local") is not None else "")
                    + "".join(f' {a}="{_attr(v)}"' for a, v in (d.get("x") or {}).items() if re.fullmatch(r"\w+", a)) + f'>{_esc(d["f"])}</{p}definedName>')
    despues = ("calcPr", "oleSize", "customWorkbookViews", "pivotCaches", "smartTagPr", "smartTagTypes", "webPublishing", "fileRecoveryPr", "webPublishObjects", "extLst")
    en_libro("definedNames", f"<{p}definedNames>{nombres}</{p}definedNames>" if nombres else None, despues)
    # que Excel, si algún día lo abre alguien, recalcule todo al abrir
    calc = next((t for n, t in hijos if n.split(":")[-1] == "calcPr"), f'<{p}calcPr calcId="0"/>')
    calc = re.sub(r'\sfullCalcOnLoad="[^"]*"', "", calc)
    en_libro("calcPr", re.sub(rf"<{p}calcPr\b", f'<{p}calcPr fullCalcOnLoad="1"', calc, count=1), despues[1:])
    if not any(n.split(":")[-1] == "bookViews" for n, _ in hijos):
        en_libro("bookViews", f"<{p}bookViews><{p}workbookView/></{p}bookViews>", ("sheets",))
    for i, (n, t) in enumerate(hijos):
        if n.split(":")[-1] == "bookViews":
            t = re.sub(r'\s(?:activeTab|firstSheet)="\d*"', "", t)
            hijos[i] = (n, re.sub(r"<((?:\w+:)?workbookView)\b", rf'<\1 activeTab="{int(activa)}"', t, count=1))
    paq[libro_parte] = _unir(cab, hijos, pie)
    for q in [q for t, q in rels.values() if t == "calcChain"]:      # el orden de cálculo guardado ya no vale
        quitar_parte(q)
    if not macros and "vbaProject" in {t for t, _ in rels.values()}:
        for q in [q for t, q in rels.values() if t == "vbaProject"]:
            quitar_parte(q)
        tipos = tipos.replace("application/vnd.ms-excel.sheet.macroEnabled.main+xml", _CT + "sheet.main+xml")
    paq[rels_parte], paq[tipos_parte] = rels_xml, tipos
    return paq.bytes()


def _prefijo_raiz(xml):
    m = re.search(r"</(?:([\w.-]+):)?[\w.-]+>\s*$", xml)
    return (m.group(1) + ":") if m and m.group(1) else ""


def _desatr(t):
    return ET.fromstring(f"<x>{t}</x>").text or "" if "&" in t else t


def _columnas_xml(p, cols, estilo):
    """[[desde, hasta, {w, s, o, n}]] → <cols>, uniendo las seguidas que son iguales."""
    out = []
    for a, b, o in sorted(cols, key=lambda x: x[0]):
        if out and out[-1][1] == a - 1 and out[-1][2] == o:
            out[-1][1] = b
        else:
            out.append([a, b, o])
    x = ""
    for a, b, o in out:
        x += f'<{p}col min="{a + 1}" max="{min(b, MAXC - 1) + 1}" width="{(o.get("w") if o.get("w") is not None else 64) / 7:.8g}" customWidth="1"'
        s = estilo(o.get("s"))
        x += (f' style="{s}"' if s else "") + (' hidden="1"' if o.get("o") else "") + (f' outlineLevel="{int(o["n"])}"' if o.get("n") else "") + "/>"
    return f"<{p}cols>{x}</{p}cols>" if x else None


def _filtro_xml(p, f, viejo=None):
    """<autoFilter>: si el filtro tenía condiciones que LOW no maneja y no se tocó, va el de antes con su ref corrida."""
    if f.get("otros") and viejo:
        return re.sub(r'\bref="[^"]*"', f'ref="{_attr(f["ref"])}"', viejo, count=1)
    x = ""
    for c, vals in sorted((f.get("criterios") or {}).items(), key=lambda q: int(q[0])):
        x += f'<{p}filterColumn colId="{int(c)}"><{p}filters' + (' blank="1"' if "" in vals else "") + ">" + "".join(f'<{p}filter val="{_attr(v)}"/>' for v in vals if v != "") + f"</{p}filters></{p}filterColumn>"
    return f'<{p}autoFilter ref="{_attr(f["ref"])}"' + (f">{x}</{p}autoFilter>" if x else "/>")


def _escribir_hoja(paq, parte, h, activa, orig, cambios, hay_cambios, estilo, cadena):
    cab, hijos, pie = _segmentos(paq.texto(parte))
    p = _prefijo(cab)
    ops = [tuple(o) for o in h.get("ops") or []]
    viejo = lambda n: next((t for k, t in hijos if k.split(":")[-1] == n), None)  # noqa: E731
    tablas = [t for t in h.get("tablas") or [] if t.get("parte") and paq.esta(t["parte"])] if h.get("parte") else []

    # ── el texto de los encabezados de las tablas tiene que ser el de sus columnas (si no, Excel dice que está dañado)
    porlugar = {(c["r"], c["c"]): c for c in h["celdas"]}
    sacar = set()
    if h.get("parte"):
        quedan = {t["parte"].lower() for t in tablas}
        for rid, (tipo, q) in paq.rels(parte).items():
            if tipo == "table" and q.lower() not in quedan:
                sacar.add(rid)
    for t in tablas:
        _escribir_tabla(paq, t, h, ops, porlugar, orig, cambios)
    if sacar:
        tp = viejo("tableParts")
        if tp:
            for rid in sacar:
                tp = re.sub(rf'<(?:\w+:)?tablePart\b[^>]*\w+:id="{re.escape(rid)}"[^>]*?/>', "", tp)
            n = len(re.findall(r"<(?:\w+:)?tablePart\b", tp))
            _poner(hijos, "tableParts", re.sub(r'\bcount="\d+"', f'count="{n}"', tp) if n else None, p)
        d, n = posixpath.split(parte)
        rp = f"{d}/_rels/{n}.rels"
        rx = paq.texto(rp)
        for rid in sacar:
            rx = re.sub(rf'<(?:\w+:)?Relationship\b[^>]*\bId="{re.escape(rid)}"[^>]*?/>', "", rx)
        paq[rp] = rx

    # ── celdas y filas
    filas = {}
    for c in porlugar.values():
        filas.setdefault(c["r"], []).append(c)
    info = {int(f): o for f, o in h.get("filas") or []}
    x, usos, mf, mc = [], 0, 0, 0
    for f in sorted(set(filas) | set(info)):
        o = info.get(f, {})
        s = estilo(o.get("s"))
        x.append(f'<{p}row r="{f + 1}"' + (f' s="{s}" customFormat="1"' if s else "") + (f' ht="{float(o["h"]) * 72 / 96:g}"' if o.get("h") is not None else "")
                 + (' customHeight="1"' if o.get("ch") else "") + (' hidden="1"' if o.get("o") else "") + (f' outlineLevel="{int(o["n"])}"' if o.get("n") else "") + ">")
        for c in sorted(filas.get(f, []), key=lambda q: q["c"]):
            mf, mc = max(mf, f), max(mc, c["c"])
            s = estilo(c.get("s"))
            a = f'<{p}c r="{letra(c["c"])}{f + 1}"' + (f' s="{s}"' if s else "")
            for k in ("cm", "vm"):
                if c.get(k) and str(c[k]).isdigit():
                    a += f' {k}="{c[k]}"'
            v, fo, e = c.get("v"), c.get("f"), c.get("e")
            fx = ""
            if fo is not None:
                fx = f"<{p}f" + (f' t="array" ref="{_attr(c["arr"])}"' if c.get("arr") else "") + f">{_texto(fo)}</{p}f>"
            if e:
                a += f' t="e">{fx}<{p}v>{_esc(e)}</{p}v>'
            elif isinstance(v, bool):
                a += f' t="b">{fx}<{p}v>{int(v)}</{p}v>'
            elif isinstance(v, (int, float)):
                a += f">{fx}<{p}v>{_n(v)}</{p}v>"
            elif isinstance(v, str) and fo is not None:
                a += f' t="str">{fx}<{p}v>{_texto(v)}</{p}v>'
            elif isinstance(v, str):
                usos += 1
                a += f' t="s"><{p}v>{c["ss"] if isinstance(c.get("ss"), int) and h.get("parte") else cadena(v[:32767])}</{p}v>'
            elif fx:
                a += f">{fx}"
            else:
                x.append(a + "/>")
                continue
            x.append(a + f"</{p}c>")
        x.append(f"</{p}row>")
    _poner(hijos, "sheetData", f"<{p}sheetData>{''.join(x)}</{p}sheetData>", p)
    _poner(hijos, "dimension", f'<{p}dimension ref="{nombre_rango((0, 0, mf, mc))}"/>', p)

    # ── vista, columnas, uniones, filtro
    cf, cc = h.get("congelar") or [0, 0]
    v = f'<{p}sheetViews><{p}sheetView' + ("" if h.get("cuad", True) else ' showGridLines="0"') + (' tabSelected="1"' if activa else "")
    z = int(h.get("zoom") or 100)
    v += (f' zoomScale="{max(10, min(400, z))}" zoomScaleNormal="{max(10, min(400, z))}"' if z != 100 else "") + ' workbookViewId="0"'
    if cf or cc:
        panel = "bottomRight" if cf and cc else "bottomLeft" if cf else "topRight"
        v += f'><{p}pane' + (f' xSplit="{cc}"' if cc else "") + (f' ySplit="{cf}"' if cf else "") + f' topLeftCell="{letra(cc)}{cf + 1}" activePane="{panel}" state="frozen"/><{p}selection pane="{panel}"/></{p}sheetView></{p}sheetViews>'
    else:
        v += f"/></{p}sheetViews>"
    _poner(hijos, "sheetViews", v, p)
    if viejo("sheetFormatPr") is None and h.get("alto"):
        _poner(hijos, "sheetFormatPr", f'<{p}sheetFormatPr defaultRowHeight="{float(h["alto"]) * 72 / 96:g}"/>', p)
    _poner(hijos, "cols", _columnas_xml(p, h.get("cols") or [], estilo), p)
    un = [u for u in h.get("uniones") or [] if rango(u)]
    _poner(hijos, "mergeCells", f'<{p}mergeCells count="{len(un)}">' + "".join(f'<{p}mergeCell ref="{u}"/>' for u in un) + f"</{p}mergeCells>" if un else None, p)
    fh = next((f for f in h.get("filtros") or [] if not f.get("tabla")), None)
    _poner(hijos, "autoFilter", _filtro_xml(p, fh, viejo("autoFilter")) if fh else None, p)

    # ── lo que LOW no toca, con sus referencias corridas
    if h.get("parte") and hay_cambios:
        for i, (n, t) in enumerate(list(hijos)):
            q = n.split(":")[-1]
            if q in ("conditionalFormatting", "dataValidations", "ignoredErrors", "hyperlinks", "extLst", "protectedRanges", "sortState"):
                t = _correr_resto(t, ops, orig, cambios)
                hijos[i] = (n, t)
            elif q in ("rowBreaks", "colBreaks") and ops:
                eje = "f" if q == "rowBreaks" else "c"
                t = re.sub(r'\bid="(\d+)"', lambda m: 'id="%d"' % _punto(int(m.group(1)), [o for o in ops if o[0] == eje]), t)
                hijos[i] = (n, t)
        hijos[:] = [(n, t) for n, t in hijos if t]
        if ops:
            _correr_dibujos(paq, parte, ops)
    paq[parte] = _unir(cab, hijos, pie)
    return usos


def _correr_resto(t, ops, orig, cambios):
    """Los sqref/ref y las fórmulas de validaciones, formato condicional y vínculos."""
    vaciado = "\0"
    t = re.sub(r'\b(sqref|ref)="([^"]*)"', lambda m: f'{m.group(1)}="{_mover_refs(m.group(2), ops) or vaciado}"', t)
    t = re.sub(r"(<(?:\w+:)?sqref>)([^<]*)(</)", lambda m: m.group(1) + (_mover_refs(m.group(2), ops) or vaciado) + m.group(3), t)
    t = re.sub(r"(<(?:\w+:)?(?:formula|formula1|formula2|f)>)([^<]*)(</)", lambda m: m.group(1) + _esc(_formula(_desatr(m.group(2)), orig, cambios)) + m.group(3), t)
    if vaciado in t:
        # lo que se quedó sin celdas se va entero
        for x in ("dataValidation", "hyperlink", "ignoredError", "protectedRange", "conditionalFormatting"):
            t = re.sub(rf'<((?:\w+:)?{x})\b(?:[^>"]|"[^"]*")*?(?:/>|(?<!/)>(?:(?!</\1>).)*</\1>)', lambda m: "" if vaciado in m.group(0) else m.group(0), t, flags=re.S)
        t = re.sub(r"<((?:\w+:)?(?:dataValidations|hyperlinks|ignoredErrors|protectedRanges|conditionalFormattings))\b[^>]*>\s*</\1>", "", t)
        t = re.sub(r"<(?:\w+:)?ext\b[^>]*>\s*</(?:\w+:)?ext>", "", t)
        t = re.sub(r"^<((?:\w+:)?extLst)\b[^>]*>\s*</\1>$", "", t)
        t = t.replace(vaciado, "A1")
        n = len(re.findall(r"<(?:\w+:)?dataValidation\b", t))
        t = re.sub(r'(<(?:\w+:)?dataValidations\b[^>]*\bcount=")\d+', rf"\g<1>{n}", t)
    return t


def _punto(x, ops):
    for _, en, n in ops:
        if n > 0:
            x = x + n if x >= en else x
        else:
            x = x + n if x >= en - n else min(x, en)
    return x


def _correr_dibujos(paq, parte, ops):
    fs, cs = [o for o in ops if o[0] == "f"], [o for o in ops if o[0] == "c"]
    for tipo, q in paq.rels(parte).values():
        if not paq.esta(q):
            continue
        if tipo == "drawing":
            t = paq.texto(q)
            t = re.sub(r"(<(?:\w+:)?row>)(\d+)(<)", lambda m: m.group(1) + str(_punto(int(m.group(2)), fs)) + m.group(3), t)
            t = re.sub(r"(<(?:\w+:)?col>)(\d+)(<)", lambda m: m.group(1) + str(_punto(int(m.group(2)), cs)) + m.group(3), t)
            paq[q] = t
        elif tipo in ("comments", "threadedComment"):
            el = "comment" if tipo == "comments" else "threadedComment"

            def uno(m):
                r = re.search(r'\bref="([^"]*)"', m.group(0))
                n = _mover_refs(r.group(1), ops) if r else ""
                return re.sub(r'\bref="[^"]*"', f'ref="{n}"', m.group(0), count=1) if n else ""
            paq[q] = re.sub(rf"<((?:\w+:)?{el})\b[^>]*>.*?</\1>", uno, paq.texto(q), flags=re.S)
        elif tipo == "vmlDrawing":
            def forma(m):
                t = m.group(0)
                f, c = re.search(r"<x:Row>\s*(\d+)\s*<", t), re.search(r"<x:Column>\s*(\d+)\s*<", t)
                if not f or not c:
                    return t
                r = _mover((int(f.group(1)), int(c.group(1))) * 2, ops)
                if not r:
                    return ""
                t = re.sub(r"(<x:Row>)[^<]*", rf"\g<1>{r[0]}", t)
                t = re.sub(r"(<x:Column>)[^<]*", rf"\g<1>{r[1]}", t)

                def ancla(a):
                    v = [int(z) for z in a.group(2).split(",")]
                    if len(v) == 8:
                        v[0], v[4], v[2], v[6] = _punto(v[0], cs), _punto(v[4], cs), _punto(v[2], fs), _punto(v[6], fs)
                    return a.group(1) + ", ".join(map(str, v)) + a.group(3)
                return re.sub(r"(<x:Anchor>)([\d,\s]+)(<)", ancla, t)
            paq[q] = re.sub(r"<v:shape\b.*?</v:shape>", forma, paq.texto(q), flags=re.S)


def _escribir_tabla(paq, t, h, ops, porlugar, orig, cambios):
    cab, hijos, pie = _segmentos(paq.texto(t["parte"]))
    p = _prefijo(cab)
    r = rango(t["ref"])
    r0 = rango((re.search(r'\bref="([^"]*)"', cab).group(1)).replace("$", ""))
    cab = re.sub(r'\bref="[^"]*"', f'ref="{nombre_rango(r)}"', cab, count=1)
    i = next((i for i, (n, _) in enumerate(hijos) if n.split(":")[-1] == "tableColumns"), None)
    if i is not None:
        _, cols, _ = _segmentos(_XML + re.sub(r"^<([\w:.-]+)", r'<\1', hijos[i][1]))
        cols = [x for _, x in cols]
        ids = [int(re.search(r'\bid="(\d+)"', c).group(1)) for c in cols]
        # la columna de antes que hoy está en cada lugar
        donde = {}
        for k, c in enumerate(cols):
            m = _mover((r0[0], r0[1] + k, r0[0], r0[1] + k), [o for o in ops if o[0] == "c"])
            if m:
                donde[m[1]] = c
        sig, nuevas, usados = max(ids + [0]) + 1, [], set()
        for c in range(r[1], r[3] + 1):
            x = donde.get(c)
            if x is None:
                x = f'<{p}tableColumn id="{sig}" name=""/>'
                sig += 1
            if t.get("cab", True):
                q = porlugar.get((r[0], c))
                v = q.get("v") if q and not q.get("e") else None
                nombre = v if isinstance(v, str) else (str(v) if v is not None and not isinstance(v, bool) else "")
            else:
                nombre = _desatr(re.search(r'\bname="([^"]*)"', x).group(1))
            nombre = nombre or f"Columna{c - r[1] + 1}"
            base, k = nombre, 2
            while nombre.lower() in usados:
                nombre, k = f"{base}{k}", k + 1
            usados.add(nombre.lower())
            if t.get("cab", True) and not (q and q.get("v") == nombre and q.get("f") is None):
                q = q or {"r": r[0], "c": c}
                for z in ("f", "e", "ss", "arr"):
                    q.pop(z, None)
                q["v"] = nombre
                porlugar[(r[0], c)] = q
            x = re.sub(r'\bname="[^"]*"', lambda _: f'name="{_attr(_nombre_columna(nombre))}"', x, count=1)
            x = re.sub(r"(<(?:\w+:)?(?:calculatedColumnFormula|totalsRowFormula)\b[^>]*>)([^<]*)(<)", lambda m: m.group(1) + _esc(_formula(_desatr(m.group(2)), orig, cambios)) + m.group(3), x)
            nuevas.append(x)
        hijos[i] = (hijos[i][0], f'<{p}tableColumns count="{len(nuevas)}">{"".join(nuevas)}</{p}tableColumns>')
    f = next((f for f in h.get("filtros") or [] if f.get("tabla") == t["parte"]), None)
    i = next((i for i, (n, _) in enumerate(hijos) if n.split(":")[-1] == "autoFilter"), None)
    if f:
        x = _filtro_xml(p, f, hijos[i][1] if i is not None else None)
        if i is not None:
            hijos[i] = (hijos[i][0], x)
        else:
            hijos.insert(0, (p + "autoFilter", x))
    elif i is not None:
        hijos.pop(i)
    hijos[:] = [(n, x) for n, x in hijos if n.split(":")[-1] != "sortState" or not ops]
    paq[t["parte"]] = _unir(cab, hijos, pie)


def _nombre_columna(n):
    return n.replace("\r\n", "\n").replace("\n", "_x000a_")


def guardar_copia(carpeta, nombre, datos, cuantas):
    """Una copia de un original abierto; quedan las últimas `cuantas`."""
    carpeta.mkdir(parents=True, exist_ok=True)
    f = carpeta / nombre
    if f.exists():
        os.utime(f)
    else:
        f.write_bytes(datos)
    for viejo in sorted(carpeta.iterdir(), key=lambda x: x.stat().st_mtime_ns, reverse=True)[cuantas:]:
        viejo.unlink()


# ══ la entrada: guardar ════════════════════════════════════════════════════

def a_csv(filas, sep=";"):
    b = io.StringIO(newline="")
    csv.writer(b, delimiter=sep if sep in (";", ",", "\t", "|") else ";", lineterminator="\r\n").writerows(filas)
    return b.getvalue().encode("utf-8-sig")


def con_extension(ruta, formato):
    ext = EXT_GUARDAR[formato]
    return ruta if ruta.lower().endswith(ext) else ruta + ext


def escribir(destino, formato, libro, base=None):
    """{path, name, bytes, huella} o {error}. Primero arma y relee todo; recién después toca el archivo."""
    p = Path(destino)
    try:
        if formato == "csv":
            datos = a_csv(libro.get("filas") or [], libro.get("separador") or ";")
        else:
            datos = a_xlsx(libro, base, formato == "xlsm")
            leer_xlsx(datos)                       # lo que se va a escribir se puede volver a abrir
    except Exception as e:  # noqa: BLE001
        return {"error": f"No pude armar {p.name}: {type(e).__name__}: {e}. El archivo no se tocó."}
    tmp = p.with_name(p.name + ".low-tmp")
    try:
        tmp.write_bytes(datos)
        os.replace(tmp, p)
    except OSError as e:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        return {"error": f"No pude guardar {p.name}: {e.strerror or e}. ¿Está abierto en otro programa?"}
    return {"path": str(p), "name": p.name, "bytes": len(datos), "huella": huella(datos)}
