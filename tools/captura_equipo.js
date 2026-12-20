/* CAPTURA DEL TRABAJO EN EQUIPO (sitio/img/equipo.png).

   Dos LOW en modo prueba conectados al relé de verdad (server/low_relay.py),
   como dos personas trabajando en el mismo corto:
     python server/low_relay.py --puerto 8788 --datos <carpeta>
     python tools/servidor_mock.py 8795
     node tools/captura_equipo.js 8795 8788 */
const path = require("path");
const { conectar, cargar, foto, ESCENA, espera } = require("./capturas_sitio.js");
const RELE = process.argv[3] || "8788";

async function entrar(c, nombre, comentario) {
  await c.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cargar(c);
  await c.ev(`try { localStorage.clear(); } catch (e) {} window.confirm = () => false; document.querySelector('.bien2d-primario').click(); return 1`);
  await espera(2200);
  await c.ev(ESCENA);
  await c.ev(`if (document.querySelector("#dzColab").hidden) dzMenuAction("colab"); return 1`);
  await espera(500);
  await c.ev(`document.getElementById("colabUrl").value = "ws://127.0.0.1:${RELE}";
    document.getElementById("colabRoom").value = "la-pelota-roja";
    document.getElementById("colabNombre").value = ${JSON.stringify(nombre)};
    document.getElementById("colabConectar").click(); return 1`);
  await espera(1500);
  return c;
}

(async () => {
  const otra = await conectar(9241);
  const yo = await conectar(9242);
  try {
    await entrar(otra, "Tomás");
    await otra.ev(`LOW.mcp.herramientas.ir_a_cuadro({ cuadro: 9, capa: "Capa 1" }); return 1`);
    await espera(400);
    await otra.ev(`document.getElementById("colabTomar").click(); return 1`);
    await espera(500);
    await otra.ev(`document.getElementById("colabTexto").value = "El fondo ya está, lo dejo tomado para las nubes.";
      document.getElementById("colabComentar").click(); return 1`);
    await espera(800);
    await entrar(yo, "Lucía");
    await yo.ev(`LOW.mcp.herramientas.ir_a_cuadro({ cuadro: 6, capa: "Pelota" }); return 1`);
    await espera(400);
    await yo.ev(`document.getElementById("colabTomar").click(); return 1`);
    await espera(500);
    await yo.ev(`document.getElementById("colabTexto").value = "En el cuadro 6 la pelota necesita estirarse más.";
      document.getElementById("colabComentar").click(); return 1`);
    await espera(1500);
    await yo.ev(`const p = document.getElementById("dzColab"); for (const e of [p, ...p.querySelectorAll("*")]) if (e.scrollHeight > e.clientHeight + 4) e.scrollTop = 9999; return 1`);
    await foto(yo, "equipo");
    console.log("errores:", yo.errores.slice(0, 3), otra.errores.slice(0, 3));
  } finally { otra.cerrar(); yo.cerrar(); }
})();
