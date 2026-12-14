import * as THREE from 'three';
import './styles.css';
import { EQ_NAMES, MESH_NAMES, PALETTES, PRESETS, PROFILES, EXPORT, defaultState, formatTime, clamp } from './config.js';
import { AudioEngine } from './audio.js';
import { SceneKit, buildEq, buildMesh } from './scenes.js';
import { Recorder, supportedFormats } from './export.js';
import { Shock, METALS, SHOCK_MODES } from './shock.js';
import { Overlay, PhotoBg, OV_PALETTES, BURST_STYLES } from './overlay.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const $ = (id) => document.getElementById(id);
const STORE = 'tiktok-vj-studio-state-v4';

/* ---------------- estado ---------------- */
function loadState() {
  const s = defaultState();
  try {
    const o = JSON.parse(localStorage.getItem(STORE) || '{}');
    const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? clamp(v, lo, hi) : d);
    s.eqIndex = Math.round(num(o.eqIndex, 0, 11, 0)); s.meshIndex = Math.round(num(o.meshIndex, 0, 5, 0));
    const hex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
    for (const k of ['eqPal', 'meshPal']) if (hex(o[k]?.a) && hex(o[k]?.b)) s[k] = { name: String(o[k].name || 'Personalizada').slice(0, 40), a: o[k].a, b: o[k].b };
    if (['eq', 'mesh', 'both'].includes(o.palTarget)) s.palTarget = o.palTarget;
    if (PROFILES[o.profile]) s.profile = o.profile;
    if ([512, 1024, 2048, 4096].includes(o.fft)) s.fft = o.fft;
    for (const k of ['glow', 'flash', 'cam']) if (typeof o.fx?.[k] === 'boolean') s.fx[k] = o.fx[k];
    s.eq.sens = num(o.eq?.sens, 0.2, 3, s.eq.sens); s.eq.scale = num(o.eq?.scale, 0.5, 2.5, s.eq.scale);
    s.eq.speed = num(o.eq?.speed, 0, 3, s.eq.speed); s.eq.thick = num(o.eq?.thick, 0.5, 2.5, s.eq.thick);
    s.mesh.speed = num(o.mesh?.speed, 0.1, 3, s.mesh.speed); s.mesh.density = Math.round(num(o.mesh?.density, 10, 40, s.mesh.density));
    s.mesh.audio = num(o.mesh?.audio, 0, 2.5, s.mesh.audio);
    s.shock.mode = Math.round(num(o.shock?.mode, 0, 4, s.shock.mode)); s.shock.metal = Math.round(num(o.shock?.metal, 0, METALS.length - 1, 0));
    s.shock.intensity = num(o.shock?.intensity, 0.4, 2, 1); s.shock.size = num(o.shock?.size, 0.5, 1.6, 1);
    { const P = s.photo, q = o.photo || {};
      if (q.source === 'scene') P.source = 'scene';   // la foto no se guarda: siempre se arranca con la escena
      for (const k of ['scenes', 'on', 'tags', 'bokeh', 'star', 'streaks', 'grid', 'dust', 'zoneOn']) if (typeof q[k] === 'boolean') P[k] = q[k];
      P.style = Math.round(num(q.style, 0, 3, 0)); P.pal = Math.round(num(q.pal, 0, OV_PALETTES.length - 1, 0)); P.seed = Math.round(num(q.seed, 1, 99999, 7));
      for (const [k, lo, hi] of [['density', 0.2, 2], ['size', 0.6, 1.6], ['react', 0, 2], ['move', 0, 2], ['warm', 0, 1], ['vig', 0, 1], ['zoneX', -1, 1], ['zoneY', -1, 1], ['zoneR', 0.1, 0.8], ['zoneProt', 0, 1]]) P[k] = num(q[k], lo, hi, P[k]); }
    s.updAuto = typeof o.updAuto === 'boolean' ? o.updAuto : true;
    for (const k of ['shake', 'auto']) if (typeof o.shock?.[k] === 'boolean') s.shock[k] = o.shock[k];
  } catch { /* estado corrupto: se usan los valores por defecto */ }
  return s;
}
const state = loadState();
let saveT = 0;
const persist = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch {} }, 400); };

/* ---------------- toast ---------------- */
let toastT = 0;
function toast(title, msg, err = false) {
  $('toast-title').textContent = title; $('toast-msg').textContent = msg || '';
  const el = $('toast'); el.classList.toggle('err', err); el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), err ? 6000 : 3000);
}

/* ---------------- render ---------------- */
THREE.ColorManagement.enabled = false;
const canvas = $('vj-canvas');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
} catch (e) {
  const m = document.createElement('p'); m.className = 'fatal'; m.textContent = 'No se pudo iniciar WebGL en este equipo.'; document.body.append(m);
  throw e;
}
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;   // ACES lavaba los colores neón
renderer.setPixelRatio(1);

