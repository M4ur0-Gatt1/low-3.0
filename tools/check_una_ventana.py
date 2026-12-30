"""Una sola ventana de LOW para los archivos que manda Windows (una_ventana.py).

  · El primer LOW toma el puerto; uno segundo no puede (y lo sabe).
  · Un LOW que llega con archivos se los pasa al abierto y éste los recibe.
  · Cuatro que llegan A LA VEZ (las 4 hojas de un plano) entregan los 4.
  · Sólo pasan rutas que existen y que LOW abre: lo demás se descarta.
  · Si en el puerto contesta otra cosa que LOW, o nadie, se abre ventana propia.
  · La Api entrega cada archivo recibido UNA vez.
"""
import os
import socket
import sys
import tempfile
import threading
import time

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, RAIZ)
os.environ["APPDATA"] = os.environ["XDG_CONFIG_HOME"] = tempfile.mkdtemp()
sys.argv = [sys.argv[0]]

import una_ventana as U  # noqa: E402

fallas = []


def chequear(cond, que):
    if not cond:
        fallas.append(que)
        print("FALLA:", que)


def puerto_libre():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


d = tempfile.mkdtemp()
hojas = []
for k in range(1, 5):
    p = os.path.join(d, "EVA PERON - 4to piso - hoja %d de 4.pdf" % k)
    open(p, "wb").write(b"%PDF-1.4\n")
    hojas.append(p)
otro = os.path.join(d, "notas.txt"); open(otro, "w").write("x")
escena = os.path.join(d, "plano.low"); open(escena, "w").write("{}")

chequear(U.archivos_de_argv(["LOW.exe", "--debug", hojas[0], otro, os.path.join(d, "no-existe.pdf"), escena]) == [hojas[0], escena],
         "argv: sólo los archivos que existen y que LOW abre, en orden")

puerto = puerto_libre()
llegaron, lock = [], threading.Lock()
def recibir(rutas):
    with lock:
        llegaron.extend(rutas)

srv = U.escuchar(recibir, puerto)
chequear(srv is not None, "el primer LOW toma el puerto")
chequear(U.escuchar(recibir, puerto) is None, "un segundo LOW no puede tomarlo")

chequear(U.pasar_a_la_abierta([hojas[0]], puerto), "pasar un archivo al LOW abierto")
hilos = [threading.Thread(target=lambda h=h: chequear(U.pasar_a_la_abierta([h], puerto), "pasar " + h)) for h in hojas[1:]]
for h in hilos: h.start()
for h in hilos: h.join(10)
time.sleep(0.2)
chequear(sorted(llegaron) == sorted(hojas), "llegan las 4 hojas, también a la vez: %r" % llegaron)

llegaron.clear()
U.pasar_a_la_abierta([otro, os.path.join(d, "no-existe.pdf"), escena], puerto)
time.sleep(0.2)
chequear(llegaron == [escena], "sólo pasan rutas válidas: %r" % llegaron)
U.dejar_de_escuchar(srv)
time.sleep(0.3)
chequear(not U.pasar_a_la_abierta([hojas[0]], puerto), "sin nadie escuchando: abre su propia ventana")

# otro programa en un puerto: contesta cualquier cosa (otro puerto: en Linux
# el de recién queda en TIME_WAIT por las conexiones que atendió)
puerto = puerto_libre()
ajeno = socket.socket(); ajeno.bind(("127.0.0.1", puerto)); ajeno.listen(1)
def responder():
    c, _ = ajeno.accept()
    with c:
        c.recv(4096); c.sendall(b"HTTP/1.1 200 OK\r\n\r\nhola\n")
threading.Thread(target=responder, daemon=True).start()
chequear(not U.pasar_a_la_abierta([hojas[0]], puerto), "si contesta otra cosa que LOW, abre su propia ventana")
ajeno.close()

# la Api: entrega cada archivo una vez, y avisa a la interfaz cuando ya está lista
import main  # noqa: E402
a = main.Api()
avisos = []
a._avisar_pendientes = lambda: avisos.append(1)
a._recibir_archivos([hojas[1]])
chequear(not avisos, "con la interfaz arrancando, no se la molesta: se encola")
a.get_state()
a._recibir_archivos([hojas[2], hojas[3]]); time.sleep(0.3)
chequear(avisos == [1], "con la interfaz lista, se le avisa")
chequear(a.archivos_pendientes() == hojas[1:], "la interfaz recibe los encolados, en orden")
chequear(a.archivos_pendientes() == [], "y una sola vez")

# al avisar, primero la ventana al frente y después la interfaz (que espera si
# hay un diálogo abierto); y nunca restore() en Windows: achica la maximizada
class Ventana:
    class native:
        class Handle:
            ToInt64 = staticmethod(lambda: 1234)
    restore = staticmethod(lambda: orden.append("restore"))
    evaluate_js = staticmethod(lambda js: orden.append("interfaz"))
orden = []
real, U.traer_al_frente = U.traer_al_frente, lambda h: orden.append("frente %d" % h)
b = main.Api(); b._window = Ventana
b._avisar_pendientes()
chequear(orden == (["frente 1234"] if sys.platform == "win32" else ["restore"]) + ["interfaz"], "al frente y después avisar: %r" % orden)
def sin_foco(h): raise OSError("no")
orden.clear(); U.traer_al_frente = sin_foco
b._avisar_pendientes()
chequear(orden[-1] == "interfaz", "si no puede ponerse al frente, el archivo se abre igual")
U.traer_al_frente = real
chequear(real(0) is False, "sin ventana no hace nada")

# con 47141 tomado, cada LOW extra pide un puerto libre de verdad (no 42001 compartido)
p1, p2 = main._puerto_al_azar(), main._puerto_al_azar()
chequear(p1 != 42001 and main._puerto_libre(p1), "el puerto de reserva está libre: %d" % p1)

print("Una ventana:", "OK" if not fallas else "%d falla(s)" % len(fallas))
sys.exit(1 if fallas else 0)
