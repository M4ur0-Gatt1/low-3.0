"""EL TIMELAPSE: el proceso del dibujo, cuadro por cuadro, y su video.

Pedido de Mauro (ene-2027): «grabar el proceso como en Clip Studio Paint».

La interfaz (ui/animation/timelapse.js) manda un JPEG cada vez que el dibujo
cambia. Acá se guardan, uno por archivo, en %APPDATA%/LOW/timelapse/<id>/:

- FUERA del .low, que si no pesaría cientos de megas. El documento lleva sólo el
  id. Contra: la grabación queda en esta computadora, no viaja con el archivo.
- CON TOPE: al llegar a TOPE cuadros se tira uno de cada dos y de ahí en más se
  guarda la mitad de seguido. El video sigue contando todo, parejo, y la carpeta
  no crece sin límite. El último estado se guarda siempre (`ultimo.jpg`).
- «Guardar como» deja DOS documentos con el mismo id: el nuevo se lleva una copia
  de la grabación y cada uno sigue con la suya.
"""
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path

TOPE = 4000                      # cuadros guardados por documento
TOPE_CUADRO = 12 * 1024 * 1024
FPS = 30
FINAL = 1.5                      # segundos que se sostiene el dibujo terminado
DIAS_HUERFANO = 30               # lo que nunca llegó a tener documento
LADOS = (1280, 1080, 720)
SEGUNDOS = (15, 30, 60)          # o None: todo, un cuadro por cambio
PROPORCIONES = {"original": None, "16:9": 16 / 9, "4:3": 4 / 3, "1:1": 1.0,
                "4:5": 4 / 5, "9:16": 9 / 16}

_ID = re.compile(r"tl_[a-z0-9]{8,40}")
_CUADRO = re.compile(r"c_(\d{7})\.jpg")
_CANDADO = threading.RLock()     # el puente contesta cada llamada en un hilo


def medidas_jpeg(datos):
    """(ancho, alto) leídos del encabezado, sin depender de Pillow."""
    i = 2
    while i + 9 < len(datos):
        if datos[i] != 0xFF:
            i += 1
            continue
        marca = datos[i + 1]
        if marca == 0xFF or marca == 0x01 or 0xD0 <= marca <= 0xD8:
            i += 1 if marca == 0xFF else 2
            continue
        if 0xC0 <= marca <= 0xCF and marca not in (0xC4, 0xC8, 0xCC):
            return (int.from_bytes(datos[i + 7:i + 9], "big"),
                    int.from_bytes(datos[i + 5:i + 7], "big"))
        i += 2 + int.from_bytes(datos[i + 2:i + 4], "big")
    return None


def medidas_video(lado, proporcion, original):
    """El lado largo mide `lado`; los dos pares, que es lo que pide H.264."""
    p = PROPORCIONES[proporcion] or original[0] / original[1]
    w, h = (lado, lado / p) if p >= 1 else (lado * p, lado)
    return tuple(max(2, 2 * round(v / 2)) for v in (w, h))


