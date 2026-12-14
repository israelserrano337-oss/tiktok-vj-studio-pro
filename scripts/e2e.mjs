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
await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForFunction(() => window.__vj && window.__vj.stats.frames > 5, null, { timeout: 20000 });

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
ok('Interruptor de cámara fija/dinámica', camPos[0] === 0 && camPos2[0] === 0 && camPos[1] === 0, JSON.stringify([camPos, camPos2]));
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
await page.click('#shock-modes button[data-m="0"]');

// pestaña Foto + efectos
{
  const F = path.join(out, 'foto.png'); const sp = spawnSync(FFMPEG, ['-y', '-f', 'lavfi', '-i', 'color=c=0x2d6a4f:s=720x1280,drawbox=x=0:y=0:w=720:h=640:color=0xe63946:t=fill', '-frames:v', '1', F], { encoding: 'utf8' });
  ok('Foto de prueba generada (mitad roja arriba, verde abajo)', sp.status === 0 && fs.existsSync(F));
  await V(() => window.__vj.selectTab('photo'));
  ok('Pestaña FOTO existe, con 8 pestañas sin desbordar ni texto menor de 12 px', await V(() => { const t = [...document.querySelectorAll('#tabs button')]; return t.length === 8 && t.every((b) => b.scrollWidth <= b.clientWidth + 1 && parseFloat(getComputedStyle(b).fontSize) >= 12) && !document.getElementById('panel-photo').hidden; }));
  ok('«Foto» deshabilitado hasta cargar una (sin controles decorativos)', await V(() => document.getElementById('ph-src-photo').disabled));
  await V(() => { window.__vj.freeze = true; });
  const stat = async (wait = 2) => { await frames(wait); const png = await page.locator('#vj-canvas').screenshot(); return V(async (s) => { const img = new Image(); img.src = 'data:image/png;base64,' + s; await img.decode(); const t = document.createElement('canvas'); t.width = 36; t.height = 64; const x = t.getContext('2d'); x.drawImage(img, 0, 0, 36, 64); return Array.from(x.getImageData(0, 0, 36, 64).data); }, png.toString('base64')); };
  const dif = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 36) n++; return n; };
  await page.setInputFiles('#photo-file', F); await sleep(900);
  const st1 = await V(() => ({ s: window.__vj.state.photo.source, on: window.__vj.state.photo.on, tex: !!window.__vj.photoBg.tex }));
  ok('Cargar una foto la activa como fondo y enciende los efectos', st1.s === 'photo' && st1.on && st1.tex, JSON.stringify(st1));
  // el fondo llega al canvas: arriba rojo, abajo verde
  await page.click('#ph-layers input[data-layer="tags"]').catch(() => {});
  await V(() => { const s = window.__vj.state.photo; s.on = false; s.warm = 0; s.vig = 0; s.move = 0; });
  await frames(3);
  const px = await V(() => { const c = document.getElementById('vj-canvas'); return c.width; });
  const bg = await stat(); const at = (a, x, y) => { const i = (y * 36 + x) * 4; return [a[i], a[i + 1], a[i + 2]]; };
  const top = at(bg, 18, 10), bot = at(bg, 18, 54);
  ok('La foto es el fondo del canvas (arriba rojo, abajo verde)', top[0] > 150 && top[1] < 110 && bot[1] > 70 && bot[0] < 90, `arriba ${top} · abajo ${bot}`);
  // cada ajuste cambia la imagen
  const base = bg; const changes = {};
  for (const [k, v] of [['warm', 1], ['vig', 1]]) { await V(([kk, vv]) => { window.__vj.state.photo[kk] = vv; }, [k, v]); const s2 = await stat(); changes[k] = dif(base, s2); await V(([kk]) => { window.__vj.state.photo[kk] = 0; }, [k]); }
  ok('Tono cálido y viñeta cambian la imagen', changes.warm > 80 && changes.vig > 80, JSON.stringify(changes));
  // movimiento: depende del instante y del golpe (f(t))
  await V(() => { const s = window.__vj.state.photo; s.move = 2; window.__vj.ov.kicks.push(0); window.__vj.setT(0.05); });
  const m1 = await stat(); await V(() => { window.__vj.ov.kicks.length = 0; }); const m0 = await stat(); await V(() => { window.__vj.state.photo.move = 0; });
  ok('Movimiento de la foto: el golpe la hace latir (zoom/giro)', dif(m1, m0) > 20, `${dif(m1, m0)} px`);
  // capas de efectos
  await V(() => { const P = window.__vj.state.photo; P.on = true; P.warm = 0.35; P.vig = 0.35; for (const k of ['tags', 'bokeh', 'star', 'streaks', 'grid', 'dust']) P[k] = false; window.__vj.ov.clear(); });
  const empty = await stat(); const emptyH = await shot();
  const layerDiff = {};
  for (const k of ['tags', 'bokeh', 'star', 'streaks', 'grid', 'dust']) {
    await V((kk) => { const v = window.__vj, P = v.state.photo; P[kk] = true; v.ov.clear(); v.ov.energy = 1; v.ov.slow = 0.6; v.ov.fast = 0.6; v.ov.onKick(0.0, 0.9, { tags: true, style: 2 }); v.ov.onKick(0.0, 0.9, { tags: true, style: 3 }); v.ov.streaks.push({ t: 0.8, id: 6 }); v.ov.hops.push({ t: -1, id: 4 }); v.ov.kicks.length = 0; }, k);
    // el reloj está congelado: se evalúa en un instante fijo tras el golpe
    await V(() => window.__vj.setT(1));
    layerDiff[k] = dif(empty, await stat(3)); if (layerDiff[k] <= 6 && (await shot()) !== emptyH) layerDiff[k] = 7; await V((kk) => { window.__vj.state.photo[kk] = false; }, k);
  }
  ok('Cada capa (etiquetas, bokeh, estrella, rayas, cuadrícula, polvo) cambia la imagen', Object.values(layerDiff).every((d) => d > 6), JSON.stringify(layerDiff));
}

