// The game's settings reach the app window through this narrow bridge: read the window
// mode and size, and change them; and the updater (check, download, install, follow its
// state). Nothing else of Electron is exposed to the page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('apolloWindow', {
  get: () => ipcRenderer.invoke('apollo-window:get'),
  set: (change) => ipcRenderer.invoke('apollo-window:set', change),
});

contextBridge.exposeInMainWorld('apolloUpdate', {
  state: () => ipcRenderer.invoke('apollo-update:state'),
  check: () => ipcRenderer.invoke('apollo-update:check'),
  download: () => ipcRenderer.invoke('apollo-update:download'),
  install: () => ipcRenderer.invoke('apollo-update:install'),
  page: () => ipcRenderer.invoke('apollo-update:page'),
  skip: (version) => ipcRenderer.invoke('apollo-update:skip', String(version)),
  setAuto: (on) => ipcRenderer.invoke('apollo-update:auto', !!on),
  onState: (listener) => {
    const handler = (_event, state) => listener(state);
    ipcRenderer.on('apollo-update:state', handler);
    return () => ipcRenderer.removeListener('apollo-update:state', handler);
  },
});
