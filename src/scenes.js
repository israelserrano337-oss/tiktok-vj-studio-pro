import * as THREE from 'three';
import { mulberry32, clamp } from './config.js';

const D = new THREE.Object3D();
const C = new THREE.Color();
const TAU = Math.PI * 2;

// Brillo propio (emisivo = color de la pieza × glow): da el aspecto neón sin posprocesado.
function glowPatch(m, glow) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uGlow = glow;
    s.fragmentShader = 'uniform float uGlow;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * uGlow;');
  };
  m.customProgramCacheKey = () => 'glow1';
  return m;
}

// Materiales compartidos. El color lo aportan degradados por instancia / por vértice.
export class SceneKit {
  constructor(scene) {
    this.scene = scene;
    this.glow = { value: 0.55 };
    const mk = (o) => glowPatch(new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.4, ...o }), this.glow);
    this.inst = mk({});                       // InstancedMesh con instanceColor
    this.vert = mk({ vertexColors: true });   // mallas únicas con degradado en los vértices
    this.flat = mk({ vertexColors: true, flatShading: true });
    this.wireE = new THREE.MeshBasicMaterial({ wireframe: true });
    this.wireM = new THREE.MeshBasicMaterial({ wireframe: true });
    this.eqA = new THREE.Color(); this.eqB = new THREE.Color(); this.mA = new THREE.Color(); this.mB = new THREE.Color();
    this.active = null; this.activeMesh = null;
  }
  setPalettes(eq, mesh, glow) {
    this.eqA.set(eq.a); this.eqB.set(eq.b); this.mA.set(mesh.a); this.mB.set(mesh.b);
    this.wireE.color.copy(this.eqB); this.wireM.color.copy(this.mB);
    this.glow.value = glow ? 0.55 : 0.1;
    if (this.activeMesh && this.activeMesh.repaint) this.activeMesh.repaint();
  }
  dispose() { this.inst.dispose(); this.vert.dispose(); this.flat.dispose(); this.wireE.dispose(); this.wireM.dispose(); }
}

class Built {
  constructor(kit) { this.kit = kit; this.group = new THREE.Group(); this.own = []; this.update = () => {}; this.repaint = null; this.phase = 0; }
  geo(g) { this.own.push(g); return g; }
  inst(geometry, material, n) {
    const m = new THREE.InstancedMesh(this.geo(geometry), material, n);
    m.frustumCulled = false;
    this.group.add(m); this.own.push(m);
    return m;
  }
  mesh(geometry, material) { const m = new THREE.Mesh(this.geo(geometry), material); m.frustumCulled = false; this.group.add(m); return m; }
  dispose() { for (const o of this.own) o.dispose && o.dispose(); this.own.length = 0; }
}

function put(im, i, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  D.position.set(x, y, z); D.rotation.set(rx, ry, rz); D.scale.set(sx, sy, sz); D.updateMatrix();
  im.setMatrixAt(i, D.matrix);
}
const paint = (im, i, A, B, t, k = 1) => { C.copy(A).lerp(B, t < 0 ? 0 : t > 1 ? 1 : t); if (k !== 1) C.multiplyScalar(k); im.setColorAt(i, C); };
const DIM = 0.5;   // las mallas quedan en segundo plano: más oscuras que el ecualizador
const band = (c, i) => c.bands[((Math.floor(i) % 32) + 32) % 32];
const mir = (i, n) => Math.min(i, n - 1 - i);

// Degradado en vértices a lo largo de un eje normalizado u∈[0,1] (+ desplazamiento por audio).
function addColors(geo, axis, lo, hi) {
  const pos = geo.attributes.position, n = pos.count, u = new Float32Array(n);
  for (let i = 0; i < n; i++) u[i] = clamp((axis(pos.getX(i), pos.getY(i), pos.getZ(i)) - lo) / (hi - lo), 0, 1);
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.userData.u = u;
}
function tintGeo(geo, A, B, shift) {
  const u = geo.userData.u, col = geo.attributes.color.array;
  for (let i = 0; i < u.length; i++) { C.copy(A).lerp(B, clamp(u[i] + shift, 0, 1)); col[i * 3] = C.r; col[i * 3 + 1] = C.g; col[i * 3 + 2] = C.b; }
  geo.attributes.color.needsUpdate = true;
}

