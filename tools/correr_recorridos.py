"""Corre UN GRUPO de los recorridos de navegador, para repartirlos en paralelo.

POR QUE EXISTE. Los recorridos corrían uno atrás del otro en un solo job: unos
45 minutos, y el primero que fallaba cortaba la tanda. Un segundo error recién
aparecía después de arreglar el primero y esperar otra vuelta entera (pasó de
verdad en el PR 18, ene-2027).

Ahora build.yml levanta varios jobs iguales y cada uno corre una parte:
  · la LISTA sigue escrita en build.yml, una línea por recorrido: para agregar
    uno se agrega su línea, como siempre, y el reparto sale solo;
  · el grupo K de N lleva las líneas K, K+N, K+2N…: todas caen en un grupo y
    ninguna en dos;
  · si uno falla, los demás del grupo corren igual y al final se dice cuáles
    fallaron. NO se reintenta: una prueba que falla a veces tiene que verse;
  · cada uno arranca con el navegador sin nada guardado (limpiar_navegador.js):
    el resultado no depende de cuál corrió antes.

Uso:  python tools/correr_recorridos.py LISTA GRUPO DE_CUANTOS [--sin-navegador]
"""
import json
import os
import shlex
import subprocess
import sys
import time
import urllib.request

CDP = "http://127.0.0.1:9223"
TOPE = int(os.environ.get("LOW_RECORRIDO_TOPE", "600"))  # segundos por recorrido


def leer_lista(ruta):
    with open(ruta, encoding="utf-8") as f:
        lineas = [l.strip() for l in f]
    lista = [l for l in lineas if l and not l.startswith("#")]
    repetidas = sorted({l for l in lista if lista.count(l) > 1})
    if repetidas:
        raise SystemExit("::error::recorridos repetidos en la lista: " + ", ".join(repetidas))
    return lista


def grupo(lista, k, n):
    if not 1 <= k <= n:
        raise SystemExit("el grupo va de 1 a %d, no %d" % (n, k))
    return lista[k - 1::n]


def cdp(camino, metodo="GET"):
    pedido = urllib.request.Request(CDP + camino, method=metodo)
    with urllib.request.urlopen(pedido, timeout=10) as r:
        return r.read()


def navegador_vivo():
    for _ in range(3):
        try:
            cdp("/json/version")
            return True
        except OSError:
            time.sleep(1)
    return False


def cerrar_pestanias():
    """Un recorrido que falla deja su pestaña abierta: que no ensucie al siguiente."""
    try:
        viejas = [t["id"] for t in json.loads(cdp("/json/list")) if t.get("type") == "page"]
        cdp("/json/new?about:blank", "PUT")  # sin ninguna pestaña, Chrome se cierra
        for t in viejas:
            cdp("/json/close/" + t)
    except (OSError, ValueError) as e:
        print("no se pudieron cerrar las pestañas: %s" % e, flush=True)


def correr(orden):
    """None si pasó; si no, por qué falló."""
    try:
        codigo = subprocess.run(shlex.split(orden), timeout=TOPE).returncode
    except subprocess.TimeoutExpired:
        return "pasó los %d s" % TOPE
    except (OSError, ValueError) as e:
        # Si no se pudo interpretar o iniciar esta orden, seguir con el grupo.
        return "no se pudo ejecutar: %s" % e
    return None if codigo == 0 else "salió con %d" % codigo


def main():
    args = [a for a in sys.argv[1:] if a != "--sin-navegador"]
    con_navegador = "--sin-navegador" not in sys.argv
    if len(args) != 3:
        raise SystemExit(__doc__)
    lista = leer_lista(args[0])
    k, n = int(args[1]), int(args[2])
    mios = grupo(lista, k, n)
    if not mios:
        raise SystemExit("::error::el grupo %d de %d quedó vacío: la lista no llegó" % (k, n))
    print("Grupo %d de %d: %d de los %d recorridos" % (k, n, len(mios), len(lista)), flush=True)

    fallas, tiempos = [], []
    for i, orden in enumerate(mios):
        if con_navegador and not navegador_vivo():
            fallas += [(o, "sin correr: Chromium se cayó") for o in mios[i:]]
            break
        print("\n>> [%d/%d] %s" % (i + 1, len(mios), orden), flush=True)
        desde = time.time()
        motivo = None
        if con_navegador and (sucio := correr("node tools/limpiar_navegador.js")):
            motivo = "no se pudo limpiar el navegador: " + sucio
        motivo = motivo or correr(orden)
        tiempos.append((time.time() - desde, orden))
        print("<< %s en %.1f s" % ("FALLÓ (%s)" % motivo if motivo else "bien", tiempos[-1][0]), flush=True)
        if motivo:
            fallas.append((orden, motivo))
            if con_navegador:
                cerrar_pestanias()

    print("\n== Los más lentos del grupo", flush=True)
    for s, orden in sorted(tiempos, reverse=True)[:5]:
        print("%7.1f s  %s" % (s, orden))
    print("== %d bien, %d mal, %.0f s en total" % (
        len(mios) - len(fallas), len(fallas), sum(s for s, _ in tiempos)))
    for orden, motivo in fallas:
        print("::error::%s — %s" % (orden, motivo))
    sys.stdout.flush()
    return 1 if fallas else 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