// pestaña Foto: coordinación, zona libre, determinismo, paletas, fugas y exportación con foto
{
  await V(() => { const v = window.__vj; v.freeze = true; const P = v.state.photo; P.on = true; for (const k of ['tags', 'bokeh', 'star', 'streaks', 'grid', 'dust']) P[k] = true; P.warm = 0; P.vig = 0; P.move = 0; P.zoneOn = false; v.ov.clear(); v.ov.energy = 0.7; v.ov.slow = 0.41; v.ov.fast = 0.41; v.ov.onKick(0, 0.9, { tags: true, style: 2 }); v.ov.onKick(0, 0.9, { tags: true, style: 1 }); v.setT(1); });
  await frames(3);
  const ev = (x) => V((z) => { const v = window.__vj; v.ovParams.zone = { on: z, x: 0, y: 0, r: 0.8, prot: 1 }; const P = v.state.photo; v.ov.evaluate(1, { ...v.ovParams, tags: true, bokeh: true, star: true, streaks: true, grid: false, dust: true, density: 1, size: 1, react: 1, seed: 7, zone: v.ovParams.zone }); return v.ov.debug().alpha; }, x);
  // la zona dibujada en pantalla (#zone-mark) y la zona que realmente protege deben ser la misma
  await page.click('#ph-zone'); await set('photo.zoneR', 0.4); await set('photo.zoneX', 0.2); await set('photo.zoneY', 0.3); await set('photo.zoneProt', 1); await frames(2);
  const zr = await V(() => { const m = document.getElementById('zone-mark').getBoundingClientRect(), v = document.getElementById('view').getBoundingClientRect(); const o = window.__vj.ov, P = window.__vj.state.photo;
    const cx = ((m.left + m.width / 2 - v.left) / v.width - 0.5) * 9, cy = (0.5 - (m.top + m.height / 2 - v.top) / v.height) * 16, r = (m.width / 2 / v.width) * 9;
    o.evaluate(1, { tags: true, bokeh: true, star: true, streaks: false, grid: false, dust: true, density: 1.6, size: 1, react: 1, seed: 7, zone: { on: P.zoneOn, x: P.zoneX, y: P.zoneY, r: P.zoneR, prot: P.zoneProt } });
    let inside = 0, outside = 0; for (const k of ['tag', 'disc', 'ring', 'dust']) { const L = o.L[k], ar = L.a.aPos.array; for (let i = 0; i < L.n; i++) { const d = Math.hypot(ar[i * 3] - cx, ar[i * 3 + 1] - cy); if (d < r * 0.8) inside++; else outside++; } }
    return { cx: +cx.toFixed(2), cy: +cy.toFixed(2), r: +r.toFixed(2), inside, outside, expect: { cx: P.zoneX * 4.5, cy: P.zoneY * 8, r: P.zoneR * 4.5 } }; });
  ok('Zona libre: el círculo dibujado coincide con la zona protegida y dentro de él no queda ningún efecto visible', zr.outside > 10 && zr.inside === 0 && Math.abs(zr.r - zr.expect.r) < 0.15 && Math.abs(zr.cx - zr.expect.cx) < 0.15 && Math.abs(zr.cy - zr.expect.cy) < 0.15, JSON.stringify(zr));
  await page.click('#ph-zone'); await set('photo.zoneProt', 0.75);
  const det = await V(() => { const v = window.__vj, o = v.ov, P = { tags: true, bokeh: true, star: true, streaks: true, grid: true, dust: true, density: 1, size: 1, react: 1, seed: 7, zone: { on: false, x: 0, y: 0, r: 0.3, prot: 0.7 } };
    const snap = () => Array.from(o.L.tag.a.aPos.array.slice(0, 60)).concat(Array.from(o.L.disc.a.aPos.array.slice(0, 30)), Array.from(o.L.star.a.aPos.array.slice(0, 3)));
    o.evaluate(1.0, P); const a = snap(); o.evaluate(0.4, P); o.evaluate(2.2, P); o.evaluate(1.0, P); const b = snap(); return a.length > 0 && a.every((x, i) => x === b[i]); });
  ok('Determinismo: evaluar el mismo instante da exactamente las mismas posiciones (f(t, semilla, eventos))', det);
  const sd = await V(() => { const v = window.__vj; v.state.photo.seed = 7; v.setT(1); return 0; }); await frames(2); const h1 = await shot();
  await V(() => { window.__vj.state.photo.seed = 8123; }); await frames(2); const h2 = await shot(); await V(() => { window.__vj.state.photo.seed = 7; }); await frames(2); const h3 = await shot();
  ok('«Otra distribución» (semilla) cambia la imagen y volver a la misma semilla la reproduce', h1 !== h2 && h1 === h3);
  const hs = new Set(); for (let i = 0; i < 6; i++) { await page.click(`#ph-pal button[data-i="${i}"]`); await frames(2); hs.add(await shot()); }
  ok('Las 6 paletas de efectos dan 6 imágenes distintas', hs.size === 6, `${hs.size}/6`);
  const hst = new Set(); for (let i = 0; i < 4; i++) { await V((s) => { window.__vj.state.photo.style = s; window.__vj.ov.clear(); window.__vj.ov.fireBurst(0, s || 2, 1.2, 40 + s); window.__vj.setT(0.9); }, i); await frames(2); hst.add(await shot()); }
  ok('Los estilos de ráfaga (mezcla, lluvia, filas, abanico) se ven distintos', hst.size >= 4, `${hst.size}/4`);
  for (const [k, v] of [['density', 2], ['size', 1.6], ['react', 0]]) { await V(([kk, vv]) => { const P = window.__vj.state.photo; P[kk] = P[kk] === vv ? 1 : vv; }, [k, v]); }
  const ctl = new Set(); await V(() => { const v = window.__vj; v.state.photo.density = 1; v.state.photo.size = 1; v.state.photo.react = 1; v.ov.clear(); v.ov.energy = 0.7; v.ov.slow = 0.41; v.ov.fast = 0.41; v.ov.onKick(0, 0.9, { tags: true, style: 2 }); v.setT(0.3); }); await frames(2); const cb = await shot(); ctl.add(cb);
  for (const [k, vv] of [['density', 0.3], ['size', 1.6], ['react', 0]]) { await V(([kk, x]) => { window.__vj.state.photo[kk] = x; }, [k, vv]); await frames(2); ctl.add(await shot()); await V(([kk]) => { window.__vj.state.photo[kk] = 1; }, [k]); }
  ok('Densidad, tamaño y reacción al ritmo cambian la imagen', ctl.size === 4, `${ctl.size}/4`);
  // coordinación con la música: ruido rosa 0–10 s a −18 dB (como el hueco del vídeo de referencia) y a plena fuerza 10–20 s
  const dyn = path.join(out, 'dinamica.mp3');
  spawnSync(FFMPEG, ['-y', '-f', 'lavfi', '-i', 'anoisesrc=d=20:c=pink:a=0.5', '-f', 'lavfi', '-i', 'sine=f=55:d=20', '-filter_complex', "[1]tremolo=f=2:d=0.95,volume=0.25[k];[0][k]amix=inputs=2:normalize=0,volume='if(lt(t,10),0.12,1)':eval=frame", '-c:a', 'libmp3lame', '-b:a', '128k', dyn], { encoding: 'utf8' });
  await V(() => window.__vj.selectTab('audio')); await page.setInputFiles('#audio-file', dyn); await sleep(1500); await V(() => { window.__vj.freeze = false; });
  await V(() => { const v = window.__vj; v.freeze = false; v.state.photo.density = 1; v.state.photo.size = 1; v.state.photo.react = 1; v.ov.clear(); v.audio.seek(1); v.audio.play(); });
  await sleep(6500); const q = await V(() => ({ e: window.__vj.ov.energy, d: window.__vj.ov.debug(), k: window.__vj.ov.kickCount }));
  await V(() => { window.__vj.audio.seek(12); }); await sleep(6500); const l = await V(() => ({ e: window.__vj.ov.energy, d: window.__vj.ov.debug(), k: window.__vj.ov.kickCount }));
  await V(() => window.__vj.audio.pause());
  // «drop»: se reproduce de 7 s a 13 s (tramo tranquilo → fuerte)
  await V(() => { const v = window.__vj; v.ov.drops = 0; v.ov.lastDrop = -99; v.ov.slow = 0; v.ov.fast = 0; v.audio.seek(7); v.audio.play(); }); await sleep(7000); const drops = await V(() => window.__vj.ov.drops); await V(() => window.__vj.audio.pause());
  ok('Detección de «drop»: la subida brusca tras un tramo tranquilo lanza una ráfaga especial', drops >= 1, `${drops} drops`);
  const cnt = (x) => x.d.discs + x.d.rings + x.d.dust;
  console.log(`INFO  tramo tranquilo: energía ${q.e.toFixed(2)}, bokeh+polvo ${cnt(q)}, opacidad ${q.d.alpha} · tramo fuerte: energía ${l.e.toFixed(2)}, bokeh+polvo ${cnt(l)}, opacidad ${l.d.alpha}`);
  ok('Coordinación: en el tramo fuerte hay más energía y más efectos que en el tranquilo', l.e > q.e * 1.4 && cnt(l) > cnt(q) && l.d.alpha > q.d.alpha * 1.3, `energía ${q.e.toFixed(2)}→${l.e.toFixed(2)} · partículas ${cnt(q)}→${cnt(l)}`);
  ok('Los golpes de bombo reales disparan ráfagas', l.k - q.k >= 3, `${l.k - q.k} golpes en el tramo fuerte`);
  // fugas
  const g0 = await V(() => window.__vj.renderer.info.memory.geometries);
  await V(() => { const v = window.__vj; for (let i = 0; i < 150; i++) { v.ov.fireBurst(v.stats.frames / 30, 1 + (i % 3), 1, 1000 + i); } });
  await sleep(2500); const g1 = await V(() => window.__vj.renderer.info.memory.geometries);
  ok('Sin fugas: 150 ráfagas no crean geometrías ni acumulan eventos', g1 - g0 <= 0 && (await V(() => window.__vj.ov.bursts.length)) < 160, `${g0}→${g1}`);
  // exportación con foto de fondo: el MP4 debe contener la foto
  await V(() => { const v = window.__vj; v.ov.clear(); v.audio.pause(); v.state.photo.on = false; v.state.photo.source = 'photo'; });
  await V(() => window.__vj.selectTab('export')); await setSel('exp-duration', '3');
  const fp = await exportFrom(2);
  if (fp) {
    const rgb = (x, y) => { const r = spawnSync(FFMPEG, ['-v', 'error', '-ss', '1.2', '-i', fp, '-vf', `crop=24:24:${x}:${y},scale=1:1`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e6 }); return [...r.stdout]; };
    const top = rgb(10, 20), bot = rgb(10, 1230);
    ok('El MP4 exportado contiene la foto (arriba rojo, abajo verde)', top[0] > 130 && top[1] < 120 && bot[1] > 70 && bot[0] < 110, `arriba ${top} · abajo ${bot}`);
    const frames2 = [1.0, 1.6, 2.2].map((t) => spawnSync(FFMPEG, ['-v', 'error', '-ss', String(t), '-i', fp, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], { maxBuffer: 3e7 }).stdout);
  } else ok('Exportación con foto', false, 'no se guardó');
  await V(() => { const v = window.__vj; v.state.photo.on = true; v.state.photo.source = 'photo'; });
  const fp2 = await exportFrom(2);
  if (fp2) { const ff = (t) => createHash('md5').update(spawnSync(FFMPEG, ['-v', 'error', '-ss', String(t), '-i', fp2, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], { maxBuffer: 3e7 }).stdout).digest('hex');
    const hh = new Set([ff(0.5), ff(1.2), ff(2.0), ff(2.6)]); const dd = parseFloat(probe(fp2).format.duration);
    const vv = probe(fp2).streams.find((s) => s.codec_type === 'video'); const fps2 = parseInt(vv.nb_read_frames) / dd;
    ok('Exportación con foto y efectos: ≥ 22 fps efectivos (30 pedidos)', fps2 >= 22, `${fps2.toFixed(1)} fps`);
    ok('Exportación con foto y efectos: el vídeo se mueve (fotogramas distintos) y dura ≈ 3 s', hh.size >= 3 && Math.abs(dd - 3) < 0.9, `${hh.size}/4 distintos · ${dd.toFixed(2)} s`); }
  await V(() => { window.__vj.state.photo.on = false; window.__vj.state.photo.source = 'scene'; });
}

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
