"""El editor de guiones: el lado de Python (guion_archivo.py y main.Api).

1. Abrir: el diálogo filtra por Fountain/FDX/texto; un .fountain en UTF-8 (con
   o sin BOM) y uno en Latin-1 de Windows llegan con sus acentos; un .fdx dice
   que es FDX; un Word o un PDF dan un error que manda a «Del guion al
   storyboard»; un archivo enorme no se lee.
2. Guardar: un nombre tipeado sin extensión se guarda con la del formato
   (.fountain o .fdx), sin duplicarla; la escritura es de una vez (no quedan
   temporales) y el archivo dice exactamente lo que mandó la ventana.
3. Ctrl+S: la ruta que se abrió o se eligió se vuelve a usar sin diálogo; una
   ruta que la ventana inventa NO se escribe (se pregunta con el diálogo); y
   guardar un .fountain como .fdx pide ruta nueva.
4. Cancelar el diálogo devuelve {cancel}, nunca una excepción.
No necesita la ventana de verdad: un diálogo de mentira y una carpeta temporal. """
import shutil
import sys
import tempfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
import webview
from webview.util import parse_file_type  # noqa: E402
import guion_archivo as G  # noqa: E402
from main import Api  # noqa: E402

fallas = []
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # la consola de Windows no sabe «→»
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
        for t in file_types:                 # la misma regla que pywebview: sin comas ni signos en el nombre
            parse_file_type(t)
        return s.respuesta


FOUNTAIN = "Title: La última función\n\nEXT. PLAZA - NOCHE\n\nRosa camina.\n\nROSA\n¿Quién está ahí?\n"
FDX = '<?xml version="1.0" encoding="UTF-8"?>\n<FinalDraft DocumentType="Script" Version="5"><Content>' \
      '<Paragraph Type="Scene Heading"><Text>INT. CINE - NOCHE</Text></Paragraph></Content></FinalDraft>\n'


