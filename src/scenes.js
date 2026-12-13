import * as THREE from 'three';
import { mulberry32 } from './config.js';

const D = new THREE.Object3D();            // auxiliar para componer matrices (sin asignaciones por fotograma)
const TAU = Math.PI * 2;

// Materiales compartidos entre escenas: cambiar de paleta recolorea en sitio, sin reconstruir nada.
export class SceneKit {
  constructor(scene) {
    this.scene = scene;
    this.solid = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.5 });
    this.flat = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.5, flatShading: true });
    this.wire = new THREE.MeshBasicMaterial({ wireframe: true });
    this.active = null;
    this.glow = true;
  }
  setColors(a, b, glow) {
    this.glow = glow;
    this.solid.color.set(a);
    this.solid.emissive.set(a);
    this.solid.emissiveIntensity = glow ? 0.3 : 0;
    this.flat.color.set(a); this.flat.emissive.set(a); this.flat.emissiveIntensity = this.solid.emissiveIntensity;
    this.wire.color.set(b);
  }
  clear() {
    if (!this.active) return;
    this.scene.remove(this.active.group);
    this.active.dispose();
    this.active = null;
  }
  set(built) { this.clear(); this.active = built; this.scene.add(built.group); }
  dispose() { this.clear(); this.solid.dispose(); this.flat.dispose(); this.wire.dispose(); }
}

class Built {
  constructor() { this.group = new THREE.Group(); this.own = []; this.update = () => {}; }
  geo(g) { this.own.push(g); return g; }
  inst(geometry, material, n) {
    const m = new THREE.InstancedMesh(this.geo(geometry), material, n);
    m.frustumCulled = false;
    this.group.add(m); this.own.push(m);
    return m;
  }
  mesh(geometry, material) { const m = new THREE.Mesh(this.geo(geometry), material); this.group.add(m); return m; }
  dispose() { for (const o of this.own) o.dispose && o.dispose(); this.own.length = 0; }
}

function put(im, i, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  D.position.set(x, y, z); D.rotation.set(rx, ry, rz); D.scale.set(sx, sy, sz); D.updateMatrix();
  im.setMatrixAt(i, D.matrix);
}
const band = (c, i) => c.bands[((i % 32) + 32) % 32];

