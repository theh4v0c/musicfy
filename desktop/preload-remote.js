'use strict';
/* Client mode: the window shows another MUSICFY, so that page gets no shell powers. The one
 * exception is the stick, which lives on this Mac: adding a set has to touch the drive, and
 * the picker means the user chooses the folder every time. Nothing here can navigate, read a
 * path or point the app at a different server. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('musicfyDesktop', {
  client: true,
  usbAdd: (playlistId) => ipcRenderer.invoke('musicfy:usb-add', playlistId),
  usbWrite: (ids) => ipcRenderer.invoke('musicfy:usb-write', ids),
  onUsbProgress: (cb) => {
    const h = (_e, d) => cb(d);
    ipcRenderer.on('musicfy:usb-progress', h);
    return () => ipcRenderer.removeListener('musicfy:usb-progress', h);
  },
  setPlaying: (playing) => ipcRenderer.send('musicfy:playing', !!playing),
  // "show me this file": the path comes from the server, and main only reveals a copy that
  // exists on this Mac, so this cannot be used to walk the filesystem
  revealPath: (p) => ipcRenderer.invoke('musicfy:reveal-path', p),
});
