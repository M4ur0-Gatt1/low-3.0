"""El timelapse, del lado del disco: guardar los cuadros y armar el video.

Con el ffmpeg de verdad y en una carpeta temporal:
- los cuadros quedan en orden y el último estado está siempre;
- cada duración, tamaño y proporción sale como se pidió, entero y sin estirar,
  aunque el lienzo haya cambiado de tamaño en el medio;
- «Guardar como» separa las grabaciones; mover el archivo, no;
- al llegar al tope se ralea parejo y la carpeta deja de crecer;
- un id armado a mano no sale de la carpeta; un error no pisa un video anterior.
"""
import base64
import os
import re
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import timelapse  # noqa: E402
import main  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
FF = main._ffmpeg_exe()
assert FF, "esta prueba necesita ffmpeg (imageio-ffmpeg está en requirements.txt)"
fallas = []


def ok(cond, msg):
    print(("OK   " if cond else "FALLA ") + msg)
    if not cond:
        fallas.append(msg)


def correr(*args):
    return subprocess.run([FF, *map(str, args)], capture_output=True, stdin=subprocess.DEVNULL)


def jpeg(color, medida="320x180"):
    return correr("-f", "lavfi", "-i", f"color={color}:s={medida}", "-frames:v", "1", "-q:v", "2",
                  "-f", "image2pipe", "-c:v", "mjpeg", "-").stdout


def datos_video(p):
    t = correr("-i", p, "-map", "0:v", "-f", "null", "-").stderr.decode("utf-8", "replace")
    w, h = re.search(r"Video: h264.*? (\d{2,5})x(\d{2,5})", t).groups()
    return int(w), int(h), int(re.findall(r"frame=\s*(\d+)", t)[-1]), "yuv420p" in t


def pixel(p, x, y, en):
    """El color RGB de un punto del video en ese cuadro."""
    return tuple(correr("-ss", "%.3f" % (en / 30), "-i", p, "-vf", f"crop=2:2:{x}:{y},scale=1:1", "-frames:v", "1",
                        "-f", "rawvideo", "-pix_fmt", "rgb24", "-").stdout[:3])


def cerca(a, b):
    return len(a) == 3 and all(abs(i - j) <= 14 for i, j in zip(a, b))


