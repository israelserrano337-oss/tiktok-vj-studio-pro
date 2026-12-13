'use strict';
const { app, BrowserWindow, ipcMain, dialog, session, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const TEST_DIR = process.env.VJ_TEST_SAVE_DIR || '';
let win = null;

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  const width = Math.min(1280, wa.width);
  const height = Math.min(800, wa.height);
  win = new BrowserWindow({
    width, height, minWidth: 900, minHeight: 600,
    backgroundColor: '#040408',
    show: false,
    autoHideMenuBar: true,
    title: 'TikTok VJ Studio Pro',
    icon: fs.existsSync(path.join(__dirname, 'build', 'icon.png')) ? path.join(__dirname, 'build', 'icon.png') : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false   // grabar con la ventana tapada no debe perder fotogramas
    }
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const query = process.env.VJ_TEST ? { test: '1' } : undefined;
  win.loadFile(path.join(__dirname, 'dist', 'index.html'), { query });
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

ipcMain.handle('save-video', async (_e, data, ext) => {
  if (ext !== 'mp4' && ext !== 'webm') throw new Error('Formato no permitido');
  const buf = Buffer.from(data);
  if (!buf.length) throw new Error('El vídeo está vacío');
  const name = `TikTok_VJ_Studio_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.${ext}`;
  if (TEST_DIR) {
    const file = path.join(TEST_DIR, name);
    fs.mkdirSync(TEST_DIR, { recursive: true });
    fs.writeFileSync(file, buf);
    return { saved: true, path: file };
  }
  const r = await dialog.showSaveDialog(win, {
    title: 'Guardar vídeo',
    defaultPath: path.join(app.getPath('videos'), name),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
  });
  if (r.canceled || !r.filePath) return { saved: false };
  await fs.promises.writeFile(r.filePath, buf);
  return { saved: true, path: r.filePath };
});
// Aviso de versión nueva: consulta la última release pública de GitHub (solo lectura, sin enviar datos).
const REPO = 'israelserrano337-oss/tiktok-vj-studio-pro';
const REL_PREFIX = `https://github.com/${REPO}/releases`;
let lastReleaseUrl = null;
const verParts = (v) => String(v).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
const isNewer = (a, b) => { const x = verParts(a), y = verParts(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
ipcMain.handle('check-update', async () => {
  const url = process.env.VJ_UPDATE_URL || `https://api.github.com/repos/${REPO}/releases/latest`;
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'tiktok-vj-studio-pro' } });
    clearTimeout(to);
    if (r.status === 404) return { ok: false, error: 'No se pudo leer la release (el repositorio es privado o aún no hay ninguna).' };
    if (!r.ok) return { ok: false, error: `GitHub respondió ${r.status}.` };
    const j = await r.json(); const latest = String(j.tag_name || '').replace(/^v/i, '');
    if (!/^\d+\.\d+\.\d+/.test(latest)) return { ok: false, error: 'Respuesta de GitHub no reconocida.' };
    lastReleaseUrl = typeof j.html_url === 'string' && j.html_url.startsWith(REL_PREFIX) ? j.html_url : `${REL_PREFIX}/latest`;
    return { ok: true, current: app.getVersion(), latest, newer: isNewer(latest, app.getVersion()), notes: String(j.body || '').slice(0, 600) };
  } catch (e) { return { ok: false, error: 'Sin conexión o GitHub no responde.' }; }
});
ipcMain.handle('open-release', async () => { if (!lastReleaseUrl) return false; await shell.openExternal(lastReleaseUrl); return true; });
ipcMain.handle('app-info', () => ({ version: app.getVersion(), electron: process.versions.electron }));
