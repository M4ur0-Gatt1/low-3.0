"""Del guion al guion técnico y al storyboard (lado de Python).

Pedido de Mauro (dic-2026): subir un guion y que LOW arme el guion técnico y
las páginas del storyboard. La ventana es ui/panels/guion-panel.js y el modelo
ui/storyboard/guion-tecnico.js; acá están las dos cosas que necesitan Python:

  - `leer(ruta)`: el texto del guion, venga en texto plano, Markdown, Fountain,
    Word (.docx) u OpenDocument (.odt). Un PDF vuelve en base64 y lo lee la
    ventana con pdf.js, que LOW ya trae para el editor PDF.
  - `pedir_guion_tecnico(prov, texto, opciones)`: el pedido al modelo de IA
    configurado. Devuelve el JSON tal cual lo dio el modelo; lo pasa en limpio
    `normalizar` en la ventana, así las dos vías (con IA y sin IA) terminan en
    el mismo objeto.

No importa webview: se prueba solo (tools/check_guion_tecnico_backend.py).
"""
from __future__ import annotations

import base64
import json
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

TIPOS = ("Guiones (*.txt;*.md;*.fountain;*.docx;*.doc;*.odt;*.pdf)",
         "Texto (*.txt;*.md;*.fountain)", "Word (*.docx;*.doc)", "OpenDocument (*.odt)", "PDF (*.pdf)",
         "Todos los archivos (*.*)")
EXT_TEXTO = {".txt", ".text", ".md", ".markdown", ".fountain", ".spmd"}
TOPE_BYTES = 25 * 1024 * 1024        # un guion no pesa esto; un archivo equivocado, sí
TOPE_TEXTO = 60000                   # caracteres que se mandan al modelo (unas 20 páginas)

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_TEXT = "{urn:oasis:names:tc:opendocument:xmlns:text:1.0}"


def _docx_a_texto(datos: bytes) -> str:
    """Los párrafos de un .docx, uno por renglón (con su texto, tabulaciones y saltos)."""
    import io
    with zipfile.ZipFile(io.BytesIO(datos)) as z:
        xml = z.read("word/document.xml")
    raiz = ET.fromstring(xml)
    renglones = []
    for p in raiz.iter(_W + "p"):
        partes = []
        for n in p.iter():
            if n.tag == _W + "t" and n.text:
                partes.append(n.text)
            elif n.tag == _W + "tab":
                partes.append("\t")
            elif n.tag in (_W + "br", _W + "cr"):
                partes.append("\n")
        renglones.append("".join(partes))
    return "\n".join(renglones)


def _odt_a_texto(datos: bytes) -> str:
    import io
    with zipfile.ZipFile(io.BytesIO(datos)) as z:
        xml = z.read("content.xml")
    raiz = ET.fromstring(xml)
    renglones = []

    def texto_de(n):
        out = [n.text or ""]
        for h in n:
            if h.tag == _TEXT + "s":
                out.append(" " * int(h.get(_TEXT + "c", "1")))
            elif h.tag == _TEXT + "tab":
                out.append("\t")
            elif h.tag == _TEXT + "line-break":
                out.append("\n")
            else:
                out.append(texto_de(h))
            out.append(h.tail or "")
        return "".join(out)

    for n in raiz.iter():
        if n.tag in (_TEXT + "p", _TEXT + "h"):
            renglones.append(texto_de(n))
    return "\n".join(renglones)


def leer(ruta) -> dict:
    """{name, texto} o, para un PDF, {name, pdf_b64}; {error} si no se pudo."""
    p = Path(ruta)
    try:
        if p.stat().st_size > TOPE_BYTES:
            return {"error": f"{p.name} pesa más de 25 MB: no parece un guion"}
        datos = p.read_bytes()
    except OSError as e:
        return {"error": f"No pude abrir {p.name}: {e}"}
    ext = p.suffix.lower()
    try:
        if ext == ".pdf":
            return {"name": p.name, "pdf_b64": base64.b64encode(datos).decode("ascii")}
        if ext == ".docx":
            texto = _docx_a_texto(datos)
        elif ext == ".odt":
            texto = _odt_a_texto(datos)
        elif ext == ".doc":                 # Word 97-2003, leído en Python puro (sin Office)
            import oficina_archivo
            try:
                texto = oficina_archivo.texto_de_parrafos(oficina_archivo.leer(".doc", datos)["parrafos"])
            except oficina_archivo.ArchivoIlegible as e:
                return {"error": f"No pude leer {p.name} ({e}): guardalo como .docx o PDF"}
        else:
            texto = datos.decode("utf-8-sig", errors="replace")
            if "\ufffd" in texto:               # Windows en castellano: Latin-1
                texto = datos.decode("cp1252", errors="replace")
    except (zipfile.BadZipFile, KeyError, ET.ParseError) as e:
        return {"error": f"{p.name} no se pudo leer como {ext[1:].upper()}: {e}"}
    # Un .txt de Windows trae \r\n: el guion llega siempre con \n.
    return {"name": p.name, "texto": texto.replace("\r\n", "\n").replace("\r", "\n")}


