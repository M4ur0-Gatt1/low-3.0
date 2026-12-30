"""ABRIR IMÁGENES, el lado Python: se leen, se convierten y llegan por «Abrir con»."""
import base64
import io
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from PIL import Image
import imagen_archivo as I
import main
import una_ventana as U


def chequear(ok, que):
    print(("OK    " if ok else "FALLA ") + que)
    if not ok:
        sys.exit(1)


def abrir_uri(r):
    cab, b64 = r["data"].split(",", 1)
    return cab, Image.open(io.BytesIO(base64.b64decode(b64)))


with tempfile.TemporaryDirectory() as d:
    im = Image.new("RGB", (64, 40), (200, 30, 30))
    hechas = []
    for ext, fmt in (("png", "PNG"), ("jpg", "JPEG"), ("jpeg", "JPEG"), ("webp", "WEBP"), ("gif", "GIF"),
                     ("bmp", "BMP"), ("tif", "TIFF"), ("tga", "TGA"), ("ico", "ICO")):
        p = os.path.join(d, "foto ñ." + ext)
        im.save(p, fmt)
        antes = Path(p).read_bytes()
        r = I.leer(p)
        cab, img = abrir_uri(r)
        chequear("error" not in r and Path(p).read_bytes() == antes, f".{ext} se lee y el original no cambia")
        if ext in ("tif", "tga", "ico"):
            chequear(cab.startswith("data:image/png"), f".{ext} viaja como PNG")
        else:
            chequear(base64.b64decode(r["data"].split(",", 1)[1]) == antes, f".{ext} viaja sin recomprimir")
        if ext != "ico":
            chequear(img.size == (64, 40), f".{ext} conserva su tamaño")
        hechas.append(p)
    p = os.path.join(d, "cmyk.tiff"); im.convert("CMYK").save(p)
    chequear(abrir_uri(I.leer(p))[1].size == (64, 40), "un TIFF CMYK (de imprenta) se abre")
    p = os.path.join(d, "gris16.tif"); Image.new("I;16", (8, 8), 32768).save(p)
    chequear(abs(abrir_uri(I.leer(p))[1].convert("L").getpixel((0, 0)) - 128) < 3, "un TIFF de 16 bits no sale quemado")
    p = os.path.join(d, "girada.tif"); ex = Image.Exif(); ex[274] = 6; im.save(p, exif=ex)
    chequear(abrir_uri(I.leer(p))[1].size == (40, 64), "un TIFF girado por EXIF sale derecho")

    rota = os.path.join(d, "rota.tif"); Path(rota).write_bytes(b"no es una imagen")
    vacia = os.path.join(d, "vacia.png"); Path(vacia).write_bytes(b"")
    exe = os.path.join(d, "x.exe"); Path(exe).write_bytes(b"MZ")
    chequear(all(I.leer(x).get("error") for x in (rota, vacia, exe, os.path.join(d, "no-existe.png"))), "rota, vacía, ajena o inexistente: dice por qué")

    chequear(U.archivos_de_argv(["LOW.exe", *hechas, exe]) == hechas, "varias imágenes por «Abrir con»")
    chequear(main.archivo_de_argv(["LOW.exe", hechas[1]]) == hechas[1], "LOW cerrado: la imagen con la que se abre")
    api = main.Api.__new__(main.Api)
    chequear(main.Api.imagen_abrir(api, hechas[0])["name"] == "foto ñ.png", "el puente la entrega")

    class Ventana:
        def create_file_dialog(self, tipo, **kw):
            self.tipos = kw["file_types"]
            return (hechas[1],)
    api._window = Ventana(); api.ws = d
    r = main.Api.open_dialog(api, "documento")
    chequear(r.get("imagen") and r["path"] == hechas[1], "Archivo, Abrir documento: reconoce la imagen")
    chequear("*.png" in api._window.tipos[0] and any(t.startswith("Imágenes (") for t in api._window.tipos), "el diálogo muestra las imágenes")
    from webview.util import parse_file_type
    for t in api._window.tipos:
        parse_file_type(t)      # pywebview rechaza un filtro mal escrito al abrir
iss = (Path(__file__).resolve().parent.parent / "low_installer.iss").read_text(encoding="utf-8")
chequear(all(f'ValueName: "{e}"' in iss for e in I.EXTENSIONES), "el instalador ofrece LOW para cada formato")
print("ABRIR IMÁGENES (backend) OK")
