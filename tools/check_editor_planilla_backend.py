"""El puente del editor de planillas (main.py: planilla_abrir, planilla_guardar).

1. Abrir devuelve el libro y su huella; los bytes no van a la ventana.
2. Ctrl+S sobre lo abierto no pregunta y conserva el resto del archivo; una
   ruta que inventa la ventana no se escribe; otro formato pide dónde.
3. Si otro programa cambió el archivo, avisa y no lo toca hasta que se diga.
4. Al volver a abrir LOW (otra Api) el original sale de la copia en disco; si
   no está, {sin_base}, y «guardar uno nuevo» no lo necesita.
5. Un .csv; un .xlsm sin su original no se guarda.

Uso: python tools/check_editor_planilla_backend.py"""
from __future__ import annotations

import shutil
import sys
import tempfile
import types
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
from webview.util import parse_file_type  # noqa: E402
import planilla_archivo as P  # noqa: E402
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
        s.llamadas.append(save_filename)
        for t in file_types:                 # la misma regla que pywebview
            parse_file_type(t)
        return s.respuesta


def api(base, v):
    b = Api.__new__(Api)
    b._window, b.ws, b.cfg = v, str(base), types.SimpleNamespace(path=base / "cfg" / "config.json", data={})
    return b


def libro(texto="hola"):
    h = P._vacia("Hoja1")
    h["celdas"] = [{"r": 0, "c": 0, "v": texto}, {"r": 1, "c": 0, "v": 2}, {"r": 2, "c": 0, "f": "A2*2", "v": 4}]
    return {"hojas": [h], "estilos": [{}], "nombres": [], "activa": 0}


def main():
    base = Path(tempfile.mkdtemp(prefix="low_pla_ed_"))
    try:
        v = Ventana()
        b = api(base, v)
        x = base / "costos.xlsx"
        datos = P.a_xlsx(libro())
        with zipfile.ZipFile(x, "w") as z, zipfile.ZipFile(__import__("io").BytesIO(datos)) as o:
            for i in o.namelist():
                z.writestr(i, o.read(i))
            z.writestr("xl/lo-que-low-no-maneja.xml", "<a/>")

        ok(b.planilla_abrir(str(x)).get("error"), "una ruta que no se eligió no se abre")
        v.respuesta = None
        ok(b.planilla_abrir() == {"cancel": True}, "cancelar Abrir")
        v.respuesta = (str(x),)
        r = b.planilla_abrir()
        ok("datos" not in r and r["huella"] == r["base"] == P.huella(x.read_bytes()) and r["libro"]["hojas"][0]["celdas"][0]["v"] == "hola", "abre y no manda los bytes")
        ok(b.open_dialog("documento").get("planilla", {}).get("name") == "costos.xlsx", "Archivo → Abrir documento también")

        n, L, o = len(v.llamadas), r["libro"], {"base": r["base"], "huella": r["huella"]}
        L["hojas"][0]["celdas"][0] = {"r": 0, "c": 0, "v": "chau"}
        g = b.planilla_guardar(str(x), L, "costos.xlsx", "xlsx", o)
        ok(len(v.llamadas) == n and g.get("huella") == P.huella(x.read_bytes()), "Ctrl+S no pregunta: " + repr(g)[:200])
        ok(P.leer(x)["libro"]["hojas"][0]["celdas"][0]["v"] == "chau" and "xl/lo-que-low-no-maneja.xml" in zipfile.ZipFile(x).namelist(), "escribe la celda y conserva el resto")

        antes = x.read_bytes()
        ok(b.planilla_guardar(str(x), L, "costos.xlsx", "xlsx", o) == {"cambiado": True} and x.read_bytes() == antes, "avisa si cambió en el disco")
        g = b.planilla_guardar(str(x), L, "costos.xlsx", "xlsx", {**o, "encima": True})
        ok(g.get("path"), "y guarda encima si se le dice")

        v.respuesta = None
        ajena = base / "ajena.xlsx"
        ok(b.planilla_guardar(str(ajena), L, "ajena.xlsx", "xlsx", o).get("cancel") and not ajena.exists(), "una ruta que inventa la ventana no se escribe")
        ok(b.planilla_guardar(str(x), {"filas": []}, "costos.csv", "csv", o).get("cancel") and v.llamadas[-1] == "costos.csv", "otro formato pide dónde")
        v.respuesta = (str(base / "costos"),)
        g = b.planilla_guardar("", {"filas": [["a", "1,5"], ["ñ;"]], "separador": ";"}, "costos.csv", "csv", {})
        ok(g.get("name") == "costos.csv" and (base / "costos.csv").read_bytes() == "\ufeffa;1,5\r\n\"ñ;\"\r\n".encode(), "guarda .csv")
        ok(b.planilla_guardar("", L, "x", "exe", {}).get("error"), "no se escribe con otra extensión")
        ok("macros" in b.planilla_guardar("", libro(), "x", "xlsm", {}).get("error", ""), "un .xlsm necesita su original")

        c = api(base, v)
        v.respuesta = (str(base / "otra vez.xlsx"),)
        g = c.planilla_guardar("", L, "otra vez.xlsx", "xlsx", o)
        ok(g.get("path") and "xl/lo-que-low-no-maneja.xml" in zipfile.ZipFile(g["path"]).namelist(), "tras cerrar LOW, el original sale de la copia")
        shutil.rmtree(base / "cfg")
        d = api(base, v)
        ok(d.planilla_guardar("", L, "x.xlsx", "xlsx", o) == {"sin_base": True}, "sin la copia avisa")
        v.respuesta = (str(base / "nuevo.xlsx"),)
        g = d.planilla_guardar("", L, "x.xlsx", "xlsx", {"sin_original": True})
        ok(g.get("path") and P.leer(g["path"])["libro"]["hojas"][0]["celdas"][2]["f"] == "A2*2", "y se puede guardar uno nuevo: " + repr(g)[:200])
        for i in range(15):
            d._planilla_recordar("%040x" % i, b"x")
        ok(len(list((base / "cfg" / "planillas_originales").iterdir())) == d._PLANILLAS_COPIAS, "las copias no se acumulan")
        ok(d._planilla_base("../../x") is None and d._planilla_base("%040x" % 14) == b"x", "la huella no sirve para leer otra cosa")
    finally:
        shutil.rmtree(base, ignore_errors=True)
    if fallas:
        raise SystemExit("REGRESIÓN en el editor de planillas (backend): " + "; ".join(fallas))
    print("OK editor_planilla_backend")


if __name__ == "__main__":
    main()
