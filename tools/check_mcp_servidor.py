"""El servidor MCP de LOW (mcp_servidor.py), probado como lo usa un cliente.

Levanta el servidor con un ejecutor falso (la interfaz no hace falta: lo que se
prueba acá es el protocolo y la seguridad) y le habla por HTTP, y también por
el puente stdio. Lo que tiene que valer:
  · initialize / tools/list / tools/call / ping, con JSON-RPC 2.0;
  · sin la clave → 401; con un Origin de otra página → 403 (una web abierta en
    el navegador no puede manejar LOW); escucha SÓLO en 127.0.0.1;
  · una herramienta desconocida no llega al ejecutor;
  · un error del ejecutor vuelve como resultado con isError, no tira el servidor;
  · lo que devuelve la interfaz se filtra (sólo texto e imágenes PNG/JPEG);
  · el puente stdio reenvía y, si LOW no está abierto, contesta un error claro.
"""
import io
import json
import os
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import mcp_servidor as M  # noqa: E402

fallas = []


def chequear(cond, que):
    if not cond:
        fallas.append(que)
        print("FALLA:", que)


llamadas = []


def ejecutor(nombre, args):
    llamadas.append((nombre, args))
    if nombre == "deshacer":
        raise RuntimeError("se rompió adrede")
    if nombre == "ver_cuadro":
        return {"content": [{"type": "image", "data": "iVBORw0KGgo=", "mimeType": "image/png"},
                            {"type": "image", "data": "x", "mimeType": "text/html"},
                            {"type": "resource", "uri": "file:///etc/passwd"}]}
    if nombre == "dibujar" and args.get("svg") == "mal":
        return {"error": "no se pudo leer"}
    return {"content": [{"type": "text", "text": "ok " + nombre}]}


CLAVE = M.nueva_clave()
srv = M.ServidorMCP(ejecutor, CLAVE, puerto=0, version="9.9.9").arrancar()


