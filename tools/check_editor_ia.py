"""La IA del editor de código (Api.editor_ia), de punta a punta con Gemini 4
Neon contra un servidor falso con la forma de la API de Gemini.

  · editar: el pedido lleva el archivo con la selección marcada y la
    instrucción; vuelve SÓLO el código del bloque ``` (sin la cerca).
  · Sale por el proveedor y el modelo activos (gemini → gemini-4-neon), con
    max_tokens que alcanza para que Neon piense y responda.
  · explicar devuelve texto; arreglar devuelve el archivo entero y la «Causa:».
  · Errores claros: sin pedido, sin error para arreglar, modo raro, respuesta
    vacía, proveedor caído (sin excepción hacia la interfaz).
  · Un archivo enorme se recorta alrededor de la selección.
"""
import json
import os
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, RAIZ)
os.environ["APPDATA"] = os.environ["XDG_CONFIG_HOME"] = tempfile.mkdtemp()
sys.argv = [sys.argv[0]]

import main  # noqa: E402

fallas, pedidos = [], []
respuesta = {"texto": ""}


def chequear(cond, que):
    if not cond:
        fallas.append(que)
        print("FALLA:", que)


class Falso(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        pedidos.append(body)
        if respuesta["texto"] is None:
            self.send_response(400); self.end_headers(); self.wfile.write(b'{"error":{"message":"mal"}}'); return
        d = json.dumps({"id": "x", "model": body["model"], "choices": [{"index": 0, "finish_reason": "stop",
                        "message": {"role": "assistant", "content": respuesta["texto"]}}],
                        "usage": {"prompt_tokens": 1000, "completion_tokens": 500}}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(d))); self.end_headers(); self.wfile.write(d)


srv = ThreadingHTTPServer(("127.0.0.1", 0), Falso)
threading.Thread(target=srv.serve_forever, daemon=True).start()

try:
    a = main.Api()
    a.cfg.data["active_provider"] = "gemini"
    a.cfg.data["providers"]["gemini"].update({"api_key": "k", "base_url": "http://127.0.0.1:%d/v1beta/openai/" % srv.server_address[1]})
    chequear(a.cfg.get_active_provider() == "gemini" and a.cfg.get_model("gemini") == "gemini-4-neon", "activo: gemini con neon")

    archivo = "def suma(a, b):\n    total = a + b\n    return total\n"
    sel = "    total = a + b\n    return total"
    inicio = archivo.index(sel)
    respuesta["texto"] = "```python\n    return a + b\n```"
    r = a.editor_ia("editar", {"archivo": archivo, "seleccion": sel, "inicio": inicio, "instruccion": "simplificalo",
                               "lenguaje": "python", "ruta": "suma.py"})
    chequear(r.get("ok") and r.get("codigo") == "    return a + b", "editar devuelve sólo el código: %r" % r)
    chequear(r.get("modelo") == "gemini-4-neon" and r.get("proveedor") == "gemini", "sale por gemini-4-neon: %r" % r)
    chequear(abs(r.get("costo", 0) - (1000 * 3 + 500 * 15) / 1e6) < 1e-6, "costo con el precio de neon: %r" % r.get("costo"))
    p = pedidos[-1]
    chequear(p["model"] == "gemini-4-neon" and p["max_tokens"] >= 32768, "pedido a neon con lugar para pensar: %s %s" % (p["model"], p["max_tokens"]))
    usuario = p["messages"][-1]["content"]
    chequear("def suma(a, b):\n<<<SELECCION>>>    total = a + b\n    return total<<<FIN>>>\n" in usuario, "la selección va marcada en su lugar")
    chequear("Pedido: simplificalo" in usuario and "suma.py" in usuario, "el pedido y el archivo van")
    chequear(p["messages"][0]["role"] == "system" and "ÚNICAMENTE" in p["messages"][0]["content"], "el sistema pide sólo el código")

    respuesta["texto"] = "    return a + b"          # sin cerca: se toma tal cual
    r = a.editor_ia("editar", {"archivo": archivo, "seleccion": sel, "inicio": inicio, "instruccion": "x"})
    chequear(r.get("codigo") == "    return a + b", "sin cerca de código, el texto tal cual: %r" % r)

    respuesta["texto"] = "Suma a y b.\n- Devuelve el total."
    r = a.editor_ia("explicar", {"archivo": archivo, "seleccion": "", "lenguaje": "python"})
    chequear(r.get("texto") == "Suma a y b.\n- Devuelve el total." and "codigo" not in r, "explicar devuelve texto: %r" % r)

    respuesta["texto"] = "```python\nprint(1)\n```\nCausa: faltaba la t de print."
    r = a.editor_ia("arreglar", {"archivo": "prin(1)\n", "error": "NameError: name 'prin' is not defined", "lenguaje": "python"})
    chequear(r.get("codigo") == "print(1)" and r.get("texto") == "faltaba la t de print.", "arreglar: archivo y causa: %r" % r)
    chequear("NameError" in pedidos[-1]["messages"][-1]["content"], "el error de la ejecución viaja")

    n = len(pedidos)
    chequear("escribí" in a.editor_ia("editar", {"archivo": archivo, "instruccion": " "}).get("error", ""), "editar sin pedido: error")
    chequear("no hay un error" in a.editor_ia("arreglar", {"archivo": archivo}).get("error", ""), "arreglar sin error: error")
    chequear(a.editor_ia("borrar", {}).get("error") == "modo desconocido", "modo raro: error")
    chequear(len(pedidos) == n, "esos errores no gastan un pedido a la API")

    respuesta["texto"] = ""
    chequear("vacía" in a.editor_ia("editar", {"archivo": archivo, "instruccion": "x"}).get("error", ""), "respuesta vacía: error claro")
    respuesta["texto"] = None
    r = a.editor_ia("editar", {"archivo": archivo, "instruccion": "x"})
    chequear("no respondió" in r.get("error", "") or "error" in r, "proveedor caído: error, sin excepción: %r" % r)

    respuesta["texto"] = "```\nX\n```"
    grande = "a = 1\n" * 40000
    a.editor_ia("editar", {"archivo": grande + "SEL" + grande, "seleccion": "SEL", "inicio": len(grande), "instruccion": "x"})
    u = pedidos[-1]["messages"][-1]["content"]
    chequear(len(u) < 70000 and "<<<SELECCION>>>SEL<<<FIN>>>" in u and u.count("(recortado)") == 2, "un archivo enorme se recorta alrededor de la selección (%d)" % len(u))
finally:
    srv.shutdown()

print("IA del editor:", "OK" if not fallas else "%d falla(s)" % len(fallas))
sys.exit(1 if fallas else 0)