/* ================= 12 ecualizadores (pensados para encuadre vertical 9:16) =================
   Visible a z=0: ±4,5 en X y ±8 en Y. c = { t, te, dt, bands, bass, mids, treble, sens, scale, thick, speed } */
export function buildEq(kit, index, prof) {
  const b = new Built(kit);
  const S = kit.inst, V = kit.vert, g = b.group;
  const A = kit.eqA, B = kit.eqB;
  const sp = (n) => Math.max(6, Math.round(n * prof.seg));
  const pulse = (c) => g.scale.setScalar(c.scale * (1 + c.bass * 0.06 * c.sens));
  const full = (c) => { g.rotation.y = c.te * 0.5; };
  const swing = (c, a) => { g.rotation.y = Math.sin(c.te * 0.5) * a; };
  const finish = (im) => { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; };

  switch (index) {
    case 0: { // radial con núcleo
      const N = 48, im = b.inst(new THREE.BoxGeometry(0.34, 1, 0.34), S, N);
      const core = b.mesh(new THREE.IcosahedronGeometry(1.5, sp(2) > 6 ? 2 : 1), V); addColors(core.geometry, (x, y) => y, -1.5, 1.5);
      b.update = (c) => { pulse(c); swing(c, 0.55); g.rotation.z = c.te * 0.12; const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const v = band(c, mir(i, N) * 1.3), a = (i / N) * TAU, h = Math.min(0.5 + v * c.sens * 2.6, 3), r = 2.4 + h / 2;
          put(im, i, Math.cos(a) * r, Math.sin(a) * r, 0, k, h, k, 0, 0, a - Math.PI / 2); paint(im, i, A, B, 0.15 + v * 0.85); }
        finish(im); const s = 1 + c.bass * 0.35 * c.sens; core.scale.set(s, s, s); core.rotation.y = c.te; tintGeo(core.geometry, A, B, c.bass * 0.4); };
      break; }
    case 1: { // esfera con carcasa de alambre
      const m = b.mesh(new THREE.IcosahedronGeometry(2.8, prof.seg < 0.7 ? 1 : 2), V); addColors(m.geometry, (x, y) => y, -2.8, 2.8);
      const shell = b.mesh(new THREE.IcosahedronGeometry(3.6, 1), kit.wireE);
      b.update = (c) => { pulse(c); full(c); m.scale.set(1 + c.bass * 0.4 * c.sens * c.thick / 1.2, 1 + c.mids * 0.4 * c.sens, 1 + c.treble * 0.4 * c.sens); m.rotation.x = c.te * 0.3;
        const w = 1 + c.mids * 0.15 * c.sens; shell.scale.set(w, w, w); shell.rotation.set(-c.te * 0.25, c.te * 0.2, 0); tintGeo(m.geometry, A, B, c.mids * 0.5); };
      break; }
    case 2: { // columnas desde abajo y desde arriba
      const N = 16, im = b.inst(new THREE.CylinderGeometry(0.26, 0.26, 1, 6), S, N * 2);
      b.update = (c) => { pulse(c); swing(c, 0.4); const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const v = band(c, i * 1.7 + 1), h = Math.min(0.8 + v * c.sens * 5.5, 10), x = (i - (N - 1) / 2) * 0.56;
          put(im, i, x, -7.5 + h / 2, 0, k, h, k); paint(im, i, A, B, 0.1 + v);
          put(im, N + i, x, 7.5 - h * 0.6 / 2, 0, k, h * 0.6, k); paint(im, N + i, B, A, 0.1 + v); }
        finish(im); };
      break; }
    case 3: { // anillos concéntricos inclinados
      const N = 6, im = b.inst(new THREE.TorusGeometry(1, 0.1, 12, sp(48)), S, N);
      b.update = (c) => { pulse(c); full(c); const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const v = band(c, i * 5 + 1), r = 1.1 + i * 0.68 + v * 0.35 * c.sens;
          put(im, i, 0, 0, 0, r, r, (0.7 + v * c.sens * 1.4) * k * 2, Math.sin(c.te * 0.7 + i) * 0.6, Math.cos(c.te * 0.5 + i) * 0.4, c.te * (i % 2 ? 0.4 : -0.4)); paint(im, i, A, B, i / (N - 1) * 0.6 + v * 0.5); }
        finish(im); };
      break; }
    case 4: { // doble hélice con peldaños
      const N = 40, im = b.inst(new THREE.BoxGeometry(0.45, 1, 0.45), S, N * 2), rg = b.inst(new THREE.BoxGeometry(1, 0.1, 0.1), S, N / 4);
      b.update = (c) => { pulse(c); g.rotation.y = c.te * 0.5; const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const a = i * 0.36 + c.te * 0.3, y = (i - (N - 1) / 2) * 0.38, v = band(c, i * 0.8), h = 0.5 + v * c.sens * 1.6;
          put(im, i, Math.cos(a) * 3.2, y, Math.sin(a) * 3.2, k, h, k, 0, -a, 0); paint(im, i, A, B, i / N);
          put(im, N + i, Math.cos(a + Math.PI) * 3.2, y, Math.sin(a + Math.PI) * 3.2, k, h, k, 0, -a, 0); paint(im, N + i, B, A, i / N);
          if (i % 4 === 0) { put(rg, i / 4, 0, y, 0, 6.4, 1, 1, 0, -a, 0); paint(rg, i / 4, A, B, v); } }
        finish(im); finish(rg); };
      break; }
    case 5: { // toroide con núcleo
      const m = b.mesh(new THREE.TorusGeometry(3.1, 1, sp(18), sp(44)), V); addColors(m.geometry, (x, y) => Math.atan2(y, x), -Math.PI, Math.PI);
      const core = b.mesh(new THREE.IcosahedronGeometry(1.1, 1), V); addColors(core.geometry, (x, y) => y, -1.1, 1.1);
      b.update = (c) => { pulse(c); g.rotation.y = c.te * 0.4; m.scale.set(1 + c.bass * 0.25 * c.sens, 1 + c.mids * 0.25 * c.sens, (1 + c.treble * 0.9 * c.sens) * c.thick / 1.2); m.rotation.x = 1 + Math.sin(c.te * 0.5) * 0.35; m.rotation.z = c.te * 0.3;
        const s = 1 + c.bass * 0.8 * c.sens; core.scale.set(s, s, s); core.rotation.y = c.te; tintGeo(m.geometry, A, B, c.bass * 0.4); tintGeo(core.geometry, B, A, c.mids * 0.5); };
      break; }
    case 6: { // cilindro de barras en 3 pisos
      const N = 24, T = 3, im = b.inst(new THREE.BoxGeometry(0.4, 1, 0.4), S, N * T);
      b.update = (c) => { pulse(c); g.rotation.y = c.te * 0.5; const k = c.thick / 1.2;
        for (let t = 0; t < T; t++) for (let i = 0; i < N; i++) { const a = (i / N) * TAU, v = band(c, mir(i, N) * 2 + t * 9), h = Math.min(0.6 + v * c.sens * 3.4, 4.6);
          put(im, t * N + i, Math.cos(a) * 3.2, (t - 1) * 5.2, Math.sin(a) * 3.2, k, h, k, 0, -a, 0); paint(im, t * N + i, A, B, t / 2 * 0.5 + v * 0.7); }
        finish(im); };
      break; }
    case 7: { // espectro de suelo
      const R = 16, Q = 14, im = b.inst(new THREE.BoxGeometry(0.5, 1, 0.5), S, R * Q);
      b.update = (c) => { pulse(c); swing(c, 0.5); const k = c.thick / 1.2;
        for (let r = 0; r < R; r++) for (let q = 0; q < Q; q++) { const v = band(c, q * 2 + r * 0.8), h = 0.35 + v * c.sens * 5.5 * (0.55 + 0.45 * (1 - r / R));
          put(im, r * Q + q, (q - (Q - 1) / 2) * 0.62, -5.5 + h / 2, (r - R / 2) * 0.62, k, h, k); paint(im, r * Q + q, A, B, v * 0.8 + r / R * 0.3); }
        finish(im); };
      break; }
    case 8: { // túnel de anillos de onda
      const N = 9, im = b.inst(new THREE.TorusGeometry(1, 0.07, 10, sp(48)), S, N);
      b.update = (c) => { pulse(c); swing(c, 0.5); const k = c.thick / 1.2;
        for (let i = 0; i < N; i++) { const v = band(c, i * 3.4 + 1), r = 0.9 + i * 0.36 + v * 0.45 * c.sens;
          put(im, i, 0, 0, (i - (N - 1) / 2) * 1.5 + Math.sin(c.te * 2 + i) * 0.5 * c.bass, r, r, 1.8 * k); paint(im, i, A, B, i / (N - 1) * 0.5 + v * 0.6); }
        finish(im); };
      break; }
    case 9: { // cubo espectral 4×4×4
      const im = b.inst(new THREE.BoxGeometry(1, 1, 1), S, 64);
      b.update = (c) => { pulse(c); g.rotation.set(c.te * 0.35, c.te * 0.5, 0); const e = 1.9 * (1 + c.bass * 0.3 * c.sens), k = c.thick / 1.2; let i = 0;
        for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) for (let z = 0; z < 4; z++, i++) { const v = band(c, i * 0.5), s = Math.min((0.5 + v * c.sens * 0.75) * k, 1.6);
          put(im, i, (x - 1.5) * e, (y - 1.5) * e, (z - 1.5) * e, s, s, s); paint(im, i, A, B, (x + y + z) / 9 * 0.6 + v * 0.5); }
        finish(im); };
      break; }
    case 10: { // flor de Fourier en dos capas
      const N1 = 40, N2 = 24, im = b.inst(new THREE.SphereGeometry(0.5, sp(14), sp(12)), S, N1 + N2);
      b.update = (c) => { pulse(c); g.rotation.set(Math.sin(c.te * 0.4) * 0.5, c.te * 0.3, c.te * 0.2); const k = c.thick / 1.2;
        for (let i = 0; i < N1; i++) { const a = (i / N1) * TAU, v = band(c, i * 0.9), r = 3.9 * (0.5 + 0.5 * Math.cos(5 * a)) * (1 + v * 0.25 * c.sens) + 0.6, s = (0.85 + v * c.sens * 0.9) * k;
          put(im, i, Math.cos(a) * r, Math.sin(a) * r, Math.sin(a * 3 + c.te) * 0.9, s, s, s); paint(im, i, A, B, 0.2 + v * 0.8); }
        for (let i = 0; i < N2; i++) { const a = (i / N2) * TAU, v = band(c, i * 1.2 + 6), r = 1.7 * (0.6 + 0.4 * Math.cos(3 * a + Math.PI)) * (1 + v * 0.35 * c.sens), s = (0.5 + v * c.sens * 0.8) * k;
          put(im, N1 + i, Math.cos(a) * r, Math.sin(a) * r, 0.4, s, s, s); paint(im, N1 + i, B, A, 0.2 + v * 0.8); }
        finish(im); };
      break; }
    default: { // 11 racimo de cristales
      const NC = 17, im = b.inst(new THREE.OctahedronGeometry(1, 0), S, NC);
      b.update = (c) => { pulse(c); g.rotation.y = c.te * 0.35; const k = c.thick / 1.2;
        let h = (3.4 + c.bass * 1.8 * c.sens) ; put(im, 0, 0, -5 + h, 0, 1.5 * k, h, 1.5 * k, 0, c.te * 0.3, 0); paint(im, 0, A, B, 0.9);
        for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, v = band(c, i * 3 + 2); h = 1.4 + v * c.sens * 2.6; put(im, 1 + i, Math.cos(a) * 2.6, -5 + h, Math.sin(a) * 2.6, 0.95 * k, h, 0.95 * k, 0, a, 0.15 * Math.sin(a)); paint(im, 1 + i, A, B, 0.2 + v * 0.8); }
        for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + 0.4, v = band(c, i * 3 + 14); h = 1 + v * c.sens * 1.8; put(im, 9 + i, Math.cos(a) * 3.9, -5 + h, Math.sin(a) * 3.9, 0.7 * k, h, 0.7 * k, 0, a, 0); paint(im, 9 + i, B, A, 0.2 + v * 0.8); }
        finish(im); };
    }
  }
  return b;
}