const scene = new THREE.Scene();
const bgCol = new THREE.Color(), flashCol = new THREE.Color(0x2a0055);
scene.fog = new THREE.FogExp2(0x040408, 0.012);
const camera = new THREE.PerspectiveCamera(60, EXPORT.width / EXPORT.height, 0.1, 400);
camera.position.set(0, 0, 14);
const ambient = new THREE.AmbientLight(0xffffff, 0.18 * Math.PI);
const hemi = new THREE.HemisphereLight(0xcfd8ff, 0x1a1030, 0.3 * Math.PI);
const key = new THREE.DirectionalLight(0xffffff, 0.7 * Math.PI); key.position.set(4, 10, 12);
const pL1 = new THREE.PointLight(0xffffff, 3 * Math.PI, 45, 1); pL1.position.set(6, 4, 8);      // color del ecualizador
const pL2 = new THREE.PointLight(0xffffff, 4 * Math.PI, 70, 1); pL2.position.set(0, 0, -6);     // color de la malla
scene.add(ambient, hemi, key, pL1, pL2);
// entorno de estudio: da reflejos y volumen a los metales (se genera una vez y se libera)
{ const pm = new THREE.PMREMGenerator(renderer), env = new RoomEnvironment(); scene.environment = pm.fromScene(env, 0.04).texture; scene.environmentIntensity = 0.2; env.dispose(); pm.dispose(); }
const kit = new SceneKit(scene);
const shock = new Shock(scene);
const ov = new Overlay(), photoBg = new PhotoBg(); ov.setPalette(state.photo.pal);
const bgObj = new THREE.Color();
const ovParams = { tags: true, bokeh: true, star: true, streaks: true, grid: true, dust: true, density: 1, size: 1, react: 1, seed: 7, zone: { on: false, x: 0, y: 0, r: 0.3, prot: 0.7 } };

const recorder = new Recorder();
const audio = new AudioEngine();
audio.fftSize = state.fft;

const prof = () => PROFILES[state.profile];
let sizeW = 0;
function applyScale() {
  const sc = recorder.active ? 1 : prof().scale;
  const w = Math.round(EXPORT.width * sc), h = Math.round(EXPORT.height * sc);
  if (w !== sizeW) { sizeW = w; renderer.setSize(w, h, false); }
  $('hud-res').textContent = recorder.active ? `GRABANDO ${w} × ${h}` : `${w} × ${h} (9:16)`;
}

const palText = () => (state.eqPal.name === state.meshPal.name ? state.eqPal.name : `${state.eqPal.name} + ${state.meshPal.name}`);
function applyColors() {
  kit.setPalettes(state.eqPal, state.meshPal, state.fx.glow);
  pL1.color.set(state.eqPal.b); pL2.color.set(state.meshPal.a);
  bgCol.set(state.meshPal.a).multiplyScalar(0.045);
  $('t-palette').textContent = palText();
  const tg = state.palTarget === 'both' ? ['eqPal', 'meshPal'] : [state.palTarget === 'eq' ? 'eqPal' : 'meshPal'];
  document.querySelectorAll('#pal-list button').forEach((bt, i) => bt.classList.toggle('on', tg.every((k) => state[k].name === PALETTES[i].name)));
  document.querySelectorAll('#pal-target button').forEach((bt) => bt.classList.toggle('on', bt.dataset.t === state.palTarget));
  $('col-a').value = state[tg[0]].a; $('col-b').value = state[tg[0]].b;
  $('custom-title').textContent = 'Personalización directa · ' + (state.palTarget === 'both' ? 'ambos' : state.palTarget === 'eq' ? 'ecualizador' : 'malla');
}
let eqBuilt = null, meshBuilt = null;
function swapEq() {
  if (eqBuilt) { scene.remove(eqBuilt.group); eqBuilt.dispose(); }
  eqBuilt = buildEq(kit, state.eqIndex, prof()); scene.add(eqBuilt.group);
  $('sel-eq').value = String(state.eqIndex);
  $('eq-title').textContent = `Controles: ${EQ_NAMES[state.eqIndex]}`;
  $('hud-eq').textContent = `EQ: ${EQ_NAMES[state.eqIndex]}`;
}
function swapMesh() {
  if (meshBuilt) { scene.remove(meshBuilt.group); meshBuilt.dispose(); }
  meshBuilt = buildMesh(kit, state.meshIndex, state.mesh.density, prof()); kit.activeMesh = meshBuilt; scene.add(meshBuilt.group);
  $('sel-mesh').value = String(state.meshIndex);
  $('mesh-title').textContent = `Controles: ${MESH_NAMES[state.meshIndex]}`;
  $('hud-mesh').textContent = `Malla: ${MESH_NAMES[state.meshIndex]}`;
}

