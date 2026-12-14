// Capa de efectos 2D/3D sobre foto o escena: etiquetas, bokeh, estrella, rayas de luz, cuadrícula y polvo.
// Cada partícula es una función cerrada de (instante de nacimiento, semilla, t): el registro de eventos
// (golpes, saltos) es lo único que se guarda; evaluate(t) no depende de fotogramas anteriores.
import * as THREE from 'three';

export const OV_PALETTES = [
  { name: 'Confeti vivo', c: ['#ff3b5c', '#ffb300', '#ffe600', '#27d36b', '#2fa8ff', '#a45bff', '#ff7ad9'] },
  { name: 'Neón', c: ['#00f0ff', '#ff00a8', '#7a5cff', '#00ffa3', '#ffee00'] },
  { name: 'Pastel', c: ['#ffd1dc', '#c8f7dc', '#cfe8ff', '#fff3b0', '#e5d1ff'] },
  { name: 'Caramelo', c: ['#ff5e5e', '#ff9a3d', '#ffd93d', '#fff1d6', '#ff7bb0'] },
  { name: 'Hielo', c: ['#e8fbff', '#9ee7ff', '#5ab8ff', '#b9a6ff', '#ffffff'] },
  { name: 'Metal', c: ['#ffd76a', '#e8edf5', '#e8894f', '#9fb4cc', '#f0b6b0'] }
];
export const BURST_STYLES = ['Mezcla', 'Lluvia', 'Filas', 'Abanico'];

