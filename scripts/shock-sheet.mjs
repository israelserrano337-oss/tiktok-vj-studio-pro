import { _electron as electron } from 'playwright'; import path from 'node:path'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); const out = path.join(root, 'test-results/shock'); fs.mkdirSync(out, { recursive: true });
const app = await electron.launch({ args: [root], env: { ...process.env, VJ_TEST: '1' } }); const page = await app.firstWindow(); const errs = [];
page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await page.waitForFunction(() => window.__vj?.stats.frames > 5);
const sl = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [mode, metal] of [[1, 0], [2, 1], [3, 2], [4, 4]]) {
  await page.evaluate(([m, k]) => { const v = window.__vj; v.state.shock.mode = m; v.state.shock.metal = k; v.shock.setMode(m); v.shock.setMetal(k); v.shock.fire(1); }, [mode, metal]);
  await sl(450); await page.locator('#vj-canvas').screenshot({ path: path.join(out, `m${mode}.png`) });
}
console.log('errores:', errs.length, errs.slice(0, 3)); await app.close();
