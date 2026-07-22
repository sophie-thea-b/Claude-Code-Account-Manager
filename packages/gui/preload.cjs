// Preload bridge. Runs in the isolated, sandboxed context and is the renderer's
// only path to the main process. Exposes a small whitelist of methods on
// window.claudeToken; each unwraps the main-process { ok, data | error }
// envelope into a resolved value or a rejected Error. CommonJS because a
// sandboxed preload cannot use ESM imports.

const { contextBridge, ipcRenderer } = require('electron');

async function invoke(channel, ...args) {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (res && res.ok) return res.data;
  throw new Error(res ? res.error : 'no response from main process');
}

contextBridge.exposeInMainWorld('claudeToken', {
  listTokens: () => invoke('tokens:list'),
  current: () => invoke('current:get'),
  usageAll: () => invoke('usage:all'),
  refreshUsage: () => invoke('usage:refresh'),
  swap: (ref) => invoke('tokens:swap', ref),
  register: (name) => invoke('tokens:register', name),
  remove: (ref) => invoke('tokens:remove', ref),
  rename: (ref, newName) => invoke('tokens:rename', ref, newName),
  loginBegin: () => invoke('login:begin'),
  loginComplete: (name, code) => invoke('login:complete', name, code),
});
