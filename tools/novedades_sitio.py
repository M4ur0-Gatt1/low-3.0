"""Rearma el historial de versiones de sitio/novedades.html desde docs/RELEASE_v3.*.md.

Uso:  python tools/novedades_sitio.py

Reemplaza lo que está entre <!-- historial:inicio --> y <!-- historial:fin -->:
una línea por versión 3.x, con el título de su RELEASE y el enlace al archivo en
GitHub. Las tarjetas de las últimas versiones, arriba, se escriben a mano.
"""
import html
import pathlib
import re

RAIZ = pathlib.Path(__file__).resolve().parent.parent
PAGINA = RAIZ / "sitio" / "novedades.html"
BLOB = "https://github.com/M4ur0-Gatt1/low-3.0/blob/main/docs/"


def version(p):
    return tuple(int(x) for x in re.findall(r"\d+", p.stem.split("_v", 1)[1]))


def titulo(p):
    for linea in p.read_text(encoding="utf-8", errors="replace").splitlines():
        if linea.startswith("# "):
            t = re.sub(r"^#\s*LOW\s*v?[\d.]+\s*[—·:\-–]*\s*", "", linea).strip()
            t = t[:1].upper() + t[1:]
            return t or "Versión " + ".".join(map(str, version(p)))
    return "Versión " + ".".join(map(str, version(p)))


def main():
    notas = sorted(RAIZ.glob("docs/RELEASE_v3.*.md"), key=version, reverse=True)
    items = "\n".join(
        f'<li><b>{".".join(map(str, version(p)))}</b><a href="{BLOB}{p.name}">{html.escape(titulo(p))}</a></li>'
        for p in notas)
    texto = PAGINA.read_text(encoding="utf-8")
    nuevo = re.sub(r"(<!-- historial:inicio -->).*?(<!-- historial:fin -->)",
                   lambda m: m.group(1) + '\n<ul class="historial">\n' + items + "\n</ul>\n" + m.group(2),
                   texto, flags=re.S)
    PAGINA.write_text(nuevo, encoding="utf-8", newline="\n")
    print(f"{len(notas)} versiones en {PAGINA.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
