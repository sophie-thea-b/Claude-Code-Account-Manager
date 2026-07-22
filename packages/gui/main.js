// Electron main process. Owns the single BrowserWindow and the IPC surface. Each
// ipcMain.handle channel calls @claude-token/core and returns a display-safe
// envelope; tokens never leave this process.

import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as service from '@claude-token/core';
import { CliError } from '@claude-token/core';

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
  ipcMain.handle('tokens:register', (_e, name) => handle(() => service.registerCurrent(name)));
  ipcMain.handle('tokens:remove', (_e, ref) => handle(() => service.removeEntry(ref)));
  ipcMain.handle('tokens:rename', (_e, ref, newName) =>
    handle(() => service.renameEntry(ref, newName)),
  );

  // Browser sign-in. The PKCE session stays in this process; the renderer only
  // ever sees the pasted approval code and the display-safe result.
  let pendingLogin = null;
  ipcMain.handle('login:begin', () =>
    handle(() => {
      pendingLogin = service.startLogin();
      shell.openExternal(pendingLogin.url);
      return {};
    }),
  );
  ipcMain.handle('login:complete', (_e, name, code) =>
    handle(async () => {
      if (!pendingLogin) throw new CliError('no sign-in in progress; open the sign-in page first');
      const result = await service.completeLogin(name, code, pendingLogin);
      pendingLogin = null;
      return result;
    }),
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
  // dev.mjs sets VITE_DEV_SERVER_URL so the renderer is served with hot reload.
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl && !app.isPackaged) win.loadURL(devUrl);
  else win.loadFile(path.join(dir, 'renderer-dist', 'index.html'));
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
