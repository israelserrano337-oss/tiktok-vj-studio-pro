// Genera el icono 3D (PNG + ICO) renderizando una escena Three.js dentro de la propia app.
import { _electron as electron } from 'playwright'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = await electron.launch({ args: [root], env: { ...process.env, VJ_TEST: '1' } });
const page = await app.firstWindow();
await page.waitForFunction(() => window.__vj && window.__vj.stats.frames > 5);
const sizes = [16, 24, 32, 48, 64, 128, 256];
const res = await page.evaluate(async (sizes) => {
  const { THREE, scene: appScene } = window.__vj;
  const N = 1024, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const r = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setClearColor(0x000000, 0); r.setSize(N, N, false); r.outputColorSpace = THREE.LinearSRGBColorSpace;
  const sc = new THREE.Scene(); sc.environment = appScene.environment; sc.environmentIntensity = 0.9;
  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50); cam.position.set(0, 0.2, 11.5); cam.lookAt(0, 0, 0);
  const root = new THREE.Group(); sc.add(root);
  const rr = (w, h, rad) => { const s = new THREE.Shape(); const x = -w / 2, y = -h / 2; s.moveTo(x + rad, y); s.lineTo(x + w - rad, y); s.quadraticCurveTo(x + w, y, x + w, y + rad); s.lineTo(x + w, y + h - rad); s.quadraticCurveTo(x + w, y + h, x + w - rad, y + h); s.lineTo(x + rad, y + h); s.quadraticCurveTo(x, y + h, x, y + h - rad); s.lineTo(x, y + rad); s.quadraticCurveTo(x, y, x + rad, y); return s; };
  const grad = (geo, a, b, axis) => { const p = geo.attributes.position, c = new Float32Array(p.count * 3), A = new THREE.Color(a), B = new THREE.Color(b), t = new THREE.Color(); geo.computeBoundingBox(); const lo = geo.boundingBox.min[axis], hi = geo.boundingBox.max[axis];
    for (let i = 0; i < p.count; i++) { t.copy(A).lerp(B, (p.getComponent(i, axis === 'x' ? 0 : 1) - lo) / (hi - lo)); c[i * 3] = t.r; c[i * 3 + 1] = t.g; c[i * 3 + 2] = t.b; } geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); };
  // aro de neón degradado (detrás) + placa oscura biselada
  const rimG = new THREE.ExtrudeGeometry(rr(5.0, 5.0, 1.15), { depth: 0.35, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1, bevelSegments: 6, curveSegments: 24 }); grad(rimG, 0x00f0ff, 0xff0090, 'y');
  const rim = new THREE.Mesh(rimG, new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.0, roughness: 0.25, metalness: 0.3 }));
  rim.material.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.7;'); };
  rim.position.z = -0.1; root.add(rim);
  const plateG = new THREE.ExtrudeGeometry(rr(4.45, 4.45, 0.95), { depth: 0.4, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 6, curveSegments: 24 });
  const plate = new THREE.Mesh(plateG, new THREE.MeshPhysicalMaterial({ color: 0x0a0a22, metalness: 0.7, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1 }));
  plate.position.z = 0.28; root.add(plate);
  // ecualizador: 5 barras cápsula con degradado cian → magenta y brillo
  const hs = [1.2, 2.2, 3.1, 1.9, 2.6], cols = [[0x00f0ff, 0x4d7cff], [0x00ffc8, 0x00a8ff], [0x7a5cff, 0xff2bd6], [0xff2bd6, 0xff6a3d], [0xffd000, 0xff2a00]];
  hs.forEach((h, i) => { const g = new THREE.CapsuleGeometry(0.33, h, 10, 24); grad(g, cols[i][0], cols[i][1], 'y');
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.25 }); m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.55;'); };
    const bar = new THREE.Mesh(g, m); bar.position.set((i - 2) * 0.78, -1.55 + h / 2 + 0.33, 0.95); root.add(bar); });
  sc.add(new THREE.AmbientLight(0xffffff, 0.5)); const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(-4, 6, 8); sc.add(key);
  const p1 = new THREE.PointLight(0x00e5ff, 60, 30, 1.4); p1.position.set(-5, -3, 5); sc.add(p1); const p2 = new THREE.PointLight(0xff2bd6, 60, 30, 1.4); p2.position.set(5, 3, 5); sc.add(p2);
  root.rotation.set(0.22, -0.5, 0.0);
  r.render(sc, cam);
  const out = {};
  let cur = cv;
  for (const s of [...sizes].reverse().concat([])) { /* se rellena abajo */ }
  const scaleTo = (src, s) => { const c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, s, s); return c; };
  let c = cv; let w = N;
  const bySize = {};
  for (let s = 512; s >= 16; s = Math.floor(s / 2)) { c = scaleTo(c, s); bySize[s] = c; }
  for (const s of sizes) { let src = cv, w2 = N; while (w2 / 2 >= s * 1.0 && w2 / 2 > s) { src = scaleTo(src, w2 / 2); w2 /= 2; } out[s] = scaleTo(src, s).toDataURL('image/png').split(',')[1]; }
  out[512] = scaleTo(cv, 512).toDataURL('image/png').split(',')[1];
  r.dispose(); return out;
}, sizes);
await app.close();
fs.mkdirSync(path.join(root, 'build'), { recursive: true }); fs.mkdirSync(path.join(root, 'src/assets'), { recursive: true });
const bufs = sizes.map((s) => [s, Buffer.from(res[s], 'base64')]);
fs.writeFileSync(path.join(root, 'build/icon.png'), Buffer.from(res[512], 'base64'));
fs.writeFileSync(path.join(root, 'src/assets/icon.png'), Buffer.from(res[128], 'base64'));
// ICO con entradas PNG
const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(bufs.length, 4);
let off = 6 + 16 * bufs.length; const dir = [], body = [];
for (const [s, b] of bufs) { const e = Buffer.alloc(16); e[0] = s >= 256 ? 0 : s; e[1] = s >= 256 ? 0 : s; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(b.length, 8); e.writeUInt32LE(off, 12); off += b.length; dir.push(e); body.push(b); }
fs.writeFileSync(path.join(root, 'build/icon.ico'), Buffer.concat([head, ...dir, ...body]));
console.log('icono listo:', bufs.map(([s, b]) => `${s}px ${b.length}B`).join(', '));