/* ---------------- 12 ecualizadores ---------------- */
// c = { t, dt, bands, bass, mids, treble, sens, scale, thick, speed }
export function buildEq(kit, index, prof) {
  const b = new Built();
  const S = kit.solid;
  const seg = prof.seg;
  const sp = (n) => Math.max(6, Math.round(n * seg));
  const g = b.group;
  const spin = (c) => { g.rotation.y += 0.5 * c.dt * c.speed; const p = 1 + c.bass * 0.06 * c.sens; g.scale.setScalar(c.scale * p); };
  switch (index) {
    case 0: { // radial
      const N = 32, im = b.inst(new THREE.BoxGeometry(0.4, 1, 0.4), S, N);
      b.update = (c) => { spin(c); const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const a = (i / N) * TAU, h = 0.3 + band(c, Math.min(i, N - 1 - i) * 2) * c.sens * 3, r = 4.2 + h / 2;
          put(im, i, Math.cos(a) * r, Math.sin(a) * r, 0, k, h, k, 0, 0, a - Math.PI / 2); }
        im.instanceMatrix.needsUpdate = true; };
      break; }
    case 1: { // esfera
      const m = b.mesh(new THREE.IcosahedronGeometry(3, seg < 0.7 ? 1 : 2), S);
      b.update = (c) => { spin(c); m.scale.set(1 + c.bass * 0.5 * c.sens * c.thick / 1.2, 1 + c.mids * 0.5 * c.sens, 1 + c.treble * 0.5 * c.sens); m.rotation.x += c.dt * 0.3; };
      break; }
    case 2: { // columnas
      const N = 20, im = b.inst(new THREE.CylinderGeometry(0.3, 0.3, 1, 6), S, N);
      b.update = (c) => { spin(c); const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const h = 0.4 + band(c, i + 2) * c.sens * 3.5; put(im, i, (i - N / 2 + 0.5) * 0.55, -2.5 + h / 2, 0, k, h, k); }
        im.instanceMatrix.needsUpdate = true; };
      break; }
    case 3: { // anillos concéntricos
      const N = 5, im = b.inst(new THREE.TorusGeometry(1, 0.14, 12, sp(36)), S, N);
      b.update = (c) => { spin(c); const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const v = band(c, i * 6 + 1), r = 1.8 + i + v * 0.4 * c.sens;
          put(im, i, 0, 0, 0, r, r, (0.6 + v * c.sens) * k * 2, Math.sin(c.t * 0.6 + i) * 0.4, 0, 0); }
        im.instanceMatrix.needsUpdate = true; };
      break; }
    case 4: { // hélice
      const N = 36, im = b.inst(new THREE.BoxGeometry(0.4, 1, 0.4), S, N);
      b.update = (c) => { spin(c); const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const a = i * 0.35, h = 0.5 + band(c, i) * c.sens * 1.8; put(im, i, Math.cos(a) * 3.5, (i - N / 2) * 0.25, Math.sin(a) * 3.5, k, h, k, 0, -a, 0); }
        im.instanceMatrix.needsUpdate = true; };
      break; }
    case 5: { // toroide
      const m = b.mesh(new THREE.TorusGeometry(3.8, 1.2 * 0.9, sp(16), sp(40)), S);
      b.update = (c) => { spin(c); m.scale.set(1 + c.bass * 0.3 * c.sens, 1 + c.mids * 0.3 * c.sens, (1 + c.treble * 0.9 * c.sens) * c.thick / 1.2); m.rotation.x = 0.9 + Math.sin(c.t * 0.5) * 0.3; };
      break; }
    case 6: { // cilindro de barras
      const N = 24, im = b.inst(new THREE.BoxGeometry(0.35, 1, 0.35), S, N);
      b.update = (c) => { spin(c); const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const a = (i / N) * TAU, h = 0.5 + band(c, Math.min(i, N - 1 - i) * 2 + 1) * c.sens * 4.5; put(im, i, Math.cos(a) * 3.8, 0, Math.sin(a) * 3.8, k, h, k, 0, -a, 0); }
        im.instanceMatrix.needsUpdate = true; };
      break; }
    case 7: { // suelo
      const R = 10, C = 12, im = b.inst(new THREE.BoxGeometry(0.45, 1, 0.45), S, R * C);
      b.update = (c) => { spin(c); const k = c.thick / 1.2;
        for (let r = 0; r < R; r++) for (let q = 0; q < C; q++) { const h = 0.25 + band(c, Math.floor(q * 2.4 + r * 1.3)) * c.sens * 2.6; put(im, r * C + q, (q - C / 2 + 0.5) * 0.55, -4 + h / 2, (r - R / 2 + 0.5) * 0.55, k, h, k); }
        im.instanceMatrix.needsUpdate = true; };
      break; }
    case 8: { // anillos de onda
      const N = 6, im = b.inst(new THREE.TorusGeometry(1, 0.1, 8, sp(40)), S, N);
      b.update = (c) => { spin(c); const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const r = 1.5 + i * 0.9 + band(c, i * 5 + 2) * 0.7 * c.sens; put(im, i, 0, 0, Math.sin(c.t * 2 + i) * 0.6 * c.bass, r, r, 1.5 * k); }
        im.instanceMatrix.needsUpdate = true; };
      break; }
    case 9: { // cubo multi-sólido
      const im = b.inst(new THREE.BoxGeometry(1, 1, 1), S, 27);
      b.update = (c) => { spin(c); g.rotation.x += c.dt * 0.25 * c.speed; const e = 1.5 * (1 + c.bass * 0.35 * c.sens), k = c.thick / 1.2; let i = 0;
        for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++, i++) { const s = (0.5 + band(c, i) * c.sens * 0.8) * k; put(im, i, x * e, y * e, z * e, s, s, s); }
        im.instanceMatrix.needsUpdate = true; };
      break; }
    case 10: { // flor de Fourier
      const N = 30, im = b.inst(new THREE.SphereGeometry(0.4, sp(12), sp(10)), S, N);
      b.update = (c) => { spin(c); g.rotation.z += c.dt * 0.2 * c.speed; const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const a = (i / N) * TAU, v = band(c, i), r = 3.5 * (0.6 + 0.4 * Math.cos(3 * a)) * (1 + v * 0.5 * c.sens), s = (0.6 + v * c.sens * 0.9) * k;
          put(im, i, Math.cos(a) * r, Math.sin(a) * r, 0, s, s, s); }
        im.instanceMatrix.needsUpdate = true; };
      break; }
    default: { // 11 prisma cristalino
      const m = b.mesh(new THREE.ConeGeometry(1.8, 4, 5), S);
      b.update = (c) => { spin(c); const w = (1 + c.mids * 0.8 * c.sens) * c.thick / 1.2; m.scale.set(w, 1 + c.bass * 0.8 * c.sens, w); };
    }
  }
  return b;
}

