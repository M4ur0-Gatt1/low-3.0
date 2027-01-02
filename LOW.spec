# -*- mode: python ; coding: utf-8 -*-
# El ffmpeg de imageio-ffmpeg viaja DENTRO del ejecutable: exportar MP4 no puede
# depender de que la máquina tenga ffmpeg instalado (en la de un chico no lo hay).
from PyInstaller.utils.hooks import collect_data_files, collect_submodules
# el SDK oficial de Anthropic (proveedor Claude, v3.47) carga módulos al vuelo
_ANTHROPIC = collect_submodules("anthropic")
_FFMPEG = collect_data_files("imageio_ffmpeg")


a = Analysis(
    ['main.py'],
    pathex=[],
    binaries=[],
datas=[('providers', 'providers'), ('code_runner', 'code_runner'), ('config.py', '.'),
       ('low.ico', '.'), ('ui', 'ui'), ('tools', 'tools'), ('low_anim.py', '.'),
       ('self_improvement.py', '.'), ('animation_engine', 'animation_engine'),
       ('social', 'social'), ('pinceles', 'pinceles')] + _FFMPEG,
    hiddenimports=['imageio_ffmpeg', 'mcp_servidor', 'una_ventana', 'brush_import', 'fondos_archivo', 'guion_archivo', 'imagen_archivo', 'oficina_archivo', 'documento_archivo', 'planilla_archivo', 'almacen3d', 'timelapse', 'providers', 'providers.transport', 'providers.nvidia_provider',
                   'code_runner', 'webview.platforms.winforms',
                   'webview.platforms.edgechromium', 'webview.platforms.cocoa',
                   'webview.platforms.qt',
                   'low_anim', 'self_improvement', 'recientes',
                   'animation_engine', 'animation_engine.nodes',
                   'animation_engine.project', 'animation_engine.renderer',
                   'animation_engine.rigging', 'animation_engine.storyboard',
                   'tools', 'tools.animation', 'tools.animation.core',
                   'tools.animation.timeline', 'tools.animation.exporter',
                   'tools.animation.rigging', 'tools.animation.nodes',
                   'tools.animation.ai_pipeline', 'vtracer',
                   # pythonnet → clr_loader → cffi (necesario para .NET runtime)
                   'cffi', 'clr_loader', 'clr_loader.hostfxr', 'clr_loader.ffi'] + _ANTHROPIC,
    hookspath=['.'],
    hooksconfig={},
    runtime_hooks=['pyi_rth_pythonnet.py'],
    excludes=[
        # Modulos pesados que LOW no usa -> build mas rapido
        # numpy NO se excluye: el motor de animacion (tools/animation) lo necesita
        'matplotlib', 'scipy', 'pandas',
        'unittest', 'test', 'pydoc',
        # distutils NO se excluye — PyInstaller 6.x + Python 3.13 lo necesita
        'setuptools',
        'sqlalchemy',
        'pytest', 'coverage', 'tox',
        'Cython',
    ],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='LOW',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon='low.ico',
)
