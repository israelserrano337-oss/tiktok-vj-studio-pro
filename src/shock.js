import * as THREE from 'three';
import { mulberry32 } from './config.js';

const TAU = Math.PI * 2;
const D = new THREE.Object3D();
const C = new THREE.Color();
const C2 = new THREE.Color();

// Paletas metálicas: luz alta → tono medio → sombra. Se mezclan a lo largo de la vida de la onda.
export const METALS = [
  { name: 'Oro', hi: '#fff4b8', mid: '#ffc933', lo: '#a8740a' },
  { name: 'Plata', hi: '#ffffff', mid: '#c9d1dc', lo: '#7b8594' },
  { name: 'Cobre', hi: '#ffd2b0', mid: '#e8894f', lo: '#8f3d17' },
  { name: 'Rosa dorado', hi: '#ffe3de', mid: '#e8a0a0', lo: '#a85a6a' },
  { name: 'Cromo azul', hi: '#e2f6ff', mid: '#6fb4ff', lo: '#27508f' },
  { name: 'Titanio oscuro', hi: '#d6dcea', mid: '#7e8aa3', lo: '#2b3446' }
];

export const SHOCK_MODES = [
  { key: 0, name: 'Apagada', desc: 'Sin onda de choque' },
  { key: 1, name: 'Anillo', desc: 'Anillo metálico que se expande en el plano del suelo' },
  { key: 2, name: 'Esfera', desc: 'Cúpula esférica translúcida con malla de alambre' },
  { key: 3, name: 'Túnel', desc: 'Tres aros que viajan hacia el fondo, en profundidad' },
  { key: 4, name: 'Chispas', desc: 'Anillo con ráfaga radial de esquirlas metálicas' }
];

const NW = 3;                  // ondas simultáneas por modo
const LIFE = 1.15;             // segundos de vida