/* ---------------- bucle ---------------- */
const ctxEq = { t: 0, te: 0, dt: 0, bands: audio.bands, bass: 0, mids: 0, treble: 0, sens: 1, scale: 1, thick: 1, speed: 1 };
const ctxMesh = { t: 0, tm: 0, dt: 0, bass: 0, speed: 1, react: 0 };
let tAbs = 0, eqT = 0, meshT = 0, last = performance.now(), flash = 0, shake = 0, lastAuto = 0;
let fpsFrames = 0, fpsT = last, uiT = 0, recFrames = 0;
const stats = { fps: 0, frames: 0, kicks: 0, recFps: 0 };
const meters = { bass: $('m-bass'), mids: $('m-mids'), treble: $('m-treble') };
const mv = { bass: $('mv-bass'), mids: $('mv-mids'), treble: $('mv-treble') };
const kickEl = $('kick');
let kickTxtUntil = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const cap = recorder.active ? Number($('exp-fps').value) : prof().fps;
  if (now - last < 1000 / cap - 2) return;
  const fz = window.__vj && window.__vj.freeze;   // solo en pruebas: congela tiempo y análisis
  const dt = fz ? 0 : Math.min((now - last) / 1000, 0.1);
  last = now; tAbs += dt; eqT += dt * state.eq.speed; meshT += dt * state.mesh.speed; stats.frames++;

  if (!fz) audio.analyze(dt, now);
  if (audio.kick) { stats.kicks++; if (state.fx.flash) flash = 1; kickTxtUntil = now + 160; }
  flash *= Math.exp(-dt * 9);
  if (flash < 0.01) flash = 0;

  // color de fondo + niebla + luces con el flash del bombo
  const bg = bgObj;
  bg.copy(bgCol).lerp(flashCol, flash * 0.8); scene.fog.color.copy(bg);
  const gl = state.fx.glow ? 1 : 0.5;
  ambient.intensity = (0.18 + flash * 0.6) * Math.PI; key.intensity = 0.7 * Math.PI * (0.6 + gl * 0.4); pL1.intensity = 3 * Math.PI * gl * (1 + flash * 0.8); pL2.intensity = 4 * Math.PI * gl * (1 + flash * 0.5);

  // capa de efectos sobre foto/escena: coordinada con el bombo y la energía
  const ph = state.photo, photoOn = ph.source === 'photo' && !!photoBg.tex;
  ov.feed(dt, audio);
  if (!fz && ph.on) {
    if (audio.kick) ov.onKick(tAbs, audio.bass, { tags: ph.tags, style: ph.style });
    if (ov.checkDrop(tAbs)) { ov.fireBurst(tAbs, 3, 1.5); flash = Math.max(flash, 0.9); if (state.shock.mode) shock.fire(1.2); }
  }
  ov._prune(tAbs);
  const pulse = ov.pulse(tAbs), mv = ph.move;
  const U = photoBg.mat.uniforms;
  U.uZoom.value = 1.07 + mv * (0.012 * Math.sin(tAbs * 0.5) + 0.03 * pulse);
  U.uRot.value = mv * (0.012 * Math.sin(tAbs * 0.37) + 0.007 * pulse * (ov.kickCount % 2 ? 1 : -1));
  U.uShift.value.set(mv * 0.006 * Math.sin(tAbs * 0.23), mv * 0.006 * Math.cos(tAbs * 0.31));
  U.uWarm.value = ph.warm; U.uVig.value = ph.vig; U.uFlash.value = flash; U.uLeak.value = 0.25 + 0.75 * pulse;
  ovParams.tags = ph.tags; ovParams.bokeh = ph.bokeh; ovParams.star = ph.star; ovParams.streaks = ph.streaks; ovParams.grid = ph.grid; ovParams.dust = ph.dust;
  ovParams.density = ph.density; ovParams.size = ph.size; ovParams.react = ph.react; ovParams.seed = ph.seed;
  ovParams.zone.on = ph.zoneOn; ovParams.zone.x = ph.zoneX; ovParams.zone.y = ph.zoneY; ovParams.zone.r = ph.zoneR; ovParams.zone.prot = ph.zoneProt;
  if (ph.on) ov.evaluate(tAbs, ovParams);

  // onda de choque: dispara con el bombo (o sola) y sacude la cámara
  const sk = state.shock;
  shock.mode = sk.mode; shock.metal = sk.metal; shock.intensity = sk.intensity; shock.size = sk.size;
  if (sk.mode && audio.kick) { shock.fire(0.6 + audio.bass * 0.8); if (sk.shake) shake = Math.max(shake, 0.32 * sk.intensity); }
  if (sk.mode && sk.auto && now - lastAuto > 1600 && !fz) { lastAuto = now; shock.fire(1); if (sk.shake) shake = Math.max(shake, 0.32 * sk.intensity); }
  shock.update(dt);
  shake *= Math.exp(-dt * 9); if (shake < 0.004) shake = 0;
  const bx = state.fx.cam ? Math.sin(tAbs * 0.5) * 1.5 : 0, by = state.fx.cam ? Math.cos(tAbs * 0.3) * 1.2 : 0;
  camera.position.set(bx + Math.sin(now * 0.091) * shake, by + Math.cos(now * 0.113) * shake, 14); camera.lookAt(0, 0, 0);

  Object.assign(ctxEq, { t: tAbs, te: eqT, dt, bass: audio.bass, mids: audio.mids, treble: audio.treble, sens: state.eq.sens, scale: state.eq.scale, thick: state.eq.thick, speed: state.eq.speed });
  eqBuilt.update(ctxEq);
  ctxMesh.t = tAbs; ctxMesh.tm = meshT; ctxMesh.dt = dt; ctxMesh.bass = audio.bass; ctxMesh.speed = state.mesh.speed; ctxMesh.react = audio.bass * state.mesh.audio;
  meshBuilt.update(ctxMesh);

  if (photoOn) {
    renderer.autoClear = true; renderer.render(photoBg.scene, photoBg.cam); renderer.autoClear = false;
    if (ph.scenes) { renderer.clearDepth(); scene.background = null; renderer.render(scene, camera); }
  } else { renderer.autoClear = true; scene.background = bg; renderer.render(scene, camera); }
  if (ph.on) { renderer.autoClear = false; renderer.clearDepth(); renderer.render(ov.scene, ov.cam); }
  renderer.autoClear = true;
  if (recorder.active) recorder.requestFrame();

  fpsFrames++; if (recorder.active) recFrames++;
  if (now - fpsT >= 500) {
    stats.fps = Math.round((fpsFrames * 1000) / (now - fpsT)); fpsFrames = 0; fpsT = now;
    $('t-fps').textContent = stats.fps;
    $('fps-dot').className = 'dot' + (stats.fps < 25 ? ' bad' : stats.fps < 50 && prof().fps > 30 ? ' low' : '');
  }
  if (now - uiT >= 50) { uiT = now; updateAudioUi(now); }
}

