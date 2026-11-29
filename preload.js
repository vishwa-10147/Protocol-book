'use strict';
// The only door between the page and the rest of the computer.
// The page can load and save the book, read the app version, ask for an update check,
// and hear when the app wants it to reload or switch view.
// Nothing else: no file paths in, no Node, no raw ipcRenderer.

const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, arg) {
  const reply = await ipcRenderer.invoke(channel, arg);
  if (!reply || !reply.ok) throw new Error((reply && reply.error) || 'Unknown error');
  return reply;
}

contextBridge.exposeInMainWorld('bookStore', {
  async load() {
    const r = await call('book:load');
    return { data: r.data, file: r.file };
  },
  async save(payload) {
    const r = await call('book:save', payload);
    return { updated: r.updated };
  },
  async version() {
    return (await call('app:info')).version;
  },
  async checkForUpdates() {
    await call('app:check-updates');
  },
  // The callbacks get plain values only, never the IPC event object.
  onChanged(cb) {
    ipcRenderer.on('book:changed', () => cb());
  },
  onShow(cb) {
    ipcRenderer.on('app:show', (_e, view) => { if (view === 'today' || view === 'book') cb(view); });
  }
});
