'use strict';
// The only door between the page and the file system.
// The page can ask to load or save the book, and nothing else.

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
  }
});