function updateAudioUi(now) {
  if (activeTab === 'audio' || activeTab === 'export') drawWaves();
  if (activeTab !== 'audio') return;
  for (const k of ['bass', 'mids', 'treble']) { const v = audio[k]; meters[k].style.transform = `scaleX(${v.toFixed(3)})`; mv[k].textContent = `${Math.round(v * 100)}%`; }
  const hit = now < kickTxtUntil;
  if (hit !== kickEl.classList.contains('hit')) { kickEl.classList.toggle('hit', hit); kickEl.textContent = hit ? 'KICK!' : 'STANDBY'; }
  if (audio.source === 'file') $('time-cur').textContent = formatTime(audio.currentTime);
}

/* ---------------- interfaz ---------------- */
let activeTab = 'presets';
function selectTab(name) {
  activeTab = name;
  document.querySelectorAll('#tabs button').forEach((b) => { const on = b.dataset.tab === name; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== `panel-${name}`; });
  if (typeof paintPhoto === 'function' && typeof photoBg !== 'undefined') paintPhoto();
}
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b) selectTab(b.dataset.tab); });

// presets
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
for (const p of PRESETS) {
  const btn = mk('button', 'preset'); btn.type = 'button'; btn.dataset.key = p.key;
  btn.style.setProperty('--ga', p.ep.a); btn.style.setProperty('--gb', p.ep.b); btn.style.setProperty('--ma', p.mp.a); btn.style.setProperty('--mb', p.mp.b);
  btn.append(mk('b', '', p.name), mk('span', '', p.desc), mk('div', 'bars'));
  const bars = btn.lastChild; bars.append(mk('i', 'g1'), mk('i', 'g2')); $('preset-grid').append(btn);
}
$('preset-grid').addEventListener('click', (e) => {
  const btn = e.target.closest('.preset'); if (!btn) return;
  const p = PRESETS.find((x) => x.key === btn.dataset.key);
  state.eqIndex = p.eq; state.meshIndex = p.mesh;
  state.eqPal = { ...p.ep }; state.meshPal = { ...p.mp };
  document.querySelectorAll('.preset').forEach((x) => x.classList.toggle('on', x === btn));
  applyColors(); swapEq(); swapMesh(); persist();
  toast('Preset cargado', p.name);
});

// selects
$('sel-eq').innerHTML = EQ_NAMES.map((n, i) => `<option value="${i}">${n}</option>`).join('');
$('sel-mesh').innerHTML = MESH_NAMES.map((n, i) => `<option value="${i}">${n}</option>`).join('');
$('sel-eq').addEventListener('change', (e) => { state.eqIndex = Number(e.target.value); swapEq(); persist(); });
$('sel-mesh').addEventListener('change', (e) => { state.meshIndex = Number(e.target.value); swapMesh(); persist(); });

// paletas por destino
const targets = () => (state.palTarget === 'both' ? ['eqPal', 'meshPal'] : [state.palTarget === 'eq' ? 'eqPal' : 'meshPal']);
PALETTES.forEach((p, i) => {
  const btn = mk('button'); btn.type = 'button'; btn.dataset.i = i;
  const sw = mk('span', 'sw'); for (const c of [p.a, p.b]) { const d = mk('i'); d.style.background = c; sw.append(d); }
  const grad = mk('span', 'gradbar'); grad.style.setProperty('--ga', p.a); grad.style.setProperty('--gb', p.b);
  btn.append(mk('span', '', `${i + 1}. ${p.name}`), grad); $('pal-list').append(btn);
});
$('pal-list').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-i]'); if (!b) return;
  const p = PALETTES[Number(b.dataset.i)];
  for (const k of targets()) state[k] = { name: p.name, a: p.a, b: p.b };
  applyColors(); persist(); toast('Paleta aplicada', `${p.name} → ${state.palTarget === 'both' ? 'ecualizador y malla' : state.palTarget === 'eq' ? 'ecualizador' : 'malla'}`);
});
$('pal-target').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; state.palTarget = b.dataset.t; applyColors(); persist(); });
const customColor = () => { for (const k of targets()) state[k] = { name: 'Personalizada', a: $('col-a').value, b: $('col-b').value }; applyColors(); persist(); };
$('col-a').addEventListener('input', customColor); $('col-b').addEventListener('input', customColor);

// sliders genéricos
document.querySelectorAll('input[data-bind]').forEach((inp) => {
  const [grp, key] = inp.dataset.bind.split('.');
  const out = document.querySelector(`output[data-out="${inp.dataset.bind}"]`);
  const show = () => { out.textContent = `${state[grp][key]}${inp.dataset.suffix || ''}`; };
  inp.value = state[grp][key]; show();
  inp.addEventListener('input', () => { state[grp][key] = Number(inp.value); show(); persist(); });
  if (inp.dataset.rebuild) inp.addEventListener('change', () => swapMesh());
});

// efectos
const fxBind = (id, key) => { const el = $(id); el.checked = state.fx[key]; el.addEventListener('change', () => { state.fx[key] = el.checked; applyColors(); persist(); }); };
fxBind('fx-glow', 'glow'); fxBind('fx-flash', 'flash'); fxBind('fx-cam', 'cam');


