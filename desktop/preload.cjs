// The game's settings reach the app window through this one narrow bridge: read the window
// mode and size, and change them. Nothing else of Electron is exposed to the page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('apolloWindow', {
  get: () => ipcRenderer.invoke('apollo-window:get'),
  set: (change) => ipcRenderer.invoke('apollo-window:set', change),
});
