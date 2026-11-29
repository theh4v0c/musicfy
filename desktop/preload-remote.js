'use strict';
/* Client mode: the window shows another MUSICFY, so that page gets no shell powers. The one
 * exception is the stick, which lives on this Mac: adding a set has to touch the drive, and
 * the picker means the user chooses the folder every time. Nothing here can navigate, read a
 * path or point the app at a different server. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('musicfyDesktop', {
  client: true,
  usbAdd: (playlistId) => ipcRenderer.invoke('musicfy:usb-add', playlistId),
  setPlaying: (playing) => ipcRenderer.send('musicfy:playing', !!playing),
});