export class Shock {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group(); scene.add(this.root);
    this.mode = 0; this.metal = 0; this.intensity = 1; this.size = 1;
    this.spawned = 0; this.pools = {}; this.geos = {}; this.mats = [];
    this._seed = 1;
  }

  setMetal(i) { this.metal = i; }
  setMode(m) { this.mode = m; this.clear(); }

  // color metálico en t∈[0,1]
  col(t, out) {
    const m = METALS[this.metal]; t = t < 0 ? 0 : t > 1 ? 1 : t;
    if (t < 0.5) out.set(m.hi).lerp(C2.set(m.mid), t * 2); else out.set(m.mid).lerp(C2.set(m.lo), (t - 0.5) * 2);
    return out;
  }

  _geo(name, make) { return this.geos[name] || (this.geos[name] = make()); }
  _mat(opts = {}) {
    const m = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.18, envMap: this.scene.environment, envMapIntensity: 2.4, transparent: true, depthWrite: false, ...opts });
    this.mats.push(m); return m;
  }
  _wire() { const m = new THREE.MeshBasicMaterial({ wireframe: true, transparent: true, depthWrite: false }); this.mats.push(m); return m; }

  _build(mode) {
    const ring = this._geo('ring', () => new THREE.TorusGeometry(1, 0.085, 14, 112));
    const w = { active: false, age: 0, str: 1, group: new THREE.Group(), apply: () => {} };
    w.group.visible = false; this.root.add(w.group);
    const me = this;
    const paint = (m, t, a, k = 0.7) => { me.col(t, C); m.color.copy(C); m.emissive.copy(C).multiplyScalar(k); m.opacity = a < 0 ? 0 : a > 1 ? 1 : a; };
    const ease = (u) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 3);
    if (mode === 1) {
      const A = new THREE.Mesh(ring, this._mat()), B = new THREE.Mesh(ring, this._mat());
      for (const m of [A, B]) { m.rotation.x = 1.12; m.frustumCulled = false; w.group.add(m); }
      w.apply = (u) => {
        const R = (1.2 + 8.8 * me.size) * (0.85 + 0.15 * w.str);
        let r = R * ease(u); A.scale.set(r, r, r * (1 - u * 0.7)); paint(A.material, u, Math.pow(1 - u, 1.3) * me.intensity);
        const u2 = Math.max(0, u - 0.14); r = R * 0.8 * ease(u2); B.visible = u2 > 0; B.scale.set(r, r, r * (1 - u2 * 0.7)); paint(B.material, Math.min(1, u2 + 0.2), Math.pow(1 - u2, 1.5) * 0.55 * me.intensity);
      };
    } else if (mode === 2) {
      const sph = this._geo('sph', () => new THREE.SphereGeometry(1, 48, 32)), ico = this._geo('ico', () => new THREE.IcosahedronGeometry(1, 2));
      const S = new THREE.Mesh(sph, this._mat({ side: THREE.DoubleSide, roughness: 0.12 })), W = new THREE.Mesh(ico, this._wire());
      S.frustumCulled = W.frustumCulled = false; w.group.add(S, W);
      w.apply = (u) => {
        const R = (1 + 9 * me.size) * (0.85 + 0.15 * w.str), r = R * ease(u);
        S.scale.setScalar(r); W.scale.setScalar(r * 1.015); W.rotation.y = u * 1.2;
        paint(S.material, u, Math.pow(1 - u, 1.2) * 0.28 * me.intensity, 0.5);
        me.col(Math.min(1, u * 0.6), C); W.material.color.copy(C); W.material.opacity = Math.pow(1 - u, 1.1) * 0.9 * me.intensity;
      };
    } else if (mode === 3) {
      const rs = [0, 1, 2].map(() => { const m = new THREE.Mesh(ring, this._mat()); m.frustumCulled = false; w.group.add(m); return m; });
      w.apply = (u) => {
        rs.forEach((m, k) => {
          const uk = u * 1.15 - k * 0.1; m.visible = uk > 0 && uk < 1; if (!m.visible) return;
          m.position.z = 9 - uk * 78 * (0.8 + 0.2 * me.size); m.scale.set(4.8 + k * 0.25, 8.1 + k * 0.4, 1.4);
          paint(m.material, Math.min(1, uk * 1.2 + k * 0.1), Math.min(1, uk * 9) * Math.pow(1 - uk, 0.7) * me.intensity);
        });
      };
    } else {
      const A = new THREE.Mesh(ring, this._mat()); A.rotation.x = 0.35; A.frustumCulled = false;
      const NS = 48, shardG = this._geo('shard', () => new THREE.BoxGeometry(0.08, 1, 0.08));
      const sm = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.2, envMap: this.scene.environment, envMapIntensity: 2.4 }); this.mats.push(sm);
      const sh = new THREE.InstancedMesh(shardG, sm, NS); sh.frustumCulled = false; w.group.add(A, sh);
      const rnd = mulberry32(777), d = new Float32Array(NS * 4);
      for (let i = 0; i < NS; i++) { d[i * 4] = (i / NS) * TAU + (rnd() - 0.5) * 0.12; d[i * 4 + 1] = 0.55 + rnd() * 0.45; d[i * 4 + 2] = 0.5 + rnd() * 1.2; d[i * 4 + 3] = (rnd() - 0.5) * 3; }
      w.apply = (u) => {
        const R = (2 + 10 * me.size) * (0.85 + 0.15 * w.str), e = ease(u);
        const r = R * e * 0.8; A.scale.set(r, r, r * (1 - u * 0.7)); paint(A.material, u, Math.pow(1 - u, 1.3) * me.intensity);
        for (let i = 0; i < NS; i++) {
          const a = d[i * 4], rr = 1 + R * e * d[i * 4 + 1], len = d[i * 4 + 2] * (1 - u * 0.92) * (0.5 + 0.5 * w.str) * me.intensity;
          D.position.set(Math.cos(a) * rr, Math.sin(a) * rr, d[i * 4 + 3] * e); D.rotation.set(0, 0, a - Math.PI / 2); D.scale.set(1.2 - u * 0.6, Math.max(0.001, len), 1.2 - u * 0.6); D.updateMatrix(); sh.setMatrixAt(i, D.matrix);
          me.col(Math.min(1, u * 0.9 + (i % 3) * 0.1), C); sh.setColorAt(i, C);
        }
        sh.instanceMatrix.needsUpdate = true; sh.instanceColor.needsUpdate = true;
      };
    }
    return w;
  }

  _pool(mode) { return this.pools[mode] || (this.pools[mode] = Array.from({ length: NW }, () => this._build(mode))); }

  fire(str = 1) {
    if (!this.mode) return false;
    const pool = this._pool(this.mode);
    let w = pool.find((x) => !x.active);
    if (!w) w = pool.reduce((a, b) => (a.age > b.age ? a : b));
    w.active = true; w.age = 0; w.str = Math.min(1.4, Math.max(0.4, str)); w.group.visible = true;
    this.spawned++;
    return true;
  }

  update(dt) {
    if (!this.mode) return;
    const pool = this.pools[this.mode]; if (!pool) return;
    for (const w of pool) {
      if (!w.active) continue;
      w.age += dt; const u = w.age / LIFE;
      if (u >= 1) { w.active = false; w.group.visible = false; continue; }
      w.apply(u);
    }
  }

  clear() { for (const k in this.pools) for (const w of this.pools[k]) { w.active = false; w.group.visible = false; } }
  get activeCount() { const p = this.pools[this.mode]; return p ? p.filter((w) => w.active).length : 0; }
  debug() {
    const p = this.pools[this.mode] || [];
    const mats = this.mats.filter((m) => m.isMeshStandardMaterial);
    return { mode: this.mode, metal: METALS[this.metal].name, active: this.activeCount, visibleDraw: p.reduce((n, w) => n + (w.active ? w.group.children.filter((c) => c.visible).length : 0), 0),
      allMetal: mats.length > 0 && mats.every((m) => m.metalness === 1 && !!m.envMap), geometries: Object.keys(this.geos).length };
  }
  dispose() { this.scene.remove(this.root); for (const g of Object.values(this.geos)) g.dispose(); for (const m of this.mats) m.dispose(); for (const k in this.pools) for (const w of this.pools[k]) w.group.children.forEach((c) => c.dispose && c.dispose()); }
}
