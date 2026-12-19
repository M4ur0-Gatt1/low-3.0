"""Imprimir recuerda lo de la última vez (Api.pdf_imprimir / impresoras).

Pedido del 15-dic-2026: «no guarda la configuración, tengo que reconfigurar
todas las veces».

  · Lo elegido en el panel queda en la configuración de LOW y vuelve en
    impresoras()["guardada"], también después de cerrar y reabrir LOW.
  · Las páginas («ésta», un rango) son de ESE trabajo: no se recuerdan.
  · Lo que llega se valida: nada raro llega a la impresora ni a la config.
  · Sin opciones sigue el diálogo de Windows, y no toca lo guardado.
  · Preferencias de la impresora sólo para una impresora que existe.
"""
import os
import sys
import tempfile

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, RAIZ)
os.environ["APPDATA"] = os.environ["XDG_CONFIG_HOME"] = tempfile.mkdtemp()
sys.argv = [sys.argv[0]]

import main  # noqa: E402

fallas = []


def chequear(cond, que):
    if not cond:
        fallas.append(que)
        print("FALLA:", que)


a = main.Api()
chequear(a.impresoras()["guardada"] == {}, "de fábrica no hay nada guardado")

o = {"impresora": "RICOH MP C2004ex PCL 6", "papel": "A3", "orientacion": "horizontal", "copias": 3,
     "color": "bn", "duplex": "largo", "paginas": "1-2,4", "ancho": 11.69, "alto": 16.54, "apaisada": True}
r = a.pdf_imprimir(o)
chequear(isinstance(r, dict) and "ok" in r, "pdf_imprimir contesta: %r" % r)
esperado = {"impresora": "RICOH MP C2004ex PCL 6", "papel": "A3", "orientacion": "horizontal", "copias": 3,
            "color": "bn", "duplex": "largo"}
chequear(a.impresoras()["guardada"] == esperado, "queda guardado: %r" % a.impresoras()["guardada"])
chequear("paginas" not in a.cfg.data["impresion"], "las páginas son de ese trabajo: no se guardan")

b = main.Api()   # cerrar y reabrir LOW
chequear(b.impresoras()["guardada"] == esperado, "sobrevive a reabrir LOW: %r" % b.impresoras()["guardada"])

n = a._imp_normalizar({"impresora": "X", "papel": "A0; rm -rf", "orientacion": "diagonal", "copias": -5, "color": "rojo",
                       "duplex": "triple", "paginas": "1-3; del", "ancho": "nada", "alto": 1e9})
chequear(n["papel"] == "auto" and n["orientacion"] == "auto" and n["copias"] == 1 and n["color"] == "color"
         and n["duplex"] == "no" and n["paginas"] == "" and n["ancho"] == 8.27, "lo raro se descarta: %r" % n)
chequear(a._imp_normalizar({"copias": 5000})["copias"] == 999, "copias con tope")
chequear(a._imp_normalizar({"paginas": "1-3,5,7-9"})["paginas"] == "1-3,5,7-9", "un rango bien escrito pasa")

a.pdf_imprimir(None)   # el diálogo de Windows: no toca lo guardado
chequear(a.impresoras()["guardada"] == esperado, "el diálogo de Windows no pisa lo guardado")

chequear(a.impresora_preferencias("Impresora que no existe & calc.exe") == {"ok": False},
         "preferencias sólo para una impresora instalada")
lista = a.impresoras()["lista"]
chequear(isinstance(lista, list) and all(isinstance(x, str) for x in lista), "la lista de impresoras es de nombres")

# Guardar como PDF (19-dic-2026): un destino más, que también se recuerda
n = a._imp_normalizar({"impresora": main.Api.IMP_PDF, "nombre": 'C:\\x/../plano: "hoja" 2?'})
chequear(n["impresora"] == ":pdf" and not any(c in n["nombre"] for c in '\\/:*?"<>|'),
         "el nombre sugerido no trae separadores de carpeta: %r" % n["nombre"])
chequear(a._imp_normalizar({})["nombre"] == "documento", "sin nombre: «documento»")


class VentanaCancela:
    native = None

    def __init__(s):
        s.pedidos = []

    def create_file_dialog(s, *args, **kw):
        s.pedidos.append(kw.get("save_filename"))
        return None   # el usuario cancela


v = VentanaCancela()
a._window = v
r = a._imprimir_a_pdf(a._imp_normalizar({"impresora": ":pdf", "nombre": "EVA PERON - hoja 2 (impreso)"}))
chequear(r == {"ok": False, "cancel": True}, "cancelar el diálogo de guardar no escribe nada: %r" % r)
chequear(v.pedidos == ["EVA PERON - hoja 2 (impreso).pdf"], "propone el nombre con .pdf: %r" % v.pedidos)
a._window = None
a.pdf_imprimir({"impresora": ":pdf", "papel": "A4"})
chequear(b.__class__().impresoras()["guardada"].get("impresora") == ":pdf", "«Guardar como PDF» queda recordado")

print("Imprimir recordado:", "OK" if not fallas else "%d falla(s)" % len(fallas))
sys.exit(1 if fallas else 0)