// onda de choque: modos, paleta metálica y controles
const mkc = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
for (const m of SHOCK_MODES) { const bt = mkc('button', 'btn sm', m.key ? `${m.key} · ${m.name}` : m.name); bt.type = 'button'; bt.dataset.m = m.key; $('shock-modes').append(bt); }
METALS.forEach((m, i) => { const bt = mkc('button'); bt.type = 'button'; bt.dataset.i = i; const g = mkc('span', 'gradbar'); g.style.background = `linear-gradient(90deg,${m.hi},${m.mid},${m.lo})`; bt.append(mkc('span', '', `${i + 1}. ${m.name}`), g); $('metal-list').append(bt); });
function paintShock() {
  const sk = state.shock;
  document.querySelectorAll('#shock-modes button').forEach((b) => b.classList.toggle('on', Number(b.dataset.m) === sk.mode));
  document.querySelectorAll('#metal-list button').forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === sk.metal));
  $('shock-desc').textContent = (SHOCK_MODES[sk.mode].desc) + (sk.mode ? '. Se dispara con cada golpe de bombo.' : '.');
  $('shock-shake').checked = sk.shake; $('shock-auto').checked = sk.auto;
  for (const id of ['btn-shock-fire']) $(id).disabled = !sk.mode;
}
$('shock-modes').addEventListener('click', (e) => { const b = e.target.closest('button[data-m]'); if (!b) return; state.shock.mode = Number(b.dataset.m); shock.setMode(state.shock.mode); paintShock(); persist(); if (state.shock.mode) shock.fire(1); });
$('metal-list').addEventListener('click', (e) => { const b = e.target.closest('button[data-i]'); if (!b) return; state.shock.metal = Number(b.dataset.i); shock.setMetal(state.shock.metal); paintShock(); persist(); shock.fire(1); toast('Paleta metálica', METALS[state.shock.metal].name); });
$('shock-shake').addEventListener('change', (e) => { state.shock.shake = e.target.checked; persist(); });
$('shock-auto').addEventListener('change', (e) => { state.shock.auto = e.target.checked; persist(); });
$('btn-shock-fire').addEventListener('click', () => { shock.fire(1); if (state.shock.shake) shake = Math.max(shake, 0.32 * state.shock.intensity); });
shock.mode = state.shock.mode; shock.metal = state.shock.metal;

/* ---------------- aviso de versión nueva ---------------- */
let updNewer = false;
async function checkUpdate(silent) {
  const st = $('upd-status'); st.textContent = 'Buscando…'; $('btn-upd-check').disabled = true;
  const r = await window.studio.checkUpdate(); $('btn-upd-check').disabled = false;
  if (!r.ok) { st.textContent = r.error; if (!silent) toast('Actualizaciones', r.error, true); return r; }
  updNewer = r.newer; $('btn-upd-get').disabled = !r.newer; $('btn-upd-get').textContent = r.newer ? `Descargar versión ${r.latest}` : 'Descargar versión nueva';
  st.textContent = r.newer ? `Hay una versión nueva: ${r.latest} (tienes ${r.current}).` : `Estás al día (versión ${r.current}).`;
  if (r.newer) { toast('Versión nueva disponible', `${r.latest}: abre Efectos → Actualizaciones`); $('t-update').hidden = false; } else if (!silent) toast('Actualizaciones', 'Ya tienes la última versión');
  return r;
}
$('btn-upd-check').addEventListener('click', () => checkUpdate(false));
$('btn-upd-get').addEventListener('click', () => window.studio.openRelease());
$('upd-auto').checked = state.updAuto; $('upd-auto').addEventListener('change', (e) => { state.updAuto = e.target.checked; persist(); });
window.studio.info().then((i) => { $('upd-status').textContent = `Versión instalada: ${i.version}`; });
if (state.updAuto && (!new URLSearchParams(location.search).has('test'))) setTimeout(() => checkUpdate(true), 2500);