with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    t = timelapse.Timelapse(tmp / "tl")
    ID = "tl_0123456789abcdef"
    doc = tmp / "obra.low"
    doc.write_text("{}")
    rojo, azul, blanco, verde = jpeg("red"), jpeg("blue"), jpeg("white"), jpeg("lime", "180x320")
    ok(timelapse.medidas_jpeg(rojo) == (320, 180), "lee las medidas del JPEG")

    ok(t.abrir(ID, str(doc)) == {"id": ID, "n": 0, "bytes": 0}, "una grabación nueva empieza vacía")
    for c in [rojo] * 10 + [azul] * 10:
        r = t.agregar(ID, str(doc), c)
    ok(r == {"id": ID, "n": 20}, "guarda los cuadros: %s" % r)

    # ── el video ───────────────────────────────────────────────────────────
    out = tmp / "v.mp4"

    def pedir(caso):
        seg, lado, prop, medida = caso
        v = tmp / ("v%d.mp4" % hash(caso))
        t.exportar(ID, v, FF, seg, lado, prop)
        return caso, datos_video(v)
    casos = ((15, 720, "original", (720, 404)), (30, 1280, "16:9", (1280, 720)), (60, 720, "9:16", (404, 720)),
             (15, 1080, "1:1", (1080, 1080)), (15, 720, "4:5", (576, 720)), (15, 720, "4:3", (720, 540)))
    with ThreadPoolExecutor(3) as varios:    # a la vez: armar un video no traba al otro
        for (seg, lado, prop, medida), (w, h, n, yuv) in varios.map(pedir, casos):
            ok((w, h) == medida and n == seg * 30 and yuv, f"{seg} s {lado}px {prop}: {w}x{h}, {n} cuadros")
    r = t.exportar(ID, out, FF, 15, 1080, "1:1")
    ok(cerca(pixel(out, 540, 540, 3), (255, 0, 0)) and cerca(pixel(out, 540, 540, 440), (0, 0, 255)), "empieza con lo primero y termina con lo último")
    ok(cerca(pixel(out, 540, 20, 3), (0, 0, 0)), "lo que sobra de la proporción va en negro")
    r = t.exportar(ID, out, FF, None, 720, "original")
    ok(datos_video(out)[2] == 20 + 45 and r["segundos"] == 2.2, "«Todo»: un cuadro por cambio y el final sostenido")
    t.agregar(ID, str(doc), verde)           # el lienzo pasó a ser vertical
    t.exportar(ID, out, FF, 15, 720, "original")
    w, h, n, _ = datos_video(out)
    ok((w, h, n) == (404, 720, 450), f"si cambió el lienzo manda el final: {w}x{h}, {n} cuadros")
    ok(cerca(pixel(out, 200, 360, 3), (255, 0, 0)) and cerca(pixel(out, 200, 20, 3), (0, 0, 0)), "y lo de antes entra entero, sin estirarse")
    t.agregar(ID, str(doc), blanco)
    t.exportar(ID, out, FF, 15, 720, "original")
    ok(cerca(pixel(out, 300, 200, 440), (255, 255, 255)), "el blanco sale blanco")

    # ── errores ────────────────────────────────────────────────────────────
    antes = out.read_bytes()
    for args in ((ID, out, FF, 7), (ID, out, FF, 15, 999), (ID, out, FF, 15, 720, "3:1"), ("tl_ffffffffff", out, FF, 15),
                 (ID, out, sys.executable, 15)):
        try:
            t.exportar(*args)
            ok(False, "tenía que fallar: %s" % (args[3:],))
        except ValueError:
            pass
    ok(out.read_bytes() == antes and not list(tmp.glob("*.armando*")), "un error no pisa el video anterior ni deja restos")
    ok(not list((tmp / "tl" / ID).glob("video_*")), "no quedan carpetas de trabajo")
    for malo in ("../obra", "tl_../../x", "", None, "tl_ABC", "tl_0123456789/..", "tl_0123456789\n"):
        for f in (lambda: t.borrar(malo), lambda: t.abrir(malo), lambda: t.agregar(malo, None, rojo)):
            try:
                f()
                ok(False, "aceptó el id %r" % (malo,))
            except ValueError:
                pass
    for malo in (b"", b"hola", b"\xff\xd8basura"):
        try:
            t.agregar(ID, str(doc), malo)
            ok(False, "aceptó un cuadro roto")
        except ValueError:
            pass
    ok(doc.exists(), "los id armados a mano no tocan nada")

    # ── de quién es la grabación ───────────────────────────────────────────
    n0 = t.abrir(ID, str(doc))["n"]
    copia = tmp / "obra 2.low"
    copia.write_text("{}")
    r = t.agregar(ID, str(copia), rojo)
    otro = r["id"]
    ok(otro != ID and r["n"] == n0 + 1, "«Guardar como» se lleva una copia de la grabación")
    ok(t.abrir(ID, str(doc))["n"] == n0, "la del original no cambia")
    ok(t.abrir(ID, str(copia))["id"] == otro, "la copia que quedó con el id viejo encuentra la suya")
    movido = tmp / "movido.low"
    doc.rename(movido)
    ok(t.abrir(ID, str(movido)) ["id"] == ID, "mover el archivo no separa nada")
    t.borrar(otro)
    ok(t.abrir(ID, str(movido))["n"] == n0, "borrar una no toca a la otra")
    (tmp / "tl" / ID / "datos.json").write_text("{roto")
    ok(t.agregar(ID, str(movido), azul)["n"] == n0 + 1, "con los datos rotos sigue sin perder cuadros")

    # ── el tope ────────────────────────────────────────────────────────────
    timelapse.TOPE = 16
    LARGO = "tl_aaaaaaaaaaaa"
    grises = [jpeg("0x%02x%02x%02x" % (g, g, g), "64x36") for g in range(0, 250, 25)]
    for i in range(100):
        r = t.agregar(LARGO, str(movido), grises[i // 10])
    hay = sorted((tmp / "tl" / LARGO).glob("c_*.jpg"))
    ok(len(hay) == r["n"] <= 16, "no pasa del tope: %d" % len(hay))
    tonos = [grises.index(p.read_bytes()) for p in hay]
    ok(tonos == sorted(tonos) and len(set(tonos)) >= 9 and max(tonos.count(x) for x in tonos) <= 2, "raleado parejo: %s" % tonos)
    t.agregar(LARGO, str(movido), rojo)
    t.exportar(LARGO, out, FF, 15, 720, "original")
    ok(cerca(pixel(out, 360, 200, 440), (255, 0, 0)), "el último estado está aunque no le tocara guardarse")

    # ── la poda ────────────────────────────────────────────────────────────
    SUELTO, NUEVO = "tl_bbbbbbbbbbbb", "tl_cccccccccccc"
    for x in (SUELTO, NUEVO):
        t.agregar(x, None, rojo)
    viejo = time.time() - 40 * 86400
    for x in (SUELTO, ID):
        os.utime(tmp / "tl" / x, (viejo, viejo))
    t.podar()
    quedan = {p.name for p in (tmp / "tl").iterdir()}
    ok(SUELTO not in quedan and {NUEVO, ID} <= quedan, "sólo poda lo viejo que nunca tuvo documento")

    # ── el puente ──────────────────────────────────────────────────────────
    main.data_dir = lambda: tmp
    a = main.Api.__new__(main.Api)
    r = a.timelapse_cuadro("tl_dddddddddddd", str(movido), base64.b64encode(rojo).decode())
    ok(r == {"id": "tl_dddddddddddd", "n": 1} and (tmp / "timelapse" / "tl_dddddddddddd").is_dir(), "el puente guarda: %s" % r)
    ok("error" in a.timelapse_cuadro("../x", None, base64.b64encode(rojo).decode()) and "error" in a.timelapse_cuadro(ID, None, "%%%"), "y contesta los errores sin reventar")
    r = a.timelapse_exportar("tl_dddddddddddd", str(tmp / "p.mp4"), 15, 720, "original")
    ok(r.get("segundos") == 15.0, "exporta: %s" % r)
    ok(a.timelapse_borrar("tl_dddddddddddd") == {"ok": True}, "borra")

print("TIMELAPSE (disco): %s" % ("%d FALLAS" % len(fallas) if fallas else "todo OK"))
sys.exit(1 if fallas else 0)
