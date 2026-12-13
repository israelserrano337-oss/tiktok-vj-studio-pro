// Hoja de contactos + cobertura del encuadre. Uso: node scripts/sheet.mjs [--preset <key>] [--exe ruta]
import { _electron as electron } from 'playwright'; import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'test-results', 'sheet'); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const exeI = process.argv.indexOf('--exe');
const app = await electron.launch(exeI > 0 ? { executablePath: process.argv[exeI + 1], env: { ...process.env, VJ_TEST: '1' } } : { args: [root], env: { ...process.env, VJ_TEST: '1' } });
const page = await app.firstWindow(); const errs = []; page.on('console', (m) => m.type() === 'error' && errs.push(m.text())); page.on('pageerror', (e) => errs.push(e.message));
await page.waitForFunction(() => window.__vj?.stats.frames > 5);
await page.evaluate(() => { localStorage.clear(); });
const V = (f, a) => page.evaluate(f, a);
await V(() => { window.__vj.state.profile = 'alto'; window.__vj.applyScale(); });
await page.click('#btn-synth').catch(async () => { await V(() => window.__vj.selectTab('audio')); await page.click('#btn-synth'); });
await new Promise((r) => setTimeout(r, 2200)); await V(() => { window.__vj.freeze = true; });
const frames = async () => { const f0 = await V(() => window.__vj.stats.frames); await page.waitForFunction((x) => window.__vj.stats.frames >= x, f0 + 3); };
const cover = (b64) => V(async (b) => { const im = new Image(); im.src = 'data:image/png;base64,' + b; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0, y0 = c.height, y1 = 0, x0 = c.width, x1 = 0;
  for (let i = 0; i < d.length; i += 4) { if (Math.max(d[i], d[i + 1], d[i + 2]) > 95) { n++; const p = i / 4, yy = (p / c.width) | 0, xx = p % c.width; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; } }
  return { cover: n / (c.width * c.height), h: (y1 - y0) / c.height, w: (x1 - x0) / c.width }; }, b64);
const shot = async (name) => { const buf = await page.locator('#vj-canvas').screenshot(); fs.writeFileSync(path.join(out, name + '.png'), buf); return cover(buf.toString('base64')); };
const sel = (id, v) => V(([i, x]) => { const s = document.getElementById(i); s.value = x; s.dispatchEvent(new Event('change')); }, [id, String(v)]);
const presetKey = process.argv.includes('--preset') ? process.argv[process.argv.indexOf('--preset') + 1] : 'cyberpunk';
await V(() => window.__vj.selectTab('presets')); await page.click(`.preset[data-key="${presetKey}"]`);
const rows = [];
for (let i = 0; i < 12; i++) { await sel('sel-eq', i); await V(() => { window.__vj.mesh.group.visible = false; }); await frames(); const only = await shot(`eq-${String(i).padStart(2, '0')}-solo`); await V(() => { window.__vj.mesh.group.visible = true; }); await frames(); const both = await shot(`eq-${String(i).padStart(2, '0')}`); rows.push(['EQ' + (i + 1), only, both]); }
await sel('sel-eq', 0);
for (let i = 0; i < 6; i++) { await sel('sel-mesh', i); await V(() => { window.__vj.eq.group.visible = false; }); await frames(); const only = await shot(`mesh-${i}-solo`); await V(() => { window.__vj.eq.group.visible = true; }); await frames(); rows.push(['MALLA' + (i + 1), only, only]); await shot(`mesh-${i}`); }
for (const [n, a, b] of rows) console.log(n.padEnd(8), 'solo cobertura', (a.cover * 100).toFixed(0).padStart(3) + '%', 'alto', (a.h * 100).toFixed(0).padStart(3) + '%', 'ancho', (a.w * 100).toFixed(0).padStart(3) + '%', '| conjunto', (b.cover * 100).toFixed(0) + '%');
console.log('errores:', errs.length, errs.slice(0, 2).join(' | '));
await app.close();
const FF = 'D:/Videos/STUDIO 3D/resources/ffmpeg/ffmpeg.exe';
const tile = (pat, cols, rowsN, name) => spawnSync(FF, ['-y', '-framerate', '1', '-i', path.join(out, pat), '-vf', `scale=270:480,tile=${cols}x${rowsN}`, '-frames:v', '1', path.join(out, name)], { encoding: 'utf8' });
tile('eq-%02d.png', 6, 2, 'sheet-eq.png'); tile('mesh-%d.png', 6, 1, 'sheet-mesh.png');
const t = spawnSync(FF, ['-y', '-framerate', '1', '-start_number', '0', '-i', path.join(out, 'mesh-%d.png'), '-vf', 'scale=270:480,tile=6x1', '-frames:v', '1', path.join(out, 'sheet-mesh.png')], { encoding: 'utf8' });