SISTEMA = (
    "Sos asistente de dirección y storyboardista de animación. A partir de un guion literario armás el "
    "GUION TÉCNICO: la lista de planos de cada escena, pensada para filmar o animar. Respondés SOLO con "
    "JSON válido, sin markdown ni comentarios.")

FORMATO = """Devolvé exactamente este JSON:
{"titulo": "título de la obra",
 "escenas": [
  {"encabezado": "INT. COCINA - NOCHE",
   "planos": [
    {"tipo": "uno de: gran plano general, plano general, plano entero, plano americano, plano medio, primer plano, primerísimo primer plano, plano detalle",
     "angulo": "a nivel, picado, contrapicado, cenital, nadir u holandés",
     "movimiento": "fijo, paneo, travelling, zoom, grúa, cámara en mano… con dirección si hace falta",
     "accion": "qué se ve en el cuadro, en presente y concreto, para que alguien lo pueda dibujar",
     "personaje": "quién habla, si hay diálogo",
     "dialogo": "la réplica tal como está en el guion",
     "sonido": "música, efectos o voz en off",
     "duracion": segundos (número),
     "transicion": "corte, fundido, encadenado… sólo si no es un corte simple",
     "notas": "intención del plano, raccord, lo que haga falta"}]}]}"""

DETALLES = {
    "menos": "Usá pocos planos: los imprescindibles para contar cada escena.",
    "normal": "Usá la cantidad de planos de una puesta clásica: plano de situación, planos de acción y plano/contraplano en los diálogos.",
    "mas": "Usá una cobertura amplia: insertos, reacciones y planos de detalle donde aporten.",
}


def pedido(texto: str, opciones: dict | None = None) -> str:
    o = opciones or {}
    detalle = DETALLES.get(o.get("detalle") or "normal", DETALLES["normal"])
    extra = []
    if o.get("titulo"):
        extra.append(f"El título de la obra es «{o['titulo']}».")
    if o.get("fps"):
        extra.append(f"Se anima a {int(o['fps'])} cuadros por segundo: las duraciones en segundos, con medio segundo de precisión.")
    return ("Este es el guion:\n\n<<<GUION\n" + texto + "\nGUION>>>\n\n"
            "Armá el guion técnico respetando el orden del guion y TODO su contenido: cada acción y cada "
            "réplica tiene que caer en algún plano. No inventes escenas ni diálogos. " + detalle + " "
            + " ".join(extra) + "\n\n" + FORMATO)


def extraer_json(respuesta: str):
    """El primer objeto JSON de la respuesta (con o sin ```json alrededor)."""
    s = (respuesta or "").strip()
    s = re.sub(r"^```(?:json)?\s*|\s*```$", "", s)
    try:
        return json.loads(s)
    except ValueError:
        pass
    ini = s.find("{")
    if ini < 0:
        return None
    profundidad, en_cadena, escape = 0, False, False
    for k in range(ini, len(s)):
        c = s[k]
        if en_cadena:
            if escape:
                escape = False
            elif c == "\\":
                escape = True
            elif c == '"':
                en_cadena = False
        elif c == '"':
            en_cadena = True
        elif c == "{":
            profundidad += 1
        elif c == "}":
            profundidad -= 1
            if profundidad == 0:
                try:
                    return json.loads(s[ini:k + 1])
                except ValueError:
                    return None
    return None


def pedir_guion_tecnico(prov, texto, opciones=None) -> dict:
    """{"guion": {...}} con lo que armó el modelo, o {"error": "..."}."""
    if not isinstance(texto, str) or not texto.strip():
        return {"error": "No llegó el texto del guion"}
    texto = texto.strip()
    if len(texto) > TOPE_TEXTO:
        return {"error": f"El guion tiene {len(texto):,} caracteres y el tope para la IA es {TOPE_TEXTO:,} "
                         "(unas 20 páginas). Pasalo por partes: una secuencia por vez.".replace(",", ".")}
    try:
        r = prov.chat([{"role": "user", "content": pedido(texto, opciones)}],
                      system_prompt=SISTEMA, temperature=0.3, max_tokens=16000)
    except Exception as e:  # el proveedor puede fallar de mil maneras: se informa, no se cae
        return {"error": f"el modelo falló: {e}"}
    datos = extraer_json(getattr(r, "content", "") or "")
    if not isinstance(datos, dict) or not isinstance(datos.get("escenas"), list) or not datos["escenas"]:
        return {"error": "el modelo no devolvió un guion técnico que se pueda leer"}
    return {"guion": datos}


