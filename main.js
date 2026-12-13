'use strict';
const { app, BrowserWindow, ipcMain, dialog, session, screen } = require('electron');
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
ipcMain.handle('app-info', () => ({ version: app.getVersion(), electron: process.versions.electron }));
