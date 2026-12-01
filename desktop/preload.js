'use strict';
/* The only bridge between the page and the shell. No Node in the renderer: the page gets
 * four calls, none of which can touch a file it was not handed. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('musicfyDesktop', {
  platform: process.platform,
  version: process.versions.electron,
  pickFolder: () => ipcRenderer.invoke('musicfy:pick-folder'),
  reveal: (which) => ipcRenderer.invoke('musicfy:reveal', which),
  // reveal one file the page named; main refuses anything that is not on this machine
  revealPath: (p) => ipcRenderer.invoke('musicfy:reveal-path', p),
  info: () => ipcRenderer.invoke('musicfy:info'),
  mode: () => ipcRenderer.invoke('musicfy:mode'),
  connect: (url) => ipcRenderer.invoke('musicfy:connect', url),
  usbAdd: (playlistId) => ipcRenderer.invoke('musicfy:usb-add', playlistId),
  usbWrite: (ids) => ipcRenderer.invoke('musicfy:usb-write', ids),
  onUsbProgress: (cb) => {
    const h = (_e, d) => cb(d);
    ipcRenderer.on('musicfy:usb-progress', h);
    return () => ipcRenderer.removeListener('musicfy:usb-progress', h);
  },
  disconnect: () => ipcRenderer.invoke('musicfy:disconnect'),
  setPlaying: (playing) => ipcRenderer.send('musicfy:playing', !!playing),
});