def post(cuerpo, clave=CLAVE, origen=None, crudo=None):
    datos = crudo if crudo is not None else json.dumps(cuerpo).encode()
    h = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
    if clave:
        h["Authorization"] = "Bearer " + clave
    if origen:
        h["Origin"] = origen
    req = urllib.request.Request(srv.url, data=datos, headers=h, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            b = r.read()
            return r.status, (json.loads(b) if b else None), dict(r.headers)
    except urllib.error.HTTPError as e:
        b = e.read()
        return e.code, (json.loads(b) if b else None), dict(e.headers)


try:
    chequear(srv._http.server_address[0] == "127.0.0.1", "escucha sólo en 127.0.0.1")

    st, r, h = post({"jsonrpc": "2.0", "id": 1, "method": "initialize",
                     "params": {"protocolVersion": "2025-06-18", "capabilities": {},
                                "clientInfo": {"name": "prueba", "version": "1"}}})
    chequear(st == 200 and r["result"]["protocolVersion"] == "2025-06-18", "initialize negocia la versión")
    chequear(r["result"]["serverInfo"]["version"] == "9.9.9", "initialize dice la versión de LOW")
    chequear("tools" in r["result"]["capabilities"], "initialize ofrece herramientas")
    chequear(bool(h.get("Mcp-Session-Id")), "initialize da un Mcp-Session-Id")
    st, r, _ = post({"jsonrpc": "2.0", "id": 2, "method": "initialize", "params": {"protocolVersion": "1999-01-01"}})
    chequear(r["result"]["protocolVersion"] in M.VERSIONES, "una versión desconocida se contesta con una que LOW sabe")

    st, r, _ = post({"jsonrpc": "2.0", "method": "notifications/initialized"})
    chequear(st == 202 and r is None, "una notificación se acepta con 202 y sin cuerpo")

    st, r, _ = post({"jsonrpc": "2.0", "id": 3, "method": "tools/list"})
    nombres = [t["name"] for t in r["result"]["tools"]]
    chequear(nombres == [t["name"] for t in M.HERRAMIENTAS] and "dibujar" in nombres, "tools/list lista las herramientas")
    for t in r["result"]["tools"]:
        chequear(t["inputSchema"].get("type") == "object", "el esquema de %s es un objeto" % t["name"])
    prohibidas = {"exec_cmd", "write_file", "read_file", "ssh_exec", "git", "run_code", "web_fetch"}
    chequear(not prohibidas & set(nombres), "el agente externo no recibe herramientas de archivos ni comandos")

    st, r, _ = post({"jsonrpc": "2.0", "id": 4, "method": "tools/call",
                     "params": {"name": "nueva_capa", "arguments": {"nombre": "Fondo"}}})
    chequear(r["result"] == {"content": [{"type": "text", "text": "ok nueva_capa"}], "isError": False}, "tools/call ejecuta")
    chequear(llamadas[-1] == ("nueva_capa", {"nombre": "Fondo"}), "los argumentos llegan tal cual al ejecutor")

    n = len(llamadas)
    st, r, _ = post({"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "exec_cmd", "arguments": {"cmd": "dir"}}})
    chequear("error" in r and len(llamadas) == n, "una herramienta desconocida no llega al ejecutor")

    st, r, _ = post({"jsonrpc": "2.0", "id": 6, "method": "tools/call", "params": {"name": "deshacer", "arguments": {}}})
    chequear(r["result"]["isError"] is True and "adrede" in r["result"]["content"][0]["text"], "un error del ejecutor vuelve con isError")
    st, r, _ = post({"jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": {"name": "dibujar", "arguments": {"svg": "mal"}}})
    chequear(r["result"]["isError"] is True and r["result"]["content"][0]["text"] == "no se pudo leer", "un error de la interfaz vuelve con isError")

    st, r, _ = post({"jsonrpc": "2.0", "id": 8, "method": "tools/call", "params": {"name": "ver_cuadro", "arguments": {}}})
    chequear(r["result"]["content"] == [{"type": "image", "data": "iVBORw0KGgo=", "mimeType": "image/png"}],
             "sólo pasan imágenes PNG/JPEG y texto: %s" % r["result"]["content"])

    st, r, _ = post({"jsonrpc": "2.0", "id": 9, "method": "ping"})
    chequear(r["result"] == {}, "ping")
    st, r, _ = post({"jsonrpc": "2.0", "id": 10, "method": "resources/list"})
    chequear(r["error"]["code"] == -32601, "un método no soportado da -32601")
    st, r, _ = post([{"jsonrpc": "2.0", "id": 11, "method": "ping"}, {"jsonrpc": "2.0", "method": "notifications/x"}])
    chequear(st == 200 and isinstance(r, list) and len(r) == 1, "un lote contesta sólo lo que tiene id")

    n = len(llamadas)
    llamar = {"jsonrpc": "2.0", "id": 12, "method": "tools/call", "params": {"name": "nueva_capa", "arguments": {}}}
    st, r, h = post(llamar, clave=None)
    chequear(st == 401 and "WWW-Authenticate" in h, "sin clave: 401")
    st, r, _ = post(llamar, clave="otra")
    chequear(st == 401, "con otra clave: 401")
    st, r, _ = post(llamar, origen="https://pagina-cualquiera.example")
    chequear(st == 403, "con Origin de otra página: 403")
    st, r, _ = post(llamar, origen="http://localhost.example.com")
    chequear(st == 403, "un Origin que sólo EMPIEZA como localhost: 403")
    chequear(len(llamadas) == n, "ningún pedido rechazado llegó al ejecutor")
    st, r, _ = post(llamar, origen="http://127.0.0.1:5173")
    chequear(st == 200, "con Origin local y clave: pasa")

    st, r, _ = post(None, crudo=b"{no es json")
    chequear(st == 400 and r["error"]["code"] == -32700, "JSON roto: 400 / -32700")

    # ── el puente stdio, como lo lanza Claude Desktop ──
    entrada = io.StringIO("\n".join([
        json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26"}}),
        json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}),
        "",
        "{roto",
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "ir_a_cuadro", "arguments": {"cuadro": 5}}}),
    ]) + "\n")
    salida = io.StringIO()
    M.puente_stdio(lambda: {"url": srv.url, "clave": CLAVE}, entrada, salida)
    lineas = [json.loads(x) for x in salida.getvalue().splitlines()]
    chequear(len(lineas) == 3, "stdio: una línea por pedido con id, más el error del JSON roto (%d)" % len(lineas))
    chequear(lineas[0]["result"]["protocolVersion"] == "2025-03-26", "stdio: initialize pasa")
    chequear(lineas[1]["error"]["code"] == -32700, "stdio: JSON roto da -32700")
    chequear(lineas[2]["result"]["content"][0]["text"] == "ok ir_a_cuadro", "stdio: tools/call pasa")

    salida = io.StringIO()
    M.puente_stdio(lambda: None, io.StringIO(json.dumps({"jsonrpc": "2.0", "id": 7, "method": "tools/list"}) + "\n"), salida)
    r = json.loads(salida.getvalue())
    chequear(r["id"] == 7 and "activá" in r["error"]["message"], "stdio sin LOW activo: dice cómo activarlo")
    salida = io.StringIO()
    M.puente_stdio(lambda: {"url": "http://127.0.0.1:9/mcp", "clave": "x"},
                   io.StringIO(json.dumps({"jsonrpc": "2.0", "id": 8, "method": "tools/list"}) + "\n"), salida)
    r = json.loads(salida.getvalue())
    chequear(r["id"] == 8 and "LOW" in r["error"]["message"], "stdio con LOW cerrado: error claro, sin colgarse")
finally:
    srv.parar()

print("servidor MCP:", "OK" if not fallas else "%d falla(s)" % len(fallas))
sys.exit(1 if fallas else 0)
