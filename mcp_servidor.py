"""LOW como servidor MCP: que un agente de IA externo (Claude Code, Claude
Desktop, Cursor…) maneje el documento abierto en LOW.

Cómo está armado
  · Un servidor HTTP mínimo en 127.0.0.1 (nunca en la red) que habla MCP
    «Streamable HTTP» con respuestas JSON: POST /mcp con JSON-RPC 2.0.
  · Hace falta la clave (Authorization: Bearer …) que LOW genera al activarlo.
    Un pedido con Origin de otra página se rechaza: una web abierta en el
    navegador no puede manejar LOW por la espalda.
  · Las herramientas sólo tocan el DOCUMENTO (capas, dibujos, cuadros,
    storyboard, planilla). No hay archivos, ni comandos, ni red: el agente
    externo no hereda las herramientas del agente interno de LOW.
  · Este módulo no sabe dibujar: le pasa cada llamada a `ejecutor(nombre,
    args)`, que en LOW la manda a la interfaz abierta (ui/core/mcp-herramientas.js),
    donde cada acción es un paso de Ctrl+Z.

Para los clientes que sólo hablan por stdio (Claude Desktop), `LOW --mcp-stdio`
hace de puente: lee JSON-RPC por la entrada estándar y lo reenvía al servidor
de la instancia abierta (ver `puente_stdio`).
"""
import json
import secrets
import socket
import sys
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PUERTO_MCP = 47142
VERSIONES = ("2025-06-18", "2025-03-26", "2024-11-05")
NOMBRE = "low"
MAX_CUERPO = 8_000_000

INSTRUCCIONES = (
    "LOW es un estudio de animación 2D. Estas herramientas manejan el documento "
    "abierto en LOW, a la vista de la persona que lo usa: cada acción queda en su "
    "Deshacer (Ctrl+Z). Empezá por estado_documento para ver capas y cuadros, y usá "
    "ver_cuadro para mirar cómo quedó lo que dibujaste. Las coordenadas de dibujar "
    "son píxeles de la escena: (0,0) arriba a la izquierda; el ancho y el alto los "
    "da estado_documento. Los cuadros se cuentan desde 1."
)

_CAPA = {"type": "string", "description": "id o nombre de la capa (opcional: la capa actual)"}
_CUADRO = {"type": "integer", "minimum": 1, "description": "número de cuadro, desde 1 (opcional: el cuadro actual)"}