/* ---------------- pestaña Foto + efectos ---------------- */
const phLayers = [['tags', 'Etiquetas'], ['bokeh', 'Bokeh y aros'], ['star', 'Estrella'], ['streaks', 'Rayas de luz'], ['grid', 'Cuadrícula'], ['dust', 'Polvo']];
for (const [k, label] of phLayers) { const l = mkc('label', 'chk'); const sp = mkc('span', '', label); const inp = document.createElement('input'); inp.type = 'checkbox'; inp.dataset.layer = k; l.append(sp, inp); $('ph-layers').append(l); }
BURST_STYLES.forEach((n, i) => { const bt = mkc('button', 'btn sm', n); bt.type = 'button'; bt.dataset.v = i; $('ph-style').append(bt); });
OV_PALETTES.forEach((p, i) => { const bt = mkc('button'); bt.type = 'button'; bt.dataset.i = i; const g = mkc('span', 'gradbar'); g.style.background = `linear-gradient(90deg,${p.c.join(',')})`; bt.append(mkc('span', '', `${i + 1}. ${p.name}`), g); $('ph-pal').append(bt); });
function paintPhoto() {
  const P = state.photo, has = !!photoBg.tex;
  $('ph-src-photo').disabled = !has; $('btn-photo-clear').disabled = !has;
  document.querySelectorAll('#ph-source button').forEach((b) => b.classList.toggle('on', b.dataset.v === P.source));
  document.querySelectorAll('#ph-style button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === P.style));
  document.querySelectorAll('#ph-pal button').forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === P.pal));
  document.querySelectorAll('#ph-layers input').forEach((i) => { i.checked = P[i.dataset.layer]; });
  $('ph-on').checked = P.on; $('ph-scenes').checked = P.scenes; $('ph-zone').checked = P.zoneOn;
  $('ph-status').textContent = has ? `Foto cargada: ${photoBg.info.name} (${photoBg.info.w}×${photoBg.info.h}).` : 'Carga una foto (JPG, PNG o WebP). Se reduce a 1280 px y no se guarda en ningún sitio. El vídeo como fondo llega más adelante.';
  const z = $('zone-mark'), show = activeTab === 'photo' && P.zoneOn;
  z.hidden = !show;
  if (show) { const v = $('view'), W = v.clientWidth, Hh = v.clientHeight, r = P.zoneR * W / 2; z.style.setProperty('width', `${2 * r}px`); z.style.setProperty('height', `${2 * r}px`); z.style.setProperty('left', `${W / 2 + P.zoneX * W / 2 - r}px`); z.style.setProperty('top', `${Hh / 2 - P.zoneY * Hh / 2 - r}px`); }
}
$('btn-photo-load').addEventListener('click', () => $('photo-file').click());
$('photo-file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (f.size > 40 * 1024 * 1024) { toast('Foto demasiado grande', 'Máximo 40 MB', true); return; }
  try { await photoBg.load(f, EXPORT.width / EXPORT.height); state.photo.source = 'photo'; state.photo.on = true; paintPhoto(); persist(); toast('Foto cargada', f.name); }
  catch { toast('No se pudo abrir la foto', 'Usa JPG, PNG o WebP', true); }
});
$('btn-photo-clear').addEventListener('click', () => { photoBg.clear(); state.photo.source = 'scene'; paintPhoto(); persist(); });
$('ph-source').addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (!b || b.disabled) return; state.photo.source = b.dataset.v; paintPhoto(); persist(); });
$('ph-style').addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (!b) return; state.photo.style = Number(b.dataset.v); paintPhoto(); persist(); if (state.photo.on) ov.fireBurst(tAbs, state.photo.style || 1, 1); });
$('ph-pal').addEventListener('click', (e) => { const b = e.target.closest('button[data-i]'); if (!b) return; state.photo.pal = Number(b.dataset.i); ov.setPalette(state.photo.pal); paintPhoto(); persist(); toast('Paleta de efectos', OV_PALETTES[state.photo.pal].name); });
$('ph-layers').addEventListener('change', (e) => { const i = e.target.closest('input[data-layer]'); if (!i) return; state.photo[i.dataset.layer] = i.checked; persist(); });
for (const [id, key] of [['ph-on', 'on'], ['ph-scenes', 'scenes'], ['ph-zone', 'zoneOn']]) $(id).addEventListener('change', (e) => { state.photo[key] = e.target.checked; paintPhoto(); persist(); });
document.querySelectorAll('input[data-bind^="photo.zone"]').forEach((i) => i.addEventListener('input', paintPhoto));
$('btn-ph-burst').addEventListener('click', () => { const st = state.photo.style || [1, 2, 3][ov.kickCount++ % 3]; ov.fireBurst(tAbs, st, 1.2); ov.hops.push({ t: tAbs, id: ++ov.kickCount }); ov.kicks.push(tAbs); });
$('btn-ph-seed').addEventListener('click', () => { state.photo.seed = 1 + Math.floor(Math.random() * 99998); persist(); ov.fireBurst(tAbs, state.photo.style || 1, 1.2); });

// perfiles
function paintProfile() {
  document.querySelectorAll('#profile-btns button').forEach((b) => b.classList.toggle('on', b.dataset.profile === state.profile));
  $('t-profile').textContent = prof().label; $('profile-desc').textContent = prof().desc + ' La exportación siempre sale a 720×1280.';
}
$('profile-btns').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-profile]'); if (!b) return;
  state.profile = b.dataset.profile; paintProfile(); applyScale(); swapEq(); swapMesh(); persist();
  toast('Perfil de rendimiento', prof().label);
});

/* ---------------- audio ---------------- */
function paintAudio() {
  const chip = $('audio-status');
  chip.textContent = audio.hasSource ? (audio.fileName.length > 26 ? audio.fileName.slice(0, 24) + '…' : audio.fileName) : 'Sin audio';
  chip.classList.toggle('warn', !audio.hasSource);
  $('btn-play').disabled = !audio.hasSource;
  $('btn-play').textContent = audio.playing ? '⏸' : '▶';
  $('btn-synth').textContent = audio.source === 'synth' && audio.playing ? 'Detener Beat Synth' : 'Generador Beat Synth';
  $('seek-wrap').hidden = audio.source !== 'file';
  $('time-dur').textContent = formatTime(audio.duration);
}
audio.onChange = paintAudio;
$('audio-file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { await audio.loadFile(f); audio.setFft(state.fft); toast('Audio cargado', f.name); }
  catch (err) { toast('No se pudo cargar el audio', err.message, true); }
});
$('btn-synth').addEventListener('click', async () => {
  try { if (audio.source === 'synth' && audio.playing) audio.pause(); else await audio.useSynth(); audio.setFft(state.fft); }
  catch (err) { toast('Error de audio', err.message, true); }
});
$('btn-play').addEventListener('click', async () => { try { await audio.toggle(); } catch (err) { toast('Error de audio', err.message, true); } });
$('fft').value = String(state.fft);
$('fft').addEventListener('change', (e) => { state.fft = Number(e.target.value); audio.setFft(state.fft); persist(); });


