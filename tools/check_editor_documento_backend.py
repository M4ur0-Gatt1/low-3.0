"""El puente del editor de documentos (main.py: documento_abrir, documento_guardar,
y Archivo → Abrir documento con un Word), con una ventana de mentira.

1. Abrir: el diálogo filtra por Word, OpenDocument, RTF…; lo leído trae el
   HTML con su formato y la hoja.
2. Guardar: con el diálogo (propone el nombre, filtra por el formato, agrega
   la extensión) y con Ctrl+S en la ruta abierta; una ruta que inventa la
   ventana no se escribe; guardar en otro formato pide una ruta nueva.
3. documento_abrir(ruta): sólo una ruta que ya se eligió en LOW (la del
   editor de guiones, para «Abrir en el editor de documentos»).
4. Archivo → Abrir documento con un .docx va al editor de documentos; una
   planilla y un .fountain siguen yendo al de guiones.

Uso: python tools/check_editor_documento_backend.py
"""
from __future__ import annotations

import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
import webview  # noqa: E402
from webview.util import parse_file_type  # noqa: E402
import documento_archivo as D  # noqa: E402
from main import Api  # noqa: E402

fallas = []
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except (AttributeError, ValueError):
    pass


def ok(cond, msg):
    print(("OK   " if cond else "FALLA ") + msg)
    if not cond:
        fallas.append(msg)


class Ventana:
    def __init__(s):
        s.llamadas, s.respuesta = [], None

    def create_file_dialog(s, tipo, directory="", allow_multiple=False, save_filename="", file_types=()):
        s.llamadas.append({"tipo": tipo, "nombre": save_filename, "tipos": tuple(file_types)})
        for t in file_types:                 # la misma regla que pywebview
            parse_file_type(t)
        return s.respuesta


HTML = '<h1>Informe</h1><p>Un <b>texto</b> con <span style="color: #C00000">color</span>.</p>'
PAGINA = {"ancho": 612, "alto": 792, "arriba": 72, "abajo": 72, "izquierda": 72, "derecha": 72, "fuente": "Arial", "tamano": 12}


