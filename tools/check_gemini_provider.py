"""El proveedor Gemini al día (dic-2026), probado contra un servidor falso.

  · De fábrica es gemini-4-neon; la lista arranca por los Gemini 4.
  · /models: sin el prefijo «models/» y sin lo que no es chat (voz, imágenes,
    música, embeddings…).
  · Gemini 3/4 piensan siempre: el pedido sale con max_tokens ≥ 32768 (si no,
    el razonamiento se come la respuesta) y con más paciencia que 40 s.
  · reasoning_effort de la config viaja en el cuerpo; «xhigh» sólo en neon e
    hydrogen; un valor raro no se manda.
  · Un Gemini viejo no cambia nada (max_tokens tal cual).
  · Costo de neon con su precio; config guardada con gemini-2.5-flash → neon.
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

from providers import get_provider  # noqa: E402
from providers.transport import calc_cost  # noqa: E402

fallas = []
pedidos = []


def chequear(cond, que):
    if not cond:
        fallas.append(que)
        print("FALLA:", que)


class Falso(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, obj):
        d = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(d)))
        self.end_headers()
        self.wfile.write(d)

    def do_GET(self):
        ids = ["models/gemini-3.5-flash-lite", "models/gemini-4-neon", "models/gemini-4-live", "models/gemini-3.8-flash-tts",
               "models/gemini-embedding-2", "models/gemini-nano-banana-3", "models/lyria-3.5", "models/gemini-4-carbon",
               "models/gemini-4-hydrogen", "models/gemini-3.8-flash", "models/gemini-transcribe-1", "models/gemini-2.5-flash-lite"]
        self._json({"object": "list", "data": [{"id": i, "object": "model"} for i in ids]})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        pedidos.append(body)
        if body.get("stream"):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for trozo in ({"choices": [{"delta": {"content": "hola "}}]}, {"choices": [{"delta": {"content": "mundo"}, "finish_reason": "stop"}]},
                          {"choices": [], "usage": {"prompt_tokens": 1000, "completion_tokens": 2000}}):
                self.wfile.write(("data: " + json.dumps(trozo) + "\n\n").encode())
            self.wfile.write(b"data: [DONE]\n\n")
            return
        self._json({"id": "x", "model": body["model"], "choices": [{"index": 0, "finish_reason": "stop",
                    "message": {"role": "assistant", "content": "listo"}}], "usage": {"prompt_tokens": 10, "completion_tokens": 20}})


srv = ThreadingHTTPServer(("127.0.0.1", 0), Falso)
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:%d/v1beta/openai/" % srv.server_address[1]

try:
    p = get_provider("gemini", api_key="k", base_url=URL)
    chequear(p.model == "gemini-4-neon", "de fábrica es gemini-4-neon (%s)" % p.model)
    chequear(p.MODELS[:3] == ["gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen"], "la lista fija arranca por los Gemini 4")

    lista = p.list_models()
    chequear(lista[:6] == ["gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash-lite"][:6]
             or lista[:5] == ["gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"],
             "los recomendados primero: %s" % lista)
    chequear(not any(m.startswith("models/") for m in lista), "sin el prefijo models/: %s" % lista)
    chequear(not any(x in m for m in lista for x in ("live", "tts", "embedding", "nano-banana", "lyria", "transcribe")),
             "sin modelos que no son de chat: %s" % lista)

    r = p.chat([{"role": "user", "content": "hola"}], max_tokens=4096)
    chequear(r.content == "listo", "chat responde")
    chequear(pedidos[-1]["max_tokens"] >= 32768, "neon: max_tokens alcanza para pensar y responder (%s)" % pedidos[-1]["max_tokens"])
    chequear("reasoning_effort" not in pedidos[-1], "sin config, no se fuerza el razonamiento")
    chequear(p.t.timeout[1] >= 180 and p.t.stream_timeout[1] >= 180, "neon espera más que 40 s: %s %s" % (p.t.timeout, p.t.stream_timeout))

    trozos = list(p.chat_stream([{"role": "user", "content": "hola"}], max_tokens=2048))
    texto = "".join(t["text"] for t in trozos if t["type"] == "content")
    chequear(texto == "hola mundo" and trozos[-1]["type"] == "done", "streaming: %r" % texto)
    chequear(pedidos[-1]["max_tokens"] >= 32768 and pedidos[-1]["stream"], "streaming también con max_tokens alto")
    costo = trozos[-1]["response"].cost
    chequear(abs(costo - (1000 * 3 + 2000 * 15) / 1e6) < 1e-9, "costo de neon con su precio: %s" % costo)

    p = get_provider("gemini", api_key="k", base_url=URL, model="gemini-4-hydrogen", reasoning_effort="xhigh")
    p.chat([{"role": "user", "content": "x"}])
    chequear(pedidos[-1].get("reasoning_effort") == "xhigh", "hydrogen acepta xhigh")
    p = get_provider("gemini", api_key="k", base_url=URL, model="gemini-4-carbon", reasoning_effort="xhigh")
    p.chat([{"role": "user", "content": "x"}])
    chequear("reasoning_effort" not in pedidos[-1], "carbon no tiene xhigh: no se manda")
    p = get_provider("gemini", api_key="k", base_url=URL, model="gemini-4-carbon", reasoning_effort="Medium")
    p.chat([{"role": "user", "content": "x"}])
    chequear(pedidos[-1].get("reasoning_effort") == "medium", "medium viaja")
    p = get_provider("gemini", api_key="k", base_url=URL, reasoning_effort="todo")
    p.chat([{"role": "user", "content": "x"}])
    chequear("reasoning_effort" not in pedidos[-1], "un valor raro no se manda")

    p = get_provider("gemini", api_key="k", base_url=URL, model="gemini-2.5-flash-lite")
    p.chat([{"role": "user", "content": "x"}], max_tokens=4096)
    chequear(pedidos[-1]["max_tokens"] == 4096 and p.t.stream_timeout == (15, 40), "un Gemini 2.5 queda como estaba")

    chequear(abs(calc_cost("gemini-4-carbon", 1_000_000, 0) - 4.0) < 1e-9, "precio de carbon")

    # una config guardada con un Gemini deprecado pasa a neon
    import config as C
    d = os.path.join(os.environ["APPDATA"], "LOW")
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "config.json"), "w", encoding="utf-8") as f:
        json.dump({"providers": {"gemini": {"api_key": "clave", "model": "gemini-2.5-flash"},
                                 "openai": {"api_key": "", "model": "gpt-4o"}}}, f)
    cfg = C.Config(C.data_dir() / "config.json")
    chequear(cfg.get_model("gemini") == "gemini-4-neon", "gemini-2.5-flash guardado pasa a neon (%s)" % cfg.get_model("gemini"))
    chequear(cfg.get_api_key("gemini") == "clave", "la clave se conserva")
    chequear(C.DEFAULT_CONFIG["providers"]["gemini"]["model"] == "gemini-4-neon", "config de fábrica con neon")
finally:
    srv.shutdown()

print("proveedor Gemini:", "OK" if not fallas else "%d falla(s)" % len(fallas))
sys.exit(1 if fallas else 0)
