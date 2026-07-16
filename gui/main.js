// Electron main process. Owns the single BrowserWindow and the IPC surface. Each
// ipcMain.handle channel calls the compiled core service (../dist/core) and
// returns a display-safe envelope; tokens never leave this process.

import { app, BrowserWindow, ipcMain } from 'electron';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as service from '../dist/core/service.js';
import { CliError } from '../dist/core/errors.js';

const dir = path.dirname(fileURLToPath(import.meta.url));

// Wrap a service call in the { ok, data | error } envelope so the renderer never
// receives a stack trace. Expected failures (CliError) surface their message;
// anything else is logged here and reported generically.
async function handle(fn) {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    if (err instanceof CliError) return { ok: false, error: err.message };
    console.error('[claude-token-gui]', err);
    return { ok: false, error: 'unexpected error' };
  }
}

function registerIpc() {
  ipcMain.handle('tokens:list', () => handle(() => service.listEntries()));
  ipcMain.handle('current:get', () => handle(() => service.currentLogin()));
  ipcMain.handle('usage:all', () => handle(() => service.usageForAll({ refreshIfExpired: true })));
  ipcMain.handle('usage:refresh', () =>
    handle(() => service.usageForAll({ refreshIfExpired: true, force: true })),
  );
  ipcMain.handle('tokens:swap', (_e, ref) => handle(() => service.swapTo(ref)));
  ipcMain.handle('tokens:add', (_e, name) => handle(() => service.addCurrent(name)));
  ipcMain.handle('tokens:remove', (_e, ref) => handle(() => service.removeEntry(ref)));
  ipcMain.handle('tokens:rename', (_e, ref, newName) =>
    handle(() => service.renameEntry(ref, newName)),
  );
}

function createWindow() {
  const win = new BrowserWindow({
    width: 960,
    height: 720,
    webPreferences: {
      preload: path.join(dir, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(dir, 'renderer', 'index.html'));
  if (!app.isPackaged) win.webContents.openDevTools({ mode: 'detach' });
}

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  // macOS: re-open a window when the dock icon is clicked and none are open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