def main():
    base = Path(tempfile.mkdtemp(prefix="low_doc_ed_"))
    try:
        b = Api.__new__(Api)
        b.ws = str(base)
        b._window = v = Ventana()

        # 1. abrir
        (base / "informe.docx").write_bytes(D.html_a_docx(HTML, PAGINA))
        v.respuesta = (str(base / "informe.docx"),)
        r = b.documento_abrir()
        ok(v.llamadas[-1]["tipo"] == webview.OPEN_DIALOG and "*.docx" in v.llamadas[-1]["tipos"][0] and "*.odt" in v.llamadas[-1]["tipos"][0],
           "el diálogo de Abrir filtra por Word y OpenDocument: " + repr(v.llamadas[-1]["tipos"][0]))
        ok("<b>texto</b>" in r.get("html", "") and r.get("pagina", {}).get("fuente") == "Arial" and r.get("name") == "informe.docx",
           "lo abierto trae el formato y la hoja: " + repr(r)[:160])
        v.respuesta = None
        ok(b.documento_abrir() == {"cancel": True}, "cancelar Abrir devuelve {cancel}")

        # 2. guardar con el diálogo
        v.respuesta = (str(base / "carta"),)
        r = b.documento_guardar("", HTML, PAGINA, "Carta a Rosa.docx", "docx")
        ok(v.llamadas[-1]["tipo"] == webview.SAVE_DIALOG and v.llamadas[-1]["tipos"] == ("Word (*.docx)",)
           and v.llamadas[-1]["nombre"] == "Carta a Rosa.docx", "Guardar propone el nombre y filtra por Word: " + repr(v.llamadas[-1]))
        ok(r.get("name") == "carta.docx" and zipfile.is_zipfile(base / "carta.docx"), "sin extensión se guarda como .docx: " + repr(r))
        ok("<b>texto</b>" in D.leer(base / "carta.docx").get("html", ""), "el .docx guardado vuelve a abrir con su formato")
        for formato, ext in (("odt", ".odt"), ("rtf", ".rtf"), ("html", ".html"), ("md", ".md"), ("txt", ".txt")):
            v.respuesta = (str(base / ("otro" + ext)),)
            r = b.documento_guardar("", HTML, PAGINA, "otro" + ext, formato)
            ok(r.get("name") == "otro" + ext and (base / ("otro" + ext)).stat().st_size > 10, f"guardar en {formato}: " + repr(r))
        ok(not list(base.glob(".*.tmp")) and not list(base.glob("*.tmp")), "no quedan temporales")

        # 3. Ctrl+S y rutas inventadas
        n = len(v.llamadas)
        r = b.documento_guardar(str(base / "carta.docx"), HTML + "<p>Posdata</p>", PAGINA, "carta.docx", "docx")
        ok(len(v.llamadas) == n and "Posdata" in D.leer(base / "carta.docx").get("html", ""), "Ctrl+S en la ruta conocida no abre el diálogo")
        r = b.documento_guardar(str(base / "informe.docx"), HTML, PAGINA, "informe.docx", "docx")
        ok(len(v.llamadas) == n and r.get("path"), "la ruta que se abrió también se puede guardar")
        ajena = base / "ajena.docx"
        v.respuesta = None
        r = b.documento_guardar(str(ajena), HTML, PAGINA, "ajena.docx", "docx")
        ok(len(v.llamadas) == n + 1 and r.get("cancel") and not ajena.exists(), "una ruta que inventa la ventana no se escribe")
        r = b.documento_guardar(str(base / "carta.docx"), HTML, PAGINA, "carta.odt", "odt")
        ok(len(v.llamadas) == n + 2 and r.get("cancel"), "guardar en otro formato pide una ruta nueva")
        ok("error" in b.documento_guardar("", HTML, PAGINA, "x.exe", "exe"), "un formato desconocido da error")

        # 4. documento_abrir(ruta)
        (base / "suelto.docx").write_bytes(D.html_a_docx(HTML))
        ok("error" in b.documento_abrir(str(base / "suelto.docx")), "una ruta que no se eligió en LOW no se abre")
        b._rutas_guion().add(str((base / "suelto.docx").resolve()))
        ok("<h1>Informe</h1>" in b.documento_abrir(str(base / "suelto.docx")).get("html", ""),
           "la ruta elegida en el editor de guiones sí se abre (Abrir en el editor de documentos)")

        ok("error" in b.documento_vinculo("file:///C:/Windows/system32/calc.exe") and "error" in b.documento_vinculo("javascript:alert(1)"),
           "un vínculo que no es web ni correo no se abre")

        # 5. Archivo → Abrir documento
        v.respuesta = (str(base / "informe.docx"),)
        r = b.open_dialog("documento")
        ok("*.docx" in v.llamadas[-1]["tipos"][0] and "*.rtf" in v.llamadas[-1]["tipos"][0], "Abrir documento ofrece Word y RTF: " + repr(v.llamadas[-1]["tipos"][0]))
        ok("<b>texto</b>" in r.get("documento", {}).get("html", "") and "guion" not in r and "content" not in r,
           "Abrir documento con un Word lo manda al editor de documentos: " + repr(r)[:160])
        (base / "desglose.csv").write_text("Personaje;Diálogo\nROSA;Hola\n", encoding="utf-8")
        v.respuesta = (str(base / "desglose.csv"),)
        ok(b.open_dialog("documento").get("guion", {}).get("formato") == "planilla", "una planilla sigue yendo al editor de guiones")
    finally:
        shutil.rmtree(base, ignore_errors=True)
    if fallas:
        raise SystemExit("REGRESIÓN en el editor de documentos (backend): " + "; ".join(fallas))
    print("OK editor de documentos: backend")


if __name__ == "__main__":
    main()
