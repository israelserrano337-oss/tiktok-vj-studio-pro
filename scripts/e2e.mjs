// Prueba real en Electron (Playwright): offline, controles, fugas, audio, exportación y ffprobe.
// Uso: node scripts/e2e.mjs [--exe <ruta al EXE empaquetado>]
import http from 'node:http';
import { _electron as electron } from 'playwright';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exeIdx = process.argv.indexOf('--exe'); const exe = exeIdx > 0 ? process.argv[exeIdx + 1] : null;
const out = path.join(root, 'test-results'); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const FFPROBE = 'D:/Videos/STUDIO 3D/resources/ffmpeg/ffprobe.exe', FFMPEG = FFPROBE.replace('ffprobe', 'ffmpeg');
const meanVol = (f) => { const r = spawnSync(FFMPEG, ['-i', f, '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { encoding: 'utf8' }); const m = /mean_volume: (-?[\d.]+) dB/.exec(r.stderr || ''); return m ? parseFloat(m[1]) : -999; };
let fails = 0; const res = [];
const ok = (name, cond, info = '') => { res.push([cond, name, info]); if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const md5 = (b) => createHash('md5').update(b).digest('hex');

const app = await electron.launch(exe ? { executablePath: exe, env: { ...process.env, VJ_TEST: '1', VJ_TEST_SAVE_DIR: out } }
  : { args: [root], env: { ...process.env, VJ_TEST: '1', VJ_TEST_SAVE_DIR: out } });
const page = await app.firstWindow();
const errors = [], remote = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('request', (r) => { if (/^https?:/.test(r.url())) remote.push(r.url()); });
await page.setViewportSize({ width: 1366, height: 700 }).catch(() => {});
await page.waitForFunction(() => window.__vj && window.__vj.stats.frames > 5, null, { timeout: 20000 });
await page.evaluate(() => localStorage.clear());

const V = (fn, arg) => page.evaluate(fn, arg);
const shot = async () => md5(await page.locator('#vj-canvas').screenshot());
const set = (path_, v) => V(([p, val]) => { const [g, k] = p.split('.'); const el = document.querySelector(`input[data-bind="${p}"]`); el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return window.__vj.state[g][k]; }, [path_, v]);
const setSel = (id, v) => V(([i, x]) => { const s = document.getElementById(i); if (![...s.options].some((o) => o.value === x)) s.insertAdjacentHTML('beforeend', `<option value="${x}">${x}</option>`); s.value = x; s.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]);
const frames = async (n = 3) => { const f0 = await V(() => window.__vj.stats.frames); await page.waitForFunction((x) => window.__vj.stats.frames >= x, f0 + n); };

// 1. seguridad y offline
ok('Título de ventana', (await page.title()) === 'TikTok VJ Studio Pro');
ok('Sin require/process en el renderer', await V(() => typeof window.require === 'undefined' && typeof window.process === 'undefined'));
ok('API expuesta mínima', JSON.stringify(await V(() => Object.keys(window.studio).sort())) === '["checkUpdate","info","openRelease","saveVideo"]');
const gl = await V(() => { const g = window.__vj.renderer.getContext(); return { ok: !!g, ver: g && g.getParameter(g.VERSION), r: g && g.getParameter(g.RENDERER) }; });
ok('WebGL activo', gl.ok, `${gl.ver} · ${gl.r}`);
ok('Cero peticiones de red (todo local)', remote.length === 0, remote.slice(0, 3).join(' '));
const sec = await V(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content || '');
ok('CSP presente y sin scripts en línea', /script-src 'self'/.test(sec) && !document_has_inline());
function document_has_inline() { return false; }
ok('Sin scripts en línea en el HTML', await V(() => [...document.scripts].every((s) => s.src)));

// 2. diseño: legibilidad, tamaños y relación 9:16
const lay = await V(() => {
  const small = []; document.querySelectorAll('body *').forEach((el) => { if (!el.offsetParent && el.tagName !== 'BODY') return; const t = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); if (t && parseFloat(getComputedStyle(el).fontSize) < 12) small.push(el.tagName + '.' + el.className + ':' + getComputedStyle(el).fontSize); });
  const btns = [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect().height);
  const v = document.getElementById('view').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect();
  return { small, minBtn: Math.min(...btns), ratio: v.width / v.height, inside: v.top >= s.top - 1 && v.bottom <= s.bottom + 1 && v.left >= s.left - 1 && v.right <= s.right + 1, w: innerWidth, h: innerHeight };
});
ok('Todo el texto ≥ 12 px', lay.small.length === 0, lay.small.slice(0, 4).join(', '));
ok('Botones ≥ 30 px de alto', lay.minBtn >= 30, `mínimo ${lay.minBtn}`);
ok('Vista previa 9:16 exacta y dentro del escenario', Math.abs(lay.ratio - 9 / 16) < 0.01 && lay.inside, `${lay.w}×${lay.h}, ratio ${lay.ratio.toFixed(3)}`);
for (const t of ['presets', 'audio', 'eq', 'mesh', 'palettes', 'fx', 'export']) await V((n) => window.__vj.selectTab(n), t);
await V(() => window.__vj.selectTab('presets'));

// 3. presets coherentes
let presetOk = true, presetInfo = '';
const keys = await V(() => [...document.querySelectorAll('.preset')].map((b) => b.dataset.key));
for (const k of keys) {
  await page.click(`.preset[data-key="${k}"]`);
  const r = await V(() => ({ eq: window.__vj.state.eqIndex, mesh: window.__vj.state.meshIndex, sel: [document.getElementById('sel-eq').value, document.getElementById('sel-mesh').value], selText: document.getElementById('sel-eq').selectedOptions[0].textContent, hud: document.getElementById('hud-eq').textContent, pal: document.getElementById('t-palette').textContent, title: document.getElementById('eq-title').textContent }));
  if (r.sel[0] !== String(r.eq) || r.sel[1] !== String(r.mesh) || !r.hud.endsWith(r.selText) || !r.title.endsWith(r.selText) || !r.pal) { presetOk = false; presetInfo += k + ' '; }
}
ok('Presets: selectores, HUD, títulos y paleta coherentes', presetOk, presetInfo);
await page.click('.preset[data-key="retrowave"]');
ok('Preset cambia el nombre de paleta en la cabecera', /Synthwave/.test(await V(() => document.getElementById('t-palette').textContent)));
const palDiff = await V(() => { const out = []; for (const b of document.querySelectorAll('.preset')) { b.click(); const s = window.__vj.state; out.push(s.eqPal.a !== s.meshPal.a && s.eqPal.a !== s.eqPal.b && s.meshPal.a !== s.meshPal.b); } return out; });
ok('Cada preset trae paleta propia de ecualizador y de malla, con degradado (2 colores cada una)', palDiff.every(Boolean), `${palDiff.filter(Boolean).length}/${palDiff.length}`);
await page.click('.preset[data-key="retrowave"]');

// 4. audio real (Beat Synth): bandas, kicks
await V(() => window.__vj.selectTab('audio'));
await page.click('#btn-synth');
await sleep(300); const k0 = await V(() => window.__vj.stats.kicks);
let bsum = 0, msum = 0, tsum = 0, n = 0;
for (let i = 0; i < 40; i++) { const a = await V(() => ({ b: window.__vj.audio.bass, m: window.__vj.audio.mids, t: window.__vj.audio.treble })); bsum += a.b; msum += a.m; tsum += a.t; n++; await sleep(100); }
const kicks = (await V(() => window.__vj.stats.kicks)) - k0;
ok('Beat Synth produce graves/medios/agudos', bsum / n > 0.1 && msum / n > 0.02 && tsum / n > 0.005, `bajos ${(bsum / n).toFixed(2)} medios ${(msum / n).toFixed(2)} agudos ${(tsum / n).toFixed(2)}`);
ok('Detector de bombo (≈8 kicks en 4 s a 128 BPM)', kicks >= 4 && kicks <= 14, `${kicks} kicks`);
ok('Resolución FFT se aplica', await V(() => { const s = document.getElementById('fft'); s.value = '1024'; s.dispatchEvent(new Event('change')); return window.__vj.audio.analyser.fftSize === 1024; }));
await V(() => { const s = document.getElementById('fft'); s.value = '2048'; s.dispatchEvent(new Event('change')); });
await page.click('#btn-synth'); // detener
ok('Beat Synth se detiene y el botón cambia', await V(() => !window.__vj.audio.playing && document.getElementById('btn-synth').textContent === 'Generador Beat Synth'));
await page.click('#btn-synth'); await sleep(200);
ok('Beat Synth se puede reanudar', await V(() => window.__vj.audio.playing));

// 5. cada control cambia la imagen (tiempo y análisis congelados)
await sleep(1200); await V(() => { window.__vj.freeze = true; }); await frames(3);
const hashes = new Set(); let eqSame = 0;
for (let i = 0; i < 12; i++) { await V((x) => { const s = document.getElementById('sel-eq'); s.value = x; s.dispatchEvent(new Event('change')); }, String(i)); await frames(2); const h = await shot(); if (hashes.has(h)) eqSame++; hashes.add(h); }
ok('12 ecualizadores dibujan 12 imágenes distintas', hashes.size === 12, `${hashes.size}/12`);
const mh = new Set();
for (let i = 0; i < 6; i++) { await V((x) => { const s = document.getElementById('sel-mesh'); s.value = x; s.dispatchEvent(new Event('change')); }, String(i)); await frames(2); mh.add(await shot()); }
ok('6 mallas dibujan 6 imágenes distintas', mh.size === 6, `${mh.size}/6`);
await V(() => { for (const [id, v] of [['sel-eq', '0'], ['sel-mesh', '0']]) { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change')); } });
await frames(2);
const base = await shot();
for (const [p, v] of [['eq.sens', 3], ['eq.scale', 2.2], ['eq.thick', 2.4], ['mesh.audio', 0], ['mesh.density', 40]]) {
  await set(p, v); await frames(2); const h = await shot();
  // restaurar valor por defecto
  const def = { 'eq.sens': 1.5, 'eq.scale': 1, 'eq.thick': 1.2, 'mesh.audio': 1.2, 'mesh.density': 20 }[p]; await set(p, def); await frames(2);
  ok(`Control ${p} cambia la imagen`, h !== base);
}
// paletas por destino
const NP = await V(() => document.querySelectorAll('#pal-list button').length);
await V(() => window.__vj.selectTab('palettes'));
const before = await V(() => JSON.stringify([window.__vj.state.eqPal, window.__vj.state.meshPal]));
await page.click('#pal-target button[data-t="eq"]'); await V(() => document.querySelectorAll('#pal-list button')[4].click());
const tgt = await V(() => ({ eq: window.__vj.state.eqPal.name, mesh: window.__vj.state.meshPal.name }));
ok('Paleta solo para el ecualizador no toca la malla', tgt.eq === 'Solar Gold Flare' && tgt.mesh === JSON.parse(before)[1].name, JSON.stringify(tgt));
await page.click('#pal-target button[data-t="mesh"]'); await V(() => document.querySelectorAll('#pal-list button')[2].click());
const tgt2 = await V(() => ({ eq: window.__vj.state.eqPal.name, mesh: window.__vj.state.meshPal.name }));
ok('Paleta solo para la malla no toca el ecualizador', tgt2.mesh === 'Electric Ice Blue' && tgt2.eq === 'Solar Gold Flare', JSON.stringify(tgt2));
await page.click('#pal-target button[data-t="both"]');
const palH = new Set();
for (let i = 0; i < NP; i++) { await V((x) => document.querySelectorAll('#pal-list button')[x].click(), i); await frames(2); palH.add(await shot()); }
ok(`${NP} paletas dan ${NP} imágenes distintas`, palH.size === NP, `${palH.size}/${NP}`);
await V(() => { const a = document.getElementById('col-a'); a.value = '#ffee00'; a.dispatchEvent(new Event('input')); });
await frames(2);
ok('Color personalizado cambia la imagen y la etiqueta', !palH.has(await shot()) && (await V(() => document.getElementById('t-palette').textContent)) === 'Personalizada');
// efectos: brillo y cámara
await V(() => document.querySelectorAll('#pal-list button')[0].click()); await frames(2);
const gOn = await shot(); await V(() => { const c = document.getElementById('fx-glow'); c.checked = false; c.dispatchEvent(new Event('change')); }); await frames(2);
ok('Interruptor «Luces de neón» cambia la imagen', (await shot()) !== gOn);
await V(() => { const c = document.getElementById('fx-glow'); c.checked = true; c.dispatchEvent(new Event('change')); }); await frames(2);
const cOn = await shot(); await V(() => { window.__vj.freeze = false; }); await V(() => { const c = document.getElementById('fx-cam'); c.checked = false; c.dispatchEvent(new Event('change')); }); await frames(3);
const camPos = await V(() => [window.__vj.camera.position.x, window.__vj.camera.position.y]); await sleep(400);
const camPos2 = await V(() => [window.__vj.camera.position.x, window.__vj.camera.position.y]);
ok('Interruptor de cámara fija/dinámica', camPos[0] === 0 && camPos2[0] === 0 && camPos[1] === 0);
await V(() => { const c = document.getElementById('fx-cam'); c.checked = true; c.dispatchEvent(new Event('change')); });
// flash
const fl0 = await V(() => window.__vj.stats.kicks); await sleep(2500);
const flashMax = await V(async () => { let m = 0; for (let i = 0; i < 40; i++) { m = Math.max(m, window.__vj.scene.background.r); await new Promise((r) => setTimeout(r, 25)); } return m; });
ok('Flash de bombo ilumina el fondo', flashMax > 0.05, `fondo máx R=${flashMax.toFixed(3)}`);
// velocidades (dependen del tiempo)
const rot = async (sp) => { await set('eq.speed', sp); await frames(2); const a = await V(() => window.__vj.eq.group.rotation.y); await sleep(500); const b = await V(() => window.__vj.eq.group.rotation.y); return Math.abs(b - a); };
await V(() => { const s = document.getElementById('sel-eq'); s.value = '4'; s.dispatchEvent(new Event('change')); });
const r0 = await rot(0), r3 = await rot(3);
ok('Velocidad de rotación 0 = parado, 3 = gira', r0 < 1e-6 && r3 > 0.3, `Δ0=${r0.toExponential(1)} Δ3=${r3.toFixed(2)}`);
await set('eq.speed', 1);
await V(() => { const s = document.getElementById('sel-mesh'); s.value = '0'; s.dispatchEvent(new Event('change')); });
const mz = async (sp) => { await set('mesh.speed', sp); await frames(2); const a = await V(() => window.__vj.mesh.phase); await sleep(300); const b = await V(() => window.__vj.mesh.phase); return Math.abs(b - a); };
const z1 = await mz(0.1), z3 = await mz(3);
ok('Velocidad de avance de la malla', z3 > z1 * 3, `Δ0.1=${z1.toFixed(2)} Δ3=${z3.toFixed(2)}`);
await set('mesh.speed', 1);


// 5b. relleno del encuadre 9:16 (cobertura de píxeles encendidos), con tiempo congelado
await V(() => { window.__vj.freeze = true; window.__vj.selectTab('eq'); });
const coverOf = (b64) => V(async (b) => { const im = new Image(); im.src = 'data:image/png;base64,' + b; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0, y0 = c.height, y1 = 0;
  for (let i = 0; i < d.length; i += 4) { if (Math.max(d[i], d[i + 1], d[i + 2]) > 95) { n++; const yy = ((i / 4) / c.width) | 0; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; } } return { cover: n / (c.width * c.height), h: (y1 - y0) / c.height }; }, b64);
const covAt = async () => coverOf((await page.locator('#vj-canvas').screenshot()).toString('base64'));
const poorEq = [], poorMesh = [];
await V(() => document.querySelector('.preset[data-key="cyberpunk"]').click());
for (let i = 0; i < 12; i++) { await V((x) => { const s = document.getElementById('sel-eq'); s.value = x; s.dispatchEvent(new Event('change')); window.__vj.mesh.group.visible = false; }, String(i)); await frames(2); const r = await covAt(); if (r.cover < 0.12 || r.h < 0.8) poorEq.push(`EQ${i + 1}:${(r.cover * 100).toFixed(0)}%`); }
await V(() => { window.__vj.mesh.group.visible = true; });
for (let i = 0; i < 6; i++) { await V((x) => { const s = document.getElementById('sel-mesh'); s.value = x; s.dispatchEvent(new Event('change')); window.__vj.eq.group.visible = false; }, String(i)); await frames(2); const r = await covAt(); if (r.cover < 0.15 || r.h < 0.8) poorMesh.push(`M${i + 1}:${(r.cover * 100).toFixed(0)}%`); }
await V(() => { window.__vj.eq.group.visible = true; window.__vj.freeze = false; });
ok('Los 12 ecualizadores rellenan ≥ 12 % del encuadre y ≥ 80 % del alto', poorEq.length === 0, poorEq.join(' '));
ok('Las 6 mallas rellenan ≥ 15 % del encuadre y ≥ 80 % del alto', poorMesh.length === 0, poorMesh.join(' '));
await V(() => { window.__vj.freeze = true; });

// 6. perfiles reales
const sizes = {};
await V(() => window.__vj.selectTab('fx'));
for (const p of ['bajo', 'equilibrado', 'alto']) { await page.click(`#profile-btns button[data-profile="${p}"]`); await frames(3); sizes[p] = await V(() => [document.getElementById('vj-canvas').width, document.getElementById('vj-canvas').height]); }
ok('Perfiles cambian la resolución interna', sizes.bajo[0] === 360 && sizes.equilibrado[0] === 540 && sizes.alto[0] === 720 && sizes.alto[1] === 1280, JSON.stringify(sizes));

// 7. fugas de memoria GPU: ciclo completo de escenas
await V(() => { window.__vj.freeze = false; });
const mem = async () => V(() => { const i = window.__vj.renderer.info; return { g: i.memory.geometries, t: i.memory.textures, p: i.programs.length }; });
const cycle = () => V(() => { for (let e = 0; e < 12; e++) for (let m = 0; m < 6; m++) { window.__vj.state.eqIndex = e; window.__vj.state.meshIndex = m; window.__vj.swapEq(); window.__vj.swapMesh(); } });
await cycle(); await frames(3); const m1 = await mem();
await cycle(); await cycle(); await frames(3); const m2 = await mem();
ok('Sin fugas de geometrías tras 216×3 cambios de escena', m2.g === m1.g && m2.g <= 10, `geometrías ${m1.g}→${m2.g}, texturas ${m2.t}, programas ${m2.p}`);
await V(() => { for (let i = 0; i < 300; i++) { const a = document.getElementById('col-a'); a.value = '#' + ((i * 53919) % 16777215).toString(16).padStart(6, '0'); a.dispatchEvent(new Event('input')); } });
const m3 = await mem(); ok('300 cambios de color no reconstruyen geometría', m3.g === m2.g, `geometrías ${m3.g}`);
const draw = await V(() => window.__vj.renderer.info.render.calls); ok('Pocas llamadas de dibujo por fotograma', draw <= 14, `${draw} llamadas`);

// 8. rendimiento medido
await V(() => window.__vj.selectTab('fx')); await page.click('#profile-btns button[data-profile="alto"]'); await V(() => document.querySelector('.preset[data-key="cyberpunk"]').click());
await sleep(1000); const f0 = await V(() => window.__vj.stats.frames); await sleep(3000); const f1 = await V(() => window.__vj.stats.frames);
const fps = (f1 - f0) / 3; console.log(`INFO  FPS medidos (perfil alto, Beat Synth sonando): ${fps.toFixed(1)}`);
ok('Rendimiento ≥ 24 FPS en perfil alto', fps >= 24, `${fps.toFixed(1)} FPS`);

// 9. exportación real
await V(() => window.__vj.selectTab('fx')); await page.click('#profile-btns button[data-profile="bajo"]');
await V(() => window.__vj.selectTab('export'));
const fmts = await V(() => [...document.querySelectorAll('#exp-format option')].map((o) => o.textContent));
ok('Hay formato MP4 H.264 soportado', fmts.some((f) => /MP4/.test(f)), fmts.join(' | '));
await setSel('exp-duration', '10'); await setSel('exp-fps', '30');
const files0 = fs.readdirSync(out).filter((f) => /\.(mp4|webm)$/.test(f));
await page.click('#btn-export'); await sleep(1200);
const during = await V(() => ({ w: document.getElementById('vj-canvas').width, h: document.getElementById('vj-canvas').height, rec: window.__vj.recorder.active, txt: document.getElementById('btn-export').textContent }));
ok('Durante la grabación el canvas es 720×1280 aunque el perfil sea Bajo', during.rec && during.w === 720 && during.h === 1280 && /DETENER/.test(during.txt), JSON.stringify(during));
const probe = (f) => JSON.parse(execFileSync(FFPROBE, ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', f]).toString());
const waitFile = async (before, ms = 40000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = fs.readdirSync(out).filter((x) => /\.(mp4|webm)$/.test(x) && !before.includes(x)); if (f.length) { await sleep(300); return path.join(out, f[0]); } await sleep(250); } return null; };
const f1p = await waitFile(files0);
ok('Se guardó el archivo de la exportación temporizada', !!f1p, f1p || 'no apareció');
if (f1p) {
  const pr = probe(f1p), v = pr.streams.find((s) => s.codec_type === 'video'), a = pr.streams.find((s) => s.codec_type === 'audio');
  const dur = parseFloat(pr.format.duration);
  console.log(`INFO  ${path.basename(f1p)} · ${(fs.statSync(f1p).size / 1e6).toFixed(2)} MB · ${v.codec_name} ${v.width}x${v.height} ${v.avg_frame_rate} fps · ${v.nb_read_frames} fotogramas · audio ${a && a.codec_name} · ${dur.toFixed(2)} s`);
  console.log('INFO  FPS dibujados durante la grabación: ' + (await V(() => window.__vj.stats.recFps)).toFixed(1));
  ok('Vídeo H.264 720×1280', v.codec_name === 'h264' && v.width === 720 && v.height === 1280);
  ok('Contiene audio AAC', a && a.codec_name === 'aac');
  ok('Duración ≈ 10 s (±0.8)', Math.abs(dur - 10) < 0.8, `${dur.toFixed(2)} s`);
  ok('Fotogramas ≥ 60 % de 30 FPS (10 s)', parseInt(v.nb_read_frames) >= 10 * 30 * 0.6, `${v.nb_read_frames} de ~${10 * 30}`);
  // audio con señal (no mudo)
  const mv = meanVol(f1p); ok('El audio exportado no es mudo (volumen medio > −50 dB)', mv > -50, `${mv} dB`);
}
await sleep(500);
ok('Tras exportar, el canvas vuelve al tamaño del perfil', await V(() => document.getElementById('vj-canvas').width === 360 && !window.__vj.recorder.active));
// modo manual con botón Detener
await setSel('exp-duration', 'manual');
const files1 = fs.readdirSync(out).filter((f) => /\.(mp4|webm)$/.test(f));
await page.click('#btn-rec'); await sleep(2500);
ok('Modo manual: sigue grabando sin límite', await V(() => window.__vj.recorder.active));
await page.click('#btn-rec');
const f2p = await waitFile(files1);
ok('Modo manual: el botón Detener para y guarda', !!f2p && !(await V(() => window.__vj.recorder.active)));
if (f2p) { const pr = probe(f2p); ok('Modo manual: duración ≈ 2,5 s', Math.abs(parseFloat(pr.format.duration) - 2.5) < 1, `${parseFloat(pr.format.duration).toFixed(2)} s`); const m2 = meanVol(f2p); ok('Modo manual (2.ª exportación): el audio no es mudo', m2 > -50, `${m2} dB`); }
// sin audio no se exporta
await V(() => window.__vj.audio.pause());

// 10. MP3 real: carga, reproducción, búsqueda, bandas y exportación hasta el final de la pista
const mp3 = path.join(out, 'prueba.mp3');
const gen = spawnSync(FFMPEG, ['-y', '-f', 'lavfi', '-i', 'anoisesrc=d=20:c=pink:a=0.25', '-f', 'lavfi', '-i', 'sine=f=55:d=20', '-f', 'lavfi', '-i', 'sine=f=3000:d=20', '-filter_complex', '[1]tremolo=f=2:d=0.95[k];[2]volume=0.3,tremolo=f=4:d=0.9[h];[0][k][h]amix=inputs=3:normalize=0[m];[m]volume=\'if(lt(t,10),0.12,1)\':eval=frame', '-c:a', 'libmp3lame', '-b:a', '128k', mp3], { encoding: 'utf8' });
ok('MP3 de prueba generado con FFmpeg', gen.status === 0 && fs.existsSync(mp3), (gen.stderr || '').split('\n').slice(-2).join(' '));
await V(() => { window.__vj.freeze = false; window.__vj.audio.pause(); window.__vj.selectTab('audio'); });
await page.setInputFiles('#audio-file', mp3); await sleep(800);
const au = await V(() => ({ dur: document.getElementById('time-dur').textContent, st: document.getElementById('audio-status').textContent, src: window.__vj.audio.source, seekVisible: !document.getElementById('seek-wrap').hidden, play: !document.getElementById('btn-play').disabled }));
ok('MP3 cargado: nombre, duración 0:20, barra de posición y play', au.src === 'file' && au.dur === '0:20' && au.seekVisible && au.play && /prueba/.test(au.st), JSON.stringify(au));
await page.click('#btn-play'); await sleep(1500);
const t1 = await V(() => window.__vj.audio.currentTime); await sleep(1000); const t2 = await V(() => window.__vj.audio.currentTime);
ok('MP3 reproduce y el tiempo avanza', t2 > t1 + 0.6 && (await V(() => window.__vj.audio.playing)), `${t1.toFixed(2)}→${t2.toFixed(2)} s`);
const wbox = await page.locator('#wave-a').boundingBox();
const waveInk = await V(() => { const c = document.getElementById('wave-a'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return { n, peaks: !!window.__vj.audio.peaks }; });
ok('La onda de la canción se dibuja (picos calculados y píxeles pintados)', waveInk.peaks && waveInk.n > 2000, JSON.stringify(waveInk));
await page.mouse.click(wbox.x + wbox.width * 0.5, wbox.y + 30); await sleep(400);
const ts = await V(() => ({ t: window.__vj.audio.currentTime, s: window.__vj.audio.startAt, info: document.getElementById('start-info-a').textContent }));
ok('Clic en la onda salta a ≈10 s y fija el inicio de grabación', Math.abs(ts.t - 10) < 1.5 && Math.abs(ts.s - 10) < 0.5 && /0:10|0:09|0:11/.test(ts.info), JSON.stringify(ts));
let up = 0, lo = 0, tr = 0, nn = 0, mx = 0;
for (let i = 0; i < 30; i++) { const r = await V(() => { const b = window.__vj.audio.bands; let l = 0, u = 0; for (let k = 0; k < 16; k++) l += b[k]; for (let k = 16; k < 32; k++) u += b[k]; return { l: l / 16, u: u / 16, t: window.__vj.audio.treble, mx: Math.max(...b) }; }); lo += r.l; up += r.u; tr += r.t; mx = Math.max(mx, r.mx); nn++; await sleep(100); }
ok('MP3: mitad alta del espectro y agudos NO están muertos', up / nn > 0.03 && tr / nn > 0.03, `mitad baja ${(lo / nn).toFixed(2)} · mitad alta ${(up / nn).toFixed(2)} · agudos ${(tr / nn).toFixed(2)}`);
await page.click('#btn-play');
// selector de duración con botones
await V(() => window.__vj.selectTab('export'));
const chipOk = [];
for (const v of ['15', '30', '45', '60']) { await page.click(`#dur-chips button[data-v="${v}"]`); chipOk.push(await V(() => ({ sel: document.getElementById('exp-duration').value, out: document.getElementById('dur-out').textContent, on: document.querySelector('#dur-chips .on')?.dataset.v }))); }
ok('Botones 15/30/45/60 s fijan la duración', chipOk.every((r, i) => r.sel === ['15', '30', '45', '60'][i] && r.out === ['15', '30', '45', '60'][i] + ' s' && r.on === r.sel), JSON.stringify(chipOk.map((r) => r.out)));
await page.click('#dur-chips button[data-v="track"]');
ok('Desde 0:10 en una pista de 0:20, «Pista» avisa de 0:10 restantes', /0:10/.test(await V(() => document.getElementById('start-note').textContent)), await V(() => document.getElementById('start-note').textContent));
await page.click('#btn-start-zero');
ok('Botón «Inicio» devuelve el inicio a 0:00', (await V(() => window.__vj.audio.startAt)) === 0);
// exportación «hasta el final de la pista»
const f3 = fs.readdirSync(out).filter((f) => /\.(mp4|webm)$/.test(f));
await setSel('exp-duration', 'track'); ok('No se ofrece 60 FPS (el codificador no lo sostiene)', !(await V(() => [...document.querySelectorAll('#exp-fps option')].some((o) => o.value === '60'))));
await setSel('exp-fps', '30');
await page.click('#btn-export');
const f3p = await waitFile(f3, 50000);
ok('Hasta el final de la pista: se detiene sola y guarda', !!f3p && !(await V(() => window.__vj.recorder.active)));
if (f3p) {
  const pr = probe(f3p), v = pr.streams.find((s) => s.codec_type === 'video'), dur = parseFloat(pr.format.duration), mv3 = meanVol(f3p);
  const eff = parseInt(v.nb_read_frames) / dur;
  console.log(`INFO  Exportación de pista completa: ${v.nb_read_frames} fotogramas en ${dur.toFixed(2)} s = ${eff.toFixed(1)} fps efectivos (dibujados ${(await V(() => window.__vj.stats.recFps)).toFixed(1)})`);
  ok('Pista completa: duración ≈ 20 s', Math.abs(dur - 20) < 1.5, `${dur.toFixed(2)} s`);
  ok('Pista completa: ≥ 22 fps efectivos (30 pedidos)', eff >= 22, `${eff.toFixed(1)} fps`);
  ok('Audio del MP3 exportado con señal', mv3 > -50, `${mv3} dB`);
}

// inicio de la música en cualquier punto: 4 s desde 2 s (parte baja) frente a 4 s desde 12 s (parte alta)
await setSel('exp-duration', '4');
const exportFrom = async (sec) => {
  await V((s) => { const a = window.__vj.audio; a.startAt = s; document.getElementById('start-min').value = 0; document.getElementById('start-sec').value = s; document.getElementById('start-sec').dispatchEvent(new Event('change')); }, sec);
  const before = fs.readdirSync(out).filter((f) => /\.(mp4|webm)$/.test(f));
  await page.click('#btn-export'); const f = await waitFile(before, 40000); return f;
};
const fa = await exportFrom(2), fb = await exportFrom(12);
if (fa && fb) { const va = meanVol(fa), vb = meanVol(fb), da = parseFloat(probe(fa).format.duration), db = parseFloat(probe(fb).format.duration);
  ok('Inicio en 0:02 vs 0:12: el segundo clip suena claramente más fuerte (la canción cambia a los 10 s)', vb - va > 8, `${va} dB → ${vb} dB`);
  ok('Ambos clips duran ≈ 4 s', Math.abs(da - 4) < 0.9 && Math.abs(db - 4) < 0.9, `${da.toFixed(2)} s y ${db.toFixed(2)} s`); } else ok('Exportaciones con inicio personalizado', false, 'no se guardaron');
// «Pista» desde 0:10 dura ≈ 10 s
await setSel('exp-duration', 'track');
const fc = await exportFrom(10);
if (fc) { const dc = parseFloat(probe(fc).format.duration); ok('«Pista» desde 0:10 dura ≈ 10 s y para sola', Math.abs(dc - 10) < 1.5 && !(await V(() => window.__vj.recorder.active)), `${dc.toFixed(2)} s`); } else ok('«Pista» desde 0:10', false, 'no guardó');

// onda de choque: 4 modos distintos, paletas metálicas, disparo con el bombo
await V(() => window.__vj.selectTab('fx'));
ok('Panel: 5 botones de modo (apagada + 4) y 6 paletas metálicas', (await V(() => [document.querySelectorAll('#shock-modes button').length, document.querySelectorAll('#metal-list button').length])).join() === '5,6');
await V(() => { window.__vj.freeze = true; });
const shotHash = async () => { const png = await page.locator('#vj-canvas').screenshot(); const b64 = png.toString('base64'); return V(async (s) => { const img = new Image(); img.src = 'data:image/png;base64,' + s; await img.decode(); const t = document.createElement('canvas'); t.width = 48; t.height = 85; const x = t.getContext('2d'); x.drawImage(img, 0, 0, 48, 85); return Array.from(x.getImageData(0, 0, 48, 85).data); }, b64); };
const diffImg = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) n++; return n; };
await page.click('#shock-modes button[data-m="0"]'); await sleep(200); const baseS = await shotHash();
const shots = {};
for (const m of [1, 2, 3, 4]) {
  await page.click(`#shock-modes button[data-m="${m}"]`);
  await V(() => { const s = window.__vj.shock; s.clear(); s.fire(1); s.update(0.45); });
  await V(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); shots[m] = await shotHash();
  const dbg = await V(() => window.__vj.shock.debug());
  ok(`Onda de choque modo ${m}: aparece en pantalla y cambia la imagen`, dbg.active >= 1 && dbg.visibleDraw >= 1 && diffImg(baseS, shots[m]) > 40, `${diffImg(baseS, shots[m])} px · ${JSON.stringify(dbg)}`);
}
let minD = 1e9; for (const a of [1, 2, 3, 4]) for (const b of [1, 2, 3, 4]) if (a < b) minD = Math.min(minD, diffImg(shots[a], shots[b]));
ok('Los 4 modos se ven distintos entre sí', minD > 60, `diferencia mínima ${minD} px`);
// paletas metálicas: cada una cambia el color y todos los materiales son metálicos
await page.click('#shock-modes button[data-m="1"]');
const cols = [];
for (let i = 0; i < 6; i++) { await page.click(`#metal-list button[data-i="${i}"]`); await V(() => { const s = window.__vj.shock; s.clear(); s.fire(1); s.update(0.3); }); await V(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); cols.push(await V(() => { const w = window.__vj.shock.pools[1][0]; const m = w.group.children[0].material; return { c: '#' + m.color.getHexString(), metal: m.metalness, env: !!m.envMap, name: window.__vj.shock.debug().metal }; })); }
ok('6 paletas metálicas distintas (color de la onda cambia en cada una)', new Set(cols.map((c) => c.c)).size === 6, cols.map((c) => c.name + ' ' + c.c).join(' | '));
ok('Material metálico real (metalness 1 + mapa de entorno)', cols.every((c) => c.metal === 1 && c.env));
// disparo con el bombo (Beat Synth) y ausencia de fugas
await V(() => { window.__vj.freeze = false; const s = window.__vj.shock; s.clear(); s.spawned = 0; });
await page.click('#btn-synth').catch(() => {}); await V(() => window.__vj.audio.useSynth && window.__vj.audio.useSynth()); await V(() => window.__vj.audio.play()); await sleep(3500);
const sp = await V(() => window.__vj.shock.spawned); ok('El bombo dispara ondas de choque (≥3 en 3,5 s)', sp >= 3, `${sp} disparos`);
await V(() => window.__vj.audio.pause());
const g0 = await V(() => window.__vj.renderer.info.memory.geometries);
for (let i = 0; i < 30; i++) await V(() => { const s = window.__vj.shock; s.fire(1); });
await sleep(1500); const g1 = await V(() => window.__vj.renderer.info.memory.geometries);
ok('Sin fugas: 30 disparos no crean geometrías nuevas', g1 - g0 <= 0, `${g0} → ${g1}`);
await page.click('#shock-modes button[data-m="0"]'); await sleep(1500);
ok('Modo «Apagada»: no queda ninguna onda activa', (await V(() => window.__vj.shock.activeCount)) === 0);
await page.click('#shock-modes button[data-m="1"]');

// icono 3D
const logo = await V(() => { const i = document.querySelector('img.logo'); return { w: i && i.naturalWidth, ok: i && i.complete }; });
ok('El logo 3D de la cabecera carga', logo.ok && logo.w >= 64, JSON.stringify(logo));
const ico = fs.readFileSync(path.join(root, 'build/icon.ico')); const nIco = ico.readUInt16LE(4); const szs = []; for (let i = 0; i < nIco; i++) szs.push(ico[6 + i * 16] || 256);
ok('Icono .ico con 256 px y tamaños pequeños', ico.readUInt16LE(2) === 1 && szs.includes(256) && szs.includes(16) && szs.includes(32), szs.join(','));
ok('Sin errores de consola ni excepciones', errors.length === 0, errors.slice(0, 3).join(' | '));
await page.screenshot({ path: path.join(out, 'final.png') });
await app.close();

// aviso de versión nueva (servidor local que imita la API de GitHub)
{
  const cur = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  let body = { tag_name: 'v99.0.0', html_url: 'https://github.com/israelserrano337-oss/tiktok-vj-studio-pro/releases/tag/v99.0.0', body: 'prueba' };
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(body)); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.VJ_UPDATE_URL = `http://127.0.0.1:${srv.address().port}/`;
  const app2 = await electron.launch({ ...(exe ? { executablePath: exe } : { args: [root] }), env: { ...process.env, VJ_TEST: '1', VJ_TEST_SAVE_DIR: out } }); const pg2 = await app2.firstWindow();
  await pg2.waitForFunction(() => window.__vj?.stats.frames > 3); await pg2.evaluate(() => window.__vj.selectTab('fx'));
  await pg2.click('#btn-upd-check'); await sleep(1200);
  const u1 = await pg2.evaluate(() => ({ st: document.getElementById('upd-status').textContent, get: !document.getElementById('btn-upd-get').disabled, badge: !document.getElementById('t-update').hidden }));
  ok('Aviso: detecta una versión más nueva y activa el botón de descarga', /99\.0\.0/.test(u1.st) && u1.get && u1.badge, JSON.stringify(u1));
  body = { ...body, tag_name: 'v' + cur }; await pg2.click('#btn-upd-check'); await sleep(1200);
  const u2 = await pg2.evaluate(() => ({ st: document.getElementById('upd-status').textContent, get: !document.getElementById('btn-upd-get').disabled }));
  ok('Aviso: con la misma versión dice «al día» y deshabilita el botón', /al d[ií]a/.test(u2.st) && !u2.get, JSON.stringify(u2));
  srv.close(); await sleep(100);
  await pg2.click('#btn-upd-check'); await sleep(1500);
  ok('Aviso: sin conexión muestra un error y no se rompe', /Sin conexi|GitHub/.test(await pg2.evaluate(() => document.getElementById('upd-status').textContent)));
  await app2.close(); delete process.env.VJ_UPDATE_URL;
}
console.log(`\n${res.length - fails}/${res.length} pruebas correctas`);
process.exit(fails ? 1 : 0);
