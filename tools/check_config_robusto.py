"""config.json nunca deja a LOW sin arrancar.

Un cierre a la fuerza en medio de un guardado dejaba config.json en 0 bytes
y desde ahí cada arranque moría con JSONDecodeError. Se comprueba:
  - vacío o roto: LOW arranca, el roto queda apartado (.roto-…);
  - vacío con una copia buena: vuelve la copia (.bak), con las claves;
  - un guardado cortado a mitad no toca el archivo que había;
  - un dato que no se puede guardar no vacía el archivo.
Usa una carpeta temporal: nunca toca la configuración real.
"""
import json
import os
import sys
import tempfile
from pathlib import Path

tmp = Path(tempfile.mkdtemp(prefix="low-config-"))
os.environ["APPDATA"] = str(tmp)            # data_dir() de config.py no toca el real
os.environ["XDG_CONFIG_HOME"] = str(tmp)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import config  # noqa: E402

fallas = []


def chequear(cond, msg):
    if not cond:
        fallas.append(msg)


def nuevo(nombre):
    d = tmp / nombre
    d.mkdir()
    return d / "config.json"


# 1. vacío: arranca con lo de fábrica y aparta el roto
p = nuevo("vacio")
p.write_bytes(b"")
c = config.Config(p)
chequear(c.data.get("providers") and "groq" in c.data["providers"], "vacío: no cargó lo de fábrica")
chequear(any(x.name.startswith("config.json.roto-") for x in p.parent.iterdir()), "vacío: no apartó el archivo roto")

# 2. JSON roto (a medias)
p = nuevo("roto")
p.write_text('{"active_provider": "gro', encoding="utf-8")
c = config.Config(p)
chequear(isinstance(c.data, dict) and "providers" in c.data, "roto: no arrancó")

# 3. vacío pero con .bak bueno: vuelven las claves
p = nuevo("con_bak")
c = config.Config(p)
c.set_api_key("groq", "clave-1")
c.set_api_key("groq", "clave-2")          # el .bak queda con clave-1
chequear(json.loads(p.with_name("config.json.bak").read_text("utf-8"))["providers"]["groq"]["api_key"] == "clave-1",
         "el .bak no guarda la versión anterior")
p.write_bytes(b"")
c = config.Config(p)
chequear(c.get_api_key("groq") == "clave-1", "vacío con .bak: no recuperó la clave (%r)" % c.get_api_key("groq"))

# 4. guardado cortado a mitad: el archivo de antes sigue entero
p = nuevo("corte")
c = config.Config(p)
c.set_api_key("groq", "buena")
original = os.replace
def cortar(*a, **k):
    raise OSError("se cortó la luz")
config.os.replace = cortar
try:
    c.data["providers"]["groq"]["api_key"] = "nueva"
    try:
        c.save()
    except OSError:
        pass
finally:
    config.os.replace = original
chequear(json.loads(p.read_text("utf-8"))["providers"]["groq"]["api_key"] == "buena", "un corte a mitad dañó el archivo")
chequear(not p.with_name("config.json.tmp").exists(), "quedó el .tmp tirado")

# 5. dato que no se puede guardar: no vacía el archivo
p = nuevo("no_serializable")
c = config.Config(p)
c.set_api_key("groq", "segura")
c.data["raro"] = object()
try:
    c.save()
    fallas.append("guardar un objeto raro no avisó")
except TypeError:
    pass
chequear(json.loads(p.read_text("utf-8"))["providers"]["groq"]["api_key"] == "segura", "un dato raro vació el archivo")

if fallas:
    print("FALLA config robusto:\n  - " + "\n  - ".join(fallas))
    sys.exit(1)
print("config robusto OK: vacío, roto, .bak, corte a mitad y dato raro")