def reparto(n, segundos):
    """Qué cuadro va en cada lugar del video. El último se sostiene al final."""
    final = round(FINAL * FPS)
    cuerpo = n if segundos is None else max(1, segundos * FPS - final)
    return [i * n // cuerpo for i in range(cuerpo)] + [n - 1] * final


def _misma(a, b):
    return os.path.normcase(os.path.abspath(a)) == os.path.normcase(os.path.abspath(b))


def _enlazar(de, a):
    """El mismo archivo con otro nombre, sin ocupar más; donde no se puede, copia."""
    try:
        os.link(de, a)
    except OSError:
        shutil.copyfile(de, a)
    return a


class Timelapse:
    def __init__(self, base):
        self.base = Path(base)

    # ── en el disco ─────────────────────────────────────────────────────────
    def _carpeta(self, tid):
        if not isinstance(tid, str) or not _ID.fullmatch(tid):
            raise ValueError("grabación desconocida")
        return self.base / tid

    def _cuadros(self, carpeta):
        if not carpeta.is_dir():
            return []
        return sorted(p for p in carpeta.iterdir() if _CUADRO.fullmatch(p.name))

    def _leer(self, carpeta):
        try:
            d = json.loads((carpeta / "datos.json").read_text(encoding="utf-8"))
            if isinstance(d, dict):
                d["paso"] = max(1, int(d["paso"]))
                d["proximo"], d["n"], d["vistos"] = int(d["proximo"]), int(d["n"]), int(d["vistos"])
                return d
        except (OSError, ValueError, KeyError, TypeError):
            pass                 # sin datos, o rotos: se rehacen mirando los cuadros
        hay = self._cuadros(carpeta)
        return {"ruta": None, "proximo": int(_CUADRO.fullmatch(hay[-1].name)[1]) + 1 if hay else 1,
                "n": len(hay), "paso": 1, "vistos": 0, "copias": {}}

    def _escribir(self, ruta, datos):
        tmp = ruta.with_name(ruta.name + ".tmp")
        tmp.write_bytes(datos)
        os.replace(tmp, ruta)

    def _anotar(self, carpeta, d):
        self._escribir(carpeta / "datos.json", json.dumps(d, ensure_ascii=False).encode("utf-8"))

    def _situar(self, tid, ruta):
        """El id que le toca a ESTE archivo (otro si es una copia del documento)."""
        carpeta = self._carpeta(tid)
        if not ruta or not carpeta.is_dir():
            return tid
        d = self._leer(carpeta)
        if d.get("ruta") and _misma(d["ruta"], ruta):
            return tid
        copias = d.setdefault("copias", {})
        clave = os.path.normcase(os.path.abspath(ruta))
        if copias.get(clave) and self._carpeta(copias[clave]).is_dir():
            return copias[clave]
        if d.get("ruta") and Path(d["ruta"]).exists():
            nuevo = "tl_" + uuid.uuid4().hex
            # enlaces: los cuadros no cambian nunca (y lo demás se reemplaza entero)
            shutil.copytree(carpeta, self._carpeta(nuevo), copy_function=_enlazar,
                            ignore=shutil.ignore_patterns("*.tmp", "video_*"))
            self._anotar(self._carpeta(nuevo), {**d, "ruta": ruta, "copias": {}})
            copias[clave] = nuevo
            self._anotar(carpeta, d)
            return nuevo
        d["ruta"] = ruta         # recién guardado, o el archivo se movió
        self._anotar(carpeta, d)
        return tid

    def _resumen(self, tid, pesar=False):
        carpeta = self._carpeta(tid)
        out = {"id": tid, "n": self._leer(carpeta)["n"] if carpeta.is_dir() else 0}
        if pesar:
            out["bytes"] = sum(p.stat().st_size for p in carpeta.iterdir() if p.is_file()) if carpeta.is_dir() else 0
        return out

    # ── lo que usa la interfaz ──────────────────────────────────────────────
    def abrir(self, tid, ruta=None):
        with _CANDADO:
            self.podar()
            return self._resumen(self._situar(tid, ruta), pesar=True)

    def agregar(self, tid, ruta, datos):
        if datos[:2] != b"\xff\xd8" or len(datos) > TOPE_CUADRO or not medidas_jpeg(datos):
            raise ValueError("el cuadro no es un JPEG válido")
        with _CANDADO:
            tid = self._situar(tid, ruta)
            carpeta = self._carpeta(tid)
            carpeta.mkdir(parents=True, exist_ok=True)
            d = self._leer(carpeta)
            if ruta and not d.get("ruta"):
                d["ruta"] = ruta
            self._escribir(carpeta / "ultimo.jpg", datos)
            if d["vistos"] % d["paso"] == 0:
                self._escribir(carpeta / ("c_%07d.jpg" % d["proximo"]), datos)
                d["proximo"] += 1
                d["n"] += 1
            d["vistos"] += 1
            if d["n"] > TOPE:
                hay = self._cuadros(carpeta)
                for p in hay[1::2]:
                    p.unlink()
                d["n"] = len(hay) - len(hay[1::2])
                d["paso"] *= 2
                d["vistos"] = 1
            self._anotar(carpeta, d)
            return self._resumen(tid)

    def borrar(self, tid):
        with _CANDADO:
            carpeta = self._carpeta(tid)
            if carpeta.is_dir():
                shutil.rmtree(carpeta)
            return {"ok": True}

    def podar(self):
        """Lo grabado en un documento que nunca se guardó no lo puede abrir nadie."""
        if not self.base.is_dir():
            return
        limite = time.time() - DIAS_HUERFANO * 86400
        for p in self.base.iterdir():
            try:
                if p.is_dir() and _ID.fullmatch(p.name) and p.stat().st_mtime < limite \
                        and not self._leer(p).get("ruta"):
                    shutil.rmtree(p)
            except OSError:
                pass             # en uso: queda para la próxima

    def exportar(self, tid, destino, ffmpeg, segundos=None, lado=1280, proporcion="original"):
        if segundos is not None and segundos not in SEGUNDOS:
            raise ValueError("duración desconocida")
        if lado not in LADOS or proporcion not in PROPORCIONES:
            raise ValueError("tamaño desconocido")
        carpeta = self._carpeta(tid)
        destino = Path(destino)
        tmp = None
        try:
            # los cuadros se apartan con el candado puesto; el video se arma sin
            # él, así se puede seguir dibujando mientras tanto
            with _CANDADO:
                hay = self._cuadros(carpeta)
                if not hay:
                    raise ValueError("todavía no hay nada grabado")
                tmp = Path(tempfile.mkdtemp(prefix="video_", dir=carpeta))
                fin = carpeta / "ultimo.jpg"
                if fin.exists() and fin.read_bytes() != hay[-1].read_bytes():
                    hay.append(fin)
                orden = reparto(len(hay), segundos)
                for i, k in enumerate(orden):
                    _enlazar(hay[k], tmp / ("t_%06d.jpg" % i))
                original = medidas_jpeg(hay[-1].read_bytes())
            w, h = medidas_video(lado, proporcion, original)
            # se arma aparte: si algo falla, el video anterior queda como estaba
            hecho = destino.with_name(destino.stem + ".armando.mp4")
            orden_ff = [ffmpeg, "-y", "-framerate", str(FPS), "-i", str(tmp / "t_%06d.jpg"),
                        "-vf", f"scale={w}:{h}:force_original_aspect_ratio=decrease:out_range=tv,"
                               f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p",
                        "-c:v", "libx264", "-crf", "20", "-movflags", "+faststart", str(hecho)]
            try:
                r = subprocess.run(orden_ff, capture_output=True, text=True, errors="replace", timeout=900,
                                   stdin=subprocess.DEVNULL,
                                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                if r.returncode != 0 or not hecho.exists():
                    raise ValueError("ffmpeg falló: " + (r.stderr or "")[-200:])
                os.replace(hecho, destino)
            finally:
                hecho.unlink(missing_ok=True)
            return {"path": str(destino), "segundos": round(len(orden) / FPS, 1),
                    "ancho": w, "alto": h, "n": len(hay)}
        finally:
            if tmp:
                shutil.rmtree(tmp, ignore_errors=True)