/* ---------------- onda y punto de inicio ---------------- */
const fmtT = (t) => formatTime(t);
function drawWave(cv) {
  const w = cv.clientWidth || 300, h = 64;
  if (cv.width !== w) cv.width = w;
  const x = cv.getContext('2d'), dur = audio.duration;
  x.clearRect(0, 0, w, h);
  const pk = audio.peaks;
  if (pk && dur) {
    const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, state.eqPal.a); g.addColorStop(1, state.eqPal.b);
    x.fillStyle = g; const bw = w / pk.length;
    for (let i = 0; i < pk.length; i++) { const v = Math.max(1, pk[i] * (h / 2 - 3)); x.fillRect(i * bw, h / 2 - v, Math.max(1, bw - 0.5), v * 2); }
  } else { x.fillStyle = '#26264d'; x.fillRect(0, h / 2 - 1, w, 2); }
  if (!dur) return;
  // ventana de grabación
  const target = recTarget();
  const x0 = (audio.startAt / dur) * w, x1 = Math.min(w, ((audio.startAt + (target || dur - audio.startAt)) / dur) * w);
  x.fillStyle = 'rgba(255,0,144,.16)'; x.fillRect(x0, 0, Math.max(2, x1 - x0), h);
  x.fillStyle = '#ff0090'; x.fillRect(x0 - 1, 0, 2, h); x.fillRect(x0 - 1, 0, 9, 5);
  const px = (audio.currentTime / dur) * w; x.fillStyle = '#fff'; x.fillRect(px - 1, 0, 2, h);
}
function drawWaves() { if (audio.source !== 'file') return; if (activeTab === 'audio') drawWave($('wave-a')); else if (activeTab === 'export') drawWave($('wave-e')); }
function recTarget() { const v = $('exp-duration').value; const rem = Math.max(0, audio.duration - audio.startAt); return v === 'manual' ? 0 : v === 'track' ? rem : Math.min(Number(v), rem || Number(v)); }
function paintStart() {
  const has = audio.source === 'file', dur = audio.duration;
  $('start-out').textContent = has ? fmtT(audio.startAt) : '0:00';
  $('start-info-a').textContent = `Inicio de grabación: ${fmtT(audio.startAt)}`;
  const m = Math.floor(audio.startAt / 60), sc = Math.floor((audio.startAt - m * 60) * 10) / 10;
  if (document.activeElement !== $('start-min')) $('start-min').value = m; if (document.activeElement !== $('start-sec')) $('start-sec').value = sc;
  for (const id of ['start-min', 'start-sec', 'btn-start-here', 'btn-start-zero']) $(id).disabled = !has;
  const sel = $('exp-duration').value, want = sel === 'manual' ? 0 : sel === 'track' ? dur - audio.startAt : Number(sel), rem = dur - audio.startAt;
  $('start-note').textContent = !has ? 'Con el Beat Synth no hay punto de inicio. Carga una canción para elegirlo.'
    : sel === 'manual' ? `La música empezará en ${fmtT(audio.startAt)} y grabará hasta que pulses Detener (o acabe la pista).`
    : want > rem + 0.05 ? `Desde ${fmtT(audio.startAt)} solo quedan ${fmtT(rem)}: el vídeo durará ${fmtT(rem)}.` : `La música empezará en ${fmtT(audio.startAt)} y el vídeo durará ${fmtT(Math.max(0, want))}.`;
  $('dur-out').textContent = sel === 'track' ? 'Pista completa' : sel === 'manual' ? 'Manual' : `${sel} s`;
  document.querySelectorAll('#dur-chips button').forEach((bt) => bt.classList.toggle('on', bt.dataset.v === sel));
}
function setStart(t, seek = true) {
  if (audio.source !== 'file' || !audio.duration) return;
  audio.startAt = clamp(t, 0, Math.max(0, audio.duration - 0.5)); paintStart(); drawWaves();
  if (seek) audio.seek(audio.startAt);
}
for (const id of ['wave-a', 'wave-e']) {
  const cv = $(id); let down = false;
  const at = (e) => { const r = cv.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * audio.duration; };
  cv.addEventListener('pointerdown', (e) => { if (audio.source !== 'file') return; down = true; cv.setPointerCapture(e.pointerId); setStart(at(e)); });
  cv.addEventListener('pointermove', (e) => { if (down) setStart(at(e)); });
  cv.addEventListener('pointerup', () => { down = false; });
  cv.addEventListener('pointercancel', () => { down = false; });
}
const fromInputs = () => setStart((Number($('start-min').value) || 0) * 60 + (Number($('start-sec').value) || 0));
$('start-min').addEventListener('change', fromInputs); $('start-sec').addEventListener('change', fromInputs);
$('btn-start-here').addEventListener('click', () => setStart(audio.currentTime, false));
$('btn-start-zero').addEventListener('click', () => setStart(0));
$('dur-chips').addEventListener('click', (e) => { const bt = e.target.closest('button[data-v]'); if (!bt) return; $('exp-duration').value = bt.dataset.v; paintStart(); drawWaves(); });
$('exp-duration').addEventListener('change', () => { paintStart(); drawWaves(); });
const _onChange = audio.onChange; audio.onChange = () => { _onChange(); paintStart(); if (activeTab === 'audio' || activeTab === 'export') drawWaves(); };

/* ---------------- exportación ---------------- */
const formats = supportedFormats();
const hasMp4 = formats.some((f) => f.ext === 'mp4');
$('exp-format').innerHTML = formats.map((f, i) => `<option value="${i}">${f.label}</option>`).join('') || '<option value="-1">Sin formatos compatibles</option>';
$('exp-note').textContent = !formats.length ? 'Este equipo no puede grabar vídeo desde el canvas.'
  : hasMp4 ? 'MP4 H.264 disponible. Se graba en tiempo real: 60 FPS no se ofrece porque en equipos como este el codificador pierde casi todos los fotogramas.' : 'Aviso: este equipo no puede grabar MP4 H.264; solo se ofrece WebM.';