# ── el editor de guiones (ui/guion/editor-guion.js) ───────────────────────
# El editor escribe en Fountain (texto plano) o en FDX (el XML de los
# editores profesionales); el formato lo arma la ventana
# (ui/guion/formato-guion.js). Acá sólo se elige, se lee y se escribe el
# archivo, sin dejarlo a medias. También abre Word (.docx, .doc, .odt) y
# planillas (.xlsx, .xls, .ods, .csv) sin Office: los lee oficina_archivo.py
# en Python puro y la ventana decide qué es cada párrafo o cada fila.

TIPOS_EDITOR = ("Guiones (*.fountain;*.fdx;*.txt;*.docx;*.doc;*.odt;*.xlsx;*.xls;*.ods;*.csv)",
                "Fountain (*.fountain)", "Final Draft (*.fdx)", "Texto (*.txt)",
                "Word (*.docx;*.doc;*.odt)", "Planillas (*.xlsx;*.xlsm;*.xls;*.ods;*.csv;*.tsv)",
                "Todos los archivos (*.*)")
EXT_EDITOR = {".fountain": "fountain", ".spmd": "fountain", ".txt": "fountain", ".fdx": "fdx"}
# Archivo → Abrir documento los manda al editor de guiones (main.py open_dialog)
EXT_ABRIR_DOCUMENTO = {".docx", ".doc", ".odt", ".xlsx", ".xlsm", ".xls", ".ods",
                       ".fountain", ".spmd", ".fdx", ".csv", ".tsv"}
TIPO_GUARDAR = {".fountain": "Fountain (*.fountain)", ".fdx": "Final Draft (*.fdx)", ".txt": "Texto (*.txt)"}
TOPE_EDITOR = 5 * 1024 * 1024        # un guion de 200 páginas en FDX pesa menos de 1 MB


def leer_editor(ruta) -> dict:
    """{name, path, texto, formato} para el editor; {error} si no se puede."""
    p = Path(ruta)
    ext = p.suffix.lower()
    import oficina_archivo
    oficina = ext in oficina_archivo.DOCUMENTOS or ext in oficina_archivo.PLANILLAS
    if ext not in EXT_EDITOR and not oficina:
        if ext == ".pdf":
            return {"error": f"{p.name}: para un PDF usá Ventana → Del guion al storyboard, que lee el texto"}
        return {"error": f"{p.name}: el editor abre .fountain, .fdx, .txt, Word (.docx, .doc, .odt) "
                         "o planillas (.xlsx, .xls, .ods, .csv)"}
    tope = TOPE_BYTES if oficina else TOPE_EDITOR
    try:
        if p.stat().st_size > tope:
            return {"error": f"{p.name} pesa más de {tope // (1024 * 1024)} MB: no parece un guion"}
        datos = p.read_bytes()
    except OSError as e:
        return {"error": f"No pude abrir {p.name}: {e}"}
    if oficina:
        # el archivo de Office no se reescribe: el guion se guarda aparte, en Fountain o FDX
        try:
            leido = oficina_archivo.leer(ext, datos)
        except oficina_archivo.ArchivoIlegible as e:
            return {"error": f"No pude leer {p.name}: {e}"}
        except Exception as e:              # un archivo raro no tiene que tumbar la ventana
            return {"error": f"No pude leer {p.name}: está dañado o no es lo que dice ({type(e).__name__})"}
        if "hojas" in leido:
            return {"name": p.name, "path": str(p), "formato": "planilla", "hojas": leido["hojas"]}
        return {"name": p.name, "path": str(p), "formato": "documento", "parrafos": leido["parrafos"]}
    texto = datos.decode("utf-8-sig", errors="replace")
    if "\ufffd" in texto:                   # Windows en castellano: Latin-1
        texto = datos.decode("cp1252", errors="replace")
    formato = "fdx" if ext == ".fdx" or texto.lstrip().startswith("<?xml") and "<FinalDraft" in texto[:2000] else "fountain"
    return {"name": p.name, "path": str(p), "texto": texto, "formato": formato}


def con_extension(elegido, sugerido) -> str:
    """La ruta del diálogo de Guardar con la extensión del formato: un nombre
    tipeado sin extensión («borrador 2») queda «borrador 2.fountain»."""
    p, ext = Path(elegido), Path(sugerido or "").suffix.lower()
    if ext not in EXT_EDITOR or p.suffix.lower() == ext:
        return str(p)
    if p.suffix.lower() not in EXT_EDITOR:
        return str(p.with_name(p.name + ext))
    return str(p)


def escribir_editor(ruta, texto) -> dict:
    """Escribe el guion de una vez (archivo temporal y reemplazo): si algo
    falla, el archivo de antes queda entero. {path, name, bytes} o {error}."""
    import os
    import tempfile
    p = Path(ruta)
    if p.suffix.lower() not in EXT_EDITOR:
        return {"error": f"{p.name}: el guion se guarda como .fountain, .fdx o .txt"}
    if not isinstance(texto, str):
        return {"error": "no llegó el texto del guion"}
    datos = texto.encode("utf-8")
    if len(datos) > TOPE_EDITOR:
        return {"error": "el guion pasa de 5 MB: no se guardó"}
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