const W = 9, H = 16;
const CAP = { tag: 96, disc: 44, ring: 20, dust: 40, star: 1, streak: 6, grid: 1 };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeOutBack = (x) => { const c1 = 1.9, c3 = c1 + 1, t = clamp(x, 0, 1) - 1; return 1 + c3 * t * t * t + c1 * t * t; };
function hash(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const VERT = `
attribute vec3 aPos; attribute vec3 aRot; attribute vec2 aSize; attribute vec3 aCol; attribute vec3 aCol2; attribute vec2 aA;
varying vec2 vUv; varying vec3 vC1; varying vec3 vC2; varying float vAlpha; varying float vP; varying float vFace; varying float vAsp;
void main(){
  vUv = uv; vC1 = aCol; vC2 = aCol2; vAlpha = aA.x; vP = aA.y; vAsp = aSize.x / max(aSize.y, 0.0001);
  vec3 p = vec3(position.xy * aSize, 0.0);
  float cx = cos(aRot.x), sx = sin(aRot.x), cy = cos(aRot.y), sy = sin(aRot.y), cz = cos(aRot.z), sz = sin(aRot.z);
  mat3 rx = mat3(1.,0.,0., 0.,cx,sx, 0.,-sx,cx);
  mat3 ry = mat3(cy,0.,-sy, 0.,1.,0., sy,0.,cy);
  mat3 rz = mat3(cz,sz,0., -sz,cz,0., 0.,0.,1.);
  mat3 R = rz * ry * rx;
  vFace = abs((R * vec3(0.,0.,1.)).z);
  gl_Position = projectionMatrix * viewMatrix * vec4(aPos + R * p, 1.0);
}`;
const FRAG = `
precision highp float; uniform int uShape; uniform float uTime;
varying vec2 vUv; varying vec3 vC1; varying vec3 vC2; varying float vAlpha; varying float vP; varying float vFace; varying float vAsp;
float rbox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q,0.)) + min(max(q.x,q.y),0.) - r; }
float star(vec2 p, float r){ // estrella de 5 puntas
  float a = atan(p.x, p.y), d = length(p);
  float k = 0.5 + 0.5 * cos(a * 5.0);
  float rr = r * mix(0.42, 1.0, pow(k, 1.6)); return d - rr; }
void main(){
  vec2 p = vUv - 0.5; float a = 0.0; vec3 col = vC1;
  if (uShape == 0) { // etiqueta
    vec2 q = vec2(p.x * vAsp, p.y); float d = rbox(q, vec2(0.5 * vAsp, 0.5), 0.16 * min(1.0, vAsp));
    float body = 1.0 - smoothstep(-0.02, 0.02, d);
    col = mix(vC1, vC2, vUv.x + 0.25 * vUv.y);
    float gloss = smoothstep(0.0, 0.5, sin((vUv.x * 1.1 - vUv.y * 0.9 + 0.2) * 5.0) * 0.5 + 0.1) * 0.14; col += gloss;
    float rim = smoothstep(-0.10, -0.01, d) * 0.22; col += rim;
    col *= mix(0.72, 1.12, vFace);
    vec2 e = vec2(q.x + 0.5 * vAsp - 0.11, p.y); float hole = 1.0 - smoothstep(0.035, 0.05, length(e));
    col = mix(col, vec3(0.06), hole * 0.7);
    a = body * 0.86;
  } else if (uShape == 1) { // bokeh relleno
    float r = length(p) * 2.0; float body = smoothstep(1.0, 0.55, r); float rim = smoothstep(0.18, 0.0, abs(r - 0.86)) * 0.5;
    a = body * 0.62 + rim; col = vC1 * (1.0 + 0.35 * (1.0 - r)) + rim * 0.4;
  } else if (uShape == 2) { // aro
    float r = length(p) * 2.0; float w = mix(0.07, 0.16, vP); a = smoothstep(w, 0.0, abs(r - 0.82)) * 0.9 + smoothstep(1.0, 0.7, r) * 0.08;
  } else if (uShape == 3) { // estrella en círculo azul
    float r = length(p) * 2.0; float disc = 1.0 - smoothstep(0.92, 1.0, r);
    float rim = smoothstep(0.14, 0.0, abs(r - 0.86));
    vec3 base = mix(vec3(0.08, 0.18, 0.42), vC2, rim);
    float s = 1.0 - smoothstep(-0.02, 0.02, star(p * 2.0, 0.64));
    col = mix(base, vC1, s); col += s * (0.2 - 0.3 * length(p)); a = disc * 0.97;
  } else if (uShape == 4) { // raya de luz
    float u = vUv.x; float core = smoothstep(0.5, 0.0, abs(p.y) * 2.0); a = pow(core, 2.2) * sin(3.14159 * u) ; col = mix(vC1, vec3(1.0), core * 0.7);
  } else if (uShape == 5) { // cuadrícula fina (tercios)
    vec2 g = abs(fract(vUv * 3.0 + 0.0) - 0.0); vec2 e = min(g, 1.0 - g);
    float line = 0.0; vec2 fw = fwidth(vUv * 3.0) * 1.2; vec2 s = smoothstep(fw, vec2(0.0), e);
    float inner = step(0.001, vUv.x) * step(vUv.x, 0.999) * step(0.001, vUv.y) * step(vUv.y, 0.999);
    line = max(s.x, s.y) * inner; col = vec3(0.04, 0.03, 0.05); a = line * 0.38;
  } else { // polvo
    float r = length(p) * 2.0; a = smoothstep(1.0, 0.0, r); col = vec3(1.0, 0.97, 0.9);
  }
  gl_FragColor = vec4(col, a * vAlpha);
}`;

class Layer {
  constructor(shape, cap, blending = THREE.NormalBlending) {
    this.cap = cap; this.n = 0; this.sumA = 0;
    const base = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    const mk = (size) => new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size).setUsage(THREE.DynamicDrawUsage);
    this.a = { aPos: mk(3), aRot: mk(3), aSize: mk(2), aCol: mk(3), aCol2: mk(3), aA: mk(2) };
    for (const k in this.a) g.setAttribute(k, this.a[k]);
    g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uShape: { value: shape }, uTime: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false, blending });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = shape;
  }
  begin() { this.n = 0; this.sumA = 0; }
  push(x, y, z, rx, ry, rz, w, h, c1, c2, alpha, p = 0) {
    if (this.n >= this.cap || alpha <= 0.004) return false; const i = this.n++, a = this.a; this.sumA += alpha;
    a.aPos.setXYZ(i, x, y, z); a.aRot.setXYZ(i, rx, ry, rz); a.aSize.setXY(i, w, h);
    a.aCol.setXYZ(i, c1.r, c1.g, c1.b); a.aCol2.setXYZ(i, c2.r, c2.g, c2.b); a.aA.setXY(i, alpha, p); return true;
  }
  end() { for (const k in this.a) this.a[k].needsUpdate = true; this.mesh.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0; }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); }
}