HERRAMIENTAS = [
    {"name": "estado_documento",
     "description": "Describe el documento abierto: tamaño de la escena, fps, cuadros, cuadro y capa actuales, "
                    "las capas (con sus cuadros expuestos y números de dibujo), el storyboard y la planilla de producción.",
     "inputSchema": {"type": "object", "properties": {}},
     "annotations": {"readOnlyHint": True}},
    {"name": "ver_cuadro",
     "description": "Devuelve una imagen PNG de un cuadro tal como sale en la exportación (todas las capas). "
                    "Usala para mirar el resultado después de dibujar.",
     "inputSchema": {"type": "object", "properties": {
         "cuadro": _CUADRO,
         "ancho": {"type": "integer", "minimum": 64, "maximum": 2048, "description": "ancho de la imagen en píxeles (768 si no se dice)"}}},
     "annotations": {"readOnlyHint": True}},
    {"name": "ir_a_cuadro",
     "description": "Mueve el cabezal de LOW a un cuadro (y, si se dice, elige la capa).",
     "inputSchema": {"type": "object", "properties": {"cuadro": _CUADRO, "capa": _CAPA}, "required": ["cuadro"]}},
    {"name": "nueva_capa",
     "description": "Agrega una capa de dibujo (con su nivel) y la deja elegida.",
     "inputSchema": {"type": "object", "properties": {
         "nombre": {"type": "string"},
         "tipo": {"type": "string", "enum": ["vector", "bitmap"], "description": "vector (por defecto) o bitmap"}},
         "required": ["nombre"]}},
    {"name": "dibujar",
     "description": "Dibuja en un cuadro de una capa con elementos SVG: path, rect, circle, ellipse, line, polyline, "
                    "polygon, text y g. Sólo se aceptan atributos de forma y estilo (d, x, y, cx, r, points, fill, stroke, "
                    "stroke-width, opacity, transform, font-size…); nada de scripts, enlaces ni imágenes. Si la celda está vacía, "
                    "crea el dibujo. plano='linea' es la tinta y 'color' el relleno de abajo, como en LOW.",
     "inputSchema": {"type": "object", "properties": {
         "svg": {"type": "string", "description": "uno o más elementos SVG, por ejemplo <circle cx=\"960\" cy=\"540\" r=\"80\" fill=\"none\" stroke=\"#000\" stroke-width=\"6\"/>"},
         "capa": _CAPA, "cuadro": _CUADRO,
         "plano": {"type": "string", "enum": ["linea", "color"], "description": "linea (por defecto) o color"},
         "reemplazar": {"type": "boolean", "description": "true: borra lo que había en ese plano del dibujo antes de dibujar"}},
         "required": ["svg"]}},
    {"name": "exponer",
     "description": "Escribe en la X-sheet: expone el dibujo número N de una capa en un tramo de cuadros "
                    "(para sostener un dibujo varios cuadros, o repetir uno). dibujo=0 deja las celdas vacías.",
     "inputSchema": {"type": "object", "properties": {
         "capa": _CAPA,
         "desde": {"type": "integer", "minimum": 1},
         "hasta": {"type": "integer", "minimum": 1, "description": "último cuadro, inclusive (opcional: sólo 'desde')"},
         "dibujo": {"type": "integer", "minimum": 0}},
         "required": ["desde", "dibujo"]}},
    {"name": "configurar_escena",
     "description": "Cambia el tamaño de la escena, los fps o el largo (el tramo de reproducción).",
     "inputSchema": {"type": "object", "properties": {
         "ancho": {"type": "integer", "minimum": 16, "maximum": 8192},
         "alto": {"type": "integer", "minimum": 16, "maximum": 8192},
         "fps": {"type": "integer", "minimum": 1, "maximum": 120},
         "cuadros": {"type": "integer", "minimum": 1, "maximum": 100000, "description": "largo de la escena en cuadros"}}}},
    {"name": "storyboard_agregar",
     "description": "Agrega paneles al final del storyboard del documento.",
     "inputSchema": {"type": "object", "properties": {"paneles": {"type": "array", "maxItems": 200, "items": {
         "type": "object", "properties": {
             "nombre": {"type": "string"}, "accion": {"type": "string"}, "dialogo": {"type": "string"},
             "notas": {"type": "string"}, "duracion": {"type": "integer", "minimum": 1, "description": "en cuadros"}}}}},
         "required": ["paneles"]}},
    {"name": "planilla",
     "description": "Lee la planilla de producción del documento, o cambia el estado de un paso "
                    "(pendiente, en-curso, hecho) y su nota. Si el documento no tiene planilla, 'leer' lo dice.",
     "inputSchema": {"type": "object", "properties": {
         "accion": {"type": "string", "enum": ["leer", "marcar"]},
         "paso": {"type": "string", "description": "id del paso (lo da 'leer')"},
         "estado": {"type": "string", "enum": ["pendiente", "en-curso", "hecho"]},
         "nota": {"type": "string"}},
         "required": ["accion"]}},
    {"name": "deshacer",
     "description": "Deshace (o rehace) los últimos pasos del historial de LOW, como Ctrl+Z / Ctrl+Y.",
     "inputSchema": {"type": "object", "properties": {
         "pasos": {"type": "integer", "minimum": 1, "maximum": 50},
         "rehacer": {"type": "boolean"}}}},
]
NOMBRES = {h["name"] for h in HERRAMIENTAS}


def nueva_clave() -> str:
    return secrets.token_urlsafe(32)


def _error(id_, codigo, mensaje):
    return {"jsonrpc": "2.0", "id": id_, "error": {"code": codigo, "message": mensaje}}


def _texto(t, error=False):
    return {"content": [{"type": "text", "text": t}], "isError": bool(error)}


