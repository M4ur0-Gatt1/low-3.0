"""Del guion al guion técnico: el lado de Python (guion_archivo.py).

1. Leer el guion en texto (UTF-8 y Latin-1 de Windows), Fountain, Word (.docx)
   y OpenDocument (.odt): sale el mismo texto, renglón por renglón.
2. Un PDF vuelve en base64 para que lo lea pdf.js en la ventana; un .doc viejo
   y un zip roto dan un error que se entiende, no una excepción.
3. El pedido al modelo: lleva el guion entero, el detalle elegido y el formato;
   la respuesta se lee aunque venga con ```json o texto alrededor.
4. Sin texto, con un guion demasiado largo, si el modelo falla o devuelve algo
   que no es un guion técnico: {error} con la razón, nunca una excepción.
No necesita la ventana ni el proveedor de verdad. """
import base64
import io
import sys
import tempfile
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
import guion_archivo as G  # noqa: E402


def mal(m, d=None):
    raise SystemExit("REGRESIÓN: " + m + ("" if d is None else " :: " + repr(d)[:300]))


GUION = "INT. CINE - NOCHE\n\nRosa enciende el proyector.\n\nROSA\n¿Quién está ahí?\n"


def docx(texto):
    w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    parrafos = "".join(f'<w:p><w:r><w:t xml:space="preserve">{l}</w:t></w:r></w:p>' for l in texto.split("\n"))
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", f'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="{w}"><w:body>{parrafos}</w:body></w:document>')
    return b.getvalue()


def odt(texto):
    t = "urn:oasis:names:tc:opendocument:xmlns:text:1.0"
    o = "urn:oasis:names:tc:opendocument:xmlns:office:1.0"
    parrafos = "".join(f"<text:p>{l}</text:p>" for l in texto.split("\n"))
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("mimetype", "application/vnd.oasis.opendocument.text")
        z.writestr("content.xml", f'<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="{o}" xmlns:text="{t}"><office:body><office:text>{parrafos}</office:text></office:body></office:document-content>')
    return b.getvalue()


class Respuesta:
    def __init__(self, content):
        self.content = content


class Prov:
    def __init__(self, respuesta=None, falla=None):
        self.respuesta, self.falla, self.pedidos = respuesta, falla, []

    def chat(self, messages, system_prompt="", temperature=0.7, max_tokens=4096, tools=None):
        self.pedidos.append({"messages": messages, "system": system_prompt, "max_tokens": max_tokens})
        if self.falla:
            raise RuntimeError(self.falla)
        return Respuesta(self.respuesta)


with tempfile.TemporaryDirectory() as tmp:
    d = Path(tmp)
    # 1. formatos de texto
    (d / "g.txt").write_text(GUION, encoding="utf-8")
    (d / "g.fountain").write_bytes(("\ufeff" + GUION).encode("utf-8"))
    (d / "latin.txt").write_bytes(GUION.encode("cp1252"))
    (d / "windows.txt").write_bytes(GUION.replace("\n", "\r\n").encode("utf-8"))
    (d / "g.docx").write_bytes(docx(GUION.strip()))
    (d / "g.odt").write_bytes(odt(GUION.strip()))
    for nombre in ("g.txt", "g.fountain", "latin.txt", "windows.txt"):
        r = G.leer(d / nombre)
        if r.get("texto") != GUION:
            mal(f"{nombre} no se leyó igual", r)
    for nombre in ("g.docx", "g.odt"):
        r = G.leer(d / nombre)
        if r.get("texto") != GUION.strip():
            mal(f"{nombre} no se leyó igual", r)
    # 2. PDF, .doc y archivos rotos
    (d / "g.pdf").write_bytes(b"%PDF-1.4\n%fin\n")
    r = G.leer(d / "g.pdf")
    if base64.b64decode(r.get("pdf_b64", "")) != b"%PDF-1.4\n%fin\n" or "texto" in r:
        mal("un PDF tiene que volver en base64 para pdf.js", r)
    (d / "viejo.doc").write_bytes(b"\xd0\xcf\x11\xe0")
    if "docx" not in G.leer(d / "viejo.doc").get("error", ""):
        mal("un .doc viejo tiene que pedir .docx o PDF")
    (d / "roto.docx").write_bytes(b"no soy un zip")
    if "error" not in G.leer(d / "roto.docx"):
        mal("un .docx roto tiene que dar error")
    if "error" not in G.leer(d / "no-existe.txt"):
        mal("un archivo que no existe tiene que dar error")

# 3. el pedido y la respuesta
guion_ia = {"titulo": "La última función", "escenas": [{"encabezado": "INT. CINE - NOCHE", "planos": [
    {"tipo": "plano general", "angulo": "a nivel", "movimiento": "fijo", "accion": "Rosa enciende el proyector.", "duracion": 4},
    {"tipo": "primer plano", "personaje": "ROSA", "dialogo": "¿Quién está ahí?", "duracion": 2}]}]}
import json  # noqa: E402
for envuelta in (json.dumps(guion_ia, ensure_ascii=False),
                 "```json\n" + json.dumps(guion_ia, ensure_ascii=False) + "\n```",
                 "Acá está el guion técnico:\n" + json.dumps(guion_ia, ensure_ascii=False) + "\nEspero que sirva."):
    p = Prov(envuelta)
    r = G.pedir_guion_tecnico(p, GUION, {"detalle": "mas", "fps": 24, "titulo": "La última función"})
    if r.get("guion") != guion_ia:
        mal("la respuesta del modelo no se leyó", r)
    pedido = p.pedidos[0]["messages"][0]["content"]
    if GUION.strip() not in pedido or G.DETALLES["mas"] not in pedido or '"escenas"' not in pedido or "24 cuadros" not in pedido:
        mal("el pedido no lleva el guion, el detalle, el formato y los fps", pedido[:400])
    if p.pedidos[0]["max_tokens"] < 8000:
        mal("un guion técnico necesita lugar para la respuesta", p.pedidos[0])

# 4. los errores
casos = [
    ("", Prov("{}"), "texto"),
    ("x" * (G.TOPE_TEXTO + 1), Prov("{}"), "por partes"),
    (GUION, Prov(falla="sin conexión"), "sin conexión"),
    (GUION, Prov("No puedo ayudar con eso."), "no devolvió"),
    (GUION, Prov('{"escenas": []}'), "no devolvió"),
]
for texto, prov, esperado in casos:
    r = G.pedir_guion_tecnico(prov, texto)
    if esperado not in r.get("error", ""):
        mal("el error no dice qué pasó (" + esperado + ")", r)
if G.extraer_json('basura {"a": "con } adentro", "b": [1, {"c": 2}]} más') != {"a": "con } adentro", "b": [1, {"c": 2}]}:
    mal("extraer_json no respeta las llaves dentro de las cadenas")

print("GUION TÉCNICO (backend) OK: txt, Fountain, Latin-1, docx, odt y PDF; pedido con guion, detalle, formato y fps; respuesta con o sin envoltorio; errores legibles")