export class Overlay {
  constructor() {
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, -50, 50); this.cam.position.z = 10;
    this.L = {
      tag: new Layer(0, CAP.tag), disc: new Layer(1, CAP.disc), ring: new Layer(2, CAP.ring), dust: new Layer(6, CAP.dust),
      star: new Layer(3, CAP.star), streak: new Layer(4, CAP.streak, THREE.AdditiveBlending), grid: new Layer(5, CAP.grid)
    };
    for (const k in this.L) this.scene.add(this.L[k].mesh);
    this.palette = OV_PALETTES[0].c.map((h) => new THREE.Color(h));
    this.bursts = []; this.kicks = []; this.hops = []; this.streaks = [];
    this.kickCount = 0; this.energy = 0; this.fast = 0; this.slow = 0; this.lastDrop = -99; this.drops = 0; this.stats = { tags: 0, discs: 0, rings: 0, dust: 0, burstCount: 0 };
    this._c1 = new THREE.Color(); this._c2 = new THREE.Color();
  }
  setPalette(i) { this.palette = OV_PALETTES[i].c.map((h) => new THREE.Color(h)); }
  clear() { this.bursts.length = 0; this.kicks.length = 0; this.hops.length = 0; this.streaks.length = 0; this.kickCount = 0; }

  // ---- entrada: música ----
  // Energía suave (lenta) y rápida. Devuelve true si detecta un "drop" (subida brusca tras un tramo tranquilo).
  feed(dt, a) {
    const e = clamp(a.bass * 0.5 + a.mids * 0.3 + a.treble * 0.2, 0, 1.5);
    this.fast += (e - this.fast) * (1 - Math.exp(-dt / 0.18)); this.slow += (e - this.slow) * (1 - Math.exp(-dt / 2.5));
    this.energy = clamp(this.slow * 1.7, 0, 1);
    return false;
  }
  checkDrop(t) { if (this.fast > this.slow * 1.7 + 0.08 && this.fast > 0.28 && t - this.lastDrop > 4) { this.lastDrop = t; this.drops++; return true; } return false; }
  onKick(t, strength, p) {
    this.kicks.push(t); this.kickCount++; const k = this.kickCount;
    const style = p.style === 0 ? [1, 2, 3, 1, 2][k % 5] : p.style;
    if (p.tags) this.fireBurst(t, style, 0.6 + 0.9 * strength, k);
    if (k % 2 === 0) this.hops.push({ t, id: k });
    if (k % 6 === 0 && this.energy > 0.25) this.streaks.push({ t, id: k });
    this._prune(t);
  }
  fireBurst(t, style, str, id) { this.bursts.push({ t, style: style || 1, str, id: id ?? ++this.kickCount }); this.stats.burstCount++; }
  _prune(t) {
    while (this.bursts.length && t - this.bursts[0].t > 3.2) this.bursts.shift();
    while (this.kicks.length && t - this.kicks[0] > 4) this.kicks.shift();
    while (this.hops.length > 3) this.hops.shift();
    while (this.streaks.length && t - this.streaks[0].t > 1.2) this.streaks.shift();
  }
  lastKick(t) { for (let i = this.kicks.length - 1; i >= 0; i--) if (this.kicks[i] <= t) return this.kicks[i]; return -99; }
  pulse(t, rate = 7) { return Math.exp(-(t - this.lastKick(t)) * rate); }

  // ---- evaluación pura ----
  // p: {tags,bokeh,star,streaks,grid,dust,density,size,react,seed,zone:{on,x,y,r,prot},dens (0..1 energía)}
  evaluate(t, p) {
    const L = this.L, pal = this.palette, np = pal.length, seed = p.seed | 0, sz = p.size, pul = this.pulse(t) * p.react;
    const zoneA = (x, y) => { const z = p.zone; if (!z || !z.on) return 1; const dx = (x - z.x * W / 2) / (W / 2), dy = (y - z.y * H / 2) / (W / 2); const d = Math.hypot(dx, dy); return 1 - z.prot * (1 - sstep(z.r * 0.8, z.r * 1.15, d)); };
    const col = (i, j, k) => { const a = pal[Math.floor(hash(seed, i, j) * np) % np], b = pal[(Math.floor(hash(seed, i, j) * np) + 1 + Math.floor(hash(seed, i, j + 9) * 2)) % np]; return [a, b]; };
    for (const k in L) L[k].begin();
    const dens = clamp(p.density * (0.18 + 0.95 * this.energy), 0, 2.2);

    // --- etiquetas ---
    let tags = 0;
    if (p.tags) for (let bi = this.bursts.length - 1; bi >= 0 && tags < CAP.tag; bi--) {
      const b = this.bursts[bi], tau0 = t - b.t; if (tau0 < 0 || tau0 > 3) continue;
      const n = Math.max(3, Math.round((4 + 5 * b.str) * p.density * (0.55 + 0.6 * this.energy))), ox = (hash(seed, b.id, 77) - 0.5) * 5;
      for (let j = 0; j < n && tags < CAP.tag; j++) {
        const h1 = hash(seed, b.id, j * 3 + 1), h2 = hash(seed, b.id, j * 3 + 2), h3 = hash(seed, b.id, j * 3 + 3);
        let x, y, tau, life = 2.4, rx, ry, rz, sc = 1;
        if (b.style === 2) { // filas escalonadas: entran una a una, se quedan y caen
          const cols = 3, c = j % cols, r = Math.floor(j / cols), delay = j * 0.07; tau = tau0 - delay; if (tau < 0) continue;
          const gx = -2.7 + ox * 0.35 + c * 1.35 + (r % 2) * 0.35, gy = 3.6 - r * 1.05;
          const fall = Math.max(0, tau - 1.05); x = gx + (h1 - 0.5) * 0.2; y = gy - 4.2 * fall * fall - 0.4 * fall;
          sc = easeOutBack(tau / 0.22); rz = (h2 - 0.5) * 0.7 + fall * (h3 - 0.5) * 3; rx = 0.25 * Math.sin(tau * 2 + j) + fall * 2.2; ry = 0.2 * Math.sin(tau * 1.5 + j * 2);
        } else if (b.style === 3) { // abanico desde un punto
          tau = tau0 - j * 0.012; if (tau < 0) continue; const ang = (j / n) * 6.2832 + (h1 - 0.5) * 0.5, sp = (3.2 + h2 * 5) * (0.6 + 0.5 * b.str);
          x = ox * 0.4 + Math.cos(ang) * sp * tau * (1 - 0.18 * tau); y = -1.5 + Math.sin(ang) * sp * tau * (1 - 0.18 * tau) - 3.4 * tau * tau;
          rx = tau * (2 + h3 * 5); ry = tau * (1 + h1 * 3); rz = ang + tau * (h2 - 0.5) * 6; sc = easeOutBack(tau / 0.15);
        } else { // lluvia
          tau = tau0 - h3 * 0.45; if (tau < 0) continue; x = (h1 - 0.5) * (W - 1.2) + Math.sin(tau * 2 + j) * 0.25; y = H / 2 + 0.8 - (3.2 + h2 * 4.2) * tau - 1.2 * tau * tau;
          rx = tau * (2 + h2 * 5); ry = tau * (1 + h1 * 3); rz = (h3 - 0.5) * 1.6 + tau * (h1 - 0.5) * 3; sc = 1;
        }
        if (tau > life || y < -H / 2 - 1.5 || Math.abs(x) > W / 2 + 2) continue;
        const fade = sstep(0, 0.1, tau) * (1 - sstep(life - 0.55, life, tau)); const [c1, c2] = col(b.id, j);
        const w = (1.0 + h2 * 0.55) * sz * sc, h = (0.52 + h1 * 0.2) * sz * sc;
        if (L.tag.push(x, y, 0, rx, ry, rz, w, h, c1, c2, fade * zoneA(x, y) * (0.78 + 0.22 * Math.min(1, b.str)))) tags++;
      }
    }
    this.stats.tags = tags;

    // --- bokeh, aros y polvo: su número sigue la energía de la canción ---
    let nd = 0, nr = 0, nu = 0;
    if (p.bokeh) {
      const vis = (i, N) => clamp(dens * N - i, 0, 1);
      for (let i = 0; i < CAP.disc; i++) { const v = vis(i, CAP.disc * 0.62); if (v <= 0) continue;
        const h1 = hash(seed, i, 501), h2 = hash(seed, i, 502), h3 = hash(seed, i, 503), h4 = hash(seed, i, 504);
        const x = (h1 - 0.5) * (W + 1) + Math.sin(t * (0.15 + h4 * 0.3) + h3 * 6) * 0.6, y = ((h2 * H + t * (0.18 + 0.35 * h4)) % (H + 3)) - H / 2 - 1.5 ;
        const s = (0.55 + h3 * 1.25) * sz * (1 + 0.28 * pul), [c1] = col(i, 3);
        if (L.disc.push(x, y, 0, 0, 0, 0, s, s, c1, c1, v * (0.5 + 0.5 * (1 - h3)) * zoneA(x, y) * (0.65 + 0.35 * Math.min(1, pul + 0.4)))) nd++; }
      for (let i = 0; i < CAP.ring; i++) { const v = vis(i, CAP.ring * 0.7); if (v <= 0) continue;
        const h1 = hash(seed, i, 601), h2 = hash(seed, i, 602), h3 = hash(seed, i, 603), h4 = hash(seed, i, 604);
        const x = (h1 - 0.5) * (W + 1) + Math.cos(t * (0.2 + h4 * 0.3) + h3 * 6) * 0.7, y = ((h2 * H + t * (0.22 + 0.3 * h4)) % (H + 3)) - H / 2 - 1.5;
        const s = (0.6 + h3 * 1.0) * sz * (1 + 0.35 * pul), [c1] = col(i, 5);
        if (L.ring.push(x, y, 0, 0, 0, 0, s, s, c1, c1, v * 0.85 * zoneA(x, y), clamp(pul, 0, 1))) nr++; }
    }
    if (p.dust) for (let i = 0; i < CAP.dust; i++) { const v = clamp(dens * CAP.dust * 0.8 - i, 0, 1); if (v <= 0) continue;
      const h1 = hash(seed, i, 701), h2 = hash(seed, i, 702), h3 = hash(seed, i, 703);
      const x = (h1 - 0.5) * W + Math.sin(t * 0.6 + h3 * 9) * 0.3, y = ((h2 * H - t * (0.25 + 0.5 * h3)) % H + H) % H - H / 2, s = (0.06 + h3 * 0.09) * sz;
      if (L.dust.push(x, y, 0, 0, 0, 0, s, s, pal[0], pal[0], v * (0.45 + 0.4 * Math.sin(t * 3 + i)) * zoneA(x, y))) nu++; }
    this.stats.discs = nd; this.stats.rings = nr; this.stats.dust = nu;
    this._alpha = () => L.tag.sumA + L.disc.sumA + L.ring.sumA + L.dust.sumA + L.star.sumA;

    // --- estrella: salta de sitio con cada 2.º golpe ---
    if (p.star && this.hops.length) {
      const hp = (id) => [(hash(seed, id, 901) - 0.5) * (W - 3), -5.8 + hash(seed, id, 902) * 7.5];
      const cur = this.hops[this.hops.length - 1], prev = this.hops.length > 1 ? this.hops[this.hops.length - 2] : null;
      const [x1, y1] = hp(cur.id), [x0, y0] = prev ? hp(prev.id) : [x1, y1 - 2];
      const k = clamp((t - cur.t) / 0.24, 0, 1), e = easeOutBack(k), arc = Math.sin(k * Math.PI) * 1.1;
      const x = x0 + (x1 - x0) * e, y = y0 + (y1 - y0) * e + arc + 0.07 * Math.sin(t * 3), s = (0.95 + 0.22 * (1 - k) + 0.1 * pul) * sz;
      L.star.push(x, y, 0.5, 0, 0, Math.sin(t * 1.3) * 0.12, s, s, pal[2 % np], new THREE.Color('#2fa8ff'), (1 - sstep(2.6, 3.6, t - cur.t)) * zoneA(x, y));
    }
    // --- rayas de luz ---
    if (p.streaks) for (const s of this.streaks) { const tau = t - s.t; if (tau < 0 || tau > 0.6) continue; const dir = hash(seed, s.id, 33) > 0.5 ? 1 : -1, y = (hash(seed, s.id, 34) - 0.5) * 9, k = tau / 0.6;
      L.streak.push(dir * (-W * 0.6 + W * 1.2 * k) , y, 0.2, 0, 0, dir * 0.05 + (hash(seed, s.id, 35) - 0.5) * 0.2, 7.5 * sz, 0.18 * sz, pal[1 % np], pal[1 % np], Math.sin(k * Math.PI) * 0.95 * zoneA(0, y)); }
    // --- cuadrícula ---
    if (p.grid) L.grid.push(0, 0, -1, 0, 0, 0, W, H, pal[0], pal[0], 0.5 + 0.5 * Math.min(1, pul));
    for (const k in L) L[k].end();
  }
  debug() { return { alpha: this._alpha ? +this._alpha().toFixed(3) : 0, ...this.stats, bursts: this.bursts.length, kicks: this.kickCount, hops: this.hops.length, energy: +this.energy.toFixed(3), drops: this.drops, draws: Object.values(this.L).filter((l) => l.n > 0).length }; }
  dispose() { for (const k in this.L) this.L[k].dispose(); }
}