def _resultado_valido(r):
    """Lo que vuelve de la interfaz, recortado a un resultado MCP limpio."""
    if not isinstance(r, dict):
        return _texto("LOW no devolvió un resultado", True)
    if r.get("error"):
        return _texto(str(r["error"])[:4000], True)
    contenido = []
    for c in r.get("content") or []:
        if not isinstance(c, dict):
            continue
        if c.get("type") == "text":
            contenido.append({"type": "text", "text": str(c.get("text", ""))[:200_000]})
        elif c.get("type") == "image" and c.get("mimeType") in ("image/png", "image/jpeg") and isinstance(c.get("data"), str):
            contenido.append({"type": "image", "data": c["data"], "mimeType": c["mimeType"]})
    if not contenido:
        contenido = [{"type": "text", "text": "hecho"}]
    return {"content": contenido, "isError": bool(r.get("isError"))}


def atender(mensaje, ejecutor, version_low=""):
    """Un mensaje JSON-RPC → la respuesta (o None si era una notificación)."""
    if not isinstance(mensaje, dict) or mensaje.get("jsonrpc") != "2.0" or not isinstance(mensaje.get("method"), str):
        return _error(mensaje.get("id") if isinstance(mensaje, dict) else None, -32600, "pedido JSON-RPC inválido")
    metodo, id_ = mensaje["method"], mensaje.get("id")
    params = mensaje.get("params") if isinstance(mensaje.get("params"), dict) else {}
    if id_ is None:                         # notificación (initialized, cancelled…): no se contesta
        return None
    if metodo == "initialize":
        pedida = params.get("protocolVersion")
        return {"jsonrpc": "2.0", "id": id_, "result": {
            "protocolVersion": pedida if pedida in VERSIONES else VERSIONES[0],
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": NOMBRE, "title": "LOW — estudio de animación", "version": version_low},
            "instructions": INSTRUCCIONES}}
    if metodo == "ping":
        return {"jsonrpc": "2.0", "id": id_, "result": {}}
    if metodo == "tools/list":
        return {"jsonrpc": "2.0", "id": id_, "result": {"tools": HERRAMIENTAS}}
    if metodo == "tools/call":
        nombre, args = params.get("name"), params.get("arguments") or {}
        if nombre not in NOMBRES:
            return _error(id_, -32602, "herramienta desconocida: %s" % nombre)
        if not isinstance(args, dict):
            return _error(id_, -32602, "los argumentos tienen que ser un objeto")
        try:
            r = ejecutor(nombre, args)
        except Exception as e:  # noqa: BLE001 — un error de la herramienta es un resultado, no una caída
            return {"jsonrpc": "2.0", "id": id_, "result": _texto("LOW no pudo: %s" % e, True)}
        return {"jsonrpc": "2.0", "id": id_, "result": _resultado_valido(r)}
    return _error(id_, -32601, "método no soportado: %s" % metodo)


_ORIGENES_LOCALES = ("http://127.0.0.1", "http://localhost", "https://127.0.0.1", "https://localhost")