let recTimer = 0, exporting = false;

function paintRec() {
  const on = recorder.active;
  $('btn-export').textContent = on ? 'DETENER Y GUARDAR' : 'EXPORTAR VÍDEO'; $('btn-export').classList.toggle('stop', on);
  $('rec-text').textContent = on ? 'DETENER' : 'REC 9:16'; $('btn-rec').classList.toggle('active', on);
  $('exp-progress').hidden = !on; $('rec-badge').hidden = !on;
}

async function startExport() {
  if (recorder.active || exporting) return;
  if (!formats.length) return toast('Exportación no disponible', 'Este equipo no puede grabar vídeo.', true);
  if (!audio.hasSource) return toast('Falta el audio', 'Carga una canción o activa el Beat Synth antes de exportar.', true);
  const fmt = formats[Number($('exp-format').value)] || formats[0];
  const fps = Number($('exp-fps').value), dsel = $('exp-duration').value;
  const startAt = audio.source === 'file' ? audio.startAt : 0;
  const remaining = audio.source === 'file' ? Math.max(1, audio.duration - startAt) : 60;
  const target = dsel === 'manual' ? 0 : dsel === 'track' ? remaining : Math.min(Number(dsel), audio.source === 'file' ? remaining : Infinity);
  try {
    exporting = true;
    audio.init(); await audio.ctx.resume();
    if (audio.source === 'file') { audio.pause(); await audio.seekTo(startAt); await audio.play(false); } else if (!audio.playing) await audio.play();
    sizeW = 0; recorder.active = true; applyScale(); recorder.active = false;   // fija 720×1280 antes de capturar
    recFrames = 0; last = performance.now();
    recorder.start(canvas, audio.dest.stream, fps, fmt);
    recorder.target = target; recorder.autoStopOnEnd = audio.source === 'file';
    exporting = false;
    paintRec();
    clearInterval(recTimer);
    recTimer = setInterval(() => {
      const el = recorder.elapsed;
      $('rec-time').textContent = `REC ${formatTime(el)}`;
      if (target) { const pct = Math.min(100, Math.round((el / target) * 100)); $('exp-bar').style.transform = `scaleX(${pct / 100})`; $('exp-pct').textContent = `${pct}%`; $('exp-status').textContent = `Grabando ${formatTime(el)} de ${formatTime(target)}`; if (el >= target) stopExport(); }
      else { $('exp-bar').style.transform = 'scaleX(1)'; $('exp-pct').textContent = formatTime(el); $('exp-status').textContent = 'Grabando (manual): pulsa Detener'; }
    }, 200);
    audio.onEnded = () => { if (recorder.active && recorder.autoStopOnEnd) stopExport(); };
  } catch (err) {
    exporting = false; recorder.active = false; applyScale(); paintRec();
    toast('No se pudo iniciar la grabación', err.message, true);
  }
}

async function stopExport() {
  if (!recorder.active || exporting) return;
  exporting = true; clearInterval(recTimer); audio.onEnded = () => {};
  const target = Number($('exp-fps').value);
  try {
    const frames = recFrames;
    const { blob, ext, seconds } = await recorder.stop();
    audio.pause(); paintRec(); applyScale();
    const avg = seconds > 0 ? frames / seconds : 0; stats.recFps = avg;
    const res = await window.studio.saveVideo(await blob.arrayBuffer(), ext);
    const warn = avg < target * 0.9 ? ` Ojo: se dibujaron ${avg.toFixed(1)} FPS de ${target}; baja a 30 FPS o al perfil Bajo si notas saltos.` : '';
    if (res.saved) toast('Exportación completada', `${ext.toUpperCase()} · ${formatTime(seconds)} · ${res.path}.${warn}`, !!warn);
    else toast('Exportación cancelada', 'No se guardó ningún archivo.');
  } catch (err) { paintRec(); applyScale(); toast('Error al exportar', err.message, true); }
  finally { exporting = false; }
}
$('btn-export').addEventListener('click', () => (recorder.active ? stopExport() : startExport()));
$('btn-rec').addEventListener('click', () => { if (recorder.active) stopExport(); else { selectTab('export'); startExport(); } });

/* ---------------- ajuste de la vista ---------------- */
const stage = $('stage'), view = $('view');
function fit() {
  const cs = getComputedStyle(stage);
  const sw = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const sh = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const w = Math.max(120, Math.floor(Math.min(sw, (sh * 9) / 16)));
  view.style.width = `${w}px`; view.style.height = `${Math.round((w * 16) / 9)}px`;
}
new ResizeObserver(fit).observe(stage);

/* ---------------- arranque ---------------- */
selectTab('presets'); paintPhoto(); paintShock(); paintStart(); paintProfile(); applyColors(); applyScale(); swapEq(); swapMesh(); paintAudio(); paintRec(); fit();
requestAnimationFrame(frame);
toast('TikTok VJ Studio Pro', 'Motor 3D listo.');

if (new URLSearchParams(location.search).has('test')) {
  window.__vj = { setT: (t) => { tAbs = t; }, ov, photoBg, ovParams, checkUpdate, THREE, shock, METALS, state, audio, kit, renderer, scene, camera, stats, recorder, swapEq, swapMesh, applyColors, applyScale, selectTab,
    get eq() { return eqBuilt; }, get mesh() { return meshBuilt; }, startExport, stopExport };
}
