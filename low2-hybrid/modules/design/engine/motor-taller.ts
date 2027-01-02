/**
 * El taller de personaje.
 *
 * Sacado de webgl-design3d.ts tal cual (CAMINO_ESTABILIDAD §3.3): son métodos de
 * WebGLDesign3D (el motor los suma a su prototipo y su interfaz), escritos con
 * `this: WebGLDesign3D`. Lo de adentro no cambió.
 *
 * @module design/engine/motor-taller
 */

import * as THREE from 'three';
import { type Pieza } from './biblioteca3d';
import { Personaje3D, personajeNuevo, personajeValido, cargarCuerpo, cargarPoses, cuerpoListo, posesDeFabrica, controlDeHueso, nombreControl, CONTROLES, cargarAnimaciones, animacionesDeFabrica, dialesDe, EXPRESIONES, VISEMAS, CONTEXTURAS, CARA_NEUTRA, type Cara, type Forma, type BaseCuerpo, type PersonajeDatos, type Proporciones, type ModoTaller, type PincelEscultura, type FiltroEscultura, PARTES_MASCARA } from './personaje3d';
import { CAIDAS, type CaidaPincel, type Pieza as PiezaPersonaje } from './modelado3d';
import { Academia3D, ponerPoseClasica, CUERPOS_CLASICOS } from './academia3d';
import type { WebGLDesign3D, FotoHuesos, StrokeRecord, HitInfo, ItemProyecto } from './webgl-design3d';

/** POSAR y ANIMAR agarran el cuerpo igual (en Animar, cada pose queda como clave). */
export const posando = (m: ModoTaller | undefined): boolean => m === 'posar' || m === 'animar';
/** El pincel de escultura del taller. */
export interface PincelTaller {
  tipo: PincelEscultura; radio: number; fuerza: number; simetria: boolean; dureza: number;
  /** la curva de caída (las de Blender) */
  caida: CaidaPincel;
  /** sólo las caras que miran a la cámara (no atraviesa lo fino) */
  soloFrente: boolean;
  /** la cuerda del estabilizador, en píxeles (0: sin estabilizar) */
  estabilizador: number;
  /** cada cuánto un toque, en fracciones del radio */
  espaciado: number;
  /** la presión de la lapicera cambia el tamaño (además de la fuerza) */
  presionTamano: boolean;
}
export const PINCEL_TALLER: PincelTaller = { tipo: 'dibujar', radio: 0.05, fuerza: 0.5, simetria: true, dureza: 0, caida: 'suave', soloFrente: true, estabilizador: 0, espaciado: 0.15, presionTamano: false };
export const TIPOS_PINCEL: PincelEscultura[] = ['dibujar', 'arcilla', 'capa', 'inflar', 'desinflar', 'surco', 'pellizcar', 'suavizar', 'aplanar', 'raspar', 'tirar', 'gancho', 'empujar', 'mascara'];
export function pincelValido(x: Partial<PincelTaller>, d: PincelTaller = PINCEL_TALLER): PincelTaller {
  const num = (v: unknown, def: number, a: number, b: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : def);
  return {
    tipo: TIPOS_PINCEL.includes(x.tipo as PincelEscultura) ? x.tipo as PincelEscultura : d.tipo,
    radio: num(x.radio, d.radio, 0.002, 0.6), fuerza: num(x.fuerza, d.fuerza, 0.02, 1), dureza: num(x.dureza, d.dureza, 0, 0.95),
    simetria: typeof x.simetria === 'boolean' ? x.simetria : d.simetria,
    caida: CAIDAS.some((c) => c.id === x.caida) ? x.caida as CaidaPincel : d.caida,
    soloFrente: typeof x.soloFrente === 'boolean' ? x.soloFrente : d.soloFrente,
    estabilizador: num(x.estabilizador, d.estabilizador, 0, 150), espaciado: num(x.espaciado, d.espaciado, 0.05, 0.6),
    presionTamano: typeof x.presionTamano === 'boolean' ? x.presionTamano : d.presionTamano,
  };
}
export function pincelGuardado(): PincelTaller {
  try { const s = localStorage.getItem('low3d:pincel-escultura'); if (s) return pincelValido(JSON.parse(s)); } catch { /* sin almacenamiento */ }
  return { ...PINCEL_TALLER };
}

/** Un personaje como objeto de proyecto/pieza (los puntos no se usan). */
export function itemPersonaje(d: PersonajeDatos): ItemProyecto {
  return { id: '', layerId: '', points: [[0, 0, 0], [0, 1, 0]], pressures: [1, 1], baseOpacity: 1, position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1], personaje: d };
}
export function nombreVista(grados: number): string {
  const g = ((Math.round(grados) % 360) + 360) % 360;
  return ({ 0: 'Frente', 45: 'Tres cuartos', 90: 'Perfil', 135: 'Tres cuartos de espalda', 180: 'Espalda', 225: 'Tres cuartos de espalda (otro lado)', 270: 'Perfil (otro lado)', 315: 'Tres cuartos (otro lado)' } as Record<number, string>)[g] || g + '°';
}