/* ================= 6 mallas (fondo a pantalla completa, con recorrido en profundidad) =================
   c = { t, dt, tm, speed, react, bass } */
export function buildMesh(kit, index, density, prof) {
  const b = new Built(kit);
  const S = kit.inst, g = b.group;
  const n = Math.max(4, Math.round(density * prof.seg));
  const rnd = mulberry32(2024 + index);
  const pulse = (c, amt) => g.scale.setScalar(1 + c.react * amt);
  const finish = (im) => { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; };
  const MA = kit.mA, MB = kit.mB;

  switch (index) {
    case 0: { // túnel rectangular de rejilla
      const sp = 4, W = 10, H = 16, im = b.inst(new THREE.BoxGeometry(1, 1, 1), S, (n + 1) * 4);
      let k = 0;
      for (let i = -1; i < n; i++) { const z = -i * sp;
        put(im, k++, 0, -H / 2, z, W + 0.4, 0.35, 0.35); put(im, k++, 0, H / 2, z, W + 0.4, 0.35, 0.35);
        put(im, k++, -W / 2, 0, z, 0.35, H, 0.35); put(im, k++, W / 2, 0, z, 0.35, H, 0.35); }
      b.repaint = () => { let j = 0; for (let i = -1; i < n; i++) { const t = (i + 1) / (n + 1); for (let q = 0; q < 4; q++) paint(im, j++, MA, MB, t, DIM); } finish(im); };
      b.repaint();
      b.update = (c) => { b.phase = c.tm * 10; g.position.z = b.phase % sp; pulse(c, 0.04); };
      break; }
    case 1: { // túnel de anillos elípticos
      const sp = 4, im = b.inst(new THREE.TorusGeometry(1, 0.05, 8, Math.round(48 * prof.seg)), S, n + 1);
      for (let i = -1; i < n; i++) put(im, i + 1, 0, 0, -i * sp, 4.7, 7.8, 1);
      b.repaint = () => { for (let i = 0; i <= n; i++) paint(im, i, MA, MB, i / (n + 1), DIM); finish(im); };
      b.repaint(); finish(im);
      b.update = (c) => { b.phase = c.tm * 12; g.position.z = b.phase % sp; pulse(c, 0.07); };
      break; }
    case 2: { // pasillo de vigas de cristal
      const sp = 5, R = Math.max(5, Math.round(n * 0.5)), per = 8;
      const geo = new THREE.CylinderGeometry(0.55, 0.95, 4.2, 6); geo.rotateX(Math.PI / 2);
      const solid = b.inst(geo, S, R * per / 2), wire = new THREE.InstancedMesh(geo, kit.wireM, R * per / 2); wire.frustumCulled = false; g.add(wire); b.own.push(wire);
      for (let r = -0; r < R; r++) for (let p = 0; p < per; p++) { const a = (p / per) * TAU + r * 0.45, im = p % 2 ? wire : solid, j = r * per / 2 + (p >> 1);
        put(im, j, Math.cos(a) * 4.1, Math.sin(a) * 7.2, -r * sp, 1, 1, 1, 0, 0, a); }
      b.repaint = () => { for (let r = 0; r < R; r++) for (let p = 0; p < per; p += 2) paint(solid, r * per / 2 + (p >> 1), MA, MB, r / R, DIM); finish(solid); wire.instanceMatrix.needsUpdate = true; };
      b.repaint(); wire.instanceMatrix.needsUpdate = true;
      b.update = (c) => { b.phase = c.tm * 10; g.position.z = b.phase % sp; g.rotation.z = c.tm * 0.12; pulse(c, 0.06); };
      break; }
    case 3: { // valle de terreno: suelo y techo simétricos
      const Wd = Math.max(16, Math.round(44 * prof.seg)), geo = new THREE.PlaneGeometry(40, 60, Wd, Wd);
      addColors(geo, (x, y, z) => z, -3, 4);
      const floor = b.mesh(geo, kit.flat), ceil = new THREE.Mesh(geo, kit.flat); ceil.frustumCulled = false; g.add(ceil);
      floor.rotation.x = -Math.PI / 2; floor.position.set(0, -6.5, -18);
      ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 6.5, -18);
      const pos = geo.attributes.position, col = geo.attributes.color.array, xs = new Float32Array(pos.count), ys = new Float32Array(pos.count), ph = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) { xs[i] = pos.getX(i); ys[i] = pos.getY(i); ph[i] = rnd() * TAU; }
      b.update = (c) => { b.phase = c.tm * 8;
        const amp = 1.1 + c.react * 2.2, off = b.phase;
        for (let i = 0; i < pos.count; i++) { const x = xs[i], y = ys[i] + off, side = Math.abs(x) / 20, lane = 0.25 + side * 1.6;
          const h = (Math.sin(x * 0.45 + y * 0.18) * Math.cos(y * 0.33) * 2.2 + Math.sin(x * 0.9 - y * 0.5 + ph[i] * 0.2) * 0.7 + Math.sin(ph[i] + c.t * 3) * 0.12) * amp * lane + 1;
          pos.setZ(i, h);
          C.copy(MA).lerp(MB, clamp((h + 2) / 7, 0, 1)).multiplyScalar(0.38); col[i * 3] = C.r; col[i * 3 + 1] = C.g; col[i * 3 + 2] = C.b; }
        pos.needsUpdate = true; geo.attributes.color.needsUpdate = true; };
      break; }
    case 4: { // campo de cubos que atraviesas
      const N = Math.round(n * 12), R = 70, im = b.inst(new THREE.BoxGeometry(1, 1, 1), S, N), d = new Float32Array(N * 6);
      for (let i = 0; i < N; i++) { d[i * 6] = (rnd() - 0.5) * 11; d[i * 6 + 1] = (rnd() - 0.5) * 19; d[i * 6 + 2] = rnd() * R; d[i * 6 + 3] = 0.35 + rnd() * 0.75; d[i * 6 + 4] = rnd() * TAU; d[i * 6 + 5] = 0.3 + rnd() * 0.9; }
      b.update = (c) => { b.phase = c.tm * 9; const pu = 1 + c.react * 0.35;
        for (let i = 0; i < N; i++) { const z = 10 - ((d[i * 6 + 2] + b.phase) % R), s = d[i * 6 + 3] * pu, r = d[i * 6 + 4] + c.t * d[i * 6 + 5];
          put(im, i, d[i * 6], d[i * 6 + 1], z, s, s, s, r, r * 0.7, 0); paint(im, i, MA, MB, (10 - z) / R, DIM + 0.1); }
        finish(im); };
      break; }
    default: { // 5 corredor de bloques
      const N = Math.max(24, Math.round(n * 3)), R = Math.max(60, n * 4), im = b.inst(new THREE.BoxGeometry(1, 1, 1), S, N), d = new Float32Array(N * 7);
      for (let i = 0; i < N; i++) { const lane = i % 4, o = i * 7, s = 1.4 + rnd() * 2.2;
        if (lane === 0) { d[o] = -5.2 - rnd() * 0.8; d[o + 1] = (rnd() - 0.5) * 16; } else if (lane === 1) { d[o] = 5.2 + rnd() * 0.8; d[o + 1] = (rnd() - 0.5) * 16; }
        else if (lane === 2) { d[o] = (rnd() - 0.5) * 9; d[o + 1] = 8.6 + rnd() * 0.8; } else { d[o] = (rnd() - 0.5) * 9; d[o + 1] = -8.6 - rnd() * 0.8; }
        d[o + 2] = rnd() * R; d[o + 3] = s * (lane < 2 ? 1 : 1.3); d[o + 4] = s * (lane < 2 ? 2.4 : 1); d[o + 5] = 2 + rnd() * 3; d[o + 6] = rnd() * 0.5; }
      b.update = (c) => { b.phase = c.tm * 9; const pu = 1 + c.react * 0.3;
        for (let i = 0; i < N; i++) { const o = i * 7, z = 10 - ((d[o + 2] + b.phase) % R);
          put(im, i, d[o], d[o + 1], z, d[o + 3] * pu, d[o + 4] * pu, d[o + 5], 0, 0, d[o + 6]); paint(im, i, MA, MB, (10 - z) / R, DIM + 0.1); }
        finish(im); };
    }
  }
  return b;
}