// ---- foto de fondo (en el mismo canvas, para que llegue a la exportación) ----
const BG_V = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }`;
const BG_F = `precision highp float; uniform sampler2D uTex; uniform vec2 uCover; uniform float uZoom, uRot, uWarm, uVig, uFlash, uLeak; uniform vec2 uShift; uniform vec3 uFlashCol;
varying vec2 vUv;
void main(){
  vec2 p = (vUv - 0.5); float c = cos(uRot), s = sin(uRot); p = mat2(c, -s, s, c) * p / uZoom + uShift;
  vec2 uv = p * uCover + 0.5; vec3 col = texture2D(uTex, uv).rgb;
  col = mix(col, col * vec3(1.12, 0.97, 0.80) + vec3(0.035, 0.005, -0.02), uWarm);
  col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, 1.0 + 0.25 * uWarm);
  float v = length((vUv - 0.5) * vec2(1.0, 0.8)); col *= 1.0 - uVig * smoothstep(0.28, 0.78, v);
  float leak = smoothstep(0.9, 0.0, length(vUv - vec2(1.0, 0.95))) * uLeak; col += uFlashCol * leak * 0.55;
  col += uFlashCol * uFlash * 0.22;
  gl_FragColor = vec4(col, 1.0);
}`;
export class PhotoBg {
  constructor() {
    this.scene = new THREE.Scene(); this.cam = new THREE.Camera();
    this.mat = new THREE.ShaderMaterial({ vertexShader: BG_V, fragmentShader: BG_F, depthTest: false, depthWrite: false,
      uniforms: { uTex: { value: null }, uCover: { value: new THREE.Vector2(1, 1) }, uZoom: { value: 1.06 }, uRot: { value: 0 }, uWarm: { value: 0.3 }, uVig: { value: 0.35 }, uFlash: { value: 0 }, uLeak: { value: 0 }, uShift: { value: new THREE.Vector2() }, uFlashCol: { value: new THREE.Color(1, 0.7, 0.4) } } });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat); this.mesh.frustumCulled = false; this.scene.add(this.mesh);
    this.tex = null; this.info = null;
  }
  // Decodifica con createImageBitmap (sin URLs) y reduce a 1280 px de alto como máximo.
  async load(file, aspect) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const sc = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * sc)), h = Math.max(1, Math.round(bmp.height * sc));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(bmp, 0, 0, w, h); bmp.close();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.flipY = true; tex.needsUpdate = true;
    this.dispose(); this.tex = tex; this.mat.uniforms.uTex.value = tex; this.info = { w, h, name: file.name };
    const ia = w / h; // ajuste «cover» al formato 9:16
    this.mat.uniforms.uCover.value.set(ia > aspect ? aspect / ia : 1, ia > aspect ? 1 : ia / aspect);
    return this.info;
  }
  clear() { this.dispose(); this.mat.uniforms.uTex.value = null; this.info = null; }
  dispose() { if (this.tex) { this.tex.dispose(); this.tex = null; } }
}
