/**
 * El terreno (T), los ríos y los lagos.
 *
 * Sacado de webgl-design3d.ts tal cual (CAMINO_ESTABILIDAD §3.3): son métodos de
 * WebGLDesign3D (el motor los suma a su prototipo y su interfaz), escritos con
 * `this: WebGLDesign3D`. Lo de adentro no cambió.
 *
 * @module design/engine/motor-terreno
 */

import * as THREE from 'three';
import { correr } from './calles';
import { Terreno, LADO as LADO_TERRENO, type PincelTerreno, type Parche } from './terreno3d';
import type { WebGLDesign3D, Agua } from './webgl-design3d';

export const metodosTerreno = {

  getPincelTerreno(this: WebGLDesign3D): PincelTerreno { return { ...this.pincelTerreno }; },
  setPincelTerreno(this: WebGLDesign3D, c: Partial<PincelTerreno>): void {
    this.pincelTerreno = { ...this.pincelTerreno, ...c,
      radio: Math.max(1, Math.min(60, Number(c.radio ?? this.pincelTerreno.radio))), fuerza: Math.max(0.05, Math.min(1, Number(c.fuerza ?? this.pincelTerreno.fuerza))) };
    window.dispatchEvent(new Event('low3d:terreno'));
  },
  getAnchoRio(this: WebGLDesign3D): number { return this.anchoRio; },
  setAnchoRio(this: WebGLDesign3D, v: number): void { if (Number.isFinite(v)) this.anchoRio = Math.max(1, Math.min(40, v)); },
  /** El relieve y el agua, para pruebas y paneles. */
  terrenoInfo(this: WebGLDesign3D): { plano: boolean; aguas: { tipo: string; puntos: number; nivel: number[] }[] } {
    return { plano: this.terreno.plano(), aguas: this.aguas.map((a) => ({ tipo: a.tipo, puntos: a.pts.length, nivel: a.nivel.map((n) => Math.round(n * 100) / 100) })) };
  },
  alturaTerreno(this: WebGLDesign3D, x: number, z: number): number { return this.terreno.alturaEn(x, z); },

  /** El punto del terreno bajo el cursor (sólo si hay relieve). */
  terrenoBajoRayo(this: WebGLDesign3D): { point: THREE.Vector3; normal: THREE.Vector3; plane: THREE.Plane; kind: 'surface'; terreno: true } | null {
    if (this.terreno.plano()) return null;
    const r = this.raycaster.ray;
    const p = this.terreno.rayo(r.origin.toArray() as [number, number, number], r.direction.toArray() as [number, number, number]);
    // el AGUA: si el rayo toca un espejo de agua antes que el fondo, apoya ahí
    // (un muelle, un bote, un reflejo dibujado sobre el lago)
    const aguas = this.terrenoGroup.children.filter((o) => o.userData.agua);
    if (aguas.length) {
      const h = this.raycaster.intersectObjects(aguas, false)[0];
      if (h && (!p || h.distance < r.origin.distanceTo(new THREE.Vector3(...p)))) {
        const n = new THREE.Vector3(0, 1, 0);
        return { point: h.point.clone(), normal: n, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, h.point), kind: 'surface', terreno: true };
      }
    }
    if (!p) return null;
    const point = new THREE.Vector3(...p), normal = new THREE.Vector3(...this.terreno.normalEn(p[0], p[2]));
    return { point, normal, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point), kind: 'surface', terreno: true };
  },
  /** El punto del suelo (terreno o piso) bajo el cursor, para los pinceles. */
  sueloBajoCursor(this: WebGLDesign3D): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.pointer, this.camera as THREE.Camera);
    const t = this.terrenoBajoRayo();
    if (t) return t.point;
    const ray = this.raycaster.ray;
    if (ray.direction.y > -1e-4 || ray.origin.y <= 1e-4) return null;
    const p = new THREE.Vector3();
    if (!ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) return null;
    return Math.abs(p.x) <= LADO_TERRENO / 2 && Math.abs(p.z) <= LADO_TERRENO / 2 ? p : null;
  },

  /** Los colores del paisaje (del kit): pasto, tierra, roca, nieve y agua. */
  paletaTerreno(this: WebGLDesign3D): { pasto: number[]; tierra: number[]; roca: number[]; nieve: number[] } {
    const c = (h: string) => { const k = new THREE.Color(h); return [k.r, k.g, k.b]; };
    const e = this.estiloCalles;
    return { pasto: c(e.pasto || '#7fa860'), tierra: c(e.tierra || '#9c8466'), roca: c(e.roca || '#8b8a86'), nieve: c(e.nieve || '#f4f6f8') };
  },
  /** Rearma la malla del relieve y el agua (entera: con sombreado plano no hay normales que recalcular). */
  rearmarTerreno(this: WebGLDesign3D): void {
    for (const o of [...this.terrenoGroup.children]) {
      this.terrenoGroup.remove(o);
      (o as THREE.Mesh).geometry?.dispose();
      ((o as THREE.Mesh).material as THREE.Material)?.dispose();
    }
    this.terrenoMalla = null;
    if (!this.terreno.plano()) {
      const g = this.terreno.geometria(this.paletaTerreno());
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(g.pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(g.col, 3));
      geo.setIndex(new THREE.BufferAttribute(g.idx, 1));
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
      m.frustumCulled = false;
      m.raycast = () => undefined;                 // el terreno se toca con su propio rayo (terreno3d.rayo)
      m.userData.terreno = true;
      this.terrenoGroup.add(m);
      this.terrenoMalla = m;
    }
    for (const a of this.aguas) { const w = this.mallaAgua(a); if (w) this.terrenoGroup.add(w); }
  },
  /** La superficie de agua: una cinta a lo largo del río o el espejo del lago. */
  mallaAgua(this: WebGLDesign3D, a: Agua): THREE.Mesh | null {
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(this.estiloCalles.agua || '#4f8fc0'), roughness: 0.25, metalness: 0.05,
      transparent: true, opacity: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    let geo: THREE.BufferGeometry;
    if (a.tipo === 'lago') {
      if (a.pts.length < 3) return null;
      geo = new THREE.ShapeGeometry(new THREE.Shape(a.pts.map(([x, z]) => new THREE.Vector2(x, -z))));
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, a.nivel[0] ?? 0, 0);
    } else {
      const pts = a.pts.map(([x, z]) => new THREE.Vector2(x, z));
      // la cinta: los dos bordes del eje corridos (los mismos de las calles)
      const bordeI = correr(pts, a.ancho * 0.45), bordeD = correr(pts, -a.ancho * 0.45);
      if (bordeI.length < 2 || bordeD.length < 2) return null;
      const pos: number[] = [], idx: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const y = a.nivel[i] ?? a.nivel[a.nivel.length - 1] ?? 0;
        pos.push(bordeI[i].x, y, bordeI[i].y, bordeD[i].x, y, bordeD[i].y);
        if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
      }
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.userData.agua = a.tipo;            // se toca (es superficie): ver terrenoBajoRayo
    return m;
  },

  /** El anillo del pincel de terreno bajo el cursor. */
  anilloTerreno(this: WebGLDesign3D): void {
    const p = this.sueloBajoCursor();
    if (!p) { this.quitarAnillo(); return; }
    const r = this.pincelTerreno.radio, pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 48; k++) {
      const a = (k / 48) * Math.PI * 2, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      pts.push(new THREE.Vector3(x, this.terreno.alturaEn(x, z) + 0.08, z));
    }
    if (!this.anillo) {
      this.anillo = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xe0218a, depthTest: false, transparent: true }));
      this.anillo.renderOrder = 10;
      this.scene.add(this.anillo);
    }
    this.anillo.geometry.dispose();
    this.anillo.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  },
  quitarAnillo(this: WebGLDesign3D): void {
    if (!this.anillo) return;
    this.scene.remove(this.anillo); this.anillo.geometry.dispose(); (this.anillo.material as THREE.Material).dispose();
    this.anillo = null;
  },

  terrenoEmpezar(this: WebGLDesign3D, e: PointerEvent): void {
    const p = this.sueloBajoCursor();
    if (!p) {
      this.avisar(this.view === 'persp' || this.view === 'top' ? 'El terreno se modela sobre el piso (dentro de los 240 × 240 m del centro)'
        : 'El terreno se modela en Perspectiva o desde Arriba');
      return;
    }
    // Shift: al revés (levantar ⇄ hundir), como en los programas de paisaje
    this.terrenoGesto = { antes: this.terreno.h.slice(), tocado: null, nivel: this.terreno.alturaEn(p.x, p.z), ultimo: p.clone(), invertir: e.shiftKey };
    this.terrenoToque(p, 0.35);
  },
  terrenoToque(this: WebGLDesign3D, p: THREE.Vector3, dt: number): void {
    const g = this.terrenoGesto; if (!g) return;
    const inv = g.invertir;
    const modo = inv ? (this.pincelTerreno.modo === 'levantar' ? 'hundir' : this.pincelTerreno.modo === 'hundir' ? 'levantar' : this.pincelTerreno.modo) : this.pincelTerreno.modo;
    const r = this.terreno.pincelar(p.x, p.z, { ...this.pincelTerreno, modo }, dt, g.nivel);
    if (!r) return;
    g.tocado = g.tocado ? [Math.min(g.tocado[0], r[0]), Math.min(g.tocado[1], r[1]), Math.max(g.tocado[2], r[2]), Math.max(g.tocado[3], r[3])] : r;
    this.rearmarTerreno();
  },
  terrenoMover(this: WebGLDesign3D): void {
    const g = this.terrenoGesto; if (!g) return;
    const p = this.sueloBajoCursor();
    if (!p) return;
    const paso = Math.max(0.5, this.pincelTerreno.radio * 0.25);
    const d = Math.hypot(p.x - g.ultimo.x, p.z - g.ultimo.z);
    if (d < paso) return;
    g.ultimo.copy(p);
    this.terrenoToque(p, 0.25);
    this.anilloTerreno();
  },
  terrenoTerminar(this: WebGLDesign3D): void {
    const g = this.terrenoGesto; this.terrenoGesto = null;
    if (!g || !g.tocado) return;
    const [i0, j0, i1, j1] = g.tocado;
    const despues = this.terreno.copiar(i0, j0, i1, j1);
    const actual = this.terreno.h; this.terreno.h = g.antes;
    const antes = this.terreno.copiar(i0, j0, i1, j1);
    this.terreno.h = actual;
    this.comandoTerreno(antes, despues, this.aguas, this.aguas);
  },
  /** Un paso de Ctrl+Z del paisaje: el rectángulo del relieve y la lista de aguas. */
  comandoTerreno(this: WebGLDesign3D, antes: Parche, despues: Parche, aguasAntes: Agua[], aguasDespues: Agua[]): void {
    this.pushCmd({
      undo: () => { this.terreno.pegar(antes); this.aguas = aguasAntes; this.rearmarTerreno(); },
      redo: () => { this.terreno.pegar(despues); this.aguas = aguasDespues; this.rearmarTerreno(); },
    });
  },

  /* ── ríos y lagos: clic a clic, como las calles ── */
  aguaClic(this: WebGLDesign3D, e: PointerEvent): void {
    const ahora = performance.now(), u = this.aguaUltimoClic;
    const doble = ahora - u.t < 400 && Math.hypot(e.clientX - u.x, e.clientY - u.y) < 6;
    this.aguaUltimoClic = { t: doble ? 0 : ahora, x: e.clientX, y: e.clientY };
    if (this.aguaGesto && doble) { this.aguaTerminar(); return; }
    const p = this.sueloBajoCursor();
    if (!p) { this.avisar('Los ríos y los lagos se marcan sobre el suelo (dentro de los 240 × 240 m del centro)'); return; }
    const tipo = this.tool === 'lago' ? 'lago' : 'rio';
    if (!this.aguaGesto || this.aguaGesto.tipo !== tipo) {
      this.aguaCancelar();
      const linea = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x2f7fd0, depthTest: false, transparent: true }));
      linea.renderOrder = 10;
      this.scene.add(linea);
      this.aguaGesto = { tipo, pts: [], linea };
      this.avisar(tipo === 'rio' ? 'Marcá el recorrido del río, de la naciente a la desembocadura · doble clic o Enter termina'
        : 'Marcá el contorno del lago con clics · doble clic o Enter lo cierra');
    }
    const g = this.aguaGesto;
    const q = new THREE.Vector2(p.x, p.z);
    if (g.pts.length && q.distanceTo(g.pts[g.pts.length - 1]) < 0.5) return;
    g.pts.push(q);
    this.aguaVista();
  },
  aguaVista(this: WebGLDesign3D): void {
    const g = this.aguaGesto; if (!g) return;
    const pts = g.pts.slice();
    const c = this.sueloBajoCursor();
    if (c) pts.push(new THREE.Vector2(c.x, c.z));
    if (g.tipo === 'lago' && pts.length > 2) pts.push(pts[0]);
    g.linea.geometry.dispose();
    g.linea.geometry = new THREE.BufferGeometry().setFromPoints(pts.map((q) => new THREE.Vector3(q.x, this.terreno.alturaEn(q.x, q.y) + 0.1, q.y)));
  },
  aguaCancelar(this: WebGLDesign3D): void {
    const g = this.aguaGesto; if (!g) return;
    this.aguaGesto = null;
    this.scene.remove(g.linea); g.linea.geometry.dispose(); (g.linea.material as THREE.Material).dispose();
  },
  aguaTerminar(this: WebGLDesign3D): void {
    const g = this.aguaGesto; if (!g) return;
    const pts = g.pts.filter((q, i) => i === 0 || q.distanceTo(g.pts[i - 1]) > 0.5);
    const tipo = g.tipo;
    this.aguaCancelar();
    if (pts.length < (tipo === 'lago' ? 3 : 2)) { this.avisar(tipo === 'lago' ? 'Un lago necesita al menos tres puntos de contorno' : 'Un río necesita al menos dos puntos'); return; }
    const antesH = this.terreno.h.slice(), aguasAntes = this.aguas;
    // un río se densifica (un punto cada ~2 m): el cauce y el agua siguen el terreno
    const eje: [number, number][] = [];
    if (tipo === 'rio') {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.ceil(a.distanceTo(b) / 2));
        for (let k = 0; k < n; k++) eje.push([a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n]);
      }
      eje.push([pts[pts.length - 1].x, pts[pts.length - 1].y]);
    } else for (const q of pts) eje.push([q.x, q.y]);
    const nivel = tipo === 'rio' ? this.terreno.cavarRio(eje, this.anchoRio, Math.max(0.8, this.anchoRio * 0.25)) : [this.terreno.cavarLago(eje, 3)];
    const agua: Agua = { tipo, pts: eje, ancho: this.anchoRio, nivel };
    this.aguas = [...this.aguas, agua];
    // el rectángulo que cambió
    const xs = eje.map((q) => q[0]), zs = eje.map((q) => q[1]), m = this.anchoRio / 2 + 4;
    const [i0, j0] = Terreno.aGrilla(Math.min(...xs) - m, Math.min(...zs) - m), [i1, j1] = Terreno.aGrilla(Math.max(...xs) + m, Math.max(...zs) + m);
    const despues = this.terreno.copiar(Math.floor(i0), Math.floor(j0), Math.ceil(i1), Math.ceil(j1));
    const actual = this.terreno.h; this.terreno.h = antesH;
    const antes = this.terreno.copiar(Math.floor(i0), Math.floor(j0), Math.ceil(i1), Math.ceil(j1));
    this.terreno.h = actual;
    this.rearmarTerreno();
    this.comandoTerreno(antes, despues, aguasAntes, this.aguas);
    this.avisar((tipo === 'rio' ? 'Río listo' : 'Lago listo') + ' · Ctrl+Z lo saca');
  },
};
export type MetodosTerreno = typeof metodosTerreno;