def main():
    base = Path(tempfile.mkdtemp(prefix="low_guion_ed_"))
    try:
        b = Api.__new__(Api)
        b.ws = str(base)
        b._window = v = Ventana()

        # 1. abrir
        (base / "plaza.fountain").write_bytes(b"\xef\xbb\xbf" + FOUNTAIN.encode("utf-8"))
        v.respuesta = (str(base / "plaza.fountain"),)
        r = b.editor_guion_abrir()
        ok(v.llamadas[-1]["tipo"] == webview.OPEN_DIALOG and "Fountain (*.fountain)" in v.llamadas[-1]["tipos"]
           and "Final Draft (*.fdx)" in v.llamadas[-1]["tipos"], "el diálogo de Abrir filtra por Fountain y FDX: " + repr(v.llamadas[-1]["tipos"]))
        ok(r.get("texto") == FOUNTAIN and r.get("formato") == "fountain" and r.get("name") == "plaza.fountain",
           "un .fountain UTF-8 con BOM llega entero y sin el BOM: " + repr(r)[:120])
        (base / "viejo.txt").write_bytes("INT. CAFÉ - DÍA\n\nAñoranza.\n".encode("cp1252"))
        r = G.leer_editor(base / "viejo.txt")
        ok(r.get("texto") == "INT. CAFÉ - DÍA\n\nAñoranza.\n", "un texto en Latin-1 de Windows llega con sus acentos: " + repr(r))
        (base / "cine.fdx").write_text(FDX, encoding="utf-8")
        ok(G.leer_editor(base / "cine.fdx").get("formato") == "fdx", "un .fdx se reconoce como FDX")
        (base / "guion.docx").write_bytes(b"PK")
        r = G.leer_editor(base / "guion.docx")
        ok("error" in r and "Del guion al storyboard" not in r["error"], "un Word roto da error (los sanos los prueba check_oficina_archivo): " + repr(r))
        (base / "guion.pdf").write_bytes(b"%PDF-1.4")
        ok("Del guion al storyboard" in G.leer_editor(base / "guion.pdf").get("error", ""), "un PDF manda a «Del guion al storyboard»")
        ok("error" in G.leer_editor(base / "nada.exe"), "otra extensión da error")
        grande = base / "enorme.fountain"
        with open(grande, "wb") as f:
            f.seek(G.TOPE_EDITOR + 10)
            f.write(b"x")
        ok("5 MB" in G.leer_editor(grande).get("error", ""), "un archivo enorme no se lee")
        ok("error" in G.leer_editor(base / "no-existe.fountain"), "un archivo que no existe da error, no excepción")

        # 2. guardar con el diálogo
        v.respuesta = (str(base / "borrador 2"),)
        r = b.editor_guion_guardar("", FOUNTAIN, "La última función.fountain")
        ok(v.llamadas[-1]["tipo"] == webview.SAVE_DIALOG and v.llamadas[-1]["tipos"] == ("Fountain (*.fountain)",)
           and v.llamadas[-1]["nombre"] == "La última función.fountain", "Guardar propone el nombre y filtra por Fountain: " + repr(v.llamadas[-1]))
        ok(r.get("name") == "borrador 2.fountain" and (base / "borrador 2.fountain").read_text(encoding="utf-8") == FOUNTAIN,
           "sin extensión se guarda como .fountain, con el texto exacto: " + repr(r))
        v.respuesta = (str(base / "cine.FDX"),)
        r = b.editor_guion_guardar("", FDX, "cine.fdx")
        ok(v.llamadas[-1]["tipos"] == ("Final Draft (*.fdx)",) and r.get("name") == "cine.FDX", "un .FDX elegido no se duplica: " + repr(r))
        ok(not list(base.glob("*.tmp")) and not list(base.glob(".*.tmp")), "no quedan temporales")

        # 3. Ctrl+S
        n = len(v.llamadas)
        r = b.editor_guion_guardar(str(base / "borrador 2.fountain"), FOUNTAIN + "\nOtra.\n", "x.fountain")
        ok(len(v.llamadas) == n and r.get("name") == "borrador 2.fountain"
           and (base / "borrador 2.fountain").read_text(encoding="utf-8").endswith("Otra.\n"), "Ctrl+S en la ruta conocida no abre el diálogo")
        r = b.editor_guion_guardar(str(base / "plaza.fountain"), FOUNTAIN, "plaza.fountain")
        ok(len(v.llamadas) == n and r.get("path"), "la ruta que se abrió también se puede volver a guardar")
        ajena = base / "ajena.fountain"
        v.respuesta = None
        r = b.editor_guion_guardar(str(ajena), "pisado", "ajena.fountain")
        ok(len(v.llamadas) == n + 1 and r.get("cancel") and not ajena.exists(),
           "una ruta que la ventana inventa no se escribe: se pregunta con el diálogo")
        v.respuesta = None
        r = b.editor_guion_guardar(str(base / "plaza.fountain"), FDX, "plaza.fdx")
        ok(len(v.llamadas) == n + 2 and r.get("cancel"), "guardar en otro formato pide una ruta nueva")
        ok(G.escribir_editor(base / "x.exe", "a").get("error"), "no se escribe con otra extensión")
        ok(G.con_extension(str(base / "a.b"), "g.fdx").endswith("a.b.fdx") and G.con_extension(str(base / "a.txt"), "g.fountain").endswith("a.txt"),
           "con_extension agrega la del formato salvo que ya traiga una de guion")

        # 4. cancelar
        v.respuesta = None
        ok(b.editor_guion_abrir() == {"cancel": True}, "cancelar Abrir devuelve {cancel}")

        # Archivo → Abrir documento con un guion, un Word o un Excel: va al editor, no al lector de .low
        (base / "desglose.csv").write_text("Personaje;Diálogo\nROSA;Hola\n", encoding="utf-8")
        v.respuesta = (str(base / "desglose.csv"),)
        r = b.open_dialog("documento")
        ok("*.xlsx" in v.llamadas[-1]["tipos"][0] and "*.doc;" in v.llamadas[-1]["tipos"][0], "Abrir documento ofrece Word y Excel: " + repr(v.llamadas[-1]["tipos"][0]))
        ok("content" not in r and "guion" not in r and [c["t"] for c in r["planilla"]["libro"]["hojas"][0]["celdas"]][2:] == ["ROSA", "Hola"],
           "Abrir documento con una planilla la manda al editor de planillas: " + repr(r)[:160])
        v.respuesta = (str(base / "plaza.fountain"),)
        r = b.open_dialog("documento")
        ok(r.get("guion", {}).get("texto") == FOUNTAIN, "Abrir documento con un .fountain lo manda al editor")
        ok(str((base / "plaza.fountain").resolve()) in b._rutas_guion(), "y Ctrl+S puede guardar en esa ruta")
        v.respuesta = (str(base / "x.pdf"),)
        ok(b.open_dialog("documento").get("pdf") is True, "un PDF sigue yendo al editor PDF")
    finally:
        shutil.rmtree(base, ignore_errors=True)
    if fallas:
        raise SystemExit("REGRESIÓN en el editor de guiones (backend): " + "; ".join(fallas))
    print("OK editor de guiones: backend")


if __name__ == "__main__":
    main()
