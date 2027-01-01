"""UNA SOLA VENTANA DE LOW PARA LOS ARCHIVOS QUE MANDA WINDOWS.

Al elegir las 4 hojas de un plano y «Abrir con → LOW», Windows arranca un
LOW POR ARCHIVO. Eran 4 ventanas, y las 3 de más arrancaban sin el perfil ni el
puerto de siempre: sin preferencias, sin rescate (low.log, 15-dic-2026).

Ahora el primer LOW escucha en 127.0.0.1:47143. Un LOW que arranca con un
archivo y encuentra a otro escuchando le pasa la ruta y se va sin abrir
ventana. El que escucha la encola y se la entrega a su interfaz, que la abre en
una pestaña del editor PDF (o como escena, si es un .low).

Sólo se aceptan rutas que existen y que LOW sabe abrir: el puerto es local,
pero no se le abre cualquier cosa a cualquiera que escriba en él.
"""
import json
import os
import socket
import sys
import threading

import imagen_archivo

PUERTO = 47143
EXTENSIONES = (".low", ".lowscene", ".pdf") + imagen_archivo.EXTENSIONES
_MARCA = "low-una-ventana-1"


def se_puede_abrir(ruta):
    return (isinstance(ruta, str) and ruta.lower().endswith(EXTENSIONES)
            and os.path.isfile(ruta))


def archivos_de_argv(argv):
    """Todos los archivos que LOW sabe abrir, en el orden en que vinieron."""
    return [os.path.abspath(a) for a in argv[1:]
            if not a.startswith("-") and se_puede_abrir(a)]


def escuchar(recibir, puerto=PUERTO):
    """Toma el puerto y atiende a los LOW que llegan después. Devuelve el
    socket, o None si ya hay otro escuchando (u otro programa usa el puerto).
    `recibir(rutas)` se llama desde un hilo aparte con las rutas válidas."""
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):   # Windows: que nadie más lo comparta
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    try:
        srv.bind(("127.0.0.1", puerto))
        srv.listen(16)
    except OSError:
        srv.close()
        return None

    def atender(c):
        with c:
            try:
                c.settimeout(5)
                linea = c.makefile("r", encoding="utf-8").readline(65536)
                d = json.loads(linea or "{}")
                if d.get("marca") != _MARCA:
                    return
                rutas = [r for r in d.get("abrir") or [] if se_puede_abrir(r)]
                # Primero se contesta: el LOW que llegó se va enseguida, pase
                # lo que pase después con esta ventana.
                c.sendall((json.dumps({"marca": _MARCA, "ok": True}) + "\n").encode("utf-8"))
                if rutas:
                    recibir(rutas)
            except (OSError, ValueError):
                pass

    def bucle():
        while True:
            try:
                c, _ = srv.accept()
            except OSError:
                return   # cerrado
            threading.Thread(target=atender, args=(c,), daemon=True).start()

    threading.Thread(target=bucle, name="low-una-ventana", daemon=True).start()
    return srv


def dejar_de_escuchar(srv):
    """Suelta el puerto. En Linux, close() solo no despierta al hilo que está
    en accept(): el puerto seguía tomado (lo vio la CI del 15-dic-2026)."""
    try:
        srv.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass   # Windows no deja hacer shutdown de un socket que sólo escucha
    srv.close()


def ceder_el_frente():
    """El LOW que llega (lo arrancó un doble clic) puede ponerse adelante; el
    que ya estaba abierto, no: Windows sólo lo deja si éste se lo cede."""
    if sys.platform != "win32":
        return
    try:
        import ctypes
        ctypes.windll.user32.AllowSetForegroundWindow(ctypes.c_uint32(0xFFFFFFFF))   # ASFW_ANY
    except (AttributeError, OSError):
        pass


def traer_al_frente(hwnd):
    """Pone la ventana adelante, desde cualquier hilo y sin cambiarle el tamaño.

    Antes se usaba restore() de pywebview: achicaba la ventana maximizada y no
    la traía adelante. El PDF se abría DETRÁS del Explorador y parecía que LOW
    no había hecho nada (Mauro, 30-dic-2026)."""
    if sys.platform != "win32" or not hwnd:
        return False
    import ctypes
    from ctypes import wintypes as W
    u = ctypes.WinDLL("user32")
    u.IsIconic.argtypes = u.SetForegroundWindow.argtypes = [W.HWND]
    u.ShowWindowAsync.argtypes = [W.HWND, ctypes.c_int]
    u.SetWindowPos.argtypes = [W.HWND, W.HWND] + [ctypes.c_int] * 4 + [W.UINT]
    u.GetForegroundWindow.restype = W.HWND
    if u.IsIconic(hwnd):
        u.ShowWindowAsync(hwnd, 9)   # SW_RESTORE: si estaba maximizada, vuelve maximizada
    u.SetForegroundWindow(hwnd)
    if u.GetForegroundWindow() == hwnd:
        return True
    # Windows no le dio el foco: que al menos se VEA. Se sube y se suelta (no
    # queda siempre encima). Asíncrono: no espera al hilo de la ventana.
    banderas = 0x0001 | 0x0002 | 0x0010 | 0x4000   # NOSIZE|NOMOVE|NOACTIVATE|ASYNCWINDOWPOS
    u.SetWindowPos(hwnd, W.HWND(-1), 0, 0, 0, 0, banderas)   # HWND_TOPMOST
    u.SetWindowPos(hwnd, W.HWND(-2), 0, 0, 0, 0, banderas)   # HWND_NOTOPMOST
    return False


def pasar_a_la_abierta(rutas, puerto=PUERTO):
    """¿Había un LOW abierto que se quedó con los archivos? Si contesta otra
    cosa que LOW, o nadie, devuelve False y este LOW abre su propia ventana."""
    try:
        with socket.create_connection(("127.0.0.1", puerto), timeout=2) as c:
            ceder_el_frente()
            c.sendall((json.dumps({"marca": _MARCA, "abrir": rutas}) + "\n").encode("utf-8"))
            c.settimeout(8)
            r = json.loads(c.makefile("r", encoding="utf-8").readline(4096) or "{}")
            return r.get("marca") == _MARCA and r.get("ok") is True
    except (OSError, ValueError):
        return False
