"""ABRIR UNA IMAGEN (PNG, JPG…) COMO DOCUMENTO DE LOW.

Lee el archivo del disco y lo devuelve como data URI para la interfaz
(ui/animation/abrir-imagen.js). Nunca escribe en el archivo original.

Lo que el navegador muestra solo (PNG, JPG, WebP, GIF, BMP, AVIF) viaja tal
cual, sin recomprimir. Lo que no (TIFF, ICO, TGA) se convierte a PNG.
"""
import base64
import io
from pathlib import Path

DIRECTAS = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
            ".jfif": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
            ".bmp": "image/bmp", ".avif": "image/avif"}
CONVERTIDAS = (".tif", ".tiff", ".ico", ".tga")
EXTENSIONES = tuple(DIRECTAS) + CONVERTIDAS
MAX_BYTES = 80_000_000


def es_imagen(ruta):
    return isinstance(ruta, str) and ruta.lower().endswith(EXTENSIONES)


def leer(ruta):
    p = Path(ruta)
    if not es_imagen(str(p)):
        return {"error": f"LOW no abre imágenes {p.suffix or 'sin extensión'}"}
    try:
        if p.stat().st_size > MAX_BYTES:
            return {"error": f"{p.name} pesa más de {MAX_BYTES // 1_000_000} MB: achicala antes"}
        datos = p.read_bytes()
    except OSError as e:
        return {"error": f"no pude leer {p.name}: {e.strerror or e}"}
    if not datos:
        return {"error": f"{p.name} está vacío"}
    mime = DIRECTAS.get(p.suffix.lower())
    if not mime:
        try:
            datos, mime = _a_png(datos), "image/png"
        except Exception as e:   # Pillow lanza de todo con un archivo roto
            return {"error": f"{p.name} está dañado o no es una imagen ({type(e).__name__})"}
    return {"path": str(p), "name": p.name,
            "data": f"data:{mime};base64," + base64.b64encode(datos).decode("ascii")}


def _a_png(datos):
    from PIL import Image, ImageOps
    with Image.open(io.BytesIO(datos)) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode.startswith("I;16"):      # escáner de 16 bits: a 8 sin quemarlo
            im = im.point(lambda v: v / 256).convert("L")
        elif im.mode not in ("RGB", "RGBA", "L", "LA", "P", "1"):
            im = im.convert("RGB")
        salida = io.BytesIO()
        im.save(salida, "PNG")
    return salida.getvalue()