export const metodosTaller = {

  /** El estado para el panel (liviano: se pide en cada cambio). */
  enTaller(this: WebGLDesign3D): {
    lineas: boolean; vista: number; modo: ModoTaller; control: string | null; nombreControl: string; fantasma: boolean;
    pincel: PincelTaller;
    listo: boolean; base: BaseCuerpo; prop: Proporciones; pies: boolean; color: string; alto: number;
    cuadro: number; cuadros: number; claves: number[]; reproduciendo: boolean; definicion: number; triangulos: number;
    diales: { eje: string; nombre: string; min: number; max: number; valor: number }[];
    tieneCara: boolean; cara: Cara; forma: Forma; hombrosAuto: boolean; aceptaContextura: boolean;
    manos: Record<'l' | 'r', { cerrar: number; indice: number; pulgar: number }>;
    mascara: number; capas: { id: string; nombre: string; fuerza: number }[]; capaActiva: string | null;
    piezas: PiezaPersonaje[]; nuevaPieza: { grosor: number; suave: number; color: string };
  } | null {
    const t = this.taller; if (!t) return null;
    const inst = this.personajeDelTaller(), d = inst?.datos ?? t.rec?.personajeDatos ?? personajeNuevo();
    return { lineas: t.lineas, vista: t.vista, modo: t.modo, control: t.control, nombreControl: t.control ? nombreControl(t.control) : '',
      fantasma: t.fantasma, pincel: { ...t.pincel }, listo: !!inst, base: d.base, prop: { ...d.prop }, pies: d.pies, color: d.color, alto: inst ? inst.alto() : 0,
      cuadro: t.cuadro, cuadros: d.actuacion?.cuadros ?? 24, claves: (d.actuacion?.claves ?? []).map((c) => c.f), reproduciendo: t.reproduciendo,
      definicion: d.definicion ?? 0, triangulos: inst ? inst.triangulos() : 0,
      diales: inst && t.control ? (() => { const v = inst.dialesValores(t.control); return dialesDe(t.control).map((x) => ({ ...x, valor: v[x.eje] ?? 0 })); })() : [],
      tieneCara: !!inst?.tieneCara(), cara: { ...CARA_NEUTRA, ...d.cara }, forma: { rostro: d.forma?.rostro, peso: d.forma?.peso ?? 0, musculo: d.forma?.musculo ?? 0, grosor: { ...d.forma?.grosor } },
      hombrosAuto: inst ? inst.hombrosAuto : true, aceptaContextura: inst ? inst.aceptaContextura() : true,
      manos: { l: inst ? inst.mano('l') : { cerrar: 0, indice: 0, pulgar: 0 }, r: inst ? inst.mano('r') : { cerrar: 0, indice: 0, pulgar: 0 } },
      mascara: inst?.hayMascara ? Math.max(0.001, inst.cuantaMascara()) : 0,
      capas: (d.capas ?? []).map((c) => ({ id: c.id, nombre: c.nombre, fuerza: c.fuerza })), capaActiva: t.capaActiva,
      piezas: (d.piezas ?? []).map((p) => ({ ...p })), nuevaPieza: { ...t.nuevaPieza } };
  },
  /** El personaje del taller (null mientras se carga su cuerpo). */
  personajeDelTaller(this: WebGLDesign3D): Personaje3D | null { return this.taller?.rec?.personaje ?? null; },
  academia(this: WebGLDesign3D): Academia3D { return (this.academiaInst ??= new Academia3D(this.scene, () => this.personajeDelTaller())); },
  /** Una pose clásica (contrapposto, torsión…), en un paso de Ctrl+Z. */
  ponerPoseClasica(this: WebGLDesign3D, id: string): boolean { return this.cambiarPersonaje((x) => { ponerPoseClasica(x, id); }, true); },
  /** Lleva el cuerpo a un canon (en cabezas): mide con la regla del Estudio de
   *  anatomía y ajusta el tamaño de la cabeza (el mismo dial «Cabeza»), UN paso de
   *  Ctrl+Z. Devuelve las cabezas que mide al final. Se mide de pie: con la pose
   *  actual, si no está parado, la medida es la de esa pose. */
  ajustarCanon(this: WebGLDesign3D, cabezas: number): number | null {
    const inst = this.personajeDelTaller(); if (!inst || !(cabezas > 3)) return null;
    const ac = this.academia(), [mn, mx] = [0.6, 2];
    for (let k = 0; k < 6; k++) {
      const md = ac.medir(); if (!md) return null;
      const ahora = md.alto / md.cabeza;
      if (Math.abs(ahora - cabezas) < 0.02) break;
      const c = Math.max(mn, Math.min(mx, inst.datos.prop.cabeza * ahora / cabezas));
      if (Math.abs(c - inst.datos.prop.cabeza) < 1e-4) break;
      this.verProporciones({ cabeza: Math.round(c * 1000) / 1000 });
    }
    this.confirmarProporciones();
    const md = ac.medir();
    return md ? md.alto / md.cabeza : null;
  },
  /** Un cuerpo clásico (heroico, académico, Policleto): la contextura y el canon, UN paso de Ctrl+Z. */
  cuerpoClasico(this: WebGLDesign3D, id: string): number | null {
    const c = CUERPOS_CLASICOS.find((x) => x.id === id), inst = this.personajeDelTaller();
    if (!c || !inst) return null;
    if (inst.aceptaContextura()) this.verFormaTaller({ peso: c.peso, musculo: c.musculo });   // abre el paso de Ctrl+Z…
    return this.ajustarCanon(c.cabezas);                                                      // …y el canon lo cierra
  },
  /** Todos los cuerpos pedidos ya cargados (para las pruebas y el guardado). */
  personajesListos(this: WebGLDesign3D): Promise<void> { return Promise.all([...this.cargasPersonajes]).then(() => undefined); },

  /** Abre el taller con un personaje de la biblioteca (o uno nuevo con ese cuerpo). */
  abrirTaller(this: WebGLDesign3D, p: Pieza | null, nombre: string, base: BaseCuerpo = 'hombre'): boolean {
    if (!this.editarElemento(p, nombre || p?.nombre || 'Personaje', 'personaje')) return false;
    // el maniquí de cápsulas de la 3.37 no vuelve: el cuerpo ahora es otro
    for (const r of this.strokes.filter((s) => s.maniqui)) this.removeStrokeRecord(r);
    let rec = this.strokes.find((s) => s.personajeDatos) ?? null;
    if (!rec) {
      rec = this.registroDeItem({ ...itemPersonaje({ ...personajeNuevo(base), poseFabrica: 'parado' }), id: '', layerId: this.activeLayerId() });
      if (rec) this.addStrokeRecord(rec);
    }
    this.taller = { rec, lineas: false, vista: 25, modo: 'dibujar', control: null, encima: null, fantasma: false,
      pincel: pincelGuardado(), cuadro: 1, reproduciendo: false, capaActiva: null, nuevaPieza: { grosor: 0.004, suave: 0.4, color: '#5f6f82' } };
    this.undoStack = []; this.redoStack = [];
    this.vistaPersonaje(25);
    this.publishObjects();
    window.dispatchEvent(new Event('low3d:taller'));
    window.dispatchEvent(new Event('low3d:history'));
    this.avisar('Taller de personaje: «Dibujar» pega los trazos al cuerpo · «Posar» agarra una parte y la mueve · «Esculpir» modela la piel · «Guardar» lo lleva a la biblioteca');
    return true;
  },
  setModoTaller(this: WebGLDesign3D, m: ModoTaller): void {
    const t = this.taller; if (!t) return;
    t.modo = m; t.encima = null;
    if (!posando(m)) t.control = null;
    if (this.anilloPincel) this.anilloPincel.visible = false;
    window.dispatchEvent(new Event('low3d:taller'));
  },
  setPincelEscultura(this: WebGLDesign3D, p: Partial<PincelTaller>): void {
    const t = this.taller; if (!t) return;
    t.pincel = pincelValido({ ...t.pincel, ...p }, t.pincel);
    try { localStorage.setItem('low3d:pincel-escultura', JSON.stringify(t.pincel)); } catch { /* sin almacenamiento */ }
    if (this.anilloPincel?.visible) this.anilloPincel.scale.setScalar(t.pincel.radio);
    this.colorAnillo();
    window.dispatchEvent(new Event('low3d:taller'));
  },
  /** las curvas de caída y las partes para el panel */
  listasModelado(this: WebGLDesign3D): { caidas: { id: CaidaPincel; nombre: string; ayuda: string }[]; partes: { id: string; nombre: string }[] } {
    return { caidas: CAIDAS.map((c) => ({ ...c })), partes: PARTES_MASCARA.map((x) => ({ id: x.id, nombre: x.nombre })) };
  },

  /* ── LA MÁSCARA, LAS PIEZAS, LAS CAPAS Y LOS FILTROS (v3.41) ── */
  /** Cada cambio de la máscara es un paso de Ctrl+Z (no está en los datos del personaje). */
  conMascara(this: WebGLDesign3D, hacer: (x: Personaje3D) => void): void {
    const inst = this.personajeDelTaller(); if (!inst) return;
    const antes = inst.copiaMascara(); hacer(inst); const despues = inst.copiaMascara();
    if (antes.some((v, i) => v !== despues[i])) this.pushCmd({ undo: () => this.ponerMascaraTaller(antes), redo: () => this.ponerMascaraTaller(despues) });
    window.dispatchEvent(new Event('low3d:taller'));
  },
  ponerMascaraTaller(this: WebGLDesign3D, m: Float32Array): void { this.personajeDelTaller()?.ponerMascara(m); window.dispatchEvent(new Event('low3d:taller')); },
  mascaraTaller(this: WebGLDesign3D, op: 'invertir' | 'limpiar' | 'crecer' | 'achicar' | 'suavizar' | 'afilar'): void {
    this.conMascara((x) => {
      if (op === 'invertir') x.invertirMascara(); else if (op === 'limpiar') x.limpiarMascara();
      else if (op === 'crecer' || op === 'achicar') x.crecerMascara(op === 'crecer' ? 1 : -1); else x.suavizarMascara(op === 'afilar');
    });
  },
  mascaraParteTaller(this: WebGLDesign3D, parte: string, modo: 'poner' | 'sumar' | 'quitar'): void { this.conMascara((x) => { x.mascaraDeParte(parte, modo); }); },
  setNuevaPieza(this: WebGLDesign3D, c: Partial<{ grosor: number; suave: number; color: string }>): void {
    const t = this.taller; if (!t) return;
    t.nuevaPieza = { grosor: Math.max(0.0003, Math.min(0.06, Number(c.grosor ?? t.nuevaPieza.grosor) || 0.004)), suave: Math.max(0, Math.min(1, Number(c.suave ?? t.nuevaPieza.suave))),
      color: typeof c.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color : t.nuevaPieza.color };
    window.dispatchEvent(new Event('low3d:taller'));
  },
  /** LEVANTAR UNA PIEZA de lo enmascarado: ropa, pelo, armadura. Un paso de Ctrl+Z (que también devuelve la máscara). */
  extraerPiezaTaller(this: WebGLDesign3D, nombre?: string): string | null {
    const t = this.taller, inst = this.personajeDelTaller(); if (!t || !inst) return null;
    if (!inst.hayMascara) { this.avisar('Primero pintá con la Máscara (M) dónde va la pieza, o elegí una parte del cuerpo'); return null; }
    const mAntes = inst.copiaMascara(), antes = inst.aDatos(), foto = this.fotoHuesos();
    const id = inst.extraerPieza({ nombre, ...t.nuevaPieza });
    this.seguirHuesos(foto);
    if (!id) { this.avisar('La máscara es muy chica para levantar una pieza: pintá un poco más'); return null; }
    const despues = inst.aDatos();
    this.pushCmd({ undo: () => { this.volverPersonaje(antes); this.ponerMascaraTaller(mAntes); }, redo: () => { this.volverPersonaje(despues); this.personajeDelTaller()?.limpiarMascara(); } });
    window.dispatchEvent(new Event('low3d:taller'));
    return id;
  },
  verPiezaTaller(this: WebGLDesign3D, id: string, c: Partial<Omit<PiezaPersonaje, 'id' | 'mascara'>>): void { this.enVivo((x) => x.cambiarPieza(id, c)); },
  piezaTaller(this: WebGLDesign3D, id: string, c: Partial<Omit<PiezaPersonaje, 'id' | 'mascara'>>): boolean { return this.cambiarPersonaje((x) => x.cambiarPieza(id, c)); },
  borrarPiezaTaller(this: WebGLDesign3D, id: string): boolean { return this.cambiarPersonaje((x) => x.borrarPieza(id)); },
  nuevaCapaTaller(this: WebGLDesign3D): string | null {
    const t = this.taller; let id: string | null = null;
    this.cambiarPersonaje((x) => { id = x.nuevaCapa(); });
    if (t && id) { t.capaActiva = id; window.dispatchEvent(new Event('low3d:taller')); }
    return id;
  },
  activarCapaTaller(this: WebGLDesign3D, id: string | null): void { const t = this.taller; if (!t) return; t.capaActiva = id; window.dispatchEvent(new Event('low3d:taller')); },
  verFuerzaCapa(this: WebGLDesign3D, id: string, f: number): void { this.enVivo((x) => x.fuerzaCapa(id, f)); },
  renombrarCapaTaller(this: WebGLDesign3D, id: string, nombre: string): boolean { return this.cambiarPersonaje((x) => x.renombrarCapa(id, nombre)); },
  quitarCapaTaller(this: WebGLDesign3D, id: string, fusionar = false): boolean {
    const t = this.taller; if (t?.capaActiva === id) t.capaActiva = null;
    return this.cambiarPersonaje((x) => x.quitarCapa(id, fusionar));
  },
  filtroTaller(this: WebGLDesign3D, tipo: FiltroEscultura, intensidad: number): boolean { return this.cambiarPersonaje((x) => x.filtro(tipo, intensidad)); },
  /** F / Shift+F: empezar a cambiar el tamaño o la fuerza con el mouse (clic o Enter: listo; Esc: como estaba). */
  ajustarPincel(this: WebGLDesign3D, tipo: 'radio' | 'fuerza'): void {
    const t = this.taller; if (!t) return;
    this.ajustePincel = { tipo, x0: this.ultimoPuntero.x, v0: tipo === 'radio' ? t.pincel.radio : t.pincel.fuerza };
    this.avisar((tipo === 'radio' ? 'Tamaño' : 'Fuerza') + ' del pincel: mové el mouse a los costados · clic o Enter: listo · Esc: como estaba');
  },
  ajustandoPincel(this: WebGLDesign3D): boolean { return !!this.ajustePincel; },
  moverAjustePincel(this: WebGLDesign3D, x: number): void {
    const a = this.ajustePincel; if (!a) return;
    const d = x - a.x0;
    this.setPincelEscultura(a.tipo === 'radio' ? { radio: a.v0 * Math.exp(d / 160) } : { fuerza: a.v0 + d / 300 });
  },
  terminarAjustePincel(this: WebGLDesign3D, cancelar: boolean): void {
    const a = this.ajustePincel; if (!a) return;
    this.ajustePincel = null;
    if (cancelar) this.setPincelEscultura(a.tipo === 'radio' ? { radio: a.v0 } : { fuerza: a.v0 });
  },
  /** Elegir qué articulación se ajusta con los botones (sin arrastrar). */
  setControlTaller(this: WebGLDesign3D, c: string | null): void { if (this.taller) { this.taller.control = c; window.dispatchEvent(new Event('low3d:taller')); } },

  /* ── los trazos pegados siguen a sus huesos ── */
  /** Dónde está cada hueso con trazos pegados (y cada uno de esos trazos). */
  fotoHuesos(this: WebGLDesign3D): FotoHuesos {
    const inst = this.personajeDelTaller(), out: FotoHuesos = new Map();
    if (!inst) return out;
    inst.raiz.updateMatrixWorld(true);
    for (const r of this.strokes) {
      if (r.personajeDatos || !r.parte) continue;
      const b = inst.huesos.get(r.parte); if (!b) continue;
      r.object.updateMatrixWorld(true);
      out.set(r, { hueso: b, b0: b.matrixWorld.clone(), m0: r.object.matrixWorld.clone() });
    }
    return out;
  },
  /** Cada trazo pegado va adonde fue su hueso (desde la foto: sin acumular error). */
  seguirHuesos(this: WebGLDesign3D, foto: FotoHuesos): void {
    const M = new THREE.Matrix4(), inv = new THREE.Matrix4();
    for (const [r, f] of foto) {
      M.copy(f.hueso.matrixWorld).multiply(inv.copy(f.b0).invert()).multiply(f.m0);
      if (r.object.parent) { r.object.parent.updateMatrixWorld(true); M.premultiply(inv.copy(r.object.parent.matrixWorld).invert()); }
      M.decompose(r.object.position, r.object.quaternion, r.object.scale);
      r.object.updateMatrixWorld(true);
    }
  },
  /** Un cambio del personaje = un paso de Ctrl+Z; los trazos pegados lo siguen. */
  cambiarPersonaje(this: WebGLDesign3D, hacer: (p: Personaje3D) => void, esPose = false): boolean {
    const inst = this.personajeDelTaller(); if (!inst) return false;
    const antes = inst.aDatos(), foto = this.fotoHuesos();
    hacer(inst);
    if (esPose) this.claveAutomatica(inst);
    this.seguirHuesos(foto);
    const despues = inst.aDatos();
    window.dispatchEvent(new Event('low3d:taller'));
    if (JSON.stringify(antes) === JSON.stringify(despues)) return false;
    this.pushCmd({ undo: () => this.volverPersonaje(antes), redo: () => this.volverPersonaje(despues) });
    return true;
  },
  volverPersonaje(this: WebGLDesign3D, d: PersonajeDatos): void {
    const rec = this.taller?.rec, inst = this.personajeDelTaller();
    if (!rec || !inst) return;
    const foto = this.fotoHuesos();
    if (d.base !== inst.datos.base || (d.definicion ?? 0) !== (inst.datos.definicion ?? 0)) { this.reemplazarCuerpo(rec, d); }
    else inst.ponerDatos(d);
    this.seguirHuesos(foto);
    window.dispatchEvent(new Event('low3d:taller'));
  },
  /** Otro cuerpo (hombre, mujer, maniquí) con la misma pose y proporciones. */
  reemplazarCuerpo(this: WebGLDesign3D, rec: StrokeRecord, d: PersonajeDatos): void {
    const viejo = rec.personaje;
    if (viejo) { rec.object.remove(viejo.raiz); viejo.liberar(); }
    rec.personaje = null; rec.personajeDatos = personajeValido(d);
    this.ponerCuerpo(rec);
  },
  setProporciones(this: WebGLDesign3D, p: Partial<Proporciones>): boolean { return this.cambiarPersonaje((x) => x.ponerProp(p)); },
  /** Mientras se arrastra un deslizador: se ve al instante, sin pasos de Ctrl+Z. */
  verProporciones(this: WebGLDesign3D, p: Partial<Proporciones>): void {
    const inst = this.personajeDelTaller(); if (!inst) return;
    if (!this.cambioVivo) this.cambioVivo = { antes: inst.aDatos(), base: this.fotoHuesos() };
    inst.ponerProp(p); this.seguirHuesos(this.cambioVivo.base);
    window.dispatchEvent(new Event('low3d:taller'));
  },
  /** Al soltar el deslizador: UN paso de Ctrl+Z desde como estaba. */
  confirmarProporciones(this: WebGLDesign3D): void {
    const v = this.cambioVivo, inst = this.personajeDelTaller(); this.cambioVivo = null;
    if (!v || !inst) return;
    const antes = v.antes, despues = inst.aDatos();
    if (JSON.stringify(antes) !== JSON.stringify(despues)) this.pushCmd({ undo: () => this.volverPersonaje(antes), redo: () => this.volverPersonaje(despues) });
  },
  ponerPose(this: WebGLDesign3D, id: string | null): boolean {
    const p = id ? posesDeFabrica().find((x) => x.id === id) ?? null : null;
    if (id && !p) return false;
    return this.cambiarPersonaje((x) => x.ponerPoseDeFabrica(p), true);
  },
  posesDelTaller(this: WebGLDesign3D): { id: string; nombre: string }[] { return posesDeFabrica().map((p) => ({ id: p.id, nombre: p.nombre })); },
  enderezarControl(this: WebGLDesign3D): boolean { const c = this.taller?.control; return !!c && this.cambiarPersonaje((x) => x.enderezar(c), true); },
  copiarControlAlOtroLado(this: WebGLDesign3D): boolean { const c = this.taller?.control; return !!c && this.cambiarPersonaje((x) => x.copiarAlOtroLado(c), true); },
  espejarPose(this: WebGLDesign3D): boolean { return this.cambiarPersonaje((x) => x.espejarPose(), true); },

  /* ── EL AJUSTE FINO, LA CARA, LA CONTEXTURA, LOS HOMBROS ── */
  /** Mientras se arrastra un deslizador: se ve al instante; al soltar, UN paso de Ctrl+Z. */
  enVivo(this: WebGLDesign3D, hacer: (p: Personaje3D) => void): void {
    const inst = this.personajeDelTaller(); if (!inst) return;
    if (!this.cambioVivo) this.cambioVivo = { antes: inst.aDatos(), base: this.fotoHuesos() };
    hacer(inst); this.seguirHuesos(this.cambioVivo.base);
    window.dispatchEvent(new Event('low3d:taller'));
  },
  /** Al soltar: con actuación, la pose (o el gesto) queda como clave en este cuadro. */
  confirmarVivo(this: WebGLDesign3D, esPose = true): void {
    const v = this.cambioVivo, inst = this.personajeDelTaller(); this.cambioVivo = null;
    if (!v || !inst) return;
    if (esPose) this.claveAutomatica(inst);
    const antes = v.antes, despues = inst.aDatos();
    if (JSON.stringify(antes) !== JSON.stringify(despues)) this.pushCmd({ undo: () => this.volverPersonaje(antes), redo: () => this.volverPersonaje(despues) });
    window.dispatchEvent(new Event('low3d:taller'));
  },
  verDialTaller(this: WebGLDesign3D, eje: string, grados: number): void { const c = this.taller?.control; if (c) this.enVivo((x) => x.ponerDial(c, eje, grados)); },
  verCaraTaller(this: WebGLDesign3D, c: Partial<Cara>): void { this.enVivo((x) => x.ponerCara({ ...CARA_NEUTRA, ...x.datos.cara, ...c })); },
  verFormaTaller(this: WebGLDesign3D, f: Partial<Forma>): void {
    this.enVivo((x) => { const a = x.datos.forma; x.ponerForma({ peso: a?.peso ?? 0, musculo: a?.musculo ?? 0, ...f, rostro: {...a?.rostro,...f.rostro}, grosor: { ...a?.grosor, ...f.grosor } }); });
  },
  expresionTaller(this: WebGLDesign3D, id: string): boolean {
    const e = [...EXPRESIONES, ...VISEMAS].find((x) => x.id === id); if (!e) return false;
    // los visemas cambian sólo la boca (los ojos y las cejas quedan como estaban)
    const esVisema = VISEMAS.some((x) => x.id === id);
    return this.cambiarPersonaje((x) => x.ponerCara(esVisema ? { ...CARA_NEUTRA, ...x.datos.cara, boca: 0, ancho: 0, lengua: 0, punta: 0, sello: id === "M" ? 0.8 : 0, ...e.cara } : { ...CARA_NEUTRA, ...e.cara }), true);
  },
  expresionesTaller(this: WebGLDesign3D): { expresiones: { id: string; nombre: string }[]; visemas: { id: string; nombre: string }[]; contexturas: { id: string; nombre: string }[] } {
    return { expresiones: EXPRESIONES.map((x) => ({ id: x.id, nombre: x.nombre })), visemas: VISEMAS.map((x) => ({ id: x.id, nombre: x.nombre })),
      contexturas: CONTEXTURAS.map((x) => ({ id: x.id, nombre: x.nombre })) };
  },
  contexturaTaller(this: WebGLDesign3D, id: string): boolean {
    const c = CONTEXTURAS.find((x) => x.id === id); if (!c) return false;
    return this.cambiarPersonaje((x) => x.ponerForma({ ...c.forma, rostro: x.datos.forma?.rostro }));
  },
  verManoTaller(this: WebGLDesign3D, lado: 'l' | 'r', m: Partial<{ cerrar: number; indice: number; pulgar: number }>): void { this.enVivo((x) => x.ponerMano(lado, m)); },
  manoTaller(this: WebGLDesign3D, lado: 'l' | 'r', id: string): boolean {
    const p = Personaje3D.MANOS.find((x) => x.id === id); if (!p) return false;
    return this.cambiarPersonaje((x) => x.ponerMano(lado, p.m), true);
  },
  manosDeFabrica(this: WebGLDesign3D): { id: string; nombre: string }[] { return Personaje3D.MANOS.map((x) => ({ id: x.id, nombre: x.nombre })); },
  setHombrosAuto(this: WebGLDesign3D, on: boolean): void { const inst = this.personajeDelTaller(); if (inst) inst.hombrosAuto = on; window.dispatchEvent(new Event('low3d:taller')); },

  /* ── LA ACTUACIÓN (poses clave por cuadro) ── */
  /** Con la actuación empezada, cada cambio de pose deja clave en el cuadro de ahora. */
  claveAutomatica(this: WebGLDesign3D, inst: Personaje3D): void {
    const t = this.taller;
    if (t && inst.datos.actuacion?.claves.length) inst.claveAqui(t.cuadro);
  },
  /** Ir a un cuadro: el cuerpo toma la pose de ese cuadro (y los trazos lo siguen). */
  setCuadroTaller(this: WebGLDesign3D, f: number): void {
    const t = this.taller, inst = this.personajeDelTaller(); if (!t) return;
    t.cuadro = Math.max(1, Math.min(inst?.datos.actuacion?.cuadros ?? 10000, Math.round(f)));
    if (inst) { const foto = this.fotoHuesos(); if (inst.irACuadro(t.cuadro)) this.seguirHuesos(foto); }
    window.dispatchEvent(new Event('low3d:taller'));
  },
  claveTaller(this: WebGLDesign3D): boolean { const t = this.taller; return !!t && this.cambiarPersonaje((x) => x.claveAqui(t.cuadro)); },
  quitarClaveTaller(this: WebGLDesign3D): boolean { const t = this.taller; return !!t && this.cambiarPersonaje((x) => x.quitarClave(t.cuadro)); },
  setCuadrosActuacion(this: WebGLDesign3D, n: number): boolean { return this.cambiarPersonaje((x) => x.ponerCuadros(n)); },
  /** Una animación de la biblioteca en la actuación, desde el cuadro de ahora. */
  async ponerAnimacionTaller(this: WebGLDesign3D, id: string, fps: number, vel = 1): Promise<number> {
    await cargarAnimaciones();
    const t = this.taller; if (!t) return 0;
    let n = 0;
    this.cambiarPersonaje((x) => { n = x.ponerAnimacion(id, t.cuadro, Math.max(1, fps), vel); });
    window.dispatchEvent(new Event('low3d:taller'));
    return n;
  },
  animacionesDelTaller(this: WebGLDesign3D): { id: string; nombre: string; segundos: number; bucle: boolean }[] {
    return animacionesDeFabrica().map((c) => ({ id: c.id, nombre: c.nombre, segundos: c.segundos, bucle: c.bucle }));
  },
  /** Reproducir la actuación en bucle (a los cuadros por segundo de la escena del 2D). */
  reproducirTaller(this: WebGLDesign3D, on: boolean, fps = 24): void {
    const t = this.taller; if (!t) return;
    t.reproduciendo = on;
    if (this.playTaller) { cancelAnimationFrame(this.playTaller); this.playTaller = 0; }
    if (on) {
      let ultimo = performance.now();
      const paso = (ahora: number) => {
        const tt = this.taller, inst = this.personajeDelTaller();
        if (!tt || !tt.reproduciendo || !inst) { this.playTaller = 0; return; }
        if (ahora - ultimo >= 1000 / Math.max(1, fps)) {
          ultimo = ahora;
          const n = inst.datos.actuacion?.cuadros ?? 24;
          this.setCuadroTaller(tt.cuadro >= n ? 1 : tt.cuadro + 1);
        }
        this.playTaller = requestAnimationFrame(paso);
      };
      this.playTaller = requestAnimationFrame(paso);
    }
    window.dispatchEvent(new Event('low3d:taller'));
  },
  /** LA ACTUACIÓN PARA ROTOSCOPIAR: cada cuadro, el personaje (y lo dibujado
   *  encima) desde la cámara de ahora, con fondo transparente, del tamaño pedido. */
  async actuacionRender(this: WebGLDesign3D, W: number, H: number, progreso?: (hechos: number, total: number) => void): Promise<{ cuadro: number; png: string }[]> {
    const t = this.taller, inst = this.personajeDelTaller();
    if (!t || !inst || !(W > 0) || !(H > 0)) return [];
    this.detachRig();
    const n = inst.datos.actuacion?.claves.length ? inst.datos.actuacion.cuadros : 1, volver = t.cuadro;
    const src = this.camera as THREE.PerspectiveCamera & THREE.OrthographicCamera;
    const cam = src.clone();
    if ((cam as THREE.PerspectiveCamera).isPerspectiveCamera) (cam as THREE.PerspectiveCamera).aspect = W / H;
    else { const o = cam as THREE.OrthographicCamera, h = (o.top - o.bottom) / 2, c = (o.left + o.right) / 2; o.left = c - h * W / H; o.right = c + h * W / H; }
    cam.updateProjectionMatrix();
    const antes = new Map<THREE.Object3D, boolean>();
    for (const o of this.scene.children) { antes.set(o, o.visible); o.visible = o === this.strokesGroup || (o as THREE.Light).isLight === true; }
    const fondo = this.scene.background, niebla = this.scene.fog;
    this.scene.background = null; this.scene.fog = null;
    const lineas = this.lineasEl?.style.display;
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    const out: { cuadro: number; png: string }[] = [];
    try {
      r.setPixelRatio(1); r.setSize(W, H, false); r.setClearColor(0x000000, 0);
      r.outputColorSpace = this.renderer.outputColorSpace; r.toneMapping = this.renderer.toneMapping; r.toneMappingExposure = this.renderer.toneMappingExposure;
      for (let f = 1; f <= n; f++) {
        const foto = this.fotoHuesos();
        if (inst.irACuadro(f)) this.seguirHuesos(foto);
        r.render(this.scene, cam);
        out.push({ cuadro: f, png: r.domElement.toDataURL('image/png') });
        progreso?.(f, n);
        if (f % 2 === 0) await new Promise((ok) => setTimeout(ok, 0));
      }
    } finally {
      r.dispose(); r.forceContextLoss();
      for (const [o, v] of antes) o.visible = v;
      this.scene.background = fondo; this.scene.fog = niebla;
      if (lineas !== undefined && this.lineasEl) this.lineasEl.style.display = lineas;
      this.setCuadroTaller(volver);
    }
    return out;
  },
  /** Los personajes de la ESCENA con actuación, en ese cuadro (la toma los muestra y los manda así). */
  personajesEnCuadro(this: WebGLDesign3D, f: number): void {
    for (const r of this.strokes) if (r.personaje?.datos.actuacion?.claves.length) r.personaje.irACuadro(f);
  },

  /* ── LA DEFINICIÓN: más malla para esculpir ── */
  /** Cambiar la definición de la piel (0 la que viene, 1 ×4, 2 ×16). La
   *  escultura pasa; un paso de Ctrl+Z. La primera vez tarda (se subdivide). */
  setDefinicionTaller(this: WebGLDesign3D, nivel: number): boolean {
    const rec = this.taller?.rec, inst = this.personajeDelTaller();
    if (!rec || !inst || (inst.datos.definicion ?? 0) === nivel) return false;
    const antes = inst.aDatos(), despues = inst.conDefinicion(nivel), foto = this.fotoHuesos();
    this.reemplazarCuerpo(rec, despues);
    this.seguirHuesos(foto);
    this.pushCmd({ undo: () => this.volverPersonaje(antes), redo: () => this.volverPersonaje(despues) });
    window.dispatchEvent(new Event('low3d:taller'));
    return true;
  },
  setPiesEnElPiso(this: WebGLDesign3D, on: boolean): boolean { return this.cambiarPersonaje((x) => x.ponerPies(on)); },
  setColorPersonaje(this: WebGLDesign3D, c: string): boolean { return this.cambiarPersonaje((x) => x.ponerColor(c)); },
  sinEscultura(this: WebGLDesign3D): boolean { return this.cambiarPersonaje((x) => x.sinEscultura()); },
  /** Cambiar de cuerpo: la escultura no pasa (es de otra piel). Un paso de Ctrl+Z. */
  cambiarCuerpo(this: WebGLDesign3D, base: BaseCuerpo): boolean {
    const rec = this.taller?.rec, inst = this.personajeDelTaller();
    if (!rec || !inst || inst.datos.base === base) return false;
    const antes = inst.aDatos(), despues = { ...antes, base, escultura: undefined };
    const foto = this.fotoHuesos();
    const cambiar = () => {
      this.reemplazarCuerpo(rec, despues);
      this.seguirHuesos(foto);
      this.pushCmd({ undo: () => this.volverPersonaje(antes), redo: () => this.volverPersonaje(despues) });
      window.dispatchEvent(new Event('low3d:taller'));
    };
    if (cuerpoListo(base)) cambiar();
    else { const p = cargarCuerpo(base).then(cambiar, () => this.avisar('No se pudo cargar ese cuerpo')); this.cargasPersonajes.add(p); p.finally(() => this.cargasPersonajes.delete(p)); }
    return true;
  },
  /** El personaje transparente, para ver el dibujo solo (sigue siendo apoyo). */
  setPersonajeFantasma(this: WebGLDesign3D, on: boolean): void {
    const t = this.taller, inst = this.personajeDelTaller(); if (!t) return;
    t.fantasma = on;
    if (inst) for (const m of inst.mallas) {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (on) mat.userData.opBase = 0.22; else delete mat.userData.opBase;
      mat.depthWrite = !on;
    }
    this.applyLayerStyles();
    window.dispatchEvent(new Event('low3d:taller'));
  },

  /** El cuerpo de un registro de personaje: ya, si está cargado; si no, cuando llegue. */
  ponerCuerpo(this: WebGLDesign3D, rec: StrokeRecord): void {
    const d = rec.personajeDatos; if (!d) return;
    const armar = () => {
      if (rec.personaje || rec.personajeDatos !== d) return;
      const inst = new Personaje3D(d);
      rec.personaje = inst; rec.personajeDatos = inst.datos;
      rec.object.add(inst.raiz);
      if (this.taller?.fantasma && this.taller.rec === rec) this.setPersonajeFantasma(true);
      this.applyLayerStyles();
      if (this.taller?.rec === rec) { this.vistaPersonaje(this.taller.vista); window.dispatchEvent(new Event('low3d:taller')); }
    };
    if (cuerpoListo(d.base) && (!d.poseFabrica || posesDeFabrica().length)) { armar(); return; }
    const p = Promise.all([cargarCuerpo(d.base), cargarPoses()]).then(armar, () => this.avisar('No se pudo cargar el cuerpo del personaje'));
    this.cargasPersonajes.add(p); p.finally(() => this.cargasPersonajes.delete(p));
  },

  /* ── posar y esculpir con el mouse ── */
  tocarPersonaje(this: WebGLDesign3D): THREE.Intersection | null {
    const inst = this.personajeDelTaller(); if (!inst) return null;
    this.raycaster.setFromCamera(this.pointer, this.camera as THREE.Camera);
    return this.raycaster.intersectObjects(inst.mallas, false)[0] ?? null;
  },
  /** Los agarres de la marioneta en pantalla: manos, pies y la cadera. */
  agarresMarioneta(this: WebGLDesign3D, inst: Personaje3D): { c: string; x: number; y: number; p: THREE.Vector3 }[] {
    const out: { c: string; x: number; y: number; p: THREE.Vector3 }[] = [];
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight, cam = this.camera as THREE.Camera;
    for (const c of [...Object.keys(Personaje3D.EXTREMOS), 'cadera', 'clavicle_l', 'clavicle_r']) {
      const p = c === 'cadera' ? inst.cadera() : /^clavicle_/.test(c) ? inst.articulacion('upperarm_' + c.slice(-1)) : inst.articulacion(c);
      if (!p) continue;
      const v = p.clone().project(cam);
      if (v.z > 1) continue;
      out.push({ c, x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H, p });
    }
    return out;
  },
  agarreBajo(this: WebGLDesign3D, e: PointerEvent, inst: Personaje3D): { c: string; p: THREE.Vector3 } | null {
    const r = this.canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let mejor: { c: string; p: THREE.Vector3 } | null = null, md = 11 * 11;
    for (const a of this.agarresMarioneta(inst)) { const d = (a.x - x) ** 2 + (a.y - y) ** 2; if (d < md) { md = d; mejor = a; } }
    return mejor;
  },
  tallerApretar(this: WebGLDesign3D, e: PointerEvent): void {
    const t = this.taller, inst = this.personajeDelTaller();
    if (!t || !inst) return;
    if (t.reproduciendo) this.reproducirTaller(false);
    // la MARIONETA: los agarres de manos, pies y cadera ganan sobre la piel
    const ag = posando(t.modo) ? this.agarreBajo(e, inst) : null;
    if (ag) {
      const haciaCam0 = (this.camera as THREE.Camera).getWorldDirection(new THREE.Vector3()).negate();
      const plano = new THREE.Plane().setFromNormalAndCoplanarPoint(haciaCam0, ag.p);
      const comun = { plano, base: this.fotoHuesos(), antes: inst.aDatos(), pose: JSON.parse(JSON.stringify(inst.datos.pose)), raiz: inst.datos.raiz?.slice() };
      t.control = ag.c === 'cadera' ? 'pelvis' : ag.c;
      if (/^clavicle_/.test(ag.c)) this.gestoTaller = { tipo: 'posar', control: ag.c, ...comun, sx: e.clientX, sy: e.clientY };
      else if (ag.c === 'cadera') {
        this.raycaster.setFromCamera(this.pointer, this.camera as THREE.Camera);
        const desde = new THREE.Vector3();
        if (!this.raycaster.ray.intersectPlane(plano, desde)) return;
        this.gestoTaller = { tipo: 'cadera', ...comun, desde, cadera: ag.p.clone(), pies: { l: inst.articulacion('foot_l')!, r: inst.articulacion('foot_r')! } };
      } else this.gestoTaller = { tipo: 'extremo', control: ag.c, ...comun };
      this.activePointerId = e.pointerId;
      this.mode = 'taller';
      this.controls.enabled = false;
      try { this.canvas.setPointerCapture(e.pointerId); } catch { /* noop */ }
      window.dispatchEvent(new Event('low3d:taller'));
      return;
    }
    const h = this.tocarPersonaje();
    if (!h) { if (posando(t.modo) && t.control) { t.control = null; window.dispatchEvent(new Event('low3d:taller')); } return; }
    const haciaCam = (this.camera as THREE.Camera).getWorldDirection(new THREE.Vector3()).negate();
    if (posando(t.modo)) {
      const hueso = inst.huesoDeCara(h.object, h.face), c = hueso ? controlDeHueso(hueso) : null, tip = c ? inst.punta(c) : null;
      if (!c || !tip) return;
      t.control = c;
      this.gestoTaller = { tipo: 'posar', control: c, plano: new THREE.Plane().setFromNormalAndCoplanarPoint(haciaCam, tip), base: this.fotoHuesos(), antes: inst.aDatos(),
        sx: e.clientX, sy: e.clientY, pose: JSON.parse(JSON.stringify(inst.datos.pose)), raiz: inst.datos.raiz?.slice() };
    } else {
      this.leerToque(e);
      const p = t.pincel, punto = h.object.userData.pieza ? inst.puntoDePiel(h) ?? h.point : h.point, n = this.normalDeToque(h);
      inst.capaActiva = t.capaActiva && inst.datos.capas?.some((c) => c.id === t.capaActiva) ? t.capaActiva : null;
      inst.dureza = p.dureza; inst.caida = p.caida; inst.frente = p.soloFrente ? haciaCam.clone() : null; inst.direccion = null;
      inst.empezarTrazo();
      const tipo = this.toqueMods.shift ? 'suavizar' : p.tipo;
      this.gestoTaller = { tipo: 'esculpir', antes: inst.aDatos(), ultimo: punto.clone(), plano: new THREE.Plane().setFromNormalAndCoplanarPoint(haciaCam, punto),
        pluma: { x: e.clientX, y: e.clientY }, resto: 0, mascaraAntes: p.tipo === 'mascara' ? inst.copiaMascara() : null,
        gancho: tipo === 'gancho' ? punto.clone() : null, piezasHace: performance.now() };
      if (tipo === 'tirar') inst.empezarTirar(punto, p.radio);
      else if (tipo !== 'gancho') this.toquePincel(inst, punto, n);
      this.moverAnilloEn(punto, n);
    }
    this.activePointerId = e.pointerId;
    this.mode = 'taller';
    this.controls.enabled = false;
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* noop */ }
    window.dispatchEvent(new Event('low3d:taller'));
  },
  /** COMO UN ARMAZÓN DE STOP MOTION: el giro es proporcional a lo arrastrado
   *  (0,45° por píxel; con Shift, 0,1°: los movimientos sutiles). La punta del
   *  control va hacia donde se arrastra; si se arrastra a lo largo del hueso, se
   *  inclina hacia la cámara o lejos de ella. Alt: gira sobre su largo. El codo y
   *  la rodilla se doblan según hacia dónde se mueve su punta en la pantalla. */
  girarArrastrando(this: WebGLDesign3D, inst: Personaje3D, c: string, dx: number, dy: number, fino: boolean, sobreSi: boolean): void {
    const sens = fino ? 0.1 : 0.45, cam = this.camera as THREE.Camera;
    const der = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize(), arriba = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize();
    const vista = cam.getWorldDirection(new THREE.Vector3());
    if (sobreSi) { inst.girarSobreSi(c, dx * sens); return; }
    const piv = inst.articulacion(c), tip = inst.punta(c);
    if (!piv || !tip) return;
    const r = tip.sub(piv).normalize();
    if (inst.esBisagra(c)) {
      const h = inst.ejeDeBisagra(c)!, tan = h.clone().cross(r);            // hacia dónde va la punta al doblar
      const t2 = new THREE.Vector2(tan.dot(der), -tan.dot(arriba));
      const k = t2.length() > 0.2 ? (dx * t2.x + dy * t2.y) / t2.length() : -dy;   // de frente: arrastrar hacia arriba dobla
      inst.doblarPor(c, k * sens);
      return;
    }
    const d = der.clone().multiplyScalar(dx).addScaledVector(arriba, -dy);
    const largo = d.length(); if (largo < 0.5) return;
    d.normalize();
    const perp = r.clone().cross(d), wPerp = Math.min(1, perp.length());
    const eje = perp.multiplyScalar(1).add(d.clone().cross(vista).multiplyScalar(1 - wPerp));
    inst.girarPor(c, eje, largo * sens);
  },
  leerToque(this: WebGLDesign3D, e: PointerEvent): void {
    this.toqueMods = { presion: e.pointerType === 'pen' && e.pressure > 0 ? Math.max(0.05, e.pressure) : 1, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
  },
  normalDeToque(this: WebGLDesign3D, h: THREE.Intersection): THREE.Vector3 {
    return h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize() : new THREE.Vector3(0, 0, 1);
  },
  /** UN TOQUE del pincel en un punto de la piel. El espaciado decide cuántos: la
   *  fuerza se reparte para que el resultado no dependa de él. */
  toquePincel(this: WebGLDesign3D, inst: Personaje3D, punto: THREE.Vector3, n: THREE.Vector3): void {
    const p = this.taller!.pincel, m = this.toqueMods;
    const radio = p.presionTamano ? p.radio * (0.25 + 0.75 * m.presion) : p.radio;
    const fuerza = p.fuerza * m.presion * Math.min(2, p.espaciado / 0.2), signo = m.ctrl ? -1 : 1, s = p.simetria;
    const tipo = m.shift && p.tipo !== 'mascara' ? 'suavizar' : p.tipo;
    inst.dureza = p.dureza; inst.caida = p.caida;
    switch (tipo) {
      case 'dibujar': inst.dibujar(punto, radio, fuerza, signo, s); break;
      case 'arcilla': inst.arcilla(punto, radio, fuerza, signo, s); break;
      case 'capa': inst.capa(punto, radio, p.fuerza * m.presion, signo, s); break;
      case 'inflar': case 'desinflar': inst.inflar(punto, radio, fuerza, (tipo === 'inflar' ? 1 : -1) * signo, s); break;
      case 'surco': inst.pellizcar(punto, radio, fuerza, s, signo); break;
      case 'pellizcar': inst.pellizcar(punto, radio, fuerza, s); break;
      case 'suavizar': inst.suavizar(punto, radio, fuerza, s); break;
      case 'aplanar': inst.aplanar(punto, n, radio, fuerza, s); break;
      case 'raspar': inst.raspar(punto, radio, fuerza, signo, s); break;
      case 'empujar': inst.empujar(punto, radio, fuerza, s); break;
      case 'mascara': inst.pintarMascara(punto, radio, fuerza, signo, s, m.shift); break;
      default: break;
    }
  },
  /** El radio del pincel en píxeles, a la profundidad de un punto. */
  radioEnPantalla(this: WebGLDesign3D, p: THREE.Vector3, radio: number): number {
    const cam = this.camera as THREE.Camera, der = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const a = p.clone().project(cam), b = p.clone().addScaledVector(der, radio).project(cam);
    return Math.hypot((b.x - a.x) * this.canvas.clientWidth / 2, (b.y - a.y) * this.canvas.clientHeight / 2);
  },
  /** El cuerpo bajo un punto de la pantalla (lo de una pieza, a la piel de abajo). */
  tocarEn(this: WebGLDesign3D, cx: number, cy: number): { punto: THREE.Vector3; n: THREE.Vector3 } | null {
    const inst = this.personajeDelTaller(); if (!inst) return null;
    const r = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera as THREE.Camera);
    const h = this.raycaster.intersectObjects(inst.mallas, false)[0]; if (!h) return null;
    return { punto: h.object.userData.pieza ? inst.puntoDePiel(h) ?? h.point : h.point, n: this.normalDeToque(h) };
  },
  tallerMover(this: WebGLDesign3D, e?: PointerEvent): void {
    const g = this.gestoTaller, inst = this.personajeDelTaller(), t = this.taller;
    if (!g || !inst || !t) return;
    if (e) this.leerToque(e);
    this.raycaster.setFromCamera(this.pointer, this.camera as THREE.Camera);
    if (g.tipo === 'extremo' || g.tipo === 'cadera') {
      const p = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(g.plano, p)) return;
      // desde la pose del principio del gesto: sin acumular error
      inst.datos.pose = JSON.parse(JSON.stringify(g.pose)); inst.datos.raiz = g.raiz?.slice();
      if (g.tipo === 'extremo') { inst.aplicar(); inst.moverExtremo(g.control, p); }
      else { inst.aplicar(); inst.moverCadera(g.cadera.clone().add(p.sub(g.desde)), g.pies); }
      this.seguirHuesos(g.base);
      window.dispatchEvent(new Event('low3d:taller'));
      return;
    }
    if (g.tipo === 'posar') {
      if (!e) return;
      inst.datos.pose = JSON.parse(JSON.stringify(g.pose)); inst.datos.raiz = g.raiz?.slice(); inst.aplicar();
      this.girarArrastrando(inst, g.control, e.clientX - g.sx, e.clientY - g.sy, e.shiftKey, e.altKey);
      this.seguirHuesos(g.base);
      window.dispatchEvent(new Event('low3d:taller'));
      return;
    }
    const p = t.pincel, tipo = this.toqueMods.shift && p.tipo !== 'mascara' ? 'suavizar' : p.tipo;
    if (tipo === 'tirar') {
      const q = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(g.plano, q) || !g.ultimo) return;
      const d = q.clone().sub(g.ultimo);
      if (d.lengthSq() < 1e-12) return;
      inst.tirar(d, p.simetria);
      g.ultimo = q;
      this.piezasEnVivo(inst, g);
      return;
    }
    if (tipo === 'gancho' && g.gancho) {
      // GANCHO: lo de bajo el pincel va con el cursor (el pincel lo sigue)
      const plano = new THREE.Plane().setFromNormalAndCoplanarPoint((this.camera as THREE.Camera).getWorldDirection(new THREE.Vector3()).negate(), g.gancho);
      const q = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(plano, q)) return;
      const d = q.clone().sub(g.gancho);
      if (d.length() < p.radio * 0.04) return;
      inst.gancho(g.gancho, p.radio, d, p.fuerza * this.toqueMods.presion, p.simetria);
      g.gancho.copy(q);
      if (this.anilloPincel) this.anilloPincel.position.copy(q);
      this.piezasEnVivo(inst, g);
      return;
    }
    if (!e) return;
    // EL ESTABILIZADOR (Lazy Mouse de ZBrush, Stabilize Stroke de Blender): la punta
    // va detrás del cursor, a la distancia de una cuerda; un pulso tembloroso no llega
    const dx = e.clientX - g.pluma.x, dy = e.clientY - g.pluma.y, dist = Math.hypot(dx, dy), cuerda = p.estabilizador;
    if (dist <= cuerda || dist < 0.5) return;
    const k = (dist - cuerda) / dist, nx = g.pluma.x + dx * k, ny = g.pluma.y + dy * k, largo = Math.hypot(nx - g.pluma.x, ny - g.pluma.y);
    // EL ESPACIADO: un toque cada tanto (una fracción del radio), interpolado por el
    // camino aunque el mouse salte; antes, con un movimiento rápido quedaban huecos
    const paso = Math.max(1, this.radioEnPantalla(g.ultimo ?? g.plano.coplanarPoint(new THREE.Vector3()), p.radio) * p.espaciado);
    let s = paso - g.resto;
    for (let toques = 0; s <= largo && toques < 400; s += paso, toques++) {
      const x = g.pluma.x + ((nx - g.pluma.x) * s) / largo, y = g.pluma.y + ((ny - g.pluma.y) * s) / largo;
      const h = this.tocarEn(x, y); if (!h) continue;
      inst.direccion = g.ultimo ? h.punto.clone().sub(g.ultimo) : null;
      if (inst.direccion && inst.direccion.lengthSq() < 1e-14) inst.direccion = null;
      this.toquePincel(inst, h.punto, h.n);
      g.ultimo = h.punto;
      this.moverAnilloEn(h.punto, h.n);
    }
    g.resto = largo - (s - paso);
    g.pluma = { x: nx, y: ny };
    this.piezasEnVivo(inst, g);
  },
  /** Mientras se esculpe, la ropa acompaña (cada tanto: rehacerla es lo que más tarda). */
  piezasEnVivo(this: WebGLDesign3D, inst: Personaje3D, g: { piezasHace: number }): void {
    if (!inst.datos.piezas?.length || performance.now() - g.piezasHace < 140) return;
    g.piezasHace = performance.now(); inst.rehacerPiezas();
  },
  tallerSoltar(this: WebGLDesign3D): void {
    const g = this.gestoTaller, inst = this.personajeDelTaller();
    this.gestoTaller = null;
    if (!g || !inst) return;
    if (g.tipo === 'esculpir') {
      inst.terminarTirar(); inst.terminarTrazo(); inst.direccion = null;
      // la máscara no está en los datos: su propio paso de Ctrl+Z
      if (g.mascaraAntes) {
        const mA = g.mascaraAntes, mD = inst.copiaMascara();
        if (mA.some((v, i) => v !== mD[i])) this.pushCmd({ undo: () => this.ponerMascaraTaller(mA), redo: () => this.ponerMascaraTaller(mD) });
      }
    } else this.claveAutomatica(inst);
    const antes = g.antes, despues = inst.aDatos();
    if (JSON.stringify(antes) !== JSON.stringify(despues)) this.pushCmd({ undo: () => this.volverPersonaje(antes), redo: () => this.volverPersonaje(despues) });
    window.dispatchEvent(new Event('low3d:taller'));
  },
  tallerEncima(this: WebGLDesign3D): void {
    if (this.encimaTimer) return;
    this.encimaTimer = window.setTimeout(() => {
      this.encimaTimer = 0;
      const t = this.taller, inst = this.personajeDelTaller();
      if (!t || !inst || this.mode !== 'idle') return;
      const h = this.tocarPersonaje();
      if (posando(t.modo)) {
        const hueso = h ? inst.huesoDeCara(h.object, h.face) : null;
        t.encima = hueso ? controlDeHueso(hueso) : null;
        this.canvas.style.cursor = t.encima ? 'grab' : '';
      } else if (t.modo === 'esculpir') {
        if (h) this.moverAnilloEn(h.object.userData.pieza ? inst.puntoDePiel(h) ?? h.point : h.point, this.normalDeToque(h));
        else if (this.anilloPincel) this.anilloPincel.visible = false;
      }
    }, 40);
  },
  moverAnilloEn(this: WebGLDesign3D, punto: THREE.Vector3, n: THREE.Vector3): void {
    const t = this.taller; if (!t) return;
    if (!this.anilloPincel) {
      this.anilloPincel = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48),
        new THREE.MeshBasicMaterial({ color: 0xf0450e, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }));
      this.anilloPincel.renderOrder = 20;
      this.scene.add(this.anilloPincel);
      this.colorAnillo();
    }
    this.anilloPincel.position.copy(punto).addScaledVector(n, 0.002);
    this.anilloPincel.lookAt(punto.clone().add(n));
    this.anilloPincel.scale.setScalar(t.pincel.radio);
    this.anilloPincel.visible = t.modo === 'esculpir';
  },
  /** El anillo naranja; azul con la máscara (se ve que se está protegiendo, no modelando). */
  colorAnillo(this: WebGLDesign3D): void {
    if (!this.anilloPincel || !this.taller) return;
    (this.anilloPincel.material as THREE.MeshBasicMaterial).color.set(this.taller.pincel.tipo === 'mascara' ? 0x2f7fd8 : 0xf0450e);
  },
  /** Con espejo (X) en el taller, un trazo sobre una parte cae espejado sobre
   *  la parte del otro lado del CUERPO (no del mundo): sigue a la pose. */
  espejoEnTaller(this: WebGLDesign3D, parte: string | undefined): THREE.Matrix4 | undefined {
    if (!this.taller || !parte || !this.mirror.x) return undefined;
    return this.personajeDelTaller()?.matrizEspejo(parte) ?? undefined;
  },

  /** La parte del cuerpo bajo el apoyo de un trazo: el hueso de la piel tocada,
   *  o el de un trazo ya pegado (dibujar el pelo sobre la cabeza). */
  parteDelApoyo(this: WebGLDesign3D, hit: HitInfo | null | undefined): string | undefined {
    if (!this.taller || !hit) return undefined;
    if (hit.hueso) return hit.hueso;
    if (!hit.target) return undefined;
    const rec = this.strokes.find((s) => s.object === hit.target || s.object === hit.target!.parent);
    return rec && !rec.personajeDatos ? rec.parte : undefined;
  },
  /** EL GIRADISCOS: la cámara gira alrededor del personaje (0 = frente, 90 =
   *  perfil, 180 = espalda), a la altura del medio del cuerpo, encuadrándolo. */
  vistaPersonaje(this: WebGLDesign3D, grados: number, cara = false): void {
    if (!this.taller) return;
    if (this.view !== 'persp') this.setView('persp');
    const inst = this.personajeDelTaller();
    const alto = inst ? inst.alto() : 1.8, mira = new THREE.Vector3(0, alto * 0.5, 0);
    const fov = ((this.perspCamera.fov || 45) * Math.PI) / 180;
    const cabeza=cara ? inst?.articulacion('Head') : null;
    if(cabeza){ mira.copy(cabeza); mira.y+=alto*.013; }
    const dist = (alto * (cabeza ? 0.128 : 0.8)) / Math.tan(fov / 2);   // entero, de la cabeza a los pies, con aire
    const a = (grados * Math.PI) / 180;
    this.camera.position.set(mira.x+Math.sin(a)*dist,mira.y-(cabeza?alto*.044:0),mira.z+Math.cos(a)*dist);
    this.controls.target.copy(mira);
    this.camera.lookAt(mira); this.controls.update();
    this.taller.vista = ((grados % 360) + 360) % 360;
    window.dispatchEvent(new Event('low3d:view'));
  },
  setLineasModelo(this: WebGLDesign3D, on: boolean): void { if (this.taller) { this.taller.lineas = on; window.dispatchEvent(new Event('low3d:taller')); } },
  lineasModelo(this: WebGLDesign3D): { id: string; nombre: string; y: number }[] { return this.personajeDelTaller()?.alturas() ?? []; },
  /** Encima de la vista: las LÍNEAS DE MODELO (cada altura del cuerpo de lado a
   *  lado, con su nombre) y, en Posar, el ESQUELETO: un punto en cada
   *  articulación que se agarra (la elegida en naranja). */
  pintarLineasModelo(this: WebGLDesign3D): void {
    const t = this.taller, inst = this.personajeDelTaller();
    const ver = !!(t && inst && (t.lineas || posando(t.modo)));
    if (!ver) { if (this.lineasEl) this.lineasEl.style.display = 'none'; return; }
    if (!this.lineasEl) {
      this.lineasEl = document.createElement('canvas');
      this.lineasEl.className = 'low3d-lineas-modelo';
      Object.assign(this.lineasEl.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', zIndex: '6' } as CSSStyleDeclaration);
      this.canvas.parentElement?.appendChild(this.lineasEl);
    }
    const c = this.lineasEl, W = this.canvas.clientWidth, Hh = this.canvas.clientHeight, dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(Hh * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(Hh * dpr); c.style.width = W + 'px'; c.style.height = Hh + 'px'; }
    c.style.display = 'block';
    const g = c.getContext('2d'); if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, Hh);
    const cam = this.camera as THREE.Camera;
    const pr = (v: THREE.Vector3) => { const p = v.clone().project(cam); return { x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * Hh, z: p.z }; };
    if (t!.lineas) {
      // los nombres van a la IZQUIERDA del personaje (contra el borde los tapaba la barra del pincel)
      const caja = new THREE.Box3().setFromObject(inst!.raiz);
      let minX = Infinity;
      for (const x of [caja.min.x, caja.max.x]) for (const y of [caja.min.y, caja.max.y]) for (const z of [caja.min.z, caja.max.z]) minX = Math.min(minX, pr(new THREE.Vector3(x, y, z)).x);
      const centro = caja.getCenter(new THREE.Vector3());
      const xEt = Math.max(70, minX - 12);
      g.font = '600 10px system-ui, sans-serif'; g.textBaseline = 'bottom'; g.textAlign = 'right';
      for (const l of inst!.alturas()) {
        const p = pr(new THREE.Vector3(centro.x, l.y, centro.z));
        if (p.z > 1) continue;
        g.strokeStyle = l.id === 'piso' ? 'rgba(240,69,14,.55)' : 'rgba(51,181,232,.55)';
        g.setLineDash(l.id === 'piso' ? [] : [6, 5]); g.lineWidth = 1;
        g.beginPath(); g.moveTo(0, p.y + 0.5); g.lineTo(W, p.y + 0.5); g.stroke();
        g.fillStyle = 'rgba(51,181,232,.95)'; g.fillText(l.nombre, xEt, p.y - 2);
      }
      g.setLineDash([]);
    }
    if (posando(t!.modo)) {
      for (const ctl of CONTROLES) {
        const a = inst!.articulacion(ctl), b = inst!.punta(ctl);
        if (!a) continue;
        const pa = pr(a);
        if (b) {
          const pb = pr(b);
          g.strokeStyle = 'rgba(20,20,22,.55)'; g.lineWidth = 3;
          g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y); g.stroke();
          g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.2;
          g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y); g.stroke();
        }
        const elegido = ctl === t!.control, encima = ctl === t!.encima;
        g.fillStyle = elegido ? '#f0450e' : encima ? '#ffd166' : '#ffffff';
        g.strokeStyle = 'rgba(20,20,22,.8)'; g.lineWidth = 1.5;
        g.beginPath(); g.arc(pa.x, pa.y, elegido ? 6.5 : encima ? 6 : 4.5, 0, Math.PI * 2); g.fill(); g.stroke();
      }
      // la MARIONETA: anillos en manos y pies (arrastrar mueve el brazo o la pierna
      // entera) y el cuadrado de la cadera (mueve el cuerpo con los pies quietos)
      for (const a of this.agarresMarioneta(inst!)) {
        const on = (a.c === 'cadera' ? 'pelvis' : a.c) === t!.control;
        g.lineWidth = 3; g.strokeStyle = on ? '#f0450e' : 'rgba(51,181,232,.95)';
        g.fillStyle = 'rgba(255,255,255,.18)';
        g.beginPath();
        if (a.c === 'cadera') g.rect(a.x - 9, a.y - 9, 18, 18); else g.arc(a.x, a.y, 10, 0, Math.PI * 2);
        g.fill(); g.stroke();
      }
    }
  },
  /** LA HOJA DE MODELO: el personaje SIN PERSPECTIVA desde cada ángulo, con el
   *  MISMO encuadre en todas las vistas (así las líneas de modelo coinciden),
   *  fondo transparente. Para mandar al 2D. */
  hojaDeModelo(this: WebGLDesign3D, W: number, H: number, grados: number[] = [0, 45, 90, 135, 180], op: { maniqui?: boolean } = {}):
    { vistas: { grados: number; nombre: string; png: string }[]; abajo: number; arriba: number; lineas: { id: string; nombre: string; y: number }[] } | null {
    const inst = this.personajeDelTaller();
    if (!this.taller || !inst || !(W > 0) || !(H > 0) || !grados.length) return null;
    this.detachRig();
    const conCuerpo = op.maniqui !== false;
    const recs = this.strokes.filter((r) => r.kind !== 'guide' && (conCuerpo || !r.personajeDatos));
    const box = new THREE.Box3();
    for (const r of recs) { r.object.updateMatrixWorld(true); box.expandByObject(r.object); }
    if (box.isEmpty()) return null;
    const altoP = inst.alto();
    let arriba = Math.max(box.max.y, altoP) + altoP * 0.06, abajo = Math.min(0, box.min.y) - altoP * 0.04;
    let alto = arriba - abajo, ancho = alto * (W / H);
    const medio = (arriba + abajo) / 2;
    // el personaje GIRA: tiene que entrar de costado en todas las vistas (los
    // brazos abiertos se cortaban en las vistas angostas de la hoja); medido en
    // los vértices (las esquinas de la caja lo exageraban y achicaban todo)
    let radio = 0;
    if (conCuerpo) { const pos = inst.posicionesMundo(); for (let i = 0; i < pos.length; i += 3) radio = Math.max(radio, Math.hypot(pos[i], pos[i + 2])); }
    const pv = new THREE.Vector3();
    for (const r of recs) if (!r.personajeDatos) r.object.traverse((o) => {
      const pos = (o as THREE.Mesh).geometry?.getAttribute?.('position');
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) { pv.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); radio = Math.max(radio, Math.hypot(pv.x, pv.z)); }
    });
    if (radio * 2.16 > ancho) { alto *= (radio * 2.16) / ancho; ancho = radio * 2.16; arriba = medio + alto / 2; abajo = medio - alto / 2; }
    const antes = new Map<THREE.Object3D, boolean>();
    for (const o of this.scene.children) { antes.set(o, o.visible); o.visible = o === this.strokesGroup || (o as THREE.Light).isLight === true; }
    const ocultos: THREE.Object3D[] = [];
    if (!conCuerpo) for (const r of this.strokes) if (r.personajeDatos && r.object.visible) { r.object.visible = false; ocultos.push(r.object); }
    const fondo = this.scene.background, niebla = this.scene.fog;
    this.scene.background = null; this.scene.fog = null;
    const rr = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    const vistas: { grados: number; nombre: string; png: string }[] = [];
    try {
      rr.setPixelRatio(1); rr.setSize(W, H, false);
      rr.outputColorSpace = this.renderer.outputColorSpace; rr.toneMapping = this.renderer.toneMapping; rr.toneMappingExposure = this.renderer.toneMappingExposure;
      rr.setClearColor(0x000000, 0);
      for (const g of grados) {
        const a = (g * Math.PI) / 180;
        const cam = new THREE.OrthographicCamera(-ancho / 2, ancho / 2, alto / 2, -alto / 2, 0.01, 2000);
        cam.position.set(Math.sin(a) * 60, medio, Math.cos(a) * 60);
        cam.lookAt(0, medio, 0); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
        rr.render(this.scene, cam);
        vistas.push({ grados: g, nombre: nombreVista(g), png: rr.domElement.toDataURL('image/png') });
      }
    } finally {
      rr.dispose(); rr.forceContextLoss();
      for (const [o, v] of antes) o.visible = v;
      for (const o of ocultos) o.visible = true;
      this.scene.background = fondo; this.scene.fog = niebla;
    }
    return { vistas, abajo, arriba, lineas: inst.alturas() };
  },
};
export type MetodosTaller = typeof metodosTaller;
