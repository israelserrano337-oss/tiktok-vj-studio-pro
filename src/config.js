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
  { name: 'Cyberpunk Neón', a: '#00ffd5', b: '#ff0090' },
  { name: 'Vaporwave Sunset', a: '#ff2d6f', b: '#8a2cff' },
  { name: 'Electric Ice Blue', a: '#00e5ff', b: '#6a3dff' },
  { name: 'Acid Toxic Green', a: '#b6ff00', b: '#00ffc8' },
  { name: 'Solar Gold Flare', a: '#ffd000', b: '#ff2a00' },
  { name: 'Fuego y Hielo', a: '#ff5a00', b: '#00d4ff' }
];

// Cada preset lleva una paleta propia para el ecualizador y otra para la malla (degradado a → b).
export const PRESETS = [
  { key: 'cyberpunk', name: 'Cyberpunk Club', desc: 'Radial 3D + túnel de rejilla + neón cian/rosa', eq: 0, mesh: 0,
    ep: { name: 'Neón cian-rosa', a: '#00ffd5', b: '#ff0090' }, mp: { name: 'Túnel violeta-azul', a: '#7a2cff', b: '#00b7ff' } },
  { key: 'retrowave', name: 'Synthwave Grid', desc: 'Suelo 3D + valle ondulado + rosa y naranja', eq: 7, mesh: 3,
    ep: { name: 'Synthwave rosa-naranja', a: '#ff2d95', b: '#ffb000' }, mp: { name: 'Valle púrpura-cian', a: '#8a2cff', b: '#00e5ff' } },
  { key: 'abyss', name: 'Deep Void', desc: 'Toroide 3D + campo de cubos + violeta profundo', eq: 5, mesh: 4,
    ep: { name: 'Violeta-cian', a: '#b400ff', b: '#00f0ff' }, mp: { name: 'Abismo azul-magenta', a: '#3a1cff', b: '#ff00c8' } },
  { key: 'toxic', name: 'Toxic Rave', desc: 'Flor de Fourier + cristales + verde ácido', eq: 10, mesh: 2,
    ep: { name: 'Ácido verde-lima', a: '#39ff14', b: '#f2ff00' }, mp: { name: 'Cristal turquesa-azul', a: '#00ffd0', b: '#0a5cff' } },
  { key: 'gold', name: 'Golden Energy', desc: 'Cubo espectral + laberinto + oro y brasas', eq: 9, mesh: 5,
    ep: { name: 'Oro-rojo', a: '#ffd000', b: '#ff2a00' }, mp: { name: 'Brasa naranja-magenta', a: '#ff7a00', b: '#d4005a' } },
  { key: 'hyperdrive', name: 'Hyperdrive', desc: 'Doble hélice + túnel de anillos + azul hielo', eq: 4, mesh: 1,
    ep: { name: 'Hielo cian-violeta', a: '#00e0ff', b: '#7a5cff' }, mp: { name: 'Anillos azul-blanco', a: '#1a6bff', b: '#bff6ff' } }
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
    eqIndex: 0, meshIndex: 0, palTarget: 'both',
    eqPal: { name: PRESETS[0].ep.name, a: PRESETS[0].ep.a, b: PRESETS[0].ep.b },
    meshPal: { name: PRESETS[0].mp.name, a: PRESETS[0].mp.a, b: PRESETS[0].mp.b },
    profile: 'equilibrado',
    fft: 2048,
    fx: { glow: true, flash: true, cam: true },
    eq: { sens: 1.5, scale: 1, speed: 1, thick: 1.2 },
    mesh: { speed: 1, density: 20, audio: 1.2 },
    updAuto: true,
    photo: { source: 'scene', scenes: false, on: false, tags: true, bokeh: true, star: true, streaks: true, grid: true, dust: true,
      style: 0, pal: 0, density: 1, size: 1, react: 1, move: 1, warm: 0.35, vig: 0.35, seed: 7,
      zoneOn: false, zoneX: 0, zoneY: 0.55, zoneR: 0.32, zoneProt: 0.75 },
    shock: { mode: 0, metal: 0, intensity: 1, size: 1, shake: true, auto: false }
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
