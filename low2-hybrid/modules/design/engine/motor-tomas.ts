/**
 * Las tomas: la cámara animada del 3D.
 *
 * Sacado de webgl-design3d.ts tal cual (CAMINO_ESTABILIDAD §3.3): son métodos de
 * WebGLDesign3D (el motor los suma a su prototipo y su interfaz), escritos con
 * `this: WebGLDesign3D`. Lo de adentro no cambió.
 *
 * @module design/engine/motor-tomas
 */

import * as THREE from 'three';
import { fovRender, type Eje } from './perspectiva3d';
import { tomaValida, ponerClave, quitarClave, camaraEn, type Toma3D, type V3 } from './toma3d';
import type { WebGLDesign3D, StrokeRecord } from './webgl-design3d';

export const metodosTomas = {

  // ---------------------------------------------------------------- tomas (cámara animada)
  getToma(this: WebGLDesign3D): Toma3D { return tomaValida(this.toma); },
  setToma(this: WebGLDesign3D, c: Partial<Pick<Toma3D, 'nombre' | 'cuadros'>>): Toma3D {
    this.toma = tomaValida({ ...this.toma, ...c });
    return this.getToma();
  },
  /** El lente de la cámara de perspectiva (el del layout si está prendido). */
  lenteActual(this: WebGLDesign3D): number {
    if (this.perspAjustes.activa) return this.perspAjustes.lente;
    const fovV = THREE.MathUtils.degToRad(this.perspCamera.fov);
    const fovH = 2 * Math.atan(Math.tan(fovV / 2) * (this.perspCamera.aspect || 16 / 9));
    return Math.round(36 / (2 * Math.tan(fovH / 2)));
  },
  /** Clave en ese cuadro con la cámara como se ve ahora. Sólo en perspectiva. */
  tomaPonerClave(this: WebGLDesign3D, cuadro: number): Toma3D | null {
    if (this.view !== 'persp') return null;
    const pos = this.perspCamera.position.toArray() as V3, mira = this.controls.target.toArray() as V3;
    const antes = this.toma;
    this.toma = ponerClave(this.toma, { cuadro, pos, mira, lente: this.lenteActual() });
    const despues = this.toma;
    this.pushCmd({ undo: () => { this.toma = antes; this.avisarToma(); }, redo: () => { this.toma = despues; this.avisarToma(); } });
    this.avisarToma();
    return this.getToma();
  },
  tomaQuitarClave(this: WebGLDesign3D, cuadro: number): Toma3D {
    const antes = this.toma;
    this.toma = quitarClave(this.toma, cuadro);
    const despues = this.toma;
    if (antes.claves.length !== despues.claves.length)
      this.pushCmd({ undo: () => { this.toma = antes; this.avisarToma(); }, redo: () => { this.toma = despues; this.avisarToma(); } });
    this.avisarToma();
    return this.getToma();
  },
  avisarToma(this: WebGLDesign3D): void { window.dispatchEvent(new Event('low3d:toma')); },
  /** Lleva la cámara de perspectiva a ese cuadro de la toma. false si no hay claves. */
  tomaIr(this: WebGLDesign3D, cuadro: number): boolean {
    this.personajesEnCuadro(cuadro);
    const c = camaraEn(this.toma, cuadro);
    if (!c) return false;
    if (this.view !== 'persp') this.setView('persp');
    this.perspCamera.position.fromArray(c.pos);
    this.controls.target.fromArray(c.mira);
    this.perspCamera.lookAt(this.controls.target);
    this.controls.update();
    if (this.perspAjustes.activa && Math.abs(this.perspAjustes.lente - c.lente) > 0.01) {
      this.perspAjustes = { ...this.perspAjustes, lente: c.lente };
      this.perspFirma = '';
      this.scheduleAutosave();
      window.dispatchEvent(new Event('low3d:persp'));   // el panel Cámara muestra el lente de la clave
    }
    return true;
  },
  /** Los fondos de la toma: cada cuadro pedido renderizado del tamaño del
   *  cuadro del 2D. JPG con papel blanco (lo más liviano) o PNG transparente.
   *  Van lo dibujado y lo modelado; la cuadrícula, los ejes, las guías y el
   *  control de transformar no. Las líneas del esquema de perspectiva, sólo si
   *  se piden. Un solo renderizador para todos los cuadros. */
  async tomaRender(this: WebGLDesign3D, cuadros: number[], W: number, H: number,
    op: { formato: 'jpg' | 'png'; calidad?: number; lineas?: boolean; cajas?: boolean; lineArt?: boolean },
    progreso?: (hechos: number, total: number) => void): Promise<{ cuadro: number; data: string }[]> {
    if (!this.toma.claves.length || !(W > 0) || !(H > 0) || !cuadros.length) return [];
    this.detachRig();
    const tipo = op.formato === 'png' ? 'image/png' : 'image/jpeg';
    const calidad = Math.max(0.5, Math.min(1, op.calidad ?? 0.9));
    const cam = new THREE.PerspectiveCamera(45, W / H, this.perspCamera.near, this.perspCamera.far);
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: op.formato === 'png', preserveDrawingBuffer: true });
    const antes = new Map<THREE.Object3D, boolean>();
    for (const o of this.scene.children) {
      antes.set(o, o.visible);
      o.visible = o === this.strokesGroup || o === this.terrenoGroup || (o as THREE.Light).isLight === true || (!!op.lineas && o === this.persp3d.group)
        || (!!op.cajas && o === this.boxesGroup);
    }
    const fondo = this.scene.background, niebla = this.scene.fog;
    this.scene.background = null;
    this.scene.fog = null;
    const out: { cuadro: number; data: string }[] = [];
    try {
      r.setPixelRatio(1);
      r.setSize(W, H, false);
      r.outputColorSpace = this.renderer.outputColorSpace;
      r.toneMapping = this.renderer.toneMapping;
      r.toneMappingExposure = this.renderer.toneMappingExposure;
      if (op.formato === 'png') r.setClearColor(0x000000, 0); else r.setClearColor(0xffffff, 1);
      for (let i = 0; i < cuadros.length; i++) {
        const c = camaraEn(this.toma, cuadros[i])!;
        this.personajesEnCuadro(cuadros[i]);
        cam.fov = fovRender(c.lente, W / H);
        cam.position.fromArray(c.pos);
        cam.up.set(0, 1, 0);
        cam.lookAt(new THREE.Vector3().fromArray(c.mira));
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld(true);
        const pintar = () => (op.cajas ? this.conCajasLisas(() => r.render(this.scene, cam)) : r.render(this.scene, cam));
        if (op.lineArt) this.conLineArt(op.formato === 'png', pintar); else pintar();
        out.push({ cuadro: cuadros[i], data: r.domElement.toDataURL(tipo, calidad) });
        progreso?.(i + 1, cuadros.length);
        // que la interfaz respire entre cuadro y cuadro (y se vea el progreso)
        if (i % 2 === 1) await new Promise((ok) => setTimeout(ok, 0));
      }
    } finally {
      r.dispose();
      r.forceContextLoss();
      for (const [o, v] of antes) o.visible = v;
      this.scene.background = fondo;
      this.scene.fog = niebla;
    }
    return out;
  },

  /** El eje horizontal que más va «hacia atrás» desde la cámara (hacia su
   *  punto de fuga): la dirección natural para repetir una calle de edificios. */
  ejeHaciaAtras(this: WebGLDesign3D): Eje {
    const f = new THREE.Vector3(); (this.camera as THREE.Camera).getWorldDirection(f);
    return Math.abs(f.x) > Math.abs(f.z) ? 'x' : 'z';
  },

  /** Cuánto mide lo elegido a lo largo de un eje (para sugerir la separación). */
  largoSeleccion(this: WebGLDesign3D, eje: Eje): number {
    this.detachRig();
    const box = new THREE.Box3();
    for (const r of this.selected) if (r.kind === 'stroke') box.expandByObject(r.object);
    if (box.isEmpty()) return 0;
    const s = box.getSize(new THREE.Vector3());
    return eje === 'x' ? s.x : eje === 'y' ? s.y : s.z;
  },

  /** REPETIR HACIA LA FUGA: copias de lo elegido, corridas a lo largo de un eje
   *  hacia donde mira la cámara (hacia su punto de fuga). Como son copias en el
   *  espacio, cada una fuga exacto, y al «Mandar al 2D» llegan al layout.
   *  Cada copia es un objeto entero (contorno, cara, volumen) con su geometría
   *  propia; si lo elegido era un grupo, cada copia es su propio grupo. UN
   *  paso de Ctrl+Z. Devuelve cuántos objetos creó. */
  repetirHaciaLaFuga(this: WebGLDesign3D, eje: Eje, copias: number, separacion: number): number {
    this.detachRig();
    const recs = [...this.selected].filter((r) => r.kind === 'stroke');
    copias = Math.max(0, Math.min(200, Math.round(copias)));
    if (!recs.length || !copias || !(Math.abs(separacion) > 1e-6)) return 0;
    const dir = new THREE.Vector3(eje === 'x' ? 1 : 0, eje === 'y' ? 1 : 0, eje === 'z' ? 1 : 0);
    const f = new THREE.Vector3(); (this.camera as THREE.Camera).getWorldDirection(f);
    if (f.dot(dir) < 0) dir.negate();                     // hacia atrás: hacia el punto de fuga que se ve
    // sin resaltado de selección: si no, las copias nacen con el color de «elegido»
    const elegidos = [...this.selected];
    this.setSelection([]);
    const creados: StrokeRecord[] = [];
    const grupos = new Map<string, string>();
    for (let k = 1; k <= copias; k++) {
      for (const r of recs) {
        const obj = r.object.clone(true);
        obj.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.geometry) m.geometry = m.geometry.clone();
          if (m.material) m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : (m.material as THREE.Material).clone();
        });
        obj.position.add(dir.clone().multiplyScalar(separacion * k));
        let groupId: string | undefined;
        if (r.groupId) {
          const clave = r.groupId + '#' + k;
          if (!grupos.has(clave)) grupos.set(clave, `grupo-${this.seq++}`);
          groupId = grupos.get(clave);
        }
        const rec: StrokeRecord = { ...r, id: `stroke-${this.seq++}`, object: obj, points: r.points.map((p) => p.clone()),
          pressures: [...r.pressures], brush: { ...r.brush }, groupId };
        obj.userData = { ...obj.userData, strokeId: rec.id };
        creados.push(rec);
      }
    }
    for (const rec of creados) this.addStrokeRecord(rec);
    this.setSelection(elegidos.filter((r) => this.strokes.includes(r)));
    this.pushCmd({
      undo: () => creados.forEach((r) => this.removeStrokeRecord(r)),
      redo: () => creados.forEach((r) => this.addStrokeRecord(r)),
    });
    return creados.length;
  },
};
export type MetodosTomas = typeof metodosTomas;