/* ---------------- 6 mallas ---------------- */
// c = { t, dt, bass, speed, react, density }
export function buildMesh(kit, index, density, prof) {
  const b = new Built();
  const S = kit.solid, g = b.group;
  const n = Math.max(4, Math.round(density * prof.seg));
  const rnd = mulberry32(1000 + index);
  const pulse = (c, amt) => g.scale.setScalar(1 + c.react * amt);
  switch (index) {
    case 0: { // túnel de rejilla: 4 raíles por segmento
      const sp = 4, im = b.inst(new THREE.BoxGeometry(1, 1, 1), S, (n + 1) * 4);
      let k = 0;
      for (let i = -1; i < n; i++) { const z = -i * sp;
        put(im, k++, 0, -6, z, 22, 0.4, 0.4); put(im, k++, 0, 6, z, 22, 0.4, 0.4);
        put(im, k++, -11, 0, z, 0.4, 12, 0.4); put(im, k++, 11, 0, z, 0.4, 12, 0.4); }
      im.instanceMatrix.needsUpdate = true;
      b.update = (c) => { g.position.z = (c.t * c.speed * 10) % sp; pulse(c, 0.05); };
      break; }
    case 1: { // túnel de anillos
      const sp = 5, im = b.inst(new THREE.TorusGeometry(6, 0.35, sp * 2 + 4, Math.round(32 * prof.seg)), S, n + 1);
      for (let i = -1; i < n; i++) put(im, i + 1, 0, 0, -i * sp, 1, 1, 1);
      im.instanceMatrix.needsUpdate = true;
      b.update = (c) => { g.position.z = (c.t * c.speed * 12) % sp; pulse(c, 0.08); };
      break; }
    case 2: { // caleidoscopio de prismas
      const N = Math.max(6, Math.round(n * 0.6)), geo = new THREE.CylinderGeometry(1.5, 2.5, 4, 6);
      const a = b.inst(geo, S, Math.ceil(N / 2)), w = new THREE.InstancedMesh(geo, kit.wire, Math.floor(N / 2));
      w.frustumCulled = false; g.add(w); b.own.push(w);
      for (let i = 0; i < N; i++) { const im = i % 2 ? w : a, j = i >> 1; put(im, j, Math.sin(i) * 8, Math.cos(i) * 8, -i * 4, 1, 1, 1, Math.PI / 4); }
      a.instanceMatrix.needsUpdate = true; w.instanceMatrix.needsUpdate = true;
      b.update = (c) => { g.rotation.y += c.dt * c.speed * 0.5; pulse(c, 0.25); };
      break; }
    case 3: { // terreno deformable
      const W = Math.max(12, Math.round(32 * prof.seg)), geo = new THREE.PlaneGeometry(30, 40, W, W);
      const m = b.mesh(geo, kit.flat);
      m.rotation.x = -Math.PI / 2.8; m.position.set(0, -5, -10);
      const pos = geo.attributes.position, xs = new Float32Array(pos.count), ys = new Float32Array(pos.count), ph = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) { xs[i] = pos.getX(i); ys[i] = pos.getY(i); ph[i] = rnd() * TAU; }
      b.update = (c) => {
        const amp = 1 + c.react * 2.2, tt = c.t * c.speed;
        for (let i = 0; i < pos.count; i++) pos.setZ(i, (Math.sin(xs[i] * 0.45 + tt * 1.6) * Math.cos(ys[i] * 0.38 - tt * 1.1) * 1.4 + Math.sin(ph[i] + tt * 3) * 0.25) * amp);
        pos.needsUpdate = true;
      };
      break; }
    case 4: { // nube de cubos
      const N = Math.round(n * 8), im = b.inst(new THREE.BoxGeometry(0.5, 0.5, 0.5), S, N), rot = new Float32Array(N * 3), pp = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) { pp[i * 3] = (rnd() - 0.5) * 25; pp[i * 3 + 1] = (rnd() - 0.5) * 35; pp[i * 3 + 2] = (rnd() - 0.5) * 40 - 10; rot[i * 3] = rnd() * TAU; rot[i * 3 + 1] = rnd() * TAU; rot[i * 3 + 2] = rnd() * 0.6 + 0.2; }
      b.update = (c) => { g.rotation.y += c.dt * c.speed * 0.5; pulse(c, 0.25);
        for (let i = 0; i < N; i++) put(im, i, pp[i * 3], pp[i * 3 + 1], pp[i * 3 + 2], 1, 1, 1, rot[i * 3] + c.t * rot[i * 3 + 2], rot[i * 3 + 1] + c.t * rot[i * 3 + 2] * 0.7, 0);
        im.instanceMatrix.needsUpdate = true; };
      break; }
    default: { // 5 laberinto
      const N = Math.max(8, Math.round(n * 0.8)), im = b.inst(new THREE.BoxGeometry(3, 8, 3), S, N);
      for (let i = 0; i < N; i++) put(im, i, (rnd() - 0.5) * 18, (rnd() - 0.5) * 20, -i * 4 - 5, 1, 1, 1);
      im.instanceMatrix.needsUpdate = true;
      b.update = (c) => { g.rotation.y += c.dt * c.speed * 0.5; pulse(c, 0.25); };
    }
  }
  return b;
}

