// Catálogo, estado y utilidades puras (sin DOM ni Three.js).
export const EQ_NAMES = [
  '1. Circular radial 3D volumétrico', '2. Esfera reactiva de núcleo sólido', '3. Columnas prismáticas 3D',
  '4. Anillos concéntricos extruidos', '5. Hélice de cajas tridimensionales', '6. Toroide esculpido reactivo',
  '7. Cilindro volumétrico de barras', '8. Espectro de suelo 3D sólido', '9. Anillos de onda volumétricos',
  '10. Cubo espectral multi-sólido', '11. Flor de Fourier 3D volumétrica', '12. Prismas cristalinos sólidos'
];
export const MESH_NAMES = [
  '1. Túnel de rejilla sólida 3D', '2. Túnel de anillos volumétricos', '3. Caleidoscopio de prismas 3D',
  '4. Terreno deformable sólido', '5. Nube de cubos partícula 3D', '6. Laberinto de bloques geométricos'
];

export const PALETTES = [
  { name: 'Cyberpunk Neón', a: '#00ffcc', b: '#ff007f', bg: '#07070e' },
  { name: 'Vaporwave Sunset', a: '#ff0055', b: '#7a00ff', bg: '#0c0014' },
  { name: 'Electric Ice Blue', a: '#00f0ff', b: '#7000ff', bg: '#020814' },
  { name: 'Acid Toxic Green', a: '#39ff14', b: '#00ffff', bg: '#021404' },
  { name: 'Solar Gold Flare', a: '#ffaa00', b: '#ff0033', bg: '#140600' }
];

export const PRESETS = [
  { key: 'cyberpunk', name: 'Cyberpunk Club', desc: 'Radial 3D + túnel rejilla + neón cian/rosa', c: '#00ffcc', eq: 0, mesh: 0, pal: 0 },
  { key: 'retrowave', name: 'Synthwave Grid', desc: 'Suelo 3D + terreno ondulado + hot pink', c: '#ff4d94', eq: 7, mesh: 3, pal: 1 },
  { key: 'abyss', name: 'Deep Void', desc: 'Toroide 3D + campo de partículas + deep purple', c: '#a855f7', eq: 5, mesh: 4, pal: -1, a: '#9d00ff', b: '#00f0ff', label: 'Deep Purple' },
  { key: 'toxic', name: 'Toxic Rave', desc: 'Flor de Fourier + caleidoscopio + acid green', c: '#34d399', eq: 10, mesh: 2, pal: 3 },
  { key: 'gold', name: 'Golden Energy', desc: 'Cubo espectral + laberinto + gold ember', c: '#fbbf24', eq: 9, mesh: 5, pal: 4 },
  { key: 'hyperdrive', name: 'Hyperdrive', desc: 'Hélice + túnel de anillos + ice blue', c: '#60a5fa', eq: 4, mesh: 1, pal: 2 }
];

// Perfiles: escala de resolución de la vista previa, tope de FPS y densidad de geometría.
// La exportación siempre sale a 720×1280 reales.
export const PROFILES = {
  bajo: { label: 'Bajo', scale: 0.5, fps: 30, seg: 0.6, desc: 'Vista previa a 360×640 y 30 FPS. Para equipos muy justos.' },
  equilibrado: { label: 'Equilibrado', scale: 0.75, fps: 60, seg: 0.85, desc: 'Vista previa a 540×960 y hasta 60 FPS.' },
  alto: { label: 'Alto', scale: 1, fps: 60, seg: 1, desc: 'Vista previa a 720×1280 y hasta 60 FPS.' }
};

export const EXPORT = { width: 720, height: 1280 };

export function defaultState() {
  return {
    eqIndex: 0, meshIndex: 0, paletteIndex: 0, paletteName: PALETTES[0].name,
    a: PALETTES[0].a, b: PALETTES[0].b,
    profile: 'equilibrado',
    fft: 2048,
    fx: { glow: true, flash: true, cam: true },
    eq: { sens: 1.5, scale: 1, speed: 1, thick: 1.2 },
    mesh: { speed: 1, density: 20, audio: 1.2 }
  };
}

// Generador pseudoaleatorio con semilla: las escenas son reproducibles.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatTime(s) {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Bandas del espectro a partir del índice de bin: [inicio, fin) en bins para un rango en Hz.
export function binRange(f0, f1, sampleRate, fftSize, binCount) {
  const hz = sampleRate / fftSize;
  const a = clamp(Math.floor(f0 / hz), 0, binCount - 1);
  const b = clamp(Math.ceil(f1 / hz), a + 1, binCount);
  return [a, b];
}