class _Manejador(BaseHTTPRequestHandler):
    servidor_mcp = None          # lo pone ServidorMCP
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):   # sin ruido en la consola
        pass

    def _responder(self, codigo, cuerpo=None, extra=None):
        datos = b"" if cuerpo is None else json.dumps(cuerpo, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        if cuerpo is not None:
            self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(datos)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if datos:
            self.wfile.write(datos)

    def _permitido(self):
        s = self.servidor_mcp
        origen = self.headers.get("Origin")
        if origen and not any(origen == o or origen.startswith(o + ":") for o in _ORIGENES_LOCALES):
            self._responder(403, _error(None, -32000, "origen no permitido"))
            return False
        auth = self.headers.get("Authorization") or ""
        if not (auth.startswith("Bearer ") and secrets.compare_digest(auth[7:].strip(), s.clave)):
            self._responder(401, _error(None, -32001, "falta la clave de LOW (Authorization: Bearer …)"),
                            {"WWW-Authenticate": "Bearer"})
            return False
        return True

    def do_GET(self):
        if self.path.split("?")[0] != "/mcp":
            return self._responder(404, _error(None, -32000, "no existe"))
        if not self._permitido():
            return
        self._responder(405, None, {"Allow": "POST"})     # sin stream de servidor: todo va en la respuesta

    def do_DELETE(self):
        if self._permitido():
            self._responder(405, None, {"Allow": "POST"})

    def do_POST(self):
        if self.path.split("?")[0] != "/mcp":
            return self._responder(404, _error(None, -32000, "no existe"))
        if not self._permitido():
            return
        try:
            largo = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            largo = -1
        if largo <= 0 or largo > MAX_CUERPO:
            return self._responder(400, _error(None, -32700, "cuerpo vacío o demasiado grande"))
        try:
            mensaje = json.loads(self.rfile.read(largo).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return self._responder(400, _error(None, -32700, "JSON inválido"))
        s = self.servidor_mcp
        if isinstance(mensaje, list):
            respuestas = [r for r in (atender(m, s.ejecutor, s.version) for m in mensaje) if r is not None]
            return self._responder(200, respuestas) if respuestas else self._responder(202)
        r = atender(mensaje, s.ejecutor, s.version)
        if r is None:
            return self._responder(202)
        extra = {}
        if isinstance(mensaje, dict) and mensaje.get("method") == "initialize":
            extra["Mcp-Session-Id"] = s.sesion
        self._responder(200, r, extra)


class ServidorMCP:
    """El servidor MCP local. `ejecutor(nombre, args) -> dict` hace el trabajo."""

    def __init__(self, ejecutor, clave, puerto=PUERTO_MCP, version=""):
        self.ejecutor, self.clave, self.version = ejecutor, clave, version
        self.sesion = secrets.token_hex(16)
        manejador = type("ManejadorLOW", (_Manejador,), {"servidor_mcp": self})
        try:
            self._http = ThreadingHTTPServer(("127.0.0.1", puerto), manejador)
        except OSError:
            self._http = ThreadingHTTPServer(("127.0.0.1", 0), manejador)   # ocupado: otro libre
        self._http.daemon_threads = True
        self.puerto = self._http.server_address[1]
        self._hilo = threading.Thread(target=self._http.serve_forever, daemon=True, name="low-mcp")

    @property
    def url(self):
        return "http://127.0.0.1:%d/mcp" % self.puerto

    def arrancar(self):
        self._hilo.start()
        return self

    def parar(self):
        try:
            self._http.shutdown()
            self._http.server_close()
        except Exception:  # noqa: BLE001
            pass


def puente_stdio(leer_config, entrada=None, salida=None):
    """Para clientes MCP que sólo hablan por stdio: cada línea JSON-RPC de la
    entrada se reenvía a la instancia de LOW abierta y la respuesta sale por la
    salida estándar. `leer_config()` → {"url", "clave"} o None."""
    entrada = entrada or sys.stdin
    salida = salida or sys.stdout

    def escribir(obj):
        # ASCII puro: la línea sale bien aunque la consola no sea UTF-8
        salida.write(json.dumps(obj, ensure_ascii=True) + "\n")
        salida.flush()

    for linea in entrada:
        linea = linea.strip()
        if not linea:
            continue
        try:
            mensaje = json.loads(linea)
        except ValueError:
            escribir(_error(None, -32700, "JSON inválido"))
            continue
        id_ = mensaje.get("id") if isinstance(mensaje, dict) else None
        cfg = leer_config()
        if not cfg:
            if id_ is not None:
                escribir(_error(id_, -32002, "LOW no está aceptando agentes: abrí LOW y activá "
                                              "Archivo → «Conectar agentes de IA (MCP)…»"))
            continue
        pedido = urllib.request.Request(cfg["url"], data=json.dumps(mensaje).encode("utf-8"), method="POST",
                                        headers={"Content-Type": "application/json",
                                                 "Accept": "application/json, text/event-stream",
                                                 "Authorization": "Bearer " + cfg["clave"]})
        try:
            with urllib.request.urlopen(pedido, timeout=180) as r:
                cuerpo = r.read()
        except urllib.error.HTTPError as e:
            cuerpo = e.read()
        except (urllib.error.URLError, socket.timeout, ConnectionError) as e:
            if id_ is not None:
                escribir(_error(id_, -32002, "no encuentro LOW abierto (%s). Abrí LOW y activá los agentes." % e))
            continue
        if cuerpo:
            try:
                escribir(json.loads(cuerpo.decode("utf-8")))
            except ValueError:
                if id_ is not None:
                    escribir(_error(id_, -32603, "LOW contestó algo que no es JSON"))
