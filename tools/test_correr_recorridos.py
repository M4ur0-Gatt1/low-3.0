"""Regresiones del repartidor, sin iniciar Chromium ni ejecutar los recorridos reales."""
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import unittest

REPARTIDOR = Path(__file__).resolve().with_name("correr_recorridos.py")


class PruebaRecorridos(unittest.TestCase):
    def test_una_orden_invalida_no_impide_probar_el_taller(self):
        for orden in ("low-ejecutable-inexistente-3d", 'node "sin-cierre.js'):
            with self.subTest(orden=orden), tempfile.TemporaryDirectory() as carpeta:
                ruta = Path(carpeta)
                (ruta / "taller.py").write_text(
                    "from pathlib import Path\n"
                    "with Path('marca').open('a') as f: f.write('ok')\n",
                    encoding="utf-8",
                )
                lista = [
                    orden,
                    "otro-grupo",
                    shlex.join([sys.executable, "taller.py"]),
                ]
                (ruta / "lista").write_text("\n".join(lista), encoding="utf-8")
                resultado = subprocess.run(
                    [sys.executable, str(REPARTIDOR), "lista", "1", "2", "--sin-navegador"],
                    cwd=ruta, capture_output=True, encoding="utf-8", timeout=15,
                    env={**os.environ, "LOW_RECORRIDO_TOPE": "5"},
                )
                self.assertEqual(resultado.returncode, 1)
                self.assertIn("== 1 bien, 1 mal,", resultado.stdout, resultado.stderr)
                self.assertIn("::error::" + orden + " — ", resultado.stdout)
                self.assertNotIn("otro-grupo", resultado.stdout)
                self.assertEqual((ruta / "marca").read_text(), "ok")


if __name__ == "__main__":
    unittest.main()
